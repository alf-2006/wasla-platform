import { translate, useLocale } from '../../i18n';
import React from 'react';
import type { TaskStatus } from '../../types/db';

export interface BadgeProps {
  children: React.ReactNode;
  variant?: 'primary' | 'success' | 'warning' | 'danger' | 'info' | 'neutral';
  size?: 'sm' | 'md';
}

export const Badge: React.FC<BadgeProps> = ({ children, variant = 'primary', size = 'md' }) => {
  const variantStyles = {
    primary: 'bg-accent text-accent-foreground border-primary/25 dark:border-primary/40',
    success: 'bg-emerald-50 text-emerald-800 border-emerald-200/80 dark:bg-emerald-950/50 dark:text-emerald-200 dark:border-emerald-800/60',
    warning: 'bg-amber-50 text-amber-900 border-amber-200/80 dark:bg-amber-950/50 dark:text-amber-200 dark:border-amber-800/60',
    danger: 'bg-rose-50 text-rose-800 border-rose-200/80 dark:bg-rose-950/50 dark:text-rose-200 dark:border-rose-800/60',
    info: 'bg-cyan-50 text-cyan-800 border-cyan-200/80 dark:bg-cyan-950/50 dark:text-cyan-200 dark:border-cyan-800/60',
    neutral: 'bg-sunken text-foreground border-border',
  }[variant];
  const dotStyles = {
    primary: 'bg-spark shadow-[0_0_6px_var(--brand-spark)]',
    success: 'bg-emerald-600 dark:bg-emerald-400',
    warning: 'bg-amber-600 dark:bg-amber-400',
    danger: 'bg-rose-600 dark:bg-rose-400',
    info: 'bg-cyan-600 dark:bg-cyan-400',
    neutral: 'bg-muted-foreground',
  }[variant];
  const sizeStyles = { sm: 'text-[11px] px-2 py-0.5', md: 'text-xs px-2.5 py-1' }[size];
  return <span className={`inline-flex max-w-full shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border font-mono font-bold ${variantStyles} ${sizeStyles}`}>
    <span aria-hidden="true" className={`size-1.5 shrink-0 rounded-full ${dotStyles}`} />
    <span className="min-w-0 truncate">{children}</span>
  </span>;
};

export const TaskStatusBadge: React.FC<{ status: TaskStatus }> = ({ status }) => {
  useLocale();
  switch (status) {
    case 'pending': return <Badge variant="neutral">{translate('لسه مبدأش')}</Badge>;
    case 'in_progress': return <Badge variant="info">{translate('تحت التنفيذ')}</Badge>;
    case 'under_review': return <Badge variant="warning">{translate('تحت المراجعة')}</Badge>;
    case 'approved': return <Badge variant="success">{translate('اتعتمدت')}</Badge>;
    case 'revision_requested': return <Badge variant="danger">{translate('محتاجة تعديل')}</Badge>;
    default: return <Badge variant="neutral">{status}</Badge>;
  }
};
