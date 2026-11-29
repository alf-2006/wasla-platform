-- اختبار هجرة 0028 على Postgres محلي فقط.
-- التشغيل: psql -v ON_ERROR_STOP=1 -f tests/sql/supabase_stub.sql -f backend/migrations/0028_member_self_profile.sql -f tests/sql/0028_member_self_profile.test.sql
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

-- Fixture محلي يكمّل أعضاء الـ stub ويعيد assert_member_device إلى عقد 0013
-- (هاش SHA-256، وتحقق انتهاء الجلسة بعد 90 يوماً).
CREATE EXTENSION IF NOT EXISTS pgcrypto;
ALTER TABLE public.members ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT now();
ALTER TABLE public.members ADD COLUMN IF NOT EXISTS team_notes TEXT;
ALTER TABLE public.members ADD COLUMN IF NOT EXISTS residence TEXT;
ALTER TABLE public.members ADD COLUMN IF NOT EXISTS work_conditions TEXT;
ALTER TABLE public.members ADD COLUMN IF NOT EXISTS bio TEXT;
ALTER TABLE public.members ADD COLUMN IF NOT EXISTS phone TEXT;
ALTER TABLE public.members ADD COLUMN IF NOT EXISTS device TEXT;
ALTER TABLE public.members ADD COLUMN IF NOT EXISTS gender TEXT;
ALTER TABLE public.members ADD COLUMN IF NOT EXISTS meeting_attendance TEXT;
ALTER TABLE public.members ADD COLUMN IF NOT EXISTS work_status TEXT DEFAULT 'active';
ALTER TABLE public.members ADD COLUMN IF NOT EXISTS completion_rank INT DEFAULT 0;
ALTER TABLE public.members ADD COLUMN IF NOT EXISTS can_go_alexandria BOOLEAN DEFAULT false;
ALTER TABLE public.members ADD COLUMN IF NOT EXISTS session_token TEXT;
ALTER TABLE public.members ADD COLUMN IF NOT EXISTS bonus_infinite BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE public.members ADD COLUMN IF NOT EXISTS custom_fields JSONB NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE public.member_device_sessions ADD COLUMN IF NOT EXISTS token_hash TEXT;
ALTER TABLE public.member_device_sessions ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT now();
ALTER TABLE public.member_device_sessions ADD COLUMN IF NOT EXISTS last_seen_at TIMESTAMPTZ NOT NULL DEFAULT now();

CREATE OR REPLACE FUNCTION public.assert_member_device(p_member_id BIGINT, p_device_token TEXT)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_token_hash TEXT;
BEGIN
  IF p_member_id IS NULL OR p_member_id <= 0 THEN
    RAISE EXCEPTION 'INVALID_MEMBER_ID: معرّف العضو غير صالح.';
  END IF;
  IF p_device_token IS NULL OR pg_catalog.btrim(p_device_token) = '' OR pg_catalog.char_length(p_device_token) > 128 THEN
    RAISE EXCEPTION 'DEVICE_REQUIRED: يلزم رمز جهاز صالح للتحقق من الجلسة.';
  END IF;
  v_token_hash := pg_catalog.encode(public.digest(pg_catalog.convert_to(p_device_token, 'UTF8'), 'sha256'), 'hex');
  UPDATE public.member_device_sessions AS s
  SET last_seen_at = pg_catalog.now()
  WHERE s.member_id = p_member_id
    AND s.token_hash = v_token_hash
    AND s.last_seen_at >= pg_catalog.now() - INTERVAL '90 days';
  IF FOUND THEN RETURN; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.members AS m WHERE m.id = p_member_id) THEN
    RAISE EXCEPTION 'MEMBER_NOT_FOUND: العضو غير موجود في قاعدة البيانات.';
  END IF;
  RAISE EXCEPTION 'DEVICE_REQUIRED: جلسة الجهاز انتهت أو لم تعد صالحة. سجّل الدخول من جديد.';
END;
$$;
REVOKE ALL ON FUNCTION public.assert_member_device(BIGINT, TEXT) FROM PUBLIC, anon, authenticated;

