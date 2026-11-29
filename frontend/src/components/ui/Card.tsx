import type { HTMLAttributes } from 'react';
import { twMerge } from 'tailwind-merge';

export function Card({ className = '', ...props }: HTMLAttributes<HTMLElement>) {
  return <section className={twMerge('card-glow lift min-w-0 rounded-2xl border border-border bg-card p-5 text-card-foreground shadow-sm sm:p-6', className)} {...props} />;
}
