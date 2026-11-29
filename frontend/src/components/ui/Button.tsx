import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { Loader2 } from 'lucide-react';
import { twMerge } from 'tailwind-merge';

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger';
type Size = 'md' | 'sm';
export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
  icon?: ReactNode;
  fullOnMobile?: boolean;
  isLoading?: boolean;
  loading?: boolean;
  loadingText?: string;
}
const variants: Record<Variant, string> = {
  primary: 'border-transparent bg-primary text-primary-foreground shadow-sm hover:bg-primary-hover',
  secondary: 'border-border bg-card text-foreground shadow-xs hover:border-primary/45 hover:bg-accent hover:text-accent-foreground',
  ghost: 'border-transparent bg-transparent text-primary hover:bg-accent dark:text-link',
  danger: 'border-transparent bg-destructive text-destructive-foreground shadow-xs hover:bg-red-700',
};
const sizes: Record<Size, string> = {
  md: 'px-4 py-2.5 text-sm',
  sm: 'px-3 py-1.5 text-xs',
};
export function Button({ variant = 'primary', size = 'md', icon, fullOnMobile = false, isLoading = false, loading = false, loadingText, className = '', children, disabled, ...props }: ButtonProps) {
  const busy = isLoading || loading;
  const isDisabled = disabled || busy;
  return (
    <button {...props} disabled={isDisabled} aria-busy={busy || undefined} aria-disabled={isDisabled || undefined}
      className={twMerge('inline-flex min-h-[var(--touch)] max-w-full cursor-pointer items-center justify-center gap-2 rounded-xl border font-bold transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:border-border disabled:bg-muted disabled:text-muted-foreground disabled:shadow-none disabled:opacity-70', sizes[size], variants[variant], fullOnMobile && 'w-full sm:w-auto', className)}>
      {busy ? <Loader2 size={17} aria-hidden="true" className="shrink-0 animate-spin" /> : icon}
      <span className="min-w-0">{busy && loadingText ? loadingText : children}</span>
    </button>
  );
}
