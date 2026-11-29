-- ============================================================================
-- 02_rls_and_roles.test.sql (pgTAP)
-- Tests every RLS policy & privilege boundary across roles:
--   • anon
--   • plain authenticated user (not in admin_accounts)
--   • limited admin (only `tasks` permission)
--   • full admin (all section permissions)
--   • owner
-- Uses fake users created inside the test transaction and rolls back cleanly.
-- ============================================================================
BEGIN;
SELECT plan(24);

-- Helper to switch JWT identity cleanly across both real Supabase and plain PG
CREATE OR REPLACE FUNCTION pg_temp.set_actor(p_role TEXT, p_uid UUID DEFAULT NULL, p_email TEXT DEFAULT NULL)
RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN
  IF p_uid IS NULL THEN
    PERFORM set_config('request.jwt.claim.sub', '', true);
    PERFORM set_config('request.jwt.claim.email', '', true);
    PERFORM set_config('request.jwt.claim.role', p_role, true);
    PERFORM set_config('request.jwt.claims', jsonb_build_object('role', p_role)::TEXT, true);
  ELSE
    PERFORM set_config('request.jwt.claim.sub', p_uid::TEXT, true);
    PERFORM set_config('request.jwt.claim.email', COALESCE(p_email, ''), true);
    PERFORM set_config('request.jwt.claim.role', p_role, true);
    PERFORM set_config(
      'request.jwt.claims',
      jsonb_build_object('sub', p_uid::TEXT, 'email', COALESCE(p_email, ''), 'role', p_role)::TEXT,
      true
    );
  END IF;
  EXECUTE format('SET LOCAL ROLE %I', p_role);
END $$;

-- Seed isolated test fixtures inside this rolled-back transaction
DO $$
DECLARE
  v_has_gotrue BOOLEAN;
