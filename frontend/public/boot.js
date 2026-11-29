/* ============================================================
 * Wasla boot script — was inline in index.html before, now external
 * so the Content-Security-Policy can drop 'unsafe-inline' for scripts.
 * Loaded synchronously in <head> so locale/direction/theme are correct
 * before the first paint. Keep it dependency-free and fail-safe.
 * ============================================================ */
(function () {
  'use strict';

  // 1) Locale metadata must be correct before React or CSS paints.
  try {
    var bootLocale = localStorage.getItem('wasla_locale_v1');
    bootLocale = bootLocale === 'en' ? 'en' : 'ar';
    document.documentElement.lang = bootLocale;
    document.documentElement.dir = bootLocale === 'en' ? 'ltr' : 'rtl';
  } catch {
    document.documentElement.lang = 'ar';
    document.documentElement.dir = 'rtl';
  }

  // 2) One-time service worker / cache migration.
  try {
    var MIGRATION_KEY = 'wasla_sw_cache_v4';
    if (localStorage.getItem(MIGRATION_KEY) !== '1') {
      localStorage.setItem(MIGRATION_KEY, '1');
      if (window.caches) {
        caches.keys().then(function (keys) {
          for (var i = 0; i < keys.length; i++) {
            caches.delete(keys[i]);
          }
        });
      }
      if ('serviceWorker' in navigator) {
        navigator.serviceWorker.getRegistrations().then(function (regs) {
          for (var j = 0; j < regs.length; j++) {
            regs[j].update();
            if (regs[j].waiting) {
              regs[j].waiting.postMessage({ type: 'SKIP_WAITING' });
            }
          }
        });
      }
    }
  } catch {}

  // 3) Theme + last known platform identity, before first paint.
  try {
    var explicitTheme = localStorage.getItem('tms_theme') || localStorage.getItem('theme');
    var pref = explicitTheme === 'dark' || explicitTheme === 'light'
      ? explicitTheme
      : (localStorage.getItem('platform_default_theme_mode') || 'system');
    var isDark = pref === 'dark' || (pref === 'system' && !!window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
    document.documentElement.setAttribute('data-theme', isDark ? 'dark' : 'light');
    document.documentElement.classList.toggle('dark', isDark);
  } catch {
    document.documentElement.setAttribute('data-theme', 'light');
    document.documentElement.classList.remove('dark');
  }
  try {
    var boot = JSON.parse(localStorage.getItem('platform_boot_v1') || 'null');
    if (boot && typeof boot === 'object') {
      if (typeof boot.css === 'string' && boot.css) {
        var themeStyle = document.createElement('style');
        themeStyle.id = 'platform-theme';
        themeStyle.textContent = boot.css;
        document.head.appendChild(themeStyle);
      }
      if (typeof boot.title === 'string' && boot.title) document.title = boot.title;
      if (typeof boot.fontHref === 'string' && boot.fontHref.indexOf('https://fonts.googleapis.com/') === 0) {
        var fontLink = document.createElement('link');
        fontLink.id = 'platform-font';
        fontLink.rel = 'stylesheet';
        fontLink.href = boot.fontHref;
        document.head.appendChild(fontLink);
      }
    }
  } catch {}
})();
