-- اختبار تكامل لهجرة 0024 على Postgres محلي يحاكي بيئة Supabase.
-- التشغيل: psql -v ON_ERROR_STOP=1 -f tests/sql/0024_platform_customization.test.sql (بعد stub + الهجرة)
\set QUIET on
SET client_min_messages = warning;
-- رجوع صف الإعدادات للقيم الافتراضية علشان الاختبار يتشغل أكتر من مرة على نفس القاعدة
DELETE FROM public.platform_settings;
INSERT INTO public.platform_settings (id) VALUES (1);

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

-- 1) القراءة العامة لـ anon تعمل وتخفي updated_by و id
SET ROLE anon;
DO $$ DECLARE v JSONB := public.get_platform_settings(); BEGIN
  IF v ->> 'platform_name' <> 'منصة الفريق' THEN RAISE EXCEPTION 'FAIL: default platform_name %', v ->> 'platform_name'; END IF;
  IF v ? 'updated_by' OR v ? 'id' THEN RAISE EXCEPTION 'FAIL: private columns leaked'; END IF;
  IF (v ->> 'is_configured')::BOOLEAN THEN RAISE EXCEPTION 'FAIL: fresh install must be unconfigured'; END IF;
END $$;
-- anon لا يقرأ الجدول مباشرة ولا يحدّث
SELECT pg_temp.expect_error('SELECT * FROM public.platform_settings', '%permission denied%');
SELECT pg_temp.expect_error($q$SELECT public.update_platform_settings('{"platform_name":"x"}')$q$, '%permission denied%');
RESET ROLE;

-- 2) مشرف عادي (admin) مرفوض
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a2', false);
SELECT pg_temp.expect_error($q$SELECT public.update_platform_settings('{"platform_name":"فريق ممنوع"}')$q$, 'OWNER_ONLY%');
SELECT pg_temp.expect_error('UPDATE public.platform_settings SET platform_name = ''hack''', '%permission denied%');

-- 3) المالك: تحديث جزئي ناجح وتطبيع القيم
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', false);
DO $$ DECLARE v JSONB; BEGIN
  v := public.update_platform_settings('{"platform_name":"  منصة النور  ","primary_color":"#1D4ED8","ambient_effects":false,"logo_url":""}');
  IF v ->> 'platform_name' <> 'منصة النور' THEN RAISE EXCEPTION 'FAIL: trim %', v ->> 'platform_name'; END IF;
  IF v ->> 'primary_color' <> '#1d4ed8' THEN RAISE EXCEPTION 'FAIL: color lower %', v ->> 'primary_color'; END IF;
  IF (v ->> 'ambient_effects')::BOOLEAN THEN RAISE EXCEPTION 'FAIL: bool'; END IF;
  IF v ->> 'logo_url' <> '' THEN RAISE EXCEPTION 'FAIL: empty logo'; END IF;
  IF v ->> 'short_name' <> 'الفريق' THEN RAISE EXCEPTION 'FAIL: untouched field changed'; END IF;
  IF NOT (v ->> 'is_configured')::BOOLEAN THEN RAISE EXCEPTION 'FAIL: is_configured'; END IF;
END $$;

