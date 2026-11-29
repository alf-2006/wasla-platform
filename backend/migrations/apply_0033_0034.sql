-- ============================================================================
-- Wasla Combined Idempotent Migration Bundle (0033 + 0034)
-- Hardening security posture, cleaning legacy drift, indexing all FKs, and
-- adding 1NF / 2NF / 3NF normalized tables + SECURITY INVOKER views.
--
-- IMPORTANT: Take a Supabase backup / pg_dump before running on production.
-- Safe to re-run (idempotent) and reloads PostgREST schema cache at the end.
-- ============================================================================

-- >>>>>>>>>>>>>>>>>>>> backend/migrations/0033_security_hardening_and_drift_cleanup.sql <<<<<<<<<<<<<<<<<<<<
-- ============================================================================
-- 0033_security_hardening_and_drift_cleanup.sql
-- Hardening security posture, cleaning legacy production drift, indexing all
-- 18 unindexed FKs, removing 6.9 MB unused GIN bloat, introducing the private
-- helper schema with InitPlan-cached (SELECT auth.uid()), and splitting all
-- RLS policies explicitly per operation.
--
-- Preserves:
--   • Email-only member login (lookup_member_by_email + member_device_sessions)
--   • All existing rows in public.tasks (including historical [[WASLA_...]] rows)
--   • Full compatibility with existing frontend, whatsapp-bridge & Edge Functions
--
-- Safe & Idempotent. Take a pg_dump / Supabase backup before applying due to
-- -- DESTRUCTIVE drops of confirmed obsolete drift objects.
-- ============================================================================
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';

-- ============================================================================
-- 1. Private schema for internal RLS & trigger helpers (not exposed by PostgREST)
-- ============================================================================
CREATE SCHEMA IF NOT EXISTS private;
REVOKE ALL ON SCHEMA private FROM PUBLIC, anon, authenticated;
GRANT USAGE ON SCHEMA private TO authenticated, service_role;

CREATE OR REPLACE FUNCTION private.is_owner()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.admin_accounts AS a
    WHERE a.user_id = (SELECT auth.uid())
      AND a.role = 'owner'
  );
$$;

CREATE OR REPLACE FUNCTION private.is_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.admin_accounts AS a
    WHERE a.user_id = (SELECT auth.uid())
      AND a.role IN ('owner', 'admin')
  );
$$;

CREATE OR REPLACE FUNCTION private.has_permission(p_permission TEXT)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT CASE
    WHEN p_permission = ANY (ARRAY[
      'dashboard', 'members', 'tasks', 'ranking', 'notes',
      'evaluations', 'announcements', 'whatsapp', 'ai_assistant'
    ])
    THEN EXISTS (
      SELECT 1
      FROM public.admin_accounts AS a
      WHERE a.user_id = (SELECT auth.uid())
        AND (
          a.role = 'owner'
          OR (
            a.role = 'admin'
            AND a.permissions @> pg_catalog.jsonb_build_object(p_permission, true)
          )
        )
    )
    ELSE false
  END;
$$;

CREATE OR REPLACE FUNCTION private.has_any_permission(p_permissions TEXT[])
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.admin_accounts AS a
    WHERE a.user_id = (SELECT auth.uid())
      AND (
        a.role = 'owner'
        OR (
          a.role = 'admin'
          AND EXISTS (
            SELECT 1
            FROM pg_catalog.unnest(p_permissions) AS perm(p)
            WHERE perm.p = ANY (ARRAY[
              'dashboard', 'members', 'tasks', 'ranking', 'notes',
              'evaluations', 'announcements', 'whatsapp', 'ai_assistant'
            ])
              AND a.permissions @> pg_catalog.jsonb_build_object(perm.p, true)
          )
        )
      )
  );
$$;

