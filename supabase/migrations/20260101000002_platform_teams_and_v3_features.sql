BEGIN;

-- ============================================================================
-- 20260101000002_platform_teams_and_v3_features.sql
-- Platform customization, internal teams, team targeting, templates, member
-- self-profile, WhatsApp delivery/reminders, submission loop, team-lead portal,
-- and immutable admin audit log (consolidated 0024..0032).
-- ============================================================================

-- >>> backend/migrations/0024_platform_customization.sql <<<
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

-- >>> backend/migrations/0025_internal_teams.sql <<<
-- ========================================================
-- 0025_internal_teams.sql
-- الفرق الداخلية (تيم الهارد، تيم السوفت، ...)
--
-- * الإدارة تنشئ الفرق وتسميها بحرية.
-- * العضو الواحد يقدر يكون في أكثر من فريق (جدول ربط).
-- * لكل فريق مسؤول اختياري، ولازم يكون عضو في نفس الفريق
--   (مفتاح أجنبي مركّب). لو اتشال من الفريق أو العضو اتمسح،
--   الفريق يفضل موجود بدون مسؤول تلقائياً.
-- * القراءة لأي مشرف يقدر يقرأ الأعضاء، والكتابة عبر RPC
--   بصلاحية قسم "الأعضاء" فقط. العضو يشوف فرقه من البوابة
--   عبر RPC موثقة برمز الجهاز.
--
-- ملاحظة: هذه الهجرة لا ترجع مفهوم "team" القديم (0006) على
-- جدول الأعضاء — الفرق الداخلية كيان منفصل متعدد لمتعدد.
-- الملف آمن لإعادة التشغيل.
-- ========================================================

-- 1) الجداول ---------------------------------------------------
CREATE TABLE IF NOT EXISTS public.internal_teams (
  id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  lead_member_id BIGINT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by UUID REFERENCES auth.users (id) ON DELETE SET NULL,
  CONSTRAINT internal_teams_name_valid CHECK (
    name = btrim(name) AND char_length(name) BETWEEN 1 AND 60
  ),
  CONSTRAINT internal_teams_description_valid CHECK (char_length(description) <= 300)
);

CREATE UNIQUE INDEX IF NOT EXISTS internal_teams_name_unique
  ON public.internal_teams (lower(name));

CREATE TABLE IF NOT EXISTS public.internal_team_members (
  team_id BIGINT NOT NULL REFERENCES public.internal_teams (id) ON DELETE CASCADE,
  member_id BIGINT NOT NULL REFERENCES public.members (id) ON DELETE CASCADE,
  added_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (team_id, member_id)
);

CREATE INDEX IF NOT EXISTS internal_team_members_member_idx
  ON public.internal_team_members (member_id);

-- المسؤول لازم يكون عضو في الفريق؛ إزالة عضويته تفرّغ المسؤول فقط.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'internal_teams_lead_is_member'
      AND conrelid = 'public.internal_teams'::regclass
  ) THEN
    ALTER TABLE public.internal_teams
      ADD CONSTRAINT internal_teams_lead_is_member
      FOREIGN KEY (id, lead_member_id)
      REFERENCES public.internal_team_members (team_id, member_id)
      ON DELETE SET NULL (lead_member_id);
  END IF;
END $$;

-- 2) الصلاحيات و RLS -------------------------------------------
ALTER TABLE public.internal_teams ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.internal_team_members ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.internal_teams FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.internal_team_members FROM PUBLIC, anon, authenticated;
GRANT SELECT, DELETE ON TABLE public.internal_teams TO authenticated;
GRANT SELECT ON TABLE public.internal_team_members TO authenticated;

DROP POLICY IF EXISTS "Admins read internal teams" ON public.internal_teams;
CREATE POLICY "Admins read internal teams"
  ON public.internal_teams FOR SELECT TO authenticated
  USING (
    public.has_admin_permission('members')
    OR public.has_admin_permission('dashboard')
    OR public.has_admin_permission('tasks')
    OR public.has_admin_permission('ranking')
    OR public.has_admin_permission('notes')
    OR public.has_admin_permission('announcements')
    OR public.has_admin_permission('whatsapp')
    OR public.has_admin_permission('evaluations')
  );

DROP POLICY IF EXISTS "Admins delete internal teams" ON public.internal_teams;
CREATE POLICY "Admins delete internal teams"
  ON public.internal_teams FOR DELETE TO authenticated
  USING (public.has_admin_permission('members'));

DROP POLICY IF EXISTS "Admins read internal team members" ON public.internal_team_members;
CREATE POLICY "Admins read internal team members"
  ON public.internal_team_members FOR SELECT TO authenticated
  USING (
    public.has_admin_permission('members')
    OR public.has_admin_permission('dashboard')
    OR public.has_admin_permission('tasks')
    OR public.has_admin_permission('ranking')
    OR public.has_admin_permission('notes')
    OR public.has_admin_permission('announcements')
    OR public.has_admin_permission('whatsapp')
    OR public.has_admin_permission('evaluations')
  );

-- 3) حفظ فريق كامل بشكل ذرّي (إنشاء أو تعديل) -------------------
CREATE OR REPLACE FUNCTION public.admin_save_internal_team(
  p_team_id BIGINT,
  p_name TEXT,
  p_description TEXT,
  p_lead_member_id BIGINT,
  p_member_ids BIGINT[]
)
RETURNS BIGINT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_name TEXT := pg_catalog.regexp_replace(pg_catalog.btrim(coalesce(p_name, '')), '\s+', ' ', 'g');
  v_description TEXT := pg_catalog.btrim(coalesce(p_description, ''));
  v_ids BIGINT[];
  v_missing BIGINT;
  v_team_id BIGINT;
BEGIN
  IF NOT public.has_admin_permission('members') THEN
    RAISE EXCEPTION 'PERMISSION_DENIED: إدارة الفرق محتاجة صلاحية قسم الأعضاء.';
  END IF;
  IF pg_catalog.char_length(v_name) < 1 OR pg_catalog.char_length(v_name) > 60 THEN
    RAISE EXCEPTION 'INVALID_TEAM_NAME: اسم الفريق لازم يكون من 1 لـ 60 حرف.';
  END IF;
  IF pg_catalog.char_length(v_description) > 300 THEN
    RAISE EXCEPTION 'INVALID_TEAM_DESCRIPTION: وصف الفريق أقصاه 300 حرف.';
  END IF;

  SELECT coalesce(pg_catalog.array_agg(DISTINCT x ORDER BY x), ARRAY[]::BIGINT[])
    INTO v_ids
  FROM pg_catalog.unnest(coalesce(p_member_ids, ARRAY[]::BIGINT[]) || ARRAY[p_lead_member_id]) AS x
  WHERE x IS NOT NULL;

  IF pg_catalog.cardinality(v_ids) > 2000 THEN
    RAISE EXCEPTION 'TOO_MANY_MEMBERS: عدد الأعضاء كبير جداً.';
  END IF;

  SELECT x INTO v_missing
  FROM pg_catalog.unnest(v_ids) AS x
  WHERE NOT EXISTS (SELECT 1 FROM public.members AS m WHERE m.id = x)
  LIMIT 1;
  IF v_missing IS NOT NULL THEN
    RAISE EXCEPTION 'MEMBER_NOT_FOUND: عضو مختار مش موجود (%).', v_missing;
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.internal_teams AS t
    WHERE pg_catalog.lower(t.name) = pg_catalog.lower(v_name)
      AND t.id IS DISTINCT FROM p_team_id
  ) THEN
    RAISE EXCEPTION 'TEAM_NAME_TAKEN: فيه فريق تاني بنفس الاسم.';
  END IF;

  IF p_team_id IS NULL THEN
    INSERT INTO public.internal_teams (name, description, created_by)
    VALUES (v_name, v_description, auth.uid())
    RETURNING id INTO v_team_id;
  ELSE
    UPDATE public.internal_teams AS t
    SET name = v_name,
        description = v_description,
        lead_member_id = NULL,
        updated_at = pg_catalog.now()
    WHERE t.id = p_team_id
    RETURNING t.id INTO v_team_id;
    IF v_team_id IS NULL THEN
      RAISE EXCEPTION 'TEAM_NOT_FOUND: الفريق ده مش موجود.';
    END IF;
    DELETE FROM public.internal_team_members AS tm
    WHERE tm.team_id = v_team_id
      AND NOT (tm.member_id = ANY (v_ids));
  END IF;

  INSERT INTO public.internal_team_members (team_id, member_id)
  SELECT v_team_id, x FROM pg_catalog.unnest(v_ids) AS x
  ON CONFLICT (team_id, member_id) DO NOTHING;

  IF p_lead_member_id IS NOT NULL THEN
    UPDATE public.internal_teams AS t
    SET lead_member_id = p_lead_member_id
    WHERE t.id = v_team_id;
  END IF;

  RETURN v_team_id;
EXCEPTION
  WHEN unique_violation THEN
    RAISE EXCEPTION 'TEAM_NAME_TAKEN: فيه فريق تاني بنفس الاسم.';
END;
$$;
REVOKE ALL ON FUNCTION public.admin_save_internal_team(BIGINT, TEXT, TEXT, BIGINT, BIGINT[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_save_internal_team(BIGINT, TEXT, TEXT, BIGINT, BIGINT[]) TO authenticated;

-- 4) تحديد فرق عضو واحد (من شاشة تعديل العضو) -------------------
CREATE OR REPLACE FUNCTION public.admin_set_member_internal_teams(
  p_member_id BIGINT,
  p_team_ids BIGINT[]
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_ids BIGINT[];
  v_missing BIGINT;
BEGIN
  IF NOT public.has_admin_permission('members') THEN
    RAISE EXCEPTION 'PERMISSION_DENIED: إدارة الفرق محتاجة صلاحية قسم الأعضاء.';
  END IF;
  IF p_member_id IS NULL OR NOT EXISTS (SELECT 1 FROM public.members AS m WHERE m.id = p_member_id) THEN
    RAISE EXCEPTION 'MEMBER_NOT_FOUND: العضو ده مش موجود.';
  END IF;

  SELECT coalesce(pg_catalog.array_agg(DISTINCT x), ARRAY[]::BIGINT[])
    INTO v_ids
  FROM pg_catalog.unnest(coalesce(p_team_ids, ARRAY[]::BIGINT[])) AS x
  WHERE x IS NOT NULL;

  SELECT x INTO v_missing
  FROM pg_catalog.unnest(v_ids) AS x
  WHERE NOT EXISTS (SELECT 1 FROM public.internal_teams AS t WHERE t.id = x)
  LIMIT 1;
  IF v_missing IS NOT NULL THEN
    RAISE EXCEPTION 'TEAM_NOT_FOUND: فريق مختار مش موجود (%).', v_missing;
  END IF;

  -- إزالة العضوية تفرّغ المسؤول تلقائياً عبر internal_teams_lead_is_member.
  DELETE FROM public.internal_team_members AS tm
  WHERE tm.member_id = p_member_id
    AND NOT (tm.team_id = ANY (v_ids));

  INSERT INTO public.internal_team_members (team_id, member_id)
  SELECT x, p_member_id FROM pg_catalog.unnest(v_ids) AS x
  ON CONFLICT (team_id, member_id) DO NOTHING;

  RETURN true;
END;
$$;
REVOKE ALL ON FUNCTION public.admin_set_member_internal_teams(BIGINT, BIGINT[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_set_member_internal_teams(BIGINT, BIGINT[]) TO authenticated;

-- 5) العضو يشوف فرقه من البوابة (برمز الجهاز) -------------------
CREATE OR REPLACE FUNCTION public.get_member_internal_teams(
  p_member_id BIGINT,
  p_device_token TEXT
)
RETURNS TABLE (
  team_id BIGINT,
  name TEXT,
  description TEXT,
  is_lead BOOLEAN,
  lead_name TEXT,
  member_count INT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  PERFORM public.assert_member_device(p_member_id, p_device_token);
  RETURN QUERY
  SELECT t.id,
         t.name,
         t.description,
         coalesce(t.lead_member_id = p_member_id, false),
         lead.full_name,
         (SELECT pg_catalog.count(*)::INT FROM public.internal_team_members AS c WHERE c.team_id = t.id)
  FROM public.internal_team_members AS tm
  JOIN public.internal_teams AS t ON t.id = tm.team_id
  LEFT JOIN public.members AS lead ON lead.id = t.lead_member_id
  WHERE tm.member_id = p_member_id
  ORDER BY pg_catalog.lower(t.name);
END;
$$;
REVOKE ALL ON FUNCTION public.get_member_internal_teams(BIGINT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_member_internal_teams(BIGINT, TEXT) TO anon, authenticated;

-- >>> backend/migrations/0026_team_targeting.sql <<<
-- ========================================================
-- 0026_team_targeting.sql
-- إسناد المهام وإرسال الإعلانات لفرق داخلية (0025).
--
-- التصميم (متوافق مع كل الكود القائم):
-- * المهام: عمود جديد tasks.target_team_ids يحفظ الفرق المستهدفة،
--   و assigned_to يفضل كما هو (قائمة أعضاء أو 'ALL') — فكل الدوال
--   الحالية (get_member_tasks / submit_task_status / الترتيب /
--   واتساب / المساعد) تشتغل من غير تعديل.
-- * الإعلانات: target_audience = {type:'specific', member_ids:[...], team_ids:[...]}
--   فالدوال الحالية (get_member_announcements / stats / details) تقرأ
--   member_ids كما هي.
-- * الخادم هو المرجع: Trigger يضيف أعضاء الفرق المختارة وقت الإنشاء
--   أو عند إضافة فريق جديد للاستهداف.
-- * مزامنة حيّة: عضو اتضاف لفريق ← تنزل له مهام الفريق المفتوحة
--   والإعلانات السارية. عضو اتشال من فريق ← تتشال منه مهام الفريق
--   اللي لسه ما اشتغلش عليها (pending بدون ملاحظة/رابط) وإعلانات
--   الفريق السارية — إلا لو لسه في فريق تاني مستهدف بنفس المهمة/الإعلان.
-- * مسح فريق لا يسحب أي مهمة أو إعلان من حد؛ بيتشال رقمه من الاستهداف بس.
-- الملف آمن لإعادة التشغيل.
-- ========================================================

-- 1) عمود الفرق المستهدفة على المهام ----------------------------
ALTER TABLE public.tasks
  ADD COLUMN IF NOT EXISTS target_team_ids BIGINT[] NOT NULL DEFAULT '{}'::BIGINT[];

CREATE INDEX IF NOT EXISTS tasks_target_team_ids_gin
  ON public.tasks USING gin (target_team_ids);

-- 2) دوال مساعدة داخلية (غير مكشوفة للعملاء) ----------------------
CREATE OR REPLACE FUNCTION public.internal_team_member_ids(p_team_ids BIGINT[])
RETURNS BIGINT[]
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT coalesce(pg_catalog.array_agg(DISTINCT tm.member_id ORDER BY tm.member_id), ARRAY[]::BIGINT[])
  FROM public.internal_team_members AS tm
  WHERE tm.team_id = ANY (coalesce(p_team_ids, ARRAY[]::BIGINT[]));
$$;
REVOKE ALL ON FUNCTION public.internal_team_member_ids(BIGINT[]) FROM PUBLIC, anon, authenticated;

-- أرقام فرق صالحة فقط، بدون تكرار ومرتبة
CREATE OR REPLACE FUNCTION public.normalize_internal_team_ids(p_team_ids BIGINT[])
RETURNS BIGINT[]
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT coalesce(pg_catalog.array_agg(DISTINCT x ORDER BY x), ARRAY[]::BIGINT[])
  FROM pg_catalog.unnest(coalesce(p_team_ids, ARRAY[]::BIGINT[])) AS x
  WHERE EXISTS (SELECT 1 FROM public.internal_teams AS t WHERE t.id = x);
$$;
REVOKE ALL ON FUNCTION public.normalize_internal_team_ids(BIGINT[]) FROM PUBLIC, anon, authenticated;

-- هل موعد المهمة لسه مفتوح؟ (تاريخ فقط = لآخر اليوم بتوقيت القاهرة)
CREATE OR REPLACE FUNCTION public.task_deadline_open(p_has_deadline BOOLEAN, p_deadline TEXT)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SET search_path = ''
AS $$
BEGIN
  IF NOT coalesce(p_has_deadline, false) OR coalesce(pg_catalog.btrim(p_deadline), '') = '' THEN
    RETURN true;
  END IF;
  IF p_deadline ~ '^\d{4}-\d{2}-\d{2}$' THEN
    RETURN ((p_deadline::DATE + 1)::TIMESTAMP AT TIME ZONE 'Africa/Cairo') > pg_catalog.now();
  END IF;
  RETURN p_deadline::TIMESTAMPTZ > pg_catalog.now();
EXCEPTION WHEN OTHERS THEN
  RETURN true;
END;
$$;
REVOKE ALL ON FUNCTION public.task_deadline_open(BOOLEAN, TEXT) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.jsonb_id_list_has(p_list JSONB, p_id BIGINT)
RETURNS BOOLEAN
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT pg_catalog.jsonb_typeof(p_list) = 'array'
     AND (p_list ? p_id::TEXT OR p_list @> pg_catalog.to_jsonb(p_id));
$$;
REVOKE ALL ON FUNCTION public.jsonb_id_list_has(JSONB, BIGINT) FROM PUBLIC, anon, authenticated;

-- 3) المهام: توسيع الفرق المستهدفة لأعضاء -------------------------
CREATE OR REPLACE FUNCTION public.tasks_apply_team_targets()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_ids BIGINT[];
  v_assigned JSONB;
  v_tracking JSONB;
  v_new_teams BIGINT[];
BEGIN
  NEW.target_team_ids := public.normalize_internal_team_ids(NEW.target_team_ids);

  -- "كل الفريق" تغطي الكل — مفيش داعي لفرق
  IF NEW.assigned_to = pg_catalog.to_jsonb('ALL'::TEXT) THEN
    NEW.target_team_ids := ARRAY[]::BIGINT[];
    RETURN NEW;
  END IF;
  IF pg_catalog.cardinality(NEW.target_team_ids) = 0 THEN
    RETURN NEW;
  END IF;

  -- عند التعديل: نوسّع الفرق الجديدة فقط (مسح فريق من الاستهداف لا يضيف حد)
  IF TG_OP = 'UPDATE' THEN
    SELECT coalesce(pg_catalog.array_agg(x), ARRAY[]::BIGINT[]) INTO v_new_teams
    FROM pg_catalog.unnest(NEW.target_team_ids) AS x
    WHERE NOT (x = ANY (coalesce(OLD.target_team_ids, ARRAY[]::BIGINT[])));
  ELSE
    v_new_teams := NEW.target_team_ids;
  END IF;
  IF pg_catalog.cardinality(v_new_teams) = 0 THEN
    RETURN NEW;
  END IF;

  v_ids := public.internal_team_member_ids(v_new_teams);
  v_assigned := CASE WHEN pg_catalog.jsonb_typeof(NEW.assigned_to) = 'array' THEN NEW.assigned_to ELSE '[]'::JSONB END;
  v_tracking := coalesce(NEW.tracking, '{}'::JSONB);

  SELECT coalesce(pg_catalog.jsonb_agg(s.id ORDER BY s.id::BIGINT), '[]'::JSONB)
    INTO NEW.assigned_to
  FROM (
    SELECT DISTINCT e.v AS id
    FROM pg_catalog.jsonb_array_elements_text(v_assigned) AS e(v)
    WHERE e.v ~ '^\d+$'
    UNION
    SELECT x::TEXT FROM pg_catalog.unnest(v_ids) AS x
  ) AS s;

  SELECT v_tracking || coalesce(pg_catalog.jsonb_object_agg(
           x::TEXT,
           pg_catalog.jsonb_build_object('status', 'pending', 'updated_at', pg_catalog.now(), 'note', '', 'submission_url', '')
         ), '{}'::JSONB)
    INTO NEW.tracking
  FROM pg_catalog.unnest(v_ids) AS x
  WHERE NOT (v_tracking ? x::TEXT);

  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.tasks_apply_team_targets() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_tasks_apply_team_targets ON public.tasks;
CREATE TRIGGER trg_tasks_apply_team_targets
  BEFORE INSERT OR UPDATE OF target_team_ids, assigned_to ON public.tasks
  FOR EACH ROW EXECUTE FUNCTION public.tasks_apply_team_targets();

-- 4) الإعلانات: توسيع team_ids داخل target_audience ----------------
CREATE OR REPLACE FUNCTION public.announcements_apply_team_targets()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_raw BIGINT[];
  v_teams BIGINT[];
  v_old_teams BIGINT[] := ARRAY[]::BIGINT[];
  v_new_teams BIGINT[];
  v_member_ids JSONB;
BEGIN
  IF NEW.target_audience IS NULL OR pg_catalog.jsonb_typeof(NEW.target_audience) <> 'object' THEN
    RETURN NEW;
  END IF;
  IF coalesce(NEW.target_audience ->> 'type', '') <> 'specific' THEN
    NEW.target_audience := NEW.target_audience - 'team_ids';
    RETURN NEW;
  END IF;
  IF NOT (NEW.target_audience ? 'team_ids') THEN
    RETURN NEW;
  END IF;

  SELECT coalesce(pg_catalog.array_agg(e.v::BIGINT), ARRAY[]::BIGINT[]) INTO v_raw
  FROM pg_catalog.jsonb_array_elements_text(
    CASE WHEN pg_catalog.jsonb_typeof(NEW.target_audience -> 'team_ids') = 'array'
         THEN NEW.target_audience -> 'team_ids' ELSE '[]'::JSONB END
  ) AS e(v)
  WHERE e.v ~ '^\d{1,18}$';
  v_teams := public.normalize_internal_team_ids(v_raw);

  IF TG_OP = 'UPDATE' AND pg_catalog.jsonb_typeof(OLD.target_audience -> 'team_ids') = 'array' THEN
    SELECT coalesce(pg_catalog.array_agg(e.v::BIGINT), ARRAY[]::BIGINT[]) INTO v_old_teams
    FROM pg_catalog.jsonb_array_elements_text(OLD.target_audience -> 'team_ids') AS e(v)
    WHERE e.v ~ '^\d{1,18}$';
  END IF;
  SELECT coalesce(pg_catalog.array_agg(x), ARRAY[]::BIGINT[]) INTO v_new_teams
  FROM pg_catalog.unnest(v_teams) AS x
  WHERE NOT (x = ANY (v_old_teams));

  SELECT coalesce(pg_catalog.jsonb_agg(s.id ORDER BY s.id), '[]'::JSONB) INTO v_member_ids
  FROM (
    SELECT DISTINCT e.v::BIGINT AS id
    FROM pg_catalog.jsonb_array_elements_text(
      CASE WHEN pg_catalog.jsonb_typeof(NEW.target_audience -> 'member_ids') = 'array'
           THEN NEW.target_audience -> 'member_ids' ELSE '[]'::JSONB END
    ) AS e(v)
    WHERE e.v ~ '^\d{1,18}$'
    UNION
    SELECT x FROM pg_catalog.unnest(public.internal_team_member_ids(v_new_teams)) AS x
  ) AS s;

  NEW.target_audience := NEW.target_audience
    || pg_catalog.jsonb_build_object('member_ids', v_member_ids, 'team_ids', pg_catalog.to_jsonb(v_teams));
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.announcements_apply_team_targets() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_announcements_apply_team_targets ON public.announcements;
CREATE TRIGGER trg_announcements_apply_team_targets
  BEFORE INSERT OR UPDATE OF target_audience ON public.announcements
  FOR EACH ROW EXECUTE FUNCTION public.announcements_apply_team_targets();

-- 5) مزامنة حيّة مع عضوية الفرق -----------------------------------
CREATE OR REPLACE FUNCTION public.internal_team_member_added_sync()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_mid TEXT := NEW.member_id::TEXT;
BEGIN
  UPDATE public.tasks AS t
  SET assigned_to = CASE
        WHEN pg_catalog.jsonb_typeof(t.assigned_to) = 'array' THEN t.assigned_to || pg_catalog.to_jsonb(v_mid)
        ELSE pg_catalog.jsonb_build_array(v_mid)
      END,
      tracking = CASE
        WHEN coalesce(t.tracking, '{}'::JSONB) ? v_mid THEN t.tracking
        ELSE coalesce(t.tracking, '{}'::JSONB) || pg_catalog.jsonb_build_object(
          v_mid,
          pg_catalog.jsonb_build_object('status', 'pending', 'updated_at', pg_catalog.now(), 'note', '', 'submission_url', ''))
      END
  WHERE NEW.team_id = ANY (t.target_team_ids)
    AND t.assigned_to IS DISTINCT FROM pg_catalog.to_jsonb('ALL'::TEXT)
    AND NOT public.jsonb_id_list_has(coalesce(t.assigned_to, '[]'::JSONB), NEW.member_id)
    AND public.task_deadline_open(t.has_deadline, t.deadline_date);

  UPDATE public.announcements AS a
  SET target_audience = a.target_audience || pg_catalog.jsonb_build_object(
        'member_ids',
        CASE WHEN pg_catalog.jsonb_typeof(a.target_audience -> 'member_ids') = 'array'
             THEN a.target_audience -> 'member_ids' ELSE '[]'::JSONB END || pg_catalog.to_jsonb(NEW.member_id))
  WHERE a.target_audience ->> 'type' = 'specific'
    AND pg_catalog.jsonb_typeof(a.target_audience -> 'team_ids') = 'array'
    AND public.jsonb_id_list_has(a.target_audience -> 'team_ids', NEW.team_id)
    AND NOT public.jsonb_id_list_has(coalesce(a.target_audience -> 'member_ids', '[]'::JSONB), NEW.member_id)
    AND a.is_active
    AND (a.expires_at IS NULL OR a.expires_at > pg_catalog.now());

  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.internal_team_member_added_sync() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.internal_team_member_removed_sync()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_mid TEXT := OLD.member_id::TEXT;
