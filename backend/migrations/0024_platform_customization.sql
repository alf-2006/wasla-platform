-- 0024 — Platform Customization (White-Label Identity + Design System)
-- يجعل المنصة قابلة للتخصيص بالكامل من شاشة "إعدادات المنصة" بدون تعديل الكود:
--   • هوية المنصة: الاسم، الاسم المختصر، الاسم اللاتيني، الوصف، اسم الفريق، توقيع الإدارة…
--   • الشعار: شعار للوضع الفاتح وآخر اختياري للوضع الداكن (رفع إلى Storage أو رابط https)
--   • نظام التصميم: اللون الأساسي، لون التمييز، نمط الأسطح، استدارة الزوايا، الخط، الوضع الافتراضي
--
-- مبادئ الأمان:
--   • القراءة عامة عبر RPC get_platform_settings() فقط (صفحات الدخول تحتاج الهوية قبل تسجيل الدخول)
--     والجدول نفسه مغلق أمام anon/authenticated.
--   • التعديل للمالك فقط عبر RPC update_platform_settings(jsonb) مع قائمة مفاتيح بيضاء وتحقق أنواع.
--   • كل قيمة محمية بقيد CHECK في قاعدة البيانات (طول النص، صيغة اللون، صيغة الرابط، القيم المسموحة).
--   • ملفات الشعار في bucket عام للقراءة، والكتابة عليه للمالك فقط.
BEGIN;

-- ============================================================================
-- 1. is_platform_owner(): مصدر واحد لفحص المالك (يُستخدم في RPC وسياسات Storage)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.is_platform_owner()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.admin_accounts AS a
    WHERE a.user_id = auth.uid()
      AND a.role = 'owner'
  );
$$;

REVOKE ALL ON FUNCTION public.is_platform_owner() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_platform_owner() TO authenticated;

