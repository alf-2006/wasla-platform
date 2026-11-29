-- ============================================================================
-- 01_schema_invariants.test.sql (pgTAP)
-- Verifies non-negotiable PostgreSQL / Supabase schema & security invariants:
--   1. Every table in `public` has Row Level Security enabled.
--   2. Zero `TRUNCATE`, `TRIGGER`, or `REFERENCES` grants for PUBLIC/anon/authenticated.
--   3. Zero `SECURITY DEFINER` functions in `public` or `private` lack empty `search_path`.
--   4. Zero extensions installed directly in `public` (pgcrypto/uuid-ossp live in `extensions`).
--   5. Zero unindexed foreign keys across `public` (non-partial B-tree covering every FK).
--   6. All 7 normalized 3NF tables, ENUMs, primary keys, and `security_invoker=true` views exist.
--   7. Legacy drift tables/functions are absent.
-- ============================================================================
BEGIN;
SELECT plan(14);

-- 1. Every public table has RLS enabled
SELECT is(
  (SELECT count(*)::INT FROM pg_tables WHERE schemaname = 'public' AND NOT rowsecurity),
  0,
  'Every table in public schema must have RLS enabled'
);

-- 2. Zero dangerous TRUNCATE/TRIGGER/REFERENCES privileges on public tables for client roles
SELECT is(
  (
    SELECT count(*)::INT
    FROM information_schema.table_privileges
    WHERE table_schema = 'public'
      AND grantee IN ('PUBLIC', 'anon', 'authenticated')
      AND privilege_type IN ('TRUNCATE', 'TRIGGER', 'REFERENCES')
  ),
  0,
  'No PUBLIC/anon/authenticated role holds TRUNCATE, TRIGGER, or REFERENCES on any public table'
);

-- 3. Every SECURITY DEFINER function in public/private has empty search_path
SELECT is(
  (
    SELECT count(*)::INT
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    LEFT JOIN pg_depend d ON d.objid = p.oid AND d.deptype = 'e'
    WHERE n.nspname IN ('public', 'private')
      AND p.prosecdef
      AND d.objid IS NULL
      AND (
        p.proconfig IS NULL
        OR NOT ('search_path=' = ANY(p.proconfig) OR 'search_path=""' = ANY(p.proconfig))
      )
  ),
  0,
  'All user SECURITY DEFINER functions in public and private set search_path = ""'
);

-- 4. pgcrypto and uuid-ossp are NOT installed in public schema
SELECT is(
  (
    SELECT count(*)::INT
    FROM pg_extension e
    JOIN pg_namespace n ON n.oid = e.extnamespace
    WHERE e.extname IN ('pgcrypto', 'uuid-ossp') AND n.nspname = 'public'
  ),
  0,
  'pgcrypto and uuid-ossp must not be installed in public schema'
);

-- 5. Zero unindexed foreign keys in public (matches Supabase Advisor 0001_unindexed_foreign_keys)
SELECT is(
  (
    WITH fks AS (
      SELECT c.conrelid, c.conname, c.conkey
      FROM pg_constraint c
      JOIN pg_namespace n ON n.oid = c.connamespace
      WHERE c.contype = 'f' AND n.nspname = 'public'
    )
    SELECT count(*)::INT
    FROM fks f
    WHERE NOT EXISTS (
      SELECT 1 FROM pg_index i
      WHERE i.indrelid = f.conrelid
        AND i.indisvalid
        AND i.indpred IS NULL
        AND (string_to_array(i.indkey::text, ' ')::int2[])[1:array_length(f.conkey, 1)] = f.conkey
    )
  ),
  0,
  'Every foreign key in public schema has a non-partial covering index'
);

-- 6. Private helper schema exists and is not granted to anon/PUBLIC
SELECT ok(
  EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'private'),
  'private helper schema exists'
);

SELECT ok(
  NOT has_schema_privilege('anon', 'private', 'USAGE'),
  'anon has no USAGE privilege on private schema'
);

-- 7. All 7 normalized 3NF tables exist with primary keys
SELECT is(
  (
    SELECT count(*)::INT
    FROM pg_tables t
    JOIN pg_constraint c ON c.conrelid = (quote_ident(t.schemaname) || '.' || quote_ident(t.tablename))::regclass
    WHERE t.schemaname = 'public'
      AND c.contype = 'p'
      AND t.tablename IN (
        'task_target_teams', 'task_assignments', 'bonus_ledger',
        'announcement_targets', 'announcement_receipts',
        'member_push_subscriptions', 'member_custom_field_values'
      )
  ),
  7,
  'All 7 normalized 3NF tables exist with primary keys'
);

-- 8. Closed domain ENUMs exist
SELECT ok(
  to_regtype('public.task_assignment_status') IS NOT NULL
  AND to_regtype('public.bonus_source_type') IS NOT NULL,
  'Domain ENUM types task_assignment_status and bonus_source_type exist'
);

-- 9. Views enforce security_invoker = true
SELECT is(
  (
    SELECT count(*)::INT
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relname IN ('v_member_rankings', 'v_team_performance')
      AND c.relkind = 'v'
      AND 'security_invoker=true' = ANY(COALESCE(c.reloptions, ARRAY[]::text[]))
  ),
  2,
  'v_member_rankings and v_team_performance enforce security_invoker = true'
);

-- 10. member_push_subscriptions is completely hidden from anon and authenticated
SELECT ok(
  NOT has_table_privilege('anon', 'public.member_push_subscriptions', 'SELECT')
  AND NOT has_table_privilege('authenticated', 'public.member_push_subscriptions', 'SELECT'),
  'member_push_subscriptions is strictly restricted to service_role'
);

-- 11. Single-owner unique partial index exists on admin_accounts
SELECT ok(
  EXISTS (
    SELECT 1 FROM pg_indexes
    WHERE schemaname = 'public' AND tablename = 'admin_accounts'
      AND indexname = 'admin_accounts_single_owner'
  ),
  'admin_accounts_single_owner unique partial index exists'
);

-- 12. Case-insensitive email uniqueness index exists on members
SELECT ok(
  EXISTS (
    SELECT 1 FROM pg_indexes
    WHERE schemaname = 'public' AND tablename = 'members'
      AND indexname = 'idx_members_email_lower_uniq'
  ),
  'idx_members_email_lower_uniq case-insensitive unique index exists'
);

-- 13. Legacy drift tables & functions are absent
SELECT ok(
  to_regclass('public.branding_settings') IS NULL
  AND to_regclass('public.admin_emails') IS NULL
  AND to_regprocedure('public.get_groq_key()') IS NULL
  AND to_regprocedure('public.delete_old_members()') IS NULL,
  'Legacy production drift tables and functions do not exist'
);

SELECT * FROM finish();
ROLLBACK;
