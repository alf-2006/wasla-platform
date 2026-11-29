/**
 * تطبيق إعدادات المنصة على المستند: نص CSS للثيم، خط الهوية، عنوان التبويب،
 * أيقونة الموقع، ألوان شريط المتصفح — مع حفظ نسخة «إقلاع» يقرأها سكربت ما قبل الرسم
 * في index.html حتى لا تظهر هوية افتراضية للحظة قبل تحميل الإعدادات.
 */
import { buildThemeCss, fontStylesheetHref, resolveDesign } from './designSystem';
import { monogramOf, resolveDocumentTitle, type PlatformSettings } from './settings';
import { readableOn } from './palette';
import { useThemeStore } from '../../store/theme';

export const PLATFORM_BOOT_KEY = 'platform_boot_v1';
const DEFAULT_ICON = '/icons/icon-192.png';
/** خلفية الوضع الداكن في tokens.css (الجرافيت المحايد) */
const DEFAULT_DARK_THEME_COLOR = '#09090b';

function escapeXml(value: string): string {
  return value.replace(/[<>&'"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' }[c] ?? c));
}

/** أيقونة SVG بأول حرف من اسم المنصة — تُستخدم لما الفريق يختار «بدون شعار» */
export function monogramIconDataUrl(name: string, background: string): string {
  const letter = escapeXml(monogramOf(name));
  const fg = readableOn(background);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="16" fill="${background}"/><text x="32" y="43" font-family="Cairo,Tahoma,sans-serif" font-size="34" font-weight="800" text-anchor="middle" fill="${fg}">${letter}</text></svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

/**
 * شعار جاي مع البناء نفسه (مسار نسبي من public/ أو من حزمة هوية BRAND_PACK).
 * الحزمة فيها أيقونات PWA بمقاسات مظبوطة، فهي أنسب للتبويب والإشعارات من صورة الشعار الكبيرة.
 */
export function isBundledAsset(url: string): boolean {
  return url.startsWith('/');
}

export function resolveFaviconHref(settings: Pick<PlatformSettings, 'logo_url' | 'short_name' | 'primary_color'>): string {
  if (!settings.logo_url) return monogramIconDataUrl(settings.short_name, settings.primary_color);
  return isBundledAsset(settings.logo_url) ? DEFAULT_ICON : settings.logo_url;
}

function ensureLink(selector: string, create: () => HTMLLinkElement): HTMLLinkElement {
  return (document.head.querySelector(selector) as HTMLLinkElement | null) ?? (() => {
    const link = create();
    document.head.appendChild(link);
    return link;
  })();
}

function setMeta(name: string, content: string, media?: string) {
  const selector = media ? `meta[name="${name}"][media="${media}"]` : `meta[name="${name}"]:not([media])`;
  let meta = document.head.querySelector(selector) as HTMLMetaElement | null;
  if (!meta) {
    meta = document.createElement('meta');
    meta.name = name;
    if (media) meta.media = media;
    document.head.appendChild(meta);
  }
  if (meta.content !== content) meta.content = content;
}

/** اسم كاش ومسار بيانات المنصة اللي بيقراها الـ Service Worker (مالوش وصول للـ store). */
export const PLATFORM_META_CACHE = 'platform-meta-v1';
export const PLATFORM_META_PATH = '/__platform-meta.json';
let lastSyncedMeta = '';

function syncServiceWorkerMeta(settings: PlatformSettings) {
  const meta = JSON.stringify({
    name: settings.platform_name,
    short_name: settings.short_name,
    icon: settings.logo_url && !isBundledAsset(settings.logo_url) ? settings.logo_url : DEFAULT_ICON,
  });
  if (meta === lastSyncedMeta || typeof caches === 'undefined') return;
  lastSyncedMeta = meta;
  void caches
    .open(PLATFORM_META_CACHE)
    .then((cache) => cache.put(PLATFORM_META_PATH, new Response(meta, { headers: { 'Content-Type': 'application/json' } })))
    .catch(() => {
      lastSyncedMeta = '';
    });
}

export function applyPlatformToDocument(settings: PlatformSettings) {
  if (typeof document === 'undefined') return;

  // 1) ثيم الألوان والزوايا والخط
  const css = buildThemeCss(settings);
  let style = document.getElementById('platform-theme') as HTMLStyleElement | null;
  if (!style) {
    style = document.createElement('style');
    style.id = 'platform-theme';
    document.head.appendChild(style);
  }
  if (style.textContent !== css) style.textContent = css;

  // 2) ملف الخط من Google Fonts (Cairo محمّل أصلاً في index.html)
  const fontHref = fontStylesheetHref(settings.font_family);
  const existingFont = document.getElementById('platform-font') as HTMLLinkElement | null;
  if (fontHref) {
    const link = existingFont ?? (() => {
      const l = document.createElement('link');
      l.id = 'platform-font';
      l.rel = 'stylesheet';
      document.head.appendChild(l);
      return l;
    })();
    if (link.getAttribute('href') !== fontHref) link.setAttribute('href', fontHref);
  } else {
    existingFont?.remove();
  }

  // 3) العنوان والأيقونات وبيانات تطبيق الويب
  const title = resolveDocumentTitle(settings);
  if (document.title !== title) document.title = title;
  const iconHref = resolveFaviconHref(settings);
  const icon = ensureLink('link[rel="icon"]', () => Object.assign(document.createElement('link'), { rel: 'icon' }));
  if (icon.getAttribute('href') !== iconHref) icon.setAttribute('href', iconHref);
  const apple = ensureLink('link[rel="apple-touch-icon"]', () => Object.assign(document.createElement('link'), { rel: 'apple-touch-icon' }));
  const appleHref = iconHref.startsWith('data:') ? DEFAULT_ICON : iconHref;
  if (apple.getAttribute('href') !== appleHref) apple.setAttribute('href', appleHref);
  setMeta('application-name', settings.platform_name);
  setMeta('apple-mobile-web-app-title', settings.short_name);
  if (settings.tagline) setMeta('description', `${settings.platform_name} — ${settings.tagline}`);
  const darkBackground = resolveDesign(settings).dark['--background'] ?? DEFAULT_DARK_THEME_COLOR;
  setMeta('theme-color', darkBackground, '(prefers-color-scheme: dark)');

  // 4) الوضع الافتراضي (فاتح/داكن/حسب الجهاز) لمن لم يختر بنفسه
  useThemeStore.getState().setDefaultPreference(settings.default_theme_mode);

  // 5) بيانات الإشعارات للـ Service Worker
  syncServiceWorkerMeta(settings);

  // 6) نسخة الإقلاع لسكربت ما قبل الرسم
  try {
    window.localStorage.setItem(PLATFORM_BOOT_KEY, JSON.stringify({ css, title, fontHref, iconHref, darkBackground }));
  } catch {
    // ignore
  }
}
