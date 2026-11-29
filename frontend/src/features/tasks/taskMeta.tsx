import { translate, translatePlural, useLocale } from '../../i18n';
import { AlertCircle, CalendarCheck2, CalendarClock, CalendarX2, CheckCircle2, Gift } from 'lucide-react';
import type { ReactNode } from 'react';
import type { Task, TaskStatus, TaskTrackingEntry } from '../../types/db';
import { daysRemaining, formatDeadline, formatDeadlineTime, hoursRemaining, isOverdue } from '../../lib/dateUtils';
import { arDaysPhrase, arDurationPhrase, formatSigned } from '../../lib/arabic';
import { Tooltip } from '../../components/ui/Tooltip';

/**
 * صياغة نسبية سليمة نحوياً («فاتها يومين» / «باقي 3 أيام») بدل «منذ يومان» من date-fns.
 * المدى القريب بالساعات/الدقائق، والأبعد بالأيام بصيغة المثنى الصحيحة.
 */
function relativeDeadlineLabel(deadline: string): string {
  const hours = hoursRemaining(deadline);
  if (hours === null) return '—';
  const days = daysRemaining(deadline) ?? 0;
  const shortRange = hours < 0 ? hours > -24 : days === 0;
  const phrase = shortRange ? arDurationPhrase(hours) : arDaysPhrase(days);
  return translate(hours < 0 ? 'فاتها {p0}' : 'باقي {p0}', { p0: phrase });
}

/** مصدر ألوان واحد لكل حالات المهمة وشاراتها؛ الألوان متباينة في الوضعين الفاتح والداكن. */
export const TASK_TONE = {
  late: 'border-status-late-border bg-status-late-bg text-status-late-fg',
  review: 'border-status-review-border bg-status-review-bg text-status-review-fg',
  bonus: 'border-status-bonus-border bg-status-bonus-bg text-status-bonus-fg',
  approved: 'border-status-approved-border bg-status-approved-bg text-status-approved-fg',
  changes: 'border-status-changes-border bg-status-changes-bg text-status-changes-fg',
  pending: 'border-status-pending-border bg-status-pending-bg text-status-pending-fg',
} as const;

type StatusCountForms = Parameters<typeof translatePlural>[1];
type StatusMeta = { label: string; tone: string; countForms: StatusCountForms };

/** تسميات وألوان الحالات — مصدر واحد للبطاقة والجدول والقائمة المنسدلة. */
export const STATUS_META: Record<TaskStatus, StatusMeta> = {
  pending: {
    label: 'لسه مبدأش',
    tone: TASK_TONE.pending,
    countForms: {
      ar: { zero: 'مفيش أعضاء لسه مبدأوش', one: 'عضو واحد لسه مبدأش', two: 'عضوين لسه مبدأوش', few: '{count} أعضاء لسه مبدأوش', many: '{count} عضو لسه مبدأش', other: '{count} عضو لسه مبدأش' },
      en: { zero: 'No members have started', one: '{count} member not started', other: '{count} members not started' },
    },
  },
  in_progress: {
    label: 'تحت التنفيذ',
    tone: TASK_TONE.pending,
    countForms: {
      ar: { zero: 'مفيش أعضاء تحت التنفيذ', one: 'عضو واحد تحت التنفيذ', two: 'عضوين تحت التنفيذ', few: '{count} أعضاء تحت التنفيذ', many: '{count} عضو تحت التنفيذ', other: '{count} عضو تحت التنفيذ' },
      en: { zero: 'No members in progress', one: '{count} member in progress', other: '{count} members in progress' },
    },
  },
  under_review: {
    label: 'تحت المراجعة',
    tone: TASK_TONE.review,
    countForms: {
      ar: { zero: 'مفيش أعضاء تحت المراجعة', one: 'عضو واحد تحت المراجعة', two: 'عضوين تحت المراجعة', few: '{count} أعضاء تحت المراجعة', many: '{count} عضو تحت المراجعة', other: '{count} عضو تحت المراجعة' },
      en: { zero: 'No members awaiting review', one: '{count} member awaiting review', other: '{count} members awaiting review' },
    },
  },
  revision_requested: {
    label: 'محتاجة تعديل',
    tone: TASK_TONE.changes,
    countForms: {
      ar: { zero: 'مفيش أعضاء محتاجين تعديل', one: 'عضو واحد محتاج تعديل', two: 'عضوين محتاجين تعديل', few: '{count} أعضاء محتاجين تعديل', many: '{count} عضو محتاج تعديل', other: '{count} عضو محتاج تعديل' },
      en: { zero: 'No members need changes', one: '{count} member needs changes', other: '{count} members need changes' },
    },
  },
  approved: {
    label: 'اتعتمدت',
    tone: TASK_TONE.approved,
    countForms: {
      ar: { zero: 'مفيش أعضاء اتعتمدوا', one: 'عضو واحد اتعتمد', two: 'عضوين اتعتمدوا', few: '{count} أعضاء اتعتمدوا', many: '{count} عضو اتعتمد', other: '{count} عضو اتعتمد' },
      en: { zero: 'No members approved', one: '{count} member approved', other: '{count} members approved' },
    },
  },
};

