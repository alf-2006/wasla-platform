/**
 * نظام التصميم القابل للتخصيص — الثيمات الجاهزة، الخطوط، مقاييس الزوايا،
 * وبناء نص CSS الذي يُحقن في الصفحة (ويُخزَّن محلياً لمنع وميض الهوية القديمة).
 *
 * وحدة نقية — تُختبر مباشرة عبر node --test.
 */
import { generateTheme, type ContrastReport, type TokenMap } from './palette.ts';
import {
  NEUTRAL_PLATFORM_SETTINGS,
  type FontFamilyId,
  type PlatformSettings,
  type RadiusScale,
  type SurfaceStyle,
  type ThemePresetId,
} from './settings.ts';

export interface ThemePreset {
  id: Exclude<ThemePresetId, 'custom'>;
  label: string;
  primary: string;
  accent: string;
  surface: SurfaceStyle;
  /**
   * توكنز مضبوطة يدوياً بدل التوليد الآلي (اختياري). بتتطبق بس لو الألوان الثلاثة
   * مطابقة للـ preset بالظبط، ولازم تغطي نفس مفاتيح generateTheme (مضمون باختبار).
   */
  tokens?: { light: TokenMap; dark: TokenMap };
}

/** البنفسجي الأصلي (Cosmic Midnight في الداكن) — نفس القيم اللي كانت أساس tokens.css قبل الهوية المحايدة */
const VIOLET_CLASSIC_TOKENS: { light: TokenMap; dark: TokenMap } = {
  light: {
    '--primary': '#6d28d9',
    '--primary-hover': '#5b21b6',
    '--primary-foreground': '#ffffff',
    '--accent': '#f5f3ff',
    '--accent-foreground': '#5b21b6',
    '--brand-spark': '#8b5cf6',
    '--link': '#c4b5fd',
    '--link-text': '#6d28d9',
    '--ring': '#8b5cf6',
    '--sunken': '#f7f6fb',
    '--card-hover': '#faf8ff',
    '--shadow-ink': '#4c1d95',
    '--sidebar-primary': '#6d28d9',
    '--sidebar-primary-foreground': '#ffffff',
    '--sidebar-accent': '#f5f3ff',
    '--sidebar-accent-foreground': '#5b21b6',
    '--sidebar-ring': '#8b5cf6',
    '--inverse': '#01031b',
  },
  dark: {
    '--background': '#01031b',
    '--card': '#0a0d2b',
    '--popover': '#13173a',
    '--secondary': '#13173a',
    '--muted': '#0a0d2b',
    '--accent': '#17113e',
    '--accent-foreground': '#c4b5fd',
    '--primary': '#7c3aed',
    '--primary-hover': '#6d28d9',
    '--primary-foreground': '#ffffff',
    '--brand-spark': '#8b5cf6',
    '--link': '#c4b5fd',
    '--link-text': '#c4b5fd',
    '--ring': '#8b5cf6',
    '--inverse-foreground': '#01031b',
    '--attention-foreground': '#01031b',
    '--sunken': '#050722',
    '--elevated': '#0e1236',
    '--nav-glass': '#01031b',
    '--sidebar': '#0a0d2b',
    '--sidebar-primary': '#7c3aed',
    '--sidebar-primary-foreground': '#ffffff',
    '--sidebar-accent': '#17113e',
    '--sidebar-accent-foreground': '#c4b5fd',
    '--sidebar-ring': '#8b5cf6',
    '--card-hover': '#13173a',
    '--text-inverse': '#01031b',
    '--inverse': '#ffffff',
  },
};

export const THEME_PRESETS: readonly ThemePreset[] = [
  { id: 'graphite', label: 'جرافيت محايد', primary: '#334155', accent: '#64748b', surface: 'neutral' },
  { id: 'violet', label: 'بنفسجي', primary: '#6d28d9', accent: '#8b5cf6', surface: 'tinted', tokens: VIOLET_CLASSIC_TOKENS },
  { id: 'ocean', label: 'أزرق المحيط', primary: '#1d4ed8', accent: '#3b82f6', surface: 'tinted' },
  { id: 'emerald', label: 'زمردي', primary: '#047857', accent: '#10b981', surface: 'tinted' },
  { id: 'teal', label: 'فيروزي', primary: '#0f766e', accent: '#14b8a6', surface: 'tinted' },
  { id: 'sunset', label: 'برتقالي الغروب', primary: '#c2410c', accent: '#f97316', surface: 'tinted' },
  { id: 'rose', label: 'وردي', primary: '#be123c', accent: '#f43f5e', surface: 'tinted' },
  { id: 'gold', label: 'ذهبي', primary: '#a16207', accent: '#eab308', surface: 'tinted' },
];

