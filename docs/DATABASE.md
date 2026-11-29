# Database Architecture & Local Setup (`docs/DATABASE.md`)

Wasla uses **PostgreSQL 15+ on Supabase** with strict Row Level Security (RLS), a non-exposed `private` helper schema, explicit least-privilege grants, and full **1NF / 2NF / 3NF** relational tables.

---

## 1. Entity-Relationship Diagram (Target 3NF Schema)

```mermaid
erDiagram
    AUTH_USERS ||--o| ADMIN_ACCOUNTS : "role & permissions"
    AUTH_USERS ||--o{ ADMIN_AUDIT_LOGS : "actor"

    MEMBERS ||--o{ MEMBER_DEVICE_SESSIONS : "binds SHA-256 device token"
    MEMBERS ||--o{ MEMBER_PUSH_SUBSCRIPTIONS : "isolated service_role push keys"
    MEMBERS ||--o{ MEMBER_CUSTOM_FIELD_VALUES : "1NF custom attribute"
    MEMBER_CUSTOM_FIELDS ||--o{ MEMBER_CUSTOM_FIELD_VALUES : "defines field"

    INTERNAL_TEAMS ||--o{ INTERNAL_TEAM_MEMBERS : "has members"
    MEMBERS ||--o{ INTERNAL_TEAM_MEMBERS : "belongs to"
    INTERNAL_TEAMS }o--o| MEMBERS : "lead_member_id"

    TASKS ||--o{ TASK_TARGET_TEAMS : "targets team"
    INTERNAL_TEAMS ||--o{ TASK_TARGET_TEAMS : "targeted by"
    TASKS ||--o{ TASK_ASSIGNMENTS : "tracks status per member"
    MEMBERS ||--o{ TASK_ASSIGNMENTS : "assigned to"
    TASKS ||--o{ TASK_SUBMISSION_EVENTS : "revision timeline"
    TASKS ||--o{ TASK_REMINDER_LOGS : "deduped reminders"
    TASKS ||--o{ TEAM_LEAD_NUDGES : "lead nudges"

    MEMBERS ||--o{ BONUS_LEDGER : "indexed bonus entries"
    TASKS ||--o{ BONUS_LEDGER : "optional task source"
    MEMBER_EVALUATIONS ||--o{ BONUS_LEDGER : "optional evaluation source"
    NOTES ||--o| BONUS_LEDGER : "legacy_note_id sync"

    MEMBERS ||--o{ MEMBER_EVALUATIONS : "formal evaluations"
    MEMBERS ||--o{ MEMBER_INFINITE_BONUS_EVENTS : "append-only audit"
    MEMBERS ||--o{ MEMBER_REGISTRATION_INVITES : "invite redemption"

    ANNOUNCEMENTS ||--o{ ANNOUNCEMENT_TARGETS : "targets team or member"
    ANNOUNCEMENTS ||--o{ ANNOUNCEMENT_RECEIPTS : "viewed/read/dismissed"
    MEMBERS ||--o{ ANNOUNCEMENT_RECEIPTS : "receipt"

    WHATSAPP_CAMPAIGNS ||--o{ WHATSAPP_DELIVERY_ITEMS : "recipient delivery log"
    MEMBERS ||--o{ WHATSAPP_DELIVERY_ITEMS : "recipient"
```

---

## 2. Table Catalog & 3NF Normalization Map

