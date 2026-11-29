import { translate, useLocale } from '../../i18n';
import { useMemo, useState } from 'react';
import { CheckCircle2, ClipboardList, Eye, ExternalLink, Loader2, MessageSquareText, RotateCcw, UserRound } from 'lucide-react';
import type { Member, Task, TaskStatus, TaskTrackingEntry } from '../../types/db';
import { Modal } from '../../components/ui/Modal';
import { Button } from '../../components/ui/Button';
import { toast } from '../../store/toast';
import { handleSupabaseError } from '../../lib/errorHandler';
import { safeHref } from '../../lib/validators';
import { formatDateTime, isolateBidi } from '../../lib/dateUtils';
import { useUpdateTaskStatus } from './api';
import { ADMIN_SETTABLE_STATUSES, STATUS_META, StatusCountChip, TASK_TONE, TaskDueDate, TaskProgress, BonusChip, taskBonus, summarizeTask, statusCounts } from './taskMeta';

type ReviewItem = { task: Task; memberId: number; entry: TaskTrackingEntry };

const STATUS_ORDER: Record<TaskStatus, number> = { under_review: 0, revision_requested: 1, in_progress: 2, pending: 3, approved: 4 };

function memberInitials(name: string): string {
  const letters = name.trim().split(/\s+/).map((part) => part[0]).filter(Boolean).slice(0, 2).join('');
  return letters || '#';
}

