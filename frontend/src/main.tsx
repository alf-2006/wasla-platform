// Establish cascade layers before the router loads component stylesheets.
import './index.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider } from 'react-router-dom';
import { router } from './router';
import { ToastViewport } from './components/ui/Toast';
import { PlatformProvider } from './features/platform/PlatformProvider';
import { applyPlatformToDocument } from './features/platform/applyDocument';
import { getPlatformSettings, usePlatformStore } from './features/platform/store';
import { setSessionExpirationNavigator, setSessionExpirationQueryClient } from './store/auth';
import { queryClient } from './lib/queryClient';
import { listenForRemoteLogout } from './lib/auth/clientStorage';
import { registerSW } from 'virtual:pwa-register';
import { initCapacitorNativeBridge, isRunningInNativeApk } from './lib/capacitor';
import { getLocale, loadEnglishDictionary, subscribeLocale, syncDocumentLocale } from './i18n';
import { OfflineBanner } from './components/feedback/OfflineBanner';

// تهيئة بيئة تطبيق الأندرويد (زر الرجوع والتكامل الأصلي)
initCapacitorNativeBridge();

// Keep document language metadata in sync without remounting the router or any form.
syncDocumentLocale(getLocale());
subscribeLocale(syncDocumentLocale);

// Register the service worker for PWA and push notifications on web only
if (!isRunningInNativeApk()) {
  const updateSW = registerSW({
    immediate: true,
    onNeedRefresh() {
      void updateSW(true);
    },
    onRegisteredSW(_swUrl, registration) {
      if (registration) {
        void registration.update();
      }
    },
  });
}

setSessionExpirationQueryClient(queryClient);

// خروج في تبويب = خروج في كل التبويبات (الإدارة والبوابة).
// من غير إعادة بث، والحدث جاي من نفس origin فقط.
listenForRemoteLogout((scope) => {
  const path = window.location.pathname;
  if (scope === 'admin') {
    queryClient.clear();
    if (path.startsWith('/admin') && path !== '/admin/login') {
      window.location.replace('/admin/login');
    }
  } else if (path.startsWith('/portal')) {
    queryClient.clear();
    window.location.replace('/login');
  }
});
setSessionExpirationNavigator((to, opts) => {
  void router.navigate(to, opts);
});

// الوضع الفاتح/الداكن يُطبَّق عند تحميل store/theme (بدون تثبيت اختيار صريح، حتى يسري
// الوضع الافتراضي الذي يحدده مالك المنصة). وهوية المنصة المحفوظة تُطبَّق قبل أول رسم.
applyPlatformToDocument(getPlatformSettings());
// أي تحديث للإعدادات (من الخادم أو بعد الحفظ) يُطبَّق فوراً قبل إعادة الرسم
usePlatformStore.subscribe((state, prev) => {
  if (state.settings !== prev.settings) applyPlatformToDocument(state.settings);
});

function renderApp() {
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <PlatformProvider>
          <RouterProvider router={router} />
        </PlatformProvider>
        <OfflineBanner />
        <ToastViewport />
      </QueryClientProvider>
    </StrictMode>
  );
}

// مستخدم الإنجليزي محتاج قاموس الترجمة قبل أول رسم (chunk منفصل، ~90KB gzip).
// مستخدم العربي (الأغلبية) ما بينزّلوش خالص. لو فشل التحميل بنرسم بالنصوص العربية.
if (getLocale() === 'en') {
  void loadEnglishDictionary().then(renderApp);
} else {
  renderApp();
}
