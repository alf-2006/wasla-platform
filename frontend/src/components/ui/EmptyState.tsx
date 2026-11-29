import type { ReactNode } from 'react';
import { Inbox } from 'lucide-react';

export interface EmptyStateProps {
  /** عنوان الحالة الفارغة. */
  title: string;
  /** وصف اختياري يشرح الخطوة التالية. */
  description?: string;
  /** منطقة CTA اختيارية مثل زر إنشاء أو إضافة. */
  action?: ReactNode;
  /** مستوى عنوان الحالة الفارغة حتى يحافظ على تسلسل عناوين الصفحة. */
  level?: 2 | 3 | 4 | 5;
}

export function EmptyState({ title, description, action, level = 2 }: EmptyStateProps) {
  const Heading = `h${level}` as 'h2' | 'h3' | 'h4' | 'h5';
  return (
    <div className="card-glow grid min-h-56 place-items-center rounded-2xl border border-dashed border-border bg-card/85 p-6 text-center backdrop-blur-md dark:border-primary/25 sm:p-8">
      <div className="grid max-w-full justify-items-center gap-3">
        <span className="grid size-12 place-items-center rounded-2xl border border-primary/25 bg-accent text-primary dark:text-link"><Inbox size={22} aria-hidden="true" /></span>
        <Heading className="text-lg font-extrabold text-foreground">{title}</Heading>
        {description && <p className="max-w-md text-sm leading-7 text-muted-foreground">{description}</p>}
        {action}
      </div>
    </div>
  );
}
