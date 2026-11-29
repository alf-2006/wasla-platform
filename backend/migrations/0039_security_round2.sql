-- 0039_security_round2.sql
-- جولة تقوية أمنية ثانية بعد تقرير الاختبارات القاسية (نوفمبر 2026).
-- تغطي:
--   1) تقييد دوال قائد الفريق بنطاق المهمة/الفريق (H-1).
--   2) قفل دخول الأعضاء غير النشطين ومنع الجلسات القديمة لهم (M-1).
--   3) Rate limiting داخلي لدخول العضو والتحقق من الشهادات، وحد أقصى لجلسات الجهاز (M-3).
--   4) تقييد مسار ملفات الموارد ومنع أي مسار خارج مجلد الفريق (M-2).
--   5) قناة Realtime خاصة للإشعارات: القراءة للجميع، والبث للمشرفين فقط (H-3).

BEGIN;

-- ─────────────────────────────────────────────────────────────
-- 1) Rate limiting helper (private)
-- ─────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS private.rate_limit_hits (
  key TEXT NOT NULL,
  hit_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS rate_limit_hits_key_time_idx
  ON private.rate_limit_hits (key, hit_at DESC);

ALTER TABLE private.rate_limit_hits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE private.rate_limit_hits FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE private.rate_limit_hits TO service_role;

CREATE OR REPLACE FUNCTION private.consume_rate_limit(
  p_key TEXT,
  p_max INT,
  p_window INTERVAL
) RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_count INT;
BEGIN
  IF p_key IS NULL OR p_max IS NULL OR p_max <= 0 OR p_window IS NULL THEN
    RETURN false;
  END IF;

  -- تنظيف دوري خفيف لتفادي تضخم الجدول
  IF random() < 0.02 THEN
    DELETE FROM private.rate_limit_hits WHERE hit_at < now() - INTERVAL '1 day';
  END IF;

  SELECT count(*) INTO v_count
  FROM private.rate_limit_hits
  WHERE key = left(p_key, 300) AND hit_at >= now() - p_window;

  IF v_count >= p_max THEN
    RETURN false;
  END IF;

  INSERT INTO private.rate_limit_hits (key) VALUES (left(p_key, 300));
  RETURN true;
END;
$function$;

REVOKE ALL ON FUNCTION private.consume_rate_limit(TEXT, INT, INTERVAL) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.consume_rate_limit(TEXT, INT, INTERVAL) TO service_role;

-- غلاف عام للـ Edge Functions (service_role فقط) — مفتاح AI محدود لكل مشرف.
CREATE OR REPLACE FUNCTION public.consume_ai_rate_limit(
  p_user_id UUID,
  p_max INT,
  p_window INTERVAL
) RETURNS BOOLEAN
LANGUAGE sql
SECURITY DEFINER
SET search_path TO ''
AS $function$
  SELECT private.consume_rate_limit('ai:' || p_user_id::TEXT, p_max, p_window);
$function$;

REVOKE ALL ON FUNCTION public.consume_ai_rate_limit(UUID, INT, INTERVAL) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.consume_ai_rate_limit(UUID, INT, INTERVAL) TO service_role;

-- ─────────────────────────────────────────────────────────────
-- 2) assert_member_device — قفل الأعضاء غير النشطين (M-1)
-- ─────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.assert_member_device(p_member_id bigint, p_device_token text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_token_hash TEXT;
  v_work_status TEXT;
BEGIN
  IF p_member_id IS NULL OR p_member_id <= 0 THEN
    RAISE EXCEPTION 'INVALID_MEMBER_ID: معرّف العضو غير صالح.';
  END IF;
  IF p_device_token IS NULL OR pg_catalog.btrim(p_device_token) = '' OR pg_catalog.char_length(p_device_token) > 128 THEN
    RAISE EXCEPTION 'DEVICE_REQUIRED: يلزم رمز جهاز صالح للتحقق من الجلسة.';
  END IF;

  SELECT COALESCE(m.work_status, 'active') INTO v_work_status
  FROM public.members AS m
  WHERE m.id = p_member_id;

  IF v_work_status IS NULL THEN
    RAISE EXCEPTION 'MEMBER_NOT_FOUND: العضو غير موجود في قاعدة البيانات.';
  END IF;

  IF v_work_status = 'inactive' THEN
    RAISE EXCEPTION 'MEMBER_INACTIVE: حسابك غير نشط حالياً. تواصل مع الإدارة.'
      USING ERRCODE = '42501';
  END IF;

  v_token_hash := pg_catalog.encode(
    extensions.digest(pg_catalog.convert_to(p_device_token, 'UTF8'), 'sha256'),
    'hex'
  );

  UPDATE public.member_device_sessions AS s
  SET last_seen_at = pg_catalog.now()
  WHERE s.member_id = p_member_id
    AND s.token_hash = v_token_hash
    AND s.last_seen_at >= pg_catalog.now() - INTERVAL '90 days';

  IF FOUND THEN
    RETURN;
  END IF;

  RAISE EXCEPTION 'DEVICE_REQUIRED: جلسة الجهاز انتهت أو لم تعد صالحة. سجّل الدخول من جديد.';
END;
$function$;

-- ─────────────────────────────────────────────────────────────
-- 3) lookup_member_by_email — قفل غير النشطين + rate limit + حد الجلسات (M-1/M-3)
-- ─────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.lookup_member_by_email(p_email text, p_device_token text DEFAULT NULL::text)
 RETURNS TABLE(id bigint, created_at timestamp with time zone, email text, full_name text, completion_rank integer, bio text, device text, meeting_attendance text, work_status text, can_go_alexandria boolean)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_member_id BIGINT;
  v_token_hash TEXT;
  v_work_status TEXT;
