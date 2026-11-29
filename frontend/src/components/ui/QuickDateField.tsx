import { useId, useMemo, useState } from 'react';
import { useLocale } from '../../i18n';

const CAIRO_TIME_ZONE = 'Africa/Cairo';
const DEFAULT_QUICK_PICKS = ['today', 'tomorrow', 'in3days', 'nextWeek', 'endOfWeek'] as const;

type QuickPick = 'today' | 'tomorrow' | 'in3days' | 'nextWeek' | 'endOfWeek';

type QuickDateFieldProps = {
  id?: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  mode?: 'date' | 'datetime';
  quickPicks?: Array<QuickPick>;
  defaultTime?: string;
  min?: string;
  max?: string;
  required?: boolean;
  hint?: string;
  error?: string;
  disabled?: boolean;
  name?: string;
};

const PICK_LABELS: Record<QuickPick, string> = {
  today: 'النهارده',
  tomorrow: 'بكرة',
  in3days: 'بعد 3 أيام',
  nextWeek: 'بعد أسبوع',
  endOfWeek: 'آخر الأسبوع',
};

function cairoDateParts(date: Date): { year: number; month: number; day: number } {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: CAIRO_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return { year: Number(values.year), month: Number(values.month), day: Number(values.day) };
}

function toDateValue({ year, month, day }: { year: number; month: number; day: number }): string {
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function cairoDateAfter(days: number): string {
  const today = cairoDateParts(new Date());
  const shifted = new Date(Date.UTC(today.year, today.month - 1, today.day + days, 12));
  return toDateValue({ year: shifted.getUTCFullYear(), month: shifted.getUTCMonth() + 1, day: shifted.getUTCDate() });
}

function cairoOffsetMs(date: Date): number {
  const part = new Intl.DateTimeFormat('en-US', {
    timeZone: CAIRO_TIME_ZONE,
    hour: '2-digit',
    timeZoneName: 'longOffset',
  }).formatToParts(date).find(({ type }) => type === 'timeZoneName')?.value ?? 'GMT';
  const match = part.match(/GMT([+-])(\d{2})(?::?(\d{2}))?/);
  if (!match) return 0;
  const minutes = Number(match[2]) * 60 + Number(match[3] ?? 0);
  return (match[1] === '+' ? 1 : -1) * minutes * 60_000;
}

function wallClockDate(value: string): Date | null {
  const match = value.match(/^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?$/);
  if (!match) return null;
  const utcWallClock = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]), Number(match[4] ?? 12), Number(match[5] ?? 0));
  const instant = new Date(utcWallClock - cairoOffsetMs(new Date(utcWallClock)));
  return Number.isNaN(instant.getTime()) ? null : instant;
}

function formatChosenValue(value: string, mode: 'date' | 'datetime', locale: 'ar' | 'en'): string {
  const date = wallClockDate(value);
  if (!date) return value;
  const formatter = new Intl.DateTimeFormat(locale === 'ar' ? 'ar-EG-u-nu-latn' : 'en-US', {
    timeZone: CAIRO_TIME_ZONE,
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    ...(mode === 'datetime' ? { hour: 'numeric', minute: '2-digit' } : {}),
  });
  return formatter.format(date);
}

function valueForPick(pick: QuickPick, mode: 'date' | 'datetime', defaultTime: string): string {
  const today = cairoDateParts(new Date());
  const todayDate = toDateValue(today);
  let dateValue = todayDate;
  if (pick === 'tomorrow') dateValue = cairoDateAfter(1);
  if (pick === 'in3days') dateValue = cairoDateAfter(3);
  if (pick === 'nextWeek') dateValue = cairoDateAfter(7);
  if (pick === 'endOfWeek') {
    const dayOfWeek = new Date(Date.UTC(today.year, today.month - 1, today.day, 12)).getUTCDay();
    dateValue = cairoDateAfter((6 - dayOfWeek + 7) % 7);
  }
  return mode === 'datetime' ? `${dateValue}T${defaultTime || '09:00'}` : dateValue;
}

export function QuickDateField({
  id,
  label,
  value,
  onChange,
  mode = 'date',
  quickPicks = [...DEFAULT_QUICK_PICKS],
  defaultTime = '09:00',
  min,
  max,
  required = false,
  hint,
  error,
  disabled = false,
  name,
}: QuickDateFieldProps) {
  const { locale, t } = useLocale();
  const generatedId = useId();
  const inputId = id ?? generatedId;
  const hintId = `${inputId}-hint`;
  const errorId = `${inputId}-error`;
  const [showNativeInput, setShowNativeInput] = useState(false);
  const describedBy = [hint ? hintId : '', error ? errorId : ''].filter(Boolean).join(' ') || undefined;
  const formattedValue = useMemo(() => value ? formatChosenValue(value, mode, locale) : '', [locale, mode, value]);
  const inputType = mode === 'datetime' ? 'datetime-local' : 'date';

  return (
    <fieldset className="grid min-w-0 gap-2" aria-describedby={describedBy} disabled={disabled}>
      <legend className="text-sm font-bold">
        {label}{required && <span className="ms-1 text-destructive" aria-hidden="true">*</span>}
      </legend>
      <div className="flex min-w-0 flex-wrap gap-2" role="group" aria-label={t('اختيارات سريعة للتاريخ')}>
        {quickPicks.map((pick) => {
          const pickValue = valueForPick(pick, mode, defaultTime);
          const active = value === pickValue;
          return (
            <button
              key={pick}
              type="button"
              aria-pressed={active}
              disabled={disabled}
              onClick={() => { setShowNativeInput(false); onChange(pickValue); }}
              className={`min-h-11 rounded-full border px-3.5 text-xs font-bold transition-colors ${active ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-card text-foreground hover:border-primary hover:text-primary dark:hover:text-link'}`}
            >
              {t(PICK_LABELS[pick])}
            </button>
          );
        })}
        <button
          type="button"
          disabled={disabled}
          onClick={() => setShowNativeInput((current) => !current)}
          className="min-h-11 rounded-full border border-border bg-card px-3.5 text-xs font-bold text-foreground transition-colors hover:border-primary hover:text-primary dark:hover:text-link"
        >
          {t(showNativeInput ? 'إخفاء التاريخ' : 'تاريخ تاني')}
        </button>
      </div>
      <div className="min-w-0 rounded-xl border border-border bg-sunken px-3 py-2.5" aria-live="polite">
        <span className="block text-xs font-bold text-muted-foreground">{t('التاريخ المختار')}</span>
        <span className="block break-words text-sm font-extrabold text-foreground">{formattedValue || t('اختار تاريخ')}</span>
      </div>
      {showNativeInput && (
        <input
          id={inputId}
          name={name}
          type={inputType}
          value={value}
          min={min}
          max={max}
          required={required}
          disabled={disabled}
          lang={locale}
          dir="ltr"
          aria-label={label}
          aria-invalid={Boolean(error) || undefined}
          aria-describedby={describedBy}
          onChange={(event) => onChange(event.target.value)}
          className="min-h-11 w-full rounded-xl border border-input bg-background px-3 text-base text-foreground outline-none transition-colors focus:border-primary focus:ring-4 focus:ring-primary/20"
        />
      )}
      {hint && <p id={hintId} className="text-xs leading-5 text-muted-foreground">{hint}</p>}
      {error && <p id={errorId} className="text-xs font-bold leading-5 text-destructive" role="alert">{error}</p>}
    </fieldset>
  );
}
