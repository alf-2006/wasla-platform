-- اختبار تكامل لهجرة 0025 (الفرق الداخلية) على Postgres محلي يحاكي Supabase.
-- التشغيل: psql -v ON_ERROR_STOP=1 -f tests/sql/supabase_stub.sql -f backend/migrations/0025_internal_teams.sql -f tests/sql/0025_internal_teams.test.sql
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

-- تجهيز: تنظيف + أعضاء + مشرف بدون صلاحية الأعضاء
DELETE FROM public.internal_teams;
DELETE FROM public.member_device_sessions;
DELETE FROM public.members;
INSERT INTO public.members (id, email, full_name) VALUES
  (1, 'ahmed@example.org', 'أحمد'), (2, 'mona@example.org', 'منى'),
  (3, 'omar@example.org', 'عمر'), (4, 'sara@example.org', 'سارة');
INSERT INTO public.member_device_sessions (member_id, token) VALUES (2, 'tok-mona');
INSERT INTO auth.users (id, email) VALUES ('00000000-0000-0000-0000-0000000000a3', 'tasks-only@example.org') ON CONFLICT DO NOTHING;
INSERT INTO public.admin_accounts (user_id, role, permissions)
VALUES ('00000000-0000-0000-0000-0000000000a3', 'admin', '{"tasks":true}')
ON CONFLICT (user_id) DO UPDATE SET permissions = EXCLUDED.permissions;
UPDATE public.admin_accounts SET permissions = '{"members":true}' WHERE user_id = '00000000-0000-0000-0000-0000000000a2';

-- 1) anon ممنوع من الجداول والكتابة
SET ROLE anon;
SELECT pg_temp.expect_error('SELECT * FROM public.internal_teams', '%permission denied%');
SELECT pg_temp.expect_error('SELECT * FROM public.internal_team_members', '%permission denied%');
SELECT pg_temp.expect_error($q$SELECT public.admin_save_internal_team(NULL, 'x', '', NULL, NULL)$q$, '%permission denied%');
RESET ROLE;

-- 2) مشرف بلا صلاحية الأعضاء: يقرأ (لأن عنده tasks) لكن ممنوع يكتب أو يمسح
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a3', false);
SELECT pg_temp.expect_error($q$SELECT public.admin_save_internal_team(NULL, 'تيم ممنوع', '', NULL, NULL)$q$, 'PERMISSION_DENIED%');
SELECT pg_temp.expect_error($q$SELECT public.admin_set_member_internal_teams(1, ARRAY[]::BIGINT[])$q$, 'PERMISSION_DENIED%');
SELECT pg_temp.expect_error('INSERT INTO public.internal_teams (name) VALUES (''x'')', '%permission denied%');
SELECT pg_temp.expect_error('INSERT INTO public.internal_team_members (team_id, member_id) VALUES (1, 1)', '%permission denied%');

-- 3) مشرف بصلاحية الأعضاء: إنشاء فرق، أعضاء متعددين، مسؤول اختياري
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a2', false);
DO $$
DECLARE v_hard BIGINT; v_soft BIGINT; v_lead BIGINT; v_cnt INT;
BEGIN
  -- المسؤول بيتضاف للعضوية تلقائياً حتى لو مش في القائمة
  v_hard := public.admin_save_internal_team(NULL, '  تيم   الهارد ', 'إلكترونيات وتجميع', 1, ARRAY[2, 2, NULL]::BIGINT[]);
  v_soft := public.admin_save_internal_team(NULL, 'تيم السوفت', '', NULL, ARRAY[1, 3]);
  IF (SELECT name FROM public.internal_teams WHERE id = v_hard) <> 'تيم الهارد' THEN RAISE EXCEPTION 'FAIL: name not normalized'; END IF;
  SELECT count(*) INTO v_cnt FROM public.internal_team_members WHERE team_id = v_hard;
  IF v_cnt <> 2 THEN RAISE EXCEPTION 'FAIL: hard team should have 2 members, got %', v_cnt; END IF;
  SELECT lead_member_id INTO v_lead FROM public.internal_teams WHERE id = v_hard;
  IF v_lead <> 1 THEN RAISE EXCEPTION 'FAIL: lead should be 1, got %', v_lead; END IF;
  IF (SELECT lead_member_id FROM public.internal_teams WHERE id = v_soft) IS NOT NULL THEN RAISE EXCEPTION 'FAIL: soft team must have no lead'; END IF;
  -- عضو 1 في فريقين
  SELECT count(*) INTO v_cnt FROM public.internal_team_members WHERE member_id = 1;
  IF v_cnt <> 2 THEN RAISE EXCEPTION 'FAIL: member 1 should be in 2 teams, got %', v_cnt; END IF;