BEGIN
  IF p_email IS NULL OR pg_catalog.char_length(pg_catalog.btrim(p_email)) = 0 OR pg_catalog.char_length(p_email) > 254 THEN
    RETURN;
  END IF;

  IF NOT private.consume_rate_limit(
    'member_lookup:' || pg_catalog.lower(pg_catalog.btrim(p_email)),
    15,
    INTERVAL '1 hour'
  ) THEN
    RAISE EXCEPTION 'RATE_LIMITED: محاولات دخول كتير على البريد ده. استنى شوية وجرّب تاني.'
      USING ERRCODE = '42901';
  END IF;

  SELECT m.id, COALESCE(m.work_status, 'active')
  INTO v_member_id, v_work_status
  FROM public.members AS m
  WHERE pg_catalog.lower(pg_catalog.btrim(m.email)) = pg_catalog.lower(pg_catalog.btrim(p_email))
  LIMIT 1;

  IF v_member_id IS NULL THEN
    RETURN;
  END IF;

  -- الأعضاء غير النشطين لا يُسمح لهم بالدخول أو إنشاء جلسة جديدة.
  IF v_work_status = 'inactive' THEN
    RETURN;
  END IF;

  IF p_device_token IS NOT NULL THEN
    IF pg_catalog.btrim(p_device_token) = '' OR pg_catalog.char_length(p_device_token) > 128 THEN
      RAISE EXCEPTION 'DEVICE_REQUIRED: رمز الجهاز غير صالح.';
    END IF;

    v_token_hash := pg_catalog.encode(
      extensions.digest(pg_catalog.convert_to(p_device_token, 'UTF8'), 'sha256'),
      'hex'
    );

    DELETE FROM public.member_device_sessions AS s
    WHERE s.member_id = v_member_id
      AND s.last_seen_at < pg_catalog.now() - INTERVAL '90 days';

    INSERT INTO public.member_device_sessions (member_id, token_hash, created_at, last_seen_at)
    VALUES (v_member_id, v_token_hash, pg_catalog.now(), pg_catalog.now())
    ON CONFLICT (member_id, token_hash)
    DO UPDATE SET last_seen_at = EXCLUDED.last_seen_at;

    -- حد أقصى 5 أجهزة نشطة لكل عضو — الأقدم يتسجّل خروجه تلقائياً.
    DELETE FROM public.member_device_sessions AS old
    WHERE old.member_id = v_member_id
      AND old.token_hash NOT IN (
        SELECT s2.token_hash
        FROM public.member_device_sessions AS s2
        WHERE s2.member_id = v_member_id
        ORDER BY s2.last_seen_at DESC, s2.created_at DESC
        LIMIT 5
      );
  END IF;

  RETURN QUERY
  SELECT
    m.id, m.created_at, m.email, m.full_name, m.completion_rank,
    m.bio, m.device, m.meeting_attendance, m.work_status, m.can_go_alexandria
  FROM public.members AS m
  WHERE m.id = v_member_id;