CREATE OR REPLACE FUNCTION private.set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  NEW.updated_at := pg_catalog.now();
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION private.is_owner() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION private.is_admin() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION private.has_permission(TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION private.has_any_permission(TEXT[]) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION private.set_updated_at() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.is_owner() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.is_admin() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.has_permission(TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.has_any_permission(TEXT[]) TO authenticated, service_role;

-- Update public auth wrappers to delegate to InitPlan-cached private helpers
CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$ SELECT private.is_admin(); $$;

CREATE OR REPLACE FUNCTION public.is_platform_owner()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$ SELECT private.is_owner(); $$;

CREATE OR REPLACE FUNCTION public.has_admin_permission(p_permission TEXT)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$ SELECT private.has_permission(p_permission); $$;

REVOKE ALL ON FUNCTION public.is_admin() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.is_platform_owner() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.has_admin_permission(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_admin() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_platform_owner() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.has_admin_permission(TEXT) TO authenticated, service_role;

-- ============================================================================
-- 2. Strip ALL direct table privileges from PUBLIC & anon (anon uses audited RPCs)
--    and strip TRUNCATE / TRIGGER / REFERENCES from authenticated
--    (In PostgreSQL, TRUNCATE completely bypasses Row Level Security!)
--    then establish explicit least-privilege CRUD grants on RLS-protected tables.
-- ============================================================================
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC, anon;
REVOKE TRUNCATE, TRIGGER, REFERENCES ON ALL TABLES IN SCHEMA public FROM PUBLIC, anon, authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON
  public.members,
  public.tasks,
  public.notes,
  public.announcements,
  public.member_custom_fields,
  public.member_evaluations,
  public.member_registration_invites
TO authenticated;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO authenticated;

-- ============================================================================
-- 3. Drop confirmed legacy production drift & harden Vault reader for wasla-ai
-- ============================================================================
-- Drop legacy tables first so dependent policies (e.g. branding_settings -> is_owner()) are cleared cleanly
-- DESTRUCTIVE
-- squawk-ignore ban-drop-table
DROP TABLE IF EXISTS public.branding_settings CASCADE;
-- DESTRUCTIVE
-- squawk-ignore ban-drop-table
DROP TABLE IF EXISTS public.admin_emails CASCADE;
-- DESTRUCTIVE
-- squawk-ignore ban-drop-function
DROP FUNCTION IF EXISTS public.get_groq_key();
-- DESTRUCTIVE
-- squawk-ignore ban-drop-function
DROP FUNCTION IF EXISTS public.delete_old_members();
-- DESTRUCTIVE
-- squawk-ignore ban-drop-function
DROP FUNCTION IF EXISTS public.update_branding_settings(text,text,text,text,text,text,text,text);
-- DESTRUCTIVE
-- squawk-ignore ban-drop-function
DROP FUNCTION IF EXISTS public.is_owner();
-- DESTRUCTIVE
DROP TRIGGER IF EXISTS trg_tasks_guard_anon ON public.tasks;
-- DESTRUCTIVE
-- squawk-ignore ban-drop-function
DROP FUNCTION IF EXISTS public.guard_anon_tracking_update();
-- DESTRUCTIVE
-- squawk-ignore ban-drop-function
DROP FUNCTION IF EXISTS public.get_member_bonus_total(text);

-- Keep get_groq_key_from_vault() & set_groq_key() working for wasla-ai (service_role only) with empty search_path
CREATE OR REPLACE FUNCTION public.get_groq_key_from_vault()
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_secret TEXT;
BEGIN
  IF pg_catalog.to_regclass('vault.decrypted_secrets') IS NULL THEN
    RETURN NULL;
  END IF;
  EXECUTE 'SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = ''groq_api_key'' LIMIT 1'
    INTO v_secret;
  RETURN v_secret;
END;
$$;
REVOKE ALL ON FUNCTION public.get_groq_key_from_vault() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_groq_key_from_vault() TO service_role;

CREATE OR REPLACE FUNCTION public.set_groq_key(p_key TEXT)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_id UUID;
BEGIN
  IF pg_catalog.to_regclass('vault.decrypted_secrets') IS NULL THEN
    RAISE EXCEPTION 'VAULT_UNAVAILABLE: vault schema is not installed in this database.';
  END IF;
  EXECUTE 'SELECT id FROM vault.decrypted_secrets WHERE name = ''groq_api_key'' LIMIT 1' INTO v_id;
  IF v_id IS NOT NULL THEN
    EXECUTE 'SELECT vault.delete_secret($1)' USING v_id;
  END IF;
  EXECUTE 'SELECT vault.create_secret($1, ''groq_api_key'')' USING p_key;
END;
$$;
REVOKE ALL ON FUNCTION public.set_groq_key(TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.set_groq_key(TEXT) TO service_role;

-- Harden update_member_readiness to empty search_path (eliminates remaining mutable search_path)
CREATE OR REPLACE FUNCTION public.update_member_readiness(
  p_member_id BIGINT,
  p_device_token TEXT,
  p_can_go BOOLEAN
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF p_can_go IS NULL THEN
    RAISE EXCEPTION 'INVALID_VALUE: قيمة الجاهزية غير صالحة.';
  END IF;
  PERFORM public.assert_member_device(p_member_id, p_device_token);
  UPDATE public.members SET can_go_alexandria = p_can_go WHERE id = p_member_id;
  RETURN true;
END;
$$;
REVOKE ALL ON FUNCTION public.update_member_readiness(BIGINT, TEXT, BOOLEAN) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.update_member_readiness(BIGINT, TEXT, BOOLEAN) TO anon, authenticated;

-- Upgrade lookup_member_by_email (email-only login without OTP) to use case-insensitive
-- idx_members_email_lower_uniq index lookup so mixed-case member emails always match cleanly
CREATE OR REPLACE FUNCTION public.lookup_member_by_email(
  p_email TEXT,
  p_device_token TEXT DEFAULT NULL
)
RETURNS TABLE (
  id BIGINT,
  created_at TIMESTAMPTZ,
  email TEXT,
  full_name TEXT,
  completion_rank INT,
  bio TEXT,
  device TEXT,
  meeting_attendance TEXT,
  work_status TEXT,
  can_go_alexandria BOOLEAN
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_member_id BIGINT;
  v_token_hash TEXT;
BEGIN
  IF p_email IS NULL OR pg_catalog.char_length(pg_catalog.btrim(p_email)) = 0 OR pg_catalog.char_length(p_email) > 254 THEN
    RETURN;
  END IF;

  SELECT m.id INTO v_member_id
  FROM public.members AS m
  WHERE pg_catalog.lower(pg_catalog.btrim(m.email)) = pg_catalog.lower(pg_catalog.btrim(p_email))
  LIMIT 1;

  IF v_member_id IS NULL THEN
    RETURN;
  END IF;

  IF p_device_token IS NOT NULL THEN
    IF pg_catalog.btrim(p_device_token) = '' OR pg_catalog.char_length(p_device_token) > 128 THEN
      RAISE EXCEPTION 'DEVICE_REQUIRED: رمز الجهاز غير صالح.';
    END IF;

    v_token_hash := pg_catalog.encode(
      extensions.digest(pg_catalog.convert_to(p_device_token, 'UTF8'), 'sha256'),
      'hex'
    );

    DELETE FROM public.member_device_sessions AS s
    WHERE s.member_id = v_member_id
      AND s.last_seen_at < pg_catalog.now() - INTERVAL '90 days';

    INSERT INTO public.member_device_sessions (member_id, token_hash, created_at, last_seen_at)
    VALUES (v_member_id, v_token_hash, pg_catalog.now(), pg_catalog.now())
    ON CONFLICT (member_id, token_hash)
    DO UPDATE SET last_seen_at = EXCLUDED.last_seen_at;
  END IF;

  RETURN QUERY
  SELECT
    m.id, m.created_at, m.email, m.full_name, m.completion_rank,
    m.bio, m.device, m.meeting_attendance, m.work_status, m.can_go_alexandria
  FROM public.members AS m
  WHERE m.id = v_member_id;
END;
$$;
REVOKE ALL ON FUNCTION public.lookup_member_by_email(TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.lookup_member_by_email(TEXT, TEXT) TO anon, authenticated;

-- ============================================================================
-- 4. Drop unused bloated GIN indexes (idx_announcements_receipts = 6.9 MB bloat, 0 scans)
-- ============================================================================
-- DESTRUCTIVE
-- squawk-ignore require-concurrent-index-deletion
DROP INDEX IF EXISTS public.idx_announcements_receipts;
-- DESTRUCTIVE
-- squawk-ignore require-concurrent-index-deletion
DROP INDEX IF EXISTS public.idx_announcements_audience;
-- DESTRUCTIVE
-- squawk-ignore require-concurrent-index-deletion
DROP INDEX IF EXISTS public.idx_members_custom_fields;

-- Ensure notes.created_by exists consistently across Track A and Track B (NOT VALID -> VALIDATE avoids table scan lock)
ALTER TABLE public.notes ADD COLUMN IF NOT EXISTS created_by UUID;
DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'notes_created_by_fkey' AND conrelid = 'public.notes'::regclass
  ) THEN
    ALTER TABLE public.notes
      ADD CONSTRAINT notes_created_by_fkey
      FOREIGN KEY (created_by) REFERENCES auth.users(id) ON DELETE SET NULL NOT VALID;
    ALTER TABLE public.notes VALIDATE CONSTRAINT notes_created_by_fkey;
  END IF;
END $$;

-- ============================================================================
-- 5. Covering B-tree indexes for all 18 unindexed FKs + notes.created_by
--    (Non-partial B-tree so PostgreSQL & Supabase Performance Advisor indpred IS NULL
--     recognizes every single FK as covered -> 0 unindexed_foreign_keys lints)
-- ============================================================================
CREATE INDEX IF NOT EXISTS idx_admin_accounts_created_by
  ON public.admin_accounts (created_by);
CREATE INDEX IF NOT EXISTS idx_internal_teams_created_by
  ON public.internal_teams (created_by);
CREATE INDEX IF NOT EXISTS idx_internal_teams_lead_member
  ON public.internal_teams (id, lead_member_id);
CREATE INDEX IF NOT EXISTS idx_member_custom_fields_created_by
  ON public.member_custom_fields (created_by);
CREATE INDEX IF NOT EXISTS idx_member_evaluations_bonus_note
  ON public.member_evaluations (bonus_note_id);
CREATE INDEX IF NOT EXISTS idx_member_evaluations_created_by
  ON public.member_evaluations (created_by);
CREATE INDEX IF NOT EXISTS idx_member_reg_invites_created_by
  ON public.member_registration_invites (created_by);
CREATE INDEX IF NOT EXISTS idx_member_reg_invites_member
  ON public.member_registration_invites (registered_member_id);
CREATE INDEX IF NOT EXISTS idx_notes_created_by
  ON public.notes (created_by);
CREATE INDEX IF NOT EXISTS idx_notes_source_member
  ON public.notes (source_member_id);
CREATE INDEX IF NOT EXISTS idx_task_reminder_logs_member
  ON public.task_reminder_logs (member_id);
CREATE INDEX IF NOT EXISTS idx_task_sub_events_actor_member
  ON public.task_submission_events (actor_member_id);
CREATE INDEX IF NOT EXISTS idx_task_sub_events_member
  ON public.task_submission_events (member_id);
CREATE INDEX IF NOT EXISTS idx_tasks_created_by_team
  ON public.tasks (created_by_team_id);
CREATE INDEX IF NOT EXISTS idx_team_lead_nudges_lead
  ON public.team_lead_nudges (lead_member_id);
CREATE INDEX IF NOT EXISTS idx_team_lead_nudges_team
  ON public.team_lead_nudges (team_id);
CREATE INDEX IF NOT EXISTS idx_wa_campaigns_source_ann
  ON public.whatsapp_campaigns (source_announcement_id);
CREATE INDEX IF NOT EXISTS idx_wa_campaigns_source_task
  ON public.whatsapp_campaigns (source_task_id);
CREATE INDEX IF NOT EXISTS idx_wa_delivery_items_member
  ON public.whatsapp_delivery_items (member_id);

-- Case-insensitive email uniqueness guard on members
CREATE UNIQUE INDEX IF NOT EXISTS idx_members_email_lower_uniq
  ON public.members (lower(btrim(email)))
  WHERE email IS NOT NULL;

-- ============================================================================
-- 6. Consistent updated_at columns + triggers + typed tasks.deadline_at
-- ============================================================================
ALTER TABLE public.members ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();
ALTER TABLE public.tasks ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();
ALTER TABLE public.tasks ADD COLUMN IF NOT EXISTS deadline_at TIMESTAMPTZ;
ALTER TABLE public.notes ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();
ALTER TABLE public.announcements ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();
ALTER TABLE public.member_evaluations ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();

-- Neutral open-source default for evaluator_name
ALTER TABLE public.member_evaluations ALTER COLUMN evaluator_name SET DEFAULT 'الإدارة';

-- Helper to keep tasks.deadline_at synced with legacy deadline_date text
CREATE OR REPLACE FUNCTION private.sync_task_deadline_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF NOT COALESCE(NEW.has_deadline, false) OR COALESCE(pg_catalog.btrim(NEW.deadline_date), '') = '' THEN
    NEW.deadline_at := NULL;
  ELSIF NEW.deadline_date ~ '^\d{4}-\d{2}-\d{2}$' THEN
    NEW.deadline_at := ((NEW.deadline_date::DATE + 1)::TIMESTAMP AT TIME ZONE 'Africa/Cairo') - INTERVAL '1 second';
  ELSE
    BEGIN
      NEW.deadline_at := NEW.deadline_date::TIMESTAMPTZ;
    EXCEPTION WHEN OTHERS THEN
      NEW.deadline_at := NULL;
    END;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION private.sync_task_deadline_at() FROM PUBLIC, anon, authenticated;

-- Backfill deadline_at on existing tasks with deadlines
UPDATE public.tasks
SET deadline_at = CASE
  WHEN NOT COALESCE(has_deadline, false) OR COALESCE(btrim(deadline_date), '') = '' THEN NULL
  WHEN deadline_date ~ '^\d{4}-\d{2}-\d{2}$' THEN ((deadline_date::DATE + 1)::TIMESTAMP AT TIME ZONE 'Africa/Cairo') - INTERVAL '1 second'
  WHEN deadline_date ~ '^\d{4}-\d{2}-\d{2}[T ]' THEN deadline_date::TIMESTAMPTZ
  ELSE NULL
END
WHERE has_deadline = true AND deadline_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_tasks_open_deadline_at
  ON public.tasks (deadline_at)
  WHERE has_deadline = true AND deadline_at IS NOT NULL;

DROP TRIGGER IF EXISTS trg_tasks_sync_deadline_at ON public.tasks;
CREATE TRIGGER trg_tasks_sync_deadline_at
  BEFORE INSERT OR UPDATE OF has_deadline, deadline_date ON public.tasks
  FOR EACH ROW EXECUTE FUNCTION private.sync_task_deadline_at();

DROP TRIGGER IF EXISTS trg_members_updated_at ON public.members;
CREATE TRIGGER trg_members_updated_at BEFORE UPDATE ON public.members
  FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();

DROP TRIGGER IF EXISTS trg_tasks_updated_at ON public.tasks;
CREATE TRIGGER trg_tasks_updated_at BEFORE UPDATE ON public.tasks
  FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();

DROP TRIGGER IF EXISTS trg_notes_updated_at ON public.notes;
CREATE TRIGGER trg_notes_updated_at BEFORE UPDATE ON public.notes
  FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();

DROP TRIGGER IF EXISTS trg_announcements_updated_at ON public.announcements;
CREATE TRIGGER trg_announcements_updated_at BEFORE UPDATE ON public.announcements
  FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();

DROP TRIGGER IF EXISTS trg_member_evaluations_updated_at ON public.member_evaluations;
CREATE TRIGGER trg_member_evaluations_updated_at BEFORE UPDATE ON public.member_evaluations
  FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();

-- ============================================================================
-- 7. Optimize RLS policies: single private.has_any_permission() call & explicit
--    per-operation policies (replaces 8x OR-chains and FOR ALL policies)
-- ============================================================================
-- members
DROP POLICY IF EXISTS "Admin read members by feature" ON public.members;
CREATE POLICY "Admin read members by feature" ON public.members
  FOR SELECT TO authenticated
  USING (private.has_any_permission(ARRAY['dashboard','members','tasks','ranking','notes','evaluations','announcements','whatsapp','ai_assistant']));

DROP POLICY IF EXISTS "Admin insert members" ON public.members;
CREATE POLICY "Admin insert members" ON public.members
  FOR INSERT TO authenticated
  WITH CHECK (private.has_permission('members'));

DROP POLICY IF EXISTS "Admin update members" ON public.members;
CREATE POLICY "Admin update members" ON public.members
  FOR UPDATE TO authenticated
  USING (private.has_permission('members'))
  WITH CHECK (private.has_permission('members'));

DROP POLICY IF EXISTS "Admin delete members" ON public.members;
CREATE POLICY "Admin delete members" ON public.members
  FOR DELETE TO authenticated
  USING (private.has_permission('members'));

-- internal_teams & internal_team_members
DROP POLICY IF EXISTS "Admins read internal teams" ON public.internal_teams;
CREATE POLICY "Admins read internal teams" ON public.internal_teams
  FOR SELECT TO authenticated
  USING (private.has_any_permission(ARRAY['members','dashboard','tasks','ranking','notes','announcements','whatsapp','evaluations']));

DROP POLICY IF EXISTS "Admins delete internal teams" ON public.internal_teams;
CREATE POLICY "Admins delete internal teams" ON public.internal_teams
  FOR DELETE TO authenticated
  USING (private.has_permission('members'));

DROP POLICY IF EXISTS "Admins read internal team members" ON public.internal_team_members;
CREATE POLICY "Admins read internal team members" ON public.internal_team_members
  FOR SELECT TO authenticated
  USING (private.has_any_permission(ARRAY['members','dashboard','tasks','ranking','notes','announcements','whatsapp','evaluations']));

-- member_custom_fields
DROP POLICY IF EXISTS "Admin read member custom fields" ON public.member_custom_fields;
CREATE POLICY "Admin read member custom fields" ON public.member_custom_fields
  FOR SELECT TO authenticated
  USING (private.has_any_permission(ARRAY['dashboard','members','tasks','ranking','notes','evaluations','announcements','whatsapp','ai_assistant']));

DROP POLICY IF EXISTS "Admin insert member custom fields" ON public.member_custom_fields;
CREATE POLICY "Admin insert member custom fields" ON public.member_custom_fields
  FOR INSERT TO authenticated
  WITH CHECK (private.has_permission('members'));

DROP POLICY IF EXISTS "Admin update member custom fields" ON public.member_custom_fields;
CREATE POLICY "Admin update member custom fields" ON public.member_custom_fields
  FOR UPDATE TO authenticated
  USING (private.has_permission('members'))
  WITH CHECK (private.has_permission('members'));

DROP POLICY IF EXISTS "Admin delete member custom fields" ON public.member_custom_fields;
CREATE POLICY "Admin delete member custom fields" ON public.member_custom_fields
  FOR DELETE TO authenticated
  USING (private.has_permission('members'));

-- member_evaluations (split FOR ALL into explicit SELECT/INSERT/UPDATE/DELETE)
DROP POLICY IF EXISTS "Admins manage member evaluations" ON public.member_evaluations;
DROP POLICY IF EXISTS "Admin select member evaluations" ON public.member_evaluations;
DROP POLICY IF EXISTS "Admin insert member evaluations" ON public.member_evaluations;
DROP POLICY IF EXISTS "Admin update member evaluations" ON public.member_evaluations;
DROP POLICY IF EXISTS "Admin delete member evaluations" ON public.member_evaluations;

CREATE POLICY "Admin select member evaluations" ON public.member_evaluations
  FOR SELECT TO authenticated
  USING (private.has_any_permission(ARRAY['evaluations','ranking','notes','members']));

CREATE POLICY "Admin insert member evaluations" ON public.member_evaluations
  FOR INSERT TO authenticated
  WITH CHECK (private.has_any_permission(ARRAY['evaluations','ranking','notes','members']));

CREATE POLICY "Admin update member evaluations" ON public.member_evaluations
  FOR UPDATE TO authenticated
  USING (private.has_any_permission(ARRAY['evaluations','ranking','notes','members']))
  WITH CHECK (private.has_any_permission(ARRAY['evaluations','ranking','notes','members']));

CREATE POLICY "Admin delete member evaluations" ON public.member_evaluations
  FOR DELETE TO authenticated
  USING (private.has_any_permission(ARRAY['evaluations','ranking','notes','members']));

-- member_registration_invites (split FOR ALL into explicit SELECT/INSERT/UPDATE/DELETE)
DROP POLICY IF EXISTS "Admin manage member invites" ON public.member_registration_invites;
DROP POLICY IF EXISTS "Admin select member invites" ON public.member_registration_invites;
DROP POLICY IF EXISTS "Admin insert member invites" ON public.member_registration_invites;
DROP POLICY IF EXISTS "Admin update member invites" ON public.member_registration_invites;
DROP POLICY IF EXISTS "Admin delete member invites" ON public.member_registration_invites;

CREATE POLICY "Admin select member invites" ON public.member_registration_invites
  FOR SELECT TO authenticated
  USING (private.has_permission('members'));

CREATE POLICY "Admin insert member invites" ON public.member_registration_invites
  FOR INSERT TO authenticated
  WITH CHECK (private.has_permission('members'));

CREATE POLICY "Admin update member invites" ON public.member_registration_invites
  FOR UPDATE TO authenticated
  USING (private.has_permission('members'))
  WITH CHECK (private.has_permission('members'));

CREATE POLICY "Admin delete member invites" ON public.member_registration_invites
  FOR DELETE TO authenticated
  USING (private.has_permission('members'));

-- tasks, notes, announcements
DROP POLICY IF EXISTS "Admin read tasks by feature" ON public.tasks;
CREATE POLICY "Admin read tasks by feature" ON public.tasks
  FOR SELECT TO authenticated
  USING (private.has_any_permission(ARRAY['dashboard','tasks','whatsapp','ai_assistant']));

DROP POLICY IF EXISTS "Admin read notes by feature" ON public.notes;
CREATE POLICY "Admin read notes by feature" ON public.notes
  FOR SELECT TO authenticated
  USING (private.has_any_permission(ARRAY['dashboard','ranking','notes']));

DROP POLICY IF EXISTS "Admin read announcements by feature" ON public.announcements;
CREATE POLICY "Admin read announcements by feature" ON public.announcements
  FOR SELECT TO authenticated
  USING (private.has_any_permission(ARRAY['dashboard','announcements']));

COMMIT;


-- >>>>>>>>>>>>>>>>>>>> backend/migrations/0034_normalize_3nf_tables.sql <<<<<<<<<<<<<<<<<<<<
-- ============================================================================
-- 0034_normalize_3nf_tables.sql
-- Full 1NF / 2NF / 3NF relational normalization (zero-downtime coexistence):
--   1. public.task_target_teams       (replaces tasks.target_team_ids bigint[])
--   2. public.task_assignments        (replaces tasks.assigned_to + tasks.tracking JSONB)
--   3. public.bonus_ledger            (replaces [B:+N] regex inside notes.text)
--   4. public.announcement_targets    (replaces announcements.target_audience JSONB arrays)
--   5. public.announcement_receipts   (replaces bloated announcements.read_receipts JSONB)
--   6. public.member_push_subscriptions (isolates Web Push keys off public.members)
--   7. public.member_custom_field_values (normalizes members.custom_fields JSONB with FK)
--   8. Automatic sync triggers + idempotent live backfill + SECURITY INVOKER views
--   9. Hardened RPCs (SET search_path = '') reading/writing normalized 3NF tables
--
-- Preserves:
--   • Email-only member login (lookup_member_by_email + member_device_sessions)
--   • All 20 historical [[WASLA_...]] rows in public.tasks untouched
-- ============================================================================
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';

-- ============================================================================
-- 1. Closed Domain ENUM Types
-- ============================================================================
DO $$ BEGIN
  CREATE TYPE public.task_assignment_status AS ENUM (
    'pending', 'in_progress', 'under_review', 'revision_requested', 'approved'
  );
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE public.bonus_source_type AS ENUM (
    'task_approval', 'task_revocation', 'evaluation', 'manual_rating'
  );
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- ============================================================================
-- 2. Normalized 3NF Tables (RLS enabled + zero excessive grants)
-- ============================================================================

-- 2a) task_target_teams (M:N junction replacing tasks.target_team_ids bigint[])
CREATE TABLE IF NOT EXISTS public.task_target_teams (
  task_id BIGINT NOT NULL REFERENCES public.tasks(id) ON DELETE CASCADE,
  team_id BIGINT NOT NULL REFERENCES public.internal_teams(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (task_id, team_id)
);
CREATE INDEX IF NOT EXISTS idx_task_target_teams_team ON public.task_target_teams (team_id);

-- 2b) task_assignments (replaces tasks.assigned_to + tasks.tracking JSONB)
CREATE TABLE IF NOT EXISTS public.task_assignments (
  task_id BIGINT NOT NULL REFERENCES public.tasks(id) ON DELETE CASCADE,
  member_id BIGINT NOT NULL REFERENCES public.members(id) ON DELETE CASCADE,
  status public.task_assignment_status NOT NULL DEFAULT 'pending',
  member_note TEXT NOT NULL DEFAULT '' CHECK (char_length(member_note) <= 2000),
  submission_url TEXT CHECK (submission_url IS NULL OR submission_url = '' OR (char_length(submission_url) <= 2048 AND submission_url ~* '^https?://')),
  admin_feedback TEXT CHECK (admin_feedback IS NULL OR char_length(admin_feedback) <= 2000),
  revision_count INT NOT NULL DEFAULT 0 CHECK (revision_count >= 0),
  bonus_awarded INT NOT NULL DEFAULT 0 CHECK (bonus_awarded BETWEEN 0 AND 50),
  rank_awarded INT NOT NULL DEFAULT 0 CHECK (rank_awarded BETWEEN 0 AND 100),
  bonus_note_id BIGINT REFERENCES public.notes(id) ON DELETE SET NULL,
  last_submitted_at TIMESTAMPTZ,
  approval_reversal_reason TEXT,
  approval_reversed_at TIMESTAMPTZ,
  approval_reversed_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (task_id, member_id)
);
CREATE INDEX IF NOT EXISTS idx_task_assignments_member_status
  ON public.task_assignments (member_id, status, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_task_assignments_bonus_note
  ON public.task_assignments (bonus_note_id);

-- 2c) bonus_ledger (replaces [B:+N] regex inside notes.text)
CREATE TABLE IF NOT EXISTS public.bonus_ledger (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  member_id BIGINT NOT NULL REFERENCES public.members(id) ON DELETE CASCADE,
  points INT NOT NULL CHECK (points <> 0 AND points BETWEEN -500 AND 500),
  reason TEXT NOT NULL CHECK (char_length(btrim(reason)) BETWEEN 1 AND 500),
  source_type public.bonus_source_type NOT NULL DEFAULT 'manual_rating',
  source_task_id BIGINT REFERENCES public.tasks(id) ON DELETE SET NULL,
  source_evaluation_id BIGINT REFERENCES public.member_evaluations(id) ON DELETE SET NULL,
  legacy_note_id BIGINT UNIQUE REFERENCES public.notes(id) ON DELETE CASCADE,
  author_name TEXT NOT NULL DEFAULT '',
  author_role TEXT NOT NULL DEFAULT 'admin',
  actor_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_bonus_ledger_member_created
  ON public.bonus_ledger (member_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_bonus_ledger_created
  ON public.bonus_ledger (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_bonus_ledger_source_task
  ON public.bonus_ledger (source_task_id);
CREATE INDEX IF NOT EXISTS idx_bonus_ledger_source_eval
  ON public.bonus_ledger (source_evaluation_id);
CREATE INDEX IF NOT EXISTS idx_bonus_ledger_actor_user
  ON public.bonus_ledger (actor_user_id);

-- 2d) announcement_targets (replaces announcements.target_audience JSONB arrays)
CREATE TABLE IF NOT EXISTS public.announcement_targets (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  announcement_id BIGINT NOT NULL REFERENCES public.announcements(id) ON DELETE CASCADE,
  team_id BIGINT REFERENCES public.internal_teams(id) ON DELETE CASCADE,
  member_id BIGINT REFERENCES public.members(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT announcement_targets_exactly_one CHECK (
    (team_id IS NOT NULL)::INT + (member_id IS NOT NULL)::INT = 1
  )
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_announcement_targets_team_uniq
  ON public.announcement_targets (announcement_id, team_id) WHERE team_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_announcement_targets_member_uniq
  ON public.announcement_targets (announcement_id, member_id) WHERE member_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_announcement_targets_announcement
  ON public.announcement_targets (announcement_id);
CREATE INDEX IF NOT EXISTS idx_announcement_targets_member
  ON public.announcement_targets (member_id);
CREATE INDEX IF NOT EXISTS idx_announcement_targets_team
  ON public.announcement_targets (team_id);

-- 2e) announcement_receipts (replaces 6.9 MB bloated announcements.read_receipts JSONB)
CREATE TABLE IF NOT EXISTS public.announcement_receipts (
  announcement_id BIGINT NOT NULL REFERENCES public.announcements(id) ON DELETE CASCADE,
  member_id BIGINT NOT NULL REFERENCES public.members(id) ON DELETE CASCADE,
  viewed_at TIMESTAMPTZ,
  last_viewed_at TIMESTAMPTZ,
  view_count INT NOT NULL DEFAULT 0 CHECK (view_count >= 0),
  read_at TIMESTAMPTZ,
  dismissed_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (announcement_id, member_id)
);
CREATE INDEX IF NOT EXISTS idx_announcement_receipts_member
  ON public.announcement_receipts (member_id);

-- 2f) member_push_subscriptions (isolates Web Push encryption keys off members)
CREATE TABLE IF NOT EXISTS public.member_push_subscriptions (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  member_id BIGINT NOT NULL REFERENCES public.members(id) ON DELETE CASCADE,
  endpoint TEXT NOT NULL UNIQUE CHECK (endpoint ~* '^https://'),
  p256dh TEXT NOT NULL CHECK (char_length(btrim(p256dh)) > 0),
  auth_key TEXT NOT NULL CHECK (char_length(btrim(auth_key)) > 0),
  raw_subscription JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_member_push_subscriptions_member
  ON public.member_push_subscriptions (member_id);

-- 2g) member_custom_field_values (1NF/3NF normalization of members.custom_fields JSONB)
CREATE TABLE IF NOT EXISTS public.member_custom_field_values (
  member_id BIGINT NOT NULL REFERENCES public.members(id) ON DELETE CASCADE,
  field_id BIGINT NOT NULL REFERENCES public.member_custom_fields(id) ON DELETE CASCADE,
  value TEXT NOT NULL DEFAULT '' CHECK (char_length(value) <= 2000),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (member_id, field_id)
);
CREATE INDEX IF NOT EXISTS idx_member_custom_field_values_field
  ON public.member_custom_field_values (field_id);

-- Enable RLS & least-privilege grants on all 7 new tables
ALTER TABLE public.task_target_teams ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.task_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bonus_ledger ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.announcement_targets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.announcement_receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.member_push_subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.member_custom_field_values ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.task_target_teams FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.task_assignments FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.bonus_ledger FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.announcement_targets FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.announcement_receipts FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.member_push_subscriptions FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.member_custom_field_values FROM PUBLIC, anon, authenticated;

GRANT SELECT ON public.task_target_teams TO authenticated;
GRANT SELECT ON public.task_assignments TO authenticated;
GRANT SELECT ON public.bonus_ledger TO authenticated;
GRANT SELECT ON public.announcement_targets TO authenticated;
GRANT SELECT ON public.announcement_receipts TO authenticated;
GRANT SELECT ON public.member_custom_field_values TO authenticated;
-- member_push_subscriptions stays strictly service_role only (no client SELECT/INSERT/UPDATE/DELETE!)

GRANT ALL ON public.task_target_teams TO service_role;
GRANT ALL ON public.task_assignments TO service_role;
GRANT ALL ON public.bonus_ledger TO service_role;
GRANT ALL ON public.announcement_targets TO service_role;
GRANT ALL ON public.announcement_receipts TO service_role;
GRANT ALL ON public.member_push_subscriptions TO service_role;
GRANT ALL ON public.member_custom_field_values TO service_role;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO service_role;

-- Explicit SELECT RLS policies for authenticated admins (writes flow through triggers/RPCs)
DROP POLICY IF EXISTS "Admin select task_target_teams" ON public.task_target_teams;
CREATE POLICY "Admin select task_target_teams" ON public.task_target_teams
  FOR SELECT TO authenticated
  USING (private.has_any_permission(ARRAY['dashboard','tasks','whatsapp','ai_assistant']));

DROP POLICY IF EXISTS "Admin select task_assignments" ON public.task_assignments;
CREATE POLICY "Admin select task_assignments" ON public.task_assignments
  FOR SELECT TO authenticated
  USING (private.has_any_permission(ARRAY['dashboard','tasks','ranking','whatsapp','ai_assistant']));

DROP POLICY IF EXISTS "Admin select bonus_ledger" ON public.bonus_ledger;
CREATE POLICY "Admin select bonus_ledger" ON public.bonus_ledger
  FOR SELECT TO authenticated
  USING (private.has_any_permission(ARRAY['dashboard','ranking','notes','evaluations']));

DROP POLICY IF EXISTS "Admin select announcement_targets" ON public.announcement_targets;
CREATE POLICY "Admin select announcement_targets" ON public.announcement_targets
  FOR SELECT TO authenticated
  USING (private.has_any_permission(ARRAY['dashboard','announcements']));

DROP POLICY IF EXISTS "Admin select announcement_receipts" ON public.announcement_receipts;
CREATE POLICY "Admin select announcement_receipts" ON public.announcement_receipts
  FOR SELECT TO authenticated
  USING (private.has_any_permission(ARRAY['dashboard','announcements']));

DROP POLICY IF EXISTS "Admin select member_custom_field_values" ON public.member_custom_field_values;
CREATE POLICY "Admin select member_custom_field_values" ON public.member_custom_field_values
  FOR SELECT TO authenticated
  USING (private.has_any_permission(ARRAY['dashboard','members','tasks','ranking','notes','evaluations','announcements','whatsapp','ai_assistant']));

-- Attach updated_at triggers
DROP TRIGGER IF EXISTS trg_task_assignments_updated_at ON public.task_assignments;
CREATE TRIGGER trg_task_assignments_updated_at BEFORE UPDATE ON public.task_assignments
  FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();

DROP TRIGGER IF EXISTS trg_announcement_receipts_updated_at ON public.announcement_receipts;
CREATE TRIGGER trg_announcement_receipts_updated_at BEFORE UPDATE ON public.announcement_receipts
  FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();

DROP TRIGGER IF EXISTS trg_member_push_subscriptions_updated_at ON public.member_push_subscriptions;
CREATE TRIGGER trg_member_push_subscriptions_updated_at BEFORE UPDATE ON public.member_push_subscriptions
  FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();

DROP TRIGGER IF EXISTS trg_member_custom_field_values_updated_at ON public.member_custom_field_values;
CREATE TRIGGER trg_member_custom_field_values_updated_at BEFORE UPDATE ON public.member_custom_field_values
  FOR EACH ROW EXECUTE FUNCTION private.set_updated_at();

-- ============================================================================
-- 3. Automatic Sync Triggers (Keep 3NF tables 100% consistent with live writes)
-- ============================================================================

-- 3a) tasks -> task_target_teams & task_assignments (skips [[WASLA_% sentinel rows!)
CREATE OR REPLACE FUNCTION private.sync_task_to_3nf()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_tid BIGINT;
  v_mid BIGINT;
  v_entry JSONB;
  v_status_txt TEXT;
  v_status public.task_assignment_status;
  v_url TEXT;
  v_bonus INT;
  v_rank INT;
  v_note_id BIGINT;
  v_member_ids BIGINT[];
BEGIN
  IF NEW.title LIKE '[[WASLA_%' THEN
    RETURN NEW;
  END IF;

  -- Sync task_target_teams
  DELETE FROM public.task_target_teams WHERE task_id = NEW.id;
  IF COALESCE(pg_catalog.array_length(NEW.target_team_ids, 1), 0) > 0 THEN
    FOREACH v_tid IN ARRAY NEW.target_team_ids LOOP
      INSERT INTO public.task_target_teams (task_id, team_id)
      SELECT NEW.id, t.id FROM public.internal_teams t WHERE t.id = v_tid
      ON CONFLICT DO NOTHING;
    END LOOP;
  END IF;

  -- Resolve assigned member IDs (valid existing members only)
  IF NEW.assigned_to = pg_catalog.to_jsonb('ALL'::TEXT) THEN
    SELECT COALESCE(pg_catalog.array_agg(m.id), ARRAY[]::BIGINT[]) INTO v_member_ids
    FROM public.members m;
  ELSIF pg_catalog.jsonb_typeof(COALESCE(NEW.assigned_to, '[]'::jsonb)) = 'array' THEN
    SELECT COALESCE(pg_catalog.array_agg(DISTINCT m.id), ARRAY[]::BIGINT[]) INTO v_member_ids
    FROM pg_catalog.jsonb_array_elements_text(NEW.assigned_to) AS e(v)
    JOIN public.members m ON e.v ~ '^[0-9]{1,18}$' AND m.id = e.v::BIGINT;
  ELSE
    v_member_ids := ARRAY[]::BIGINT[];
  END IF;

  -- Include any member key present in tracking JSONB as well
  SELECT COALESCE(pg_catalog.array_agg(DISTINCT uid), ARRAY[]::BIGINT[]) INTO v_member_ids
  FROM (
    SELECT pg_catalog.unnest(v_member_ids) AS uid
    UNION
    SELECT (kv.key)::BIGINT
    FROM pg_catalog.jsonb_each(COALESCE(NEW.tracking, '{}'::jsonb)) AS kv
    JOIN public.members m ON kv.key ~ '^[0-9]{1,18}$' AND m.id = (kv.key)::BIGINT
  ) AS u;

  -- Remove stale assignments no longer in assigned_to/tracking
  DELETE FROM public.task_assignments
  WHERE task_id = NEW.id AND NOT (member_id = ANY(v_member_ids));

  FOREACH v_mid IN ARRAY v_member_ids LOOP
    v_entry := COALESCE(NEW.tracking -> v_mid::TEXT, '{}'::jsonb);
    v_status_txt := COALESCE(v_entry ->> 'status', 'pending');
    v_status := CASE
      WHEN v_status_txt IN ('pending','in_progress','under_review','revision_requested','approved')
      THEN v_status_txt::public.task_assignment_status
      ELSE 'pending'::public.task_assignment_status
    END;

    v_url := NULLIF(pg_catalog.btrim(COALESCE(v_entry ->> 'submission_url', '')), '');
    IF v_url IS NOT NULL AND (v_url !~* '^https?://' OR pg_catalog.char_length(v_url) > 2048) THEN
      v_url := NULL;
    END IF;

    v_bonus := LEAST(50, GREATEST(0, CASE
      WHEN COALESCE(v_entry ->> 'bonus_awarded', '') ~ '^-?[0-9]{1,9}$' THEN (v_entry ->> 'bonus_awarded')::INT
      ELSE 0
    END));
    v_rank := LEAST(100, GREATEST(0, CASE
      WHEN COALESCE(v_entry ->> 'rank_awarded', '') ~ '^-?[0-9]{1,9}$' THEN (v_entry ->> 'rank_awarded')::INT
      ELSE 0
    END));
    v_note_id := NULL;
    IF COALESCE(v_entry ->> 'bonus_note_id', '') ~ '^[0-9]{1,18}$' THEN
      SELECT n.id INTO v_note_id FROM public.notes n WHERE n.id = (v_entry ->> 'bonus_note_id')::BIGINT;
    END IF;

    INSERT INTO public.task_assignments (
      task_id, member_id, status, member_note, submission_url, admin_feedback,
      revision_count, bonus_awarded, rank_awarded, bonus_note_id,
      last_submitted_at, approval_reversal_reason, approval_reversed_at, approval_reversed_by,
      updated_at
    )
    VALUES (
      NEW.id,
      v_mid,
      v_status,
      pg_catalog.left(COALESCE(v_entry ->> 'note', ''), 2000),
      v_url,
      NULLIF(pg_catalog.left(COALESCE(v_entry ->> 'admin_feedback', ''), 2000), ''),
      GREATEST(0, CASE
        WHEN COALESCE(v_entry ->> 'revision_count', '') ~ '^[0-9]{1,9}$' THEN (v_entry ->> 'revision_count')::INT
        ELSE 0
      END),
      v_bonus,
      v_rank,
      v_note_id,
      CASE WHEN COALESCE(v_entry ->> 'last_submitted_at', '') ~ '^\d{4}-\d{2}-\d{2}' THEN (v_entry ->> 'last_submitted_at')::TIMESTAMPTZ ELSE NULL END,
      NULLIF(v_entry ->> 'approval_reversal_reason', ''),
      CASE WHEN COALESCE(v_entry ->> 'approval_reversed_at', '') ~ '^\d{4}-\d{2}-\d{2}' THEN (v_entry ->> 'approval_reversed_at')::TIMESTAMPTZ ELSE NULL END,
      NULLIF(v_entry ->> 'approval_reversed_by', ''),
      CASE WHEN COALESCE(v_entry ->> 'updated_at', '') ~ '^\d{4}-\d{2}-\d{2}' THEN (v_entry ->> 'updated_at')::TIMESTAMPTZ ELSE pg_catalog.now() END
    )
    ON CONFLICT (task_id, member_id) DO UPDATE SET
      status = EXCLUDED.status,
      member_note = EXCLUDED.member_note,
      submission_url = EXCLUDED.submission_url,
      admin_feedback = EXCLUDED.admin_feedback,
      revision_count = EXCLUDED.revision_count,
      bonus_awarded = EXCLUDED.bonus_awarded,
      rank_awarded = EXCLUDED.rank_awarded,
      bonus_note_id = EXCLUDED.bonus_note_id,
      last_submitted_at = EXCLUDED.last_submitted_at,
      approval_reversal_reason = EXCLUDED.approval_reversal_reason,
      approval_reversed_at = EXCLUDED.approval_reversed_at,
      approval_reversed_by = EXCLUDED.approval_reversed_by,
      updated_at = EXCLUDED.updated_at;
  END LOOP;

  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION private.sync_task_to_3nf() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_tasks_sync_to_3nf ON public.tasks;
CREATE TRIGGER trg_tasks_sync_to_3nf
  AFTER INSERT OR UPDATE OF assigned_to, tracking, target_team_ids ON public.tasks
  FOR EACH ROW EXECUTE FUNCTION private.sync_task_to_3nf();

-- Keep newly registered members synced into task_assignments for ALL-assigned non-sentinel tasks
CREATE OR REPLACE FUNCTION private.sync_new_member_to_all_tasks()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  INSERT INTO public.task_assignments (task_id, member_id, status)
  SELECT t.id, NEW.id, 'pending'::public.task_assignment_status
  FROM public.tasks AS t
  WHERE t.title NOT LIKE '[[WASLA_%'
    AND t.assigned_to = pg_catalog.to_jsonb('ALL'::TEXT)
  ON CONFLICT (task_id, member_id) DO NOTHING;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION private.sync_new_member_to_all_tasks() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_members_sync_all_tasks ON public.members;
CREATE TRIGGER trg_members_sync_all_tasks
  AFTER INSERT ON public.members
  FOR EACH ROW EXECUTE FUNCTION private.sync_new_member_to_all_tasks();

-- 3b) notes -> bonus_ledger
CREATE OR REPLACE FUNCTION private.sync_note_to_bonus_ledger()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_match TEXT[];
  v_pts INT;
  v_reason TEXT;
  v_src public.bonus_source_type;
BEGIN
  IF TG_OP = 'DELETE' THEN
    DELETE FROM public.bonus_ledger WHERE legacy_note_id = OLD.id;
    RETURN OLD;
  END IF;

  v_match := pg_catalog.regexp_match(COALESCE(NEW.text, ''), '\[B:([+-]?[0-9]{1,9})\]');
  IF v_match IS NULL OR NEW.target_member_id IS NULL THEN
    DELETE FROM public.bonus_ledger WHERE legacy_note_id = NEW.id;
    RETURN NEW;
  END IF;

  v_pts := (v_match[1])::INT;
  IF v_pts = 0 OR v_pts < -500 OR v_pts > 500 THEN
    DELETE FROM public.bonus_ledger WHERE legacy_note_id = NEW.id;
    RETURN NEW;
  END IF;

  v_reason := COALESCE(
    NULLIF(pg_catalog.btrim(pg_catalog.regexp_replace(NEW.text, '\[B:[+-]?[0-9]{1,9}\]', '', 'gi')), ''),
    'تعديل بونص'
  );
  v_src := CASE
    WHEN NEW.source_task_id IS NOT NULL THEN 'task_approval'::public.bonus_source_type
    ELSE 'manual_rating'::public.bonus_source_type
  END;

  INSERT INTO public.bonus_ledger (
    member_id, points, reason, source_type, source_task_id, legacy_note_id,
    author_name, author_role, actor_user_id, created_at
  )
  SELECT
    m.id,
    v_pts,
    pg_catalog.left(v_reason, 500),
    v_src,
    NEW.source_task_id,
    NEW.id,
    COALESCE(NEW.author, ''),
    COALESCE(NEW.author_role, 'admin'),
    NEW.created_by,
    NEW.created_at
  FROM public.members m
  WHERE m.id = NEW.target_member_id
  ON CONFLICT (legacy_note_id) DO UPDATE SET
    points = EXCLUDED.points,
    reason = EXCLUDED.reason,
    source_type = EXCLUDED.source_type,
    source_task_id = EXCLUDED.source_task_id;

  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION private.sync_note_to_bonus_ledger() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_notes_sync_to_bonus_ledger ON public.notes;
CREATE TRIGGER trg_notes_sync_to_bonus_ledger
  AFTER INSERT OR UPDATE OF text, target_member_id OR DELETE ON public.notes
  FOR EACH ROW EXECUTE FUNCTION private.sync_note_to_bonus_ledger();

-- 3c) announcements -> announcement_targets & announcement_receipts
CREATE OR REPLACE FUNCTION private.sync_announcement_to_3nf()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_kv RECORD;
  v_mid BIGINT;
  v_val JSONB;
BEGIN
  -- Sync announcement_targets when target_audience changes
  IF TG_OP = 'INSERT' OR NEW.target_audience IS DISTINCT FROM OLD.target_audience THEN
    DELETE FROM public.announcement_targets WHERE announcement_id = NEW.id;
    IF COALESCE(NEW.target_audience ->> 'type', 'all') = 'specific' THEN
      IF pg_catalog.jsonb_typeof(NEW.target_audience -> 'team_ids') = 'array' THEN
        INSERT INTO public.announcement_targets (announcement_id, team_id)
        SELECT DISTINCT NEW.id, t.id
        FROM pg_catalog.jsonb_array_elements_text(NEW.target_audience -> 'team_ids') AS e(v)
        JOIN public.internal_teams t ON e.v ~ '^[0-9]{1,18}$' AND t.id = e.v::BIGINT
        ON CONFLICT DO NOTHING;
      END IF;
      IF pg_catalog.jsonb_typeof(NEW.target_audience -> 'member_ids') = 'array' THEN
        INSERT INTO public.announcement_targets (announcement_id, member_id)
        SELECT DISTINCT NEW.id, m.id
        FROM pg_catalog.jsonb_array_elements_text(NEW.target_audience -> 'member_ids') AS e(v)
        JOIN public.members m ON e.v ~ '^[0-9]{1,18}$' AND m.id = e.v::BIGINT
        ON CONFLICT DO NOTHING;
      END IF;
    END IF;
  END IF;

  -- Sync announcement_receipts if legacy read_receipts JSONB was mutated
  IF (TG_OP = 'INSERT' AND COALESCE(NEW.read_receipts, '{}'::jsonb) <> '{}'::jsonb)
     OR (TG_OP = 'UPDATE' AND NEW.read_receipts IS DISTINCT FROM OLD.read_receipts) THEN
    FOR v_kv IN
      SELECT key, value FROM pg_catalog.jsonb_each(COALESCE(NEW.read_receipts, '{}'::jsonb))
    LOOP
      IF v_kv.key !~ '^[0-9]{1,18}$' THEN CONTINUE; END IF;
      v_mid := v_kv.key::BIGINT;
      IF NOT EXISTS (SELECT 1 FROM public.members m WHERE m.id = v_mid) THEN CONTINUE; END IF;
      v_val := v_kv.value;
      INSERT INTO public.announcement_receipts (
        announcement_id, member_id, viewed_at, last_viewed_at, view_count, read_at, dismissed_at
      )
      VALUES (
        NEW.id,
        v_mid,
        CASE WHEN COALESCE(v_val ->> 'viewed_at', '') ~ '^\d{4}-\d{2}-\d{2}' THEN (v_val ->> 'viewed_at')::TIMESTAMPTZ ELSE NULL END,
        CASE WHEN COALESCE(v_val ->> 'last_viewed_at', '') ~ '^\d{4}-\d{2}-\d{2}' THEN (v_val ->> 'last_viewed_at')::TIMESTAMPTZ ELSE NULL END,
        GREATEST(0, CASE WHEN COALESCE(v_val ->> 'view_count', '') ~ '^[0-9]{1,9}$' THEN (v_val ->> 'view_count')::INT ELSE 0 END),
        CASE WHEN COALESCE(v_val ->> 'read_at', '') ~ '^\d{4}-\d{2}-\d{2}' THEN (v_val ->> 'read_at')::TIMESTAMPTZ ELSE NULL END,
        CASE WHEN COALESCE(v_val ->> 'dismissed_at', '') ~ '^\d{4}-\d{2}-\d{2}' THEN (v_val ->> 'dismissed_at')::TIMESTAMPTZ ELSE NULL END
      )
      ON CONFLICT (announcement_id, member_id) DO UPDATE SET
        viewed_at = COALESCE(public.announcement_receipts.viewed_at, EXCLUDED.viewed_at),
        last_viewed_at = GREATEST(public.announcement_receipts.last_viewed_at, EXCLUDED.last_viewed_at),
        view_count = GREATEST(public.announcement_receipts.view_count, EXCLUDED.view_count),
        read_at = COALESCE(public.announcement_receipts.read_at, EXCLUDED.read_at),
        dismissed_at = COALESCE(public.announcement_receipts.dismissed_at, EXCLUDED.dismissed_at);
    END LOOP;
  END IF;

  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION private.sync_announcement_to_3nf() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_announcements_sync_to_3nf ON public.announcements;
CREATE TRIGGER trg_announcements_sync_to_3nf
  AFTER INSERT OR UPDATE OF target_audience, read_receipts ON public.announcements
  FOR EACH ROW EXECUTE FUNCTION private.sync_announcement_to_3nf();

-- 3d) members.custom_fields -> member_custom_field_values
CREATE OR REPLACE FUNCTION private.sync_member_custom_fields_to_3nf()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_kv RECORD;
  v_fid BIGINT;
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.custom_fields IS NOT DISTINCT FROM OLD.custom_fields THEN
    RETURN NEW;
  END IF;

  DELETE FROM public.member_custom_field_values WHERE member_id = NEW.id;
  IF pg_catalog.jsonb_typeof(COALESCE(NEW.custom_fields, '{}'::jsonb)) = 'object' THEN
    FOR v_kv IN SELECT key, value FROM pg_catalog.jsonb_each_text(NEW.custom_fields) LOOP
      IF v_kv.key !~ '^[0-9]{1,18}$' THEN CONTINUE; END IF;
      v_fid := v_kv.key::BIGINT;
      INSERT INTO public.member_custom_field_values (member_id, field_id, value)
      SELECT NEW.id, f.id, pg_catalog.left(COALESCE(v_kv.value, ''), 2000)
      FROM public.member_custom_fields f
      WHERE f.id = v_fid
      ON CONFLICT (member_id, field_id) DO UPDATE SET value = EXCLUDED.value;
    END LOOP;
  END IF;

  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION private.sync_member_custom_fields_to_3nf() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_members_sync_custom_fields_to_3nf ON public.members;
CREATE TRIGGER trg_members_sync_custom_fields_to_3nf
  AFTER INSERT OR UPDATE OF custom_fields ON public.members
  FOR EACH ROW EXECUTE FUNCTION private.sync_member_custom_fields_to_3nf();

-- ============================================================================
-- 4. One-Time Idempotent Direct INSERT ... SELECT Backfill (Zero Dummy UPDATEs,
--    Zero Spurious Audit Logs, Zero updated_at Churn, Preserves [[WASLA_...]] Rows)
-- ============================================================================

-- 4a-i) Backfill task_target_teams directly from tasks.target_team_ids
INSERT INTO public.task_target_teams (task_id, team_id)
SELECT DISTINCT t.id, it.id
FROM public.tasks AS t
CROSS JOIN LATERAL unnest(COALESCE(t.target_team_ids, ARRAY[]::BIGINT[])) AS tid(val)
JOIN public.internal_teams AS it ON it.id = tid.val
WHERE t.title NOT LIKE '[[WASLA_%'
ON CONFLICT (task_id, team_id) DO NOTHING;

-- 4a-ii) Backfill task_assignments directly from tasks.assigned_to + tasks.tracking
WITH task_members AS (
  SELECT t.id AS task_id, m.id AS member_id
  FROM public.tasks AS t
  JOIN public.members AS m ON t.assigned_to = to_jsonb('ALL'::TEXT)
  WHERE t.title NOT LIKE '[[WASLA_%'
  UNION
  SELECT t.id AS task_id, m.id AS member_id
  FROM public.tasks AS t
  CROSS JOIN LATERAL jsonb_array_elements_text(
    CASE WHEN jsonb_typeof(t.assigned_to) = 'array' THEN t.assigned_to ELSE '[]'::jsonb END
  ) AS e(val)
  JOIN public.members AS m ON e.val ~ '^[0-9]{1,18}$' AND m.id = e.val::BIGINT
  WHERE t.title NOT LIKE '[[WASLA_%'
  UNION
  SELECT t.id AS task_id, m.id AS member_id
  FROM public.tasks AS t
  CROSS JOIN LATERAL jsonb_each(COALESCE(t.tracking, '{}'::jsonb)) AS kv
  JOIN public.members AS m ON kv.key ~ '^[0-9]{1,18}$' AND m.id = kv.key::BIGINT
  WHERE t.title NOT LIKE '[[WASLA_%'
),
enriched AS (
  SELECT
    tm.task_id,
    tm.member_id,
    COALESCE(t.tracking -> tm.member_id::TEXT, '{}'::jsonb) AS entry,
    t.created_at AS task_created_at
  FROM task_members tm
  JOIN public.tasks t ON t.id = tm.task_id
)
INSERT INTO public.task_assignments (
  task_id, member_id, status, member_note, submission_url, admin_feedback,
  revision_count, bonus_awarded, rank_awarded, bonus_note_id,
  last_submitted_at, approval_reversal_reason, approval_reversed_at, approval_reversed_by,
  created_at, updated_at
)
SELECT
  e.task_id,
  e.member_id,
  CASE
    WHEN (e.entry ->> 'status') IN ('pending','in_progress','under_review','revision_requested','approved')
    THEN (e.entry ->> 'status')::public.task_assignment_status
    ELSE 'pending'::public.task_assignment_status
  END,
  left(COALESCE(e.entry ->> 'note', ''), 2000),
  CASE
    WHEN NULLIF(btrim(COALESCE(e.entry ->> 'submission_url', '')), '') ~* '^https?://'
     AND char_length(btrim(e.entry ->> 'submission_url')) <= 2048
    THEN btrim(e.entry ->> 'submission_url')
    ELSE NULL
  END,
  NULLIF(left(COALESCE(e.entry ->> 'admin_feedback', ''), 2000), ''),
  GREATEST(0, CASE
    WHEN COALESCE(e.entry ->> 'revision_count', '') ~ '^[0-9]{1,9}$' THEN (e.entry ->> 'revision_count')::INT
    ELSE 0
  END),
  LEAST(50, GREATEST(0, CASE
    WHEN COALESCE(e.entry ->> 'bonus_awarded', '') ~ '^-?[0-9]{1,9}$' THEN (e.entry ->> 'bonus_awarded')::INT
    ELSE 0
  END)),
  LEAST(100, GREATEST(0, CASE
    WHEN COALESCE(e.entry ->> 'rank_awarded', '') ~ '^-?[0-9]{1,9}$' THEN (e.entry ->> 'rank_awarded')::INT
    ELSE 0
  END)),
  n.id,
  CASE WHEN COALESCE(e.entry ->> 'last_submitted_at', '') ~ '^\d{4}-\d{2}-\d{2}' THEN (e.entry ->> 'last_submitted_at')::TIMESTAMPTZ ELSE NULL END,
  NULLIF(e.entry ->> 'approval_reversal_reason', ''),
  CASE WHEN COALESCE(e.entry ->> 'approval_reversed_at', '') ~ '^\d{4}-\d{2}-\d{2}' THEN (e.entry ->> 'approval_reversed_at')::TIMESTAMPTZ ELSE NULL END,
  NULLIF(e.entry ->> 'approval_reversed_by', ''),
  e.task_created_at,
  CASE WHEN COALESCE(e.entry ->> 'updated_at', '') ~ '^\d{4}-\d{2}-\d{2}' THEN (e.entry ->> 'updated_at')::TIMESTAMPTZ ELSE e.task_created_at END
FROM enriched e
LEFT JOIN public.notes n
  ON COALESCE(e.entry ->> 'bonus_note_id', '') ~ '^[0-9]{1,18}$'
 AND n.id = (e.entry ->> 'bonus_note_id')::BIGINT
ON CONFLICT (task_id, member_id) DO NOTHING;

-- 4b) Backfill bonus_ledger from notes
INSERT INTO public.bonus_ledger (
  member_id, points, reason, source_type, source_task_id, legacy_note_id,
  author_name, author_role, actor_user_id, created_at
)
SELECT
  m.id,
  ((regexp_match(n.text, '\[B:([+-]?[0-9]{1,9})\]'))[1])::INT,
  left(COALESCE(NULLIF(btrim(regexp_replace(n.text, '\[B:[+-]?[0-9]{1,9}\]', '', 'gi')), ''), 'تعديل بونص'), 500),
  CASE WHEN n.source_task_id IS NOT NULL THEN 'task_approval'::public.bonus_source_type ELSE 'manual_rating'::public.bonus_source_type END,
  n.source_task_id,
  n.id,
  COALESCE(n.author, ''),
  COALESCE(n.author_role, 'admin'),
  n.created_by,
  n.created_at
FROM public.notes n
JOIN public.members m ON m.id = n.target_member_id
WHERE n.text ~ '\[B:[+-]?[0-9]{1,9}\]'
  AND ((regexp_match(n.text, '\[B:([+-]?[0-9]{1,9})\]'))[1])::INT <> 0
  AND ((regexp_match(n.text, '\[B:([+-]?[0-9]{1,9})\]'))[1])::INT BETWEEN -500 AND 500
ON CONFLICT (legacy_note_id) DO NOTHING;

-- Link evaluation bonus notes to source_evaluation_id where present
UPDATE public.bonus_ledger bl
SET source_type = 'evaluation'::public.bonus_source_type,
    source_evaluation_id = ev.id
FROM public.member_evaluations ev
WHERE ev.bonus_note_id = bl.legacy_note_id
  AND bl.source_evaluation_id IS NULL;

-- 4c-i) Backfill announcement_targets directly from announcements.target_audience
INSERT INTO public.announcement_targets (announcement_id, team_id)
SELECT DISTINCT a.id, it.id
FROM public.announcements AS a
CROSS JOIN LATERAL jsonb_array_elements_text(
  CASE WHEN jsonb_typeof(a.target_audience -> 'team_ids') = 'array' THEN a.target_audience -> 'team_ids' ELSE '[]'::jsonb END
) AS e(val)
JOIN public.internal_teams AS it ON e.val ~ '^[0-9]{1,18}$' AND it.id = e.val::BIGINT
WHERE COALESCE(a.target_audience ->> 'type', 'all') = 'specific'
ON CONFLICT DO NOTHING;

INSERT INTO public.announcement_targets (announcement_id, member_id)
SELECT DISTINCT a.id, m.id
FROM public.announcements AS a
CROSS JOIN LATERAL jsonb_array_elements_text(
  CASE WHEN jsonb_typeof(a.target_audience -> 'member_ids') = 'array' THEN a.target_audience -> 'member_ids' ELSE '[]'::jsonb END
) AS e(val)
JOIN public.members AS m ON e.val ~ '^[0-9]{1,18}$' AND m.id = e.val::BIGINT
WHERE COALESCE(a.target_audience ->> 'type', 'all') = 'specific'
ON CONFLICT DO NOTHING;

-- 4c-ii) Backfill announcement_receipts directly from announcements.read_receipts
INSERT INTO public.announcement_receipts (
  announcement_id, member_id, viewed_at, last_viewed_at, view_count, read_at, dismissed_at
)
SELECT
  a.id,
  m.id,
  CASE WHEN COALESCE(kv.value ->> 'viewed_at', '') ~ '^\d{4}-\d{2}-\d{2}' THEN (kv.value ->> 'viewed_at')::TIMESTAMPTZ ELSE NULL END,
  CASE WHEN COALESCE(kv.value ->> 'last_viewed_at', '') ~ '^\d{4}-\d{2}-\d{2}' THEN (kv.value ->> 'last_viewed_at')::TIMESTAMPTZ ELSE NULL END,
  GREATEST(0, CASE WHEN COALESCE(kv.value ->> 'view_count', '') ~ '^[0-9]{1,9}$' THEN (kv.value ->> 'view_count')::INT ELSE 0 END),
  CASE WHEN COALESCE(kv.value ->> 'read_at', '') ~ '^\d{4}-\d{2}-\d{2}' THEN (kv.value ->> 'read_at')::TIMESTAMPTZ ELSE NULL END,
  CASE WHEN COALESCE(kv.value ->> 'dismissed_at', '') ~ '^\d{4}-\d{2}-\d{2}' THEN (kv.value ->> 'dismissed_at')::TIMESTAMPTZ ELSE NULL END
