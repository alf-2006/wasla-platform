-- اختبار هجرة 0030 على Postgres محلي (دورة طلب التعديل والخط الزمني للتسليمات).
\set QUIET on
SET client_min_messages = warning;

CREATE OR REPLACE FUNCTION pg_temp.expect_error(p_sql TEXT, p_like TEXT) RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN
  BEGIN
    EXECUTE p_sql;
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM NOT LIKE p_like THEN
      RAISE EXCEPTION 'FAIL: expected error like "%" but got "%" for: %', p_like, SQLERRM, p_sql;
    END IF;
    RETURN;
  END;
  RAISE EXCEPTION 'FAIL: expected error like "%" but statement succeeded: %', p_like, p_sql;
END $$;

INSERT INTO auth.users (id, email) VALUES
  ('00000000-0000-0000-0000-0000000000b1', 'tasks-admin@example.org'),
  ('00000000-0000-0000-0000-0000000000b2', 'no-tasks@example.org')
ON CONFLICT DO NOTHING;

INSERT INTO public.admin_accounts (user_id, role, permissions) VALUES
  ('00000000-0000-0000-0000-0000000000b1', 'admin', '{"tasks": true}'::jsonb),
  ('00000000-0000-0000-0000-0000000000b2', 'admin', '{"whatsapp": true}'::jsonb)
ON CONFLICT (user_id) DO UPDATE SET permissions = EXCLUDED.permissions;

INSERT INTO public.members (id, email, full_name) VALUES (401, 'm401@example.org', 'سارة') ON CONFLICT (id) DO NOTHING;
INSERT INTO public.member_device_sessions (member_id, token) VALUES (401, 'tok-401') ON CONFLICT DO NOTHING;
INSERT INTO public.tasks (id, title, assigned_to, tracking)
VALUES (501, 'مهمة المراجعة', '["401"]'::jsonb, '{"401":{"status":"pending"}}'::jsonb)
ON CONFLICT (id) DO NOTHING;

-- 1) الجدول مقفول مباشرةً
SET ROLE anon;
SELECT pg_temp.expect_error('SELECT * FROM public.task_submission_events', '%permission denied%');

-- 2) العضو يسلّم المهمة (الجولة 1)
SELECT public.submit_task_status(501, 401, 'tok-401', 'under_review', 'تسليمي الأول كامل', 'https://example.org/v1');

-- 3) مشرف بدون صلاحية المهام يُمنع
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b2', false);
SELECT pg_temp.expect_error($$SELECT public.admin_request_task_revision(501, 401, 'عدّل الألوان')$$, 'TASKS_PERMISSION_REQUIRED%');
SELECT pg_temp.expect_error($$SELECT public.get_task_submission_history(501, 401)$$, 'TASKS_PERMISSION_REQUIRED%');

-- 4) مشرف المهام يطلب تعديلاً مع حفظ ملاحظة العضو الأصلية
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b1', false);
SELECT public.admin_request_task_revision(501, 401, 'يرجى تحسين التباين وإعادة الرفع');

RESET ROLE;
DO $$
DECLARE
  v_entry JSONB;
BEGIN
  SELECT tracking -> '401' INTO v_entry FROM public.tasks WHERE id = 501;
  IF v_entry ->> 'status' <> 'revision_requested'
     OR v_entry ->> 'note' <> 'تسليمي الأول كامل'
     OR v_entry ->> 'admin_feedback' <> 'يرجى تحسين التباين وإعادة الرفع'
     OR (v_entry ->> 'revision_count')::INT <> 1 THEN
    RAISE EXCEPTION 'FAIL: revision_requested clobbered member note or counts: %', v_entry;
  END IF;
END $$;

-- 5) العضو يعيد التسليم (الجولة 2) ويتحقق من سجله
SET ROLE anon;
SELECT pg_temp.expect_error($$SELECT public.get_member_task_history(501, 401, 'wrong-tok')$$, 'DEVICE_REQUIRED%');
SELECT public.submit_task_status(501, 401, 'tok-401', 'under_review', 'تم تعديل التباين', 'https://example.org/v2');

DO $$
DECLARE
  v_hist JSONB;
BEGIN
  v_hist := public.get_member_task_history(501, 401, 'tok-401');
  IF jsonb_array_length(v_hist) <> 3 THEN
    RAISE EXCEPTION 'FAIL: expected 3 timeline events, got %', v_hist;
  END IF;
  IF v_hist -> 0 ->> 'event_type' <> 'submitted'
     OR v_hist -> 1 ->> 'event_type' <> 'revision_requested'
     OR v_hist -> 2 ->> 'event_type' <> 'resubmitted'
     OR (v_hist -> 2 ->> 'round_number')::INT <> 2 THEN
    RAISE EXCEPTION 'FAIL: timeline sequence wrong: %', v_hist;
  END IF;
END $$;

-- 6) الاعتماد وإلغاء الاعتماد يسجلان تلقائياً عبر التريجر
RESET ROLE;
UPDATE public.tasks
SET tracking = jsonb_set(tracking, '{401}', (tracking -> '401') || '{"status":"approved","bonus_awarded":10}'::jsonb)
WHERE id = 501;

UPDATE public.tasks
SET tracking = jsonb_set(tracking, '{401}', (tracking -> '401') || '{"status":"revision_requested","approval_reversed_at":"2026-03-20T12:00:00Z","approval_reversal_reason":"خطأ بالرابط"}'::jsonb)
WHERE id = 501;

SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b1', false);
DO $$
DECLARE
  v_hist JSONB;
BEGIN
  v_hist := public.get_task_submission_history(501, 401);
  IF jsonb_array_length(v_hist) <> 5
     OR v_hist -> 3 ->> 'event_type' <> 'approved'
     OR v_hist -> 4 ->> 'event_type' <> 'approval_revoked' THEN
    RAISE EXCEPTION 'FAIL: expected approved + approval_revoked trigger events, got %', v_hist;
  END IF;
END $$;

RESET ROLE;
\echo 'PASS: 0030_submission_revision_loop'