export interface FontOption {
  id: FontFamilyId;
  label: string;
  /** أسماء الخط في font-family (قبل الاحتياطيات العامة) */
  stack: string;
  /** معامل family في Google Fonts — null = محمّل مسبقاً في index.html */
  google: string | null;
}

export const FONT_OPTIONS: readonly FontOption[] = [
  { id: 'cairo', label: 'Cairo — القاهرة', stack: '"Cairo Variable", "Cairo"', google: null },
  { id: 'tajawal', label: 'Tajawal — تجوال', stack: '"Tajawal"', google: 'Tajawal:wght@400;500;700;800;900' },
  { id: 'ibm-plex-sans-arabic', label: 'IBM Plex Sans Arabic', stack: '"IBM Plex Sans Arabic"', google: 'IBM+Plex+Sans+Arabic:wght@400;500;600;700' },
  { id: 'noto-kufi-arabic', label: 'Noto Kufi Arabic — كوفي', stack: '"Noto Kufi Arabic"', google: 'Noto+Kufi+Arabic:wght@400..900' },
  { id: 'almarai', label: 'Almarai — المراعي', stack: '"Almarai"', google: 'Almarai:wght@300;400;700;800' },
  { id: 'readex-pro', label: 'Readex Pro', stack: '"Readex Pro"', google: 'Readex+Pro:wght@400..700' },
  { id: 'noto-sans-arabic', label: 'Noto Sans Arabic', stack: '"Noto Sans Arabic"', google: 'Noto+Sans+Arabic:wght@400..900' },
];

export function fontOption(id: FontFamilyId): FontOption {
  return FONT_OPTIONS.find((f) => f.id === id) ?? FONT_OPTIONS[0];
}

export function fontStylesheetHref(id: FontFamilyId): string | null {
  const opt = fontOption(id);
  return opt.google ? `https://fonts.googleapis.com/css2?family=${opt.google}&display=swap` : null;
}

export interface RadiusOption {
  id: RadiusScale;
  label: string;
  /** قيم px لكل توكن استدارة (تشمل توكنز Tailwind: md/xl/2xl/3xl) */
  values: Record<string, number>;
}

/** 'rounded' = القيم الحالية في tokens.css و Tailwind (بدون أي override) */
export const RADIUS_OPTIONS: readonly RadiusOption[] = [
  { id: 'sharp', label: 'حادة', values: { '--radius': 6, '--radius-xs': 3, '--radius-sm': 4, '--radius-md': 3, '--radius-lg': 8, '--radius-xl': 5, '--radius-2xl': 6, '--radius-3xl': 8 } },
  { id: 'balanced', label: 'متوازنة', values: { '--radius': 10, '--radius-xs': 5, '--radius-sm': 8, '--radius-md': 4, '--radius-lg': 12, '--radius-xl': 8, '--radius-2xl': 10, '--radius-3xl': 14 } },
  { id: 'rounded', label: 'دائرية (الافتراضي)', values: { '--radius': 16, '--radius-xs': 8, '--radius-sm': 12, '--radius-md': 6, '--radius-lg': 20, '--radius-xl': 12, '--radius-2xl': 16, '--radius-3xl': 24 } },
  { id: 'extra', label: 'ناعمة جداً', values: { '--radius': 22, '--radius-xs': 10, '--radius-sm': 16, '--radius-md': 8, '--radius-lg': 26, '--radius-xl': 16, '--radius-2xl': 22, '--radius-3xl': 30 } },
];

export function radiusOption(id: RadiusScale): RadiusOption {
  return RADIUS_OPTIONS.find((r) => r.id === id) ?? RADIUS_OPTIONS[2];
}

export function presetById(id: ThemePresetId): ThemePreset | undefined {
  return THEME_PRESETS.find((p) => p.id === id);
}

type DesignInput = Pick<PlatformSettings, 'primary_color' | 'accent_color' | 'surface_style' | 'radius_scale' | 'font_family' | 'ambient_effects'>;

/**
 * هل ألوان الهوية مطابقة لأساس tokens.css (الجرافيت المحايد)؟ وقتها نترك tokens.css كما هي حرفياً.
 * المقارنة بالمحايد دايماً مش بالافتراضي الفعلي، لأن حزمة BRAND_PACK ممكن تغيّر الافتراضي
 * لكن tokens.css نفسها ثابتة في كل البنايات.
 */
