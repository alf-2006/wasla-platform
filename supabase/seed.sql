-- ============================================================================
-- supabase/seed.sql — 100% Synthetic Demo Data for Local Development Only
-- WARNING: NEVER run this file against a production database!
--
-- Creates one clearly fake demo user per role (RFC 2606 `.example` domain):
--   • Owner:         owner.demo@wasla.example      (password: DemoOwner123!)
--   • Full Admin:    admin.demo@wasla.example      (password: DemoAdmin123!)
--   • Limited Admin: tasks-admin.demo@wasla.example (password: DemoTasks123!)
--   • Team Lead:     lead.demo@wasla.example       (member email-only login, dev token: demo-device-token-lead)
--   • Member A:      member-a.demo@wasla.example   (member email-only login, dev token: demo-device-token-a)
--   • Member B:      member-b.demo@wasla.example   (member email-only login, dev token: demo-device-token-b)
-- ============================================================================

DO $$
DECLARE
  v_owner_id UUID := '10000000-0000-4000-8000-000000000001';
  v_admin_id UUID := '10000000-0000-4000-8000-000000000002';
  v_tasks_admin_id UUID := '10000000-0000-4000-8000-000000000003';
  v_has_gotrue BOOLEAN;
BEGIN
  SELECT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'auth' AND table_name = 'users' AND column_name = 'encrypted_password'
  ) INTO v_has_gotrue;

  IF v_has_gotrue THEN
    INSERT INTO auth.users (
      id, instance_id, aud, role, email, encrypted_password,
      email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at
    )
    VALUES
      (
        v_owner_id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
        'owner.demo@wasla.example', extensions.crypt('DemoOwner123!', extensions.gen_salt('bf')),
        now(), '{"provider":"email","providers":["email"]}'::jsonb, '{"demo":true}'::jsonb, now(), now()
      ),
      (
        v_admin_id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
        'admin.demo@wasla.example', extensions.crypt('DemoAdmin123!', extensions.gen_salt('bf')),
        now(), '{"provider":"email","providers":["email"]}'::jsonb, '{"demo":true}'::jsonb, now(), now()
      ),
      (
        v_tasks_admin_id, '00000000-0000-4000-8000-000000000000', 'authenticated', 'authenticated',
        'tasks-admin.demo@wasla.example', extensions.crypt('DemoTasks123!', extensions.gen_salt('bf')),
        now(), '{"provider":"email","providers":["email"]}'::jsonb, '{"demo":true}'::jsonb, now(), now()
      )
    ON CONFLICT (id) DO NOTHING;
  ELSE
    INSERT INTO auth.users (id, email)
    VALUES
      (v_owner_id, 'owner.demo@wasla.example'),
      (v_admin_id, 'admin.demo@wasla.example'),
      (v_tasks_admin_id, 'tasks-admin.demo@wasla.example')
    ON CONFLICT (id) DO NOTHING;
  END IF;

  INSERT INTO public.admin_accounts (user_id, role, permissions, created_by)
  VALUES
    (
      v_owner_id, 'owner',
      '{"dashboard":true,"members":true,"tasks":true,"ranking":true,"notes":true,"evaluations":true,"announcements":true,"whatsapp":true,"ai_assistant":true}'::jsonb,
      NULL
    ),
    (
      v_admin_id, 'admin',
      '{"dashboard":true,"members":true,"tasks":true,"ranking":true,"notes":true,"evaluations":true,"announcements":true,"whatsapp":true,"ai_assistant":true}'::jsonb,
      v_owner_id
    ),
    (
      v_tasks_admin_id, 'admin',
      '{"dashboard":true,"members":false,"tasks":true,"ranking":false,"notes":false,"evaluations":false,"announcements":false,"whatsapp":false,"ai_assistant":false}'::jsonb,
      v_owner_id
    )
  ON CONFLICT (user_id) DO NOTHING;
END $$;

-- Demo custom field definition
INSERT INTO public.member_custom_fields (id, label, field_type, options, placeholder, show_in_card, is_active, sort_order)
VALUES (1, 'Track / Department', 'select', '["Engineering","Design","Operations"]'::jsonb, 'Choose track', true, true, 1)
ON CONFLICT (id) DO NOTHING;

