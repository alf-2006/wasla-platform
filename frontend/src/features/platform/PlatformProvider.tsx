import { translate, useLocale } from '../../i18n';
import { useEffect, useState, type ReactNode } from 'react';
import { usePlatformSettingsQuery } from './api';
import { usePlatformStore } from './store';

/** أقصى انتظار لإعدادات الخادم في أول زيارة (بدون كاش) قبل العرض بالقيم الافتراضية.
 *  اتقلّل من 1200ms لأن الانتظار ده كان بيأجّل أول محتوى المستخدم يشوفه. */
const FIRST_VISIT_WAIT_MS = 150;

/**
 * يحمّل إعدادات المنصة من Supabase. التطبيق الفعلي على المستند (ثيم، خط، عنوان، أيقونة)
 * يتم بشكل متزامن عبر الاشتراك في المخزن (انظر main.tsx) قبل إعادة رسم React.
 * • الزيارات التالية: العرض فوري من الكاش المحلي ثم التحديث بهدوء.
 * • أول زيارة: انتظار قصير جداً حتى لا تظهر هوية افتراضية ثم تتبدل.
 * • لو هجرة 0024 لسه متطبقتش أو الشبكة واقعة: التطبيق يشتغل بالقيم الافتراضية عادي.
 */
export function PlatformProvider({ children }: { children: ReactNode }) {
  useLocale();
  const query = usePlatformSettingsQuery();
  const source = usePlatformStore((s) => s.source);
  const [timedOut, setTimedOut] = useState(false);

  useEffect(() => {
    if (query.data) usePlatformStore.getState().setSettings(query.data);
  }, [query.data]);

  useEffect(() => {
    if (source !== 'default') return undefined;
    const id = window.setTimeout(() => setTimedOut(true), FIRST_VISIT_WAIT_MS);
    return () => window.clearTimeout(id);
  }, [source]);

  const waitingFirstLoad = source === 'default' && query.isPending && !timedOut;
  if (waitingFirstLoad) {
    return (
      <main className="grid min-h-dvh place-items-center bg-background px-5" role="status" aria-live="polite" aria-busy="true">
        <h1 className="sr-only">{translate("جاري التحميل...")}</h1>
        <span className="size-9 animate-spin rounded-full border-4 border-border border-t-primary" aria-hidden="true" />
        <span className="sr-only">{translate("جاري التحميل...")}</span>
      </main>
    );
  }
  return <>{children}</>;
}
