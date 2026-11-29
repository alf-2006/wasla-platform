import type { ReactNode } from 'react';
import { BrandLogo } from '../../features/platform/BrandLogo';
import { usePlatform } from '../../features/platform/store';
import { useLocale } from '../../i18n';

interface AccessStateScreenProps {
  /** العنوان الرئيسي (h1) — يوضح الحالة للمستخدم وقارئ الشاشة */
  title: string;
  /** محتوى الحالة: رسالة، أزرار... */
  children?: ReactNode;
  /** شاشة انتظار خفيفة (بدون بطاقة) أثناء فحص الجلسة/الصلاحيات */
  loading?: boolean;
}

/**
 * شاشة كاملة لحالات بوابة الإدارة (فحص الجلسة / فشل الاتصال / حساب غير إداري).
 * تحمل علامة المنصة وعنواناً واحداً (h1) داخل landmark رئيسي بدل بطاقة عائمة بلا سياق.
 */
export function AccessStateScreen({ title, children, loading = false }: AccessStateScreenProps) {
  const { dir } = useLocale();
  const settings = usePlatform();
  return (
    <main dir={dir} className="grid min-h-[calc(100dvh-var(--offline-bar-h,0px))] content-center justify-items-center gap-6 bg-[var(--bg)] p-5">
      <div className="flex flex-col items-center gap-2">
        <BrandLogo size={48} />
        <span className="text-sm font-black text-[var(--text-muted)]">{settings.short_name}</span>
      </div>
      <div className="grid w-full max-w-md justify-items-center gap-4">
        <h1 className={`text-center text-base font-black text-[var(--text)]${loading ? ' animate-pulse' : ''}`}>{title}</h1>
        {children}
      </div>
    </main>
  );
}
