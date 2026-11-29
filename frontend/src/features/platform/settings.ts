/**
 * نموذج إعدادات المنصة (White-Label) — مصدر واحد للحقيقة في الواجهة.
 *
 * يطابق جدول public.platform_settings (هجرة 0024) حقلاً بحقل، والتحقق هنا
 * نسخة مطابقة لقيود CHECK في قاعدة البيانات حتى تظهر الأخطاء للمستخدم قبل الحفظ.
 *
 * وحدة نقية بلا اعتماديات — تُختبر مباشرة عبر node --test.
 */

export const THEME_PRESET_IDS = ['graphite', 'violet', 'ocean', 'emerald', 'teal', 'sunset', 'rose', 'gold', 'custom'] as const;
export type ThemePresetId = (typeof THEME_PRESET_IDS)[number];

export const SURFACE_STYLES = ['tinted', 'neutral'] as const;
export type SurfaceStyle = (typeof SURFACE_STYLES)[number];

export const RADIUS_SCALES = ['sharp', 'balanced', 'rounded', 'extra'] as const;
export type RadiusScale = (typeof RADIUS_SCALES)[number];

export const FONT_FAMILY_IDS = ['cairo', 'tajawal', 'ibm-plex-sans-arabic', 'noto-kufi-arabic', 'almarai', 'readex-pro', 'noto-sans-arabic'] as const;
export type FontFamilyId = (typeof FONT_FAMILY_IDS)[number];

export const THEME_MODES = ['light', 'dark', 'system'] as const;
export type DefaultThemeMode = (typeof THEME_MODES)[number];

export interface PlatformSettings {
  platform_name: string;
  short_name: string;
  latin_name: string;
  tagline: string;
  team_name: string;
  admin_signature: string;
  admin_portal_label: string;
  member_portal_label: string;
  assistant_name: string;
  owner_contact: string;
  support_email: string;
  footer_text: string;
  logo_url: string;
  logo_dark_url: string;
  theme_preset: ThemePresetId;
  primary_color: string;
  accent_color: string;
  surface_style: SurfaceStyle;
  radius_scale: RadiusScale;
  font_family: FontFamilyId;
  default_theme_mode: DefaultThemeMode;
  ambient_effects: boolean;
  is_configured: boolean;
  updated_at: string | null;
}

export type PlatformSettingsKey = keyof PlatformSettings;
/** الحقول القابلة للتعديل من شاشة الإعدادات (القائمة البيضاء نفسها في RPC) */
export type EditablePlatformSettings = Omit<PlatformSettings, 'is_configured' | 'updated_at'>;
export type PlatformSettingsPatch = Partial<EditablePlatformSettings>;

/**
 * الهوية المحايدة = أساس النسخة المفتوحة لأي فريق جديد (اسم عام، ألوان جرافيت، بدون شعار).
 * كل فريق بيحط هويته من «إعدادات المنصة»، والقيم دي لازم تفضل مطابقة لـ DEFAULT في هجرة 0024
 * ولأساس tokens.css (الجرافيت).
 * النصوص مختارة عشان تتقري صح في كل الجمل: «منصة الفريق»، «بوابة الفريق»، «فريق الإدارة».
 */
export const NEUTRAL_PLATFORM_SETTINGS: PlatformSettings = Object.freeze({
  platform_name: 'منصة الفريق',
  short_name: 'الفريق',
  latin_name: 'TEAM PLATFORM',
  tagline: 'إدارة المهام والأعضاء والتقييمات',
  team_name: 'فريق العمل',
  admin_signature: 'الإدارة',
  admin_portal_label: 'مركز العمليات',
  member_portal_label: 'بوابة الأعضاء',
  assistant_name: 'مساعد الفريق الذكي',
  owner_contact: '',
  support_email: '',
  footer_text: '',
  logo_url: '',
  logo_dark_url: '',
  theme_preset: 'graphite',
  primary_color: '#334155',
  accent_color: '#64748b',
  surface_style: 'neutral',
  radius_scale: 'rounded',
  font_family: 'cairo',
  default_theme_mode: 'light',
  ambient_effects: true,
  is_configured: false,
  updated_at: null,
}) as PlatformSettings;

export const EDITABLE_KEYS: ReadonlyArray<keyof EditablePlatformSettings> = [
  'platform_name', 'short_name', 'latin_name', 'tagline', 'team_name', 'admin_signature',
  'admin_portal_label', 'member_portal_label', 'assistant_name', 'owner_contact', 'support_email',
  'footer_text', 'logo_url', 'logo_dark_url', 'theme_preset', 'primary_color', 'accent_color',
  'surface_style', 'radius_scale', 'font_family', 'default_theme_mode', 'ambient_effects',
];