END;
$function$;

-- ─────────────────────────────────────────────────────────────
-- 4) verify_certificate_code — حد عالمي + حد لكل كود (L-6)
-- ─────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.verify_certificate_code(p_code text)
 RETURNS TABLE(verification_code text, member_name text, rank_title text, period_label text, citation text, template_theme text, signature_label text, issued_by_name text, created_at timestamp with time zone)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_clean TEXT := pg_catalog.upper(pg_catalog.btrim(COALESCE(p_code, '')));
BEGIN
  IF pg_catalog.char_length(v_clean) < 8 OR pg_catalog.char_length(v_clean) > 40 THEN
    RETURN;
  END IF;

  -- حماية من تخمين أكواد الشهادات: سقف عام + سقف لكل كود.
  IF NOT private.consume_rate_limit('cert_verify:global', 600, INTERVAL '1 hour')
     OR NOT private.consume_rate_limit('cert_verify:code:' || v_clean, 20, INTERVAL '1 hour') THEN
    RAISE EXCEPTION 'RATE_LIMITED: محاولات تحقق كثيرة. جرّب بعد شوية.'
      USING ERRCODE = '42901';
  END IF;

  RETURN QUERY
  SELECT
    mc.verification_code,
    m.full_name AS member_name,
    mc.rank_title,
    mc.period_label,
    mc.citation,
    mc.template_theme,
    mc.signature_label,
    mc.issued_by_name,
    mc.created_at
  FROM public.member_certificates AS mc
  JOIN public.members AS m ON m.id = mc.member_id
  WHERE mc.verification_code = v_clean
  LIMIT 1;
END;
$function$;

-- ─────────────────────────────────────────────────────────────
-- 5) تقييد دوال قائد الفريق بنطاق المهمة (H-1)
-- ─────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.assert_task_team_scope(
  p_task_id bigint,
  p_team_id bigint,
  p_target_member_id bigint DEFAULT NULL
) RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_ok BOOLEAN;
BEGIN
  IF p_task_id IS NULL OR p_task_id <= 0 OR p_team_id IS NULL OR p_team_id <= 0 THEN
    RAISE EXCEPTION 'INVALID_TASK_ID: معرّف المهمة أو الفريق غير صالح.'
      USING ERRCODE = '22023';
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM public.tasks AS t
    WHERE t.id = p_task_id
      AND (
        p_team_id = ANY (COALESCE(t.target_team_ids, ARRAY[]::BIGINT[]))
        OR t.created_by_team_id = p_team_id
        OR t.assigned_to = pg_catalog.to_jsonb('ALL'::TEXT)
        OR (
          p_target_member_id IS NOT NULL
          AND pg_catalog.jsonb_typeof(COALESCE(t.assigned_to, '[]'::JSONB)) = 'array'
          AND t.assigned_to @> pg_catalog.to_jsonb(p_target_member_id)
        )
      )
  ) INTO v_ok;

  IF NOT v_ok THEN
    RAISE EXCEPTION 'TASK_TEAM_FORBIDDEN: المهمة دي مش مخصصة لفريقك.'
      USING ERRCODE = '42501';
  END IF;
END;
$function$;

REVOKE ALL ON FUNCTION public.assert_task_team_scope(bigint, bigint, bigint) FROM PUBLIC, anon, authenticated;

-- 5a) اعتماد التسليم — مع فحص نطاق المهمة
CREATE OR REPLACE FUNCTION public.team_lead_approve_task_submission(p_member_id bigint, p_device_token text, p_team_id bigint, p_task_id bigint, p_target_member_id bigint, p_bonus integer DEFAULT 0)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_lead RECORD;
  v_target_name TEXT;
  v_tracking JSONB;
  v_entry JSONB;
  v_title TEXT;
  v_task_bonus INT := 0;
  v_bonus INT := 0;
  v_old_rank INT;
  v_new_rank INT;
  v_rank_awarded INT;
  v_note_id BIGINT;
  v_round INT;
