/**
 * محرك ألوان نظام التصميم — يحوّل لون الهوية (ولون التمييز) إلى توكنز كاملة
 * للوضعين الفاتح والداكن، مع ضمان تباين WCAG تلقائياً:
 *   • نص الأزرار على اللون الأساسي ≥ 4.5:1 (أبيض أو داكن حسب الأنسب)
 *   • اللون الأساسي كأيقونات/عناصر واجهة على الخلفية ≥ 3:1
 *   • نصوص الروابط والنص المميز ≥ 4.5:1
 *
 * وحدة نقية بلا اعتماديات — تُختبر مباشرة عبر node --test.
 */

export interface Rgb { r: number; g: number; b: number }
export interface Hsl { h: number; s: number; l: number }

export const WHITE = '#ffffff';
export const INK = '#0f172a';

export function hexToRgb(hex: string): Rgb {
  const clean = hex.replace('#', '');
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
  const n = Number.parseInt(full, 16);
  if (!/^[0-9a-fA-F]{6}$/.test(full) || Number.isNaN(n)) return { r: 0, g: 0, b: 0 };
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}

export function rgbToHex({ r, g, b }: Rgb): string {
  const to = (v: number) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0');
  return `#${to(r)}${to(g)}${to(b)}`;
}

export function rgbToHsl({ r, g, b }: Rgb): Hsl {
  const rn = r / 255, gn = g / 255, bn = b / 255;
  const max = Math.max(rn, gn, bn), min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  let h = 0, s = 0;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    if (max === rn) h = (gn - bn) / d + (gn < bn ? 6 : 0);
    else if (max === gn) h = (bn - rn) / d + 2;
    else h = (rn - gn) / d + 4;
    h /= 6;
  }
  return { h: h * 360, s: s * 100, l: l * 100 };
}

export function hslToRgb({ h, s, l }: Hsl): Rgb {
  const hn = (((h % 360) + 360) % 360) / 360;
  const sn = Math.min(100, Math.max(0, s)) / 100;
  const ln = Math.min(100, Math.max(0, l)) / 100;
  if (sn === 0) return { r: ln * 255, g: ln * 255, b: ln * 255 };
  const q = ln < 0.5 ? ln * (1 + sn) : ln + sn - ln * sn;
  const p = 2 * ln - q;
  const hue = (t: number) => {
    let x = t;
    if (x < 0) x += 1;
    if (x > 1) x -= 1;
    if (x < 1 / 6) return p + (q - p) * 6 * x;
    if (x < 1 / 2) return q;
    if (x < 2 / 3) return p + (q - p) * (2 / 3 - x) * 6;
    return p;
  };
  return { r: hue(hn + 1 / 3) * 255, g: hue(hn) * 255, b: hue(hn - 1 / 3) * 255 };
}

export const hexToHsl = (hex: string): Hsl => rgbToHsl(hexToRgb(hex));
export const hslToHex = (hsl: Hsl): string => rgbToHex(hslToRgb(hsl));

/** مزج لونين: t = نسبة اللون الأول (0..1) */
export function mix(a: string, b: string, t: number): string {
  const x = hexToRgb(a), y = hexToRgb(b);
  return rgbToHex({ r: x.r * t + y.r * (1 - t), g: x.g * t + y.g * (1 - t), b: x.b * t + y.b * (1 - t) });
}

export function relativeLuminance(hex: string): number {
  const { r, g, b } = hexToRgb(hex);
  const ch = (v: number) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * ch(r) + 0.7152 * ch(g) + 0.0722 * ch(b);
}

export function contrastRatio(a: string, b: string): number {
  const la = relativeLuminance(a), lb = relativeLuminance(b);
  const [hi, lo] = la > lb ? [la, lb] : [lb, la];
  return (hi + 0.05) / (lo + 0.05);
}

/**
 * يعدّل إضاءة اللون (مع الحفاظ على درجته) حتى يحقق التباين المطلوب مقابل خلفية.
 * direction = 'auto' يختار الاتجاه الأبعد عن الخلفية.
 */
export function ensureContrast(color: string, background: string, target: number, direction: 'darken' | 'lighten' | 'auto' = 'auto'): string {
  if (contrastRatio(color, background) >= target) return color;
  const dir = direction === 'auto' ? (relativeLuminance(background) > 0.18 ? 'darken' : 'lighten') : direction;
  const hsl = hexToHsl(color);
  for (let step = 1; step <= 100; step += 1) {
    const l = dir === 'darken' ? hsl.l - step : hsl.l + step;
    if (l < 0 || l > 100) break;
    const candidate = hslToHex({ ...hsl, l });
    if (contrastRatio(candidate, background) >= target) return candidate;
  }
  return dir === 'darken' ? INK : WHITE;
}

