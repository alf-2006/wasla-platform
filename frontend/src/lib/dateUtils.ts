import { format, formatDistance, isValid, parseISO } from 'date-fns';
import { ar } from 'date-fns/locale/ar';
import { enUS } from 'date-fns/locale/en-US';
import { formatInTimeZone, fromZonedTime, toZonedTime } from 'date-fns-tz';
import { getLocale } from '../i18n';

export const APP_TIME_ZONE = 'Africa/Cairo';
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 1000 * 60 * 60 * 24;
const displayLocale = () => getLocale() === 'en' ? enUS : ar;

function parseAppDate(value: string | Date): Date | null {
  try {
    if (value instanceof Date) return isValid(value) ? value : null;
    if (DATE_ONLY.test(value)) return fromZonedTime(`${value}T12:00:00`, APP_TIME_ZONE);
    const hasZone = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(value);
    const parsed = hasZone ? parseISO(value) : fromZonedTime(value.replace(' ', 'T'), APP_TIME_ZONE);
    return isValid(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function safeFallback(value: string | null | undefined): string {
  return value || '—';
}

/** تنسيق التاريخ مع اعتبار كل التواريخ المعروضة بتوقيت القاهرة. */
export function formatDate(dateString: string | null | undefined, formatStr = 'd MMMM yyyy'): string {
  if (!dateString) return '—';
  const date = parseAppDate(dateString);
  if (!date) return safeFallback(dateString);
  try {
    return formatInTimeZone(date, APP_TIME_ZONE, formatStr, { locale: displayLocale() });
  } catch {
    return dateString;
  }
}

export function formatDateTime(dateString: string | null | undefined): string {
  return formatDate(dateString, getLocale() === 'en' ? 'd MMMM yyyy, h:mm a' : 'd MMMM yyyy، h:mm a');
}

export function formatRelativeTime(dateString: string | null | undefined): string {
  if (!dateString) return '—';
  const date = parseAppDate(dateString);
  if (!date) return dateString;
  try {
    return formatDistance(date, new Date(), { locale: displayLocale(), addSuffix: true });
  } catch {
    return dateString;
  }
}

/** التاريخ بدون وقت يعني نهاية اليوم بتوقيت القاهرة. */
export function parseDeadline(deadlineString: string | null | undefined): Date | null {
  if (!deadlineString) return null;
  try {
    if (DATE_ONLY.test(deadlineString)) {
      const endOfDay = fromZonedTime(`${deadlineString}T23:59:59.999`, APP_TIME_ZONE);
      return isValid(endOfDay) ? endOfDay : null;
    }
    return parseAppDate(deadlineString);
  } catch {
    return null;
  }
}

export function isOverdue(deadlineString: string | null | undefined): boolean {
  const deadline = parseDeadline(deadlineString);
  return deadline ? deadline.getTime() < Date.now() : false;
}

/** عدد الأيام التقويمية المتبقية حسب تقويم القاهرة: 0 = اليوم. */
export function daysRemaining(deadlineString: string | null | undefined): number | null {
  const deadline = parseDeadline(deadlineString);
  if (!deadline) return null;
  const todayCairo = toZonedTime(new Date(), APP_TIME_ZONE);
  const targetCairo = toZonedTime(deadline, APP_TIME_ZONE);
  const todayNoon = new Date(todayCairo);
  const targetNoon = new Date(targetCairo);
  todayNoon.setHours(12, 0, 0, 0);
  targetNoon.setHours(12, 0, 0, 0);
  return Math.round((targetNoon.getTime() - todayNoon.getTime()) / DAY_MS);
}

/** تاريخ القاهرة بصيغة YYYY-MM-DD. */
export function toISODate(date: Date): string {
  return formatInTimeZone(date, APP_TIME_ZONE, 'yyyy-MM-dd');
}

export function addDaysISO(days: number, from: Date = new Date()): string {
  const date = toZonedTime(from, APP_TIME_ZONE);
  date.setHours(12, 0, 0, 0);
  date.setDate(date.getDate() + days);
  return toISODate(fromZonedCairo(date));
}

function fromZonedCairo(date: Date): Date {
  return fromZonedTime(format(date, "yyyy-MM-dd'T'HH:mm:ss"), APP_TIME_ZONE);
}

export function hasDeadlineTime(deadlineString: string | null | undefined): boolean {
  return Boolean(deadlineString && !DATE_ONLY.test(deadlineString) && parseDeadline(deadlineString));
}

/** يدمج تاريخاً وساعة محليين في لحظة ISO ثابتة بتوقيت القاهرة. */
export function combineLocalDateTime(date: string, time: string): string {
  const instant = fromZonedTime(`${date}T${time}:00`, APP_TIME_ZONE);
  return formatInTimeZone(instant, APP_TIME_ZONE, `yyyy-MM-dd'T'HH:mm:ssXXX`);
}

export function hoursRemaining(deadlineString: string | null | undefined): number | null {
  const deadline = parseDeadline(deadlineString);
  return deadline ? (deadline.getTime() - Date.now()) / 3_600_000 : null;
}

export function formatDeadlineTime(deadlineString: string | null | undefined): string | null {
  if (!hasDeadlineTime(deadlineString)) return null;
  const deadline = parseDeadline(deadlineString);
  return deadline ? formatInTimeZone(deadline, APP_TIME_ZONE, 'h:mm a', { locale: displayLocale() }) : null;
}

export function formatDeadline(
  deadlineString: string | null | undefined,
  { weekday = false, year = 'auto' }: { weekday?: boolean; year?: 'auto' | 'always' | 'never' } = {},
): string {
  const deadline = parseDeadline(deadlineString);
  if (!deadline) return deadlineString || '—';
  const nowCairo = toZonedTime(new Date(), APP_TIME_ZONE);
  const deadlineCairo = toZonedTime(deadline, APP_TIME_ZONE);
  const showYear = year === 'always' || (year === 'auto' && deadlineCairo.getFullYear() !== nowCairo.getFullYear());
  const datePart = formatInTimeZone(deadline, APP_TIME_ZONE, `${weekday ? 'EEEE ' : ''}d MMMM${showYear ? ' yyyy' : ''}`, { locale: displayLocale() });
  const timePart = formatDeadlineTime(deadlineString);
  return timePart ? `${datePart}${getLocale() === 'en' ? ', ' : '، '}${timePart}` : datePart;
}

/** عزل نص اتجاهي حتى لا تتشوّه النطاقات (dd/MM - dd/MM) داخل جملة عربية. */
export function isolateBidi(text: string): string {
  return `\u2066${text}\u2069`;
}

/** نطاق تاريخ مقروء: نفس اليوم ← تاريخ واحد، نفس الشهر ← «5 – 9 نوفمبر»، وإلا تاريخان كاملان. */
export function formatDateRange(start: string | null | undefined, end: string | null | undefined): string {
  if (!start && !end) return '—';
  if (!start) return formatDate(end);
  if (!end || start === end) return formatDate(start);
  const startDate = parseAppDate(start);
  const endDate = parseAppDate(end);
  if (!startDate || !endDate) return `${formatDate(start)} — ${formatDate(end)}`;
  const startCairo = toZonedTime(startDate, APP_TIME_ZONE);
  const endCairo = toZonedTime(endDate, APP_TIME_ZONE);
  const sameMonth = startCairo.getMonth() === endCairo.getMonth() && startCairo.getFullYear() === endCairo.getFullYear();
  if (!sameMonth) return isolateBidi(`${formatDate(start)} — ${formatDate(end)}`);
  const day = formatInTimeZone(startDate, APP_TIME_ZONE, 'd', { locale: displayLocale() });
  const tail = formatDate(end);
  return isolateBidi(`${day} – ${tail}`);
}
