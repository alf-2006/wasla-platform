import { CheckCircle2, ExternalLink, History, MessageSquareWarning, RotateCcw, Send, ShieldAlert } from 'lucide-react';
import { translate, localeDirection, useLocale } from '../../i18n';
import type { SubmissionEventType, TaskSubmissionEvent } from '../../types/db';
import { safeHref } from '../../lib/validators';
import { formatDateTime } from '../../lib/dateUtils';

const EVENT_META: Record<SubmissionEventType, { label: string; Icon: typeof Send; tone: string }> = {
  submitted: { label: 'تسليم أولي', Icon: Send, tone: 'border-[var(--border)] bg-[var(--surface-2)] text-[var(--text)]' },
  resubmitted: { label: 'إعادة تسليم بعد التعديل', Icon: Send, tone: 'border-[var(--primary)]/30 bg-[var(--primary-soft)] text-primary dark:text-link' },
  revision_requested: { label: 'طلب تعديل', Icon: MessageSquareWarning, tone: 'border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200' },
  approved: { label: 'تم الاعتماد', Icon: CheckCircle2, tone: 'border-emerald-300 bg-emerald-50 text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-200' },
  approval_revoked: { label: 'إلغاء الاعتماد', Icon: RotateCcw, tone: 'border-red-300 bg-red-50 text-red-900 dark:border-red-800 dark:bg-red-950/30 dark:text-red-200' },
  lead_note: { label: 'ملاحظة مسؤول الفريق', Icon: ShieldAlert, tone: 'border-[var(--border)] bg-[var(--surface-2)] text-[var(--text-2)]' },
};

export function SubmissionTimeline({
  events,
  loading = false,
}: {
  events: TaskSubmissionEvent[];
  loading?: boolean;
}) {
  useLocale();
  if (loading) {
    return <p className="text-xs text-[var(--text-muted)]">{translate("بنحمّل سجل جولات التسليم...")}</p>;
  }
  if (!events || events.length === 0) return null;

  return (
    <div className="grid gap-2 rounded-xl border border-[var(--border)] bg-[var(--bg)] p-3" dir={localeDirection()}>
      <p className="flex items-center gap-1.5 text-xs font-bold text-[var(--text-muted)]">
        <History size={14} aria-hidden="true" />
        {translate("سجل جولات التسليم والمراجعة")} ({events.length})
      </p>
      <ol className="grid gap-2">
        {events.map((ev) => {
          const meta = EVENT_META[ev.event_type] ?? EVENT_META.submitted;
          const Icon = meta.Icon;
          const href = ev.submission_url ? safeHref(ev.submission_url) : null;
          return (
            <li key={ev.id} className={`grid gap-1.5 rounded-xl border p-2.5 text-xs ${meta.tone}`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 font-bold">
                  <Icon size={14} aria-hidden="true" />
                  <span>{translate(meta.label)}</span>
                  <span className="rounded-full border border-current/20 px-1.5 py-0.5 text-[10px]">
                    {translate("جولة #{p0}", { p0: ev.round_number })}
                  </span>
                </span>
                <span className="text-[11px] opacity-80">{formatDateTime(ev.created_at)}</span>
              </div>
              {ev.actor_name && (
                <p className="text-[11px] font-semibold opacity-85">{ev.actor_name}</p>
              )}
              {ev.message && (
                <p className="whitespace-pre-line leading-5">{ev.message}</p>
              )}
              {href && (
                <a
                  href={href}
                  target="_blank"
                  rel="noreferrer noopener"
                  className="inline-flex min-h-9 items-center gap-1.5 break-all font-mono text-[11px] font-bold underline"
                >
                  <ExternalLink size={12} className="shrink-0" aria-hidden="true" />
                  <span dir="ltr" className="break-all text-start">{href}</span>
                </a>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