### Normalized 3NF Tables (Introduced in `0034` / `20260101000004`)
| Table | Replaces / Normalizes | Key Invariants |
|---|---|---|
| `public.task_target_teams` | `tasks.target_team_ids bigint[]` | PK `(task_id, team_id)`, `ON DELETE CASCADE` |
| `public.task_assignments` | `tasks.assigned_to` + `tasks.tracking` JSONB | PK `(task_id, member_id)`, ENUM `task_assignment_status`, URL & range `CHECK`s; ignores historical `[[WASLA_...]]` sentinel rows |
| `public.bonus_ledger` | `[B:+N]` regex encoded inside `notes.text` | `points <> 0 AND points BETWEEN -500 AND 500`, ENUM `bonus_source_type`, `legacy_note_id UNIQUE` |
| `public.announcement_targets` | `announcements.target_audience` JSONB arrays | XOR `CHECK` (`team_id` OR `member_id`), partial unique indexes |
| `public.announcement_receipts` | 6.9 MB bloated `announcements.read_receipts` JSONB | PK `(announcement_id, member_id)`, stops per-click full-row JSONB rewrites |
| `public.member_push_subscriptions` | `members.push_subscription` JSONB | Strictly `service_role`-only (Web Push `p256dh`/`auth` keys never exposed to clients) |
| `public.member_custom_field_values` | `members.custom_fields` JSONB | PK `(member_id, field_id)` with FK to `member_custom_fields` |

### Core Application & Governance Tables
- **Identity & RBAC**: `admin_accounts` (single-owner partial unique index `admin_accounts_single_owner`), `members` (case-insensitive email unique index `idx_members_email_lower_uniq`), `member_device_sessions` (`PRIMARY KEY (member_id, token_hash)`), `member_registration_invites`.
- **Teams & Portal**: `internal_teams` (composite FK `internal_teams_lead_is_member` ensures a team lead is always a member of that team), `internal_team_members`, `team_lead_nudges`.
- **Work & Performance**: `tasks` (typed `deadline_at TIMESTAMPTZ` + sync trigger), `task_submission_events`, `notes`, `member_evaluations`, `member_custom_fields`, `member_infinite_bonus_events` (append-only).
- **Communications & Settings**: `announcements`, `whatsapp_settings`, `whatsapp_campaigns`, `whatsapp_delivery_items`, `reminder_settings`, `task_reminder_logs`, `message_templates`, `platform_settings`.
- **Immutable Audit Trail**: `admin_audit_logs` (statement-level `BEFORE UPDATE OR DELETE OR TRUNCATE` trigger blocks all mutations even for superusers; reads restricted to owner via `get_admin_audit_logs()`).

### V4 Feature Tables (Introduced in `0035`–`0038` / `20260101000005`–`20260101000008`)
- **Team Resources / Knowledge Hub (`0035`)**: `public.team_resources` (global or `internal_teams`-scoped links & private files) + private storage bucket `team-resources` accessed via short-lived signed URLs from the `team-resources` Edge Function.
- **Polls & Quick Forms (`0036`)**: 3NF `public.polls`, `public.poll_target_teams`, `public.poll_options`, `public.poll_votes` (composite FK `(poll_id, option_id)` prevents cross-poll option injection; `get_poll_analytics()` computes non-voters for one-click WhatsApp reminders).
- **Leave / Excuse Requests (`0036`)**: `public.member_leave_requests` + `private.is_member_on_approved_leave()` integrated into `public.claim_task_reminder()` and `reminderScheduler.ts` to pause automated WhatsApp/Push reminders strictly during approved Cairo-timezone leave windows.
- **Badges, Certificates & Unified Notifications (`0037`)**: `public.badge_definitions`, `public.member_badges` (deterministic triggers + backfill), `public.member_certificates` (unique `WSL-YYYYMM-XXXXXXXX` verification codes + zero-PII `verify_certificate_code()`), and `public.member_notification_reads` + `public.get_member_notifications()`.

### Views (`SECURITY INVOKER`)
- `public.v_member_rankings` (`security_invoker = true`) — aggregates `bonus_ledger` and `task_assignments` per member while respecting caller RLS.
- `public.v_team_performance` (`security_invoker = true`) — pre-aggregates per-member assignments & bonus before team rollup (zero Cartesian fan-out) while respecting caller RLS.
- `public.v_team_analytics` (`security_invoker = true`, `0038`) — compares internal teams across on-time delivery rate, approval rate, revision averages, active leave counts, average bonus per member, and formal evaluation scores without fan-out.

---

## 3. Security & RLS Model