BEGIN
  -- مسح الفريق نفسه أو مسح العضو (Cascade): لا نسحب أي تكليف
  IF NOT EXISTS (SELECT 1 FROM public.internal_teams AS t WHERE t.id = OLD.team_id)
     OR NOT EXISTS (SELECT 1 FROM public.members AS m WHERE m.id = OLD.member_id) THEN
    RETURN NULL;
  END IF;

  UPDATE public.tasks AS t
  SET assigned_to = (
        SELECT coalesce(pg_catalog.jsonb_agg(e.v), '[]'::JSONB)
        FROM pg_catalog.jsonb_array_elements(t.assigned_to) AS e(v)
        WHERE e.v IS DISTINCT FROM pg_catalog.to_jsonb(v_mid)
          AND e.v IS DISTINCT FROM pg_catalog.to_jsonb(OLD.member_id)
      ),
      tracking = coalesce(t.tracking, '{}'::JSONB) - v_mid
  WHERE OLD.team_id = ANY (t.target_team_ids)
    AND pg_catalog.jsonb_typeof(t.assigned_to) = 'array'
    AND public.jsonb_id_list_has(t.assigned_to, OLD.member_id)
    AND public.task_deadline_open(t.has_deadline, t.deadline_date)
    -- لسه ما اشتغلش عليها
    AND coalesce(t.tracking -> v_mid ->> 'status', 'pending') = 'pending'
    AND coalesce(t.tracking -> v_mid ->> 'note', '') = ''
    AND coalesce(t.tracking -> v_mid ->> 'submission_url', '') = ''
    -- ومش في فريق تاني مستهدف بنفس المهمة
    AND NOT EXISTS (
      SELECT 1 FROM public.internal_team_members AS tm
      WHERE tm.member_id = OLD.member_id
        AND tm.team_id <> OLD.team_id
        AND tm.team_id = ANY (t.target_team_ids)
    );

  UPDATE public.announcements AS a
  SET target_audience = a.target_audience || pg_catalog.jsonb_build_object(
        'member_ids', (
          SELECT coalesce(pg_catalog.jsonb_agg(e.v), '[]'::JSONB)
          FROM pg_catalog.jsonb_array_elements(a.target_audience -> 'member_ids') AS e(v)
          WHERE e.v IS DISTINCT FROM pg_catalog.to_jsonb(OLD.member_id)
            AND e.v IS DISTINCT FROM pg_catalog.to_jsonb(v_mid)
        ))
  WHERE a.target_audience ->> 'type' = 'specific'
    AND pg_catalog.jsonb_typeof(a.target_audience -> 'team_ids') = 'array'
    AND pg_catalog.jsonb_typeof(a.target_audience -> 'member_ids') = 'array'
    AND public.jsonb_id_list_has(a.target_audience -> 'team_ids', OLD.team_id)
    AND public.jsonb_id_list_has(a.target_audience -> 'member_ids', OLD.member_id)
    AND a.is_active
    AND (a.expires_at IS NULL OR a.expires_at > pg_catalog.now())
    AND NOT EXISTS (
      SELECT 1 FROM public.internal_team_members AS tm
      WHERE tm.member_id = OLD.member_id
        AND tm.team_id <> OLD.team_id
        AND public.jsonb_id_list_has(a.target_audience -> 'team_ids', tm.team_id)
    );

  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.internal_team_member_removed_sync() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_internal_team_member_added_sync ON public.internal_team_members;
CREATE TRIGGER trg_internal_team_member_added_sync
  AFTER INSERT ON public.internal_team_members
  FOR EACH ROW EXECUTE FUNCTION public.internal_team_member_added_sync();

DROP TRIGGER IF EXISTS trg_internal_team_member_removed_sync ON public.internal_team_members;
CREATE TRIGGER trg_internal_team_member_removed_sync
  AFTER DELETE ON public.internal_team_members
  FOR EACH ROW EXECUTE FUNCTION public.internal_team_member_removed_sync();

-- 6) مسح فريق: يتشال رقمه من الاستهداف فقط ------------------------
CREATE OR REPLACE FUNCTION public.internal_team_deleted_cleanup()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  UPDATE public.tasks AS t
  SET target_team_ids = pg_catalog.array_remove(t.target_team_ids, OLD.id)
  WHERE OLD.id = ANY (t.target_team_ids);

  UPDATE public.announcements AS a
  SET target_audience = a.target_audience || pg_catalog.jsonb_build_object(
        'team_ids', (
          SELECT coalesce(pg_catalog.jsonb_agg(e.v), '[]'::JSONB)
          FROM pg_catalog.jsonb_array_elements(a.target_audience -> 'team_ids') AS e(v)
          WHERE e.v IS DISTINCT FROM pg_catalog.to_jsonb(OLD.id)
            AND e.v IS DISTINCT FROM pg_catalog.to_jsonb(OLD.id::TEXT)
        ))
  WHERE pg_catalog.jsonb_typeof(a.target_audience -> 'team_ids') = 'array'
    AND public.jsonb_id_list_has(a.target_audience -> 'team_ids', OLD.id);
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.internal_team_deleted_cleanup() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_internal_team_deleted_cleanup ON public.internal_teams;
CREATE TRIGGER trg_internal_team_deleted_cleanup
  AFTER DELETE ON public.internal_teams
  FOR EACH ROW EXECUTE FUNCTION public.internal_team_deleted_cleanup();

-- 7) بوابة العضو: أسماء فرق المهمة اللي العضو فيها -----------------
CREATE OR REPLACE FUNCTION public.get_member_tasks(p_member_id BIGINT, p_device_token TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_tasks JSONB;
BEGIN
  PERFORM public.assert_member_device(p_member_id, p_device_token);

  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'id', t.id,
      'created_at', t.created_at,
      'title', t.title,
      'description', t.description,
      'has_deadline', t.has_deadline,
      'deadline_date', t.deadline_date,
      'assigned_to', jsonb_build_array(p_member_id::TEXT),
      'tracking', CASE
        WHEN COALESCE(t.tracking, '{}'::jsonb) ? p_member_id::TEXT
        THEN jsonb_build_object(p_member_id::TEXT, t.tracking -> p_member_id::TEXT)
        ELSE '{}'::jsonb
      END,
      'bonus_points', COALESCE(t.bonus_points, 0),
      'team_names', COALESCE((
        SELECT jsonb_agg(it.name ORDER BY lower(it.name))
        FROM public.internal_teams AS it
        JOIN public.internal_team_members AS itm
          ON itm.team_id = it.id AND itm.member_id = p_member_id
        WHERE it.id = ANY (COALESCE(t.target_team_ids, ARRAY[]::BIGINT[]))
      ), '[]'::jsonb)
    ) ORDER BY t.created_at DESC, t.id DESC
  ), '[]'::jsonb)
  INTO v_tasks
  FROM public.tasks AS t
  WHERE t.assigned_to = pg_catalog.to_jsonb('ALL'::TEXT)
    OR CASE
      WHEN jsonb_typeof(t.assigned_to) = 'array' THEN EXISTS (
        SELECT 1
        FROM jsonb_array_elements_text(t.assigned_to) AS assigned(member_id)
        WHERE assigned.member_id = p_member_id::TEXT
      )
      ELSE false
    END;

  RETURN v_tasks;