-- ============================================================================
-- 2. platform_settings: صف واحد (id = 1) يحمل الهوية ونظام التصميم
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.platform_settings (
  id SMALLINT PRIMARY KEY DEFAULT 1,

  -- الهوية
  platform_name TEXT NOT NULL DEFAULT 'منصة الفريق',
  short_name TEXT NOT NULL DEFAULT 'الفريق',
  latin_name TEXT NOT NULL DEFAULT 'TEAM PLATFORM',
  tagline TEXT NOT NULL DEFAULT 'إدارة المهام والأعضاء والتقييمات',
  team_name TEXT NOT NULL DEFAULT 'فريق العمل',
  admin_signature TEXT NOT NULL DEFAULT 'الإدارة',
  admin_portal_label TEXT NOT NULL DEFAULT 'مركز العمليات',
  member_portal_label TEXT NOT NULL DEFAULT 'بوابة الأعضاء',
  assistant_name TEXT NOT NULL DEFAULT 'مساعد الفريق الذكي',
  owner_contact TEXT NOT NULL DEFAULT '',
  support_email TEXT NOT NULL DEFAULT '',
  footer_text TEXT NOT NULL DEFAULT '',

  -- الشعار ('' = بدون شعار، يظهر الحرف الأول من اسم المنصة)
  logo_url TEXT NOT NULL DEFAULT '',
  logo_dark_url TEXT NOT NULL DEFAULT '',

  -- نظام التصميم
  theme_preset TEXT NOT NULL DEFAULT 'graphite',
  primary_color TEXT NOT NULL DEFAULT '#334155',
  accent_color TEXT NOT NULL DEFAULT '#64748b',
  surface_style TEXT NOT NULL DEFAULT 'neutral',
  radius_scale TEXT NOT NULL DEFAULT 'rounded',
  font_family TEXT NOT NULL DEFAULT 'cairo',
  default_theme_mode TEXT NOT NULL DEFAULT 'light',
  ambient_effects BOOLEAN NOT NULL DEFAULT true,

  is_configured BOOLEAN NOT NULL DEFAULT false,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by UUID,

  CONSTRAINT platform_settings_singleton CHECK (id = 1),
  CONSTRAINT platform_settings_platform_name_len CHECK (char_length(btrim(platform_name)) BETWEEN 2 AND 60),
  CONSTRAINT platform_settings_short_name_len CHECK (char_length(btrim(short_name)) BETWEEN 1 AND 24),
  CONSTRAINT platform_settings_latin_name_len CHECK (char_length(latin_name) <= 40),
  CONSTRAINT platform_settings_tagline_len CHECK (char_length(tagline) <= 120),
  CONSTRAINT platform_settings_team_name_len CHECK (char_length(btrim(team_name)) BETWEEN 2 AND 60),
  CONSTRAINT platform_settings_admin_signature_len CHECK (char_length(btrim(admin_signature)) BETWEEN 2 AND 60),
  CONSTRAINT platform_settings_admin_portal_label_len CHECK (char_length(admin_portal_label) <= 40),
  CONSTRAINT platform_settings_member_portal_label_len CHECK (char_length(member_portal_label) <= 40),
  CONSTRAINT platform_settings_assistant_name_len CHECK (char_length(btrim(assistant_name)) BETWEEN 2 AND 40),
  CONSTRAINT platform_settings_owner_contact_len CHECK (char_length(owner_contact) <= 80),
  CONSTRAINT platform_settings_support_email_format CHECK (
    support_email = '' OR (char_length(support_email) <= 120 AND support_email ~ '^[^[:space:]@<>"]+@[^[:space:]@<>"]+\.[^[:space:]@<>"]+$')
  ),
  CONSTRAINT platform_settings_footer_text_len CHECK (char_length(footer_text) <= 120),
  -- روابط آمنة فقط: https مطلق أو مسار نسبي يبدأ بـ / (يمنع javascript: و data: و //host)
  CONSTRAINT platform_settings_logo_url_format CHECK (
    logo_url = '' OR (char_length(logo_url) <= 2048 AND logo_url ~ '^(https://[^[:space:]"''<>()\\]+|/[^/[:space:]"''<>()\\][^[:space:]"''<>()\\]*)$')
  ),
  CONSTRAINT platform_settings_logo_dark_url_format CHECK (
    logo_dark_url = '' OR (char_length(logo_dark_url) <= 2048 AND logo_dark_url ~ '^(https://[^[:space:]"''<>()\\]+|/[^/[:space:]"''<>()\\][^[:space:]"''<>()\\]*)$')
  ),
  CONSTRAINT platform_settings_theme_preset_value CHECK (
    theme_preset IN ('graphite', 'violet', 'ocean', 'emerald', 'teal', 'sunset', 'rose', 'gold', 'custom')
  ),
  CONSTRAINT platform_settings_primary_color_format CHECK (primary_color ~ '^#[0-9a-f]{6}$'),
  CONSTRAINT platform_settings_accent_color_format CHECK (accent_color ~ '^#[0-9a-f]{6}$'),
  CONSTRAINT platform_settings_surface_style_value CHECK (surface_style IN ('tinted', 'neutral')),
  CONSTRAINT platform_settings_radius_scale_value CHECK (radius_scale IN ('sharp', 'balanced', 'rounded', 'extra')),
  CONSTRAINT platform_settings_font_family_value CHECK (
    font_family IN ('cairo', 'tajawal', 'ibm-plex-sans-arabic', 'noto-kufi-arabic', 'almarai', 'readex-pro', 'noto-sans-arabic')
  ),
  CONSTRAINT platform_settings_default_theme_mode_value CHECK (default_theme_mode IN ('light', 'dark', 'system'))
);

INSERT INTO public.platform_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

ALTER TABLE public.platform_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.platform_settings FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.platform_settings TO service_role;

-- ============================================================================
-- 3. get_platform_settings(): قراءة عامة (بدون updated_by)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.get_platform_settings()
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT (pg_catalog.to_jsonb(s) - 'id') - 'updated_by'
  FROM public.platform_settings AS s
  WHERE s.id = 1;
$$;

REVOKE ALL ON FUNCTION public.get_platform_settings() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_platform_settings() TO anon, authenticated, service_role;

-- ============================================================================
-- 4. update_platform_settings(jsonb): تحديث جزئي للمالك فقط
-- ============================================================================
CREATE OR REPLACE FUNCTION public.update_platform_settings(p_patch JSONB)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_text_keys CONSTANT TEXT[] := ARRAY[
    'platform_name', 'short_name', 'latin_name', 'tagline', 'team_name', 'admin_signature',
    'admin_portal_label', 'member_portal_label', 'assistant_name', 'owner_contact', 'support_email',
    'footer_text', 'logo_url', 'logo_dark_url', 'theme_preset', 'primary_color', 'accent_color',
    'surface_style', 'radius_scale', 'font_family', 'default_theme_mode'
  ];
  v_bool_keys CONSTANT TEXT[] := ARRAY['ambient_effects'];
  v_key TEXT;
  v_constraint TEXT;
BEGIN
  IF NOT public.is_platform_owner() THEN
    RAISE EXCEPTION 'OWNER_ONLY: تعديل إعدادات المنصة متاح لمالك النظام فقط.'
      USING ERRCODE = '42501';
  END IF;

  IF p_patch IS NULL OR pg_catalog.jsonb_typeof(p_patch) <> 'object' THEN
    RAISE EXCEPTION 'INVALID_SETTINGS: لازم الإعدادات تتبعت ككائن JSON.';
  END IF;

  FOR v_key IN SELECT pg_catalog.jsonb_object_keys(p_patch) LOOP
    IF v_key = ANY (v_text_keys) THEN
      IF pg_catalog.jsonb_typeof(p_patch -> v_key) <> 'string' THEN
        RAISE EXCEPTION 'INVALID_SETTING_VALUE: الحقل % لازم يكون نص.', v_key;
      END IF;
    ELSIF v_key = ANY (v_bool_keys) THEN
      IF pg_catalog.jsonb_typeof(p_patch -> v_key) <> 'boolean' THEN
        RAISE EXCEPTION 'INVALID_SETTING_VALUE: الحقل % لازم يكون true أو false.', v_key;
      END IF;
    ELSE
      RAISE EXCEPTION 'INVALID_SETTING_KEY: الحقل % غير مدعوم.', v_key;
    END IF;
  END LOOP;

  INSERT INTO public.platform_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

  BEGIN
    UPDATE public.platform_settings AS s
    SET
      platform_name = CASE WHEN p_patch ? 'platform_name' THEN pg_catalog.btrim(p_patch ->> 'platform_name') ELSE s.platform_name END,
      short_name = CASE WHEN p_patch ? 'short_name' THEN pg_catalog.btrim(p_patch ->> 'short_name') ELSE s.short_name END,
      latin_name = CASE WHEN p_patch ? 'latin_name' THEN pg_catalog.btrim(p_patch ->> 'latin_name') ELSE s.latin_name END,
      tagline = CASE WHEN p_patch ? 'tagline' THEN pg_catalog.btrim(p_patch ->> 'tagline') ELSE s.tagline END,
      team_name = CASE WHEN p_patch ? 'team_name' THEN pg_catalog.btrim(p_patch ->> 'team_name') ELSE s.team_name END,
      admin_signature = CASE WHEN p_patch ? 'admin_signature' THEN pg_catalog.btrim(p_patch ->> 'admin_signature') ELSE s.admin_signature END,
      admin_portal_label = CASE WHEN p_patch ? 'admin_portal_label' THEN pg_catalog.btrim(p_patch ->> 'admin_portal_label') ELSE s.admin_portal_label END,
      member_portal_label = CASE WHEN p_patch ? 'member_portal_label' THEN pg_catalog.btrim(p_patch ->> 'member_portal_label') ELSE s.member_portal_label END,
      assistant_name = CASE WHEN p_patch ? 'assistant_name' THEN pg_catalog.btrim(p_patch ->> 'assistant_name') ELSE s.assistant_name END,
      owner_contact = CASE WHEN p_patch ? 'owner_contact' THEN pg_catalog.btrim(p_patch ->> 'owner_contact') ELSE s.owner_contact END,
      support_email = CASE WHEN p_patch ? 'support_email' THEN pg_catalog.lower(pg_catalog.btrim(p_patch ->> 'support_email')) ELSE s.support_email END,
      footer_text = CASE WHEN p_patch ? 'footer_text' THEN pg_catalog.btrim(p_patch ->> 'footer_text') ELSE s.footer_text END,
      logo_url = CASE WHEN p_patch ? 'logo_url' THEN pg_catalog.btrim(p_patch ->> 'logo_url') ELSE s.logo_url END,
      logo_dark_url = CASE WHEN p_patch ? 'logo_dark_url' THEN pg_catalog.btrim(p_patch ->> 'logo_dark_url') ELSE s.logo_dark_url END,
      theme_preset = CASE WHEN p_patch ? 'theme_preset' THEN pg_catalog.btrim(p_patch ->> 'theme_preset') ELSE s.theme_preset END,
      primary_color = CASE WHEN p_patch ? 'primary_color' THEN pg_catalog.lower(pg_catalog.btrim(p_patch ->> 'primary_color')) ELSE s.primary_color END,
      accent_color = CASE WHEN p_patch ? 'accent_color' THEN pg_catalog.lower(pg_catalog.btrim(p_patch ->> 'accent_color')) ELSE s.accent_color END,
      surface_style = CASE WHEN p_patch ? 'surface_style' THEN pg_catalog.btrim(p_patch ->> 'surface_style') ELSE s.surface_style END,
      radius_scale = CASE WHEN p_patch ? 'radius_scale' THEN pg_catalog.btrim(p_patch ->> 'radius_scale') ELSE s.radius_scale END,
      font_family = CASE WHEN p_patch ? 'font_family' THEN pg_catalog.btrim(p_patch ->> 'font_family') ELSE s.font_family END,
      default_theme_mode = CASE WHEN p_patch ? 'default_theme_mode' THEN pg_catalog.btrim(p_patch ->> 'default_theme_mode') ELSE s.default_theme_mode END,
      ambient_effects = CASE WHEN p_patch ? 'ambient_effects' THEN (p_patch ->> 'ambient_effects')::BOOLEAN ELSE s.ambient_effects END,
      is_configured = true,
      updated_at = pg_catalog.now(),
      updated_by = auth.uid()
    WHERE s.id = 1;
  EXCEPTION
    WHEN check_violation THEN
      GET STACKED DIAGNOSTICS v_constraint = CONSTRAINT_NAME;
      RAISE EXCEPTION 'INVALID_SETTING_VALUE: %', pg_catalog.replace(COALESCE(v_constraint, 'unknown'), 'platform_settings_', '');
  END;

  RETURN public.get_platform_settings();
END;
$$;

REVOKE ALL ON FUNCTION public.update_platform_settings(JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_platform_settings(JSONB) TO authenticated;

-- ============================================================================
-- 5. Storage: bucket عام للقراءة لشعارات المنصة، والكتابة للمالك فقط
--    (يتخطى بأمان لو المشروع بدون Storage — مثلاً عند اختبار الهجرة على Postgres عادي)
-- ============================================================================
DO $storage$
BEGIN
  IF pg_catalog.to_regclass('storage.buckets') IS NULL OR pg_catalog.to_regclass('storage.objects') IS NULL THEN
    RAISE NOTICE 'storage schema not found — skipping platform-assets bucket.';
    RETURN;
  END IF;

  INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  VALUES ('platform-assets', 'platform-assets', true, 1048576, ARRAY['image/png', 'image/jpeg', 'image/webp'])
  ON CONFLICT (id) DO UPDATE
    SET public = true,
        file_size_limit = EXCLUDED.file_size_limit,
        allowed_mime_types = EXCLUDED.allowed_mime_types;

  EXECUTE 'DROP POLICY IF EXISTS platform_assets_owner_select ON storage.objects';
  EXECUTE 'DROP POLICY IF EXISTS platform_assets_owner_insert ON storage.objects';
  EXECUTE 'DROP POLICY IF EXISTS platform_assets_owner_update ON storage.objects';
  EXECUTE 'DROP POLICY IF EXISTS platform_assets_owner_delete ON storage.objects';

  EXECUTE $p$CREATE POLICY platform_assets_owner_select ON storage.objects
    FOR SELECT TO authenticated
    USING (bucket_id = 'platform-assets' AND public.is_platform_owner())$p$;
  EXECUTE $p$CREATE POLICY platform_assets_owner_insert ON storage.objects
    FOR INSERT TO authenticated
    WITH CHECK (bucket_id = 'platform-assets' AND public.is_platform_owner())$p$;
  EXECUTE $p$CREATE POLICY platform_assets_owner_update ON storage.objects
    FOR UPDATE TO authenticated
    USING (bucket_id = 'platform-assets' AND public.is_platform_owner())
    WITH CHECK (bucket_id = 'platform-assets' AND public.is_platform_owner())$p$;
  EXECUTE $p$CREATE POLICY platform_assets_owner_delete ON storage.objects
    FOR DELETE TO authenticated
    USING (bucket_id = 'platform-assets' AND public.is_platform_owner())$p$;
END
$storage$;

COMMIT;
