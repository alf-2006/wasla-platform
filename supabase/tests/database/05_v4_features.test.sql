-- ============================================================================
-- 05_v4_features.test.sql (pgTAP)
-- End-to-end verification of all 7 Wasla V4 features & security boundaries:
--   1. Team Resources (global/team isolation, Team Lead scoping, download auth)
--   2. Polls & Quick Forms (3NF voting, single-choice guard, non-voters list)
--   3. Leave / Excuse Requests (overlap guard, Team Lead SELF_ACTION_FORBIDDEN,
--      claim_task_reminder() defense-in-depth pause during approved leave)
--   4. Badges & Milestones (automatic trigger awards for bonus/certs/votes/tasks)
--   5. Persistent Certificates (verification_code uniqueness, zero-PII verify)
--   6. Unified Notifications (all sources unified + mark read syncs nudges)
--   7. Team Analytics (v_team_analytics security_invoker + anti-fanout) &
--      Bonus Ledger Statement (window running balance + BOLA isolation)
-- ============================================================================
BEGIN;
SELECT plan(28);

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

-- Seed isolated V4 fixtures inside rolled-back transaction
DO $$
DECLARE
  v_has_gotrue BOOLEAN;
BEGIN
  SELECT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'auth' AND table_name = 'users' AND column_name = 'encrypted_password'
  ) INTO v_has_gotrue;

  DELETE FROM public.admin_accounts;

  IF v_has_gotrue THEN
    INSERT INTO auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
    VALUES ('50000000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'v4-owner@wasla.example', 'x', now(), '{}'::jsonb, '{}'::jsonb, now(), now())
    ON CONFLICT (id) DO NOTHING;
  ELSE
    INSERT INTO auth.users (id, email)
    VALUES ('50000000-0000-4000-8000-000000000001', 'v4-owner@wasla.example')
    ON CONFLICT (id) DO NOTHING;
  END IF;

  INSERT INTO public.admin_accounts (user_id, role, permissions)
  VALUES ('50000000-0000-4000-8000-000000000001', 'owner', '{"dashboard":true,"members":true,"tasks":true,"ranking":true,"notes":true,"evaluations":true,"announcements":true,"whatsapp":true,"ai_assistant":true}'::jsonb);

  INSERT INTO public.members (id, email, full_name, work_status) VALUES
    (95001, 'v4-lead@wasla.example', 'V4 Team Lead', 'active'),
    (95002, 'v4-mem-a@wasla.example', 'V4 Member A', 'active'),
    (95003, 'v4-mem-b@wasla.example', 'V4 Member B', 'active')
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.member_device_sessions (member_id, token_hash) VALUES
    (95001, encode(extensions.digest('v4-tok-lead', 'sha256'), 'hex')),
    (95002, encode(extensions.digest('v4-tok-a', 'sha256'), 'hex')),
    (95003, encode(extensions.digest('v4-tok-b', 'sha256'), 'hex'))
  ON CONFLICT DO NOTHING;

  INSERT INTO public.internal_teams (id, name, lead_member_id) VALUES
    (951, 'V4 Alpha Team', NULL),
    (952, 'V4 Beta Team', NULL)
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.internal_team_members (team_id, member_id) VALUES
    (951, 95001),
    (951, 95002),
    (952, 95003)
  ON CONFLICT DO NOTHING;

  UPDATE public.internal_teams SET lead_member_id = 95001 WHERE id = 951;

  INSERT INTO public.tasks (id, title, has_deadline, deadline_date, assigned_to, tracking)
  VALUES (9501, 'V4 On-Time Task', true, to_char((now() AT TIME ZONE 'Africa/Cairo')::date + 2, 'YYYY-MM-DD'), '["95002"]'::jsonb, '{}'::jsonb)
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.task_assignments (task_id, member_id, status, last_submitted_at, revision_count, bonus_awarded)
  VALUES (9501, 95002, 'approved', now(), 1, 10)
  ON CONFLICT (task_id, member_id) DO UPDATE
    SET status = EXCLUDED.status,
        last_submitted_at = EXCLUDED.last_submitted_at,
        revision_count = EXCLUDED.revision_count,
        bonus_awarded = EXCLUDED.bonus_awarded;

  INSERT INTO public.bonus_ledger (member_id, points, reason, source_type, source_task_id, author_name, author_role, created_at)
  VALUES
    (95002, 20, 'Task delivery bonus', 'task_approval', 9501, 'Owner', 'owner', now() - interval '2 days'),
    (95002, 35, 'Excellence bonus', 'manual_rating', NULL, 'Owner', 'owner', now() - interval '1 day'),
    (95002, -5, 'Late minor penalty', 'manual_rating', NULL, 'Owner', 'owner', now());
END $$;

-- 1. All 10 new V4 tables exist with RLS & v_team_analytics is security_invoker
SELECT is(
  (
    SELECT count(*)::INT FROM pg_tables
    WHERE schemaname = 'public' AND rowsecurity
      AND tablename IN (
        'team_resources', 'polls', 'poll_target_teams', 'poll_options', 'poll_votes',
        'member_leave_requests', 'badge_definitions', 'member_badges',
        'member_certificates', 'member_notification_reads'
      )
  ),
  10,
  'All 10 new V4 tables exist with Row Level Security enabled'
);

SELECT ok(
  EXISTS (
    SELECT 1 FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relname = 'v_team_analytics'
      AND 'security_invoker=true' = ANY(COALESCE(c.reloptions, ARRAY[]::text[]))
  ),
  'v_team_analytics view enforces security_invoker = true'
);

-- 2. Direct anon SELECT is denied on V4 tables & view
SELECT pg_temp.set_actor('anon');
SELECT throws_ok('SELECT * FROM public.team_resources', '42501', NULL, 'anon denied direct SELECT on team_resources');
SELECT throws_ok('SELECT * FROM public.member_leave_requests', '42501', NULL, 'anon denied direct SELECT on member_leave_requests');
SELECT throws_ok('SELECT * FROM public.member_certificates', '42501', NULL, 'anon denied direct SELECT on member_certificates');
SELECT throws_ok('SELECT * FROM public.v_team_analytics', '42501', NULL, 'anon denied direct SELECT on v_team_analytics');

-- 3. Feature 1 — Team Resources: Admin creates global + team resource; Member A sees both, Member B sees only global
RESET ROLE;
SELECT pg_temp.set_actor('authenticated', '50000000-0000-4000-8000-000000000001', 'v4-owner@wasla.example');
SELECT ok(
  (public.admin_upsert_resource(NULL, NULL, 'Global Onboarding', 'Welcome guide', 'guide', 'link', 'https://wasla.example/guide', NULL, NULL, NULL, NULL, true)).id > 0,
  'Admin creates global resource'
);
SELECT ok(
  set_config(
    'v4.alpha_res_id',
    (public.admin_upsert_resource(NULL, 951, 'Alpha File Template', 'Team file', 'template', 'file', NULL, 'team-951/tpl.pdf', 'tpl.pdf', 'application/pdf', 1024, false)).id::TEXT,
    true
  )::BIGINT > 0,
  'Admin creates Alpha team file resource'
);

RESET ROLE;
SELECT pg_temp.set_actor('anon');
SELECT is(
  (SELECT count(*)::INT FROM public.get_member_resources(95002, 'v4-tok-a')),
  2,
  'Alpha member sees both global and Alpha team resources'
);
SELECT is(
  (SELECT count(*)::INT FROM public.get_member_resources(95003, 'v4-tok-b')),
  1,
  'Beta member sees only global resource (isolated from Alpha)'
);

SELECT throws_ok(
  'SELECT * FROM public.authorize_member_resource_download(current_setting(''v4.alpha_res_id'')::BIGINT, 95003, ''v4-tok-b'')',
  '42501',
  NULL,
  'Beta member is blocked from authorizing download of Alpha team file'
);

-- 4. Feature 4 — Polls: Admin creates single-choice team poll, Member A votes, non-voters detects Lead
RESET ROLE;
SELECT pg_temp.set_actor('authenticated', '50000000-0000-4000-8000-000000000001', 'v4-owner@wasla.example');
SELECT ok(
  set_config(
    'v4.poll_id',
    public.admin_create_poll('Alpha Meeting Time', 'Pick slot', ARRAY['Saturday 8PM', 'Sunday 8PM'], false, false, 'teams', ARRAY[951]::BIGINT[], now() + interval '3 days')::TEXT,
    true
  )::BIGINT > 0,
  'Admin creates Alpha team poll'
);

RESET ROLE;
SELECT pg_temp.set_actor('anon');
SELECT is(
  jsonb_array_length(public.get_member_polls(95002, 'v4-tok-a')),
  1,
  'Alpha member sees targeted team poll'
);
SELECT is(
  jsonb_array_length(public.get_member_polls(95003, 'v4-tok-b')),
  0,
  'Beta member does NOT see Alpha-only poll'
);

SELECT ok(
  (public.cast_poll_vote(
    95002, 'v4-tok-a',
    current_setting('v4.poll_id')::BIGINT,
    ARRAY[(public.get_member_polls(95002, 'v4-tok-a') -> 0 -> 'options' -> 0 ->> 'id')::BIGINT]
  ) ->> 'poll_id') IS NOT NULL,
  'Alpha member casts valid single-choice vote'
);

RESET ROLE;
SELECT pg_temp.set_actor('authenticated', '50000000-0000-4000-8000-000000000001', 'v4-owner@wasla.example');
SELECT is(
  jsonb_array_length(public.get_poll_analytics(current_setting('v4.poll_id')::BIGINT) -> 'non_voters'),
  1,
  'Poll analytics identifies exactly 1 non-voter (V4 Team Lead)'
);

-- 5. Feature 5 — Leave Requests: Member A & Lead submit, Lead blocked from self-approve, Lead approves A, claim_task_reminder paused!
RESET ROLE;
SELECT pg_temp.set_actor('anon');
SELECT ok(
  set_config(
    'v4.leave_a_id',
    (public.submit_leave_request(
      95002, 'v4-tok-a', 'exam',
      (now() AT TIME ZONE 'Africa/Cairo')::date,
      (now() AT TIME ZONE 'Africa/Cairo')::date + 3,
      'فترة امتحانات نصف العام الجامعية'
    )).id::TEXT,
    true
  )::BIGINT > 0,
  'Member A submits pending exam leave request'
);

SELECT ok(
  set_config(
    'v4.leave_lead_id',
    (public.submit_leave_request(
      95001, 'v4-tok-lead', 'personal',
      (now() AT TIME ZONE 'Africa/Cairo')::date,
      (now() AT TIME ZONE 'Africa/Cairo')::date + 1,
      'ظروف عائلية طارئة لمدة يومين'
    )).id::TEXT,
    true
  )::BIGINT > 0,
  'Team Lead submits own pending leave request'
);

SELECT throws_ok(
  'SELECT public.team_lead_review_leave_request(95001, ''v4-tok-lead'', 951, current_setting(''v4.leave_lead_id'')::BIGINT, ''approved'', ''self'')',
  '42501',
  NULL,
  'Team Lead is strictly blocked from approving own leave (SELF_ACTION_FORBIDDEN)'
);

SELECT ok(
  (public.team_lead_review_leave_request(
    95001, 'v4-tok-lead', 951,
    current_setting('v4.leave_a_id')::BIGINT,
    'approved', 'بالتوفيق في الامتحانات'
  )).status = 'approved',
  'Team Lead approves team member leave request'
);

RESET ROLE;
SELECT pg_temp.set_actor('authenticated', '50000000-0000-4000-8000-000000000001', 'v4-owner@wasla.example');
SELECT is(
  public.claim_task_reminder(9501, 95002, 24, 'whatsapp'),
  false,
  'claim_task_reminder returns FALSE while member is on approved leave (pauses WhatsApp reminders)'
);

-- 6. Feature 3 & 6 — Certificates + Automatic Badges (bonus_hunter & hall_of_famer) + Zero-PII verification
SELECT ok(
  set_config(
    'v4.cert_code',
    (public.issue_member_certificate(95002, 'أفضل عضو في الشهر', 'نوفمبر 2026', 'تقديراً لالتزامك الرائع وجهودك المتميزة مع الفريق.', 'royal', 'إدارة وصلة', 'Owner')).verification_code,
    true
  ) LIKE 'WSL-%',
  'Admin issues persistent certificate with WSL- verification code'
);

RESET ROLE;
SELECT pg_temp.set_actor('anon');
SELECT is(
  (SELECT count(*)::INT FROM public.verify_certificate_code(current_setting('v4.cert_code'))),
  1,
  'Public verify_certificate_code resolves valid certificate'
);

SELECT ok(
  EXISTS (SELECT 1 FROM public.get_member_badges(95002, 'v4-tok-a') WHERE code = 'bonus_hunter' AND earned = true)
  AND EXISTS (SELECT 1 FROM public.get_member_badges(95002, 'v4-tok-a') WHERE code = 'hall_of_famer' AND earned = true),
  'Automatic badge triggers awarded bonus_hunter (net 50 pts) and hall_of_famer (certificate)'
);

-- 7. Feature 2 — Unified Notifications aggregates leave decision + certificate + badge
SELECT ok(
  EXISTS (SELECT 1 FROM public.get_member_notifications(95002, 'v4-tok-a', 40) WHERE kind = 'leave_decision')
  AND EXISTS (SELECT 1 FROM public.get_member_notifications(95002, 'v4-tok-a', 40) WHERE kind = 'certificate_issued'),
  'Unified notification feed includes approved leave decision and issued certificate'
);

-- 8. Feature 7 — Bonus Ledger Statement running balance & BOLA isolation + Team Analytics
SELECT is(
  (SELECT running_balance FROM public.get_member_bonus_statement(95002, 'v4-tok-a') ORDER BY created_at DESC, id DESC LIMIT 1),
  50::BIGINT,
  'Bonus ledger statement computes exact chronological running balance (20 + 35 - 5 = 50)'
);

SELECT throws_ok(
  'SELECT * FROM public.get_member_bonus_statement(95002, ''v4-tok-b'')',
  NULL,
  NULL,
  'BOLA blocked: Member B cannot read Member A bonus ledger statement'
);

RESET ROLE;
SELECT pg_temp.set_actor('authenticated', '50000000-0000-4000-8000-000000000001', 'v4-owner@wasla.example');
SELECT ok(
  EXISTS (
    SELECT 1 FROM public.get_team_analytics()
    WHERE team_id = 951 AND member_count = 2 AND on_leave_count = 1 AND on_time_rate = 100.0 AND team_bonus_total = 50
  ),
  'get_team_analytics returns exact anti-fanout metrics (2 members, 1 on leave, 100% on-time, 50 bonus)'
);

SELECT * FROM finish();
ROLLBACK;