/** الحالات التي يضبطها المسؤول يدوياً — الاعتماد يمر فقط عبر نافذة المراجعة (يمنح نقاطاً). */
export const ADMIN_SETTABLE_STATUSES: TaskStatus[] = ['pending', 'in_progress', 'under_review', 'revision_requested'];

export interface TaskSummary {
  entries: Array<[string, TaskTrackingEntry]>;
  total: number;
  approved: number;
  awaitingReview: number;
  percent: number;
  isComplete: boolean;
  overdue: boolean;
  daysLeft: number | null;
}

export function summarizeTask(task: Task): TaskSummary {
  const entries = Object.entries(task.tracking ?? {});
  const total = entries.length;
  const approved = entries.filter(([, entry]) => entry.status === 'approved').length;
  const awaitingReview = entries.filter(([, entry]) => entry.status === 'under_review').length;
  const isComplete = total > 0 && approved === total;
  const deadline = task.has_deadline ? task.deadline_date : null;
  return {
    entries,
    total,
    approved,
    awaitingReview,
    percent: total ? Math.round((approved / total) * 100) : 0,
    isComplete,
    overdue: !isComplete && isOverdue(deadline),
    daysLeft: daysRemaining(deadline),
  };
}

export function statusCounts(summary: TaskSummary): Array<[TaskStatus, number]> {
  const counts = new Map<TaskStatus, number>();
  summary.entries.forEach(([, entry]) => counts.set(entry.status, (counts.get(entry.status) ?? 0) + 1));
  return (Object.keys(STATUS_META) as TaskStatus[]).map((status) => [status, counts.get(status) ?? 0]);
}

/** بونص المهمة كعدد صحيح آمن (0 إن لم تُطبَّق migration 0012 بعد). */
export function taskBonus(task: Pick<Task, 'bonus_points'>): number {
  const value = Number(task.bonus_points ?? 0);
  return Number.isFinite(value) && value > 0 ? Math.trunc(value) : 0;
}

/** شارة البونص — البونص بنفسجي حتى لا يختلط مع حالة المراجعة الكهرمانية. */
export function BonusChip({ points, earned = false, className = '' }: { points: number; earned?: boolean; className?: string }) {
  useLocale();
  if (points <= 0) return null;
  const tone = earned ? TASK_TONE.approved : TASK_TONE.bonus;
  return (
    <span className={`inline-flex min-h-7 items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs font-bold tabular-nums ${tone} ${className}`}>
      <Gift size={14} aria-hidden="true" />
      {earned ? translate('خدت ') : ''}{formatSigned(points)}{translate(' بونص')}
    </span>
  );
}

export function StatusCountChip({ status, count }: { status: TaskStatus; count: number }) {
  useLocale();
  if (count <= 0) return null;
  const meta = STATUS_META[status];
  return <span className={`inline-flex min-h-7 items-center rounded-full border px-2.5 py-0.5 text-xs font-bold ${meta.tone}`} title={translatePlural(count, meta.countForms)}>{translate(meta.label)} <span className="ms-1 tabular-nums">{count}</span></span>;
}

