#!/usr/bin/env bash
# Reproducible, isolated scratch install for the consolidated Supabase chain.
#
# Usage:
#   ./supabase/tests/scratch-install.sh
#   INSTALL_PGTAP=1 ./supabase/tests/scratch-install.sh
#   ./supabase/tests/scratch-install.sh --keep --port 55439
#
# The harness starts a temporary PostgreSQL cluster owned by the invoking user,
# creates only the Supabase schemas/roles used by the migrations, applies every
# supabase/migrations/*.sql in lexical order, and optionally runs the pgTAP
# suites when pgtap and pg_prove are available. It never connects to a remote
# database. The cluster is removed on exit unless --keep is supplied.
set -Eeuo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
KEEP_CLUSTER=0
PORT="${SCRATCH_PGPORT:-55439}"
DB_NAME="${SCRATCH_DB_NAME:-wasla_scratch}"
PGDATA=""

usage() {
  sed -n '1,24p' "$0"
}

while (($#)); do
  case "$1" in
    --keep) KEEP_CLUSTER=1 ;;
    --port) shift; PORT="${1:?--port requires a value}" ;;
    --db-name) shift; DB_NAME="${1:?--db-name requires a value}" ;;
    -h|--help) usage; exit 0 ;;
    *) echo "Unknown argument: $1" >&2; usage >&2; exit 2 ;;
  esac
  shift
done

PG_BIN_DIR="$(pg_config --bindir 2>/dev/null || true)"
if [[ -n "$PG_BIN_DIR" ]]; then
  export PATH="$PG_BIN_DIR:$PATH"
fi

require_command() {
  command -v "$1" >/dev/null 2>&1 || {
    echo "Missing required command: $1 (install postgresql and postgresql-client)" >&2
    exit 1
  }
}
for command in initdb pg_ctl createdb psql; do require_command "$command"; done

if [[ "${INSTALL_PGTAP:-0}" == "1" ]] && ! pg_config --sharedir >/dev/null 2>&1; then
  echo "pg_config is unavailable; cannot install pgTAP" >&2
  exit 1
fi

PGDATA="$(mktemp -d "${TMPDIR:-/tmp}/wasla-scratch.XXXXXX")"
cleanup() {
  local exit_code=$?
  if [[ -n "$PGDATA" && -d "$PGDATA" ]]; then
    pg_ctl -D "$PGDATA" -m fast -w stop >/dev/null 2>&1 || true
    if ((KEEP_CLUSTER)); then
      echo "Kept scratch cluster at: $PGDATA" >&2
    else
      rm -rf "$PGDATA"
    fi
  fi
  exit "$exit_code"
}
trap cleanup EXIT INT TERM

initdb -D "$PGDATA" --auth=trust --no-locale --encoding=UTF8 >/dev/null
cat >>"$PGDATA/postgresql.conf" <<EOF
listen_addresses = '127.0.0.1'
port = $PORT
unix_socket_directories = '$PGDATA'
fsync = off
full_page_writes = off
shared_buffers = '64MB'
EOF
pg_ctl -D "$PGDATA" -w start -l "$PGDATA/server.log" >/dev/null
createdb -h 127.0.0.1 -p "$PORT" -U "$(id -un)" "$DB_NAME"
export PGHOST=127.0.0.1 PGPORT="$PORT" PGUSER="$(id -un)" PGDATABASE="$DB_NAME"

psql -v ON_ERROR_STOP=1 <<'SQL'
CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
CREATE ROLE service_role NOLOGIN;
CREATE ROLE supabase_admin NOLOGIN;
CREATE ROLE postgres NOLOGIN;
CREATE SCHEMA auth;
CREATE SCHEMA storage;
CREATE SCHEMA extensions;
CREATE SCHEMA supabase_migrations;
CREATE EXTENSION IF NOT EXISTS "uuid-ossp" WITH SCHEMA extensions;
CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;

