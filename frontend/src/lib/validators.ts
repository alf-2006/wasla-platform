// Kept dependency-free so security and profile logic can load this validator in Node
// as well as in Vite. The source keys intentionally mirror the app's i18n catalog.
const VALIDATOR_EN: Record<string, string> = {
  'الباسورد فاضي': 'Password is empty',
  'لازم الباسورد يكون 8 حروف على الأقل': 'Password must be at least 8 characters',
  'اكتب حروف كبيرة وصغيرة': 'Use uppercase and lowercase letters',
  'ضيف أرقام': 'Add numbers',
  'ضيف رموز خاصة': 'Add special symbols',
  'باسورد قوي': 'Strong password',
};
function translate(source: string): string {
  try {
    const locale = typeof window !== 'undefined' ? window.localStorage.getItem('wasla_locale_v1') : null;
    return locale === 'en' ? (VALIDATOR_EN[source] ?? source) : source;
  } catch {
    return source;
  }
}

/** التحقق من صحة البريد الإلكتروني */
export function isValidEmail(email: string): boolean {
  if (!email || typeof email !== 'string') return false;
  const trimmed = email.trim();
  if (trimmed.length > 254 || trimmed.includes('..')) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed);
}

/** تحويل الأرقام المشرقية/العربية إلى أرقام إنجليزية معيارية (ASCII) */
export function normalizeArabicDigits(str: string): string {
  if (!str || typeof str !== 'string') return '';
  return str
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 1632))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 1776));
}

/** التحقق من رقم الهاتف المصري */
export function isValidEgyptianPhone(phone: string): boolean {
  if (!phone || typeof phone !== 'string') return false;
  const cleaned = normalizeArabicDigits(phone).replace(/[\s\-()]/g, '');
  return /^(010|011|012|015)\d{8}$/.test(cleaned) || /^(\+20|0020)(10|11|12|15)\d{8}$/.test(cleaned);
}

/** تنظيف النصوص من المحارف الخطرة (XSS prevention) */
export function sanitizeText(text: string): string {
  if (!text || typeof text !== 'string') return '';
  return text.replace(/[<>]/g, '').replace(/javascript:/gi, '').replace(/on\w+=/gi, '').trim();
}

/** التحقق من قوة كلمة المرور مع رسائل تصلح للعربية والإنجليزية. */
export function checkPasswordStrength(password: string): { score: number; feedback: string; isStrong: boolean } {
  if (!password) return { score: 0, feedback: translate('الباسورد فاضي'), isStrong: false };
  let score = 0;
  const feedback: string[] = [];
  if (password.length >= 8) score += 1;
  else feedback.push(translate('لازم الباسورد يكون 8 حروف على الأقل'));
  if (password.length >= 12) score += 1;
  if (/[a-z]/.test(password) && /[A-Z]/.test(password)) score += 1;
  else feedback.push(translate('اكتب حروف كبيرة وصغيرة'));
  if (/\d/.test(password)) score += 1;
  else feedback.push(translate('ضيف أرقام'));
  if (/[!@#$%^&*(),.?":{}|<>]/.test(password)) score += 1;
  else feedback.push(translate('ضيف رموز خاصة'));
  const isStrong = score >= 4;
  const locale = typeof window !== 'undefined' ? window.localStorage.getItem('wasla_locale_v1') : null;
  return { score, feedback: isStrong ? translate('باسورد قوي') : feedback.join(locale === 'en' ? ', ' : '، '), isStrong };
}

/** التحقق من صحة URL */
export function isValidUrl(url: string): boolean {
  if (!url || typeof url !== 'string' || url.length > 2048) return false;
  try {
    return ['http:', 'https:'].includes(new URL(url.trim()).protocol);
  } catch {
    return false;
  }
}

/** إرجاع href آمن للعرض فقط — يقبل http/https حصراً. */
export function safeHref(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 2048) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    return parsed.href;
  } catch {
    return null;
  }
}

/** التأكد من معرّف رقمي موجب ضمن حد 32-bit */
export function isPositiveId(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value > 0 && value <= 2147483647;
}

/** تحديد حد نصي (للعرض في الواجهة) */
export function truncate(text: string, maxLength: number): string {
  if (!text || text.length <= maxLength) return text;
  return `${text.slice(0, maxLength)}...`;
}
