import { create } from 'zustand';

export type Theme = 'light' | 'dark';
/** الوضع الافتراضي للمنصة كما يحدده المالك من «إعدادات المنصة» */
export type ThemePreference = 'light' | 'dark' | 'system';

const STORAGE_KEY = 'tms_theme';
const LEGACY_KEY = 'theme';
/** يُخزَّن محلياً ليقرأه سكربت ما قبل الرسم في index.html (بدون انتظار الشبكة) */
export const DEFAULT_MODE_KEY = 'platform_default_theme_mode';

/** قيمة سليمة فقط — أي شيء آخر من localStorage يُفهم كـ light
    بدل قسر النوع `as Theme` الكاذب على سلسلة عشوائية */
export const parseTheme = (raw: string | null): Theme => (raw === 'dark' ? 'dark' : 'light');

function safeGet(key: string): string | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

/** اختيار المستخدم الصريح (لو ضغط زر تبديل الوضع قبل كده) */
export function readExplicitTheme(): Theme | null {
  const raw = safeGet(STORAGE_KEY) ?? safeGet(LEGACY_KEY);
  return raw === 'dark' || raw === 'light' ? raw : null;
}

function systemPrefersDark(): boolean {
  return typeof window !== 'undefined'
    && typeof window.matchMedia === 'function'
    && window.matchMedia('(prefers-color-scheme: dark)').matches;
}

export function resolvePreference(pref: ThemePreference): Theme {
  if (pref === 'system') return systemPrefersDark() ? 'dark' : 'light';
  return pref;
}

function readDefaultPreference(): ThemePreference {
  const raw = safeGet(DEFAULT_MODE_KEY);
  return raw === 'dark' || raw === 'light' || raw === 'system' ? raw : 'system';
}

function syncThemeColor(theme: Theme) {
  if (typeof document === 'undefined') return;
  const fallback = theme === 'dark' ? '#09090b' : '#ffffff';
  let background = fallback;
  try {
    background = getComputedStyle(document.documentElement).getPropertyValue('--background').trim() || fallback;
  } catch {
    // CSS may not be available during SSR or the earliest boot pass.
  }
  const media = `(prefers-color-scheme: ${theme})`;
  const meta = document.head.querySelector(`meta[name="theme-color"][media="${media}"]`) as HTMLMetaElement | null;
  if (meta) meta.content = background;
  const current = document.head.querySelector('meta[name="theme-color"]:not([media])') as HTMLMetaElement | null;
  if (current) current.content = background;
}

function applyToDocument(theme: Theme) {
  if (typeof document === 'undefined') return;
  document.documentElement.setAttribute('data-theme', theme);
  document.documentElement.classList.toggle('dark', theme === 'dark');
  syncThemeColor(theme);
}

interface ThemeState {
  theme: Theme;
  /** هل اختار المستخدم الوضع بنفسه؟ لو لا، يتبع الوضع الافتراضي الذي حدده مالك المنصة */
  explicit: boolean;
  defaultPreference: ThemePreference;
  setTheme: (t: Theme) => void;
  toggle: () => void;
  /** يطبّق الوضع الافتراضي للمنصة على من لم يختر وضعاً بنفسه (لا يكتب اختياراً صريحاً) */
  setDefaultPreference: (pref: ThemePreference) => void;
}

const explicitInitial = readExplicitTheme();
const defaultInitial = readDefaultPreference();
const initialTheme: Theme = explicitInitial ?? resolvePreference(defaultInitial);

applyToDocument(initialTheme);

/** الثيم مطابق للأصل: data-theme="dark" و class="dark" على عنصر <html> */
export const useThemeStore = create<ThemeState>((set, get) => ({
  theme: initialTheme,
  explicit: explicitInitial !== null,
  defaultPreference: defaultInitial,
  setTheme: (theme) => {
    try {
      localStorage.setItem(STORAGE_KEY, theme);
      localStorage.removeItem(LEGACY_KEY);
    } catch {
      // التخزين غير متاح (وضع خاص) — نطبّق الوضع للجلسة الحالية فقط
    }
    applyToDocument(theme);
    set({ theme, explicit: true });
  },
  toggle: () => get().setTheme(get().theme === 'dark' ? 'light' : 'dark'),
  setDefaultPreference: (pref) => {
    try {
      localStorage.setItem(DEFAULT_MODE_KEY, pref);
    } catch {
      // ignore
    }
    set({ defaultPreference: pref });
    if (!get().explicit) {
      const theme = resolvePreference(pref);
      applyToDocument(theme);
      set({ theme });
    }
  },
}));

// متابعة وضع نظام التشغيل لحظياً لو الافتراضي «حسب الجهاز» والمستخدم لم يختر بنفسه
if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
  const media = window.matchMedia('(prefers-color-scheme: dark)');
  const onChange = () => {
    const state = useThemeStore.getState();
    if (state.explicit || state.defaultPreference !== 'system') return;
    const theme = resolvePreference('system');
    applyToDocument(theme);
    useThemeStore.setState({ theme });
  };
  media.addEventListener?.('change', onChange);
}