interface TextRule {
  min: number;
  max: number;
  label: string;
}

/** حدود الطول — مطابقة لقيود CHECK في 0024 */
export const TEXT_RULES: Readonly<Record<string, TextRule>> = {
  platform_name: { min: 2, max: 60, label: 'اسم المنصة' },
  short_name: { min: 1, max: 24, label: 'الاسم المختصر' },
  latin_name: { min: 0, max: 40, label: 'الاسم اللاتيني' },
  tagline: { min: 0, max: 120, label: 'وصف المنصة' },
  team_name: { min: 2, max: 60, label: 'اسم الفريق' },
  admin_signature: { min: 2, max: 60, label: 'توقيع الإدارة' },
  admin_portal_label: { min: 0, max: 40, label: 'وصف لوحة الإدارة' },
  member_portal_label: { min: 0, max: 40, label: 'اسم بوابة الأعضاء' },
  assistant_name: { min: 2, max: 40, label: 'اسم المساعد الذكي' },
  owner_contact: { min: 0, max: 80, label: 'جهة التواصل' },
  footer_text: { min: 0, max: 120, label: 'نص التذييل' },
};

const HEX_RE = /^#[0-9a-f]{6}$/;
const EMAIL_RE = /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/;
/** https مطلق أو مسار نسبي يبدأ بـ / (يمنع javascript: و data: و //host) — مطابق لـ CHECK في 0024 */
const URL_RE = /^(https:\/\/[^\s"'<>()\\]+|\/[^/\s"'<>()\\][^\s"'<>()\\]*)$/;

export function normalizeHex(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  let v = value.trim().toLowerCase();
  if (!v.startsWith('#')) v = `#${v}`;
  if (/^#[0-9a-f]{3}$/.test(v)) v = `#${v[1]}${v[1]}${v[2]}${v[2]}${v[3]}${v[3]}`;
  return HEX_RE.test(v) ? v : null;
}

export function isSafeAssetUrl(value: string): boolean {
  return value === '' || (value.length <= 2048 && URL_RE.test(value));
}

function oneOf<T extends string>(list: readonly T[], value: unknown, fallback: T): T {
  return typeof value === 'string' && (list as readonly string[]).includes(value) ? (value as T) : fallback;
}

function text(value: unknown, key: string, fallback: string): string {
  if (typeof value !== 'string') return fallback;
  const v = value.trim();
  const rule = TEXT_RULES[key];
  if (!rule) return v;
  if (v.length < rule.min || v.length > rule.max) return fallback;
  return v;
}

/**
 * يحوّل أي استجابة (من RPC أو من الكاش المحلي) إلى إعدادات سليمة 100%.
 * أي قيمة مفقودة أو تالفة ترجع للافتراضي — الواجهة لا تنكسر أبداً بسبب إعدادات سيئة.
 */
export function sanitizePlatformSettings(raw: unknown): PlatformSettings {
  return sanitizeWith(raw, DEFAULT_PLATFORM_SETTINGS);
}

function sanitizeWith(raw: unknown, d: PlatformSettings): PlatformSettings {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ...d };
  const r = raw as Record<string, unknown>;
  const url = (value: unknown, fallback: string) => {
    if (typeof value !== 'string') return fallback;
    const v = value.trim();
    return isSafeAssetUrl(v) ? v : fallback;
  };
  const email = typeof r.support_email === 'string' ? r.support_email.trim().toLowerCase() : '';
  return {
    platform_name: text(r.platform_name, 'platform_name', d.platform_name),
    short_name: text(r.short_name, 'short_name', d.short_name),
    latin_name: text(r.latin_name, 'latin_name', d.latin_name),
    tagline: text(r.tagline, 'tagline', d.tagline),
    team_name: text(r.team_name, 'team_name', d.team_name),
    admin_signature: text(r.admin_signature, 'admin_signature', d.admin_signature),
    admin_portal_label: text(r.admin_portal_label, 'admin_portal_label', d.admin_portal_label),
    member_portal_label: text(r.member_portal_label, 'member_portal_label', d.member_portal_label),
    assistant_name: text(r.assistant_name, 'assistant_name', d.assistant_name),
    owner_contact: text(r.owner_contact, 'owner_contact', d.owner_contact),
    support_email: email === '' || (email.length <= 120 && EMAIL_RE.test(email)) ? email : '',
    footer_text: text(r.footer_text, 'footer_text', d.footer_text),
    logo_url: url(r.logo_url, d.logo_url),
    logo_dark_url: url(r.logo_dark_url, d.logo_dark_url),
    theme_preset: oneOf(THEME_PRESET_IDS, r.theme_preset, d.theme_preset),
    primary_color: normalizeHex(r.primary_color) ?? d.primary_color,
    accent_color: normalizeHex(r.accent_color) ?? d.accent_color,
    surface_style: oneOf(SURFACE_STYLES, r.surface_style, d.surface_style),
    radius_scale: oneOf(RADIUS_SCALES, r.radius_scale, d.radius_scale),
    font_family: oneOf(FONT_FAMILY_IDS, r.font_family, d.font_family),
    default_theme_mode: oneOf(THEME_MODES, r.default_theme_mode, d.default_theme_mode),
    ambient_effects: typeof r.ambient_effects === 'boolean' ? r.ambient_effects : d.ambient_effects,
    is_configured: r.is_configured === true,
    updated_at: typeof r.updated_at === 'string' ? r.updated_at : null,
  };
}

