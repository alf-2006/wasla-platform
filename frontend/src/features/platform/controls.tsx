import { translate, useLocale } from '../../i18n';
import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { normalizeHex } from './settings';

export const inputClass =
  'min-h-11 w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 text-sm text-[var(--text)] placeholder:text-[var(--text-muted)] focus:border-[var(--primary)] focus:outline-none focus:ring-4 focus:ring-[var(--primary-soft)] aria-[invalid=true]:border-[var(--destructive)]';

interface FieldProps {
  id: string;
  label: string;
  hint?: ReactNode;
  error?: string;
  required?: boolean;
  counter?: { value: number; max: number };
  children: ReactNode;
}

export function Field({ id, label, hint, error, required, counter, children }: FieldProps) {
  useLocale();
  return (
    <div className="grid min-w-0 content-start gap-1.5" data-field={id}>
      <div className="flex items-baseline justify-between gap-2">
        <label htmlFor={id} className="text-sm font-bold text-[var(--text)]">
          {translate(label)} {required && <span className="text-[var(--destructive)]" aria-hidden="true">*</span>}
        </label>
        {counter && (
          <span className={`font-mono text-[11px] tabular-nums ${counter.value > counter.max ? 'text-[var(--destructive)]' : 'text-[var(--text-muted)]'}`} aria-hidden="true">
            {counter.value}/{counter.max}
          </span>
        )}
      </div>
      {children}
      {error ? (
        <p id={`${id}-error`} className="text-xs font-bold leading-5 text-[var(--destructive)]" role="alert">{error}</p>
      ) : hint ? (
        <p id={`${id}-hint`} className="text-xs leading-5 text-[var(--text-muted)]">{hint}</p>
      ) : null}
    </div>
  );
}

export interface SegmentOption<T extends string> {
  value: T;
  label: string;
  icon?: ReactNode;
}

/** مجموعة اختيار واحد بشكل أزرار متجاورة (role=radiogroup) */
export function Segmented<T extends string>({ label, hint, value, options, onChange, columns, columnsClassName }: {
  label: string;
  hint?: string;
  value: T;
  options: readonly SegmentOption<T>[];
  onChange: (value: T) => void;
  columns?: number;
  /** بديل متجاوب للعدد الثابت، مثل «grid-cols-2 sm:grid-cols-4» — على الموبايل الضيق يمنع القص */
  columnsClassName?: string;
}) {
  const { dir } = useLocale();
  const labelId = useId();
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([]);
  /** أسهم الكيبورد بتتنقل بين الاختيارات وبتعكس الاتجاه في RTL (نمط radiogroup) */
  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const rtl = dir === 'rtl';
    let next: number | null = null;
    if (event.key === 'ArrowRight') next = index + (rtl ? -1 : 1);
    else if (event.key === 'ArrowLeft') next = index + (rtl ? 1 : -1);
    else if (event.key === 'ArrowDown') next = index + 1;
    else if (event.key === 'ArrowUp') next = index - 1;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = options.length - 1;
    if (next === null) return;
    event.preventDefault();
    const target = (next + options.length) % options.length;
    const option = options[target];
    if (!option) return;
    onChange(option.value);
    optionRefs.current[target]?.focus({ preventScroll: true });
  };
  return (
    <div className="grid min-w-0 gap-1.5">
      <span id={labelId} className="text-sm font-bold text-[var(--text)]">{translate(label)}</span>
      <div
        role="radiogroup"
        aria-labelledby={labelId}
        className={columnsClassName ? `grid gap-2 ${columnsClassName}` : 'grid gap-2'}
        style={columnsClassName ? undefined : { gridTemplateColumns: `repeat(${columns ?? options.length}, minmax(0, 1fr))` }}
      >
        {options.map((option, index) => {
          const active = option.value === value;
          return (
            <button
              key={option.value}
              ref={(node) => { optionRefs.current[index] = node; }}
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => onChange(option.value)}
              onKeyDown={(event) => onKeyDown(event, index)}
              className={`inline-flex min-h-11 min-w-0 items-center justify-center gap-2 rounded-xl border px-2 text-xs font-bold transition-colors sm:text-sm ${
                active
                  ? 'border-primary bg-accent text-accent-foreground shadow-xs'
                  : 'border-border bg-card text-muted-foreground hover:border-primary/40 hover:text-foreground'
              }`}
            >
              {option.icon}
              <span className="min-w-0 truncate" title={translate(option.label)}>{translate(option.label)}</span>
            </button>
          );
        })}
      </div>
      {hint && <p className="text-xs leading-5 text-muted-foreground">{hint}</p>}
    </div>
  );
}

/** منتقي لون: دائرة اختيار + حقل Hex نصي متزامنين */
export function ColorField({ id, label, hint, value, onChange, error }: {
  id: string;
  label: string;
  hint?: string;
  value: string;
  onChange: (hex: string) => void;
  error?: string;
}) {
  useLocale();
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  const commit = (raw: string) => {
    const hex = normalizeHex(raw);
    if (hex) onChange(hex);
    else setText(value);
  };
  return (
    <Field id={id} label={translate(label)} hint={hint} error={error}>
      <div className="flex min-w-0 items-center gap-2">
        <span className="relative inline-grid size-11 shrink-0 overflow-hidden rounded-xl border border-border shadow-xs" style={{ background: value }}>
          <input
            type="color"
            aria-label={translate("{p0} — منتقي الألوان", {p0: (label)})}
            value={normalizeHex(value) ?? '#000000'}
            onChange={(e) => onChange(e.target.value.toLowerCase())}
            className="absolute inset-0 size-full cursor-pointer opacity-0"
          />
        </span>
        <input
          id={id}
          dir="ltr"
          inputMode="text"
          spellCheck={false}
          autoComplete="off"
          maxLength={7}
          value={text}
          aria-invalid={Boolean(error) || undefined}
          onChange={(e) => {
            setText(e.target.value);
            const hex = normalizeHex(e.target.value);
            if (hex && e.target.value.replace('#', '').length === 6) onChange(hex);
          }}
          onBlur={(e) => commit(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              commit((e.target as HTMLInputElement).value);
            }
          }}
          className={`${inputClass} min-w-0 flex-1 font-mono uppercase`}
        />
      </div>
    </Field>
  );
}

/** مفتاح تشغيل/إيقاف يمكن الوصول إليه (role=switch) */
export function Switch({ id, label, description, checked, onChange }: {
  id: string;
  label: string;
  description?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  useLocale();
  return (
    <div className="flex items-start justify-between gap-4 rounded-xl border border-border bg-[var(--surface-2)] p-3">
      <div className="min-w-0">
        <label htmlFor={id} className="text-sm font-bold text-[var(--text)]">{translate(label)}</label>
        {description && <p className="mt-0.5 text-xs leading-5 text-[var(--text-muted)]">{description}</p>}
      </div>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className="-my-1.5 -me-1 inline-grid h-11 w-14 shrink-0 place-items-center rounded-full"
      >
        <span
          aria-hidden="true"
          className={`relative inline-flex h-7 w-12 items-center rounded-full border transition-colors ${checked ? 'border-primary bg-primary' : 'border-border bg-[var(--input)]'}`}
        >
          <span
            className={`absolute top-1/2 size-5 -translate-y-1/2 rounded-full bg-[var(--card)] shadow-sm transition-all ${checked ? 'start-[calc(100%-1.4rem)]' : 'start-0.5'}`}
          />
        </span>
      </button>
    </div>
  );
}
