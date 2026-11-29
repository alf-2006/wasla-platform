import { useEffect, useRef, useState } from 'react';
import { CheckCircle2, WifiOff } from 'lucide-react';
import { useLocale } from '../../i18n';

type ConnectionState = 'online' | 'offline' | 'recovered';

/**
 * شريط حالة الاتصال. ثابت أعلى الصفحة، وارتفاعه يُقاس ويُكتب في المتغير
 * --offline-bar-h حتى يُزاح المحتوى والهيدر الثابت تحته بدل ما يغطّيه.
 */
export function OfflineBanner() {
  const { t, dir } = useLocale();
  const bannerRef = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<ConnectionState>(() => (
    typeof navigator !== 'undefined' && navigator.onLine === false ? 'offline' : 'online'
  ));

  useEffect(() => {
    const handleOffline = () => setState('offline');
    const handleOnline = () => {
      setState('recovered');
      window.setTimeout(() => setState('online'), 4000);
    };
    window.addEventListener('offline', handleOffline);
    window.addEventListener('online', handleOnline);
    return () => {
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('online', handleOnline);
    };
  }, []);

  const visible = state !== 'online';

  useEffect(() => {
    const root = document.documentElement;
    if (!visible) {
      root.removeAttribute('data-connection');
      root.style.removeProperty('--offline-bar-h');
      return;
    }
    root.setAttribute('data-connection', 'offline');
    const el = bannerRef.current;
    if (!el) return;
    const sync = () => root.style.setProperty('--offline-bar-h', `${el.offsetHeight}px`);
    sync();
    const observer = new ResizeObserver(sync);
    observer.observe(el);
    return () => {
      observer.disconnect();
      root.removeAttribute('data-connection');
      root.style.removeProperty('--offline-bar-h');
    };
  }, [visible]);

  if (!visible) return null;
  const recovered = state === 'recovered';
  return (
    <div
      ref={bannerRef}
      className={`fixed inset-x-0 top-0 z-[var(--z-toast)] border-b px-4 pt-[env(safe-area-inset-top)] text-center text-sm font-bold shadow-sm ${
        recovered
          ? 'border-emerald-200 bg-emerald-50 text-emerald-950 dark:border-emerald-800 dark:bg-emerald-950/90 dark:text-emerald-100'
          : 'border-amber-300 bg-amber-50 text-amber-950 dark:border-amber-800 dark:bg-amber-950/90 dark:text-amber-100'
      }`}
      dir={dir}
      role="status"
      aria-live="polite"
    >
      <span className="inline-flex min-h-[44px] items-center justify-center gap-2 py-1">
        {recovered ? <CheckCircle2 size={18} aria-hidden="true" className="shrink-0" /> : <WifiOff size={18} aria-hidden="true" className="shrink-0" />}
        <span>{t(recovered ? 'رجع النت — جرّب تاني دلوقتي' : 'إنت أوفلاين — هنكمّل أول ما النت يرجع')}</span>
      </span>
    </div>
  );
}