BEGIN
  SELECT * INTO v_lead FROM public.assert_team_lead(p_member_id, p_device_token, p_team_id);
  v_target_name := public.assert_team_member_target(p_team_id, p_member_id, p_target_member_id, false);
  PERFORM public.assert_task_team_scope(p_task_id, p_team_id, p_target_member_id);

  IF p_bonus IS NULL OR p_bonus < 0 OR p_bonus > 50 THEN
    RAISE EXCEPTION 'INVALID_BONUS: قيمة المكافأة خارج الحد المسموح (0-50).';
  END IF;

  SELECT COALESCE(t.tracking, '{}'::jsonb), t.title, COALESCE(t.bonus_points, 0)
    INTO v_tracking, v_title, v_task_bonus
  FROM public.tasks AS t
  WHERE t.id = p_task_id
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'TASK_NOT_FOUND: المهمة غير موجودة.'; END IF;

  v_entry := v_tracking -> p_target_member_id::TEXT;
  IF v_entry IS NULL THEN
    RAISE EXCEPTION 'NOT_ASSIGNED: العضو غير مكلف بهذه المهمة.';
  END IF;
  IF v_entry ->> 'status' = 'approved' THEN
    RAISE EXCEPTION 'ALREADY_APPROVED: هذا التسليم معتمد بالفعل.';
  END IF;

  v_bonus := GREATEST(p_bonus, v_task_bonus);
  SELECT COALESCE(m.completion_rank, 0) INTO v_old_rank
  FROM public.members AS m
  WHERE m.id = p_target_member_id
  FOR UPDATE;

  v_new_rank := LEAST(100, v_old_rank + 5 + v_bonus);
  v_rank_awarded := v_new_rank - v_old_rank;

  PERFORM pg_catalog.set_config('wasla.skip_task_event_trigger', '1', true);
  PERFORM pg_catalog.set_config('wasla.audit_actor_role', 'team_lead', true);
  PERFORM pg_catalog.set_config('wasla.audit_actor_email', COALESCE(v_lead.lead_email, v_lead.lead_name), true);
  PERFORM pg_catalog.set_config('wasla.audit_actor_member_id', p_member_id::TEXT, true);

  UPDATE public.members SET completion_rank = v_new_rank WHERE id = p_target_member_id;

  IF v_bonus > 0 THEN
    INSERT INTO public.notes (text, author, author_role, date, target_member_id, target_name, source_task_id, source_member_id)
    VALUES (
      pg_catalog.format('[B:+%s] مكافأة إنجاز مهمة: %s', v_bonus, pg_catalog.regexp_replace(v_title, '\[B:[+-]?[0-9]{1,9}\]', '', 'gi')),
      v_lead.lead_name || ' (مسؤول ' || v_lead.team_name || ')',
      'team_lead',
      pg_catalog.to_char(pg_catalog.timezone('Africa/Cairo', pg_catalog.now()), 'YYYY-MM-DD'),
      p_target_member_id, v_target_name, p_task_id, p_target_member_id
    )
    RETURNING id INTO v_note_id;
  END IF;

  v_entry := v_entry || pg_catalog.jsonb_build_object(
    'status', 'approved',
    'updated_at', pg_catalog.now(),
    'bonus_awarded', v_bonus,
    'rank_awarded', v_rank_awarded,
    'bonus_note_id', v_note_id,
    'approval_reversal_reason', NULL,
    'approval_reversed_at', NULL,
    'approval_reversed_by', NULL
  );

  UPDATE public.tasks
  SET tracking = pg_catalog.jsonb_set(v_tracking, ARRAY[p_target_member_id::TEXT], v_entry, true)
  WHERE id = p_task_id;

  SELECT COALESCE(pg_catalog.max(round_number), 1) INTO v_round
  FROM public.task_submission_events WHERE task_id = p_task_id AND member_id = p_target_member_id;

  INSERT INTO public.task_submission_events (
    task_id, member_id, round_number, event_type, actor_type,
    actor_name, actor_member_id, submission_url, message
  )
  VALUES (
    p_task_id, p_target_member_id, v_round, 'approved', 'team_lead',
    v_lead.lead_name || ' (مسؤول ' || v_lead.team_name || ')', p_member_id,
    NULLIF(v_entry ->> 'submission_url', ''),
    CASE WHEN v_bonus > 0 THEN 'تم اعتماد التسليم بواسطة مسؤول الفريق ومنح +' || v_bonus || ' بونص.' ELSE 'تم اعتماد التسليم بواسطة مسؤول الفريق.' END
  );

  RETURN pg_catalog.jsonb_build_object(
    'task_id', p_task_id,
    'member_id', p_target_member_id,
    'status', 'approved',
    'completion_rank', v_new_rank,
    'bonus_awarded', v_bonus,
    'rank_awarded', v_rank_awarded
  );
