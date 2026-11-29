import { create } from 'zustand';
import { DEFAULT_PLATFORM_SETTINGS, sanitizePlatformSettings, type PlatformSettings } from './settings';

/** نسخة محلية من آخر إعدادات وصلت من الخادم — تُعرض فوراً في الزيارات التالية */
export const PLATFORM_CACHE_KEY = 'platform_settings_cache_v1';

type Source = 'default' | 'cache' | 'server';

function readCache(): PlatformSettings | null {
  try {
    if (typeof window === 'undefined') return null;
    const raw = window.localStorage.getItem(PLATFORM_CACHE_KEY);
    return raw ? sanitizePlatformSettings(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}

function writeCache(settings: PlatformSettings) {
  try {
    window.localStorage.setItem(PLATFORM_CACHE_KEY, JSON.stringify(settings));
  } catch {
    // التخزين ممتلئ أو غير متاح — مش مشكلة، هنجيب من الخادم المرة الجاية
  }
}

interface PlatformState {
  settings: PlatformSettings;
  source: Source;
  setSettings: (raw: unknown) => void;
}

const cached = readCache();

export const usePlatformStore = create<PlatformState>((set) => ({
  settings: cached ?? { ...DEFAULT_PLATFORM_SETTINGS },
  source: cached ? 'cache' : 'default',
  setSettings: (raw) => {
    const settings = sanitizePlatformSettings(raw);
    writeCache(settings);
    set({ settings, source: 'server' });
  },
}));

/** وصول متزامن للكود خارج React (الإشعارات، رسائل واتساب، الملفات المصدّرة...) */
export function getPlatformSettings(): PlatformSettings {
  return usePlatformStore.getState().settings;
}

/** هوك المكونات — يعيد الإعدادات الحالية ويعيد الرسم عند تغييرها */
export function usePlatform(): PlatformSettings {
  return usePlatformStore((s) => s.settings);
}