export function usesDefaultColors(s: DesignInput): boolean {
  const d = NEUTRAL_PLATFORM_SETTINGS;
  return s.primary_color === d.primary_color && s.accent_color === d.accent_color && s.surface_style === d.surface_style;
}

type ColorInput = Pick<PlatformSettings, 'primary_color' | 'accent_color' | 'surface_style'>;

/** preset بتوكنز مضبوطة يدوياً لو الألوان مطابقة له بالظبط */
export function handcraftedPresetFor(s: ColorInput): ThemePreset | undefined {
  return THEME_PRESETS.find((p) => p.tokens && p.primary === s.primary_color && p.accent === s.accent_color && p.surface === s.surface_style);
}

/** توكنز الألوان للوضعين: المضبوطة يدوياً لو موجودة، وإلا المولّدة من محرك الألوان */
function colorTokens(s: ColorInput): { light: TokenMap; dark: TokenMap; report: ContrastReport | null } {
  const handcrafted = handcraftedPresetFor(s)?.tokens;
  if (handcrafted) return { light: { ...handcrafted.light }, dark: { ...handcrafted.dark }, report: null };
  return generateTheme(s.primary_color, s.accent_color, s.surface_style);
}

export interface ResolvedDesign {
  light: TokenMap;
  dark: TokenMap;
  shared: TokenMap;
  report: ContrastReport | null;
}

const EFFECT_TOKENS = ['--glow', '--glow-strong', '--ambient-glow', '--ambient-glow-strong', '--circuit'];

/** يحسب كل التوكنز المتغيرة عن الافتراضي */
export function resolveDesign(s: DesignInput): ResolvedDesign {
  let light: TokenMap = {};
  let dark: TokenMap = {};
  let report: ContrastReport | null = null;
  if (!usesDefaultColors(s)) {
    const theme = colorTokens(s);
    light = theme.light;
    dark = theme.dark;
    report = theme.report;
  }
  const shared: TokenMap = {};
  if (s.radius_scale !== 'rounded') {
    for (const [k, v] of Object.entries(radiusOption(s.radius_scale).values)) shared[k] = `${v}px`;
  }
  if (s.font_family !== 'cairo') shared['--brand-font'] = fontOption(s.font_family).stack;
  if (!s.ambient_effects) for (const k of EFFECT_TOKENS) shared[k] = 'transparent';
  return { light, dark, shared, report };
}

const declarations = (tokens: TokenMap) => Object.entries(tokens).map(([k, v]) => `${k}:${v};`).join('');

/**
 * يبني نص CSS للحقن.
 * :root:root يرفع الأولوية فوق tokens.css (:root و .dark) بدون !important.
 * كتلة الداكن تغطي كل مفاتيح الفاتح (مضمون باختبار) حتى لا يتسرب لون فاتح للداكن.
 */
export function buildThemeCss(s: DesignInput): string {
  const { light, dark, shared } = resolveDesign(s);
  const parts: string[] = [];
  if (Object.keys(light).length) parts.push(`:root:root{${declarations(light)}}`);
  if (Object.keys(dark).length) parts.push(`:root:root.dark,:root:root[data-theme="dark"]{${declarations(dark)}}`);
  if (Object.keys(shared).length) parts.push(`:root:root,:root:root.dark,:root:root[data-theme="dark"]{${declarations(shared)}}`);
  return parts.join('\n');
}

/**
 * توكنز معاينة لحاوية محلية (style inline) في شاشة الإعدادات قبل الحفظ.
 * الحاوية نفسها تحمل كلاس `theme-light-scope` أو `dark` فتأخذ قيم tokens.css الأساسية
 * (معزولة عن الهوية المحفوظة)، وهذه التوكنز تضيف فوقها مسودة المستخدم بالكامل.
 */
export function previewTokens(s: DesignInput, mode: 'light' | 'dark'): TokenMap {
  const tokens: TokenMap = {};
  if (!usesDefaultColors(s)) Object.assign(tokens, colorTokens(s)[mode]);
  for (const [k, v] of Object.entries(radiusOption(s.radius_scale).values)) tokens[k] = `${v}px`;
  tokens['--brand-font'] = fontOption(s.font_family).stack;
  if (!s.ambient_effects) for (const k of EFFECT_TOKENS) tokens[k] = 'transparent';
  return tokens;
}