FROM public.announcements AS a
CROSS JOIN LATERAL jsonb_each(COALESCE(a.read_receipts, '{}'::jsonb)) AS kv
JOIN public.members AS m ON kv.key ~ '^[0-9]{1,18}$' AND m.id = kv.key::BIGINT
ON CONFLICT (announcement_id, member_id) DO NOTHING;

-- 4d) Backfill member_push_subscriptions from members.push_subscription
INSERT INTO public.member_push_subscriptions (member_id, endpoint, p256dh, auth_key, raw_subscription)
SELECT
  m.id,
  m.push_subscription ->> 'endpoint',
  COALESCE(NULLIF(m.push_subscription -> 'keys' ->> 'p256dh', ''), 'legacy'),
  COALESCE(NULLIF(m.push_subscription -> 'keys' ->> 'auth', ''), 'legacy'),
  m.push_subscription
FROM public.members m
WHERE m.push_subscription IS NOT NULL
  AND COALESCE(m.push_subscription ->> 'endpoint', '') ~* '^https://'
ON CONFLICT (endpoint) DO UPDATE SET
  member_id = EXCLUDED.member_id,
  p256dh = EXCLUDED.p256dh,
  auth_key = EXCLUDED.auth_key,
  raw_subscription = EXCLUDED.raw_subscription;

