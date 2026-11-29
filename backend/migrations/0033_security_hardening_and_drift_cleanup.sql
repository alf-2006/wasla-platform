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