1. **RLS enabled on 100% of `public` tables** — verified by pgTAP `01_schema_invariants.test.sql`.
2. **Zero `TRUNCATE`, `TRIGGER`, or `REFERENCES` grants** to `PUBLIC`, `anon`, or `authenticated` — eliminates RLS bypass via `TRUNCATE`.
3. **Private helper schema (`private`)** — excluded from PostgREST (`supabase/config.toml` exposes only `["public", "graphql_public"]`). Helpers (`private.is_owner()`, `private.is_admin()`, `private.has_permission()`, `private.has_any_permission()`) wrap `(SELECT auth.uid())` so PostgreSQL caches the InitPlan once per statement.
4. **Role source of truth**: `public.admin_accounts` (never `auth.users.raw_user_meta_data`, which is user-editable).
5. **RPC-only fail-closed tables**: `admin_accounts`, `admin_audit_logs`, `member_device_sessions`, `member_infinite_bonus_events`, `member_notification_reads`, `member_push_subscriptions`, `message_templates`, `platform_settings`, `reminder_settings`, `task_reminder_logs`, `task_submission_events`, `team_lead_nudges`, `whatsapp_campaigns`, `whatsapp_delivery_items`, `whatsapp_settings` have RLS enabled with **zero direct-client policies** and `REVOKE ALL` from `PUBLIC, anon, authenticated`. All access goes through audited `SECURITY DEFINER` RPCs with `SET search_path = ''` or `service_role`.
6. **Email-Only Member Login (Intentional Product Trade-Off)**:
   - Members sign in with their registered email only (**no OTP / password**), calling `public.lookup_member_by_email(p_email, p_device_token)`.
   - The database hashes `p_device_token` with SHA-256 (`extensions.digest`) and binds it in `member_device_sessions`. Every member RPC (`get_member_tasks`, `submit_task_status`, `get_member_bonus_total`, `get_member_announcements`, `save_push_subscription`, `get_member_resources`, `get_member_polls`, `submit_leave_request`, `get_member_badges`, `get_member_certificates`, `get_member_notifications`, `get_member_bonus_statement`, `team_lead_*`) requires `assert_member_device(p_member_id, p_device_token)`, blocking cross-member BOLA and anonymous tampering.
   - **Trade-off**: Because email lookup has no second factor, knowing a member's email allows binding a new device token. Admin/Owner portals require full Supabase Auth email + password (with HaveIBeenPwned leaked password protection enabled in `supabase/config.toml`).

---

## 4. Local Development Setup

