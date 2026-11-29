/// <reference lib="webworker" />
declare let self: ServiceWorkerGlobalScope;

import { cleanupOutdatedCaches, createHandlerBoundToURL, precacheAndRoute } from 'workbox-precaching';
import { NavigationRoute, registerRoute } from 'workbox-routing';
import { StaleWhileRevalidate } from 'workbox-strategies';
import { ExpirationPlugin } from 'workbox-expiration';
import { CacheableResponsePlugin } from 'workbox-cacheable-response';

cleanupOutdatedCaches();

// تفعيل التحديثات الجديدة فوراً دون انتظار إغلاق التبويبات القديمة
self.addEventListener('install', () => {
  void self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    void self.skipWaiting();
  }
});

// @ts-ignore: __WB_MANIFEST is injected by vite-plugin-pwa
const precacheManifest = self.__WB_MANIFEST || [];
precacheAndRoute(precacheManifest);

// أي تنقّل (فتح /portal أو /admin/dashboard مثلاً) وهو أوفلاين يرجّع قشرة التطبيق
// من الكاش بدل صفحة خطأ المتصفح — التطبيق بعدها يشتغل بالبيانات المخزّنة ويظهر شريط الأوفلاين.
const precachedIndex = precacheManifest.find((entry) => {
  const url = typeof entry === 'string' ? entry : entry.url;
  return url === 'index.html' || url === '/index.html' || url === '/';
});
if (precachedIndex) {
  const indexUrl = typeof precachedIndex === 'string' ? precachedIndex : precachedIndex.url;
  registerRoute(
    new NavigationRoute(createHandlerBoundToURL(indexUrl), {
      denylist: [/^\/functions\//, /^\/rest\//, /^\/auth\//, /^\/__/],
    }),
  );
}

// صور المنصة (شعار الإعدادات مثلاً) مش جزء من قائمة الـ precache لأنها بتتغيّر
// من لوحة الإعدادات وقت التشغيل. بنخزّن أي صورة من نفس الدومين أول ما تتحمّل،
// فتبان من غير نت في الزيارات اللي بعدها بدل ما تظهر مكسورة.
registerRoute(
  ({ request, url }) =>
    url.origin === self.location.origin &&
    request.destination === 'image' &&
    !url.pathname.startsWith('/icons/') &&
    !url.pathname.startsWith('/assets/'),
  new StaleWhileRevalidate({
    cacheName: 'wasla-images-v1',
    plugins: [
      new CacheableResponsePlugin({ statuses: [0, 200] }),
      new ExpirationPlugin({ maxEntries: 40, maxAgeSeconds: 60 * 60 * 24 * 30 }),
    ],
  }),
);

// بيانات المنصة (الاسم والأيقونة) بيكتبها التطبيق في Cache Storage من صفحة الإعدادات.
// لازم تفضل متطابقة مع PLATFORM_META_CACHE / PLATFORM_META_PATH في features/platform/applyDocument.ts
const PLATFORM_META_CACHE = 'platform-meta-v1';
const PLATFORM_META_PATH = '/__platform-meta.json';
type PlatformMeta = { name: string; icon: string };
const FALLBACK_META: PlatformMeta = { name: 'الإدارة', icon: '/icons/icon-192.png' };

async function readPlatformMeta(): Promise<PlatformMeta> {
  try {
    const cache = await caches.open(PLATFORM_META_CACHE);
    const response = await cache.match(PLATFORM_META_PATH);
    if (!response) return FALLBACK_META;
    const data = (await response.json()) as Partial<PlatformMeta>;
    return {
      name: typeof data.name === 'string' && data.name.trim() ? data.name : FALLBACK_META.name,
      icon: typeof data.icon === 'string' && data.icon ? data.icon : FALLBACK_META.icon,
    };
  } catch {
    return FALLBACK_META;
  }
}

self.addEventListener('push', (event) => {
  if (!event.data) return;

  let payload: {
    title?: string;
    body?: string;
    icon?: string;
    url?: string;
    category?: string;
    targetTab?: string;
  } = {};
  let isPlainText = false;

  try {
    payload = event.data.json();
  } catch {
    isPlainText = true;
    payload = { body: event.data.text(), url: '/portal' };
  }

  const rawPayloadUrl = payload.url || '/portal';
  const targetUrl = rawPayloadUrl === '/announcements' ? '/portal' : rawPayloadUrl;
  const tag = `wasla-push-${Date.now()}`;

  event.waitUntil(
    readPlatformMeta().then((meta) => {
      const title = payload.title || (isPlainText ? `${meta.name} — الإدارة` : `${meta.name} — إشعار جديد`);
      const body = payload.body || 'وصلك تحديث جديد على بوابة الفريق';
      const options: NotificationOptions & { vibrate?: number[]; renotify?: boolean } = {
        body,
        icon: payload.icon || meta.icon,
        badge: '/icons/icon-192.png',
        tag,
        renotify: true,
        dir: 'rtl',
        lang: 'ar',
        vibrate: [200, 100, 200, 100, 220],
        data: {
          url: targetUrl,
          category: payload.category || 'announcement',
          targetTab: payload.targetTab || 'ALL',
        },
      };

      return Promise.all([
        self.registration.showNotification(title, options),
        self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
          for (const client of clients) {
            client.postMessage({
              type: 'WASLA_PUSH_RECEIVED',
              payload: {
                id: tag,
                title,
                body,
                url: targetUrl,
                category: payload.category || 'announcement',
                targetTab: payload.targetTab || 'ALL',
              },
            });
          }
        }),
      ]);
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const rawUrl = event.notification.data?.url || '/portal';
  const safeUrl = rawUrl === '/announcements' ? '/portal' : rawUrl;
  // دفع خارجي أو رابط مطلق لأي origin تاني ممنوع: الإشعارات بتفتح صفحات
  // المنصة فقط، وأي payload غريب بيرجع للبوابة الافتراضية.
  let urlToOpen = self.location.origin + '/portal';
  try {
    const candidate = new URL(String(safeUrl), self.location.origin);
    if (candidate.origin === self.location.origin) {
      urlToOpen = candidate.href;
    }
  } catch {
    urlToOpen = self.location.origin + '/portal';
  }

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windowClients) => {
      for (const client of windowClients) {
        if ('focus' in client) {
          client.postMessage({
            type: 'WASLA_NOTIFICATION_CLICKED',
            payload: event.notification.data || {},
          });
          return client.focus();
        }
      }
      return self.clients.openWindow(urlToOpen);
    }),
  );
});