END;
$function$;

-- 5b) طلب تعديل التسليم — مع فحص نطاق المهمة
CREATE OR REPLACE FUNCTION public.team_lead_request_task_revision(p_member_id bigint, p_device_token text, p_team_id bigint, p_task_id bigint, p_target_member_id bigint, p_feedback text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_lead RECORD;
  v_tracking JSONB;
  v_entry JSONB;
  v_feedback TEXT := pg_catalog.btrim(COALESCE(p_feedback, ''));
  v_rev_count INT;
  v_round INT;
BEGIN
  SELECT * INTO v_lead FROM public.assert_team_lead(p_member_id, p_device_token, p_team_id);
  PERFORM public.assert_team_member_target(p_team_id, p_member_id, p_target_member_id, false);
  PERFORM public.assert_task_team_scope(p_task_id, p_team_id, p_target_member_id);

  IF pg_catalog.char_length(v_feedback) < 2 OR pg_catalog.char_length(v_feedback) > 2000 THEN
    RAISE EXCEPTION 'FEEDBACK_REQUIRED: اكتب توجيهات التعديل للعضو (من 2 إلى 2000 حرف).';
  END IF;

  SELECT COALESCE(t.tracking, '{}'::jsonb) INTO v_tracking
  FROM public.tasks AS t
  WHERE t.id = p_task_id
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'TASK_NOT_FOUND: المهمة غير موجودة.'; END IF;

  v_entry := COALESCE(v_tracking -> p_target_member_id::TEXT, '{}'::jsonb);
  IF v_entry ->> 'status' = 'approved' THEN
    RAISE EXCEPTION 'ALREADY_APPROVED: التسليم معتمد بالفعل — الغِ الاعتماد أولاً.';
  END IF;

  v_rev_count := COALESCE((v_entry ->> 'revision_count')::INT, 0) + 1;
  SELECT COALESCE(pg_catalog.max(round_number), 1) INTO v_round
  FROM public.task_submission_events
  WHERE task_id = p_task_id AND member_id = p_target_member_id;

  v_entry := v_entry || pg_catalog.jsonb_build_object(
    'status', 'revision_requested',
    'admin_feedback', v_feedback,
    'revision_count', v_rev_count,
    'updated_at', pg_catalog.now()
  );

  PERFORM pg_catalog.set_config('wasla.skip_task_event_trigger', '1', true);
  PERFORM pg_catalog.set_config('wasla.audit_actor_role', 'team_lead', true);
  PERFORM pg_catalog.set_config('wasla.audit_actor_email', COALESCE(v_lead.lead_email, v_lead.lead_name), true);
  PERFORM pg_catalog.set_config('wasla.audit_actor_member_id', p_member_id::TEXT, true);

  UPDATE public.tasks
  SET tracking = pg_catalog.jsonb_set(v_tracking, ARRAY[p_target_member_id::TEXT], v_entry, true)
  WHERE id = p_task_id;

  INSERT INTO public.task_submission_events (
    task_id, member_id, round_number, event_type, actor_type,
    actor_name, actor_member_id, submission_url, message
  )
  VALUES (
    p_task_id, p_target_member_id, v_round, 'revision_requested', 'team_lead',
    v_lead.lead_name || ' (مسؤول ' || v_lead.team_name || ')', p_member_id,
    NULLIF(v_entry ->> 'submission_url', ''), v_feedback
  );

  RETURN pg_catalog.jsonb_build_object(
    'task_id', p_task_id,
    'member_id', p_target_member_id,
    'status', 'revision_requested',
    'revision_count', v_rev_count
  );
END;
$function$;

-- 5c) إلغاء اعتماد التسليم — مع فحص نطاق المهمة
CREATE OR REPLACE FUNCTION public.team_lead_revoke_task_approval(p_member_id bigint, p_device_token text, p_team_id bigint, p_task_id bigint, p_target_member_id bigint, p_reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_lead RECORD;
  v_target_name TEXT;
  v_tracking JSONB;
  v_entry JSONB;
  v_title TEXT;
  v_bonus INT;
  v_rank_awarded INT;
  v_old_note_id BIGINT;
  v_new_rank INT;
  v_round INT;
  v_reason TEXT := pg_catalog.btrim(pg_catalog.regexp_replace(COALESCE(p_reason, ''), '\[B:[+-]?[0-9]{1,9}\]', '', 'gi'));
BEGIN
  SELECT * INTO v_lead FROM public.assert_team_lead(p_member_id, p_device_token, p_team_id);
  v_target_name := public.assert_team_member_target(p_team_id, p_member_id, p_target_member_id, false);
  PERFORM public.assert_task_team_scope(p_task_id, p_team_id, p_target_member_id);

  IF pg_catalog.char_length(v_reason) < 3 OR pg_catalog.char_length(v_reason) > 1000 THEN
    RAISE EXCEPTION 'REVOCATION_REASON_REQUIRED: اكتب سبباً من 3 إلى 1000 حرف.';
  END IF;

  SELECT COALESCE(t.tracking, '{}'::jsonb), t.title INTO v_tracking, v_title
  FROM public.tasks AS t WHERE t.id = p_task_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'TASK_NOT_FOUND: المهمة غير موجودة.'; END IF;

  v_entry := v_tracking -> p_target_member_id::TEXT;
  IF v_entry IS NULL OR v_entry ->> 'status' IS DISTINCT FROM 'approved' THEN
    RAISE EXCEPTION 'NOT_APPROVED: لا يوجد اعتماد قائم لإلغائه.';
  END IF;

  v_bonus := LEAST(50, GREATEST(0, COALESCE((v_entry ->> 'bonus_awarded')::INT, 0)));
  v_rank_awarded := LEAST(100, GREATEST(0, COALESCE((v_entry ->> 'rank_awarded')::INT, 5 + v_bonus)));
  v_old_note_id := NULLIF(v_entry ->> 'bonus_note_id', '')::BIGINT;

  PERFORM pg_catalog.set_config('wasla.skip_task_event_trigger', '1', true);
  PERFORM pg_catalog.set_config('wasla.audit_actor_role', 'team_lead', true);
  PERFORM pg_catalog.set_config('wasla.audit_actor_email', COALESCE(v_lead.lead_email, v_lead.lead_name), true);
  PERFORM pg_catalog.set_config('wasla.audit_actor_member_id', p_member_id::TEXT, true);

  IF v_bonus > 0 AND v_old_note_id IS NOT NULL THEN
    DELETE FROM public.notes
    WHERE id = v_old_note_id AND source_task_id = p_task_id AND target_member_id = p_target_member_id;
  END IF;

  UPDATE public.members
  SET completion_rank = GREATEST(0, COALESCE(completion_rank, 0) - v_rank_awarded)
  WHERE id = p_target_member_id
  RETURNING completion_rank INTO v_new_rank;

  v_entry := v_entry || pg_catalog.jsonb_build_object(
    'status', 'revision_requested',
    'admin_feedback', v_reason,
    'updated_at', pg_catalog.now(),
    'bonus_awarded', 0,
    'rank_awarded', 0,
    'bonus_note_id', NULL,
    'approval_reversal_reason', v_reason,
    'approval_reversed_at', pg_catalog.now(),
    'approval_reversed_by', v_lead.lead_name
  );

  UPDATE public.tasks
  SET tracking = pg_catalog.jsonb_set(v_tracking, ARRAY[p_target_member_id::TEXT], v_entry, true)
  WHERE id = p_task_id;

  SELECT COALESCE(pg_catalog.max(round_number), 1) INTO v_round
  FROM public.task_submission_events WHERE task_id = p_task_id AND member_id = p_target_member_id;

  INSERT INTO public.task_submission_events (
    task_id, member_id, round_number, event_type, actor_type,
    actor_name, actor_member_id, submission_url, message
  )
  VALUES (
    p_task_id, p_target_member_id, v_round, 'approval_revoked', 'team_lead',
    v_lead.lead_name || ' (مسؤول ' || v_lead.team_name || ')', p_member_id,
    NULLIF(v_entry ->> 'submission_url', ''), v_reason
  );

  RETURN pg_catalog.jsonb_build_object(
    'task_id', p_task_id,
    'member_id', p_target_member_id,
    'status', 'revision_requested',
    'completion_rank', v_new_rank,
    'rank_reversed', v_rank_awarded,
    'bonus_reversed', v_bonus
  );
END;
$function$;

-- 5d) تذكير الأعضاء — فحص نطاق المهمة لكل هدف
CREATE OR REPLACE FUNCTION public.team_lead_nudge_members(p_member_id bigint, p_device_token text, p_team_id bigint, p_task_id bigint, p_target_member_ids bigint[], p_message text DEFAULT ''::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_lead RECORD;
  v_msg TEXT := pg_catalog.btrim(COALESCE(p_message, ''));
  v_mid BIGINT;
  v_sent INT := 0;
  v_skipped INT := 0;
  v_recent BOOLEAN;
  v_task_in_team BOOLEAN;
BEGIN
  SELECT * INTO v_lead FROM public.assert_team_lead(p_member_id, p_device_token, p_team_id);

  IF pg_catalog.char_length(v_msg) > 500 THEN
    RAISE EXCEPTION 'INVALID_MESSAGE: رسالة التذكير لازم متزيدش عن 500 حرف.';
  END IF;
  IF p_target_member_ids IS NULL OR COALESCE(pg_catalog.array_length(p_target_member_ids, 1), 0) = 0 THEN
    RAISE EXCEPTION 'NO_TARGETS: اختر عضواً واحداً على الأقل للتذكير.';
  END IF;

  -- المهمة لازم تكون مخصصة لفريق القائد أو لعضو من أفراده.
  SELECT EXISTS (
    SELECT 1 FROM public.tasks AS t
    WHERE t.id = p_task_id
      AND (
        p_team_id = ANY (COALESCE(t.target_team_ids, ARRAY[]::BIGINT[]))
        OR t.created_by_team_id = p_team_id
      )
  ) INTO v_task_in_team;

  IF NOT v_task_in_team THEN
    IF NOT EXISTS (SELECT 1 FROM public.tasks AS t WHERE t.id = p_task_id) THEN
      RAISE EXCEPTION 'TASK_NOT_FOUND: المهمة غير موجودة.';
    END IF;
    IF EXISTS (
      SELECT 1 FROM unnest(p_target_member_ids) AS mid(id)
      WHERE NOT EXISTS (
        SELECT 1 FROM public.tasks AS t
        WHERE t.id = p_task_id
          AND (
            t.assigned_to = pg_catalog.to_jsonb('ALL'::TEXT)
            OR (pg_catalog.jsonb_typeof(COALESCE(t.assigned_to, '[]'::JSONB)) = 'array' AND t.assigned_to @> pg_catalog.to_jsonb(mid.id))
          )
      )
    ) THEN
      RAISE EXCEPTION 'TASK_TEAM_FORBIDDEN: المهمة دي مش مخصصة لفريقك.'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  PERFORM pg_catalog.set_config('wasla.audit_actor_role', 'team_lead', true);
  PERFORM pg_catalog.set_config('wasla.audit_actor_email', COALESCE(v_lead.lead_email, v_lead.lead_name), true);
  PERFORM pg_catalog.set_config('wasla.audit_actor_member_id', p_member_id::TEXT, true);

  FOREACH v_mid IN ARRAY p_target_member_ids LOOP
    IF v_mid = p_member_id THEN
      v_skipped := v_skipped + 1;
      CONTINUE;
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM public.internal_team_members WHERE team_id = p_team_id AND member_id = v_mid
    ) THEN
      v_skipped := v_skipped + 1;
      CONTINUE;
    END IF;

    SELECT EXISTS (
      SELECT 1 FROM public.team_lead_nudges
      WHERE task_id = p_task_id AND target_member_id = v_mid
        AND created_at >= pg_catalog.now() - INTERVAL '6 hours'
    ) INTO v_recent;

    IF v_recent THEN
      v_skipped := v_skipped + 1;
      CONTINUE;
    END IF;

    INSERT INTO public.team_lead_nudges (team_id, task_id, lead_member_id, target_member_id, message)
    VALUES (p_team_id, p_task_id, p_member_id, v_mid, COALESCE(NULLIF(v_msg, ''), 'تذكير سريع بمتابعة وتسليم المهمة في موعدها.'));
    v_sent := v_sent + 1;
  END LOOP;

  RETURN pg_catalog.jsonb_build_object('sent', v_sent, 'skipped_rate_limited', v_skipped);
