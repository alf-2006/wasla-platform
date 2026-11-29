-- اختبار هجرة 0032 على Postgres محلي (سجل التدقيق الإداري غير القابل للتعديل).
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

-- التأكد من وجود أعمدة الأسرار على members لاختبار عدم تسربها
ALTER TABLE public.members ADD COLUMN IF NOT EXISTS session_token TEXT;
ALTER TABLE public.members ADD COLUMN IF NOT EXISTS push_subscription JSONB;

-- 1) توليد أحداث عبر التريجرز التلقائية (إضافة عضو، تعديل سري فقط، مهمة، بونص، حملة واتساب)
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', false);

RESET ROLE;
INSERT INTO public.members (id, email, full_name, session_token) VALUES (801, 'm801@example.org', 'عضو تدقيق', 'secret-tok-xyz') ON CONFLICT (id) DO NOTHING;
-- تحديث session_token فقط لا يجب أن يولّد سجل تدقيق ولا يسرّب التوكن
UPDATE public.members SET session_token = 'secret-tok-new' WHERE id = 801;
INSERT INTO public.notes (text, author, target_member_id, target_name) VALUES ('[B:+15] مكافأة تدقيق', 'المالك', 801, 'عضو تدقيق');

-- 2) الجدول مقفول مباشرةً ومحصور على المالك فقط عبر RPC
SET ROLE anon;
SELECT pg_temp.expect_error('SELECT * FROM public.admin_audit_logs', '%permission denied%');

SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a2', false);
SELECT pg_temp.expect_error($$SELECT public.get_admin_audit_logs()$$, 'OWNER_ONLY%');

-- 3) المالك يقرأ السجل ويتحقق من عدم تسريب session_token
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', false);
DO $$
DECLARE
  v_res JSONB;
  v_bonus JSONB;
  v_raw TEXT;
BEGIN
  v_res := public.get_admin_audit_logs(NULL, NULL, NULL, NULL, NULL, NULL, 50, 0);
  IF (v_res ->> 'total')::INT < 2 THEN
    RAISE EXCEPTION 'FAIL: expected >=2 audit log entries, got %', v_res;
  END IF;
  v_raw := v_res::TEXT;
  IF v_raw LIKE '%secret-tok%' THEN
    RAISE EXCEPTION 'FAIL: session_token leaked into audit log!';
  END IF;
  v_bonus := public.get_admin_audit_logs('bonus', NULL, NULL, 'مكافأة تدقيق', NULL, NULL, 10, 0);
  IF (v_bonus ->> 'total')::INT < 1 THEN
    RAISE EXCEPTION 'FAIL: bonus filter missed bonus note event: %', v_bonus;
  END IF;
END $$;

-- 4) Append-Only: منع UPDATE و DELETE و TRUNCATE حتى على مستوى الجدول نفسه
RESET ROLE;
SELECT pg_temp.expect_error('UPDATE public.admin_audit_logs SET summary = ''tampered''', 'AUDIT_LOG_IMMUTABLE%');
SELECT pg_temp.expect_error('DELETE FROM public.admin_audit_logs', 'AUDIT_LOG_IMMUTABLE%');
SELECT pg_temp.expect_error('TRUNCATE public.admin_audit_logs', 'AUDIT_LOG_IMMUTABLE%');

\echo 'PASS: 0032_admin_audit_log'