-- Demo members (RFC 2606 emails, fictional 555 numbers)
INSERT INTO public.members (id, email, full_name, phone, work_status, completion_rank, custom_fields)
VALUES
  (1, 'lead.demo@wasla.example',     'Demo Team Lead', '+201000000001', 'active', 35, '{"1":"Engineering"}'::jsonb),
  (2, 'member-a.demo@wasla.example', 'Demo Member A',  '+201000000002', 'active', 20, '{"1":"Engineering"}'::jsonb),
  (3, 'member-b.demo@wasla.example', 'Demo Member B',  '+201000000003', 'active', 10, '{"1":"Design"}'::jsonb)
ON CONFLICT (id) DO NOTHING;

-- Pre-bound local development device tokens for portal testing (SHA-256 hashed)
INSERT INTO public.member_device_sessions (member_id, token_hash, device_info)
VALUES
  (1, encode(extensions.digest('demo-device-token-lead', 'sha256'), 'hex'), 'Local Dev Browser (Lead)'),
  (2, encode(extensions.digest('demo-device-token-a', 'sha256'), 'hex'),    'Local Dev Browser (Member A)'),
  (3, encode(extensions.digest('demo-device-token-b', 'sha256'), 'hex'),    'Local Dev Browser (Member B)')
ON CONFLICT (member_id, token_hash) DO NOTHING;

-- Demo internal teams
INSERT INTO public.internal_teams (id, name, description)
VALUES
  (1, 'Demo Engineering Team', 'Synthetic team for local development'),
  (2, 'Demo Design Team',      'Synthetic design team for local development')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.internal_team_members (team_id, member_id)
VALUES
  (1, 1),
  (1, 2),
  (2, 3)
ON CONFLICT DO NOTHING;

UPDATE public.internal_teams SET lead_member_id = 1 WHERE id = 1;

-- Demo task + normalized assignments
INSERT INTO public.tasks (id, title, description, has_deadline, deadline_date, assigned_to, target_team_ids, tracking, bonus_points)
VALUES (
  1,
  'Demo Onboarding Task',
  'Verify your local Supabase environment works end-to-end.',
  true,
  '2027-01-15',
  '["1","2"]'::jsonb,
  ARRAY[1]::BIGINT[],
  '{"1":{"status":"approved","note":"Seeded approved example","bonus_awarded":5,"rank_awarded":10},"2":{"status":"in_progress","note":"Working on setup"}}'::jsonb,
  5
)
ON CONFLICT (id) DO NOTHING;

-- Demo bonus note (auto-syncs to bonus_ledger via trigger)
INSERT INTO public.notes (id, text, author, author_role, target_member_id, target_name)
VALUES (1, '[B:+10] Welcome demo bonus', 'Demo Owner', 'owner', 2, 'Demo Member A')
ON CONFLICT (id) DO NOTHING;

-- Demo announcement (auto-syncs to announcement_targets)
INSERT INTO public.announcements (id, title, content, priority, target_audience, is_active, created_by)
VALUES (
  1,
  'Welcome to Local Wasla Dev',
  'This is a synthetic seed announcement for local development.',
  'normal',
  '{"type":"all"}'::jsonb,
  true,
  'Demo Owner'
)
ON CONFLICT (id) DO NOTHING;

-- Reset identity sequences above seeded IDs
SELECT setval(pg_get_serial_sequence('public.member_custom_fields', 'id'), GREATEST(10, COALESCE((SELECT max(id) FROM public.member_custom_fields), 1)));
SELECT setval(pg_get_serial_sequence('public.members', 'id'), GREATEST(10, COALESCE((SELECT max(id) FROM public.members), 1)));
SELECT setval(pg_get_serial_sequence('public.internal_teams', 'id'), GREATEST(10, COALESCE((SELECT max(id) FROM public.internal_teams), 1)));
SELECT setval(pg_get_serial_sequence('public.tasks', 'id'), GREATEST(10, COALESCE((SELECT max(id) FROM public.tasks), 1)));
SELECT setval(pg_get_serial_sequence('public.notes', 'id'), GREATEST(10, COALESCE((SELECT max(id) FROM public.notes), 1)));
SELECT setval(pg_get_serial_sequence('public.announcements', 'id'), GREATEST(10, COALESCE((SELECT max(id) FROM public.announcements), 1)));