export interface BrandDefaultsResult {
  settings: PlatformSettings;
  /** مفاتيح مش معروفة أو قيم مرفوضة من قواعد التحقق — البناء بيوقف لو فيه أي واحدة */
  invalid: string[];
}

/**
 * يدمج هوية حزمة وقت البناء (settings في frontend/branding/<اسم>/brand.json) فوق الهوية المحايدة.
 * كل قيمة بتعدي على نفس قواعد التحقق بتاعة الإعدادات؛ لو أي قيمة اترفضت بترجع في invalid
 * والنتيجة بتفضل المحايدة (vite.config.ts بيوقف البناء في الحالة دي).
 */
export function resolveBrandDefaults(brand: unknown): BrandDefaultsResult {
  const base = NEUTRAL_PLATFORM_SETTINGS;
  if (brand === null || brand === undefined) return { settings: base, invalid: [] };
  if (typeof brand !== 'object' || Array.isArray(brand)) return { settings: base, invalid: ['(settings must be an object)'] };
  const editable = new Set<string>(EDITABLE_KEYS);
  const entries = Object.entries(brand as Record<string, unknown>);
  const invalid = entries.filter(([key]) => !editable.has(key)).map(([key]) => key);
  const known = Object.fromEntries(entries.filter(([key]) => editable.has(key)));
  const merged = sanitizeWith({ ...base, ...known, is_configured: false, updated_at: null }, base);
  for (const [key, value] of Object.entries(known)) {
    const expected = key === 'primary_color' || key === 'accent_color' ? normalizeHex(value) : value;
    if (merged[key as keyof PlatformSettings] !== expected) invalid.push(key);
  }
  return { settings: invalid.length ? base : (Object.freeze(merged) as PlatformSettings), invalid };
}

/** بيتحقن وقت البناء من vite.config.ts (settings بتاعة BRAND_PACK أو null) — مش معرّف في اختبارات node */
declare const __BRAND_DEFAULTS__: unknown;

/**
 * القيم الافتراضية الفعلية للنسخة دي: المحايدة، أو هوية حزمة BRAND_PACK لو اتبنت بيها.
 * بتظهر قبل وصول الإعدادات من الخادم، ولو الصف ناقص/تالف، وفي زر «رجّع الافتراضي».
 */
export const DEFAULT_PLATFORM_SETTINGS: PlatformSettings = resolveBrandDefaults(
  typeof __BRAND_DEFAULTS__ === 'undefined' ? null : __BRAND_DEFAULTS__,
).settings;

/**
 * خطأ تحقق كـ«مفتاح ترجمة + معاملات» بدل نص عربي جاهز،
 * عشان الرسالة تظهر بلغة الواجهة الحالية (ar/en) والوحدة تفضل نقية.
 */
export interface ValidationError {
  key: string;
  params?: Record<string, string | number>;
}

export type ValidationErrors = Partial<Record<keyof EditablePlatformSettings, ValidationError>>;

