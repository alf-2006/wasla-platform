import { translate, useLocale } from '../../i18n';
interface SkeletonProps { className?: string; rows?: number; }
export function Skeleton({ className = '', rows = 1 }: SkeletonProps) {
  useLocale();
  return <div className={`animate-pulse rounded-lg bg-[color-mix(in_srgb,var(--text-muted)_22%,transparent)] ${className}`} aria-hidden="true">{rows > 1 && <span className="sr-only">{translate('بنحمّل...')}</span>}</div>;
}
export function CardSkeletons({ count = 4 }: { count?: number }) {
  useLocale();
  return <div className="grid grid-cols-2 gap-4 sm:grid-cols-2 lg:grid-cols-4" aria-label={translate('بنحمّل المحتوى')} role="status" aria-busy="true">
    {Array.from({ length: count }, (_, index) => <div key={index} className="min-w-0 rounded-[var(--radius-lg)] border border-[var(--border)] bg-[var(--surface)] p-5"><Skeleton className="h-4 w-2/3" /><Skeleton className="mt-4 h-8 w-1/2" /><Skeleton className="mt-3 h-3 w-full" /></div>)}
  </div>;
}