-- 4e) Backfill member_custom_field_values directly from members.custom_fields
INSERT INTO public.member_custom_field_values (member_id, field_id, value)
SELECT
  m.id,
  f.id,
  left(COALESCE(kv.value, ''), 2000)
FROM public.members AS m
CROSS JOIN LATERAL jsonb_each_text(
  CASE WHEN jsonb_typeof(m.custom_fields) = 'object' THEN m.custom_fields ELSE '{}'::jsonb END
) AS kv
JOIN public.member_custom_fields AS f ON kv.key ~ '^[0-9]{1,18}$' AND f.id = kv.key::BIGINT
ON CONFLICT (member_id, field_id) DO NOTHING;

-- ============================================================================
-- 5. Upgrade Key RPCs to Use 3NF Tables Directly (with SET search_path = '')
-- ============================================================================

-- 5a) get_member_bonus_total: indexed SUM(points) on bonus_ledger (zero regex!)
CREATE OR REPLACE FUNCTION public.get_member_bonus_total(
  p_member_id BIGINT,
  p_device_token TEXT
)
RETURNS BIGINT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_total BIGINT;
BEGIN
  PERFORM public.assert_member_device(p_member_id, p_device_token);
  SELECT COALESCE(pg_catalog.sum(bl.points), 0)::BIGINT
  INTO v_total
  FROM public.bonus_ledger AS bl
  WHERE bl.member_id = p_member_id;
  RETURN v_total;