/** لون النص الأنسب فوق خلفية: أبيض إن حقق 4.5:1، وإلا الأعلى تبايناً */
export function readableOn(background: string): string {
  if (contrastRatio(WHITE, background) >= 4.5) return WHITE;
  return contrastRatio(INK, background) >= contrastRatio(WHITE, background) ? INK : WHITE;
}

/**
 * يضمن زر مقروء: لون خلفية الزر + لون نصه بتباين ≥ 4.5:1،
 * مع الحفاظ على تباين الزر نفسه ≥ 3:1 مقابل خلفية الصفحة.
 * الأولوية لنص أبيض (أقرب لهوية الفريق)، ثم نص داكن، ثم تعديل إضاءة الزر.
 */
export function buttonPair(color: string, pageBackground: string): { bg: string; fg: string } {
  if (contrastRatio(WHITE, color) >= 4.5) return { bg: color, fg: WHITE };
  const pageIsLight = relativeLuminance(pageBackground) > 0.18;
  if (pageIsLight) {
    if (contrastRatio(INK, color) >= 4.5) return { bg: color, fg: INK };
    return { bg: ensureContrast(color, WHITE, 4.5, 'darken'), fg: WHITE };
  }
  // صفحة داكنة: نجرب نغمّق الزر لحد ما الأبيض يبقى مقروء من غير ما الزر يختفي في الخلفية
  const hsl = hexToHsl(color);
  for (let step = 1; step <= 60; step += 1) {
    const candidate = hslToHex({ ...hsl, l: hsl.l - step });
    if (contrastRatio(candidate, pageBackground) < 3) break;
    if (contrastRatio(WHITE, candidate) >= 4.5) return { bg: candidate, fg: WHITE };
  }
  if (contrastRatio(INK, color) >= 4.5) return { bg: color, fg: INK };
  return { bg: ensureContrast(color, INK, 4.5, 'lighten'), fg: INK };
}

function shiftL(hex: string, delta: number): string {
  const hsl = hexToHsl(hex);
  return hslToHex({ ...hsl, l: Math.min(100, Math.max(0, hsl.l + delta)) });
}

function tone(h: number, s: number, l: number): string {
  return hslToHex({ h, s, l });
}

export type TokenMap = Record<string, string>;

export interface GeneratedTheme {
  light: TokenMap;
  dark: TokenMap;
  /** تقرير التباين لعرضه في شاشة الإعدادات */
  report: ContrastReport;
}

export interface ContrastCheck {
  label: string;
  ratio: number;
  target: number;
  pass: boolean;
}

export interface ContrastReport {
  checks: ContrastCheck[];
  /** هل اضطر المحرك لتعديل اللون الأساسي ليصبح مقروءاً على الخلفية الفاتحة؟ */
  primaryAdjustedLight: boolean;
  primaryAdjustedDark: boolean;
}

/**
 * يولّد توكنز اللون للوضعين.
 * @param primary لون الهوية الأساسي (#rrggbb)
 * @param accent لون التمييز/الشرارة (#rrggbb)
 * @param surface 'tinted' = أسطح مائلة لدرجة الهوية، 'neutral' = رماديات محايدة
 */
