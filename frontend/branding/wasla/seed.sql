-- هوية «وصلة تك» — بترجّع النشر الحالي لنفس شكله قبل ما الهوية الافتراضية تبقى محايدة.
-- شغّله مرة واحدة في Supabase SQL Editor بعد تطبيق backend/migrations/0024_platform_customization.sql
-- (آمن للتكرار، وبيكتب فوق إعدادات المنصة الحالية بقيم وصلة).
-- محتاج كمان build الواجهة بـ BRAND_PACK=wasla علشان /wasla-logo.png و/wasla-logo.svg وأيقونات وصلة تكون موجودة.
INSERT INTO public.platform_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

UPDATE public.platform_settings SET
  platform_name = 'وصلة تك',
  short_name = 'وصلة',
  latin_name = 'WASLA TECH',
  tagline = 'نظام إدارة الفريق',
  team_name = 'فريق وصلة',
  admin_signature = 'إدارة وصلة',
  admin_portal_label = 'مركز العمليات',
  member_portal_label = 'بوابة الأعضاء',
  assistant_name = 'مساعد وصلة الذكي',
  logo_url = '/wasla-logo.png',
  logo_dark_url = '/wasla-logo.svg',
  theme_preset = 'violet',
  primary_color = '#6d28d9',
  accent_color = '#8b5cf6',
  surface_style = 'tinted',
  radius_scale = 'rounded',
  font_family = 'cairo',
  default_theme_mode = 'light',
  ambient_effects = true,
  is_configured = true,
  updated_at = now()
WHERE id = 1;