END;
$function$;

-- ─────────────────────────────────────────────────────────────
-- 6) تقييد مسار ملفات الموارد (M-2)
-- ─────────────────────────────────────────────────────────────
ALTER TABLE public.team_resources
  DROP CONSTRAINT IF EXISTS team_resources_storage_path_shape;

ALTER TABLE public.team_resources
  ADD CONSTRAINT team_resources_storage_path_shape
  CHECK (
    storage_path IS NULL
    OR storage_path ~ '^(global|team-[0-9]{1,18})/[A-Za-z0-9._-]{1,200}$'
  ) NOT VALID;

ALTER TABLE public.team_resources VALIDATE CONSTRAINT team_resources_storage_path_shape;

-- ─────────────────────────────────────────────────────────────
-- 7) سياسات Storage: تقييد كتابة المشرفين لمجلدات الموارد فقط
-- ─────────────────────────────────────────────────────────────
DROP POLICY IF EXISTS team_resources_storage_admin_insert ON storage.objects;
CREATE POLICY team_resources_storage_admin_insert ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'team-resources'
    AND private.has_any_permission(ARRAY['announcements', 'tasks', 'members'])
    AND (storage.foldername(name))[1] ~ '^(global|team-[0-9]{1,18})$'
  );

DROP POLICY IF EXISTS team_resources_storage_admin_delete ON storage.objects;
CREATE POLICY team_resources_storage_admin_delete ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id = 'team-resources'
    AND private.has_any_permission(ARRAY['announcements', 'tasks', 'members'])
    AND (storage.foldername(name))[1] ~ '^(global|team-[0-9]{1,18})$'
  );