### Prerequisites
- [Docker Desktop / Docker Engine](https://docs.docker.com/get-docker/)
- [Supabase CLI](https://supabase.com/docs/guides/cli) (`npx supabase --version`)
- Node.js 22+

### Boot & Verify Locally
```bash
# 1. Start local Supabase stack (Postgres, Auth, PostgREST, Storage, Studio)
npx supabase start

# 2. Apply all migrations in supabase/migrations/ and load synthetic supabase/seed.sql
npx supabase db reset

# 3. Run the automated pgTAP database test suite (95 assertions across 5 suites)
npx supabase test db

# 4. Run Supabase database linter
npx supabase db lint --level warning

# 5. Regenerate TypeScript types from the local schema
npx supabase gen types typescript --local > frontend/src/types/supabase.generated.ts
```

### Demo Accounts Seeded by `supabase/seed.sql`
| Role | Email | Auth Method |
|---|---|---|
| Owner | `owner.demo@wasla.example` | Password: `DemoOwner123!` |
| Full Admin | `admin.demo@wasla.example` | Password: `DemoAdmin123!` |
| Tasks-Only Admin | `tasks-admin.demo@wasla.example` | Password: `DemoTasks123!` |
| Team Lead | `lead.demo@wasla.example` | Email-only portal (`demo-device-token-lead`) |
| Member A | `member-a.demo@wasla.example` | Email-only portal (`demo-device-token-a`) |
| Member B | `member-b.demo@wasla.example` | Email-only portal (`demo-device-token-b`) |

---

## 5. Contribution Rules for Database Changes

Every pull request that modifies database schema, functions, triggers, or policies **MUST**:
1. Add an ordered, idempotent migration in both `backend/migrations/` (registered in `frontend/scripts/run-migrations.mjs` and `backend/migrations/manifest.json`) and `supabase/migrations/YYYYMMDDHHMMSS_<name>.sql`.
2. Mark any destructive SQL (`DROP`, column type rewrite) with `-- DESTRUCTIVE` and include backup + rollback instructions in the PR description.
3. Add or update pgTAP tests under `supabase/tests/database/*.test.sql` covering both **allowed** and **denied** cases for every affected role.
4. Keep `SET search_path = ''` on every `SECURITY DEFINER` function, enable RLS on every new `public` table, index every new foreign key (non-partial B-tree), and never hardcode emails, UUIDs, secrets, or project refs.
5. Pass CI (`supabase db reset`, `supabase db lint`, `supabase test db`, `squawk`, `npm --prefix frontend run migrate:check`, and `npm --prefix frontend run test:security`).

---

## 6. Migration chains, production history, and drift repair

Wasla has two intentionally different application paths:

| Path | Source of truth | Used by | Notes |
|---|---|---|---|
| Production/manual | `backend/migrations/0001..0038` | `frontend/scripts/run-migrations.mjs` for the ordered file manifest and manual SQL bundles | Production history currently contains `0001..0028`; `0029..0038` were applied manually through the Supabase SQL editor. Never re-run those DDL bundles just to repair history. |
| Reset/fresh install | `supabase/migrations/20260101000001..08` | `supabase db reset` and CI | This is the consolidated, transaction-safe fork used for a from-scratch database. `20260101000001` contains the baseline through `0028`; `20260101000002` carries the `0029..0032` objects; `20260101000003..08` carry `0033..0038`. |

The 0029–0038 audit compared tables, columns, constraints, indexes, functions and signatures, views, policies, triggers, grants, storage buckets, and scheduled-job references in the manual files with the consolidated chain. The consolidated chain contains every audited object. The only differences in the 0029–0032 sections are the expected outer transaction wrappers: the consolidated fork owns one transaction per reset migration instead of repeating `BEGIN`/`COMMIT` around each embedded source file. The mapping and checksums are recorded in `backend/migrations/manifest.json`.

### Applying production migrations

For a new production change, review and apply the next numbered SQL file (or its explicitly documented `apply_*.sql` bundle) using a privileged Supabase SQL-editor session or the approved migration operator. Record the exact numbered version in `supabase_migrations.schema_migrations` only after the SQL has completed successfully. Do not use the frontend anon key, an application RPC, or a remote database connection from the scratch harness.

### Repairing 0029–0038 history

After confirming that the 0029–0038 objects already exist in production, a migration administrator may review and run `backend/migrations/repair_history_0029_0038.sql` once. It performs idempotent `INSERT ... ON CONFLICT (version) DO NOTHING` writes to the exact `supabase_migrations.schema_migrations(version, name, statements)` table used by Supabase and the migration runner. It writes one row for each manual version and then emits a per-object verification result plus a fail-closed check for representative objects in every migration. The repair file records history only; it does not apply DDL and must never be run against production without the parent engineer's review.

### Scratch-install verification

`supabase/tests/scratch-install.sh` creates an isolated temporary PostgreSQL cluster, stubs only the Auth, Storage, extension, role, and migration-history objects required by the consolidated SQL, applies all eight files in lexical order, and verifies representative objects and buckets. It never contacts Supabase. Run it from the repository root with:

```bash
supabase/tests/scratch-install.sh
# Optional, when the distro package is available:
INSTALL_PGTAP=1 supabase/tests/scratch-install.sh
```

The optional pgTAP mode installs the local PostgreSQL pgTAP package when possible and runs `supabase/tests/database/*.test.sql` through `pg_prove`; otherwise the harness reports that pgTAP was unavailable while still completing the schema install check.
