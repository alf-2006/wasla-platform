import { useLayoutEffect, type ReactNode } from 'react';
import { useLocale } from '../../i18n';
import { usePageHeadingStore } from '../../store/pageHeading';
import type { OverflowMenuItem } from './OverflowMenu';
import { OverflowMenu } from './OverflowMenu';
import { Button } from './Button';

/** Shared page introduction; leaves data, actions and permission checks to the feature. */
export function PageHeader({ icon, title, description, actions, primaryAction, secondaryActions }: {
  icon: ReactNode;
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
  primaryAction?: ReactNode;
  secondaryActions?: OverflowMenuItem[];
}) {
  const { t } = useLocale();
  const register = usePageHeadingStore((state) => state.register);
  useLayoutEffect(() => register(), [register]);
  const visibleTitle = t(title);
  const desktopSecondary = secondaryActions?.map((item) => {
    if ('type' in item) return null;
    const Icon = item.icon;
    return item.href && !item.disabled
      ? <a key={item.id} href={item.href} className="inline-flex min-h-[var(--touch)] items-center justify-center gap-2 rounded-xl border border-border bg-card px-4 text-sm font-bold text-foreground shadow-xs hover:border-primary/45 hover:bg-accent" aria-disabled={item.disabled || undefined}>{Icon && <Icon size={16} aria-hidden="true" />}{t(item.label)}</a>
      : <Button key={item.id} type="button" variant={item.destructive ? 'danger' : 'secondary'} disabled={item.disabled} onClick={item.onSelect} icon={Icon ? <Icon size={16} aria-hidden="true" /> : undefined}>{t(item.label)}</Button>;
  });
  return <header className="page-header">
    <div className="flex min-w-0 items-start gap-3.5">
      <span className="page-header-icon" aria-hidden="true">{icon}</span>
      <div className="min-w-0">
        <h1 className="text-2xl font-extrabold tracking-tight leading-snug text-foreground sm:text-[1.875rem]">{visibleTitle}</h1>
        {description && <div className="mt-1.5 max-w-2xl text-sm leading-7 text-muted-foreground">{description}</div>}
      </div>
    </div>
    {(actions || primaryAction || secondaryActions?.length) && <div className="page-header-actions">
      {actions}
      {primaryAction && <span className="page-header-primary">{primaryAction}</span>}
      {secondaryActions && secondaryActions.length > 0 && <>
        <span className="page-header-secondary-desktop">{desktopSecondary}</span>
        <span className="page-header-secondary-mobile"><OverflowMenu label={visibleTitle} items={secondaryActions} /></span>
      </>}
    </div>}
  </header>;
}