/** موعد مختصر نسبي مع التاريخ الكامل في تلميح قابل للوصول. */
export function TaskDueDate({ task, summary }: { task: Task; summary?: TaskSummary }) {
  useLocale();
  const s = summary ?? summarizeTask(task);
  if (!task.has_deadline || !task.deadline_date) {
    return <span className="inline-flex min-h-7 items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--surface-2)] px-2.5 py-0.5 text-xs font-bold text-[var(--text-2)]"><CalendarX2 size={14} aria-hidden="true" />{translate('بدون موعد')}</span>;
  }
  const absolute = formatDeadline(task.deadline_date, { weekday: true, year: 'always' });
  const relative = s.isComplete ? translate('اكتملت') : relativeDeadlineLabel(task.deadline_date);
  const tone = s.overdue ? TASK_TONE.late : s.daysLeft !== null && s.daysLeft <= 3 ? TASK_TONE.review : 'border-[var(--border)] bg-[var(--surface)] text-[var(--text-2)]';
  return <Tooltip content={absolute}><span className={`inline-flex min-h-7 max-w-full items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-bold ${tone}`}><CalendarClock size={14} aria-hidden="true" /><span className="truncate">{relative}</span></span></Tooltip>;
}

/** شارة الموعد الكاملة — متاحة للجدول والتفاصيل. */
export function DeadlineChip({ task, summary }: { task: Task; summary?: TaskSummary }) {
  useLocale();
  const s = summary ?? summarizeTask(task);
  const base = 'inline-flex min-h-7 items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-bold';
  if (!task.has_deadline || !task.deadline_date) return <span className={`${base} border-[var(--border)] bg-[var(--surface-2)] text-[var(--text-muted)]`}><CalendarX2 size={14} aria-hidden="true" />{translate('بدون موعد')}</span>;
  const date = formatDeadline(task.deadline_date);
  if (s.isComplete) return <span className={`${base} ${TASK_TONE.approved}`}><CheckCircle2 size={14} aria-hidden="true" />{translate('اكتملت · ')}{date}</span>;
  if (s.overdue) {
    const late = s.daysLeft !== null ? Math.abs(s.daysLeft) : 0;
    const lateHours = Math.abs(hoursRemaining(task.deadline_date) ?? 0);
    const since = late ? translate('بقالها {p0}', { p0: arDaysPhrase(late) }) : lateHours > 0 ? translate('بقالها {p0}', { p0: arDurationPhrase(lateHours) }) : '';
    return <span className={`${base} ${TASK_TONE.late}`}><AlertCircle size={14} aria-hidden="true" />{translate('متأخرة ')}{since} · {date}</span>;
  }
  const time = formatDeadlineTime(task.deadline_date);
  const hoursLeft = hoursRemaining(task.deadline_date);
  if (time && hoursLeft !== null && hoursLeft <= 12) return <span className={`${base} ${TASK_TONE.changes}`}><CalendarClock size={14} aria-hidden="true" />{translate('خلال ')}{arDurationPhrase(hoursLeft)} · {time}</span>;
  if (s.daysLeft === 0) return <span className={`${base} ${TASK_TONE.review}`}><CalendarClock size={14} aria-hidden="true" />{translate('ميعادها النهارده')}{time ? ` · ${time}` : ''}</span>;
  if (s.daysLeft !== null && s.daysLeft <= 3) {
    const label = s.daysLeft === 1 ? translate('بكرة') : translate('بعد {p0}', { p0: arDaysPhrase(s.daysLeft) });
    return <span className={`${base} ${TASK_TONE.review}`}><CalendarClock size={14} aria-hidden="true" />{translate(label)} · {date}</span>;
  }
  return <span className={`${base} border-[var(--border)] bg-[var(--surface)] text-[var(--text-2)]`}><CalendarCheck2 size={14} aria-hidden="true" />{date}</span>;
}

/** شريط تقدم الاعتماد. */
export function TaskProgress({ summary, compact = false }: { summary: TaskSummary; compact?: boolean }) {
  useLocale();
  const { approved, total, percent } = summary;
  return (
    <div className="grid gap-1.5">
      {!compact && <div className="flex items-baseline justify-between gap-2 text-xs"><span className="font-bold text-[var(--text-2)]">{translate('الإنجاز')}</span><span className="font-bold tabular-nums text-[var(--text-muted)]">{approved}{translate(' من ')}{total}{translate(' اتعتمد · ')}{percent}%</span></div>}
      <div className="h-2 overflow-hidden rounded-full bg-[var(--surface-2)]" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} aria-label={translate('نسبة الإنجاز {p0}%', { p0: percent })}>
        <div className={`h-full rounded-full transition-[width] duration-500 ${percent === 100 ? 'bg-emerald-600' : 'bg-[var(--primary)]'}`} style={{ width: `${percent}%` }} />
      </div>
    </div>
  );
}

export function TaskSummaryText({ children }: { children: ReactNode }) {
  return <span className="text-xs text-[var(--text-muted)]">{children}</span>;
}