END $$;

-- أسماء مكررة (بغض النظر عن حالة الحروف) وقيم غير صالحة
SELECT pg_temp.expect_error($q$SELECT public.admin_save_internal_team(NULL, 'تيم السوفت', '', NULL, NULL)$q$, 'TEAM_NAME_TAKEN%');
SELECT public.admin_save_internal_team(NULL, 'Design', '', NULL, NULL);
SELECT pg_temp.expect_error($q$SELECT public.admin_save_internal_team(NULL, 'design', '', NULL, NULL)$q$, 'TEAM_NAME_TAKEN%');
SELECT pg_temp.expect_error($q$SELECT public.admin_save_internal_team(NULL, '   ', '', NULL, NULL)$q$, 'INVALID_TEAM_NAME%');
SELECT pg_temp.expect_error($q$SELECT public.admin_save_internal_team(NULL, repeat('a', 61), '', NULL, NULL)$q$, 'INVALID_TEAM_NAME%');
SELECT pg_temp.expect_error($q$SELECT public.admin_save_internal_team(NULL, 'x', repeat('a', 301), NULL, NULL)$q$, 'INVALID_TEAM_DESCRIPTION%');
SELECT pg_temp.expect_error($q$SELECT public.admin_save_internal_team(NULL, 'x', '', NULL, ARRAY[999])$q$, 'MEMBER_NOT_FOUND%');
SELECT pg_temp.expect_error($q$SELECT public.admin_save_internal_team(424242, 'x', '', NULL, NULL)$q$, 'TEAM_NOT_FOUND%');

-- 4) تعديل فريق: إعادة تسمية لنفس الاسم مسموحة، تبديل المسؤول، إزالة أعضاء
DO $$
DECLARE v_hard BIGINT := (SELECT id FROM public.internal_teams WHERE name = 'تيم الهارد'); v_cnt INT;
BEGIN
  PERFORM public.admin_save_internal_team(v_hard, 'تيم الهارد', 'وصف جديد', 4, ARRAY[2, 4]);
  IF (SELECT lead_member_id FROM public.internal_teams WHERE id = v_hard) <> 4 THEN RAISE EXCEPTION 'FAIL: lead not switched'; END IF;
  IF EXISTS (SELECT 1 FROM public.internal_team_members WHERE team_id = v_hard AND member_id = 1) THEN RAISE EXCEPTION 'FAIL: member 1 not removed'; END IF;
  -- إلغاء المسؤول
  PERFORM public.admin_save_internal_team(v_hard, 'تيم الهارد', 'وصف جديد', NULL, ARRAY[2, 4]);
  IF (SELECT lead_member_id FROM public.internal_teams WHERE id = v_hard) IS NOT NULL THEN RAISE EXCEPTION 'FAIL: lead not cleared'; END IF;
  PERFORM public.admin_save_internal_team(v_hard, 'تيم الهارد', 'وصف جديد', 4, ARRAY[2, 4]);
  -- 5) تحديد فرق العضو من شاشة العضو: إزالة المسؤول من فريقه تفرّغ المسؤول فقط
  PERFORM public.admin_set_member_internal_teams(4, ARRAY[]::BIGINT[]);
  IF (SELECT lead_member_id FROM public.internal_teams WHERE id = v_hard) IS NOT NULL THEN RAISE EXCEPTION 'FAIL: lead should be cleared when removed from team'; END IF;
  PERFORM public.admin_set_member_internal_teams(3, (SELECT array_agg(id) FROM public.internal_teams));
  SELECT count(*) INTO v_cnt FROM public.internal_team_members WHERE member_id = 3;
  IF v_cnt <> 3 THEN RAISE EXCEPTION 'FAIL: member 3 should be in 3 teams, got %', v_cnt; END IF;
