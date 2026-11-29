import { translate, useLocale } from '../../i18n';
import { AlertCircle, RefreshCw } from 'lucide-react';
import { Button } from './Button';
import type { ReactNode } from 'react';

export interface ErrorStateProps {
  /** رسالة الخطأ الظاهرة للمستخدم. */
  message: string;
  /** إجراء إعادة المحاولة الافتراضي. */
  onRetry?: () => void;
  /** عنصر retry مخصص، مثل زر أو رابط. */
  retry?: ReactNode;
}

export function ErrorState({ message, onRetry, retry }: ErrorStateProps) {
  useLocale();
  return (
    <div className="flex min-h-32 flex-col items-center justify-center gap-3 rounded-[var(--radius)] border border-red-200 bg-red-50 p-5 text-center text-red-900 dark:border-red-900 dark:bg-red-950/40 dark:text-red-100" role="alert">
      <AlertCircle size={22} aria-hidden="true" />
      <p className="text-sm font-bold">{message}</p>
      {retry ?? (onRetry && <Button variant="secondary" icon={<RefreshCw size={16} />} onClick={onRetry}>{translate('إعادة المحاولة')}</Button>)}
    </div>
  );
}
