-- اختبار هجرة 0034 على Postgres محلي (تطبيع 1NF / 2NF / 3NF، المزامنة، RPCs، والعروض SECURITY INVOKER)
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

-- 1) التأكد من وجود الجداول الـ 7 الجديدة مع RLS، وتغطية كل المفاتيح الأجنبية، وعزل member_push_subscriptions
DO $$
DECLARE
  v_bad INT;
  v_detail TEXT;
BEGIN
  SELECT count(*) INTO v_bad
  FROM pg_tables
  WHERE schemaname = 'public'
    AND tablename IN (
      'task_target_teams', 'task_assignments', 'bonus_ledger',
      'announcement_targets', 'announcement_receipts',
      'member_push_subscriptions', 'member_custom_field_values'
    )
    AND rowsecurity;
  IF v_bad <> 7 THEN
    RAISE EXCEPTION 'FAIL: expected 7 new 3NF tables with RLS enabled, found %', v_bad;
  END IF;

  -- تحقق أن جميع FKs في public (بما فيها الجداول الـ 7 الجديدة) مغطاة بفهارس غير جزئية
  WITH fks AS (
    SELECT c.conrelid, c.conrelid::regclass::text AS tbl, c.conname, c.conkey
    FROM pg_constraint c
    JOIN pg_namespace n ON n.oid = c.connamespace
    WHERE c.contype = 'f' AND n.nspname = 'public'
  )
  SELECT count(*), string_agg(f.tbl || '.' || f.conname, ', ')
  INTO v_bad, v_detail
  FROM fks f
  WHERE NOT EXISTS (
    SELECT 1 FROM pg_index i
    WHERE i.indrelid = f.conrelid AND i.indisvalid AND i.indpred IS NULL
      AND (string_to_array(i.indkey::text, ' ')::int2[])[1:array_length(f.conkey, 1)] = f.conkey
  );
  IF v_bad > 0 THEN
    RAISE EXCEPTION 'FAIL: unindexed FKs after 0034: %', v_detail;
  END IF;

  -- تحقق أن الـ Views عليها security_invoker = true
  SELECT count(*) INTO v_bad
  FROM pg_class c
  JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public'
    AND c.relname IN ('v_member_rankings', 'v_team_performance')
    AND c.relkind = 'v'
    AND 'security_invoker=true' = ANY(COALESCE(c.reloptions, ARRAY[]::text[]));
  IF v_bad <> 2 THEN
    RAISE EXCEPTION 'FAIL: expected both views to have security_invoker=true, found %', v_bad;
  END IF;
END $$;

-- 2) تجهيز بيانات اختبار واقعية (أعضاء، فريق، حقل مخصص، جلسات جهاز)
INSERT INTO public.members (id, email, full_name, completion_rank) VALUES
  (9301, 'norm1@example.org', 'عضو تطبيع 1', 20),
  (9302, 'norm2@example.org', 'عضو تطبيع 2', 10)
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.member_device_sessions (member_id, token_hash) VALUES
  (9301, encode(extensions.digest('norm-tok-1', 'sha256'), 'hex')),
  (9302, encode(extensions.digest('norm-tok-2', 'sha256'), 'hex'))
ON CONFLICT DO NOTHING;

INSERT INTO public.internal_teams (id, name) VALUES (9401, 'فريق التطبيع')
ON CONFLICT (id) DO NOTHING;
INSERT INTO public.internal_team_members (team_id, member_id) VALUES
  (9401, 9301),
  (9401, 9302)
ON CONFLICT DO NOTHING;

INSERT INTO public.member_custom_fields (id, label, field_type) VALUES
  (9501, 'الكلية', 'short_text')
ON CONFLICT (id) DO NOTHING;

-- 3) اختبار مزامنة custom_fields -> member_custom_field_values
UPDATE public.members
SET custom_fields = '{"9501": "هندسة", "999999": "حقل غير موجود"}'::jsonb
WHERE id = 9301;

DO $$
DECLARE v_val TEXT; v_cnt INT;
BEGIN
  SELECT count(*), max(value) INTO v_cnt, v_val
  FROM public.member_custom_field_values WHERE member_id = 9301;
  IF v_cnt <> 1 OR v_val <> 'هندسة' THEN
    RAISE EXCEPTION 'FAIL: member_custom_field_values sync failed: cnt=%, val=%', v_cnt, v_val;
  END IF;
END $$;