-- 4) رفض المفاتيح والأنواع والقيم غير الصالحة
SELECT pg_temp.expect_error($q$SELECT public.update_platform_settings('{"is_configured":false}')$q$, 'INVALID_SETTING_KEY%');
SELECT pg_temp.expect_error($q$SELECT public.update_platform_settings('{"updated_by":"x"}')$q$, 'INVALID_SETTING_KEY%');
SELECT pg_temp.expect_error($q$SELECT public.update_platform_settings('[1,2]')$q$, 'INVALID_SETTINGS%');
SELECT pg_temp.expect_error($q$SELECT public.update_platform_settings('{"platform_name":5}')$q$, 'INVALID_SETTING_VALUE%');
SELECT pg_temp.expect_error($q$SELECT public.update_platform_settings('{"ambient_effects":"yes"}')$q$, 'INVALID_SETTING_VALUE%');
SELECT pg_temp.expect_error($q$SELECT public.update_platform_settings('{"platform_name":"x"}')$q$, 'INVALID_SETTING_VALUE: platform_name_len%');
SELECT pg_temp.expect_error($q$SELECT public.update_platform_settings('{"primary_color":"red"}')$q$, 'INVALID_SETTING_VALUE: primary_color_format%');
SELECT pg_temp.expect_error($q$SELECT public.update_platform_settings('{"primary_color":"#12345"}')$q$, 'INVALID_SETTING_VALUE: primary_color_format%');
SELECT pg_temp.expect_error($q$SELECT public.update_platform_settings('{"logo_url":"javascript:alert(1)"}')$q$, 'INVALID_SETTING_VALUE: logo_url_format%');
SELECT pg_temp.expect_error($q$SELECT public.update_platform_settings('{"logo_url":"http://insecure.example/logo.png"}')$q$, 'INVALID_SETTING_VALUE: logo_url_format%');
SELECT pg_temp.expect_error($q$SELECT public.update_platform_settings('{"logo_url":"//evil.example/logo.png"}')$q$, 'INVALID_SETTING_VALUE: logo_url_format%');
SELECT pg_temp.expect_error($q$SELECT public.update_platform_settings('{"logo_url":"data:image/png;base64,AAAA"}')$q$, 'INVALID_SETTING_VALUE: logo_url_format%');
SELECT pg_temp.expect_error($q$SELECT public.update_platform_settings('{"logo_dark_url":"https://x.example/a\".png"}')$q$, 'INVALID_SETTING_VALUE: logo_dark_url_format%');
SELECT pg_temp.expect_error($q$SELECT public.update_platform_settings('{"font_family":"comic-sans"}')$q$, 'INVALID_SETTING_VALUE: font_family_value%');
SELECT pg_temp.expect_error($q$SELECT public.update_platform_settings('{"theme_preset":"neon"}')$q$, 'INVALID_SETTING_VALUE: theme_preset_value%');
SELECT pg_temp.expect_error($q$SELECT public.update_platform_settings('{"default_theme_mode":"auto"}')$q$, 'INVALID_SETTING_VALUE: default_theme_mode_value%');
SELECT pg_temp.expect_error($q$SELECT public.update_platform_settings('{"support_email":"not-an-email"}')$q$, 'INVALID_SETTING_VALUE: support_email_format%');

-- 5) روابط صحيحة مقبولة
DO $$ DECLARE v JSONB; BEGIN
  v := public.update_platform_settings('{"logo_url":"https://abc.supabase.co/storage/v1/object/public/platform-assets/logos/light-1.png","logo_dark_url":"/brand/logo-dark.webp","support_email":"Team@Example.org"}');
  IF v ->> 'support_email' <> 'team@example.org' THEN RAISE EXCEPTION 'FAIL: email lower'; END IF;
END $$;

-- 6) فشل جزئي لا يغيّر أي حقل (ذرية)
DO $$ BEGIN
  BEGIN
    PERFORM public.update_platform_settings('{"team_name":"فريق جديد","primary_color":"bad"}');
  EXCEPTION WHEN OTHERS THEN NULL;
  END;
  IF (public.get_platform_settings() ->> 'team_name') <> 'فريق العمل' THEN RAISE EXCEPTION 'FAIL: partial update leaked'; END IF;
END $$;
RESET ROLE;

-- 7) سياسات Storage: المالك فقط يكتب في bucket المنصة
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM storage.buckets WHERE id = 'platform-assets' AND public) THEN RAISE EXCEPTION 'FAIL: bucket'; END IF;
  IF (SELECT count(*) FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects' AND policyname LIKE 'platform_assets_owner_%') <> 4 THEN
    RAISE EXCEPTION 'FAIL: storage policies';
  END IF;
END $$;
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a2', false);
SELECT pg_temp.expect_error($q$INSERT INTO storage.objects (bucket_id, name) VALUES ('platform-assets', 'logos/x.png')$q$, '%row-level security%');
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', false);
INSERT INTO storage.objects (bucket_id, name) VALUES ('platform-assets', 'logos/owner.png');
SELECT pg_temp.expect_error($q$INSERT INTO storage.objects (bucket_id, name) VALUES ('other-bucket', 'x.png')$q$, '%row-level security%');
RESET ROLE;

-- 8) إعادة تشغيل الهجرة آمنة (idempotent) ولا تمسح الإعدادات
\i backend/migrations/0024_platform_customization.sql
DO $$ BEGIN
  IF (public.get_platform_settings() ->> 'platform_name') <> 'منصة النور' THEN RAISE EXCEPTION 'FAIL: rerun reset data'; END IF;
END $$;

\echo 'ALL 0024 SQL TESTS PASSED'
