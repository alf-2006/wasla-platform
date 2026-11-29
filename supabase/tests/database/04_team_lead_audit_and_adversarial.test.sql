-- ============================================================================
-- 04_team_lead_audit_and_adversarial.test.sql (pgTAP)
-- Adversarial security tests covering:
--   • Team Lead cross-team isolation (Lead A cannot act on Team B members)
--   • Team Lead self-action prohibition (cannot evaluate or approve self)
--   • Immutable admin_audit_logs (UPDATE / DELETE / TRUNCATE blocked)
--   • Owner-only get_admin_audit_logs() + zero secret leakage
--   • GDPR-style DELETE FROM members cascades cleanly to all 3NF child tables
-- ============================================================================
BEGIN;
SELECT plan(10);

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
    PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', p_uid::TEXT, 'email', COALESCE(p_email, ''), 'role', p_role)::TEXT, true);
  END IF;
  EXECUTE format('SET LOCAL ROLE %I', p_role);
END $$;

-- Setup fixtures
DO $$
DECLARE v_has_gotrue BOOLEAN;
BEGIN
  SELECT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'auth' AND table_name = 'users' AND column_name = 'encrypted_password'
  ) INTO v_has_gotrue;

  DELETE FROM public.admin_accounts;
  IF v_has_gotrue THEN
    INSERT INTO auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
    VALUES
      ('40000000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'adv-owner@wasla.example', 'x', now(), '{}'::jsonb, '{}'::jsonb, now(), now()),
      ('40000000-0000-4000-8000-000000000002', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'adv-admin@wasla.example', 'x', now(), '{}'::jsonb, '{}'::jsonb, now(), now())
    ON CONFLICT (id) DO NOTHING;
  ELSE
    INSERT INTO auth.users (id, email) VALUES
      ('40000000-0000-4000-8000-000000000001', 'adv-owner@wasla.example'),
      ('40000000-0000-4000-8000-000000000002', 'adv-admin@wasla.example')
    ON CONFLICT (id) DO NOTHING;
  END IF;
  INSERT INTO public.admin_accounts (user_id, role) VALUES
    ('40000000-0000-4000-8000-000000000001', 'owner'),
    ('40000000-0000-4000-8000-000000000002', 'admin');

  INSERT INTO public.members (id, email, full_name, session_token) VALUES
    (83001, 'lead-a@wasla.example',   'Lead A',   'super-secret-session-tok-83001'),
    (83002, 'member-a@wasla.example', 'Member A', NULL),
    (83003, 'member-b@wasla.example', 'Member B', NULL)
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.member_device_sessions (member_id, token_hash) VALUES
    (83001, encode(extensions.digest('adv-lead-token', 'sha256'), 'hex'))
  ON CONFLICT (member_id, token_hash) DO NOTHING;

  INSERT INTO public.internal_teams (id, name) VALUES
    (83001, 'Adv Team A'),
    (83002, 'Adv Team B')
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.internal_team_members (team_id, member_id) VALUES
    (83001, 83001),
    (83001, 83002),
    (83002, 83003)
  ON CONFLICT DO NOTHING;

  UPDATE public.internal_teams SET lead_member_id = 83001 WHERE id = 83001;

  INSERT INTO public.tasks (id, title, assigned_to, target_team_ids, tracking, created_by_team_id)
  VALUES (83001, 'Adv Team A Task', '["83001","83002"]'::jsonb, ARRAY[83001]::BIGINT[],
          '{"83001":{"status":"under_review"},"83002":{"status":"under_review"}}'::jsonb, 83001)
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.member_push_subscriptions (member_id, endpoint, p256dh, auth_key, raw_subscription)
  VALUES (83003, 'https://push.wasla.example/gdpr-83003', 'p', 'a', '{"endpoint":"https://push.wasla.example/gdpr-83003"}'::jsonb)
  ON CONFLICT (endpoint) DO NOTHING;
END $$;

-- 1. Team Lead A CAN evaluate Member A in Team A
SELECT pg_temp.set_actor('anon');
SELECT lives_ok(
  $$SELECT public.team_lead_add_evaluation(83001, 'adv-lead-token', 83001, 83002, 'Good job', 'excellent', 10, 'Great work')$$,
  'Team Lead A can evaluate Member A in Team A'
);

-- 2. Team Lead A CANNOT evaluate Member B (different team!)
SELECT throws_ok(
  $$SELECT public.team_lead_add_evaluation(83001, 'adv-lead-token', 83001, 83003, 'Cross team', 'good', 5, 'Should fail')$$,
  '42501', NULL, 'Team Lead A is blocked from evaluating Member B outside Team A'
);

-- 3. Team Lead A CANNOT evaluate self
SELECT throws_ok(
  $$SELECT public.team_lead_add_evaluation(83001, 'adv-lead-token', 83001, 83001, 'Self eval', 'excellent', 20, 'Self')$$,
  '42501', NULL, 'Team Lead A is blocked from self-evaluation (SELF_ACTION_FORBIDDEN)'
);

-- 4. Team Lead A CANNOT self-approve own task submission
SELECT throws_ok(
  $$SELECT public.team_lead_approve_task_submission(83001, 'adv-lead-token', 83001, 83001, 83001, 5)$$,
  '42501', NULL, 'Team Lead A is blocked from self-approving own task'
);

-- 5. Non-owner admin CANNOT read admin_audit_logs
RESET ROLE;
SELECT pg_temp.set_actor('authenticated', '40000000-0000-4000-8000-000000000002', 'adv-admin@wasla.example');
SELECT throws_ok(
  $$SELECT public.get_admin_audit_logs()$$,
  '42501', NULL, 'Non-owner admin is blocked from get_admin_audit_logs() (OWNER_ONLY)'
);

-- 6. Owner CAN read admin_audit_logs and session_token never leaked into audit metadata
RESET ROLE;
SELECT pg_temp.set_actor('authenticated', '40000000-0000-4000-8000-000000000001', 'adv-owner@wasla.example');
SELECT ok(
  (public.get_admin_audit_logs() ->> 'total')::INT >= 1
  AND public.get_admin_audit_logs()::TEXT NOT LIKE '%super-secret-session-tok%',
  'Owner reads audit log and session_token never leaks into audit payload'
);

-- 7-9. Audit log is strictly append-only (UPDATE, DELETE, TRUNCATE fail even as superuser!)
RESET ROLE;
SELECT throws_ok($$UPDATE public.admin_audit_logs SET summary = 'tampered'$$, '42501', NULL, 'UPDATE on admin_audit_logs blocked (AUDIT_LOG_IMMUTABLE)');
SELECT throws_ok($$DELETE FROM public.admin_audit_logs$$, '42501', NULL, 'DELETE on admin_audit_logs blocked (AUDIT_LOG_IMMUTABLE)');
SELECT throws_ok($$TRUNCATE public.admin_audit_logs$$, '42501', NULL, 'TRUNCATE on admin_audit_logs blocked (AUDIT_LOG_IMMUTABLE)');

-- 10. GDPR-style member deletion cascades cleanly across 3NF child tables
DELETE FROM public.members WHERE id = 83003;
SELECT is(
  (SELECT count(*)::INT FROM public.member_push_subscriptions WHERE member_id = 83003)
  + (SELECT count(*)::INT FROM public.internal_team_members WHERE member_id = 83003),
  0,
  'Deleting a member cascades cleanly to member_push_subscriptions and internal_team_members'
);

SELECT * FROM finish();
ROLLBACK;
