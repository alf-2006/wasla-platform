export const LOCALE_STORAGE_KEY = 'wasla_locale_v1';
export const LOCALES = ['ar', 'en'] as const;
export type Locale = (typeof LOCALES)[number];
export type LocaleDirection = 'rtl' | 'ltr';
export type TranslationParams = Record<string, string | number | boolean | null | undefined>;
export type PluralForms = {
  ar: {
    zero?: string;
    one?: string;
    two?: string;
    few?: string;
    many?: string;
    other: string;
  };
  en: {
    zero?: string;
    one: string;
    other: string;
  };
};

type LocaleListener = () => void;

/**
 * قاموس الإنجليزية بيتحمّل في chunk منفصل عند الحاجة بس (مستخدمين العربي — الأغلبية —
 * مش بينزّلوه خالص). قبل ما يتحمّل، الترجمة بترجع النص العربي المصدر زي المعتاد.
 */
let english: Record<string, unknown> = {};
let englishLoading: Promise<void> | null = null;
const listeners = new Set<LocaleListener>();
let activeLocale: Locale | null = null;
let storageListenerAttached = false;

export function isLocale(value: unknown): value is Locale {
  return value === 'ar' || value === 'en';
}

/** هل قاموس الإنجليزية متاح دلوقتي؟ */
export function hasEnglishDictionary(): boolean {
  return Object.keys(english).length > 0;
}

/** تحميل قاموس الإنجليزية مرة واحدة (idempotent). */
export function loadEnglishDictionary(): Promise<void> {
  if (hasEnglishDictionary()) return Promise.resolve();
  if (!englishLoading) {
    englishLoading = import('./en.json')
      .then((mod) => {
        english = (mod.default ?? mod) as Record<string, unknown>;
      })
      .catch(() => {
        // لو فشل التحميل (شبكة مقطوعة مثلاً) الترجمة بترجع للنص العربي المصدر
        englishLoading = null;
      });
  }
  return englishLoading;
}

/** بينتهي لما قاموس اللغة الحالية يبقى جاهز (مفيد للاختبارات وبوتات ما قبل الرسم). */
export function whenLocaleReady(locale: Locale = getLocale()): Promise<void> {
  return locale === 'en' ? loadEnglishDictionary() : Promise.resolve();
}

/** حقن قاموس جاهز (للاختبارات أو SSR) بدل التحميل الديناميكي. */
export function setEnglishDictionary(dictionary: Record<string, unknown>): void {
  english = dictionary;
  englishLoading = Promise.resolve();
}

export function directionForLocale(locale: Locale): LocaleDirection {
  return locale === 'ar' ? 'rtl' : 'ltr';
}

export function localeDirection(): LocaleDirection {
  return directionForLocale(getLocale());
}

function readStoredLocale(): Locale {
  try {
    if (typeof window === 'undefined') return 'ar';
    const stored = window.localStorage.getItem(LOCALE_STORAGE_KEY);
    return isLocale(stored) ? stored : 'ar';
  } catch {
    return 'ar';
  }
}

function notify(): void {
  const listenersSnapshot = Array.from(listeners);
  for (const listener of listenersSnapshot) {
    listener();
  }
}

export function syncDocumentLocale(locale: Locale = getLocale()): void {
  if (typeof document === 'undefined') return;
  document.documentElement.lang = locale;
  document.documentElement.dir = directionForLocale(locale);
}

function attachStorageListener(): void {
  if (storageListenerAttached || typeof window === 'undefined' || typeof window.addEventListener !== 'function') return;
  storageListenerAttached = true;
  window.addEventListener('storage', (event) => {
    if (event.key !== LOCALE_STORAGE_KEY) return;
    const next = event.newValue === null ? 'ar' : event.newValue;
    if (!isLocale(next) || next === getLocale()) return;
    activeLocale = next;
    syncDocumentLocale(next);
    notify();
  });
}