/** تحقق صارم قبل الحفظ — يرجع خطأ مترجم لكل حقل غير صالح */
export function validatePlatformSettings(draft: EditablePlatformSettings): ValidationErrors {
  const errors: ValidationErrors = {};
  for (const [key, rule] of Object.entries(TEXT_RULES)) {
    const value = String(draft[key as keyof EditablePlatformSettings] ?? '').trim();
    const fieldLabel = rule.label;
    if (value.length < rule.min) {
      errors[key as keyof EditablePlatformSettings] = rule.min <= 1
        ? { key: '{p0} مطلوب.', params: { p0: fieldLabel } }
        : { key: '{p0} لازم يكون {p1} حروف على الأقل.', params: { p0: fieldLabel, p1: rule.min } };
    } else if (value.length > rule.max) {
      errors[key as keyof EditablePlatformSettings] = { key: '{p0} لازم ميزيدش عن {p1} حرف.', params: { p0: fieldLabel, p1: rule.max } };
    }
  }
  const email = draft.support_email.trim();
  if (email && (email.length > 120 || !EMAIL_RE.test(email))) {
    errors.support_email = { key: 'اكتب بريد إلكتروني صحيح أو سيبه فاضي.' };
  }
  const urlError: ValidationError = { key: 'الرابط لازم يبدأ بـ https:// أو يكون مسار داخلي يبدأ بـ /.' };
  if (!isSafeAssetUrl(draft.logo_url.trim())) errors.logo_url = urlError;
  if (!isSafeAssetUrl(draft.logo_dark_url.trim())) errors.logo_dark_url = urlError;
  if (!normalizeHex(draft.primary_color)) errors.primary_color = { key: 'اللون لازم يكون بصيغة Hex زي {p0}.', params: { p0: '#334155' } };
  if (!normalizeHex(draft.accent_color)) errors.accent_color = { key: 'اللون لازم يكون بصيغة Hex زي {p0}.', params: { p0: '#64748b' } };
  return errors;
}

/** يبني patch يحتوي الحقول المتغيرة فقط (بعد التطبيع) لإرساله لـ update_platform_settings */
export function diffPlatformSettings(base: EditablePlatformSettings, draft: EditablePlatformSettings): PlatformSettingsPatch {
  const patch: Record<string, unknown> = {};
  for (const key of EDITABLE_KEYS) {
    let next: unknown = draft[key];
    if (typeof next === 'string') next = next.trim();
    if (key === 'primary_color' || key === 'accent_color') next = normalizeHex(next) ?? next;
    if (key === 'support_email' && typeof next === 'string') next = next.toLowerCase();
    if (next !== base[key]) patch[key] = next;
  }
  return patch as PlatformSettingsPatch;
}

export function toEditable(settings: PlatformSettings): EditablePlatformSettings {
  const copy: Record<string, unknown> = {};
  for (const key of EDITABLE_KEYS) copy[key] = settings[key];
  return copy as unknown as EditablePlatformSettings;
}

/** نص التذييل الفعلي — الافتراضي: "اسم المنصة © السنة" */
export function resolveFooterText(settings: Pick<PlatformSettings, 'footer_text' | 'platform_name'>, year = new Date().getFullYear()): string {
  return settings.footer_text.trim() || `${settings.platform_name} © ${year}`;
}

/** عنوان تبويب المتصفح */
export function resolveDocumentTitle(settings: Pick<PlatformSettings, 'platform_name' | 'tagline'>): string {
  return settings.tagline.trim() ? `${settings.platform_name} — ${settings.tagline.trim()}` : settings.platform_name;
}

/** أول حرف ظاهر من الاسم (للشعار البديل) */
export function monogramOf(name: string): string {
  const clean = name.replace(/^(ال)/, '').trim();
  return Array.from(clean || name.trim())[0] ?? '•';
}

/** «مالك النظام» + جهة التواصل لو محددة — بديل الاسم الثابت القديم في رسائل الصلاحيات */
export function ownerContactLabel(settings: Pick<PlatformSettings, 'owner_contact'>): string {
  const contact = settings.owner_contact.trim();
  return contact ? `مالك النظام (${contact})` : 'مالك النظام';
}

/** اسم ورقة Excel صالح: بدون []:*?/\ وبحد أقصى 31 حرف */
export function safeSheetName(name: string): string {
  const clean = name.replace(/[[\]:*?/\\]/g, ' ').replace(/\s+/g, ' ').trim();
  return Array.from(clean || 'Sheet1').slice(0, 31).join('');
}

/** جزء لاتيني آمن لأسماء الملفات (مثلاً members-acme-2026-11-20.xlsx) */
export function fileSlug(settings: Pick<PlatformSettings, 'latin_name'>, fallback = 'platform'): string {
  const slug = settings.latin_name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 32);
  return slug || fallback;
}