INSERT INTO public.members (
  id, email, full_name, phone, residence, work_conditions, bio, device, gender,
  can_go_alexandria, work_status, completion_rank, team_notes, session_token, custom_fields
) VALUES
  (101, 'member-one@example.org', 'عضو أول', '201012345678', 'القاهرة', 'متفرغ', 'نبذة أولى', 'لابتوب', 'ذكر', true, 'active', 77, 'private admin note', 'private-session', '{"1":"legacy","3":"inactive legacy"}'::jsonb),
  (102, 'member-two@example.org', 'عضو ثان', '201112345678', 'الجيزة', 'جزئي', 'نبذة ثانية', 'هاتف', 'أنثى', false, 'inactive', 12, 'other private note', 'other-session', '{}'::jsonb)
ON CONFLICT (id) DO UPDATE SET
  email = EXCLUDED.email, full_name = EXCLUDED.full_name, phone = EXCLUDED.phone,
  residence = EXCLUDED.residence, work_conditions = EXCLUDED.work_conditions, bio = EXCLUDED.bio,
  device = EXCLUDED.device, gender = EXCLUDED.gender, can_go_alexandria = EXCLUDED.can_go_alexandria,
  work_status = EXCLUDED.work_status, completion_rank = EXCLUDED.completion_rank,
  team_notes = EXCLUDED.team_notes, session_token = EXCLUDED.session_token,
  custom_fields = EXCLUDED.custom_fields;

INSERT INTO public.member_device_sessions (member_id, token_hash, token, created_at, last_seen_at)
VALUES
  (101, pg_catalog.encode(public.digest(pg_catalog.convert_to('token-one', 'UTF8'), 'sha256'), 'hex'), 'token-one', now(), now()),
  (102, pg_catalog.encode(public.digest(pg_catalog.convert_to('token-two', 'UTF8'), 'sha256'), 'hex'), 'token-two', now(), now()),
  (101, pg_catalog.encode(public.digest(pg_catalog.convert_to('expired-token', 'UTF8'), 'sha256'), 'hex'), 'expired-token', now() - interval '91 days', now() - interval '91 days')
ON CONFLICT DO NOTHING;

CREATE TABLE IF NOT EXISTS public.member_custom_fields (
  id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  label TEXT NOT NULL,
  field_type TEXT NOT NULL,
  options JSONB NOT NULL DEFAULT '[]'::jsonb,
  placeholder TEXT NOT NULL DEFAULT '',
  show_in_card BOOLEAN NOT NULL DEFAULT true,
  is_required BOOLEAN NOT NULL DEFAULT false,
  is_active BOOLEAN NOT NULL DEFAULT true,
  sort_order INT NOT NULL DEFAULT 0
);
INSERT INTO public.member_custom_fields (id, label, field_type, options, is_required, is_active, sort_order)
VALUES
  (1, 'التخصص', 'short_text', '[]', false, true, 1),
  (2, 'تاريخ البدء', 'date', '[]', true, true, 2),
  (3, 'قديم', 'select', '["secret"]', false, false, 3),
  (4, 'المنطقة', 'select', '["شرق","غرب"]', false, true, 4)
ON CONFLICT (id) DO UPDATE SET
  label = EXCLUDED.label, field_type = EXCLUDED.field_type, options = EXCLUDED.options,
  is_required = EXCLUDED.is_required, is_active = EXCLUDED.is_active, sort_order = EXCLUDED.sort_order;

-- 1) الجلسة: الخطأ، الانتهاء، ومحاولة استخدام توكن عضو آخر.
SET ROLE anon;
SELECT pg_temp.expect_error($q$SELECT public.get_member_self_profile(101, 'wrong-token')$q$, 'DEVICE_REQUIRED%');
SELECT pg_temp.expect_error($q$SELECT public.get_member_self_profile(101, 'expired-token')$q$, 'DEVICE_REQUIRED%');
SELECT pg_temp.expect_error($q$SELECT public.get_member_self_profile(102, 'token-one')$q$, 'DEVICE_REQUIRED%');

-- 2) قراءة آمنة: تعريفات نشطة فقط، وقيم قديمة محفوظة، ولا أسرار إدارية.
DO $$
DECLARE
  v JSONB;
  p JSONB;
