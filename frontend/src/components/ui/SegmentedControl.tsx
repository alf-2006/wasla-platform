import { useRef } from 'react';
import type { KeyboardEvent } from 'react';
import type { LucideIcon } from 'lucide-react';
import { translate, useLocale } from '../../i18n';

export type SegmentedControlOption = { value: string; label: string; icon?: LucideIcon; count?: number; hideLabelOnMobile?: boolean };
export interface SegmentedControlProps {
  options: SegmentedControlOption[];
  value: string;
  onChange: (value: string) => void;
  ariaLabel: string;
  size?: 'sm' | 'md';
}

export function SegmentedControl({ options, value, onChange, ariaLabel, size = 'md' }: SegmentedControlProps) {
  const { locale } = useLocale();
  const refs = useRef<Array<HTMLButtonElement | null>>([]);
  const activeIndex = Math.max(0, options.findIndex((option) => option.value === value));
  const select = (index: number) => {
    const option = options[index];
    if (!option) return;
    onChange(option.value);
    refs.current[index]?.focus();
  };
  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    let next: number | undefined;
    if (event.key === 'ArrowRight') next = index + (locale === 'ar' ? -1 : 1);
    if (event.key === 'ArrowLeft') next = index + (locale === 'ar' ? 1 : -1);
    if (event.key === 'Home') next = 0;
    if (event.key === 'End') next = options.length - 1;
    if (next === undefined) return;
    event.preventDefault();
    select((next + options.length) % options.length);
  };
  return (
    <div className={`wasla-segmented-control ${size === 'sm' ? 'is-small' : ''}`} role="radiogroup" aria-label={translate(ariaLabel)}>
      {options.map(({ value: optionValue, label, icon: Icon, count, hideLabelOnMobile }, index) => {
        const selected = value === optionValue;
        return <button
          key={optionValue}
          ref={(node) => { refs.current[index] = node; }}
          type="button"
          role="radio"
          aria-checked={selected}
          tabIndex={selected ? 0 : -1}
          className={`wasla-segmented-option ${selected ? 'is-active' : ''}`}
          onClick={() => onChange(optionValue)}
          onKeyDown={(event) => onKeyDown(event, index)}
        >
          {Icon && <Icon size={16} aria-hidden="true" />}
          <span className={hideLabelOnMobile ? 'wasla-segmented-label-mobile-hidden' : undefined}>{translate(label)}</span>
          {count !== undefined && <span className="wasla-tab-count" aria-label={String(count)}>{count}</span>}
        </button>;
      })}
      <span className="sr-only" aria-live="polite">{options[activeIndex] ? translate(options[activeIndex].label) : ''}</span>
    </div>
  );
}