CREATE TABLE auth.users (
  id UUID PRIMARY KEY,
  instance_id UUID,
  aud TEXT,
  role TEXT,
  email TEXT,
  encrypted_password TEXT,
  email_confirmed_at TIMESTAMPTZ,
  raw_app_meta_data JSONB NOT NULL DEFAULT '{}'::jsonb,
  raw_user_meta_data JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE OR REPLACE FUNCTION auth.uid()
RETURNS UUID LANGUAGE sql STABLE AS $$
  SELECT NULLIF(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;
CREATE OR REPLACE FUNCTION auth.role()
RETURNS TEXT LANGUAGE sql STABLE AS $$
  SELECT COALESCE(NULLIF(current_setting('request.jwt.claim.role', true), ''), current_user)
$$;
CREATE OR REPLACE FUNCTION auth.jwt()
RETURNS JSONB LANGUAGE sql STABLE AS $$
  SELECT COALESCE(NULLIF(current_setting('request.jwt.claims', true), ''), '{}')::jsonb
$$;

CREATE TABLE storage.buckets (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  public BOOLEAN NOT NULL DEFAULT false,
  file_size_limit BIGINT,
  allowed_mime_types TEXT[]
);
CREATE TABLE storage.objects (
  id UUID PRIMARY KEY DEFAULT extensions.gen_random_uuid(),
  bucket_id TEXT NOT NULL REFERENCES storage.buckets(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  owner_id UUID,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE storage.buckets ENABLE ROW LEVEL SECURITY;
ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
CREATE TABLE supabase_migrations.schema_migrations (
  version VARCHAR(150) PRIMARY KEY,
  name VARCHAR(255) NOT NULL,
  statements TEXT[] NOT NULL DEFAULT '{}'::text[]
);

GRANT USAGE ON SCHEMA auth, storage, extensions, supabase_migrations TO anon, authenticated, service_role, supabase_admin;
GRANT SELECT ON auth.users, storage.buckets, storage.objects TO anon, authenticated, service_role, supabase_admin;
GRANT ALL ON ALL TABLES IN SCHEMA public, auth, storage, extensions, supabase_migrations TO service_role, supabase_admin;
SQL

echo "Applying consolidated migrations to $DB_NAME on localhost:$PORT"
mapfile -t migrations < <(find "$ROOT_DIR/supabase/migrations" -maxdepth 1 -type f -name '*.sql' -print | sort)
((${#migrations[@]} == 8)) || { echo "Expected 8 consolidated migrations, found ${#migrations[@]}" >&2; exit 1; }
for migration in "${migrations[@]}"; do
  echo "  -> $(basename "$migration")"
  psql -v ON_ERROR_STOP=1 -f "$migration" >/dev/null
  version="$(basename "$migration" | cut -d_ -f1)"
  name="$(basename "$migration" .sql | cut -d_ -f2-)"
  psql -v ON_ERROR_STOP=1 -c "INSERT INTO supabase_migrations.schema_migrations(version, name, statements) VALUES ('$version', '$name', ARRAY[]::text[]) ON CONFLICT (version) DO NOTHING;" >/dev/null
done

echo "Validating idempotent production-history repair against the scratch schema"
psql -v ON_ERROR_STOP=1 -f "$ROOT_DIR/backend/migrations/repair_history_0029_0038.sql" >/dev/null
psql -v ON_ERROR_STOP=1 -c "SELECT CASE WHEN count(*) = 10 THEN 'PASS: repair history contains 0029..0038' ELSE 'FAIL: repair history is incomplete' END FROM supabase_migrations.schema_migrations WHERE version BETWEEN '0029' AND '0038';"

# Verify representative objects from every migration without relying on a
# Supabase CLI or a remote project.
psql -v ON_ERROR_STOP=1 <<'SQL'
WITH expected(name, present) AS (
  VALUES
    ('public.whatsapp_campaigns', to_regclass('public.whatsapp_campaigns') IS NOT NULL),
    ('public.task_submission_events', to_regclass('public.task_submission_events') IS NOT NULL),
    ('public.team_lead_nudges', to_regclass('public.team_lead_nudges') IS NOT NULL),
    ('public.admin_audit_logs', to_regclass('public.admin_audit_logs') IS NOT NULL),
    ('public.task_assignments', to_regclass('public.task_assignments') IS NOT NULL),
    ('public.team_resources', to_regclass('public.team_resources') IS NOT NULL),
    ('public.polls', to_regclass('public.polls') IS NOT NULL),
    ('public.member_certificates', to_regclass('public.member_certificates') IS NOT NULL),
    ('public.v_team_analytics', to_regclass('public.v_team_analytics') IS NOT NULL),
    ('storage.whatsapp-media', EXISTS (SELECT 1 FROM storage.buckets WHERE id = 'whatsapp-media')),
    ('storage.team-resources', EXISTS (SELECT 1 FROM storage.buckets WHERE id = 'team-resources'))
)
SELECT CASE WHEN count(*) FILTER (WHERE NOT present) = 0 THEN 'PASS: representative objects exist' ELSE 'FAIL: missing representative objects' END
FROM expected;
SQL

if [[ "${INSTALL_PGTAP:-0}" == "1" ]]; then
  if ! psql -Atqc "SELECT 1 FROM pg_available_extensions WHERE name = 'pgtap'" | grep -qx 1; then
    echo "INSTALL_PGTAP=1 requested; attempting to install the distro pgTAP package"
    if command -v sudo >/dev/null 2>&1 && sudo DEBIAN_FRONTEND=noninteractive apt-get install -y "postgresql-$(pg_config --version | awk '{print $2}' | cut -d. -f1)-pgtap" >/dev/null; then
      pg_ctl -D "$PGDATA" -w restart -l "$PGDATA/server.log" >/dev/null
    else
      echo "pgTAP package is unavailable; skipping pgTAP suites" >&2
    fi
  fi
  if psql -Atqc "SELECT 1 FROM pg_available_extensions WHERE name = 'pgtap'" | grep -qx 1; then
    psql -v ON_ERROR_STOP=1 -c 'CREATE EXTENSION IF NOT EXISTS pgtap;' >/dev/null
    if command -v pg_prove >/dev/null 2>&1; then
      echo "Running pgTAP suites"
      PGHOST="$PGHOST" PGPORT="$PGPORT" PGUSER="$PGUSER" PGDATABASE="$PGDATABASE" \
        pg_prove --ext .sql "$ROOT_DIR/supabase/tests/database"
    else
      echo "pgtap is installed but pg_prove is unavailable; skipping suite execution" >&2
    fi
  fi
else
  echo "pgTAP not requested; rerun with INSTALL_PGTAP=1 to install/run the database suites when available"
fi

echo "PASS: scratch install completed ($DB_NAME on localhost:$PORT)"