BEGIN
  v := public.get_member_self_profile(101, 'token-one');
  p := v -> 'profile';
  IF NOT (v ? 'profile') OR NOT (v ? 'custom_fields') THEN RAISE EXCEPTION 'FAIL: envelope shape'; END IF;
  IF v ?| ARRAY['team_notes', 'session_token', 'scores', 'work_status'] THEN RAISE EXCEPTION 'FAIL: protected envelope key leaked'; END IF;
  IF p ?| ARRAY['team_notes', 'session_token', 'scores', 'work_status', 'meeting_attendance', 'completion_rank', 'bonus_infinite'] THEN RAISE EXCEPTION 'FAIL: protected profile key leaked'; END IF;
  IF p ->> 'email' <> 'member-one@example.org' THEN RAISE EXCEPTION 'FAIL: email missing from safe read'; END IF;
  IF p -> 'custom_fields' ->> '3' <> 'inactive legacy' THEN RAISE EXCEPTION 'FAIL: stored inactive value was discarded'; END IF;
  IF jsonb_array_length(v -> 'custom_fields') <> 3 THEN RAISE EXCEPTION 'FAIL: active definition missing or inactive definition revealed'; END IF;
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(v -> 'custom_fields') AS f WHERE f ->> 'id' = '3') THEN
    RAISE EXCEPTION 'FAIL: inactive definition was revealed';
  END IF;
END $$;

SET ROLE authenticated;
DO $$
DECLARE
  v JSONB;
BEGIN
  v := public.get_member_self_profile(101, 'token-one');
  IF v -> 'profile' ->> 'email' <> 'member-one@example.org' THEN RAISE EXCEPTION 'FAIL: authenticated execute grant'; END IF;
END $$;
SET ROLE anon;

-- البريد قراءة فقط، ومفاتيح الإدارة/المفاتيح غير المعروفة مرفوضة.
SELECT pg_temp.expect_error($q$SELECT public.update_member_self_profile(101, 'token-one', '{"email":"attacker@example.org"}'::jsonb)$q$, 'READ_ONLY_PROFILE_FIELD%');
SELECT pg_temp.expect_error($q$SELECT public.update_member_self_profile(101, 'token-one', '{"work_status":"inactive"}'::jsonb)$q$, 'INVALID_PROFILE_KEY%');
SELECT pg_temp.expect_error($q$SELECT public.update_member_self_profile(101, 'token-one', '{"meeting_attendance":"yes"}'::jsonb)$q$, 'INVALID_PROFILE_KEY%');
SELECT pg_temp.expect_error($q$SELECT public.update_member_self_profile(101, 'token-one', '{"team_notes":"leak"}'::jsonb)$q$, 'INVALID_PROFILE_KEY%');
SELECT pg_temp.expect_error($q$SELECT public.update_member_self_profile(101, 'token-one', '{"scores":99}'::jsonb)$q$, 'INVALID_PROFILE_KEY%');

-- 3) تحديث جزئي: تطبيع الهاتف، وعدم المساس بحقول الإدارة أو البريد.
DO $$
DECLARE
  v JSONB;
BEGIN
  v := public.update_member_self_profile(
    101,
    'token-one',
    '{"full_name":"عضو أول مُحدّث","phone":"+20 101 234 5678","bio":"نبذة جديدة"}'::jsonb
  );
  IF v ? 'profile' OR NOT (v ? 'id') THEN RAISE EXCEPTION 'FAIL: update returned envelope instead of profile'; END IF;
  IF v ->> 'phone' <> '201012345678' THEN RAISE EXCEPTION 'FAIL: phone was not normalized'; END IF;
  IF v ->> 'email' <> 'member-one@example.org' THEN RAISE EXCEPTION 'FAIL: email changed'; END IF;
END $$;
RESET ROLE;
DO $$
DECLARE
  v RECORD;
BEGIN
  SELECT * INTO v FROM public.members WHERE id = 101;
  IF v.team_notes <> 'private admin note' OR v.work_status <> 'active' OR v.completion_rank <> 77 THEN
    RAISE EXCEPTION 'FAIL: admin fields changed during partial update';
  END IF;
END $$;
SET ROLE anon;

