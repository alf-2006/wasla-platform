import { translate, useLocale } from '../../i18n';
import { CalendarDays, Megaphone, Minus, Plus, Trash2, UserRound } from 'lucide-react';
import type { Note } from '../../types/db';
import { formatDate, formatRelativeTime } from '../../lib/dateUtils';
import { parseNoteBonus } from './noteBonus';

const ISO_DATE_PREFIX = /^\d{4}-\d{2}-\d{2}(?:$|T)/;

export function NoteCard({ note, onDelete }: { note: Note; onDelete: (id: number) => void }) {
  useLocale();
  const isMemberTarget = Boolean(note.target_member_id);
  const Icon = isMemberTarget ? UserRound : Megaphone;
  const { bonus, body } = parseNoteBonus(note.text);
  const dateSource = note.created_at && ISO_DATE_PREFIX.test(note.created_at) ? note.created_at : note.date || note.created_at;
  const hasIsoDate = Boolean(dateSource && ISO_DATE_PREFIX.test(dateSource));
  const dateLabel = hasIsoDate && note.created_at
    ? formatRelativeTime(note.created_at)
    : formatDate(dateSource, 'd MMMM yyyy');
  const targetLabel = isMemberTarget
    ? note.target_name || translate('عضو محدد')
    : translate('ملاحظة عامة للفريق');

  return (
    <article className="card-glow lift flex min-w-0 flex-col gap-4 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 shadow-[var(--shadow-sm)] sm:p-5">
      <header className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <span className={`inline-flex min-h-8 max-w-full items-center gap-1.5 rounded-full px-2.5 text-xs font-semibold ${isMemberTarget ? 'bg-[var(--primary-soft)] text-primary dark:text-link' : 'bg-[var(--surface-2)] text-[var(--text-2)]'}`}>
            <Icon size={14} className="shrink-0" aria-hidden="true" />
            <span className="min-w-0 break-words text-start leading-5" dir="auto" title={targetLabel}>{targetLabel}</span>
          </span>
          {bonus !== null && bonus !== 0 && (
            <span className={`inline-flex min-h-8 items-center gap-1 rounded-full border px-2.5 font-mono text-xs font-semibold tabular-nums ${bonus > 0 ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200' : 'border-red-200 bg-red-50 text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200'}`}>
              {bonus > 0 ? <Plus size={13} aria-hidden="true" /> : <Minus size={13} aria-hidden="true" />}
              {Math.abs(bonus)} {bonus > 0 ? translate("بونص") : translate("خصم")}
            </span>
          )}
        </div>
        <button type="button" onClick={() => onDelete(note.id)} className="grid size-11 min-h-0 min-w-0 shrink-0 place-items-center rounded-xl text-[var(--text-muted)] transition-colors hover:bg-red-50 hover:text-red-700 dark:hover:bg-red-950/40" aria-label={translate("امسح الملاحظة")} title={translate("امسح الملاحظة")}>
          <Trash2 size={17} aria-hidden="true" />
        </button>
      </header>
      <p className="flex-1 whitespace-pre-line break-words text-sm leading-7 text-[var(--text)]">{body || <span className="text-[var(--text-muted)]">{translate("مفيش نص")}</span>}</p>
      <footer className="flex items-center justify-between gap-3 border-t border-[var(--border)] pt-3 text-xs text-[var(--text-muted)]">
        <span className="min-w-0 flex-1 break-words text-start font-semibold text-[var(--text-2)]" dir="auto" title={note.author || translate('الإدارة')}>{note.author || translate('الإدارة')}</span>
        <time className="flex shrink-0 items-center gap-1.5" dateTime={hasIsoDate && dateSource ? dateSource : undefined} aria-label={dateSource ? translate("تاريخ الملاحظة: {p0}", {p0: (hasIsoDate ? formatDate(dateSource, 'EEEE d MMMM yyyy، h:mm a') : dateSource)}) : translate("تاريخ الملاحظة غير متاح")} title={dateSource ? (hasIsoDate ? formatDate(dateSource, 'EEEE d MMMM yyyy، h:mm a') : dateSource) : undefined}>
          <CalendarDays size={14} aria-hidden="true" />
          {dateLabel || '—'}
        </time>
      </footer>
    </article>
  );
}