export function getLocale(): Locale {
  if (activeLocale === null) activeLocale = readStoredLocale();
  attachStorageListener();
  return activeLocale;
}

export function getServerLocale(): Locale {
  return 'ar';
}

export function subscribeLocale(listener: LocaleListener): () => void {
  attachStorageListener();
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function setLocale(locale: Locale): void {
  if (!isLocale(locale)) return;
  const changed = activeLocale !== locale;
  activeLocale = locale;
  try {
    if (typeof window !== 'undefined') window.localStorage.setItem(LOCALE_STORAGE_KEY, locale);
  } catch {
    // The UI still switches when storage is unavailable or blocked.
  }
  syncDocumentLocale(locale);
  if (!changed) return;
  // أول تحويل للإنجليزي: نحمّل القاموس ثم نعيد الرسم بالنصوص الإنجليزية
  if (locale === 'en' && !hasEnglishDictionary()) {
    notify();
    void loadEnglishDictionary().then(notify);
    return;
  }
  notify();
}

function interpolate(value: string, params?: TranslationParams): string {
  if (!params) return value;
  return value.replace(/\{([^{}]+)\}/g, (placeholder, key: string) => {
    if (!Object.prototype.hasOwnProperty.call(params, key)) return placeholder;
    return params[key] == null ? '' : String(params[key]);
  });
}

export function translateForLocale(source: string | null | undefined, locale: Locale, params?: TranslationParams): string {
  if (source == null) return '';
  const translated = locale === 'en' && typeof english[source] === 'string' ? english[source] as string : source;
  return interpolate(translated, params);
}

function localeNumberTag(locale: Locale): string {
  return locale === 'ar' ? 'ar-EG-u-nu-latn' : 'en-US';
}

/** Format a number with the app's Latin-digit locale conventions. */
export function formatNumber(value: number, options?: Intl.NumberFormatOptions): string {
  try {
    return new Intl.NumberFormat(localeNumberTag(getLocale()), options).format(value);
  } catch {
    return String(value);
  }
}

/** Format a list with a native conjunction/disjunction, with a small fallback for older runtimes. */
export function formatList(items: readonly string[], type: 'conjunction' | 'disjunction' = 'conjunction'): string {
  if (items.length < 2) return items.join('');

  const locale = getLocale();
  try {
    return new Intl.ListFormat(localeNumberTag(locale), { type }).format(items);
  } catch {
    const separator = locale === 'ar' ? '، ' : ', ';
    const connector = locale === 'ar'
      ? type === 'disjunction' ? 'أو ' : 'و '
      : type === 'disjunction' ? 'or ' : 'and ';
    return `${items.slice(0, -1).join(separator)}${separator}${connector}${items[items.length - 1]}`;
  }
}

type PluralCategory = 'zero' | 'one' | 'two' | 'few' | 'many' | 'other';

function selectPluralCategory(count: number, locale: Locale): PluralCategory | null {
  if (typeof Intl === 'undefined' || typeof Intl.PluralRules !== 'function') return null;
  try {
    return new Intl.PluralRules(locale).select(count) as PluralCategory;
  } catch {
    return null;
  }
}

/** Select and interpolate a self-contained plural form for the active locale. */
export function translatePlural(count: number, forms: PluralForms, params?: TranslationParams): string {
  const locale = getLocale();
  const localizedForms: Record<string, string | undefined> = forms[locale];
  const category = selectPluralCategory(count, locale);
  let template: string | undefined;

  if (category === null) {
    template = count === 1 ? localizedForms.one : localizedForms.other;
  } else if (locale === 'en' && count === 0 && forms.en.zero !== undefined) {
    template = forms.en.zero;
  } else {
    template = localizedForms[category];
  }

  return interpolate(template ?? localizedForms.other ?? '', {
    ...params,
    count: formatNumber(count),
  });
}

/** Translate an Arabic source string using the currently selected locale. */
export function translate(source: string | null | undefined, params?: TranslationParams): string {
  return translateForLocale(source, getLocale(), params);
}
