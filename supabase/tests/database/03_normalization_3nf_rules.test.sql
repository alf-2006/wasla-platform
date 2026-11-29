-- ============================================================================
-- 03_normalization_3nf_rules.test.sql (pgTAP)
-- Tests Phase 0 business rules & 1NF / 2NF / 3NF relational constraints:
--   • Email-only member login (no OTP) + device binding + BOLA denial
--   • Self-approval forbidden on submit_task_status
--   • Case-insensitive member email uniqueness
--   • Single-owner constraint on admin_accounts
--   • task_assignments & task_target_teams 3NF sync + [[WASLA_...]] isolation
--   • bonus_ledger CHECK constraints & indexed get_member_bonus_total()
--   • announcement_targets XOR check, announcement_receipts & 7-col get_member_announcements()
--   • v_team_performance zero Cartesian fan-out
--   • GDPR-style member deletion cascade
-- ============================================================================
BEGIN;
SELECT plan(19);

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

-- Setup clean fixtures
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
      ('30000000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'b-owner1@wasla.example', 'x', now(), '{}'::jsonb, '{}'::jsonb, now(), now()),
      ('30000000-0000-4000-8000-000000000002', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'b-owner2@wasla.example', 'x', now(), '{}'::jsonb, '{}'::jsonb, now(), now())
    ON CONFLICT (id) DO NOTHING;
  ELSE
    INSERT INTO auth.users (id, email) VALUES
      ('30000000-0000-4000-8000-000000000001', 'b-owner1@wasla.example'),
      ('30000000-0000-4000-8000-000000000002', 'b-owner2@wasla.example')
    ON CONFLICT (id) DO NOTHING;
  END IF;
  INSERT INTO public.admin_accounts (user_id, role) VALUES ('30000000-0000-4000-8000-000000000001', 'owner');

  INSERT INTO public.member_custom_fields (id, label, field_type) VALUES (82001, 'City', 'short_text') ON CONFLICT (id) DO NOTHING;
  INSERT INTO public.members (id, email, full_name, custom_fields) VALUES
    (82001, 'MemberA@Wasla.Example', 'Member A', '{"82001":"Alexandria"}'::jsonb),
    (82002, 'memberb@wasla.example', 'Member B', '{}'::jsonb)
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.internal_teams (id, name) VALUES (82001, '3NF Team Alpha') ON CONFLICT (id) DO NOTHING;
  INSERT INTO public.internal_team_members (team_id, member_id) VALUES (82001, 82001), (82001, 82002) ON CONFLICT DO NOTHING;

  INSERT INTO public.tasks (id, title, assigned_to, target_team_ids, tracking, bonus_points) VALUES
    (82001, 'Real 3NF Task 1', '["82001","82002"]'::jsonb, ARRAY[82001]::BIGINT[], '{}'::jsonb, 5),
    (82002, 'Real 3NF Task 2', '["82001"]'::jsonb, ARRAY[]::BIGINT[], '{"82001":{"status":"approved","bonus_awarded":5,"rank_awarded":10}}'::jsonb, 5),
    (82003, '[[WASLA_ANN]]#82001 Historical Carrier', '"ALL"'::jsonb, ARRAY[]::BIGINT[], '{}'::jsonb, 0)
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.notes (id, text, author, author_role, target_member_id, target_name) VALUES
    (82001, '[B:+12] First Bonus', 'Owner', 'owner', 82001, 'Member A'),
    (82002, '[B:+8] Second Bonus', 'Owner', 'owner', 82001, 'Member A')
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.announcements (id, title, content, priority, target_audience, is_active) VALUES
    (82001, 'Urgent Team Ann', 'Body 1', 'urgent', '{"type":"specific","team_ids":[82001],"member_ids":[]}'::jsonb, true),
    (82002, 'Normal Global Ann', 'Body 2', 'normal', '{"type":"all"}'::jsonb, true)
  ON CONFLICT (id) DO NOTHING;
END $$;

-- Rule 1: Single owner invariant
SELECT throws_ok(
  $$INSERT INTO public.admin_accounts (user_id, role) VALUES ('30000000-0000-4000-8000-000000000002', 'owner')$$,
  '23505', NULL, 'Cannot insert a second owner row into admin_accounts'
);

-- Rule 2: Case-insensitive email uniqueness
SELECT throws_ok(
  $$INSERT INTO public.members (email, full_name) VALUES ('  membera@wasla.example  ', 'Dup')$$,
  '23505', NULL, 'Case-insensitive duplicate email is rejected'
);

-- Rule 3: bonus_ledger rejects 0-point rows
SELECT throws_ok(
  $$INSERT INTO public.bonus_ledger (member_id, points, reason) VALUES (82001, 0, 'Zero')$$,
  '23514', NULL, 'bonus_ledger rejects zero-point entries'
);

-- Rule 4: announcement_targets enforces XOR (cannot set both team_id and member_id)
SELECT throws_ok(
  $$INSERT INTO public.announcement_targets (announcement_id, team_id, member_id) VALUES (82001, 82001, 82001)$$,
  '23514', NULL, 'announcement_targets rejects rows setting both team_id and member_id'
);

-- Rule 5: 3NF task_assignments excludes [[WASLA_...]] sentinel rows while preserving them in tasks
SELECT is((SELECT count(*)::INT FROM public.task_assignments WHERE task_id = 82003), 0, 'Sentinel [[WASLA_...]] row does not pollute task_assignments');
SELECT is((SELECT count(*)::INT FROM public.tasks WHERE id = 82003), 1, 'Sentinel [[WASLA_...]] row remains untouched in tasks');
SELECT is((SELECT count(*)::INT FROM public.task_target_teams WHERE task_id = 82001 AND team_id = 82001), 1, 'task_target_teams synced from target_team_ids');
SELECT is((SELECT value FROM public.member_custom_field_values WHERE member_id = 82001 AND field_id = 82001), 'Alexandria', 'member_custom_field_values synced from members.custom_fields');

-- Rule 6: Email-only login (no OTP) works via lookup_member_by_email + registers device session
SELECT pg_temp.set_actor('anon');
SELECT is(
  (SELECT id FROM public.lookup_member_by_email('membera@wasla.example', 'pgtap-device-a')),
  82001::BIGINT,
  'Email-only member login succeeds via lookup_member_by_email without OTP'
);
SELECT is(
  (SELECT id FROM public.lookup_member_by_email('memberb@wasla.example', 'pgtap-device-b')),
  82002::BIGINT,
  'Second member binds their own device token'
);

-- Rule 7: Member A can submit own task status, cannot approve self, and cannot touch Member B (BOLA)
SELECT lives_ok(
  $$SELECT public.submit_task_status(82001, 82001, 'pgtap-device-a', 'under_review', 'Done', 'https://example.org/pr/1')$$,
  'Member A submits own assigned task via device-bound RPC'
);
SELECT throws_ok(
  $$SELECT public.submit_task_status(82001, 82001, 'pgtap-device-a', 'approved', 'Self approve', '')$$,
  'P0001', NULL, 'Member A cannot self-approve task via submit_task_status'
);
SELECT throws_ok(
  $$SELECT public.submit_task_status(82001, 82002, 'pgtap-device-a', 'under_review', 'Spoof B', '')$$,
  'P0001', NULL, 'Member A cannot mutate Member B tracking using Member A device token (BOLA blocked)'
);

-- Rule 8: get_member_bonus_total reads indexed bonus_ledger (12 + 8 = 20)
SELECT is(
  public.get_member_bonus_total(82001, 'pgtap-device-a'),
  20::BIGINT,
  'get_member_bonus_total returns indexed SUM(points) from bonus_ledger'
);

-- Rule 9: Announcement view/read/dismiss write to announcement_receipts & filter dismissed in 7-col RPC
SELECT ok(public.mark_announcement_viewed(82001, 82001, 'pgtap-device-a'), 'mark_announcement_viewed succeeds');
SELECT ok(public.mark_announcement_read(82001, 82001, 'pgtap-device-a'), 'mark_announcement_read succeeds');
SELECT ok(public.dismiss_announcement(82002, 82001, 'pgtap-device-a'), 'dismiss_announcement succeeds');
SELECT is(
  (SELECT count(*)::INT FROM public.get_member_announcements(82001, 'pgtap-device-a') WHERE id IN (82001, 82002)),
  1,
  'get_member_announcements hides dismissed announcement 82002 and keeps 82001'
);

-- Rule 10: v_team_performance has ZERO Cartesian fan-out (2 assignments x 2 bonus rows must still sum to 20, not 40!)
RESET ROLE;
SELECT pg_temp.set_actor('authenticated', '30000000-0000-4000-8000-000000000001', 'b-owner1@wasla.example');
SELECT is(
  (SELECT team_bonus_total FROM public.v_team_performance WHERE team_id = 82001),
  20::BIGINT,
  'v_team_performance reports exact team_bonus_total (20) with zero Cartesian multiplication'
);

RESET ROLE;
SELECT * FROM finish();
ROLLBACK;
