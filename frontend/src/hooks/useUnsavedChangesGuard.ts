import { useEffect } from 'react';
import { useBlocker } from 'react-router-dom';
import { translate } from '../i18n';

const DEFAULT_MESSAGE = 'عندك تعديلات مش محفوظة. تقفل من غير ما تحفظ؟';

export interface UnsavedChangesGuardState {
  /** هل توجد محاولة تنقل محجوبة تحتاج قرار المستخدم؟ */
  isBlocked: boolean;
  /** تابع التنقل بعد تأكيد فقدان التعديلات. */
  proceed: () => void;
  /** ألغِ محاولة التنقل وابقَ في الصفحة الحالية. */
  reset: () => void;
}

/**
 * يحمي المسودة من فقدانها عند مغادرة الصفحة أو إغلاق التبويب.
 *
 * @example
 * const guard = useUnsavedChangesGuard(isDirty);
 * return guard.isBlocked ? <ConfirmDialog ... onConfirm={guard.proceed} /> : null;
 *
 * عند استخدام createBrowserRouter/RouterProvider يحجب التنقل الداخلي أيضاً؛
 * في أي سياق آخر يظل حارس beforeunload فعالاً وتعود حالة تنقل لا تفعل شيئاً.
 */
export function useUnsavedChangesGuard(dirty: boolean, message?: string): UnsavedChangesGuardState {
  useEffect(() => {
    if (!dirty) return;
    const warning = message ?? translate(DEFAULT_MESSAGE);
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = warning;
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [dirty, message]);

  const blocker = useBlocker(dirty);
  const noop = () => undefined;
  return {
    isBlocked: blocker.state === 'blocked',
    proceed: blocker.state === 'blocked' ? blocker.proceed : noop,
    reset: blocker.state === 'blocked' ? blocker.reset : noop,
  };
}