END;
$$;
REVOKE ALL ON FUNCTION public.get_member_bonus_total(BIGINT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_member_bonus_total(BIGINT, TEXT) TO anon, authenticated;

-- 5b) save_push_subscription: stores in isolated member_push_subscriptions table
CREATE OR REPLACE FUNCTION public.save_push_subscription(
  p_member_id BIGINT,
  p_email TEXT,
  p_subscription JSONB,
  p_device_token TEXT DEFAULT NULL
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_actual_email TEXT;
  v_endpoint TEXT;
BEGIN
  PERFORM public.assert_member_device(p_member_id, p_device_token);
  SELECT pg_catalog.lower(pg_catalog.btrim(email)) INTO v_actual_email
  FROM public.members WHERE id = p_member_id;
  IF v_actual_email IS NULL OR v_actual_email <> pg_catalog.lower(pg_catalog.btrim(COALESCE(p_email, ''))) THEN
    RAISE EXCEPTION 'UNAUTHORIZED: بيانات المطابقة غير صحيحة.';
  END IF;
  IF p_subscription IS NULL OR p_subscription = 'null'::jsonb OR pg_catalog.octet_length(p_subscription::TEXT) > 4096 THEN
    RAISE EXCEPTION 'INVALID_SUBSCRIPTION: بيانات الاشتراك غير صالحة.';
  END IF;
  v_endpoint := COALESCE(p_subscription ->> 'endpoint', '');
  IF v_endpoint !~* '^https://' THEN
    RAISE EXCEPTION 'INVALID_SUBSCRIPTION: نقطة نهاية الاشتراك غير صالحة.';
  END IF;

  INSERT INTO public.member_push_subscriptions (member_id, endpoint, p256dh, auth_key, raw_subscription)
  VALUES (
    p_member_id,
    v_endpoint,
    COALESCE(NULLIF(p_subscription -> 'keys' ->> 'p256dh', ''), 'unknown'),
    COALESCE(NULLIF(p_subscription -> 'keys' ->> 'auth', ''), 'unknown'),
    p_subscription
  )
  ON CONFLICT (endpoint) DO UPDATE SET
    member_id = EXCLUDED.member_id,
    p256dh = EXCLUDED.p256dh,
    auth_key = EXCLUDED.auth_key,
    raw_subscription = EXCLUDED.raw_subscription,
    updated_at = pg_catalog.now();

  -- Keep legacy column populated ONLY until push-notify Edge Function cutover completes
  UPDATE public.members SET push_subscription = p_subscription WHERE id = p_member_id;
  RETURN true;
END;
$$;
REVOKE ALL ON FUNCTION public.save_push_subscription(BIGINT, TEXT, JSONB, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.save_push_subscription(BIGINT, TEXT, JSONB, TEXT) TO anon, authenticated;

-- 5c) Announcement receipts RPCs: write directly to announcement_receipts (stops JSONB bloat!)
CREATE OR REPLACE FUNCTION public.mark_announcement_viewed(
  p_announcement_id BIGINT,
  p_member_id BIGINT,
  p_device_token TEXT DEFAULT NULL
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF p_announcement_id IS NULL OR p_announcement_id <= 0 THEN
    RAISE EXCEPTION 'INVALID_ID: معرّف الإعلان غير صالح.';
  END IF;
  PERFORM public.assert_member_device(p_member_id, p_device_token);
  IF NOT EXISTS (SELECT 1 FROM public.announcements WHERE id = p_announcement_id) THEN
    RETURN false;
  END IF;

  INSERT INTO public.announcement_receipts (announcement_id, member_id, viewed_at, last_viewed_at, view_count)
  VALUES (p_announcement_id, p_member_id, pg_catalog.now(), pg_catalog.now(), 1)
  ON CONFLICT (announcement_id, member_id) DO UPDATE SET
    viewed_at = COALESCE(public.announcement_receipts.viewed_at, pg_catalog.now()),
    last_viewed_at = pg_catalog.now(),
    view_count = public.announcement_receipts.view_count + 1,
    updated_at = pg_catalog.now();

  RETURN true;
END;
$$;
REVOKE ALL ON FUNCTION public.mark_announcement_viewed(BIGINT, BIGINT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.mark_announcement_viewed(BIGINT, BIGINT, TEXT) TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.mark_announcement_read(
  p_announcement_id BIGINT,
  p_member_id BIGINT,
  p_device_token TEXT DEFAULT NULL
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF p_announcement_id IS NULL OR p_announcement_id <= 0 THEN
    RAISE EXCEPTION 'INVALID_ID: معرّف الإعلان غير صالح.';
  END IF;
  PERFORM public.assert_member_device(p_member_id, p_device_token);
  IF NOT EXISTS (SELECT 1 FROM public.announcements WHERE id = p_announcement_id) THEN
    RETURN false;
  END IF;

  INSERT INTO public.announcement_receipts (announcement_id, member_id, viewed_at, last_viewed_at, view_count, read_at)
  VALUES (p_announcement_id, p_member_id, pg_catalog.now(), pg_catalog.now(), 1, pg_catalog.now())
  ON CONFLICT (announcement_id, member_id) DO UPDATE SET
    viewed_at = COALESCE(public.announcement_receipts.viewed_at, pg_catalog.now()),
    read_at = COALESCE(public.announcement_receipts.read_at, pg_catalog.now()),
    updated_at = pg_catalog.now();

  RETURN true;
END;
$$;
REVOKE ALL ON FUNCTION public.mark_announcement_read(BIGINT, BIGINT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.mark_announcement_read(BIGINT, BIGINT, TEXT) TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.dismiss_announcement(
  p_announcement_id BIGINT,
  p_member_id BIGINT,
  p_device_token TEXT DEFAULT NULL
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF p_announcement_id IS NULL OR p_announcement_id <= 0 THEN
    RAISE EXCEPTION 'INVALID_ID: معرّف الإعلان غير صالح.';
  END IF;
  PERFORM public.assert_member_device(p_member_id, p_device_token);
  IF NOT EXISTS (SELECT 1 FROM public.announcements WHERE id = p_announcement_id) THEN
    RETURN false;
  END IF;

  INSERT INTO public.announcement_receipts (
    announcement_id, member_id, viewed_at, last_viewed_at, view_count, read_at, dismissed_at
  )
  VALUES (
    p_announcement_id, p_member_id, pg_catalog.now(), pg_catalog.now(), 1, pg_catalog.now(), pg_catalog.now()
  )
  ON CONFLICT (announcement_id, member_id) DO UPDATE SET
    viewed_at = COALESCE(public.announcement_receipts.viewed_at, pg_catalog.now()),
    read_at = COALESCE(public.announcement_receipts.read_at, pg_catalog.now()),
    dismissed_at = COALESCE(public.announcement_receipts.dismissed_at, pg_catalog.now()),
    updated_at = pg_catalog.now();

  RETURN true;
END;
$$;
REVOKE ALL ON FUNCTION public.dismiss_announcement(BIGINT, BIGINT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.dismiss_announcement(BIGINT, BIGINT, TEXT) TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.get_announcement_details(p_announcement_id BIGINT)
RETURNS TABLE (
  member_id BIGINT,
  full_name TEXT,
  email TEXT,
  viewed_at TIMESTAMPTZ,
  last_viewed_at TIMESTAMPTZ,
  view_count INTEGER,
  read_at TIMESTAMPTZ,
  dismissed_at TIMESTAMPTZ
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_audience JSONB;
BEGIN
  IF NOT private.is_admin() THEN
    RAISE EXCEPTION 'ADMIN_ONLY: تفاصيل الإعلان متاحة للإدارة فقط.' USING ERRCODE = '42501';
  END IF;
  IF p_announcement_id IS NULL OR p_announcement_id <= 0 THEN
    RAISE EXCEPTION 'INVALID_ID: معرّف الإعلان غير صالح.';
  END IF;

  SELECT a.target_audience INTO v_audience FROM public.announcements a WHERE a.id = p_announcement_id;
  IF NOT FOUND THEN RETURN; END IF;

  RETURN QUERY
  SELECT
    m.id,
    m.full_name,
    m.email,
    r.viewed_at,
    r.last_viewed_at,
    COALESCE(r.view_count, 0),
    r.read_at,
    r.dismissed_at
  FROM public.members m
  LEFT JOIN public.announcement_receipts r
    ON r.announcement_id = p_announcement_id AND r.member_id = m.id
  WHERE COALESCE(v_audience ->> 'type', 'all') = 'all'
     OR EXISTS (
       SELECT 1 FROM public.announcement_targets t
       WHERE t.announcement_id = p_announcement_id AND t.member_id = m.id
     )
     OR EXISTS (
       SELECT 1 FROM public.announcement_targets t
       JOIN public.internal_team_members tm ON tm.team_id = t.team_id
       WHERE t.announcement_id = p_announcement_id AND tm.member_id = m.id
     )
  ORDER BY m.full_name;
END;
$$;
REVOKE ALL ON FUNCTION public.get_announcement_details(BIGINT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_announcement_details(BIGINT) TO authenticated;

CREATE OR REPLACE FUNCTION public.get_announcement_stats(p_announcement_id BIGINT)
RETURNS TABLE (
  total_recipients INTEGER,
  read_count INTEGER,
  dismissed_count INTEGER,
  pending_count INTEGER,
  viewed_count INTEGER
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_audience JSONB;
BEGIN
  IF NOT private.is_admin() THEN
    RAISE EXCEPTION 'ADMIN_ONLY: إحصاءات الإعلان متاحة للإدارة فقط.' USING ERRCODE = '42501';
  END IF;
  IF p_announcement_id IS NULL OR p_announcement_id <= 0 THEN
    RAISE EXCEPTION 'INVALID_ID: معرّف الإعلان غير صالح.';
  END IF;

  SELECT a.target_audience INTO v_audience FROM public.announcements a WHERE a.id = p_announcement_id;
  IF NOT FOUND THEN RETURN; END IF;

  RETURN QUERY
  WITH recipients AS (
    SELECT m.id AS mid
    FROM public.members m
    WHERE COALESCE(v_audience ->> 'type', 'all') = 'all'
       OR EXISTS (SELECT 1 FROM public.announcement_targets t WHERE t.announcement_id = p_announcement_id AND t.member_id = m.id)
       OR EXISTS (
         SELECT 1 FROM public.announcement_targets t
         JOIN public.internal_team_members tm ON tm.team_id = t.team_id
         WHERE t.announcement_id = p_announcement_id AND tm.member_id = m.id
       )
  )
  SELECT
    pg_catalog.count(rec.mid)::INT,
    pg_catalog.count(r.read_at)::INT,
    pg_catalog.count(r.dismissed_at)::INT,
    (pg_catalog.count(rec.mid) - pg_catalog.count(r.read_at))::INT,
    pg_catalog.count(r.viewed_at)::INT
  FROM recipients rec
  LEFT JOIN public.announcement_receipts r
    ON r.announcement_id = p_announcement_id AND r.member_id = rec.mid;
END;
$$;
REVOKE ALL ON FUNCTION public.get_announcement_stats(BIGINT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_announcement_stats(BIGINT) TO authenticated;

-- 5d) get_member_announcements: preserves exact 7-column contract + reads 3NF tables
CREATE OR REPLACE FUNCTION public.get_member_announcements(
  p_member_id BIGINT,
  p_device_token TEXT DEFAULT NULL
)
RETURNS TABLE (
  id BIGINT,
  created_at TIMESTAMPTZ,
  title TEXT,
  content TEXT,
  priority TEXT,
  is_read BOOLEAN,
  is_dismissed BOOLEAN
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  PERFORM public.assert_member_device(p_member_id, p_device_token);

  RETURN QUERY
  SELECT
    a.id,
    a.created_at,
    a.title,
    a.content,
    a.priority,
    (r.read_at IS NOT NULL) AS is_read,
    (r.dismissed_at IS NOT NULL) AS is_dismissed
  FROM public.announcements a
  LEFT JOIN public.announcement_receipts r
    ON r.announcement_id = a.id AND r.member_id = p_member_id
  WHERE a.is_active = true
    AND (a.expires_at IS NULL OR a.expires_at > pg_catalog.now())
    AND r.dismissed_at IS NULL
    AND (
      COALESCE(a.target_audience ->> 'type', 'all') = 'all'
      OR EXISTS (SELECT 1 FROM public.announcement_targets t WHERE t.announcement_id = a.id AND t.member_id = p_member_id)
      OR EXISTS (
        SELECT 1 FROM public.announcement_targets t
        JOIN public.internal_team_members tm ON tm.team_id = t.team_id
        WHERE t.announcement_id = a.id AND tm.member_id = p_member_id
      )
    )
  ORDER BY
    CASE a.priority
      WHEN 'urgent' THEN 4
      WHEN 'high'   THEN 3
      WHEN 'normal' THEN 2
      ELSE 1
    END DESC,
    a.created_at DESC
  LIMIT 50;
END;
$$;
REVOKE ALL ON FUNCTION public.get_member_announcements(BIGINT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_member_announcements(BIGINT, TEXT) TO anon, authenticated;

-- ============================================================================
-- 6. SECURITY INVOKER Views over Normalized 3NF Tables (Respect Caller RLS!)
-- ============================================================================
CREATE OR REPLACE VIEW public.v_member_rankings
WITH (security_invoker = true) AS
SELECT
  m.id AS member_id,
  m.full_name,
  m.email,
  m.work_status,
  m.bonus_infinite,
  m.completion_rank,
  COALESCE(bl.total_bonus, 0)::BIGINT AS total_bonus,
  COALESCE(ta.assigned_tasks, 0)::INT AS assigned_tasks,
  COALESCE(ta.approved_tasks, 0)::INT AS approved_tasks
FROM public.members m
LEFT JOIN (
  SELECT member_id, sum(points) AS total_bonus
  FROM public.bonus_ledger
  GROUP BY member_id
) bl ON bl.member_id = m.id
LEFT JOIN (
  SELECT
    member_id,
    count(*) AS assigned_tasks,
    count(*) FILTER (WHERE status = 'approved') AS approved_tasks
  FROM public.task_assignments
  GROUP BY member_id
) ta ON ta.member_id = m.id;

CREATE OR REPLACE VIEW public.v_team_performance
WITH (security_invoker = true) AS
SELECT
  t.id AS team_id,
  t.name AS team_name,
  t.lead_member_id,
  count(DISTINCT tm.member_id)::INT AS member_count,
  COALESCE(sum(ta.assigned_tasks), 0)::INT AS total_assignments,
  COALESCE(sum(ta.approved_tasks), 0)::INT AS approved_assignments,
  COALESCE(sum(bl.total_bonus), 0)::BIGINT AS team_bonus_total
FROM public.internal_teams t
LEFT JOIN public.internal_team_members tm ON tm.team_id = t.id
LEFT JOIN (
  SELECT
    member_id,
    count(*) AS assigned_tasks,
    count(*) FILTER (WHERE status = 'approved') AS approved_tasks
  FROM public.task_assignments
  GROUP BY member_id
) ta ON ta.member_id = tm.member_id
LEFT JOIN (
  SELECT member_id, sum(points) AS total_bonus
  FROM public.bonus_ledger
  GROUP BY member_id
) bl ON bl.member_id = tm.member_id
GROUP BY t.id, t.name, t.lead_member_id;

REVOKE ALL ON public.v_member_rankings FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.v_team_performance FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.v_member_rankings TO authenticated, service_role;
GRANT SELECT ON public.v_team_performance TO authenticated, service_role;

COMMIT;


NOTIFY pgrst, 'reload schema';