-- 4) اختبار مزامنة tasks -> task_target_teams + task_assignments مع استثناء [[WASLA_...]]
INSERT INTO public.tasks (id, title, assigned_to, target_team_ids, tracking, bonus_points) VALUES
  (9601, 'مهمة 3NF الأولى', '["9301","9302"]'::jsonb, ARRAY[9401]::BIGINT[],
   '{"9301":{"status":"approved","note":"تم","submission_url":"https://example.org/work1","bonus_awarded":10,"rank_awarded":15},"9302":{"status":"in_progress","note":"جاري"}}'::jsonb, 10),
  (9602, 'مهمة 3NF للجميع', '"ALL"'::jsonb, ARRAY[]::BIGINT[], '{}'::jsonb, 5),
  (9603, '[[WASLA_ANN]]#888 حامل إعلان تاريخي', '"ALL"'::jsonb, ARRAY[]::BIGINT[], '{}'::jsonb, 0)
ON CONFLICT (id) DO NOTHING;

-- إضافة عضو جديد يجب أن يظهر تلقائياً في task_assignments للمهمة ALL فقط وليس لحامل [[WASLA_...]]
INSERT INTO public.members (id, email, full_name) VALUES (9303, 'norm3@example.org', 'عضو جديد 3')
ON CONFLICT (id) DO NOTHING;

DO $$
DECLARE v_cnt INT; v_status TEXT;
BEGIN
  SELECT count(*) INTO v_cnt FROM public.task_target_teams WHERE task_id = 9601 AND team_id = 9401;
  IF v_cnt <> 1 THEN RAISE EXCEPTION 'FAIL: task_target_teams missing (9601, 9401)'; END IF;

  SELECT status::TEXT INTO v_status FROM public.task_assignments WHERE task_id = 9601 AND member_id = 9301;
  IF v_status <> 'approved' THEN RAISE EXCEPTION 'FAIL: expected approved for (9601,9301), got %', v_status; END IF;

  SELECT count(*) INTO v_cnt FROM public.task_assignments WHERE task_id = 9603;
  IF v_cnt <> 0 THEN RAISE EXCEPTION 'FAIL: [[WASLA_...]] sentinel task leaked into task_assignments!'; END IF;

  SELECT count(*) INTO v_cnt FROM public.tasks WHERE id = 9603 AND title LIKE '[[WASLA_ANN]]%';
  IF v_cnt <> 1 THEN RAISE EXCEPTION 'FAIL: [[WASLA_...]] sentinel row was altered or removed!'; END IF;

  SELECT count(*) INTO v_cnt FROM public.task_assignments WHERE task_id = 9602 AND member_id = 9303;
  IF v_cnt <> 1 THEN RAISE EXCEPTION 'FAIL: new member 9303 was not auto-synced into ALL task 9602'; END IF;
END $$;

-- 5) اختبار bonus_ledger + get_member_bonus_total (بدون Regex في القراءة)
INSERT INTO public.notes (id, text, author, author_role, target_member_id, target_name) VALUES
  (9701, '[B:+15] التزام ممتاز', 'الإدارة', 'admin', 9301, 'عضو تطبيع 1'),
  (9702, '[B:+10] مبادرة إضافية', 'الإدارة', 'admin', 9301, 'عضو تطبيع 1'),
  (9703, 'ملاحظة عادية بدون بونص', 'الإدارة', 'admin', 9301, 'عضو تطبيع 1')
ON CONFLICT (id) DO NOTHING;

SET ROLE anon;
DO $$
DECLARE v_total BIGINT;
BEGIN
  v_total := public.get_member_bonus_total(9301, 'norm-tok-1');
  IF v_total <> 25 THEN
    RAISE EXCEPTION 'FAIL: expected bonus_ledger total 25 for member 9301, got %', v_total;
  END IF;
END $$;
-- جهاز غير صالح يُرفض
SELECT pg_temp.expect_error($$SELECT public.get_member_bonus_total(9301, 'wrong-tok')$$, '%DEVICE%');
RESET ROLE;

-- 6) اختبار announcement_targets + announcement_receipts + الـ 5 RPCs
INSERT INTO public.announcements (id, title, content, priority, target_audience, is_active) VALUES
  (9801, 'إعلان فريق التطبيع', 'محتوى عاجل', 'urgent', '{"type":"specific","team_ids":[9401],"member_ids":[]}'::jsonb, true),
  (9802, 'إعلان عام للجميع', 'محتوى عادي', 'normal', '{"type":"all"}'::jsonb, true)
ON CONFLICT (id) DO NOTHING;

SET ROLE anon;
SELECT public.mark_announcement_viewed(9801, 9301, 'norm-tok-1');
SELECT public.mark_announcement_viewed(9801, 9301, 'norm-tok-1');
SELECT public.mark_announcement_read(9801, 9301, 'norm-tok-1');
SELECT public.dismiss_announcement(9802, 9301, 'norm-tok-1');

DO $$
DECLARE
  v_rows INT;
  v_first_id BIGINT;
  v_is_read BOOLEAN;
