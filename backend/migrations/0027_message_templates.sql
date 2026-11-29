-- 0027 — قوالب رسائل واتساب القابلة للتعديل
-- • القالب الأساسي لرسالة المهمة ورسالة الإعلان بيتعدّل من «إعدادات المنصة» (أو من شاشة الإرسال: «احفظه كقالب أساسي»).
-- • النص الفاضي '' معناه «استخدم القالب الأساسي المدمج في النظام» (نفس الصياغة القديمة + تفاصيل المهمة).
-- • خدمة واتساب بتقرا القالب بتوكن المسؤول نفسه، وبتملأ المتغيرات ({الاسم}، {تفاصيل_المهمة}…) لكل عضو.
--
-- الأمان:
--   • الجدول مقفول تمامًا أمام anon/authenticated؛ الوصول من الـ RPC بس.
--   • القراءة لأي مسؤول (is_admin) — مش عامة زي get_platform_settings.
--   • التعديل لمن عنده صلاحية واتساب (المالك دايمًا عنده) بقائمة مفاتيح بيضاء وحد أقصى 2000 حرف.
BEGIN;

CREATE TABLE IF NOT EXISTS public.message_templates (
  key TEXT PRIMARY KEY,
  body TEXT NOT NULL DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by UUID,
  CONSTRAINT message_templates_key_value CHECK (key IN ('whatsapp_task', 'whatsapp_announcement')),
  CONSTRAINT message_templates_body_len CHECK (char_length(body) <= 2000)
);

INSERT INTO public.message_templates (key) VALUES ('whatsapp_task'), ('whatsapp_announcement')
ON CONFLICT (key) DO NOTHING;

ALTER TABLE public.message_templates ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.message_templates FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.message_templates TO service_role;

-- ============================================================================
-- get_message_templates(): {"whatsapp_task": "...", "whatsapp_announcement": "...", "updated_at": "..."}
-- ============================================================================
CREATE OR REPLACE FUNCTION public.get_message_templates()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_result JSONB;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'ADMIN_ONLY: قوالب الرسائل متاحة للمسؤولين بس.'
      USING ERRCODE = '42501';
  END IF;

  SELECT pg_catalog.jsonb_build_object(
    'whatsapp_task', COALESCE(pg_catalog.max(CASE WHEN t.key = 'whatsapp_task' THEN t.body END), ''),
    'whatsapp_announcement', COALESCE(pg_catalog.max(CASE WHEN t.key = 'whatsapp_announcement' THEN t.body END), ''),
    'updated_at', pg_catalog.max(t.updated_at)
  )
  INTO v_result
  FROM public.message_templates AS t;

  RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public.get_message_templates() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_message_templates() TO authenticated, service_role;

-- ============================================================================
-- update_message_templates(jsonb): تحديث جزئي — '' = رجوع للقالب الأساسي
-- ============================================================================
CREATE OR REPLACE FUNCTION public.update_message_templates(p_patch JSONB)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_keys CONSTANT TEXT[] := ARRAY['whatsapp_task', 'whatsapp_announcement'];
  v_key TEXT;
  v_body TEXT;
BEGIN
  IF NOT public.has_admin_permission('whatsapp') THEN
    RAISE EXCEPTION 'WHATSAPP_PERMISSION_REQUIRED: تعديل قوالب الرسائل محتاج صلاحية واتساب.'
      USING ERRCODE = '42501';
  END IF;

  IF p_patch IS NULL OR pg_catalog.jsonb_typeof(p_patch) <> 'object' THEN
    RAISE EXCEPTION 'INVALID_TEMPLATES: لازم القوالب تتبعت ككائن JSON.';
  END IF;

  FOR v_key IN SELECT pg_catalog.jsonb_object_keys(p_patch) LOOP
    IF NOT (v_key = ANY (v_keys)) THEN
      RAISE EXCEPTION 'INVALID_TEMPLATE_KEY: القالب % غير مدعوم.', v_key;
    END IF;
    IF pg_catalog.jsonb_typeof(p_patch -> v_key) <> 'string' THEN
      RAISE EXCEPTION 'INVALID_TEMPLATE_VALUE: القالب % لازم يكون نص.', v_key;
    END IF;

    -- توحيد نهايات السطور وشيل رموز التحكم (ما عدا السطر الجديد والـ Tab)
    v_body := pg_catalog.replace(
      pg_catalog.replace(p_patch ->> v_key, pg_catalog.chr(13) || pg_catalog.chr(10), pg_catalog.chr(10)),
      pg_catalog.chr(13), pg_catalog.chr(10));
    v_body := pg_catalog.regexp_replace(
      v_body,
      '[' || pg_catalog.chr(1) || '-' || pg_catalog.chr(8) || pg_catalog.chr(11) || pg_catalog.chr(12)
        || pg_catalog.chr(14) || '-' || pg_catalog.chr(31) || pg_catalog.chr(127) || ']',
      '', 'g');
    v_body := pg_catalog.btrim(v_body, ' ' || pg_catalog.chr(10) || pg_catalog.chr(9));

    IF pg_catalog.char_length(v_body) > 2000 THEN
      RAISE EXCEPTION 'TEMPLATE_TOO_LONG: القالب لازم ميزيدش عن 2000 حرف.';
    END IF;

    INSERT INTO public.message_templates AS t (key, body, updated_at, updated_by)
    VALUES (v_key, v_body, pg_catalog.now(), auth.uid())
    ON CONFLICT (key) DO UPDATE
      SET body = EXCLUDED.body,
          updated_at = EXCLUDED.updated_at,
          updated_by = EXCLUDED.updated_by;
  END LOOP;

  RETURN public.get_message_templates();
END;
$$;

REVOKE ALL ON FUNCTION public.update_message_templates(JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_message_templates(JSONB) TO authenticated;

COMMIT;
