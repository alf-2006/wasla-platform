import type { ReactNode } from 'react';
import { ChevronLeft } from 'lucide-react';
import { twMerge } from 'tailwind-merge';
import { useLocale } from '../../i18n';
import { InfoTip } from './Tooltip';

export interface MetricCardProps {
  title: string;
  shortLabel?: string;
  value: ReactNode;
  description?: ReactNode;
  hint?: ReactNode;
  icon?: ReactNode;
  tone?: 'brand' | 'neutral' | 'success' | 'warning';
  href?: string;
  onClick?: () => void;
  className?: string;
}

export function MetricCard({ title, shortLabel, value, description, hint, icon, tone = 'neutral', href, onClick, className }: MetricCardProps) {
  const { t } = useLocale();
  const visibleTitle = t(title);
  const content = <>
    <div className="flex items-start justify-between gap-3">
      <div className="min-w-0 flex-1 font-bold text-sm">
        <span className={shortLabel ? 'hidden sm:line-clamp-2' : 'line-clamp-2'} title={visibleTitle}>{visibleTitle}</span>
        {shortLabel && <span className="block break-words text-xs sm:hidden" title={visibleTitle}>{t(shortLabel)}</span>}
      </div>
      <div className="flex shrink-0 items-center gap-1.5">
        {hint && <InfoTip label={title} content={hint} />}
        {icon && <span className="metric-card-icon" aria-hidden="true">{icon}</span>}
      </div>
    </div>
    <div className="mt-4 flex items-center justify-between gap-3">
      <strong className="min-w-0 break-words font-mono text-[2rem] font-extrabold leading-tight tabular-nums sm:text-4xl">{value}</strong>
      {(href || onClick) && <ChevronLeft size={19} className="shrink-0 opacity-70" aria-hidden="true" />}
    </div>
    {description && <div className="metric-card-description mt-3 text-xs leading-6">{description}</div>}
  </>;
  const classes = twMerge('metric-card', `metric-card-${tone}`, (href || onClick) && 'metric-card-interactive', 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2', className);
  if (href) return <a href={href} className={classes}>{content}</a>;
  if (onClick) return <button type="button" className={classes} onClick={onClick}>{content}</button>;
  return <section className={classes}>{content}</section>;
}