-- الاسم والهاتف والأنواع والحدود.
SELECT pg_temp.expect_error($q$SELECT public.update_member_self_profile(101, 'token-one', '{"full_name":"أ"}'::jsonb)$q$, 'INVALID_NAME%');
SELECT pg_temp.expect_error($q$SELECT public.update_member_self_profile(101, 'token-one', '{"full_name":9}'::jsonb)$q$, 'INVALID_PROFILE_VALUE%');
SELECT pg_temp.expect_error($q$SELECT public.update_member_self_profile(101, 'token-one', '{"phone":"123456789"}'::jsonb)$q$, 'INVALID_PHONE%');
SELECT pg_temp.expect_error($q$SELECT public.update_member_self_profile(101, 'token-one', '{"can_go_alexandria":"true"}'::jsonb)$q$, 'INVALID_PROFILE_VALUE%');
SELECT pg_temp.expect_error($q$SELECT public.update_member_self_profile(101, 'token-one', jsonb_build_object('bio', repeat('x', 2001)))$q$, 'INVALID_PROFILE_VALUE%');

-- 4) الحقول المخصصة: نوع، اختيار، تاريخ حقيقي، مطلوب، نشط فقط، وحفظ المفاتيح القديمة.
SELECT pg_temp.expect_error($q$SELECT public.update_member_self_profile(101, 'token-one', '{"custom_fields":{"1":false}}'::jsonb)$q$, 'INVALID_CUSTOM_FIELD_VALUE%');
SELECT pg_temp.expect_error($q$SELECT public.update_member_self_profile(101, 'token-one', '{"custom_fields":{"4":"شمال"}}'::jsonb)$q$, 'INVALID_CUSTOM_FIELD_VALUE%');
SELECT pg_temp.expect_error($q$SELECT public.update_member_self_profile(101, 'token-one', '{"custom_fields":{"3":"secret"}}'::jsonb)$q$, 'UNKNOWN_CUSTOM_FIELD%');
SELECT pg_temp.expect_error($q$SELECT public.update_member_self_profile(101, 'token-one', '{"custom_fields":{"99":"x"}}'::jsonb)$q$, 'UNKNOWN_CUSTOM_FIELD%');
SELECT pg_temp.expect_error($q$SELECT public.update_member_self_profile(101, 'token-one', '{"custom_fields":{"2":""}}'::jsonb)$q$, 'REQUIRED_CUSTOM_FIELD%');
SELECT pg_temp.expect_error($q$SELECT public.update_member_self_profile(101, 'token-one', '{"custom_fields":{"2":"2023-02-29"}}'::jsonb)$q$, 'INVALID_CUSTOM_FIELD_VALUE%');
SELECT pg_temp.expect_error($q$SELECT public.update_member_self_profile(101, 'token-one', '{"custom_fields":{"2":"2024-02-30"}}'::jsonb)$q$, 'INVALID_CUSTOM_FIELD_VALUE%');

-- الحقل المطلوب القديم الناقص لا يمنع تعديل حقل أساسي غير ذي صلة.
DO $$
DECLARE
  v JSONB;
BEGIN
  v := public.update_member_self_profile(101, 'token-one', '{"residence":"الإسكندرية"}'::jsonb);
  IF v ->> 'residence' <> 'الإسكندرية' THEN RAISE EXCEPTION 'FAIL: unrelated update failed'; END IF;
END $$;

DO $$
DECLARE
  v JSONB;
BEGIN
  v := public.update_member_self_profile(
    101,
    'token-one',
    '{"custom_fields":{"1":"هندسة","2":"2024-02-29"}}'::jsonb
  );
  IF v -> 'custom_fields' ->> '1' <> 'هندسة' OR v -> 'custom_fields' ->> '2' <> '2024-02-29' THEN
    RAISE EXCEPTION 'FAIL: valid custom values not stored';
  END IF;
  IF v -> 'custom_fields' ->> '3' <> 'inactive legacy' THEN
    RAISE EXCEPTION 'FAIL: inactive/unknown stored key was not preserved';
  END IF;
END $$;

RESET ROLE;
\echo 'PASS: 0028_member_self_profile'
