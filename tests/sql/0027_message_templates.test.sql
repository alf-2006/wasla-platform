-- اختبار تكامل لهجرة 0027 (قوالب رسائل واتساب) على Postgres محلي يحاكي Supabase.
-- التشغيل: psql -v ON_ERROR_STOP=1 -f tests/sql/supabase_stub.sql -f backend/migrations/0027_message_templates.sql -f tests/sql/0027_message_templates.test.sql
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
-- تجهيز: مسؤول بصلاحية المهام بس + مسؤول بصلاحية واتساب
INSERT INTO auth.users (id, email) VALUES
  ('00000000-0000-0000-0000-0000000000b1', 'tasks-only@example.org'),
  ('00000000-0000-0000-0000-0000000000b2', 'whatsapp@example.org')
ON CONFLICT DO NOTHING;
INSERT INTO public.admin_accounts (user_id, role, permissions) VALUES
  ('00000000-0000-0000-0000-0000000000b1', 'admin', '{"tasks":true}'),
  ('00000000-0000-0000-0000-0000000000b2', 'admin', '{"whatsapp":true}')
ON CONFLICT (user_id) DO UPDATE SET permissions = EXCLUDED.permissions;
UPDATE public.message_templates SET body = '';

-- 1) الجدول بذرته مفتاحين بس، والقيود شغالة
DO $$ BEGIN
  IF (SELECT count(*) FROM public.message_templates) <> 2 THEN RAISE EXCEPTION 'FAIL: expected 2 seeded keys'; END IF;
END $$;
SELECT pg_temp.expect_error($q$INSERT INTO public.message_templates (key) VALUES ('sms')$q$, '%message_templates_key_value%');
SELECT pg_temp.expect_error($q$UPDATE public.message_templates SET body = repeat('a', 2001)$q$, '%message_templates_body_len%');

-- 2) anon ممنوع من كل حاجة
SET ROLE anon;
SELECT pg_temp.expect_error('SELECT * FROM public.message_templates', '%permission denied%');
SELECT pg_temp.expect_error('SELECT public.get_message_templates()', '%permission denied%');
SELECT pg_temp.expect_error($q$SELECT public.update_message_templates('{}'::jsonb)$q$, '%permission denied%');
RESET ROLE;

-- 3) authenticated مش مسؤول: ممنوع من الجدول ومن الـ RPC
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000dead', false);
SELECT pg_temp.expect_error('SELECT * FROM public.message_templates', '%permission denied%');
SELECT pg_temp.expect_error('SELECT public.get_message_templates()', 'ADMIN_ONLY%');
SELECT pg_temp.expect_error($q$SELECT public.update_message_templates('{"whatsapp_task":"x"}'::jsonb)$q$, 'WHATSAPP_PERMISSION_REQUIRED%');

-- 4) مسؤول بصلاحية المهام بس: يقرأ القوالب، لكن ممنوع يعدّل
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b1', false);
DO $$ DECLARE v JSONB := public.get_message_templates(); BEGIN
  IF v ->> 'whatsapp_task' <> '' OR v ->> 'whatsapp_announcement' <> '' THEN RAISE EXCEPTION 'FAIL: defaults should be empty %', v; END IF;
  IF NOT (v ? 'updated_at') THEN RAISE EXCEPTION 'FAIL: updated_at missing'; END IF;
END $$;
SELECT pg_temp.expect_error($q$SELECT public.update_message_templates('{"whatsapp_task":"x"}'::jsonb)$q$, 'WHATSAPP_PERMISSION_REQUIRED%');
SELECT pg_temp.expect_error('UPDATE public.message_templates SET body = ''x''', '%permission denied%');

-- 5) مسؤول بصلاحية واتساب: تحديث جزئي + تنظيف + تحقق من المدخلات
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b2', false);
DO $$ DECLARE v JSONB; BEGIN
  v := public.update_message_templates(jsonb_build_object('whatsapp_task', E'  أهلًا {الاسم}\r\n\r\n{تفاصيل_المهمة}\u0007\n\n '));
  IF v ->> 'whatsapp_task' <> E'أهلًا {الاسم}\n\n{تفاصيل_المهمة}' THEN RAISE EXCEPTION 'FAIL: body not normalized: %', v ->> 'whatsapp_task'; END IF;
  IF v ->> 'whatsapp_announcement' <> '' THEN RAISE EXCEPTION 'FAIL: partial patch touched announcement'; END IF;
END $$;
RESET ROLE;
DO $$ BEGIN
  IF (SELECT updated_by FROM public.message_templates WHERE key = 'whatsapp_task') IS DISTINCT FROM '00000000-0000-0000-0000-0000000000b2' THEN
    RAISE EXCEPTION 'FAIL: updated_by not recorded';
  END IF;
END $$;
SET ROLE authenticated;
DO $$ DECLARE v JSONB; BEGIN
  v := public.update_message_templates(jsonb_build_object('whatsapp_announcement', '{عنوان_الإعلان}', 'whatsapp_task', ''));
  IF v ->> 'whatsapp_task' <> '' OR v ->> 'whatsapp_announcement' <> '{عنوان_الإعلان}' THEN RAISE EXCEPTION 'FAIL: reset/update wrong %', v; END IF;
  -- 2000 حرف بالظبط مسموح
  v := public.update_message_templates(jsonb_build_object('whatsapp_task', repeat('ب', 2000)));
  IF char_length(v ->> 'whatsapp_task') <> 2000 THEN RAISE EXCEPTION 'FAIL: 2000 chars should be accepted'; END IF;
END $$;
SELECT pg_temp.expect_error($q$SELECT public.update_message_templates(jsonb_build_object('whatsapp_task', repeat('a', 2001)))$q$, 'TEMPLATE_TOO_LONG%');
SELECT pg_temp.expect_error($q$SELECT public.update_message_templates('{"sms":"x"}'::jsonb)$q$, 'INVALID_TEMPLATE_KEY%');
SELECT pg_temp.expect_error($q$SELECT public.update_message_templates('{"whatsapp_task":5}'::jsonb)$q$, 'INVALID_TEMPLATE_VALUE%');
SELECT pg_temp.expect_error($q$SELECT public.update_message_templates('{"whatsapp_task":null}'::jsonb)$q$, 'INVALID_TEMPLATE_VALUE%');
SELECT pg_temp.expect_error($q$SELECT public.update_message_templates('["x"]'::jsonb)$q$, 'INVALID_TEMPLATES%');
SELECT pg_temp.expect_error($q$SELECT public.update_message_templates(NULL)$q$, 'INVALID_TEMPLATES%');

-- 6) المالك عنده كل الصلاحيات
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', false);
DO $$ DECLARE v JSONB; BEGIN
  v := public.update_message_templates('{"whatsapp_task":""}'::jsonb);
  IF v ->> 'whatsapp_task' <> '' THEN RAISE EXCEPTION 'FAIL: owner reset failed'; END IF;
END $$;
RESET ROLE;
\echo 'PASS: 0027_message_templates'