export function TaskDetailDrawer({ task, members, isOpen, onClose, onReview }: { task: Task; members: Member[]; isOpen: boolean; onClose: () => void; onReview: (item: ReviewItem) => void }) {
  const { dir } = useLocale();
  const updateStatus = useUpdateTaskStatus();
  const [busyMember, setBusyMember] = useState<number | null>(null);
  const summary = summarizeTask(task);

  const memberById = useMemo(() => new Map(members.map((member) => [member.id, member])), [members]);
  const rows = useMemo(() => [...summary.entries].sort(([idA, a], [idB, b]) => {
    const order = STATUS_ORDER[a.status] - STATUS_ORDER[b.status];
    if (order !== 0) return order;
    return (memberById.get(Number(idA))?.full_name ?? `عضو #${idA}`).localeCompare(memberById.get(Number(idB))?.full_name ?? `عضو #${idB}`, dir === 'rtl' ? 'ar' : 'en');
  }), [dir, memberById, summary.entries]);

  const nameOf = (id: number) => memberById.get(id)?.full_name ?? translate('عضو #{p0}', { p0: id });
  const changeStatus = async (memberId: number, entry: TaskTrackingEntry, next: TaskStatus | 'approve') => {
    if (next === entry.status) return;
    if (next === 'approve') {
      onReview({ task, memberId, entry });
      return;
    }
    setBusyMember(memberId);
    try {
      await updateStatus.mutateAsync({ taskId: task.id, memberId, status: next, note: entry.note ?? '', submissionUrl: entry.submission_url ?? '', currentTracking: task.tracking ?? {} });
      toast.success(translate('اتحدّثت حالة {p0} لـ «{p1}».', { p0: nameOf(memberId), p1: translate(STATUS_META[next].label) }));
    } catch (cause) {
      toast.error(handleSupabaseError(cause).message || translate('معرفناش نحدّث الحالة — مفيش حاجة اتغيرت.'));
    } finally {
      setBusyMember(null);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={task.title}
      subtitle={translate('الإنجاز {p0} من {p1} · {p2}%', { p0: summary.approved, p1: summary.total, p2: summary.percent })}
      icon={<ClipboardList size={20} aria-hidden="true" />}
      maxWidth="2xl"
    >
      <div className="grid gap-6">
        <section className="grid gap-3 rounded-2xl border border-[var(--border)] bg-[var(--surface-2)] p-4" aria-label={translate('ملخص المهمة')}>
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <TaskDueDate task={task} summary={summary} />
            <BonusChip points={taskBonus(task)} />
            <span className="ms-auto text-xs font-bold tabular-nums text-[var(--text-muted)]">{translate('{p0} عضو', { p0: summary.total })}</span>
          </div>
          <TaskProgress summary={summary} />
          <div className="flex flex-wrap gap-1.5" aria-label={translate('ملخص حالات أعضاء المهمة')}>
            {statusCounts(summary).map(([status, count]) => <StatusCountChip key={status} status={status} count={count} />)}
          </div>
        </section>
        {task.description && (
          <section className="grid gap-2" aria-labelledby="task-detail-description-heading">
            <h3 id="task-detail-description-heading" className="text-xs font-extrabold uppercase tracking-wide text-[var(--text-muted)]">{translate('وصف المهمة')}</h3>
            <p className="whitespace-pre-line text-sm leading-7 text-[var(--text-2)]">{task.description}</p>
          </section>
        )}
        <section className="grid gap-3" aria-labelledby="task-detail-members-heading">
          <div className="flex items-baseline justify-between gap-3">
            <h3 id="task-detail-members-heading" className="text-xs font-extrabold uppercase tracking-wide text-[var(--text-muted)]">{translate('أعضاء المهمة')}</h3>
            <span className="text-xs font-bold tabular-nums text-[var(--text-muted)]">{isolateBidi(`${summary.approved}/${summary.total}`)} · {isolateBidi(`${summary.percent}%`)}</span>
          </div>
          {rows.length === 0 ? <p className="rounded-xl border border-dashed border-[var(--border)] p-4 text-center text-sm text-[var(--text-muted)]">{translate('مفيش حد مكلف بالمهمة دي.')}</p> : (
            <ul className="task-detail-member-list items-start md:grid-cols-2">
              {rows.map(([id, entry]) => {
                const memberId = Number(id);
                const name = nameOf(memberId);
                const meta = STATUS_META[entry.status] ?? STATUS_META.pending;
                const isBusy = busyMember === memberId;
                const href = entry.submission_url ? safeHref(entry.submission_url) : null;
                return (
                  <li key={id} className="task-detail-member grid gap-3 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-3.5 shadow-[var(--shadow-xs)]">
                    <div className="flex min-w-0 items-start gap-3">
                      <span className="task-detail-avatar" aria-hidden="true">{memberById.get(memberId) ? memberInitials(name) : <UserRound size={16} />}</span>
                      <div className="grid min-w-0 flex-1 gap-1">
                        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                          <span className="min-w-0 basis-full break-words font-bold sm:basis-auto">{name}</span>
                          <span className={`rounded-full border px-2 py-0.5 text-[11px] font-bold ${meta.tone}`}>{translate(meta.label)}</span>
                        </div>
                        {entry.updated_at && <p className="text-xs text-[var(--text-muted)]">{translate('آخر تحديث: ')}{formatDateTime(entry.updated_at)}</p>}
                      </div>
                    </div>
                    {(entry.note || entry.admin_feedback) && (
                      <div className="flex min-w-0 gap-2 rounded-xl bg-[var(--surface-2)] p-3 text-sm leading-6">
                        <MessageSquareText size={16} className="mt-0.5 shrink-0 text-[var(--text-muted)]" aria-hidden="true" />
                        <p className="min-w-0 whitespace-pre-line break-words">{entry.admin_feedback || entry.note}</p>
                      </div>
                    )}
                    {href && <a href={href} target="_blank" rel="noreferrer noopener" title={href} className="flex min-h-11 min-w-0 items-center gap-2 rounded-xl border border-[var(--border)] px-3 text-sm font-bold text-primary transition-colors hover:border-primary/40 hover:bg-[var(--primary-soft)] dark:text-link"><ExternalLink size={16} className="shrink-0" aria-hidden="true" /><span className="shrink-0">{translate('فتح التسليم')}</span><span dir="ltr" className="min-w-0 flex-1 truncate text-end font-mono text-[11px] font-medium text-[var(--text-muted)]">{href}</span></a>}
                    <div className="flex flex-wrap items-center gap-2 border-t border-[var(--border)] pt-3" role="group" aria-label={translate('إجراءات {p0}', { p0: name })}>
                      {entry.status === 'under_review' && <Button size="sm" className="shrink-0" onClick={() => onReview({ task, memberId, entry })} icon={<Eye size={16} />}><span>{translate('مراجعة التسليم')}</span></Button>}
                      {entry.status === 'approved' && <Button size="sm" variant="danger" className="shrink-0" onClick={() => onReview({ task, memberId, entry })} icon={<RotateCcw size={16} />}><span>{translate('إلغاء اعتماد')}</span></Button>}
                      {entry.status !== 'approved' && <label className="relative min-w-0 w-full"><span className="sr-only">{translate('حالة {p0}', { p0: name })}</span><select value={entry.status} onChange={(event) => void changeStatus(memberId, entry, event.target.value as TaskStatus | 'approve')} disabled={isBusy} className={`min-h-11 w-full appearance-none rounded-xl border bg-[var(--surface-2)] px-3 pe-9 text-sm font-bold ${meta.tone} disabled:cursor-wait disabled:opacity-70`}><option value={entry.status}>{translate(meta.label)}</option>{ADMIN_SETTABLE_STATUSES.filter((status) => status !== entry.status).map((status) => <option key={status} value={status}>{translate(STATUS_META[status].label)}</option>)}<option value="approve">{translate('اعتمد…')}</option></select><span className="pointer-events-none absolute inset-y-0 end-3 grid place-items-center">{isBusy ? <Loader2 size={15} className="animate-spin" aria-hidden="true" /> : <span aria-hidden="true">⌄</span>}</span></label>}
                      {entry.status === 'approved' && <span className={`inline-flex min-h-11 items-center gap-1 rounded-xl border px-3 text-sm font-bold ${TASK_TONE.approved}`}><CheckCircle2 size={16} aria-hidden="true" />{translate('اتعتمدت')}</span>}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>
    </Modal>
  );
}