END;
$$;
REVOKE ALL ON FUNCTION public.get_member_tasks(BIGINT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_member_tasks(BIGINT, TEXT) TO anon, authenticated;

-- >>> backend/migrations/0027_message_templates.sql <<<
-- 0027 — قوالب رسائل واتساب القابلة للتعديل
-- • القالب الأساسي لرسالة المهمة ورسالة الإعلان بيتعدّل من «إعدادات المنصة» (أو من شاشة الإرسال: «احفظه كقالب أساسي»).
-- • النص الفاضي '' معناه «استخدم القالب الأساسي المدمج في النظام» (نفس الصياغة القديمة + تفاصيل المهمة).
-- • خدمة واتساب بتقرا القالب بتوكن المسؤول نفسه، وبتملأ المتغيرات ({الاسم}، {تفاصيل_المهمة}…) لكل عضو.
--
-- الأمان:
--   • الجدول مقفول تمامًا أمام anon/authenticated؛ الوصول من الـ RPC بس.
--   • القراءة لأي مسؤول (is_admin) — مش عامة زي get_platform_settings.
--   • التعديل لمن عنده صلاحية واتساب (المالك دايمًا عنده) بقائمة مفاتيح بيضاء وحد أقصى 2000 حرف.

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

-- >>> backend/migrations/0028_member_self_profile.sql <<<
-- 0028 — ملف العضو الذاتي الآمن
-- الوصول والتعديل مربوطان بجلسة الجهاز، ولا يعيدان أو يكتبان حقول الإدارة.

CREATE OR REPLACE FUNCTION public.get_member_self_profile(
  p_member_id BIGINT,
  p_device_token TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_profile JSONB;
  v_custom_definitions JSONB;
BEGIN
  PERFORM public.assert_member_device(p_member_id, p_device_token);

  SELECT pg_catalog.jsonb_build_object(
    'id', m.id,
    'email', m.email,
    'full_name', m.full_name,
    'phone', m.phone,
    'residence', m.residence,
    'work_conditions', m.work_conditions,
    'bio', m.bio,
    'device', m.device,
    'gender', m.gender,
    'can_go_alexandria', m.can_go_alexandria,
    'custom_fields', COALESCE(m.custom_fields, '{}'::jsonb)
  )
  INTO v_profile
  FROM public.members AS m
  WHERE m.id = p_member_id;

  IF v_profile IS NULL THEN
    RAISE EXCEPTION 'MEMBER_NOT_FOUND: العضو غير موجود في قاعدة البيانات.';
  END IF;

  -- لا نرسل تعريفات الحقول غير النشطة. القيم القديمة داخل profile.custom_fields
  -- تبقى محفوظة حتى لا تحذفها عملية تعديل جزئي لاحقة.
  SELECT COALESCE(
    pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'id', f.id,
        'label', f.label,
        'field_type', f.field_type,
        'options', f.options,
        'placeholder', f.placeholder,
        'show_in_card', f.show_in_card,
        'is_required', f.is_required,
        'sort_order', f.sort_order
      ) ORDER BY f.sort_order, f.id
    ),
    '[]'::jsonb
  )
  INTO v_custom_definitions
  FROM public.member_custom_fields AS f
  WHERE f.is_active;

  RETURN pg_catalog.jsonb_build_object(
    'profile', v_profile,
    'custom_fields', v_custom_definitions
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_member_self_profile(BIGINT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_member_self_profile(BIGINT, TEXT) TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.update_member_self_profile(
  p_member_id BIGINT,
  p_device_token TEXT,
  p_patch JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_member public.members%ROWTYPE;
  v_profile JSONB;
  v_key TEXT;
  v_value JSONB;
  v_patch_custom JSONB;
  v_custom JSONB;
  v_field RECORD;
  v_field_id BIGINT;
  v_text TEXT;
  v_phone_digits TEXT;
  v_date DATE;
  v_valid BOOLEAN;
  v_object_count BIGINT;
  v_profile_keys CONSTANT TEXT[] := ARRAY[
    'full_name', 'phone', 'residence', 'work_conditions', 'bio',
    'device', 'gender', 'can_go_alexandria', 'custom_fields'
  ];
BEGIN
  PERFORM public.assert_member_device(p_member_id, p_device_token);

  IF p_patch IS NULL OR pg_catalog.jsonb_typeof(p_patch) <> 'object' THEN
    RAISE EXCEPTION 'INVALID_PROFILE_PATCH: التعديل لازم يكون كائن JSON.';
  END IF;
  SELECT count(*) INTO v_object_count FROM pg_catalog.jsonb_object_keys(p_patch);
  IF v_object_count > 20 OR pg_catalog.octet_length(p_patch::text) > 65536 THEN
    RAISE EXCEPTION 'INVALID_PROFILE_PATCH: بيانات التعديل أكبر من الحد المسموح.';
  END IF;

  -- القفل قبل القراءة والتحديث الجزئي يمنع الكتابة فوق تعديل إداري متزامن.
  SELECT m.* INTO v_member
  FROM public.members AS m
  WHERE m.id = p_member_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'MEMBER_NOT_FOUND: العضو غير موجود في قاعدة البيانات.';
  END IF;

  -- تحقق من مفاتيح الملف الأساسي؛ البريد وكل الحقول الإدارية للقراءة فقط.
  FOR v_key IN SELECT pg_catalog.jsonb_object_keys(p_patch) LOOP
    IF v_key = 'email' THEN
      RAISE EXCEPTION 'READ_ONLY_PROFILE_FIELD: البريد الإلكتروني للقراءة فقط.';
    END IF;
    IF NOT (v_key = ANY (v_profile_keys)) THEN
      RAISE EXCEPTION 'INVALID_PROFILE_KEY: الحقل % غير مسموح بتعديله.', v_key;
    END IF;
  END LOOP;

  IF p_patch ? 'full_name' THEN
    v_value := p_patch -> 'full_name';
    IF pg_catalog.jsonb_typeof(v_value) <> 'string' THEN
      RAISE EXCEPTION 'INVALID_PROFILE_VALUE: الاسم لازم يكون نصاً.';
    END IF;
    v_text := pg_catalog.btrim(v_value #>> '{}');
    IF pg_catalog.char_length(v_text) < 3 OR pg_catalog.char_length(v_text) > 120 THEN
      RAISE EXCEPTION 'INVALID_NAME: الاسم لازم يكون من 3 إلى 120 حرفاً.';
    END IF;
  END IF;

  IF p_patch ? 'phone' THEN
    v_value := p_patch -> 'phone';
    IF v_value = 'null'::jsonb THEN
      v_phone_digits := NULL;
    ELSIF pg_catalog.jsonb_typeof(v_value) <> 'string' THEN
      RAISE EXCEPTION 'INVALID_PHONE: رقم الهاتف لازم يكون نصاً.';
    ELSE
      v_text := pg_catalog.btrim(v_value #>> '{}');
      IF v_text = '' THEN
        v_phone_digits := NULL;
      ELSE
        IF v_text !~ '^[0-9+(). -]+$' OR pg_catalog.char_length(v_text) > 32 THEN
          RAISE EXCEPTION 'INVALID_PHONE: اكتب رقم هاتف مصري صحيحاً أو اتركه فارغاً.';
        END IF;
        v_phone_digits := pg_catalog.regexp_replace(v_text, '[^0-9]', '', 'g');
        IF v_phone_digits LIKE '00%' THEN
          v_phone_digits := pg_catalog.substr(v_phone_digits, 3);
        END IF;
        IF v_phone_digits ~ '^01[0125][0-9]{8}$' THEN
          v_phone_digits := '20' || pg_catalog.substr(v_phone_digits, 2);
        ELSIF v_phone_digits !~ '^20(10|11|12|15)[0-9]{8}$' THEN
          RAISE EXCEPTION 'INVALID_PHONE: اكتب رقم هاتف مصري صحيحاً أو اتركه فارغاً.';
        END IF;
      END IF;
    END IF;
  END IF;

  IF p_patch ? 'residence' THEN
    v_value := p_patch -> 'residence';
    IF v_value <> 'null'::jsonb AND pg_catalog.jsonb_typeof(v_value) <> 'string' THEN
      RAISE EXCEPTION 'INVALID_PROFILE_VALUE: محل الإقامة لازم يكون نصاً.';
    END IF;
    IF v_value <> 'null'::jsonb AND pg_catalog.char_length(pg_catalog.btrim(v_value #>> '{}')) > 200 THEN
      RAISE EXCEPTION 'INVALID_PROFILE_VALUE: محل الإقامة أطول من الحد المسموح.';
    END IF;
  END IF;

  IF p_patch ? 'work_conditions' THEN
    v_value := p_patch -> 'work_conditions';
    IF v_value <> 'null'::jsonb AND pg_catalog.jsonb_typeof(v_value) <> 'string' THEN
      RAISE EXCEPTION 'INVALID_PROFILE_VALUE: ظروف العمل أو الدراسة لازم تكون نصاً.';
    END IF;
    IF v_value <> 'null'::jsonb AND pg_catalog.char_length(pg_catalog.btrim(v_value #>> '{}')) > 500 THEN
      RAISE EXCEPTION 'INVALID_PROFILE_VALUE: ظروف العمل أو الدراسة أطول من الحد المسموح.';
    END IF;
  END IF;

  IF p_patch ? 'bio' THEN
    v_value := p_patch -> 'bio';
    IF v_value <> 'null'::jsonb AND pg_catalog.jsonb_typeof(v_value) <> 'string' THEN
      RAISE EXCEPTION 'INVALID_PROFILE_VALUE: النبذة لازم تكون نصاً.';
    END IF;
    IF v_value <> 'null'::jsonb AND pg_catalog.char_length(pg_catalog.btrim(v_value #>> '{}')) > 2000 THEN
      RAISE EXCEPTION 'INVALID_PROFILE_VALUE: النبذة أطول من الحد المسموح.';
    END IF;
  END IF;

  IF p_patch ? 'device' THEN
    v_value := p_patch -> 'device';
    IF v_value <> 'null'::jsonb AND pg_catalog.jsonb_typeof(v_value) <> 'string' THEN
      RAISE EXCEPTION 'INVALID_PROFILE_VALUE: الأجهزة لازم تكون نصاً.';
    END IF;
    IF v_value <> 'null'::jsonb AND pg_catalog.char_length(pg_catalog.btrim(v_value #>> '{}')) > 120 THEN
      RAISE EXCEPTION 'INVALID_PROFILE_VALUE: الأجهزة أطول من الحد المسموح.';
    END IF;
  END IF;

  IF p_patch ? 'gender' THEN
    v_value := p_patch -> 'gender';
    IF v_value <> 'null'::jsonb AND pg_catalog.jsonb_typeof(v_value) <> 'string' THEN
      RAISE EXCEPTION 'INVALID_PROFILE_VALUE: النوع لازم يكون نصاً.';
    END IF;
    IF v_value <> 'null'::jsonb AND pg_catalog.char_length(pg_catalog.btrim(v_value #>> '{}')) > 40 THEN
      RAISE EXCEPTION 'INVALID_PROFILE_VALUE: النوع أطول من الحد المسموح.';
    END IF;
  END IF;

  IF p_patch ? 'can_go_alexandria'
     AND pg_catalog.jsonb_typeof(p_patch -> 'can_go_alexandria') <> 'boolean' THEN
    RAISE EXCEPTION 'INVALID_PROFILE_VALUE: الجاهزية لازم تكون true أو false.';
  END IF;

  IF p_patch ? 'custom_fields' THEN
    v_patch_custom := p_patch -> 'custom_fields';
    IF pg_catalog.jsonb_typeof(v_patch_custom) <> 'object' THEN
      RAISE EXCEPTION 'INVALID_CUSTOM_FIELDS: الحقول المخصصة لازم تكون كائن JSON.';
    END IF;
    SELECT count(*) INTO v_object_count FROM pg_catalog.jsonb_object_keys(v_patch_custom);
    IF v_object_count > 100 OR pg_catalog.octet_length(v_patch_custom::text) > 65536 THEN
      RAISE EXCEPTION 'INVALID_CUSTOM_FIELDS: بيانات الحقول المخصصة أكبر من الحد المسموح.';
    END IF;

    -- كل مفتاح هنا قيمة معدّلة فقط؛ المفاتيح القديمة (حتى غير النشطة) لا تُحذف.
    FOR v_key IN SELECT pg_catalog.jsonb_object_keys(v_patch_custom) LOOP
      BEGIN
        v_field_id := v_key::BIGINT;
      EXCEPTION WHEN OTHERS THEN
        RAISE EXCEPTION 'UNKNOWN_CUSTOM_FIELD: الحقل المخصص % غير متاح.', v_key;
      END;
      SELECT f.id, f.label, f.field_type, f.options, f.is_required
      INTO v_field
      FROM public.member_custom_fields AS f
      WHERE f.id = v_field_id AND f.is_active;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'UNKNOWN_CUSTOM_FIELD: الحقل المخصص % غير متاح.', v_key;
      END IF;

      v_value := v_patch_custom -> v_key;
      IF v_field.is_required AND (
        v_value IS NULL OR v_value = 'null'::jsonb
        OR (pg_catalog.jsonb_typeof(v_value) = 'string' AND pg_catalog.btrim(v_value #>> '{}') = '')
        OR v_value = '[]'::jsonb
      ) THEN
        RAISE EXCEPTION 'REQUIRED_CUSTOM_FIELD: الحقل المخصص «%» مطلوب.', v_field.label;
      END IF;
      IF v_value IS NULL OR v_value = 'null'::jsonb THEN
        CONTINUE;
      END IF;

      v_valid := true;
      IF v_field.field_type = 'short_text' THEN
        v_valid := pg_catalog.jsonb_typeof(v_value) = 'string'
          AND pg_catalog.char_length(v_value #>> '{}') <= 500;
      ELSIF v_field.field_type = 'long_text' THEN
        v_valid := pg_catalog.jsonb_typeof(v_value) = 'string'
          AND pg_catalog.char_length(v_value #>> '{}') <= 10000;
      ELSIF v_field.field_type = 'number' THEN
        v_valid := pg_catalog.jsonb_typeof(v_value) = 'number';
      ELSIF v_field.field_type = 'yes_no' THEN
        v_valid := pg_catalog.jsonb_typeof(v_value) = 'boolean';
      ELSIF v_field.field_type = 'select' THEN
        v_valid := pg_catalog.jsonb_typeof(v_value) = 'string'
          AND v_field.options ? (v_value #>> '{}');
      ELSIF v_field.field_type = 'date' THEN
        v_valid := false;
        IF pg_catalog.jsonb_typeof(v_value) = 'string'
           AND v_value #>> '{}' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN
          BEGIN
            v_date := (v_value #>> '{}')::DATE;
            v_valid := pg_catalog.to_char(v_date, 'YYYY-MM-DD') = (v_value #>> '{}');
          EXCEPTION WHEN OTHERS THEN
            v_valid := false;
          END;
        END IF;
      ELSE
        v_valid := false;
      END IF;

      IF NOT v_valid THEN
        RAISE EXCEPTION 'INVALID_CUSTOM_FIELD_VALUE: قيمة الحقل «%» غير صالحة.', v_field.label;
      END IF;
    END LOOP;
    v_custom := COALESCE(v_member.custom_fields, '{}'::jsonb) || v_patch_custom;
  ELSE
    v_custom := v_member.custom_fields;
  END IF;

  UPDATE public.members AS m
  SET full_name = CASE
        WHEN p_patch ? 'full_name' THEN pg_catalog.btrim(p_patch ->> 'full_name')
        ELSE m.full_name
      END,
      phone = CASE
        WHEN p_patch ? 'phone' THEN v_phone_digits
        ELSE m.phone
      END,
      residence = CASE
        WHEN p_patch ? 'residence' THEN NULLIF(pg_catalog.btrim(p_patch ->> 'residence'), '')
        ELSE m.residence
      END,
      work_conditions = CASE
        WHEN p_patch ? 'work_conditions' THEN NULLIF(pg_catalog.btrim(p_patch ->> 'work_conditions'), '')
        ELSE m.work_conditions
      END,
      bio = CASE
        WHEN p_patch ? 'bio' THEN NULLIF(pg_catalog.btrim(p_patch ->> 'bio'), '')
        ELSE m.bio
      END,
      device = CASE
        WHEN p_patch ? 'device' THEN NULLIF(pg_catalog.btrim(p_patch ->> 'device'), '')
        ELSE m.device
      END,
      gender = CASE
        WHEN p_patch ? 'gender' THEN NULLIF(pg_catalog.btrim(p_patch ->> 'gender'), '')
        ELSE m.gender
      END,
      can_go_alexandria = CASE
        WHEN p_patch ? 'can_go_alexandria' THEN (p_patch ->> 'can_go_alexandria')::BOOLEAN
        ELSE m.can_go_alexandria
      END,
      custom_fields = v_custom
  WHERE m.id = p_member_id;

  SELECT pg_catalog.jsonb_build_object(
    'id', m.id,
    'email', m.email,
    'full_name', m.full_name,
    'phone', m.phone,
    'residence', m.residence,
    'work_conditions', m.work_conditions,
    'bio', m.bio,
    'device', m.device,
    'gender', m.gender,
    'can_go_alexandria', m.can_go_alexandria,
    'custom_fields', COALESCE(m.custom_fields, '{}'::jsonb)
  )
  INTO v_profile
  FROM public.members AS m
  WHERE m.id = p_member_id;

  RETURN v_profile;
END;
$$;

REVOKE ALL ON FUNCTION public.update_member_self_profile(BIGINT, TEXT, JSONB) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.update_member_self_profile(BIGINT, TEXT, JSONB) TO anon, authenticated;

-- >>> backend/migrations/0029_whatsapp_delivery_and_reminders.sql <<<
-- 0029 — سجل إرسال واتساب، إعادة المحاولة للفاشلين، مرفقات الوسائط، وإعدادات التذكيرات التلقائية
-- • whatsapp_campaigns + whatsapp_delivery_items: توثيق كل حملة إرسال (مهام/إعلانات/مجموعات/تذكيرات)
--   وحالة كل مستلم مع إمكانية إعادة إرسال الفاشلين فقط بدون تكرار للناجحين.
-- • reminder_settings + task_reminder_logs: ضبط التذكيرات المجدولة قبل الموعد النهائي ومنع التكرار نهائياً.
-- • storage bucket 'whatsapp-media' (خاص، <= 10MB، صور ومستندات) لإرفاق الملفات عبر الجسر.
--
-- الأمان:
--   • جميع الجداول مقفولة (REVOKE ALL من PUBLIC/anon/authenticated)؛ الوصول عبر RPCs بصلاحية whatsapp أو service_role.
--   • دوال التحديث تتحقق من صلاحية whatsapp (أو service_role للمجدول الخلفي).

-- ============================================================================
-- 1. سجل حملات الإرسال وتفاصيل كل مستلم
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.whatsapp_campaigns (
  id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('task', 'announcement', 'reminder', 'group', 'certificate')),
  source_task_id BIGINT REFERENCES public.tasks(id) ON DELETE SET NULL,
  source_announcement_id BIGINT REFERENCES public.announcements(id) ON DELETE SET NULL,
  title TEXT NOT NULL DEFAULT '',
  template_source TEXT NOT NULL DEFAULT 'default' CHECK (template_source IN ('custom', 'saved', 'default')),
  template_body TEXT NOT NULL DEFAULT '',
  media_path TEXT,
  media_mime TEXT,
  media_filename TEXT,
  target_type TEXT NOT NULL DEFAULT 'members' CHECK (target_type IN ('members', 'group', 'mixed')),
  total_count INT NOT NULL DEFAULT 0 CHECK (total_count >= 0),
  sent_count INT NOT NULL DEFAULT 0 CHECK (sent_count >= 0),
  failed_count INT NOT NULL DEFAULT 0 CHECK (failed_count >= 0),
  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'running', 'completed', 'partial', 'failed')),
  simulated BOOLEAN NOT NULL DEFAULT false,
  created_by UUID,
  created_by_email TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  completed_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_whatsapp_campaigns_created_at
  ON public.whatsapp_campaigns (created_at DESC);

CREATE TABLE IF NOT EXISTS public.whatsapp_delivery_items (
  id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  campaign_id BIGINT NOT NULL REFERENCES public.whatsapp_campaigns(id) ON DELETE CASCADE,
  member_id BIGINT REFERENCES public.members(id) ON DELETE SET NULL,
  recipient_type TEXT NOT NULL DEFAULT 'member' CHECK (recipient_type IN ('member', 'group')),
  recipient_name TEXT NOT NULL,
  recipient_jid TEXT NOT NULL DEFAULT '',
  recipient_phone_masked TEXT,
  rendered_message TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'sent', 'failed')),
  error_message TEXT,
  attempts INT NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  sent_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_whatsapp_delivery_items_campaign_status
  ON public.whatsapp_delivery_items (campaign_id, status);

ALTER TABLE public.whatsapp_campaigns ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.whatsapp_delivery_items ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.whatsapp_campaigns FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.whatsapp_delivery_items FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.whatsapp_campaigns TO service_role;
GRANT ALL ON TABLE public.whatsapp_delivery_items TO service_role;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO service_role;

-- ============================================================================
-- 2. إعدادات وسجل التذكيرات التلقائية قبل الموعد النهائي
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.reminder_settings (
  id SMALLINT PRIMARY KEY CHECK (id = 1),
  enabled BOOLEAN NOT NULL DEFAULT false,
  hours_before INT[] NOT NULL DEFAULT ARRAY[24, 3],
  send_whatsapp BOOLEAN NOT NULL DEFAULT true,
  send_push BOOLEAN NOT NULL DEFAULT true,
  quiet_hours_start SMALLINT NOT NULL DEFAULT 23 CHECK (quiet_hours_start BETWEEN 0 AND 23),
  quiet_hours_end SMALLINT NOT NULL DEFAULT 8 CHECK (quiet_hours_end BETWEEN 0 AND 23),
  reminder_template TEXT NOT NULL DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by TEXT,
  CONSTRAINT reminder_settings_template_len CHECK (char_length(reminder_template) <= 2000)
);

INSERT INTO public.reminder_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.task_reminder_logs (
  id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  task_id BIGINT NOT NULL REFERENCES public.tasks(id) ON DELETE CASCADE,
  member_id BIGINT NOT NULL REFERENCES public.members(id) ON DELETE CASCADE,
  window_hours INT NOT NULL CHECK (window_hours > 0),
  channel TEXT NOT NULL CHECK (channel IN ('whatsapp', 'push')),
  sent_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT task_reminder_logs_unique UNIQUE (task_id, member_id, window_hours, channel)
);

CREATE INDEX IF NOT EXISTS idx_task_reminder_logs_task
  ON public.task_reminder_logs (task_id, window_hours);

ALTER TABLE public.reminder_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.task_reminder_logs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.reminder_settings FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.task_reminder_logs FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.reminder_settings TO service_role;
GRANT ALL ON TABLE public.task_reminder_logs TO service_role;

-- ============================================================================
-- 3. RPCs لإدارة حملات الإرسال وإعادة المحاولة للفاشلين فقط
-- ============================================================================
CREATE OR REPLACE FUNCTION public.create_whatsapp_campaign(p_payload JSONB)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_is_service BOOLEAN := (auth.role() = 'service_role');
  v_kind TEXT;
  v_target_type TEXT;
  v_template_source TEXT;
  v_items JSONB;
  v_item JSONB;
  v_campaign_id BIGINT;
  v_total INT := 0;
  v_failed_pre INT := 0;
  v_created_items JSONB := '[]'::jsonb;
  v_item_id BIGINT;
  v_item_status TEXT;
BEGIN
  IF NOT v_is_service AND NOT public.has_admin_permission('whatsapp') THEN
    RAISE EXCEPTION 'WHATSAPP_PERMISSION_REQUIRED: تسجيل حملة واتساب يتطلب صلاحية واتساب.'
      USING ERRCODE = '42501';
  END IF;

  IF p_payload IS NULL OR pg_catalog.jsonb_typeof(p_payload) <> 'object' THEN
    RAISE EXCEPTION 'INVALID_CAMPAIGN_PAYLOAD: بيانات الحملة غير صالحة.';
  END IF;

  v_kind := COALESCE(NULLIF(pg_catalog.btrim(p_payload ->> 'kind'), ''), 'task');
  IF v_kind NOT IN ('task', 'announcement', 'reminder', 'group', 'certificate') THEN
    RAISE EXCEPTION 'INVALID_CAMPAIGN_KIND: نوع الحملة غير مدعوم.';
  END IF;

  v_target_type := COALESCE(NULLIF(pg_catalog.btrim(p_payload ->> 'target_type'), ''), 'members');
  IF v_target_type NOT IN ('members', 'group', 'mixed') THEN
    v_target_type := 'members';
  END IF;

  v_template_source := COALESCE(NULLIF(pg_catalog.btrim(p_payload ->> 'template_source'), ''), 'default');
  IF v_template_source NOT IN ('custom', 'saved', 'default') THEN
    v_template_source := 'default';
  END IF;

  v_items := COALESCE(p_payload -> 'items', '[]'::jsonb);
  IF pg_catalog.jsonb_typeof(v_items) <> 'array' THEN
    RAISE EXCEPTION 'INVALID_CAMPAIGN_ITEMS: قائمة المستلمين لازم تكون مصفوفة.';
  END IF;

  v_total := pg_catalog.jsonb_array_length(v_items);

  INSERT INTO public.whatsapp_campaigns (
    kind, source_task_id, source_announcement_id, title, template_source, template_body,
    media_path, media_mime, media_filename, target_type,
    total_count, sent_count, failed_count, status, simulated,
    created_by, created_by_email
  )
  VALUES (
    v_kind,
    NULLIF(p_payload ->> 'source_task_id', '')::BIGINT,
    NULLIF(p_payload ->> 'source_announcement_id', '')::BIGINT,
    pg_catalog.left(COALESCE(p_payload ->> 'title', ''), 300),
    v_template_source,
    pg_catalog.left(COALESCE(p_payload ->> 'template_body', ''), 2000),
    NULLIF(pg_catalog.left(COALESCE(p_payload ->> 'media_path', ''), 500), ''),
    NULLIF(pg_catalog.left(COALESCE(p_payload ->> 'media_mime', ''), 120), ''),
    NULLIF(pg_catalog.left(COALESCE(p_payload ->> 'media_filename', ''), 255), ''),
    v_target_type,
    v_total,
    0,
    0,
    CASE WHEN v_total = 0 THEN 'completed' ELSE 'running' END,
    COALESCE((p_payload ->> 'simulated')::BOOLEAN, false),
    auth.uid(),
    COALESCE(NULLIF(p_payload ->> 'created_by_email', ''), auth.jwt() ->> 'email')
  )
  RETURNING id INTO v_campaign_id;

  FOR v_item IN SELECT * FROM pg_catalog.jsonb_array_elements(v_items) LOOP
    v_item_status := CASE
      WHEN COALESCE(v_item ->> 'status', 'queued') IN ('queued', 'sent', 'failed')
      THEN COALESCE(v_item ->> 'status', 'queued')
      ELSE 'queued'
    END;
    IF v_item_status = 'failed' THEN
      v_failed_pre := v_failed_pre + 1;
    END IF;

    INSERT INTO public.whatsapp_delivery_items (
      campaign_id, member_id, recipient_type, recipient_name,
      recipient_jid, recipient_phone_masked, rendered_message,
      status, error_message, attempts
    )
    VALUES (
      v_campaign_id,
      NULLIF(v_item ->> 'member_id', '')::BIGINT,
      CASE WHEN (v_item ->> 'recipient_type') = 'group' THEN 'group' ELSE 'member' END,
      pg_catalog.left(COALESCE(NULLIF(v_item ->> 'recipient_name', ''), 'مستلم'), 200),
      pg_catalog.left(COALESCE(v_item ->> 'recipient_jid', ''), 120),
      NULLIF(pg_catalog.left(COALESCE(v_item ->> 'recipient_phone_masked', ''), 40), ''),
      pg_catalog.left(COALESCE(v_item ->> 'rendered_message', ''), 4000),
      v_item_status,
      NULLIF(pg_catalog.left(COALESCE(v_item ->> 'error_message', ''), 500), ''),
      CASE WHEN v_item_status = 'failed' THEN 1 ELSE 0 END
    )
    RETURNING id INTO v_item_id;

    v_created_items := v_created_items || pg_catalog.jsonb_build_array(
      pg_catalog.jsonb_build_object(
        'id', v_item_id,
        'member_id', NULLIF(v_item ->> 'member_id', '')::BIGINT,
        'recipient_type', CASE WHEN (v_item ->> 'recipient_type') = 'group' THEN 'group' ELSE 'member' END,
        'recipient_name', COALESCE(NULLIF(v_item ->> 'recipient_name', ''), 'مستلم'),
        'recipient_jid', COALESCE(v_item ->> 'recipient_jid', ''),
        'status', v_item_status
      )
    );
  END LOOP;

  IF v_failed_pre > 0 THEN
    UPDATE public.whatsapp_campaigns
    SET failed_count = v_failed_pre
    WHERE id = v_campaign_id;
  END IF;

  RETURN pg_catalog.jsonb_build_object(
    'campaign_id', v_campaign_id,
    'total_count', v_total,
    'items', v_created_items
  );
END;
$$;

REVOKE ALL ON FUNCTION public.create_whatsapp_campaign(JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_whatsapp_campaign(JSONB) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.update_whatsapp_delivery_item(
  p_item_id BIGINT,
  p_status TEXT,
  p_error TEXT DEFAULT NULL
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_is_service BOOLEAN := (auth.role() = 'service_role');
  v_campaign_id BIGINT;
BEGIN
  IF NOT v_is_service AND NOT public.has_admin_permission('whatsapp') THEN
    RAISE EXCEPTION 'WHATSAPP_PERMISSION_REQUIRED: تحديث حالة الإرسال يتطلب صلاحية واتساب.'
      USING ERRCODE = '42501';
  END IF;

  IF p_status NOT IN ('queued', 'sent', 'failed') THEN
    RAISE EXCEPTION 'INVALID_DELIVERY_STATUS: حالة الإرسال غير صالحة.';
  END IF;

  UPDATE public.whatsapp_delivery_items
  SET status = p_status,
      error_message = CASE WHEN p_status = 'sent' THEN NULL ELSE NULLIF(pg_catalog.left(COALESCE(p_error, ''), 500), '') END,
      attempts = attempts + CASE WHEN p_status IN ('sent', 'failed') THEN 1 ELSE 0 END,
      sent_at = CASE WHEN p_status = 'sent' THEN pg_catalog.now() ELSE sent_at END,
      updated_at = pg_catalog.now()
  WHERE id = p_item_id
  RETURNING campaign_id INTO v_campaign_id;

  IF v_campaign_id IS NOT NULL THEN
    UPDATE public.whatsapp_campaigns AS c
    SET sent_count = (SELECT pg_catalog.count(*)::INT FROM public.whatsapp_delivery_items i WHERE i.campaign_id = v_campaign_id AND i.status = 'sent'),
        failed_count = (SELECT pg_catalog.count(*)::INT FROM public.whatsapp_delivery_items i WHERE i.campaign_id = v_campaign_id AND i.status = 'failed')
    WHERE c.id = v_campaign_id;
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.update_whatsapp_delivery_item(BIGINT, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_whatsapp_delivery_item(BIGINT, TEXT, TEXT) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.complete_whatsapp_campaign(p_campaign_id BIGINT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_is_service BOOLEAN := (auth.role() = 'service_role');
  v_total INT;
  v_sent INT;
  v_failed INT;
  v_queued INT;
  v_status TEXT;
BEGIN
  IF NOT v_is_service AND NOT public.has_admin_permission('whatsapp') THEN
    RAISE EXCEPTION 'WHATSAPP_PERMISSION_REQUIRED: إغلاق الحملة يتطلب صلاحية واتساب.'
      USING ERRCODE = '42501';
  END IF;

  SELECT
    pg_catalog.count(*)::INT,
    pg_catalog.count(*) FILTER (WHERE status = 'sent')::INT,
    pg_catalog.count(*) FILTER (WHERE status = 'failed')::INT,
    pg_catalog.count(*) FILTER (WHERE status = 'queued')::INT
  INTO v_total, v_sent, v_failed, v_queued
  FROM public.whatsapp_delivery_items
  WHERE campaign_id = p_campaign_id;

  v_status := CASE
    WHEN v_queued > 0 THEN 'running'
    WHEN v_total = 0 THEN 'completed'
    WHEN v_failed = 0 THEN 'completed'
    WHEN v_sent = 0 THEN 'failed'
    ELSE 'partial'
  END;

  UPDATE public.whatsapp_campaigns
  SET total_count = v_total,
      sent_count = v_sent,
      failed_count = v_failed,
      status = v_status,
      completed_at = CASE WHEN v_queued = 0 THEN pg_catalog.now() ELSE completed_at END
  WHERE id = p_campaign_id;

  RETURN pg_catalog.jsonb_build_object(
    'campaign_id', p_campaign_id,
    'total_count', v_total,
    'sent_count', v_sent,
    'failed_count', v_failed,
    'status', v_status
  );
END;
$$;

REVOKE ALL ON FUNCTION public.complete_whatsapp_campaign(BIGINT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.complete_whatsapp_campaign(BIGINT) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.get_whatsapp_campaigns(
  p_limit INT DEFAULT 25,
  p_offset INT DEFAULT 0
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_limit INT := LEAST(GREATEST(COALESCE(p_limit, 25), 1), 100);
  v_offset INT := GREATEST(COALESCE(p_offset, 0), 0);
  v_rows JSONB;
BEGIN
  IF NOT public.has_admin_permission('whatsapp') THEN
    RAISE EXCEPTION 'WHATSAPP_PERMISSION_REQUIRED: عرض سجل الإرسال يتطلب صلاحية واتساب.'
      USING ERRCODE = '42501';
  END IF;

  SELECT COALESCE(pg_catalog.jsonb_agg(row_obj), '[]'::jsonb)
  INTO v_rows
  FROM (
    SELECT pg_catalog.jsonb_build_object(
      'id', c.id,
      'kind', c.kind,
      'source_task_id', c.source_task_id,
      'source_announcement_id', c.source_announcement_id,
      'title', c.title,
      'template_source', c.template_source,
      'media_filename', c.media_filename,
      'media_mime', c.media_mime,
      'target_type', c.target_type,
      'total_count', c.total_count,
      'sent_count', c.sent_count,
      'failed_count', c.failed_count,
      'status', c.status,
      'simulated', c.simulated,
      'created_by_email', c.created_by_email,
      'created_at', c.created_at,
      'completed_at', c.completed_at
    ) AS row_obj
    FROM public.whatsapp_campaigns AS c
    ORDER BY c.created_at DESC, c.id DESC
    LIMIT v_limit OFFSET v_offset
  ) AS sub;

  RETURN v_rows;
END;
$$;

REVOKE ALL ON FUNCTION public.get_whatsapp_campaigns(INT, INT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_whatsapp_campaigns(INT, INT) TO authenticated;

CREATE OR REPLACE FUNCTION public.get_whatsapp_campaign_items(p_campaign_id BIGINT)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_rows JSONB;
BEGIN
  IF NOT public.has_admin_permission('whatsapp') THEN
    RAISE EXCEPTION 'WHATSAPP_PERMISSION_REQUIRED: تفاصيل الحملة تتطلب صلاحية واتساب.'
      USING ERRCODE = '42501';
  END IF;

  SELECT COALESCE(pg_catalog.jsonb_agg(row_obj), '[]'::jsonb)
  INTO v_rows
  FROM (
    SELECT pg_catalog.jsonb_build_object(
      'id', i.id,
      'campaign_id', i.campaign_id,
      'member_id', i.member_id,
      'recipient_type', i.recipient_type,
      'recipient_name', i.recipient_name,
      'recipient_phone_masked', i.recipient_phone_masked,
      'status', i.status,
      'error_message', i.error_message,
      'attempts', i.attempts,
      'sent_at', i.sent_at,
      'updated_at', i.updated_at
    ) AS row_obj
    FROM public.whatsapp_delivery_items AS i
    WHERE i.campaign_id = p_campaign_id
    ORDER BY
      CASE i.status WHEN 'failed' THEN 0 WHEN 'queued' THEN 1 ELSE 2 END,
      i.id ASC
  ) AS sub;

  RETURN v_rows;
END;
$$;

REVOKE ALL ON FUNCTION public.get_whatsapp_campaign_items(BIGINT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_whatsapp_campaign_items(BIGINT) TO authenticated;

CREATE OR REPLACE FUNCTION public.get_whatsapp_campaign_retry_batch(p_campaign_id BIGINT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_campaign RECORD;
  v_items JSONB;
BEGIN
  IF NOT public.has_admin_permission('whatsapp') THEN
    RAISE EXCEPTION 'WHATSAPP_PERMISSION_REQUIRED: إعادة الإرسال تتطلب صلاحية واتساب.'
      USING ERRCODE = '42501';
  END IF;

  SELECT id, title, media_path, media_mime, media_filename, simulated
  INTO v_campaign
  FROM public.whatsapp_campaigns
  WHERE id = p_campaign_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'CAMPAIGN_NOT_FOUND: الحملة غير موجودة.';
  END IF;

  -- إعادة تهيئة العناصر الفاشلة ذات JID صالح فقط إلى queued
  UPDATE public.whatsapp_delivery_items
  SET status = 'queued', error_message = NULL, updated_at = pg_catalog.now()
  WHERE campaign_id = p_campaign_id
    AND status = 'failed'
    AND recipient_jid <> '';

  SELECT COALESCE(pg_catalog.jsonb_agg(
    pg_catalog.jsonb_build_object(
      'id', i.id,
      'member_id', i.member_id,
      'recipient_type', i.recipient_type,
      'recipient_name', i.recipient_name,
      'recipient_jid', i.recipient_jid,
      'rendered_message', i.rendered_message
    ) ORDER BY i.id ASC
  ), '[]'::jsonb)
  INTO v_items
  FROM public.whatsapp_delivery_items AS i
  WHERE i.campaign_id = p_campaign_id AND i.status = 'queued' AND i.recipient_jid <> '';

  IF pg_catalog.jsonb_array_length(v_items) > 0 THEN
    UPDATE public.whatsapp_campaigns
    SET status = 'running', completed_at = NULL
    WHERE id = p_campaign_id;
  END IF;

  RETURN pg_catalog.jsonb_build_object(
    'campaign_id', v_campaign.id,
    'title', v_campaign.title,
    'media_path', v_campaign.media_path,
    'media_mime', v_campaign.media_mime,
    'media_filename', v_campaign.media_filename,
    'items', v_items
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_whatsapp_campaign_retry_batch(BIGINT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_whatsapp_campaign_retry_batch(BIGINT) TO authenticated;

-- ============================================================================
-- 4. RPCs لإعدادات التذكيرات التلقائية
-- ============================================================================
CREATE OR REPLACE FUNCTION public.get_reminder_settings()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_is_service BOOLEAN := (auth.role() = 'service_role');
  v_row public.reminder_settings%ROWTYPE;
BEGIN
  IF NOT v_is_service AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'ADMIN_ONLY: إعدادات التذكيرات متاحة للمسؤولين فقط.'
      USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_row FROM public.reminder_settings WHERE id = 1;
  IF NOT FOUND THEN
    RETURN pg_catalog.jsonb_build_object(
      'enabled', false,
      'hours_before', pg_catalog.jsonb_build_array(24, 3),
      'send_whatsapp', true,
      'send_push', true,
      'quiet_hours_start', 23,
      'quiet_hours_end', 8,
      'reminder_template', '',
      'updated_at', NULL
    );
  END IF;

  RETURN pg_catalog.jsonb_build_object(
    'enabled', v_row.enabled,
    'hours_before', pg_catalog.to_jsonb(v_row.hours_before),
    'send_whatsapp', v_row.send_whatsapp,
    'send_push', v_row.send_push,
    'quiet_hours_start', v_row.quiet_hours_start,
    'quiet_hours_end', v_row.quiet_hours_end,
    'reminder_template', v_row.reminder_template,
    'updated_at', v_row.updated_at,
    'updated_by', v_row.updated_by
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_reminder_settings() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_reminder_settings() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.update_reminder_settings(p_patch JSONB)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_hours INT[];
  v_val INT;
  v_clean_hours INT[] := NULL;
  v_qstart SMALLINT;
  v_qend SMALLINT;
  v_tpl TEXT;
BEGIN
  IF NOT public.has_admin_permission('whatsapp') THEN
    RAISE EXCEPTION 'WHATSAPP_PERMISSION_REQUIRED: تعديل إعدادات التذكيرات يتطلب صلاحية واتساب.'
      USING ERRCODE = '42501';
  END IF;

  IF p_patch IS NULL OR pg_catalog.jsonb_typeof(p_patch) <> 'object' THEN
    RAISE EXCEPTION 'INVALID_SETTINGS: بيانات الإعدادات غير صالحة.';
  END IF;

  INSERT INTO public.reminder_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

  IF p_patch ? 'hours_before' THEN
    v_clean_hours := ARRAY[]::INT[];
    IF pg_catalog.jsonb_typeof(p_patch -> 'hours_before') <> 'array' THEN
      RAISE EXCEPTION 'INVALID_HOURS: ساعات التذكير لازم تكون مصفوفة أرقام.';
    END IF;
    SELECT ARRAY(
      SELECT DISTINCT (elem::TEXT)::INT
      FROM pg_catalog.jsonb_array_elements(p_patch -> 'hours_before') AS elem
      WHERE pg_catalog.jsonb_typeof(elem) = 'number'
    ) INTO v_hours;
    FOREACH v_val IN ARRAY COALESCE(v_hours, ARRAY[]::INT[]) LOOP
      IF v_val < 1 OR v_val > 168 THEN
        RAISE EXCEPTION 'INVALID_HOURS_RANGE: ساعات التذكير لازم تكون بين 1 و 168 ساعة.';
      END IF;
      v_clean_hours := pg_catalog.array_append(v_clean_hours, v_val);
    END LOOP;
    IF COALESCE(pg_catalog.array_length(v_clean_hours, 1), 0) = 0 OR pg_catalog.array_length(v_clean_hours, 1) > 4 THEN
      RAISE EXCEPTION 'INVALID_HOURS_COUNT: اختر من 1 إلى 4 مواعيد تذكير.';
    END IF;
    SELECT ARRAY(SELECT x FROM pg_catalog.unnest(v_clean_hours) AS x ORDER BY x DESC) INTO v_clean_hours;
  END IF;

  IF p_patch ? 'quiet_hours_start' THEN
    v_qstart := (p_patch ->> 'quiet_hours_start')::SMALLINT;
    IF v_qstart < 0 OR v_qstart > 23 THEN
      RAISE EXCEPTION 'INVALID_QUIET_HOURS: ساعة بداية الهدوء لازم تكون بين 0 و 23.';
    END IF;
  END IF;

  IF p_patch ? 'quiet_hours_end' THEN
    v_qend := (p_patch ->> 'quiet_hours_end')::SMALLINT;
    IF v_qend < 0 OR v_qend > 23 THEN
      RAISE EXCEPTION 'INVALID_QUIET_HOURS: ساعة نهاية الهدوء لازم تكون بين 0 و 23.';
    END IF;
  END IF;

  IF p_patch ? 'reminder_template' THEN
    v_tpl := pg_catalog.btrim(COALESCE(p_patch ->> 'reminder_template', ''));
    IF pg_catalog.char_length(v_tpl) > 2000 THEN
      RAISE EXCEPTION 'TEMPLATE_TOO_LONG: قالب التذكير لازم ميزيدش عن 2000 حرف.';
    END IF;
  END IF;

  UPDATE public.reminder_settings
  SET enabled = COALESCE((p_patch ->> 'enabled')::BOOLEAN, enabled),
      hours_before = COALESCE(v_clean_hours, hours_before),
      send_whatsapp = COALESCE((p_patch ->> 'send_whatsapp')::BOOLEAN, send_whatsapp),
      send_push = COALESCE((p_patch ->> 'send_push')::BOOLEAN, send_push),
      quiet_hours_start = COALESCE(v_qstart, quiet_hours_start),
      quiet_hours_end = COALESCE(v_qend, quiet_hours_end),
      reminder_template = COALESCE(v_tpl, reminder_template),
      updated_at = pg_catalog.now(),
      updated_by = auth.jwt() ->> 'email'
  WHERE id = 1;

  RETURN public.get_reminder_settings();
END;
$$;

REVOKE ALL ON FUNCTION public.update_reminder_settings(JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_reminder_settings(JSONB) TO authenticated;

-- تسجيل سجل تذكير ذرّياً (ترجع true إذا جديد، false إذا سبق إرساله)
CREATE OR REPLACE FUNCTION public.claim_task_reminder(
  p_task_id BIGINT,
  p_member_id BIGINT,
  p_window_hours INT,
  p_channel TEXT
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_is_service BOOLEAN := (auth.role() = 'service_role');
  v_inserted INT := 0;
BEGIN
  IF NOT v_is_service AND NOT public.has_admin_permission('whatsapp') THEN
    RAISE EXCEPTION 'WHATSAPP_PERMISSION_REQUIRED: غير مصرح.'
      USING ERRCODE = '42501';
  END IF;

  INSERT INTO public.task_reminder_logs (task_id, member_id, window_hours, channel)
  VALUES (p_task_id, p_member_id, p_window_hours, p_channel)
  ON CONFLICT (task_id, member_id, window_hours, channel) DO NOTHING;

  GET DIAGNOSTICS v_inserted = ROW_COUNT;
  RETURN v_inserted > 0;
END;
$$;

REVOKE ALL ON FUNCTION public.claim_task_reminder(BIGINT, BIGINT, INT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.claim_task_reminder(BIGINT, BIGINT, INT, TEXT) TO authenticated, service_role;

-- ============================================================================
-- 5. Storage: bucket خاص 'whatsapp-media' (صور ومستندات حتى 10MB)
-- ============================================================================
DO $storage$
BEGIN
  IF pg_catalog.to_regclass('storage.buckets') IS NULL OR pg_catalog.to_regclass('storage.objects') IS NULL THEN
    RAISE NOTICE 'storage schema not found — skipping whatsapp-media bucket.';
    RETURN;
  END IF;

  INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  VALUES (
    'whatsapp-media',
    'whatsapp-media',
    false,
    10485760,
    ARRAY[
      'image/png',
      'image/jpeg',
      'image/webp',
      'application/pdf',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    ]
  )
  ON CONFLICT (id) DO UPDATE
    SET public = false,
        file_size_limit = EXCLUDED.file_size_limit,
        allowed_mime_types = EXCLUDED.allowed_mime_types;

  EXECUTE 'DROP POLICY IF EXISTS whatsapp_media_admin_select ON storage.objects';
  EXECUTE 'DROP POLICY IF EXISTS whatsapp_media_admin_insert ON storage.objects';
  EXECUTE 'DROP POLICY IF EXISTS whatsapp_media_admin_delete ON storage.objects';

  EXECUTE $p$CREATE POLICY whatsapp_media_admin_select ON storage.objects
    FOR SELECT TO authenticated
    USING (
      bucket_id = 'whatsapp-media'
      AND (public.has_admin_permission('whatsapp') OR public.has_admin_permission('announcements') OR public.has_admin_permission('tasks'))
    )$p$;

  EXECUTE $p$CREATE POLICY whatsapp_media_admin_insert ON storage.objects
    FOR INSERT TO authenticated
    WITH CHECK (
      bucket_id = 'whatsapp-media'
      AND (public.has_admin_permission('whatsapp') OR public.has_admin_permission('announcements') OR public.has_admin_permission('tasks'))
    )$p$;

  EXECUTE $p$CREATE POLICY whatsapp_media_admin_delete ON storage.objects
    FOR DELETE TO authenticated
    USING (
      bucket_id = 'whatsapp-media'
      AND (public.has_admin_permission('whatsapp') OR public.has_admin_permission('announcements') OR public.has_admin_permission('tasks'))
    )$p$;
END
$storage$;

-- >>> backend/migrations/0030_submission_revision_loop.sql <<<
-- 0030 — دورة «طلب تعديل» الكاملة على التسليمات (Revision Loop + Timeline)
-- • جدول task_submission_events: يوثّق كل جولة تسليم، طلب تعديل، إعادة تسليم، اعتماد، أو إلغاء اعتماد
--   بدون فقدان ملاحظة العضو الأصلية أو رابط التسليم السابق.
-- • admin_request_task_revision: تفصل admin_feedback عن note الخاصة بالعضو وتزيد revision_count.
-- • تحديث submit_task_status و approve_task_submission و revoke_task_approval لتسجيل الأحداث تلقائياً.

CREATE TABLE IF NOT EXISTS public.task_submission_events (
  id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  task_id BIGINT NOT NULL REFERENCES public.tasks(id) ON DELETE CASCADE,
  member_id BIGINT NOT NULL REFERENCES public.members(id) ON DELETE CASCADE,
  round_number INT NOT NULL DEFAULT 1 CHECK (round_number >= 1),
  event_type TEXT NOT NULL CHECK (event_type IN (
    'submitted', 'revision_requested', 'resubmitted', 'approved', 'approval_revoked', 'lead_note'
  )),
  actor_type TEXT NOT NULL CHECK (actor_type IN ('member', 'admin', 'team_lead')),
  actor_name TEXT NOT NULL DEFAULT '',
  actor_user_id UUID,
  actor_member_id BIGINT REFERENCES public.members(id) ON DELETE SET NULL,
  submission_url TEXT,
  message TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_task_submission_events_lookup
  ON public.task_submission_events (task_id, member_id, created_at ASC, id ASC);

ALTER TABLE public.task_submission_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.task_submission_events FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.task_submission_events TO service_role;

-- ============================================================================
-- 1. طلب تعديل رسمي من الإدارة مع حفظ ملاحظة العضو وإضافة حدث للخط الزمني
-- ============================================================================
CREATE OR REPLACE FUNCTION public.admin_request_task_revision(
  p_task_id BIGINT,
  p_member_id BIGINT,
  p_feedback TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_tracking JSONB;
  v_entry JSONB;
  v_feedback TEXT := pg_catalog.btrim(COALESCE(p_feedback, ''));
  v_rev_count INT;
  v_round INT;
  v_actor_email TEXT := COALESCE(auth.jwt() ->> 'email', 'الإدارة');
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_admin_permission('tasks') THEN
    RAISE EXCEPTION 'TASKS_PERMISSION_REQUIRED: طلب التعديل يتطلب صلاحية المهام.'
      USING ERRCODE = '42501';
  END IF;
  IF p_task_id IS NULL OR p_task_id <= 0 OR p_member_id IS NULL OR p_member_id <= 0 THEN
    RAISE EXCEPTION 'INVALID_ID: معرّفات المهمة أو العضو غير صالحة.';
  END IF;
  IF pg_catalog.char_length(v_feedback) < 2 OR pg_catalog.char_length(v_feedback) > 2000 THEN
    RAISE EXCEPTION 'FEEDBACK_REQUIRED: اكتب توجيهات التعديل للعضو (من 2 إلى 2000 حرف).';
  END IF;

  SELECT COALESCE(t.tracking, '{}'::jsonb) INTO v_tracking
  FROM public.tasks AS t
  WHERE t.id = p_task_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'TASK_NOT_FOUND: المهمة غير موجودة.';
  END IF;

  v_entry := COALESCE(v_tracking -> p_member_id::TEXT, '{}'::jsonb);
  IF v_entry ->> 'status' = 'approved' THEN
    RAISE EXCEPTION 'ALREADY_APPROVED: التسليم معتمد بالفعل — استخدم إلغاء الاعتماد أولاً.';
  END IF;

  v_rev_count := COALESCE((v_entry ->> 'revision_count')::INT, 0) + 1;
  SELECT COALESCE(pg_catalog.max(round_number), 1) INTO v_round
  FROM public.task_submission_events
  WHERE task_id = p_task_id AND member_id = p_member_id;

  -- الحفاظ على ملاحظة العضو الأصلية ورابطه بدون مسحها
  v_entry := v_entry || pg_catalog.jsonb_build_object(
    'status', 'revision_requested',
    'admin_feedback', v_feedback,
    'revision_count', v_rev_count,
    'updated_at', pg_catalog.now()
  );

  v_tracking := pg_catalog.jsonb_set(v_tracking, ARRAY[p_member_id::TEXT], v_entry, true);
  UPDATE public.tasks SET tracking = v_tracking WHERE id = p_task_id;

  INSERT INTO public.task_submission_events (
    task_id, member_id, round_number, event_type, actor_type,
    actor_name, actor_user_id, submission_url, message
  )
  VALUES (
    p_task_id, p_member_id, v_round, 'revision_requested', 'admin',
    v_actor_email, auth.uid(), NULLIF(v_entry ->> 'submission_url', ''), v_feedback
  );

  RETURN pg_catalog.jsonb_build_object(
    'task_id', p_task_id,
    'member_id', p_member_id,
    'status', 'revision_requested',
    'revision_count', v_rev_count,
    'admin_feedback', v_feedback
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_request_task_revision(BIGINT, BIGINT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_request_task_revision(BIGINT, BIGINT, TEXT) TO authenticated;

-- ============================================================================
-- 2. تحديث submit_task_status لتوثيق التسليم وإعادة التسليم في الخط الزمني
-- ============================================================================
CREATE OR REPLACE FUNCTION public.submit_task_status(
  p_task_id BIGINT,
  p_member_id BIGINT,
  p_device_token TEXT DEFAULT NULL,
  p_status TEXT DEFAULT 'under_review',
  p_note TEXT DEFAULT '',
  p_submission_url TEXT DEFAULT ''
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_role TEXT := pg_catalog.current_setting('role', true);
  v_is_admin BOOLEAN := false;
  v_tracking JSONB;
  v_assigned JSONB;
  v_entry JSONB;
  v_old_status TEXT;
  v_note TEXT := COALESCE(p_note, '');
  v_url TEXT := COALESCE(p_submission_url, '');
  v_member_name TEXT := '';
  v_prev_rounds INT := 0;
  v_next_round INT := 1;
  v_event_type TEXT;
BEGIN
  IF p_task_id IS NULL OR p_task_id <= 0 OR p_task_id > 2147483647 THEN
    RAISE EXCEPTION 'INVALID_TASK_ID: معرّف المهمة غير صالح.';
  END IF;
  IF p_member_id IS NULL OR p_member_id <= 0 OR p_member_id > 2147483647 THEN
    RAISE EXCEPTION 'INVALID_MEMBER_ID: معرّف العضو غير صالح.';
  END IF;
  IF p_status NOT IN ('pending', 'in_progress', 'under_review', 'revision_requested') THEN
    RAISE EXCEPTION 'INVALID_STATUS: حالة المهمة غير مسموحة من بوابة الأعضاء.';
  END IF;
  IF pg_catalog.char_length(v_note) > 2000 THEN
    RAISE EXCEPTION 'INVALID_NOTE: الملاحظة أطول من الحد المسموح (2000).';
  END IF;
  IF v_url <> '' THEN
    IF pg_catalog.char_length(v_url) > 2048 THEN
      RAISE EXCEPTION 'INVALID_URL: رابط التسليم أطول من الحد المسموح.';
    END IF;
    IF v_url !~* '^https?://' THEN
      RAISE EXCEPTION 'INVALID_URL: رابط التسليم يجب أن يبدأ بـ http:// أو https://.';
    END IF;
  END IF;

  IF v_role = 'authenticated' THEN
    SELECT public.has_admin_permission('tasks') INTO v_is_admin;
    IF NOT COALESCE(v_is_admin, false) THEN
      RAISE EXCEPTION 'ADMIN_ONLY: هذا الإجراء متاح للإدارة فقط.';
    END IF;
  ELSE
    PERFORM public.assert_member_device(p_member_id, p_device_token);
  END IF;

  SELECT t.tracking, t.assigned_to INTO v_tracking, v_assigned
  FROM public.tasks AS t
  WHERE t.id = p_task_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'TASK_NOT_FOUND: المهمة غير موجودة.';
  END IF;
  v_tracking := COALESCE(v_tracking, '{}'::jsonb);

  IF NOT COALESCE(v_is_admin, false) THEN
    IF v_assigned = pg_catalog.to_jsonb('ALL'::TEXT) THEN
      -- مسموح
    ELSIF pg_catalog.jsonb_typeof(COALESCE(v_assigned, '[]'::jsonb)) = 'array'
          AND (v_assigned ? p_member_id::TEXT OR v_assigned @> pg_catalog.to_jsonb(p_member_id)) THEN
      -- مسموح
    ELSE
      RAISE EXCEPTION 'NOT_ASSIGNED: العضو غير مكلف بهذه المهمة.';
    END IF;
  END IF;

  v_entry := COALESCE(v_tracking -> p_member_id::TEXT, '{}'::jsonb);
  v_old_status := v_entry ->> 'status';

  IF p_status = 'approved' OR v_old_status = 'approved' THEN
    RAISE EXCEPTION 'ADMIN_APPROVAL_FORBIDDEN: الاعتماد حق إداري حصرياً.';
  END IF;

  v_entry := v_entry || pg_catalog.jsonb_build_object(
    'status', p_status,
    'note', v_note,
    'submission_url', v_url,
    'updated_at', pg_catalog.now()
  );

  IF p_status = 'under_review' THEN
    v_entry := v_entry || pg_catalog.jsonb_build_object('last_submitted_at', pg_catalog.now());
  END IF;

  v_tracking := pg_catalog.jsonb_set(v_tracking, ARRAY[p_member_id::TEXT], v_entry, true);
  UPDATE public.tasks SET tracking = v_tracking WHERE id = p_task_id;

  -- تسجيل حدث في الخط الزمني عند التسليم / إعادة التسليم
  IF p_status = 'under_review' THEN
    SELECT COALESCE(full_name, 'عضو') INTO v_member_name FROM public.members WHERE id = p_member_id;
    SELECT pg_catalog.count(*)::INT INTO v_prev_rounds
    FROM public.task_submission_events
    WHERE task_id = p_task_id AND member_id = p_member_id AND event_type IN ('submitted', 'resubmitted');
    v_next_round := v_prev_rounds + 1;
    v_event_type := CASE WHEN v_prev_rounds > 0 OR v_old_status = 'revision_requested' THEN 'resubmitted' ELSE 'submitted' END;

    INSERT INTO public.task_submission_events (
      task_id, member_id, round_number, event_type, actor_type,
      actor_name, actor_member_id, submission_url, message
    )
    VALUES (
      p_task_id, p_member_id, v_next_round, v_event_type,
      CASE WHEN v_is_admin THEN 'admin' ELSE 'member' END,
      CASE WHEN v_is_admin THEN COALESCE(auth.jwt() ->> 'email', 'الإدارة') ELSE v_member_name END,
      CASE WHEN v_is_admin THEN NULL ELSE p_member_id END,
      NULLIF(v_url, ''), v_note
    );
  END IF;

  RETURN pg_catalog.jsonb_build_object('task_id', p_task_id, 'member_id', p_member_id, 'status', p_status);
END;
$$;

REVOKE ALL ON FUNCTION public.submit_task_status(BIGINT, BIGINT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.submit_task_status(BIGINT, BIGINT, TEXT, TEXT, TEXT, TEXT) TO anon, authenticated;

-- ============================================================================
-- 3. تسجيل أحداث الاعتماد وإلغاء الاعتماد في الخط الزمني تلقائياً (Trigger خفيف)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.trg_tasks_record_approval_events()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_key TEXT;
  v_old_entry JSONB;
  v_new_entry JSONB;
  v_old_status TEXT;
  v_new_status TEXT;
  v_member_id BIGINT;
  v_round INT;
  v_actor_email TEXT := COALESCE(auth.jwt() ->> 'email', 'الإدارة');
BEGIN
  IF NEW.tracking IS NOT DISTINCT FROM OLD.tracking THEN
    RETURN NEW;
  END IF;

  -- لو الحدث متسجل بالفعل في نفس الـ transaction (مثلاً من team_lead RPC)، لا نكرره
  IF pg_catalog.current_setting('wasla.skip_task_event_trigger', true) = '1' THEN
    RETURN NEW;
  END IF;

  FOR v_key IN SELECT pg_catalog.jsonb_object_keys(COALESCE(NEW.tracking, '{}'::jsonb)) LOOP
    IF v_key !~ '^[0-9]{1,18}$' THEN CONTINUE; END IF;
    v_member_id := v_key::BIGINT;
    v_old_entry := COALESCE(OLD.tracking -> v_key, '{}'::jsonb);
    v_new_entry := COALESCE(NEW.tracking -> v_key, '{}'::jsonb);
    v_old_status := v_old_entry ->> 'status';
    v_new_status := v_new_entry ->> 'status';

    IF v_new_status = 'approved' AND v_old_status IS DISTINCT FROM 'approved' THEN
      SELECT COALESCE(pg_catalog.max(round_number), 1) INTO v_round
      FROM public.task_submission_events WHERE task_id = NEW.id AND member_id = v_member_id;
      INSERT INTO public.task_submission_events (
        task_id, member_id, round_number, event_type, actor_type, actor_name, actor_user_id, submission_url, message
      ) VALUES (
        NEW.id, v_member_id, v_round, 'approved', 'admin', v_actor_email, auth.uid(),
        NULLIF(v_new_entry ->> 'submission_url', ''),
        COALESCE(
          CASE WHEN COALESCE((v_new_entry ->> 'bonus_awarded')::INT, 0) > 0
            THEN 'تم اعتماد التسليم ومنح +' || (v_new_entry ->> 'bonus_awarded') || ' بونص.'
            ELSE 'تم اعتماد التسليم.' END,
          'تم اعتماد التسليم.'
        )
      );
    ELSIF v_old_status = 'approved' AND v_new_status = 'revision_requested' AND v_new_entry ->> 'approval_reversed_at' IS NOT NULL THEN
      SELECT COALESCE(pg_catalog.max(round_number), 1) INTO v_round
      FROM public.task_submission_events WHERE task_id = NEW.id AND member_id = v_member_id;
      INSERT INTO public.task_submission_events (
        task_id, member_id, round_number, event_type, actor_type, actor_name, actor_user_id, submission_url, message
      ) VALUES (
        NEW.id, v_member_id, v_round, 'approval_revoked', 'admin', v_actor_email, auth.uid(),
        NULLIF(v_new_entry ->> 'submission_url', ''),
        COALESCE(v_new_entry ->> 'approval_reversal_reason', 'تم إلغاء الاعتماد.')
      );
    END IF;
  END LOOP;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.trg_tasks_record_approval_events() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_tasks_record_approval_events ON public.tasks;
CREATE TRIGGER trg_tasks_record_approval_events
  AFTER UPDATE OF tracking ON public.tasks
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_tasks_record_approval_events();

-- ============================================================================
-- 4. RPCs قراءة الخط الزمني للتسليم (للإدارة وللعضو صاحب التسليم فقط)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.get_task_submission_history(
  p_task_id BIGINT,
  p_member_id BIGINT
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_rows JSONB;
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_admin_permission('tasks') THEN
    RAISE EXCEPTION 'TASKS_PERMISSION_REQUIRED: سجل التسليمات متاح لمن لديه صلاحية المهام فقط.'
      USING ERRCODE = '42501';
  END IF;

  SELECT COALESCE(pg_catalog.jsonb_agg(
    pg_catalog.jsonb_build_object(
      'id', e.id,
      'task_id', e.task_id,
      'member_id', e.member_id,
      'round_number', e.round_number,
      'event_type', e.event_type,
      'actor_type', e.actor_type,
      'actor_name', e.actor_name,
      'submission_url', e.submission_url,
      'message', e.message,
      'created_at', e.created_at
    ) ORDER BY e.created_at ASC, e.id ASC
  ), '[]'::jsonb)
  INTO v_rows
  FROM public.task_submission_events AS e
  WHERE e.task_id = p_task_id AND e.member_id = p_member_id;

  RETURN v_rows;
END;
$$;

REVOKE ALL ON FUNCTION public.get_task_submission_history(BIGINT, BIGINT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_task_submission_history(BIGINT, BIGINT) TO authenticated;

CREATE OR REPLACE FUNCTION public.get_member_task_history(
  p_task_id BIGINT,
  p_member_id BIGINT,
  p_device_token TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_rows JSONB;
BEGIN
  PERFORM public.assert_member_device(p_member_id, p_device_token);

  SELECT COALESCE(pg_catalog.jsonb_agg(
    pg_catalog.jsonb_build_object(
      'id', e.id,
      'task_id', e.task_id,
      'member_id', e.member_id,
      'round_number', e.round_number,
      'event_type', e.event_type,
      'actor_type', e.actor_type,
      'actor_name', e.actor_name,
      'submission_url', e.submission_url,
      'message', e.message,
      'created_at', e.created_at
    ) ORDER BY e.created_at ASC, e.id ASC
  ), '[]'::jsonb)
  INTO v_rows
  FROM public.task_submission_events AS e
  WHERE e.task_id = p_task_id AND e.member_id = p_member_id;

  RETURN v_rows;
END;
$$;

REVOKE ALL ON FUNCTION public.get_member_task_history(BIGINT, BIGINT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_member_task_history(BIGINT, BIGINT, TEXT) TO anon, authenticated;

-- >>> backend/migrations/0031_team_lead_portal.sql <<<
-- 0031 — لوحة مسؤول الفريق بصلاحيات كاملة داخل فريقه (Team Lead Portal)
-- • يتيح لمسؤول الفريق (internal_teams.lead_member_id) إدارة فريقه بالكامل من بوابة العضو:
--   - متابعة أعضاء الفريق والمهام وحالات التسليم والخط الزمني.
--   - إنشاء وحذف مهام مخصصة حصراً لفريقه.
--   - مراجعة تسليمات أعضاء فريقه: طلب تعديل، اعتماد ومنح بونص، إلغاء اعتماد.
--   - إضافة تقييمات لأعضاء فريقه، ونشر إعلانات للفريق، وإرسال تذكيرات (Nudges) للمتأخرين.
--
-- ضوابط الأمان الصارمة (Server-Side):
--   1. كل RPC يتحقق عبر assert_team_lead(p_member_id, p_device_token, p_team_id) من رمز الجهاز وقيادة الفريق.
--   2. عزل صارم على أعضاء ومهام نفس الفريق فقط.
--   3. منع التلاعب الذاتي: لا يمكن لمسؤول الفريق اعتماد أو طلب تعديل أو إلغاء اعتماد أو تقييم نفسه (SELF_ACTION_FORBIDDEN).
--   4. جميع العمليات موثقة في task_submission_events و admin_audit_logs (هجرة 0032).

ALTER TABLE public.tasks
  ADD COLUMN IF NOT EXISTS created_by_team_id BIGINT REFERENCES public.internal_teams(id) ON DELETE SET NULL;

CREATE TABLE IF NOT EXISTS public.team_lead_nudges (
  id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  team_id BIGINT NOT NULL REFERENCES public.internal_teams(id) ON DELETE CASCADE,
  task_id BIGINT NOT NULL REFERENCES public.tasks(id) ON DELETE CASCADE,
  lead_member_id BIGINT NOT NULL REFERENCES public.members(id) ON DELETE CASCADE,
  target_member_id BIGINT NOT NULL REFERENCES public.members(id) ON DELETE CASCADE,
  message TEXT NOT NULL DEFAULT '',
  read_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT team_lead_nudges_no_self CHECK (lead_member_id <> target_member_id),
  CONSTRAINT team_lead_nudges_msg_len CHECK (char_length(message) <= 500)
);

CREATE INDEX IF NOT EXISTS idx_team_lead_nudges_target
  ON public.team_lead_nudges (target_member_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_team_lead_nudges_rate
  ON public.team_lead_nudges (task_id, target_member_id, created_at DESC);

ALTER TABLE public.team_lead_nudges ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.team_lead_nudges FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.team_lead_nudges TO service_role;

-- ============================================================================
-- 1. دوال التحقق الداخلية (مقفولة عن العملاء)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.assert_team_lead(
  p_lead_member_id BIGINT,
  p_device_token TEXT,
  p_team_id BIGINT
)
RETURNS TABLE (lead_name TEXT, lead_email TEXT, team_name TEXT)
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_lead_name TEXT;
  v_lead_email TEXT;
  v_team_name TEXT;
BEGIN
  PERFORM public.assert_member_device(p_lead_member_id, p_device_token);

  IF p_team_id IS NULL OR p_team_id <= 0 THEN
    RAISE EXCEPTION 'INVALID_TEAM_ID: معرّف الفريق غير صالح.';
  END IF;

  SELECT t.name, m.full_name, m.email
  INTO v_team_name, v_lead_name, v_lead_email
  FROM public.internal_teams AS t
  JOIN public.members AS m ON m.id = t.lead_member_id
  WHERE t.id = p_team_id
    AND t.lead_member_id = p_lead_member_id
    AND COALESCE(m.work_status, 'active') <> 'inactive';

  IF NOT FOUND THEN
    RAISE EXCEPTION 'TEAM_LEAD_REQUIRED: الصلاحية دي متاحة لمسؤول الفريق فقط.'
      USING ERRCODE = '42501';
  END IF;

  RETURN QUERY SELECT v_lead_name, v_lead_email, v_team_name;
END;
$$;

REVOKE ALL ON FUNCTION public.assert_team_lead(BIGINT, TEXT, BIGINT) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.assert_team_member_target(
  p_team_id BIGINT,
  p_lead_member_id BIGINT,
  p_target_member_id BIGINT,
  p_allow_self BOOLEAN DEFAULT false
)
RETURNS TEXT
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_target_name TEXT;
BEGIN
  IF p_target_member_id IS NULL OR p_target_member_id <= 0 THEN
    RAISE EXCEPTION 'INVALID_MEMBER_ID: معرّف العضو غير صالح.';
  END IF;
  IF NOT p_allow_self AND p_target_member_id = p_lead_member_id THEN
    RAISE EXCEPTION 'SELF_ACTION_FORBIDDEN: لا يمكن لمسؤول الفريق تنفيذ هذا الإجراء على نفسه.'
      USING ERRCODE = '42501';
  END IF;

  SELECT m.full_name INTO v_target_name
  FROM public.internal_team_members AS itm
  JOIN public.members AS m ON m.id = itm.member_id
  WHERE itm.team_id = p_team_id AND itm.member_id = p_target_member_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'MEMBER_NOT_IN_TEAM: العضو ده مش ضمن فريقك.'
      USING ERRCODE = '42501';
  END IF;

  RETURN v_target_name;
END;
$$;

REVOKE ALL ON FUNCTION public.assert_team_member_target(BIGINT, BIGINT, BIGINT, BOOLEAN) FROM PUBLIC, anon, authenticated;

-- ============================================================================
-- 2. نظرة عامة لمسؤول الفريق (فرقه + أعضاؤها + مهامها + التقييمات والإعلانات)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.get_team_lead_overview(
  p_member_id BIGINT,
  p_device_token TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_teams JSONB;
BEGIN
  PERFORM public.assert_member_device(p_member_id, p_device_token);

  SELECT COALESCE(pg_catalog.jsonb_agg(team_payload ORDER BY team_name ASC), '[]'::jsonb)
  INTO v_teams
  FROM (
    SELECT
      t.name AS team_name,
      pg_catalog.jsonb_build_object(
        'id', t.id,
        'name', t.name,
        'description', t.description,
        'members', COALESCE((
          SELECT pg_catalog.jsonb_agg(
            pg_catalog.jsonb_build_object(
              'id', m.id,
              'full_name', m.full_name,
              'work_status', m.work_status,
              'completion_rank', COALESCE(m.completion_rank, 0),
              'is_lead', (m.id = t.lead_member_id),
              'bonus_total', COALESCE((
                SELECT pg_catalog.sum(((pg_catalog.regexp_match(n.text, '\[B:([+-]?[0-9]{1,9})\]'))[1])::BIGINT)
                FROM public.notes AS n
                WHERE n.target_member_id = m.id
              ), 0)
            ) ORDER BY (m.id = t.lead_member_id) DESC, m.full_name ASC
          )
          FROM public.internal_team_members AS itm
          JOIN public.members AS m ON m.id = itm.member_id
          WHERE itm.team_id = t.id
        ), '[]'::jsonb),
        'tasks', COALESCE((
          SELECT pg_catalog.jsonb_agg(
            pg_catalog.jsonb_build_object(
              'id', tk.id,
              'created_at', tk.created_at,
              'title', tk.title,
              'description', tk.description,
              'has_deadline', tk.has_deadline,
              'deadline_date', tk.deadline_date,
              'bonus_points', COALESCE(tk.bonus_points, 0),
              'target_team_ids', COALESCE(tk.target_team_ids, ARRAY[]::BIGINT[]),
              'team_exclusive', (tk.target_team_ids = ARRAY[t.id] OR tk.created_by_team_id = t.id),
              'assigned_to', tk.assigned_to,
              'tracking', COALESCE((
                SELECT pg_catalog.jsonb_object_agg(kv.key, kv.value)
                FROM pg_catalog.jsonb_each(COALESCE(tk.tracking, '{}'::jsonb)) AS kv
                WHERE kv.key ~ '^[0-9]{1,18}$'
                  AND EXISTS (
                    SELECT 1 FROM public.internal_team_members AS itm2
                    WHERE itm2.team_id = t.id AND itm2.member_id = (kv.key)::BIGINT
                  )
              ), '{}'::jsonb)
            ) ORDER BY tk.created_at DESC, tk.id DESC
          )
          FROM public.tasks AS tk
          WHERE tk.title NOT LIKE '[[WASLA_%'
            AND (
              t.id = ANY(COALESCE(tk.target_team_ids, ARRAY[]::BIGINT[]))
              OR tk.created_by_team_id = t.id
              OR tk.assigned_to = pg_catalog.to_jsonb('ALL'::TEXT)
              OR EXISTS (
                SELECT 1 FROM public.internal_team_members AS itm3
                WHERE itm3.team_id = t.id
                  AND pg_catalog.jsonb_typeof(COALESCE(tk.assigned_to, '[]'::jsonb)) = 'array'
                  AND (tk.assigned_to ? itm3.member_id::TEXT OR tk.assigned_to @> pg_catalog.to_jsonb(itm3.member_id))
              )
            )
        ), '[]'::jsonb),
        'evaluations', COALESCE((
          SELECT pg_catalog.jsonb_agg(
            pg_catalog.jsonb_build_object(
              'id', ev.id,
              'member_id', ev.member_id,
              'title', ev.title,
              'grade', ev.grade,
              'points', ev.points,
              'feedback', ev.feedback,
              'evaluator_name', ev.evaluator_name,
              'created_at', ev.created_at
            ) ORDER BY ev.created_at DESC
          )
          FROM (
            SELECT e.*
            FROM public.member_evaluations AS e
            JOIN public.internal_team_members AS itm4 ON itm4.member_id = e.member_id
            WHERE itm4.team_id = t.id
            ORDER BY e.created_at DESC
            LIMIT 40
          ) AS ev
        ), '[]'::jsonb),
        'announcements', COALESCE((
          SELECT pg_catalog.jsonb_agg(
            pg_catalog.jsonb_build_object(
              'id', an.id,
              'title', an.title,
              'content', an.content,
              'priority', an.priority,
              'created_at', an.created_at,
              'created_by', an.created_by
            ) ORDER BY an.created_at DESC
          )
          FROM (
            SELECT a.*
            FROM public.announcements AS a
            WHERE a.is_active = true
              AND (a.target_audience -> 'team_ids') @> pg_catalog.to_jsonb(ARRAY[t.id])
            ORDER BY a.created_at DESC
            LIMIT 20
          ) AS an
        ), '[]'::jsonb)
      ) AS team_payload
    FROM public.internal_teams AS t
    WHERE t.lead_member_id = p_member_id
  ) AS sub;

  RETURN pg_catalog.jsonb_build_object('teams', v_teams);
END;
$$;

REVOKE ALL ON FUNCTION public.get_team_lead_overview(BIGINT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_team_lead_overview(BIGINT, TEXT) TO anon, authenticated;

-- ============================================================================
-- 3. قراءة الخط الزمني لتسليم عضو داخل الفريق
-- ============================================================================
CREATE OR REPLACE FUNCTION public.get_team_lead_submission_history(
  p_member_id BIGINT,
  p_device_token TEXT,
  p_team_id BIGINT,
  p_task_id BIGINT,
  p_target_member_id BIGINT
)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_rows JSONB;
BEGIN
  PERFORM public.assert_team_lead(p_member_id, p_device_token, p_team_id);
  PERFORM public.assert_team_member_target(p_team_id, p_member_id, p_target_member_id, true);

  SELECT COALESCE(pg_catalog.jsonb_agg(
    pg_catalog.jsonb_build_object(
      'id', e.id,
      'task_id', e.task_id,
      'member_id', e.member_id,
      'round_number', e.round_number,
      'event_type', e.event_type,
      'actor_type', e.actor_type,
      'actor_name', e.actor_name,
      'submission_url', e.submission_url,
      'message', e.message,
      'created_at', e.created_at
    ) ORDER BY e.created_at ASC, e.id ASC
  ), '[]'::jsonb)
  INTO v_rows
  FROM public.task_submission_events AS e
  WHERE e.task_id = p_task_id AND e.member_id = p_target_member_id;

  RETURN v_rows;
END;
$$;

REVOKE ALL ON FUNCTION public.get_team_lead_submission_history(BIGINT, TEXT, BIGINT, BIGINT, BIGINT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_team_lead_submission_history(BIGINT, TEXT, BIGINT, BIGINT, BIGINT) TO anon, authenticated;

-- ============================================================================
-- 4. إنشاء وحذف مهام مخصصة حصراً للفريق
-- ============================================================================
CREATE OR REPLACE FUNCTION public.team_lead_create_task(
  p_member_id BIGINT,
  p_device_token TEXT,
  p_team_id BIGINT,
  p_title TEXT,
  p_description TEXT DEFAULT '',
  p_has_deadline BOOLEAN DEFAULT false,
  p_deadline_date TEXT DEFAULT NULL,
  p_bonus_points INT DEFAULT 0,
  p_assigned_member_ids BIGINT[] DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_lead RECORD;
  v_title TEXT := pg_catalog.btrim(COALESCE(p_title, ''));
  v_desc TEXT := pg_catalog.btrim(COALESCE(p_description, ''));
  v_bonus INT := COALESCE(p_bonus_points, 0);
  v_member_ids BIGINT[];
  v_whole_team BOOLEAN := false;
  v_tracking JSONB := '{}'::jsonb;
  v_mid BIGINT;
  v_task_id BIGINT;
BEGIN
  SELECT * INTO v_lead FROM public.assert_team_lead(p_member_id, p_device_token, p_team_id);

  IF pg_catalog.char_length(v_title) < 2 OR pg_catalog.char_length(v_title) > 200 THEN
    RAISE EXCEPTION 'INVALID_TITLE: عنوان المهمة لازم يكون بين 2 و 200 حرف.';
  END IF;
  IF v_title LIKE '[[WASLA_%' THEN
    RAISE EXCEPTION 'INVALID_TITLE: عنوان غير مسموح.';
  END IF;
  IF pg_catalog.char_length(v_desc) > 2000 THEN
    RAISE EXCEPTION 'INVALID_DESCRIPTION: وصف المهمة طويل جداً (الحد الأقصى 2000 حرف).';
  END IF;
  IF v_bonus < 0 OR v_bonus > 50 THEN
    RAISE EXCEPTION 'INVALID_BONUS: قيمة البونص لازم تكون بين 0 و 50.';
  END IF;

  -- إن لم يُحدد أعضاء معينين = كل أعضاء الفريق؛ وإلا التحقق أن كل عضو مختار داخل نفس الفريق فقط
  IF p_assigned_member_ids IS NULL OR COALESCE(pg_catalog.array_length(p_assigned_member_ids, 1), 0) = 0 THEN
    v_whole_team := true;
    SELECT ARRAY(
      SELECT itm.member_id
      FROM public.internal_team_members AS itm
      JOIN public.members AS m ON m.id = itm.member_id
      WHERE itm.team_id = p_team_id AND COALESCE(m.work_status, 'active') <> 'inactive'
      ORDER BY itm.member_id
    ) INTO v_member_ids;
  ELSE
    SELECT ARRAY(
      SELECT DISTINCT itm.member_id
      FROM public.internal_team_members AS itm
      WHERE itm.team_id = p_team_id
        AND itm.member_id = ANY(p_assigned_member_ids)
      ORDER BY itm.member_id
    ) INTO v_member_ids;
  END IF;

  IF COALESCE(pg_catalog.array_length(v_member_ids, 1), 0) = 0 THEN
    RAISE EXCEPTION 'NO_TEAM_MEMBERS: مفيش أعضاء متاحين في الفريق لإسناد المهمة.';
  END IF;

  FOREACH v_mid IN ARRAY v_member_ids LOOP
    v_tracking := v_tracking || pg_catalog.jsonb_build_object(
      v_mid::TEXT, pg_catalog.jsonb_build_object('status', 'pending')
    );
  END LOOP;

  PERFORM pg_catalog.set_config('wasla.audit_actor_role', 'team_lead', true);
  PERFORM pg_catalog.set_config('wasla.audit_actor_email', COALESCE(v_lead.lead_email, v_lead.lead_name), true);
  PERFORM pg_catalog.set_config('wasla.audit_actor_member_id', p_member_id::TEXT, true);

  INSERT INTO public.tasks (
    title, description, has_deadline, deadline_date,
    assigned_to, tracking, bonus_points, target_team_ids, created_by_team_id
  )
  VALUES (
    v_title,
    NULLIF(v_desc, ''),
    COALESCE(p_has_deadline, false),
    CASE WHEN COALESCE(p_has_deadline, false) THEN NULLIF(pg_catalog.btrim(COALESCE(p_deadline_date, '')), '') ELSE NULL END,
    (SELECT pg_catalog.jsonb_agg(x::TEXT) FROM pg_catalog.unnest(v_member_ids) AS x),
    v_tracking,
    v_bonus,
    CASE WHEN v_whole_team THEN ARRAY[p_team_id] ELSE ARRAY[]::BIGINT[] END,
    p_team_id
  )
  RETURNING id INTO v_task_id;

  RETURN pg_catalog.jsonb_build_object(
    'id', v_task_id,
    'title', v_title,
    'team_id', p_team_id,
    'assigned_count', pg_catalog.array_length(v_member_ids, 1)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.team_lead_create_task(BIGINT, TEXT, BIGINT, TEXT, TEXT, BOOLEAN, TEXT, INT, BIGINT[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.team_lead_create_task(BIGINT, TEXT, BIGINT, TEXT, TEXT, BOOLEAN, TEXT, INT, BIGINT[]) TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.team_lead_delete_task(
  p_member_id BIGINT,
  p_device_token TEXT,
  p_team_id BIGINT,
  p_task_id BIGINT
)
RETURNS BOOLEAN
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_lead RECORD;
  v_deleted INT := 0;
BEGIN
  SELECT * INTO v_lead FROM public.assert_team_lead(p_member_id, p_device_token, p_team_id);

  PERFORM pg_catalog.set_config('wasla.audit_actor_role', 'team_lead', true);
  PERFORM pg_catalog.set_config('wasla.audit_actor_email', COALESCE(v_lead.lead_email, v_lead.lead_name), true);
  PERFORM pg_catalog.set_config('wasla.audit_actor_member_id', p_member_id::TEXT, true);

  DELETE FROM public.tasks
  WHERE id = p_task_id
    AND (target_team_ids = ARRAY[p_team_id] OR created_by_team_id = p_team_id);

  GET DIAGNOSTICS v_deleted = ROW_COUNT;
  IF v_deleted = 0 THEN
    RAISE EXCEPTION 'TASK_DELETE_FORBIDDEN: يمكنك حذف المهام المخصصة لفريقك فقط.'
      USING ERRCODE = '42501';
  END IF;

  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.team_lead_delete_task(BIGINT, TEXT, BIGINT, BIGINT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.team_lead_delete_task(BIGINT, TEXT, BIGINT, BIGINT) TO anon, authenticated;

-- ============================================================================
-- 5. مراجعة تسليمات الفريق: طلب تعديل + اعتماد ومنح بونص + إلغاء اعتماد (لا استهداف للذات)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.team_lead_request_task_revision(
  p_member_id BIGINT,
  p_device_token TEXT,
  p_team_id BIGINT,
  p_task_id BIGINT,
  p_target_member_id BIGINT,
  p_feedback TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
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
$$;

REVOKE ALL ON FUNCTION public.team_lead_request_task_revision(BIGINT, TEXT, BIGINT, BIGINT, BIGINT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.team_lead_request_task_revision(BIGINT, TEXT, BIGINT, BIGINT, BIGINT, TEXT) TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.team_lead_approve_task_submission(
  p_member_id BIGINT,
  p_device_token TEXT,
  p_team_id BIGINT,
  p_task_id BIGINT,
  p_target_member_id BIGINT,
  p_bonus INT DEFAULT 0
)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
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
$$;

REVOKE ALL ON FUNCTION public.team_lead_approve_task_submission(BIGINT, TEXT, BIGINT, BIGINT, BIGINT, INT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.team_lead_approve_task_submission(BIGINT, TEXT, BIGINT, BIGINT, BIGINT, INT) TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.team_lead_revoke_task_approval(
  p_member_id BIGINT,
  p_device_token TEXT,
  p_team_id BIGINT,
  p_task_id BIGINT,
  p_target_member_id BIGINT,
  p_reason TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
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
$$;

REVOKE ALL ON FUNCTION public.team_lead_revoke_task_approval(BIGINT, TEXT, BIGINT, BIGINT, BIGINT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.team_lead_revoke_task_approval(BIGINT, TEXT, BIGINT, BIGINT, BIGINT, TEXT) TO anon, authenticated;

-- ============================================================================
-- 6. تقييم عضو في الفريق + إعلان للفريق + تذكيرات الفريق (Nudges)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.team_lead_add_evaluation(
  p_member_id BIGINT,
  p_device_token TEXT,
  p_team_id BIGINT,
  p_target_member_id BIGINT,
  p_title TEXT,
  p_grade TEXT,
  p_points INT DEFAULT 0,
  p_feedback TEXT DEFAULT ''
)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_lead RECORD;
  v_target_name TEXT;
  v_title TEXT := pg_catalog.btrim(COALESCE(p_title, ''));
  v_feedback TEXT := pg_catalog.btrim(COALESCE(p_feedback, ''));
  v_points INT := COALESCE(p_points, 0);
  v_note_id BIGINT;
  v_eval_id BIGINT;
BEGIN
  SELECT * INTO v_lead FROM public.assert_team_lead(p_member_id, p_device_token, p_team_id);
  v_target_name := public.assert_team_member_target(p_team_id, p_member_id, p_target_member_id, false);

  IF pg_catalog.char_length(v_title) < 2 OR pg_catalog.char_length(v_title) > 160 THEN
    RAISE EXCEPTION 'INVALID_TITLE: عنوان التقييم لازم يكون بين 2 و 160 حرف.';
  END IF;
  IF p_grade NOT IN ('excellent', 'very_good', 'good', 'needs_improvement', 'warning') THEN
    RAISE EXCEPTION 'INVALID_GRADE: تقدير غير صالح.';
  END IF;
  IF v_points < -10 OR v_points > 20 THEN
    RAISE EXCEPTION 'INVALID_POINTS: النقاط لازم تكون بين -10 و +20.';
  END IF;
  IF pg_catalog.char_length(v_feedback) > 2000 THEN
    RAISE EXCEPTION 'INVALID_FEEDBACK: الملاحظة أطول من 2000 حرف.';
  END IF;

  PERFORM pg_catalog.set_config('wasla.audit_actor_role', 'team_lead', true);
  PERFORM pg_catalog.set_config('wasla.audit_actor_email', COALESCE(v_lead.lead_email, v_lead.lead_name), true);
  PERFORM pg_catalog.set_config('wasla.audit_actor_member_id', p_member_id::TEXT, true);

  IF v_points <> 0 THEN
    INSERT INTO public.notes (text, author, author_role, date, target_member_id, target_name)
    VALUES (
      pg_catalog.format('[B:%s%s] تقييم فريق (%s): %s', CASE WHEN v_points > 0 THEN '+' ELSE '' END, v_points, v_lead.team_name, pg_catalog.regexp_replace(v_title, '\[B:[+-]?[0-9]{1,9}\]', '', 'gi')),
      v_lead.lead_name || ' (مسؤول ' || v_lead.team_name || ')',
      'team_lead',
      pg_catalog.to_char(pg_catalog.timezone('Africa/Cairo', pg_catalog.now()), 'YYYY-MM-DD'),
      p_target_member_id, v_target_name
    )
    RETURNING id INTO v_note_id;
  END IF;

  INSERT INTO public.member_evaluations (
    member_id, title, grade, points, feedback, evaluator_name, bonus_note_id, created_by
  )
  VALUES (
    p_target_member_id,
    v_title,
    p_grade,
    v_points,
    COALESCE(NULLIF(v_feedback, ''), v_title),
    pg_catalog.left(v_lead.lead_name || ' (مسؤول ' || v_lead.team_name || ')', 120),
    v_note_id,
    NULL
  )
  RETURNING id INTO v_eval_id;

  RETURN pg_catalog.jsonb_build_object('id', v_eval_id, 'member_id', p_target_member_id, 'points', v_points);
END;
$$;

REVOKE ALL ON FUNCTION public.team_lead_add_evaluation(BIGINT, TEXT, BIGINT, BIGINT, TEXT, TEXT, INT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.team_lead_add_evaluation(BIGINT, TEXT, BIGINT, BIGINT, TEXT, TEXT, INT, TEXT) TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.team_lead_create_announcement(
  p_member_id BIGINT,
  p_device_token TEXT,
  p_team_id BIGINT,
  p_title TEXT,
  p_content TEXT,
  p_priority TEXT DEFAULT 'normal',
  p_target_member_ids BIGINT[] DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_lead RECORD;
  v_title TEXT := pg_catalog.btrim(COALESCE(p_title, ''));
  v_content TEXT := pg_catalog.btrim(COALESCE(p_content, ''));
  v_priority TEXT := COALESCE(NULLIF(p_priority, ''), 'normal');
  v_member_ids BIGINT[];
  v_ann_id BIGINT;
BEGIN
  SELECT * INTO v_lead FROM public.assert_team_lead(p_member_id, p_device_token, p_team_id);

  IF pg_catalog.char_length(v_title) < 2 OR pg_catalog.char_length(v_title) > 200 THEN
    RAISE EXCEPTION 'INVALID_TITLE: عنوان الإعلان لازم يكون بين 2 و 200 حرف.';
  END IF;
  IF pg_catalog.char_length(v_content) < 2 OR pg_catalog.char_length(v_content) > 4000 THEN
    RAISE EXCEPTION 'INVALID_CONTENT: محتوى الإعلان لازم يكون بين 2 و 4000 حرف.';
  END IF;
  IF v_priority NOT IN ('low', 'normal', 'high', 'urgent') THEN
    v_priority := 'normal';
  END IF;

  IF p_target_member_ids IS NULL OR COALESCE(pg_catalog.array_length(p_target_member_ids, 1), 0) = 0 THEN
    SELECT ARRAY(
      SELECT itm.member_id FROM public.internal_team_members AS itm WHERE itm.team_id = p_team_id
    ) INTO v_member_ids;
  ELSE
    SELECT ARRAY(
      SELECT DISTINCT itm.member_id
      FROM public.internal_team_members AS itm
      WHERE itm.team_id = p_team_id AND itm.member_id = ANY(p_target_member_ids)
    ) INTO v_member_ids;
  END IF;

  PERFORM pg_catalog.set_config('wasla.audit_actor_role', 'team_lead', true);
  PERFORM pg_catalog.set_config('wasla.audit_actor_email', COALESCE(v_lead.lead_email, v_lead.lead_name), true);
  PERFORM pg_catalog.set_config('wasla.audit_actor_member_id', p_member_id::TEXT, true);

  INSERT INTO public.announcements (
    title, content, target_audience, priority, send_push, send_whatsapp, is_active, created_by
  )
  VALUES (
    v_title,
    v_content,
    pg_catalog.jsonb_build_object(
      'type', 'specific',
      'team_ids', pg_catalog.to_jsonb(ARRAY[p_team_id]),
      'member_ids', COALESCE(pg_catalog.to_jsonb(v_member_ids), '[]'::jsonb)
    ),
    v_priority,
    false,
    false,
    true,
    v_lead.lead_name || ' (مسؤول ' || v_lead.team_name || ')'
  )
  RETURNING id INTO v_ann_id;

  RETURN pg_catalog.jsonb_build_object('id', v_ann_id, 'team_id', p_team_id);
END;
$$;

REVOKE ALL ON FUNCTION public.team_lead_create_announcement(BIGINT, TEXT, BIGINT, TEXT, TEXT, TEXT, BIGINT[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.team_lead_create_announcement(BIGINT, TEXT, BIGINT, TEXT, TEXT, TEXT, BIGINT[]) TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.team_lead_nudge_members(
  p_member_id BIGINT,
  p_device_token TEXT,
  p_team_id BIGINT,
  p_task_id BIGINT,
  p_target_member_ids BIGINT[],
  p_message TEXT DEFAULT ''
)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_lead RECORD;
  v_msg TEXT := pg_catalog.btrim(COALESCE(p_message, ''));
  v_mid BIGINT;
  v_sent INT := 0;
  v_skipped INT := 0;
  v_recent BOOLEAN;
BEGIN
  SELECT * INTO v_lead FROM public.assert_team_lead(p_member_id, p_device_token, p_team_id);

  IF pg_catalog.char_length(v_msg) > 500 THEN
    RAISE EXCEPTION 'INVALID_MESSAGE: رسالة التذكير لازم متزيدش عن 500 حرف.';
  END IF;
  IF p_target_member_ids IS NULL OR COALESCE(pg_catalog.array_length(p_target_member_ids, 1), 0) = 0 THEN
    RAISE EXCEPTION 'NO_TARGETS: اختر عضواً واحداً على الأقل للتذكير.';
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
$$;

REVOKE ALL ON FUNCTION public.team_lead_nudge_members(BIGINT, TEXT, BIGINT, BIGINT, BIGINT[], TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.team_lead_nudge_members(BIGINT, TEXT, BIGINT, BIGINT, BIGINT[], TEXT) TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.get_member_nudges(
  p_member_id BIGINT,
  p_device_token TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_rows JSONB;
BEGIN
  PERFORM public.assert_member_device(p_member_id, p_device_token);

  SELECT COALESCE(pg_catalog.jsonb_agg(
    pg_catalog.jsonb_build_object(
      'id', n.id,
      'team_id', n.team_id,
      'team_name', t.name,
      'task_id', n.task_id,
      'task_title', tk.title,
      'lead_name', lm.full_name,
      'message', n.message,
      'read_at', n.read_at,
      'created_at', n.created_at
    ) ORDER BY n.created_at DESC
  ), '[]'::jsonb)
  INTO v_rows
  FROM public.team_lead_nudges AS n
  JOIN public.internal_teams AS t ON t.id = n.team_id
  JOIN public.tasks AS tk ON tk.id = n.task_id
  JOIN public.members AS lm ON lm.id = n.lead_member_id
  WHERE n.target_member_id = p_member_id
    AND n.created_at >= pg_catalog.now() - INTERVAL '14 days';

  RETURN v_rows;
END;
$$;

REVOKE ALL ON FUNCTION public.get_member_nudges(BIGINT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_member_nudges(BIGINT, TEXT) TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.mark_member_nudge_read(
  p_member_id BIGINT,
  p_device_token TEXT,
  p_nudge_id BIGINT
)
RETURNS BOOLEAN
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  PERFORM public.assert_member_device(p_member_id, p_device_token);

  UPDATE public.team_lead_nudges
  SET read_at = pg_catalog.now()
  WHERE id = p_nudge_id AND target_member_id = p_member_id AND read_at IS NULL;

  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.mark_member_nudge_read(BIGINT, TEXT, BIGINT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.mark_member_nudge_read(BIGINT, TEXT, BIGINT) TO anon, authenticated;

-- >>> backend/migrations/0032_admin_audit_log.sql <<<
-- 0032 — سجل التدقيق الإداري غير القابل للتعديل (Immutable Admin Audit Log)
-- • يوثّق تلقائياً كل إجراء إداري أو إجراء مسؤول فريق على مستوى قاعدة البيانات عبر Triggers
--   لا يمكن تجاوزها من الواجهة، مع حجب الأسرار (session_token / push_subscription).
-- • الجدول Append-Only: تريجر يمنع UPDATE / DELETE / TRUNCATE نهائياً.
-- • القراءة محصورة على المالك (Owner) فقط عبر get_admin_audit_logs().

CREATE TABLE IF NOT EXISTS public.admin_audit_logs (
  id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  occurred_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  actor_user_id UUID,
  actor_member_id BIGINT,
  actor_email TEXT,
  actor_role TEXT NOT NULL DEFAULT 'admin' CHECK (actor_role IN ('owner', 'admin', 'team_lead', 'system')),
  category TEXT NOT NULL CHECK (category IN (
    'members', 'tasks', 'bonus', 'evaluations', 'teams', 'announcements', 'whatsapp', 'admins', 'settings'
  )),
  action TEXT NOT NULL,
  target_type TEXT,
  target_id TEXT,
  target_label TEXT,
  summary TEXT NOT NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE INDEX IF NOT EXISTS idx_admin_audit_logs_occurred
  ON public.admin_audit_logs (occurred_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_admin_audit_logs_category
  ON public.admin_audit_logs (category, occurred_at DESC);
CREATE INDEX IF NOT EXISTS idx_admin_audit_logs_actor
  ON public.admin_audit_logs (actor_role, actor_email, occurred_at DESC);

ALTER TABLE public.admin_audit_logs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.admin_audit_logs FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON TABLE public.admin_audit_logs TO service_role;

-- منع التعديل أو الحذف أو الإفراغ نهائياً
CREATE OR REPLACE FUNCTION public.prevent_admin_audit_log_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  RAISE EXCEPTION 'AUDIT_LOG_IMMUTABLE: سجل التدقيق الإداري للقراءة والإضافة فقط ولا يمكن تعديله أو حذفه.'
    USING ERRCODE = '42501';
END;
$$;

REVOKE ALL ON FUNCTION public.prevent_admin_audit_log_mutation() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_admin_audit_logs_immutable ON public.admin_audit_logs;
CREATE TRIGGER trg_admin_audit_logs_immutable
  BEFORE UPDATE OR DELETE OR TRUNCATE ON public.admin_audit_logs
  FOR EACH STATEMENT
  EXECUTE FUNCTION public.prevent_admin_audit_log_mutation();

-- ============================================================================
-- 1. دالة التسجيل الداخلية (تحدد هوية المنفّذ تلقائياً من JWT أو سياق team_lead)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.record_admin_audit(
  p_category TEXT,
  p_action TEXT,
  p_target_type TEXT,
  p_target_id TEXT,
  p_target_label TEXT,
  p_summary TEXT,
  p_metadata JSONB DEFAULT '{}'::jsonb
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_ctx_role TEXT := NULLIF(pg_catalog.current_setting('wasla.audit_actor_role', true), '');
  v_ctx_email TEXT := NULLIF(pg_catalog.current_setting('wasla.audit_actor_email', true), '');
  v_ctx_mid TEXT := NULLIF(pg_catalog.current_setting('wasla.audit_actor_member_id', true), '');
  v_uid UUID := auth.uid();
  v_role TEXT := 'system';
  v_email TEXT := COALESCE(v_ctx_email, auth.jwt() ->> 'email');
  v_member_id BIGINT := CASE WHEN v_ctx_mid ~ '^[0-9]{1,18}$' THEN v_ctx_mid::BIGINT ELSE NULL END;
BEGIN
  IF v_ctx_role IN ('owner', 'admin', 'team_lead', 'system') THEN
    v_role := v_ctx_role;
  ELSIF v_uid IS NOT NULL THEN
    SELECT a.role INTO v_role FROM public.admin_accounts AS a WHERE a.user_id = v_uid;
    v_role := COALESCE(v_role, 'admin');
  END IF;

  INSERT INTO public.admin_audit_logs (
    actor_user_id, actor_member_id, actor_email, actor_role,
    category, action, target_type, target_id, target_label, summary, metadata
  )
  VALUES (
    v_uid,
    v_member_id,
    COALESCE(v_email, 'system'),
    v_role,
    p_category,
    p_action,
    p_target_type,
    p_target_id,
    pg_catalog.left(COALESCE(p_target_label, ''), 200),
    pg_catalog.left(COALESCE(p_summary, p_action), 500),
    COALESCE(p_metadata, '{}'::jsonb)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.record_admin_audit(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, JSONB) FROM PUBLIC, anon, authenticated;

-- ============================================================================
-- 2. تريجرز التدقيق التلقائية على الجداول الحساسة
-- ============================================================================
CREATE OR REPLACE FUNCTION public.trg_audit_members()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_changed TEXT[] := ARRAY[]::TEXT[];
  v_col TEXT;
  v_old JSONB;
  v_new JSONB;
BEGIN
  IF TG_OP = 'INSERT' THEN
    PERFORM public.record_admin_audit(
      'members', 'member.created', 'member', NEW.id::TEXT, NEW.full_name,
      'إضافة عضو جديد: ' || NEW.full_name,
      pg_catalog.jsonb_build_object('email', NEW.email)
    );
    RETURN NEW;
  ELSIF TG_OP = 'DELETE' THEN
    PERFORM public.record_admin_audit(
      'members', 'member.deleted', 'member', OLD.id::TEXT, OLD.full_name,
      'حذف عضو: ' || OLD.full_name,
      pg_catalog.jsonb_build_object('email', OLD.email)
    );
    RETURN OLD;
  ELSIF TG_OP = 'UPDATE' THEN
    -- تجاهل تحديثات البوابة العادية لـ push_subscription أو session_token فقط
    v_old := pg_catalog.to_jsonb(OLD) - 'session_token' - 'push_subscription';
    v_new := pg_catalog.to_jsonb(NEW) - 'session_token' - 'push_subscription';
    IF v_old IS NOT DISTINCT FROM v_new THEN
      RETURN NEW;
    END IF;
    FOR v_col IN SELECT pg_catalog.jsonb_object_keys(v_new) LOOP
      IF (v_old -> v_col) IS DISTINCT FROM (v_new -> v_col) THEN
        v_changed := pg_catalog.array_append(v_changed, v_col);
      END IF;
    END LOOP;
    -- لا نسجل إذا لم يكن هناك مستخدم أدمن ولا سياق team_lead (مثل تحديث العضو لملفه الشخصي)
    IF auth.uid() IS NOT NULL OR NULLIF(pg_catalog.current_setting('wasla.audit_actor_role', true), '') IS NOT NULL THEN
      PERFORM public.record_admin_audit(
        CASE WHEN 'bonus_infinite' = ANY(v_changed) THEN 'bonus' ELSE 'members' END,
        CASE WHEN 'bonus_infinite' = ANY(v_changed) THEN 'bonus.infinite_toggled' ELSE 'member.updated' END,
        'member', NEW.id::TEXT, NEW.full_name,
        'تحديث بيانات العضو ' || NEW.full_name,
        pg_catalog.jsonb_build_object('changed_fields', pg_catalog.to_jsonb(v_changed))
      );
    END IF;
    RETURN NEW;
  END IF;
  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION public.trg_audit_members() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_audit_members ON public.members;
CREATE TRIGGER trg_audit_members
  AFTER INSERT OR UPDATE OR DELETE ON public.members
  FOR EACH ROW EXECUTE FUNCTION public.trg_audit_members();

CREATE OR REPLACE FUNCTION public.trg_audit_tasks()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.title NOT LIKE '[[WASLA_%' THEN
      PERFORM public.record_admin_audit(
        'tasks', 'task.created', 'task', NEW.id::TEXT, NEW.title,
        'إنشاء مهمة: ' || NEW.title,
        pg_catalog.jsonb_build_object('bonus_points', COALESCE(NEW.bonus_points, 0), 'has_deadline', NEW.has_deadline)
      );
    END IF;
    RETURN NEW;
  ELSIF TG_OP = 'DELETE' THEN
    IF OLD.title NOT LIKE '[[WASLA_%' THEN
      PERFORM public.record_admin_audit(
        'tasks', 'task.deleted', 'task', OLD.id::TEXT, OLD.title,
        'حذف مهمة: ' || OLD.title, '{}'::jsonb
      );
    END IF;
    RETURN OLD;
  END IF;
  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION public.trg_audit_tasks() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_audit_tasks ON public.tasks;
CREATE TRIGGER trg_audit_tasks
  AFTER INSERT OR DELETE ON public.tasks
  FOR EACH ROW EXECUTE FUNCTION public.trg_audit_tasks();

CREATE OR REPLACE FUNCTION public.trg_audit_submission_events()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NEW.event_type IN ('revision_requested', 'approved', 'approval_revoked') THEN
    PERFORM public.record_admin_audit(
      'tasks',
      'task.' || NEW.event_type,
      'task',
      NEW.task_id::TEXT,
      'مهمة #' || NEW.task_id || ' · عضو #' || NEW.member_id,
      NEW.actor_name || ': ' || COALESCE(NULLIF(pg_catalog.left(NEW.message, 180), ''), NEW.event_type),
      pg_catalog.jsonb_build_object('member_id', NEW.member_id, 'round', NEW.round_number, 'actor_type', NEW.actor_type)
    );
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.trg_audit_submission_events() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_audit_submission_events ON public.task_submission_events;
CREATE TRIGGER trg_audit_submission_events
  AFTER INSERT ON public.task_submission_events
  FOR EACH ROW EXECUTE FUNCTION public.trg_audit_submission_events();

CREATE OR REPLACE FUNCTION public.trg_audit_bonus_notes()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_row RECORD;
BEGIN
  IF TG_OP = 'DELETE' THEN
    v_row := OLD;
  ELSE
    v_row := NEW;
  END IF;
  IF v_row.text ~ '\[B:[+-]?[0-9]{1,9}\]' THEN
    PERFORM public.record_admin_audit(
      'bonus',
      CASE WHEN TG_OP = 'DELETE' THEN 'bonus.note_deleted' ELSE 'bonus.adjusted' END,
      'member',
      COALESCE(v_row.target_member_id::TEXT, ''),
      COALESCE(v_row.target_name, ''),
      (CASE WHEN TG_OP = 'DELETE' THEN 'حذف بونص: ' ELSE 'تعديل بونص: ' END) || pg_catalog.left(v_row.text, 200),
      pg_catalog.jsonb_build_object('note_id', v_row.id, 'author', v_row.author)
    );
  END IF;
  RETURN v_row;
END;
$$;

REVOKE ALL ON FUNCTION public.trg_audit_bonus_notes() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_audit_bonus_notes ON public.notes;
CREATE TRIGGER trg_audit_bonus_notes
  AFTER INSERT OR DELETE ON public.notes
  FOR EACH ROW EXECUTE FUNCTION public.trg_audit_bonus_notes();

CREATE OR REPLACE FUNCTION public.trg_audit_simple_tables()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_cat TEXT := TG_ARGV[0];
  v_type TEXT := TG_ARGV[1];
  v_row JSONB := CASE WHEN TG_OP = 'DELETE' THEN pg_catalog.to_jsonb(OLD) ELSE pg_catalog.to_jsonb(NEW) END;
  v_id TEXT := COALESCE(v_row ->> 'id', v_row ->> 'user_id', '');
  v_label TEXT := COALESCE(v_row ->> 'title', v_row ->> 'name', v_row ->> 'platform_name', v_row ->> 'role', v_id);
BEGIN
  PERFORM public.record_admin_audit(
    v_cat,
    v_type || '.' || pg_catalog.lower(TG_OP),
    v_type,
    v_id,
    v_label,
    v_type || ' (' || TG_OP || '): ' || v_label,
    CASE WHEN v_type = 'whatsapp_campaign' THEN
      pg_catalog.jsonb_build_object('kind', v_row ->> 'kind', 'total_count', v_row -> 'total_count', 'target_type', v_row ->> 'target_type')
    WHEN v_type = 'admin_account' THEN
      pg_catalog.jsonb_build_object('role', v_row ->> 'role', 'permissions', v_row -> 'permissions')
    ELSE '{}'::jsonb END
  );
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$$;

REVOKE ALL ON FUNCTION public.trg_audit_simple_tables() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_audit_announcements ON public.announcements;
CREATE TRIGGER trg_audit_announcements
  AFTER INSERT OR DELETE ON public.announcements
  FOR EACH ROW EXECUTE FUNCTION public.trg_audit_simple_tables('announcements', 'announcement');

DROP TRIGGER IF EXISTS trg_audit_internal_teams ON public.internal_teams;
CREATE TRIGGER trg_audit_internal_teams
  AFTER INSERT OR UPDATE OR DELETE ON public.internal_teams
  FOR EACH ROW EXECUTE FUNCTION public.trg_audit_simple_tables('teams', 'internal_team');

DROP TRIGGER IF EXISTS trg_audit_evaluations ON public.member_evaluations;
CREATE TRIGGER trg_audit_evaluations
  AFTER INSERT OR DELETE ON public.member_evaluations
  FOR EACH ROW EXECUTE FUNCTION public.trg_audit_simple_tables('evaluations', 'evaluation');

DROP TRIGGER IF EXISTS trg_audit_admin_accounts ON public.admin_accounts;
CREATE TRIGGER trg_audit_admin_accounts
  AFTER INSERT OR UPDATE OR DELETE ON public.admin_accounts
  FOR EACH ROW EXECUTE FUNCTION public.trg_audit_simple_tables('admins', 'admin_account');

DROP TRIGGER IF EXISTS trg_audit_platform_settings ON public.platform_settings;
CREATE TRIGGER trg_audit_platform_settings
  AFTER UPDATE ON public.platform_settings
  FOR EACH ROW EXECUTE FUNCTION public.trg_audit_simple_tables('settings', 'platform_settings');

DROP TRIGGER IF EXISTS trg_audit_whatsapp_campaigns ON public.whatsapp_campaigns;
CREATE TRIGGER trg_audit_whatsapp_campaigns
  AFTER INSERT ON public.whatsapp_campaigns
  FOR EACH ROW EXECUTE FUNCTION public.trg_audit_simple_tables('whatsapp', 'whatsapp_campaign');

-- ============================================================================
-- 3. قراءة سجل التدقيق (للمالك Owner فقط)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.get_admin_audit_logs(
  p_category TEXT DEFAULT NULL,
  p_actor_email TEXT DEFAULT NULL,
  p_actor_role TEXT DEFAULT NULL,
  p_search TEXT DEFAULT NULL,
  p_from TIMESTAMPTZ DEFAULT NULL,
  p_to TIMESTAMPTZ DEFAULT NULL,
  p_limit INT DEFAULT 50,
  p_offset INT DEFAULT 0
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_limit INT := LEAST(GREATEST(COALESCE(p_limit, 50), 1), 200);
  v_offset INT := GREATEST(COALESCE(p_offset, 0), 0);
  v_search TEXT := NULLIF(pg_catalog.btrim(COALESCE(p_search, '')), '');
  v_rows JSONB;
  v_total BIGINT;
BEGIN
  IF NOT public.is_platform_owner() THEN
    RAISE EXCEPTION 'OWNER_ONLY: سجل التدقيق الإداري متاح لمالك المنصة فقط.'
      USING ERRCODE = '42501';
  END IF;

  SELECT pg_catalog.count(*) INTO v_total
  FROM public.admin_audit_logs AS l
  WHERE (p_category IS NULL OR p_category = '' OR l.category = p_category)
    AND (p_actor_email IS NULL OR p_actor_email = '' OR l.actor_email ILIKE '%' || p_actor_email || '%')
    AND (p_actor_role IS NULL OR p_actor_role = '' OR l.actor_role = p_actor_role)
    AND (p_from IS NULL OR l.occurred_at >= p_from)
    AND (p_to IS NULL OR l.occurred_at <= p_to)
    AND (v_search IS NULL OR l.summary ILIKE '%' || v_search || '%' OR l.target_label ILIKE '%' || v_search || '%' OR l.action ILIKE '%' || v_search || '%');

  SELECT COALESCE(pg_catalog.jsonb_agg(row_obj), '[]'::jsonb)
  INTO v_rows
  FROM (
    SELECT pg_catalog.jsonb_build_object(
      'id', l.id,
      'occurred_at', l.occurred_at,
      'actor_user_id', l.actor_user_id,
      'actor_member_id', l.actor_member_id,
      'actor_email', l.actor_email,
      'actor_role', l.actor_role,
      'category', l.category,
      'action', l.action,
      'target_type', l.target_type,
      'target_id', l.target_id,
      'target_label', l.target_label,
      'summary', l.summary,
      'metadata', l.metadata
    ) AS row_obj
    FROM public.admin_audit_logs AS l
    WHERE (p_category IS NULL OR p_category = '' OR l.category = p_category)
      AND (p_actor_email IS NULL OR p_actor_email = '' OR l.actor_email ILIKE '%' || p_actor_email || '%')
      AND (p_actor_role IS NULL OR p_actor_role = '' OR l.actor_role = p_actor_role)
      AND (p_from IS NULL OR l.occurred_at >= p_from)
      AND (p_to IS NULL OR l.occurred_at <= p_to)
      AND (v_search IS NULL OR l.summary ILIKE '%' || v_search || '%' OR l.target_label ILIKE '%' || v_search || '%' OR l.action ILIKE '%' || v_search || '%')
    ORDER BY l.occurred_at DESC, l.id DESC
    LIMIT v_limit OFFSET v_offset
  ) AS sub;

  RETURN pg_catalog.jsonb_build_object('total', v_total, 'rows', v_rows);
END;
$$;

REVOKE ALL ON FUNCTION public.get_admin_audit_logs(TEXT, TEXT, TEXT, TEXT, TIMESTAMPTZ, TIMESTAMPTZ, INT, INT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_admin_audit_logs(TEXT, TEXT, TEXT, TEXT, TIMESTAMPTZ, TIMESTAMPTZ, INT, INT) TO authenticated;

COMMIT;