END $$;
SELECT pg_temp.expect_error($q$SELECT public.admin_set_member_internal_teams(3, ARRAY[777])$q$, 'TEAM_NOT_FOUND%');
SELECT pg_temp.expect_error($q$SELECT public.admin_set_member_internal_teams(999, ARRAY[]::BIGINT[])$q$, 'MEMBER_NOT_FOUND%');
-- لا يمكن تعيين مسؤول من خارج الفريق مباشرة (حماية القاعدة)
RESET ROLE;
SELECT pg_temp.expect_error($q$UPDATE public.internal_teams SET lead_member_id = 1 WHERE name = 'Design'$q$, '%internal_teams_lead_is_member%');

-- 6) مسح عضو هو مسؤول: الفريق يفضل بدون مسؤول. مسح فريق يمسح عضوياته.
DO $$
DECLARE v_soft BIGINT := (SELECT id FROM public.internal_teams WHERE name = 'تيم السوفت');
BEGIN
  UPDATE public.internal_teams SET lead_member_id = 3 WHERE id = v_soft;
  DELETE FROM public.members WHERE id = 3;
  IF (SELECT lead_member_id FROM public.internal_teams WHERE id = v_soft) IS NOT NULL THEN RAISE EXCEPTION 'FAIL: lead not cleared on member delete'; END IF;
END $$;
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a3', false);
DO $$ BEGIN
  DELETE FROM public.internal_teams WHERE name = 'Design';
  IF NOT EXISTS (SELECT 1 FROM public.internal_teams WHERE name = 'Design') THEN RAISE EXCEPTION 'FAIL: admin without members permission deleted a team'; END IF;
  IF (SELECT count(*) FROM public.internal_teams) <> 3 THEN RAISE EXCEPTION 'FAIL: reader should see 3 teams'; END IF;
END $$;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a2', false);
DO $$ DECLARE v_team BIGINT := (SELECT id FROM public.internal_teams WHERE name = 'تيم الهارد'); BEGIN
  DELETE FROM public.internal_teams WHERE id = v_team;
  IF EXISTS (SELECT 1 FROM public.internal_team_members WHERE team_id = v_team) THEN RAISE EXCEPTION 'FAIL: memberships not cascaded'; END IF;
END $$;
RESET ROLE;

-- 7) البوابة: العضو يشوف فرقه بس برمز جهاز صحيح
SELECT public.admin_save_internal_team(NULL, 'تيم البوابة', 'للاختبار', 2, ARRAY[1, 2]);
SET ROLE anon;
SELECT pg_temp.expect_error($q$SELECT * FROM public.get_member_internal_teams(2, 'wrong')$q$, 'DEVICE_REQUIRED%');
DO $$ DECLARE r RECORD; BEGIN
  SELECT * INTO r FROM public.get_member_internal_teams(2, 'tok-mona') WHERE name = 'تيم البوابة';
  IF NOT FOUND THEN RAISE EXCEPTION 'FAIL: portal team not returned'; END IF;
  IF NOT r.is_lead OR r.lead_name <> 'منى' OR r.member_count <> 2 THEN RAISE EXCEPTION 'FAIL: portal row wrong %', r; END IF;
END $$;
RESET ROLE;

\echo 'PASS: 0025_internal_teams'
