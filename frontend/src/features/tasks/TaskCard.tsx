import { translate, translatePlural, useLocale } from '../../i18n';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { CheckCircle2, Eye, MoreHorizontal, Trash2, UsersRound } from 'lucide-react';
import type { Member, Task, TaskTrackingEntry } from '../../types/db';
import { formatDate, isolateBidi } from '../../lib/dateUtils';
import { Button } from '../../components/ui/Button';
import { OverflowMenu } from '../../components/ui/OverflowMenu';
import { TaskDetailDrawer } from './TaskDetailDrawer';
import { formatTeamList, teamNamesFor } from '../teams/teamUtils';
import { StatusCountChip, TaskDueDate, TaskProgress, summarizeTask, statusCounts, taskBonus, BonusChip } from './taskMeta';

type ReviewItem = { task: Task; memberId: number; entry: TaskTrackingEntry };

const REVIEW_ACTION_FORMS = {
  ar: { one: 'راجع ({count})', two: 'راجع ({count})', few: 'راجع ({count})', many: 'راجع ({count})', other: 'راجع ({count})' },
  en: { one: 'Review ({count})', other: 'Review ({count})' },
};

function initials(name: string): string {
  return name.trim().split(/\s+/).map((part) => part[0]).filter(Boolean).slice(0, 2).join('') || '#';
}

export function TaskCard({ task, members, teamNameById, onReview, onDelete }: { task: Task; members: Member[]; teamNameById?: ReadonlyMap<number, string>; onReview: (item: ReviewItem) => void; onDelete: (task: Task) => void }) {
  useLocale();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [searchParams, setSearchParams] = useSearchParams();
  const openedFromQuery = useRef(false);
  const cardRef = useRef<HTMLElement>(null);
  const summary = summarizeTask(task);
  const teamNames = teamNamesFor(task.target_team_ids, teamNameById ?? new Map());
  const memberById = useMemo(() => new Map(members.map((member) => [member.id, member])), [members]);
  const assignedIds = useMemo(() => summary.entries.map(([id]) => Number(id)).filter((id) => Number.isFinite(id)), [summary.entries]);
  const reviewEntry = summary.entries.find(([, entry]) => entry.status === 'under_review');
  const previewMembers = assignedIds.slice(0, 5);
  const remainingMembers = Math.max(0, assignedIds.length - previewMembers.length);

  useEffect(() => {
    const requestedTask = searchParams.get('task');
    if (requestedTask !== String(task.id)) {
      openedFromQuery.current = false;
      return;
    }
    if (openedFromQuery.current) return;
    openedFromQuery.current = true;
    setDrawerOpen(true);
    const frame = window.requestAnimationFrame(() => cardRef.current?.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'center', inline: 'nearest' }));
    return () => window.cancelAnimationFrame(frame);
  }, [searchParams, task.id]);

  const closeDrawer = () => {
    setDrawerOpen(false);
    if (searchParams.get('task') !== String(task.id)) return;
    const next = new URLSearchParams(searchParams);
    next.delete('task');
    setSearchParams(next, { replace: true });
  };

  return (
    <article ref={cardRef} id={`task-${task.id}`} className="task-card card-glow lift flex min-w-0 flex-col gap-3 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 shadow-[var(--shadow-sm)] sm:p-5">
      <header className="grid gap-2.5">
        <div className="flex min-w-0 items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <h3 className="break-words text-base font-extrabold leading-7 text-[var(--text)]">{task.title}</h3>
            {teamNames.length > 0 && <p className="mt-1 flex min-w-0 items-center gap-1.5 truncate text-xs font-bold text-[var(--text-muted)]" title={teamNames.join('، ')}><UsersRound size={14} className="shrink-0" aria-hidden="true" /><span className="truncate">{formatTeamList(teamNames)}</span></p>}
          </div>
          <OverflowMenu
            label="إجراءات المهمة"
            icon={MoreHorizontal}
            items={[{ id: 'delete', label: 'حذف المهمة', icon: Trash2, destructive: true, onSelect: () => onDelete(task) }]}
          />
        </div>
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          <TaskDueDate task={task} summary={summary} />
          <BonusChip points={taskBonus(task)} />
          {statusCounts(summary).map(([status, count]) => <StatusCountChip key={status} status={status} count={count} />)}
        </div>
      </header>

      <div className="grid gap-2">
        <div className="flex items-center justify-between gap-3 text-xs font-bold text-[var(--text-muted)]"><span>{translate('الإنجاز')}</span><span className="tabular-nums">{isolateBidi(`${summary.approved}/${summary.total}`)} · {isolateBidi(`${summary.percent}%`)}</span></div>
        <TaskProgress summary={summary} compact />
      </div>

      <div className="flex min-w-0 items-center justify-between gap-3 border-t border-[var(--border)] pt-3">
        <div className="flex min-w-0 items-center gap-2" role="img" aria-label={translatePlural(summary.total, { ar: { zero: 'مفيش أعضاء مكلفين', one: 'عضو واحد مكلف', two: 'عضوين مكلفين', few: '{count} أعضاء مكلفين', many: '{count} عضو مكلف', other: '{count} عضو مكلف' }, en: { zero: 'No assigned members', one: '{count} assigned member', other: '{count} assigned members' } })}>
          {previewMembers.length > 0 ? <div className="flex -space-x-2 rtl:space-x-reverse">
            {previewMembers.map((memberId) => {
              const member = memberById.get(memberId);
              const name = member?.full_name ?? translate('عضو #{p0}', { p0: memberId });
              return <span key={memberId} className="task-avatar" title={name} aria-hidden="true">{member ? initials(name) : <UsersRound size={15} />}</span>;
            })}
            {remainingMembers > 0 && <span className="task-avatar task-avatar-more" title={translatePlural(remainingMembers, { ar: { one: 'عضو إضافي', two: 'عضوان إضافيان', few: '{count} أعضاء إضافيين', many: '{count} عضو إضافي', other: '{count} عضو إضافي' }, en: { one: '{count} more member', other: '{count} more members' } })}>+{remainingMembers}</span>}
          </div> : <span className="text-xs text-[var(--text-muted)]">{translate('مفيش حد مكلف بالمهمة دي.')}</span>}
        </div>
        {summary.isComplete && <span className="inline-flex shrink-0 items-center gap-1 text-xs font-bold text-emerald-700 dark:text-emerald-300"><CheckCircle2 size={15} aria-hidden="true" />{translate('مكتملة')}</span>}
      </div>

      <footer className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs text-[var(--text-muted)]">{translate('اتسندت في ')}{formatDate(task.created_at, 'd MMMM yyyy')}</span>
        <div className="flex min-w-0 flex-wrap items-center justify-end gap-2">
          {reviewEntry && <Button size="sm" onClick={() => onReview({ task, memberId: Number(reviewEntry[0]), entry: reviewEntry[1] })} icon={<Eye size={16} />} aria-label={translatePlural(summary.awaitingReview, REVIEW_ACTION_FORMS)}>{translatePlural(summary.awaitingReview, REVIEW_ACTION_FORMS)}</Button>}
          <Button size="sm" variant="secondary" onClick={() => setDrawerOpen(true)}>{translate('التفاصيل')}</Button>
        </div>
      </footer>
      <TaskDetailDrawer task={task} members={members} isOpen={drawerOpen} onClose={closeDrawer} onReview={(item) => { closeDrawer(); onReview(item); }} />
    </article>
  );
}
