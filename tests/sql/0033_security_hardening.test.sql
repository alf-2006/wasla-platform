-- اختبار هجرة 0033 على Postgres محلي (التحصين الأمني، الفهارس، إزالة الانحراف، و RLS)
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

-- 1) كل جدول في public عليه RLS مفعّل ولا يوجد أي TRUNCATE / TRIGGER / REFERENCES للعملاء
DO $$
DECLARE
  v_bad INT;
  v_detail TEXT;
BEGIN
  SELECT count(*), string_agg(tablename, ', ') INTO v_bad, v_detail
  FROM pg_tables
  WHERE schemaname = 'public' AND NOT rowsecurity;
  IF v_bad > 0 THEN
    RAISE EXCEPTION 'FAIL: public tables without RLS: %', v_detail;
  END IF;

  SELECT count(*), string_agg(table_name || ':' || grantee || ':' || privilege_type, ', ')
  INTO v_bad, v_detail
  FROM information_schema.table_privileges
  WHERE table_schema = 'public'
    AND grantee IN ('PUBLIC', 'anon', 'authenticated')
    AND privilege_type IN ('TRUNCATE', 'TRIGGER', 'REFERENCES');
  IF v_bad > 0 THEN
    RAISE EXCEPTION 'FAIL: dangerous table privileges remain: %', v_detail;
  END IF;
END $$;

-- 2) لا توجد أي دالة SECURITY DEFINER بدون SET search_path = '' (باستثناء دوال الامتدادات)
DO $$
DECLARE
  v_bad INT;
  v_detail TEXT;
BEGIN
  SELECT count(*), string_agg(n.nspname || '.' || p.proname, ', ')
  INTO v_bad, v_detail
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
  LEFT JOIN pg_depend d ON d.objid = p.oid AND d.deptype = 'e'
  WHERE n.nspname IN ('public', 'private')
    AND p.prosecdef
    AND d.objid IS NULL
    AND (p.proconfig IS NULL OR NOT ('search_path=' = ANY(p.proconfig) OR 'search_path=""' = ANY(p.proconfig)));
  IF v_bad > 0 THEN
    RAISE EXCEPTION 'FAIL: SECURITY DEFINER functions without empty search_path: %', v_detail;
  END IF;
END $$;

-- 3) إزالة جداول ودوال الانحراف القديمة مع إبقاء دوال Vault محصورة على service_role
DO $$
BEGIN
  IF to_regclass('public.branding_settings') IS NOT NULL THEN
    RAISE EXCEPTION 'FAIL: legacy branding_settings still exists';
  END IF;
  IF to_regclass('public.admin_emails') IS NOT NULL THEN
    RAISE EXCEPTION 'FAIL: legacy admin_emails still exists';
  END IF;
  IF to_regprocedure('public.get_groq_key()') IS NOT NULL THEN
    RAISE EXCEPTION 'FAIL: legacy get_groq_key() still exists';
  END IF;
  IF to_regprocedure('public.delete_old_members()') IS NOT NULL THEN
    RAISE EXCEPTION 'FAIL: legacy delete_old_members() still exists';
  END IF;
  IF to_regprocedure('public.get_groq_key_from_vault()') IS NULL THEN
    RAISE EXCEPTION 'FAIL: get_groq_key_from_vault() must remain for wasla-ai';
  END IF;
END $$;

SET ROLE anon;
SELECT pg_temp.expect_error('SELECT public.get_groq_key_from_vault()', '%permission denied%');
SELECT pg_temp.expect_error($$SELECT public.set_groq_key('x')$$, '%permission denied%');
SELECT pg_temp.expect_error('SELECT private.is_admin()', '%permission denied%');

SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', false);
SELECT pg_temp.expect_error('SELECT public.get_groq_key_from_vault()', '%permission denied%');
SELECT pg_temp.expect_error($$SELECT public.set_groq_key('x')$$, '%permission denied%');

SET ROLE service_role;
DO $$
DECLARE v_val TEXT;
BEGIN
  -- Returns NULL cleanly when vault schema is absent locally
  v_val := public.get_groq_key_from_vault();
  IF v_val IS NOT NULL THEN
    RAISE EXCEPTION 'FAIL: expected NULL when vault is absent, got %', v_val;
  END IF;
END $$;
RESET ROLE;

-- 4) فحص تغطية كل المفاتيح الأجنبية (Supabase Performance Advisor 0001_unindexed_foreign_keys)
DO $$
DECLARE
  v_unindexed INT;
  v_detail TEXT;
