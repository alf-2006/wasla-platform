-- اختبار هجرة 0029 على Postgres محلي (سجل إرسال واتساب، إعادة الفاشلين، المرفقات، التذكيرات التلقائية).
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
  ('00000000-0000-0000-0000-0000000000a3', 'wa-admin@example.org'),
  ('00000000-0000-0000-0000-0000000000a4', 'no-wa@example.org')
ON CONFLICT DO NOTHING;

INSERT INTO public.admin_accounts (user_id, role, permissions) VALUES
  ('00000000-0000-0000-0000-0000000000a3', 'admin', '{"whatsapp": true}'::jsonb),
  ('00000000-0000-0000-0000-0000000000a4', 'admin', '{"tasks": true}'::jsonb)
ON CONFLICT (user_id) DO UPDATE SET permissions = EXCLUDED.permissions;

INSERT INTO public.members (id, email, full_name) VALUES
  (201, 'm201@example.org', 'عضو أول'),
  (202, 'm202@example.org', 'عضو ثان')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.tasks (id, title) VALUES (301, 'مهمة اختبار التذكيرات') ON CONFLICT (id) DO NOTHING;

-- 1) الجداول مقفولة تماماً عن anon و authenticated
SET ROLE anon;
SELECT pg_temp.expect_error('SELECT * FROM public.whatsapp_campaigns', '%permission denied%');
SELECT pg_temp.expect_error('SELECT * FROM public.whatsapp_delivery_items', '%permission denied%');
SELECT pg_temp.expect_error('SELECT * FROM public.reminder_settings', '%permission denied%');
SELECT pg_temp.expect_error('SELECT * FROM public.task_reminder_logs', '%permission denied%');

SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a4', false);
SELECT pg_temp.expect_error('SELECT * FROM public.whatsapp_campaigns', '%permission denied%');
SELECT pg_temp.expect_error($$SELECT public.get_whatsapp_campaigns(10, 0)$$, 'WHATSAPP_PERMISSION_REQUIRED%');
SELECT pg_temp.expect_error($$SELECT public.update_reminder_settings('{"enabled":true}'::jsonb)$$, 'WHATSAPP_PERMISSION_REQUIRED%');

-- 2) دورة حملة كاملة + إعادة إرسال الفاشلين فقط
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a3', false);
DO $$
DECLARE
  v_res JSONB;
  v_cid BIGINT;
  v_i1 BIGINT;
  v_i2 BIGINT;
  v_done JSONB;
  v_retry JSONB;
  v_settings JSONB;
  v_claim1 BOOLEAN;
  v_claim2 BOOLEAN;
  v_claim_push BOOLEAN;
BEGIN
  v_res := public.create_whatsapp_campaign(jsonb_build_object(
    'kind', 'task',
    'source_task_id', 301,
    'title', 'حملة مهمة 301',
    'media_path', '2026/file.png',
    'media_mime', 'image/png',
    'media_filename', 'file.png',
    'items', jsonb_build_array(
      jsonb_build_object('member_id', 201, 'recipient_name', 'عضو أول', 'recipient_jid', '201000000001@s.whatsapp.net', 'rendered_message', 'رسالة 1'),
      jsonb_build_object('member_id', 202, 'recipient_name', 'عضو ثان', 'recipient_jid', '201000000002@s.whatsapp.net', 'rendered_message', 'رسالة 2')
    )
  ));
  v_cid := (v_res ->> 'campaign_id')::BIGINT;
  v_i1 := (v_res -> 'items' -> 0 ->> 'id')::BIGINT;
  v_i2 := (v_res -> 'items' -> 1 ->> 'id')::BIGINT;

  PERFORM public.update_whatsapp_delivery_item(v_i1, 'sent', NULL);
  PERFORM public.update_whatsapp_delivery_item(v_i2, 'failed', 'Timeout');
  v_done := public.complete_whatsapp_campaign(v_cid);
  IF v_done ->> 'status' <> 'partial' OR (v_done ->> 'sent_count')::INT <> 1 OR (v_done ->> 'failed_count')::INT <> 1 THEN
    RAISE EXCEPTION 'FAIL: unexpected campaign status %', v_done;
  END IF;

  -- إعادة المحاولة يجب أن تُرجع الفاشل فقط
  v_retry := public.get_whatsapp_campaign_retry_batch(v_cid);
  IF jsonb_array_length(v_retry -> 'items') <> 1 OR (v_retry -> 'items' -> 0 ->> 'id')::BIGINT <> v_i2 THEN
    RAISE EXCEPTION 'FAIL: retry batch should contain only failed item %, got %', v_i2, v_retry;
  END IF;

  -- إعدادات التذكيرات: التحديث الجزئي يجب ألا يمسح hours_before
  v_settings := public.update_reminder_settings('{"enabled": true}'::jsonb);
  IF (v_settings ->> 'enabled')::BOOLEAN IS NOT TRUE OR jsonb_array_length(v_settings -> 'hours_before') <> 2 THEN
    RAISE EXCEPTION 'FAIL: partial update broke hours_before: %', v_settings;
  END IF;

  v_settings := public.update_reminder_settings('{"hours_before": [1, 24, 48, 24], "quiet_hours_start": 22, "quiet_hours_end": 7}'::jsonb);
  IF v_settings -> 'hours_before' <> '[48, 24, 1]'::jsonb THEN
    RAISE EXCEPTION 'FAIL: expected deduplicated DESC hours [48,24,1], got %', v_settings -> 'hours_before';
  END IF;

  -- منع التكرار الذرّي للتذكيرات
  v_claim1 := public.claim_task_reminder(301, 201, 24, 'whatsapp');
  v_claim2 := public.claim_task_reminder(301, 201, 24, 'whatsapp');
  v_claim_push := public.claim_task_reminder(301, 201, 24, 'push');
  IF NOT v_claim1 OR v_claim2 OR NOT v_claim_push THEN
    RAISE EXCEPTION 'FAIL: reminder deduplication broken (%, %, %)', v_claim1, v_claim2, v_claim_push;
  END IF;
END $$;

-- 3) التحقق من bucket الخاص whatsapp-media
RESET ROLE;
DO $$
DECLARE
  v_pub BOOLEAN;
  v_limit BIGINT;
BEGIN
  SELECT public, file_size_limit INTO v_pub, v_limit FROM storage.buckets WHERE id = 'whatsapp-media';
  IF NOT FOUND OR v_pub IS NOT FALSE OR v_limit <> 10485760 THEN
    RAISE EXCEPTION 'FAIL: whatsapp-media bucket misconfigured (public=%, limit=%)', v_pub, v_limit;
  END IF;
END $$;

\echo 'PASS: 0029_whatsapp_delivery_and_reminders'