export function generateTheme(primary: string, accent: string, surface: 'tinted' | 'neutral'): GeneratedTheme {
  const base = hexToHsl(primary);
  const hue = base.h;
  const tinted = surface === 'tinted';
  // الألوان شبه الرمادية (تشبع منخفض جداً) تُعامل كأسطح محايدة حتى لا تظهر درجات عشوائية
  const sat = base.s < 8 ? 0 : base.s;

  // ── الوضع الفاتح ─────────────────────────────────────────
  const lightBg = WHITE;
  const lightButton = buttonPair(ensureContrast(primary, lightBg, 3, 'darken'), lightBg);
  const lp = lightButton.bg;
  const lpFg = lightButton.fg;
  const lpHover = lpFg === WHITE ? shiftL(lp, -7) : shiftL(lp, -6);
  const lAccent = mix(lp, WHITE, 0.07);
  const lAccentFg = ensureContrast(shiftL(lp, -8), lAccent, 6, 'darken');
  const lSpark = accent;
  const lLinkText = ensureContrast(lp, lightBg, 4.5, 'darken');
  const lLink = mix(accent, WHITE, 0.5);
  const lSunken = tinted ? mix(lp, WHITE, 0.035) : '#f6f7f9';
  const lCardHover = tinted ? mix(lp, WHITE, 0.025) : '#f8fafc';
  const lInk = tone(hue, Math.min(90, sat), 35);

  const light: TokenMap = {
    '--primary': lp,
    '--primary-hover': lpHover,
    '--primary-foreground': lpFg,
    '--accent': lAccent,
    '--accent-foreground': lAccentFg,
    '--brand-spark': lSpark,
    '--link': lLink,
    '--link-text': lLinkText,
    '--ring': accent,
    '--sunken': lSunken,
    '--card-hover': lCardHover,
    '--shadow-ink': lInk,
    '--sidebar-primary': lp,
    '--sidebar-primary-foreground': lpFg,
    '--sidebar-accent': lAccent,
    '--sidebar-accent-foreground': lAccentFg,
    '--sidebar-ring': accent,
  };

  // ── الوضع الداكن ─────────────────────────────────────────
  const ds = tinted ? Math.min(70, Math.max(sat * 0.75, sat > 0 ? 35 : 0)) : 0;
  const dBg = tinted ? tone(hue, ds, 5.5) : '#09090b';
  const dSunken = tinted ? tone(hue, ds, 7.5) : '#0c0c0f';
  const dCard = tinted ? tone(hue, ds * 0.85, 10) : '#141417';
  const dElevated = tinted ? tone(hue, ds * 0.8, 13.5) : '#1a1a1f';
  const dPopover = tinted ? tone(hue, ds * 0.75, 15) : '#1f1f24';
  const dAccent = tinted ? tone(hue, Math.min(60, Math.max(sat * 0.6, sat > 0 ? 30 : 0)), 15.5) : mix(primary, '#141417', 0.2);
  // اللون الأساسي في الداكن: أفتح قليلاً، ومقروء كعنصر واجهة على الخلفية
  const darkButton = buttonPair(ensureContrast(shiftL(primary, 5), dBg, 3, 'lighten'), dBg);
  const dpBase = darkButton.bg;
  const dpFg = darkButton.fg;
  const dpHover = dpFg === WHITE ? shiftL(dpBase, -6) : shiftL(dpBase, 6);
  const dLink = ensureContrast(mix(accent, WHITE, 0.5), dCard, 4.5, 'lighten');
  const dAccentFg = ensureContrast(mix(primary, WHITE, 0.4), dAccent, 7, 'lighten');
  const dSpark = ensureContrast(accent, dBg, 3, 'lighten');

  const dark: TokenMap = {
    '--background': dBg,
    '--card': dCard,
    '--popover': dPopover,
    '--secondary': dPopover,
    '--muted': dCard,
    '--accent': dAccent,
    '--accent-foreground': dAccentFg,
    '--primary': dpBase,
    '--primary-hover': dpHover,
    '--primary-foreground': dpFg,
    '--brand-spark': dSpark,
    '--link': dLink,
    '--link-text': dLink,
    '--ring': dSpark,
    '--inverse-foreground': dBg,
    '--attention-foreground': dBg,
    '--sunken': dSunken,
    '--elevated': dElevated,
    '--nav-glass': dBg,
    '--sidebar': dCard,
    '--sidebar-primary': dpBase,
    '--sidebar-primary-foreground': dpFg,
    '--sidebar-accent': dAccent,
    '--sidebar-accent-foreground': dAccentFg,
    '--sidebar-ring': dSpark,
    '--card-hover': dPopover,
    '--text-inverse': dBg,
  };

  const check = (label: string, fg: string, bg: string, target: number): ContrastCheck => {
    const ratio = Math.round(contrastRatio(fg, bg) * 100) / 100;
    return { label, ratio, target, pass: ratio >= target };
  };

  return {
    light,
    dark,
    report: {
      checks: [
        check('نص الأزرار (فاتح)', lpFg, lp, 4.5),
        check('الروابط على الأبيض', lLinkText, lightBg, 4.5),
        check('العناصر النشطة في القوائم (فاتح)', lAccentFg, lAccent, 4.5),
        check('نص الأزرار (داكن)', dpFg, dpBase, 4.5),
        check('الروابط في الوضع الداكن', dLink, dCard, 4.5),
        check('العناصر النشطة في القوائم (داكن)', dAccentFg, dAccent, 4.5),
      ],
      primaryAdjustedLight: lp.toLowerCase() !== primary.toLowerCase(),
      primaryAdjustedDark: contrastRatio(shiftL(primary, 5), dBg) < 3,
    },
  };
}