BEGIN
  SELECT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'auth' AND table_name = 'users' AND column_name = 'encrypted_password'
  ) INTO v_has_gotrue;

  -- Clear any seeded owner row inside this transaction so our test owner is deterministic
  DELETE FROM public.admin_accounts;

  IF v_has_gotrue THEN
    INSERT INTO auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
    VALUES
      ('20000000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 't-owner@wasla.example', 'x', now(), '{}'::jsonb, '{}'::jsonb, now(), now()),
      ('20000000-0000-4000-8000-000000000002', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 't-full@wasla.example', 'x', now(), '{}'::jsonb, '{}'::jsonb, now(), now()),
      ('20000000-0000-4000-8000-000000000003', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 't-tasks@wasla.example', 'x', now(), '{}'::jsonb, '{}'::jsonb, now(), now()),
      ('20000000-0000-4000-8000-000000000004', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 't-plain@wasla.example', 'x', now(), '{}'::jsonb, '{"role":"owner"}'::jsonb, now(), now())
    ON CONFLICT (id) DO NOTHING;
  ELSE
    INSERT INTO auth.users (id, email) VALUES
      ('20000000-0000-4000-8000-000000000001', 't-owner@wasla.example'),
      ('20000000-0000-4000-8000-000000000002', 't-full@wasla.example'),
      ('20000000-0000-4000-8000-000000000003', 't-tasks@wasla.example'),
      ('20000000-0000-4000-8000-000000000004', 't-plain@wasla.example')
    ON CONFLICT (id) DO NOTHING;
  END IF;

  INSERT INTO public.admin_accounts (user_id, role, permissions) VALUES
    ('20000000-0000-4000-8000-000000000001', 'owner', '{"dashboard":true,"members":true,"tasks":true,"ranking":true,"notes":true,"evaluations":true,"announcements":true,"whatsapp":true,"ai_assistant":true}'::jsonb),
    ('20000000-0000-4000-8000-000000000002', 'admin', '{"dashboard":true,"members":true,"tasks":true,"ranking":true,"notes":true,"evaluations":true,"announcements":true,"whatsapp":true,"ai_assistant":true}'::jsonb),
    ('20000000-0000-4000-8000-000000000003', 'admin', '{"dashboard":false,"members":false,"tasks":true,"ranking":false,"notes":false,"evaluations":false,"announcements":false,"whatsapp":false,"ai_assistant":false}'::jsonb);

  INSERT INTO public.members (id, email, full_name) VALUES (81001, 'rls-m1@wasla.example', 'RLS Member 1') ON CONFLICT (id) DO NOTHING;
  INSERT INTO public.tasks (id, title, assigned_to, tracking) VALUES (81001, 'RLS Task 1', '["81001"]'::jsonb, '{}'::jsonb) ON CONFLICT (id) DO NOTHING;
  INSERT INTO public.notes (id, text, target_member_id, target_name) VALUES (81001, '[B:+5] RLS Bonus', 81001, 'RLS Member 1') ON CONFLICT (id) DO NOTHING;
  INSERT INTO public.announcements (id, title, content) VALUES (81001, 'RLS Ann', 'Body') ON CONFLICT (id) DO NOTHING;
  INSERT INTO public.member_evaluations (id, member_id, title, grade, points) VALUES (81001, 81001, 'RLS Eval', 'good', 5) ON CONFLICT (id) DO NOTHING;
  INSERT INTO public.member_custom_fields (id, label, field_type) VALUES (81001, 'RLS Field', 'short_text') ON CONFLICT (id) DO NOTHING;
  INSERT INTO public.member_registration_invites (id, token_hash, expires_at) VALUES (81001, 'rls-hash-81001', now() + interval '1 day') ON CONFLICT (id) DO NOTHING;
  INSERT INTO public.member_push_subscriptions (member_id, endpoint, p256dh, auth_key, raw_subscription)
  VALUES (81001, 'https://push.wasla.example/rls-81001', 'pub', 'auth', '{"endpoint":"https://push.wasla.example/rls-81001"}'::jsonb)
  ON CONFLICT (endpoint) DO NOTHING;
END $$;

-- === ROLE 1: anon (must be blocked from direct table reads/writes & admin RPCs) ===
SELECT pg_temp.set_actor('anon');
SELECT throws_ok('SELECT * FROM public.members', '42501', NULL, 'anon denied SELECT on public.members');
SELECT throws_ok('SELECT * FROM public.tasks', '42501', NULL, 'anon denied SELECT on public.tasks');
SELECT throws_ok('SELECT * FROM public.notes', '42501', NULL, 'anon denied SELECT on public.notes');
SELECT throws_ok('SELECT * FROM public.bonus_ledger', '42501', NULL, 'anon denied SELECT on public.bonus_ledger');
SELECT throws_ok('SELECT * FROM public.member_push_subscriptions', '42501', NULL, 'anon denied SELECT on member_push_subscriptions');
SELECT throws_ok('SELECT * FROM public.v_member_rankings', '42501', NULL, 'anon denied SELECT on v_member_rankings');
SELECT throws_ok('SELECT public.get_groq_key_from_vault()', '42501', NULL, 'anon denied get_groq_key_from_vault()');

-- === ROLE 2: plain authenticated user (even with spoofed user_metadata.role = "owner"!) ===
RESET ROLE;
SELECT pg_temp.set_actor('authenticated', '20000000-0000-4000-8000-000000000004', 't-plain@wasla.example');
SELECT is((SELECT count(*)::INT FROM public.members), 0, 'plain authenticated sees 0 rows in members (ignores user_metadata)');
SELECT is((SELECT count(*)::INT FROM public.tasks), 0, 'plain authenticated sees 0 rows in tasks');
SELECT is((SELECT count(*)::INT FROM public.notes), 0, 'plain authenticated sees 0 rows in notes');
SELECT is((SELECT count(*)::INT FROM public.member_evaluations), 0, 'plain authenticated sees 0 rows in member_evaluations');
SELECT is((SELECT count(*)::INT FROM public.task_assignments), 0, 'plain authenticated sees 0 rows in task_assignments');
SELECT is((SELECT count(*)::INT FROM public.v_member_rankings), 0, 'plain authenticated sees 0 rows in v_member_rankings (security_invoker)');
SELECT throws_ok(
  $$INSERT INTO public.members (email, full_name) VALUES ('hack@wasla.example', 'Hack')$$,
  '42501', NULL, 'plain authenticated denied INSERT on members'
);
SELECT throws_ok(
  $$INSERT INTO public.member_evaluations (member_id, title, grade, points) VALUES (81001, 'Hack', 'good', 1)$$,
  '42501', NULL, 'plain authenticated denied INSERT on member_evaluations'
);

-- === ROLE 3: limited admin (tasks permission ONLY) ===
RESET ROLE;
SELECT pg_temp.set_actor('authenticated', '20000000-0000-4000-8000-000000000003', 't-tasks@wasla.example');
SELECT ok((SELECT count(*) FROM public.tasks WHERE id = 81001) = 1, 'tasks-only admin can SELECT tasks');
SELECT ok((SELECT count(*) FROM public.task_assignments WHERE task_id = 81001) = 1, 'tasks-only admin can SELECT task_assignments');
SELECT is((SELECT count(*)::INT FROM public.notes), 0, 'tasks-only admin sees 0 rows in notes');
SELECT is((SELECT count(*)::INT FROM public.bonus_ledger), 0, 'tasks-only admin sees 0 rows in bonus_ledger');
SELECT is((SELECT count(*)::INT FROM public.announcements), 0, 'tasks-only admin sees 0 rows in announcements');
SELECT throws_ok(
  $$INSERT INTO public.members (email, full_name) VALUES ('no-perm@wasla.example', 'No Perm')$$,
  '42501', NULL, 'tasks-only admin denied INSERT on members'
);

-- === ROLE 4: full admin & owner ===
RESET ROLE;
SELECT pg_temp.set_actor('authenticated', '20000000-0000-4000-8000-000000000002', 't-full@wasla.example');
SELECT ok((SELECT count(*) FROM public.bonus_ledger WHERE legacy_note_id = 81001) = 1, 'full admin can SELECT bonus_ledger');
SELECT throws_ok('SELECT * FROM public.member_push_subscriptions', '42501', NULL, 'even full admin denied SELECT on member_push_subscriptions');

RESET ROLE;
SELECT pg_temp.set_actor('authenticated', '20000000-0000-4000-8000-000000000001', 't-owner@wasla.example');
SELECT lives_ok(
  $$INSERT INTO public.member_evaluations (member_id, title, grade, points) VALUES (81001, 'Owner Eval', 'excellent', 10)$$,
  'owner allowed INSERT on member_evaluations'
);

RESET ROLE;
SELECT * FROM finish();
ROLLBACK;