DROP POLICY IF EXISTS team_resources_storage_admin_select ON storage.objects;
CREATE POLICY team_resources_storage_admin_select ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'team-resources'
    AND private.has_any_permission(ARRAY['announcements', 'tasks', 'members', 'dashboard'])
    AND (storage.foldername(name))[1] ~ '^(global|team-[0-9]{1,18})$'
  );

-- ─────────────────────────────────────────────────────────────
-- 8) Realtime: قناة الإشعارات المباشرة تصبح خاصة (H-3)
--    القراءة متاحة للجميع (الأعضاء عبر anon)، والبث للمشرفين فقط.
-- ─────────────────────────────────────────────────────────────
-- RLS مفعّل بالفعل على realtime.messages في Supabase؛ المالك supabase_realtime_admin
-- لذلك نضيف السياسات فقط دون محاولة تغيير ملكية الجدول.

DROP POLICY IF EXISTS wasla_live_notifications_read ON realtime.messages;
CREATE POLICY wasla_live_notifications_read ON realtime.messages
  FOR SELECT TO anon, authenticated
  USING (realtime.topic() = 'wasla-live-notifications');

DROP POLICY IF EXISTS wasla_live_notifications_send ON realtime.messages;
CREATE POLICY wasla_live_notifications_send ON realtime.messages
  FOR INSERT TO authenticated
  WITH CHECK (
    realtime.topic() = 'wasla-live-notifications'
    AND (SELECT public.is_admin())
  );

COMMIT;