BEGIN
  WITH fks AS (
    SELECT
      c.conrelid,
      c.conrelid::regclass::text AS tbl,
      c.conname,
      c.conkey
    FROM pg_constraint c
    JOIN pg_namespace n ON n.oid = c.connamespace
    WHERE c.contype = 'f' AND n.nspname = 'public'
  )
  SELECT count(*), string_agg(f.tbl || '.' || f.conname, ', ')
  INTO v_unindexed, v_detail
  FROM fks f
  WHERE NOT EXISTS (
    SELECT 1
    FROM pg_index i
    WHERE i.indrelid = f.conrelid
      AND i.indisvalid
      AND i.indpred IS NULL
      AND (string_to_array(i.indkey::text, ' ')::int2[])[1:array_length(f.conkey, 1)] = f.conkey
  );
  IF v_unindexed > 0 THEN
    RAISE EXCEPTION 'FAIL: unindexed foreign keys in public: %', v_detail;
  END IF;
END $$;

-- 5) فحص عدم تكرار الإيميل بدون حساسية حالة الأحرف + مزامنة deadline_at + updated_at
INSERT INTO public.members (id, email, full_name)
VALUES (9101, 'CaseCheck@Example.org', 'عضو فحص')
ON CONFLICT (id) DO NOTHING;

SELECT pg_temp.expect_error(
  $$INSERT INTO public.members (id, email, full_name) VALUES (9102, '  casecheck@example.org ', 'مكرر')$$,
  '%duplicate key%'
);

INSERT INTO public.tasks (id, title, has_deadline, deadline_date, assigned_to, tracking)
VALUES (9201, 'مهمة موعد نهائي', true, '2026-12-31', '["9101"]'::jsonb, '{}'::jsonb)
ON CONFLICT (id) DO UPDATE SET has_deadline = true, deadline_date = '2026-12-31';

DO $$
DECLARE
  v_dl TIMESTAMPTZ;
  v_u1 TIMESTAMPTZ;
  v_u2 TIMESTAMPTZ;
BEGIN
  SELECT deadline_at, updated_at INTO v_dl, v_u1 FROM public.tasks WHERE id = 9201;
  IF v_dl IS NULL THEN
    RAISE EXCEPTION 'FAIL: tasks.deadline_at was not synced from deadline_date';
  END IF;
  UPDATE public.tasks SET has_deadline = false WHERE id = 9201;
  SELECT deadline_at, updated_at INTO v_dl, v_u2 FROM public.tasks WHERE id = 9201;
  IF v_dl IS NOT NULL THEN
    RAISE EXCEPTION 'FAIL: tasks.deadline_at was not cleared when has_deadline = false';
  END IF;
  IF v_u2 < v_u1 THEN
    RAISE EXCEPTION 'FAIL: tasks.updated_at did not advance on UPDATE';
  END IF;
END $$;

-- 6) التحقق من سياسات RLS الصريحة (غير الأدمن يرى 0 صفوف ويُمنع من التعديل)
INSERT INTO auth.users (id, email)
VALUES ('00000000-0000-0000-0000-0000000000b9', 'plain-user@example.org')
ON CONFLICT DO NOTHING;

SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b9', false);
DO $$
DECLARE v_cnt INT;
BEGIN
  SELECT count(*) INTO v_cnt FROM public.members;
  IF v_cnt <> 0 THEN RAISE EXCEPTION 'FAIL: plain authenticated user read % members', v_cnt; END IF;
  SELECT count(*) INTO v_cnt FROM public.member_evaluations;
  IF v_cnt <> 0 THEN RAISE EXCEPTION 'FAIL: plain authenticated user read % evaluations', v_cnt; END IF;
END $$;
SELECT pg_temp.expect_error(
  $$INSERT INTO public.member_evaluations (member_id, title, grade, points) VALUES (9101, 'x', 'good', 5)$$,
  '%row-level security%'
);

-- المالك يقرأ ويكتب بنجاح عبر private.has_any_permission
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', false);
DO $$
DECLARE v_cnt INT;
BEGIN
  SELECT count(*) INTO v_cnt FROM public.members WHERE id = 9101;
  IF v_cnt <> 1 THEN RAISE EXCEPTION 'FAIL: owner could not read member 9101'; END IF;
END $$;

RESET ROLE;
\echo 'PASS: 0033_security_hardening'
