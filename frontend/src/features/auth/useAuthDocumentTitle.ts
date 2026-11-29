import { useEffect } from 'react';
import { getLocale, useLocale } from '../../i18n';
import { getPlatformSettings } from '../platform/store';

/** اسم المنصة المناسب للغة الواجهة: الاسم اللاتيني في الإنجليزية والعربي المختصر في العربية. */
export function platformDisplayName(): string {
  const settings = getPlatformSettings();
  if (getLocale() === 'en' && settings.latin_name) return settings.latin_name;
  return settings.short_name || settings.platform_name;
}

/**
 * يضبط عنوان التبويب للصفحات العامة (دخول/تسجيل/404) ثم يعيد العنوان السابق عند مغادرتها،
 * حتى لا يتسرّب عنوان صفحة إلى صفحات المنصة بعد التنقّل.
 */
export function useDocumentTitle(title: string | null) {
  const { locale } = useLocale();
  useEffect(() => {
    if (typeof document === 'undefined' || !title) return;
    const previous = document.title;
    document.title = `${title} — ${platformDisplayName()}`;
    return () => {
      document.title = previous;
    };
  }, [title, locale]);
}