BEGIN
  -- 9802 تم مسحه فلا يرجع، 9801 يرجع مقروءاً
  SELECT count(*), min(id), bool_and(is_read)
  INTO v_rows, v_first_id, v_is_read
  FROM public.get_member_announcements(9301, 'norm-tok-1')
  WHERE id IN (9801, 9802);

  IF v_rows <> 1 OR v_first_id <> 9801 OR NOT v_is_read THEN
    RAISE EXCEPTION 'FAIL: get_member_announcements mismatch: rows=%, id=%, is_read=%', v_rows, v_first_id, v_is_read;
  END IF;
END $$;

-- anon ممنوع من الإحصائيات والتفاصيل ومن قراءة member_push_subscriptions
SELECT pg_temp.expect_error('SELECT * FROM public.get_announcement_stats(9801)', '%permission denied%');
SELECT pg_temp.expect_error('SELECT * FROM public.get_announcement_details(9801)', '%permission denied%');
SELECT pg_temp.expect_error('SELECT * FROM public.member_push_subscriptions', '%permission denied%');
SELECT pg_temp.expect_error('SELECT * FROM public.v_member_rankings', '%permission denied%');
SELECT pg_temp.expect_error('SELECT * FROM public.v_team_performance', '%permission denied%');

-- حفظ اشتراك Push للعضو 9301
SELECT public.save_push_subscription(
  9301,
  'norm1@example.org',
  '{"endpoint":"https://push.example.org/sub/9301","keys":{"p256dh":"pub9301","auth":"auth9301"}}'::jsonb,
  'norm-tok-1'
);

-- 7) التحقق من العزل الأمني لـ member_push_subscriptions حتى على authenticated owner، ودقة الإحصائيات والـ Views
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', false);
SELECT pg_temp.expect_error('SELECT * FROM public.member_push_subscriptions', '%permission denied%');

DO $$
DECLARE
  v_total INT; v_read INT; v_viewed INT; v_vc INT;
  v_team_bonus BIGINT; v_team_assigned INT; v_team_approved INT;
BEGIN
  SELECT total_recipients, read_count, viewed_count
  INTO v_total, v_read, v_viewed
  FROM public.get_announcement_stats(9801);
  IF v_total <> 2 OR v_read <> 1 OR v_viewed <> 1 THEN
    RAISE EXCEPTION 'FAIL: get_announcement_stats expected (2,1,1), got (%,%,%)', v_total, v_read, v_viewed;
  END IF;

  SELECT view_count INTO v_vc
  FROM public.get_announcement_details(9801)
  WHERE member_id = 9301;
  IF v_vc <> 2 THEN
    RAISE EXCEPTION 'FAIL: expected view_count=2 for member 9301, got %', v_vc;
  END IF;

  -- تحقق من عدم وجود تضاعف ديكارتي (Cartesian fan-out) في v_team_performance:
  -- العضو 9301 لديه مهمتان (9601 معتمدة + 9602) وقيدان بونص (15+10=25). يجب أن يكون مجموع الفريق 25 وليس 50!
  SELECT team_bonus_total, total_assignments, approved_assignments
  INTO v_team_bonus, v_team_assigned, v_team_approved
  FROM public.v_team_performance
  WHERE team_id = 9401;
  IF v_team_bonus <> 25 THEN
    RAISE EXCEPTION 'FAIL: v_team_performance Cartesian fan-out detected! expected bonus 25, got %', v_team_bonus;
  END IF;
  IF v_team_approved < 1 OR v_team_assigned < 4 THEN
    RAISE EXCEPTION 'FAIL: v_team_performance assignments unexpected: assigned=%, approved=%', v_team_assigned, v_team_approved;
  END IF;
END $$;

-- مستخدم authenticated عادي (بلا صلاحية إدارة) يرى 0 صفوف من الـ Views بسبب security_invoker = true
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b9', false);
DO $$
DECLARE v_cnt INT;
BEGIN
  SELECT count(*) INTO v_cnt FROM public.v_member_rankings;
  IF v_cnt <> 0 THEN RAISE EXCEPTION 'FAIL: security_invoker broken on v_member_rankings (saw %)', v_cnt; END IF;
  SELECT count(*) INTO v_cnt FROM public.v_team_performance;
  IF v_cnt <> 0 THEN RAISE EXCEPTION 'FAIL: security_invoker broken on v_team_performance (saw %)', v_cnt; END IF;
END $$;

-- التحقق عبر service_role أن member_push_subscriptions خزّن الاشتراك فعلاً
SET ROLE service_role;
DO $$
DECLARE v_cnt INT;
BEGIN
  SELECT count(*) INTO v_cnt
  FROM public.member_push_subscriptions
  WHERE member_id = 9301 AND endpoint = 'https://push.example.org/sub/9301';
  IF v_cnt <> 1 THEN
    RAISE EXCEPTION 'FAIL: push subscription not persisted in member_push_subscriptions';
  END IF;
END $$;

RESET ROLE;
\echo 'PASS: 0034_normalize_3nf'
