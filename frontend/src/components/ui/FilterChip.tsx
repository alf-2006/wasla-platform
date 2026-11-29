import type { ReactNode } from 'react';
import { X } from 'lucide-react';
import { translate, useLocale } from '../../i18n';

export function FilterChip({ label, onRemove, removeLabel }: { label: string; onRemove: () => void; removeLabel?: string }) {
  useLocale();
  const visibleLabel = translate(label);
  const accessibleRemoveLabel = translate(removeLabel ?? 'شيل الفلتر: {p0}', { p0: visibleLabel });
  return (
    <span className="wasla-filter-chip" role="listitem">
      <span className="min-w-0 truncate">{visibleLabel}</span>
      <button type="button" className="wasla-filter-chip-remove" aria-label={accessibleRemoveLabel} onClick={onRemove}>
        <X size={14} aria-hidden="true" />
      </button>
    </span>
  );
}

export function ChipGroup({ children, onClearAll, ariaLabel }: { children: ReactNode; onClearAll?: () => void; ariaLabel?: string }) {
  const { t } = useLocale();
  return (
    <div className="wasla-chip-group-wrap">
      <div className="wasla-chip-group" role="list" aria-label={t(ariaLabel ?? 'الفلاتر المطبقة')}>
        {children}
      </div>
      {onClearAll && <button type="button" className="wasla-chip-clear" onClick={onClearAll}>{t('امسح الكل')}</button>}
    </div>
  );
}
