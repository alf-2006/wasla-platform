import { translate, useLocale } from '../../i18n';
import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { ArrowDown, ArrowUp, ChevronDown, ChevronsUpDown, Eye, RotateCcw, Trash2, UsersRound } from 'lucide-react';
import type { Member, Task, TaskTrackingEntry } from '../../types/db';
import { AR, arCount } from '../../lib/arabic';
import { isolateBidi } from '../../lib/dateUtils';
import { formatTeamList, teamNamesFor } from '../teams/teamUtils';
import { BonusChip, DeadlineChip, STATUS_META, TaskProgress, summarizeTask, taskBonus } from './taskMeta';
import type { TaskSort } from './filters/taskFilters';

type ReviewItem = { task: Task; memberId: number; entry: TaskTrackingEntry };

/**
 * قائمة إجراءات داخل الجدول: مفتوحة واحدة فقط في نفس الوقت،
 * وتُغلق بـ Escape (مع إعادة التركيز للزر) أو بالنقر خارجها.
 */
function TableMenu({ id, openId, onOpenChange, label, trigger, triggerClassName, children }: {
  id: string;
  openId: string | null;
  onOpenChange: (id: string | null) => void;
  label: string;
  trigger: ReactNode;
  triggerClassName: string;
  children: ReactNode;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const menuId = useId();
  const open = openId === id;

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) onOpenChange(null);
    };
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      onOpenChange(null);
      triggerRef.current?.focus({ preventScroll: true });
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [onOpenChange, open]);

  const focusFirst = () => window.requestAnimationFrame(() => {
    listRef.current?.querySelector<HTMLButtonElement>('[role="menuitem"]')?.focus({ preventScroll: true });
  });

  const handleListKeys = (event: KeyboardEvent<HTMLUListElement>) => {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp' && event.key !== 'Home' && event.key !== 'End') return;
    const items = Array.from(listRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? []);
    if (!items.length) return;
    event.preventDefault();
    const current = items.indexOf(document.activeElement as HTMLButtonElement);
    const next = event.key === 'Home' ? 0
      : event.key === 'End' ? items.length - 1
        : (current + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
    items[next]?.focus({ preventScroll: true });
  };

  return (
    <div ref={rootRef} className="task-table-menu relative min-w-0">
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => onOpenChange(open ? null : id)}
        onKeyDown={(event) => {
          if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
          event.preventDefault();
          onOpenChange(id);
          focusFirst();
        }}
        className={triggerClassName}
      >
        {trigger}
        <ChevronDown size={13} className="shrink-0" aria-hidden="true" />
      </button>
      {open && (
        <ul ref={listRef} id={menuId} role="menu" aria-label={label} onKeyDown={handleListKeys} className="task-table-menu-list absolute end-0 top-full z-10 mt-1 grid max-h-60 min-w-52 gap-1 overflow-auto rounded-xl border border-[var(--border)] bg-[var(--surface)] p-2 shadow-[var(--shadow-md)]">
          {children}
        </ul>
      )}
    </div>
  );
}

function SortIndicator({ active, direction }: { active: boolean; direction: 'ascending' | 'descending' }) {
  if (!active) return <ChevronsUpDown size={14} className="shrink-0 opacity-60" aria-hidden="true" />;
  return direction === 'descending'
    ? <ArrowDown size={14} className="shrink-0 text-primary dark:text-link" aria-hidden="true" />
    : <ArrowUp size={14} className="shrink-0 text-primary dark:text-link" aria-hidden="true" />;
}

export function TaskTable({ tasks, members, teamNameById, onReview, onDelete, sort = 'latest', onSort }: { tasks: Task[]; members: Member[]; teamNameById?: ReadonlyMap<number, string>; onReview: (item: ReviewItem) => void; onDelete: (task: Task) => void; sort?: TaskSort; onSort?: (sort: TaskSort) => void }) {
  useLocale();
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const memberName = (id: string | number) => members.find((member) => member.id === Number(id))?.full_name ?? translate('عضو #{p0}', { p0: id });
  const sortableHeaders: Array<{ label: string; sort?: TaskSort }> = [
    { label: 'عنوان المهمة', sort: 'latest' },
    { label: 'الموعد والبونص', sort: 'due' },
    { label: 'المسند لهم' },
    { label: 'الإنجاز' },
    { label: 'الإجراءات' },
  ];
  const sortDirection = (value?: TaskSort): 'ascending' | 'descending' | 'none' => {
    if (!value || value !== sort) return 'none';
    return value === 'latest' ? 'descending' : 'ascending';
  };
  return (
    <div className="tasks-table-shell rounded-[var(--radius-lg)] border border-[var(--border)] bg-[var(--surface)]">
      <table className="data-table w-full text-start text-sm">
        <thead className="bg-[var(--surface-2)] text-[var(--text-muted)]">
          <tr>{sortableHeaders.map(({ label, sort: headerSort }) => <th className="p-2" key={label} aria-sort={headerSort ? sortDirection(headerSort) : undefined}>
            {headerSort && onSort ? <button type="button" className="flex min-h-11 items-center gap-1 rounded-lg px-1 text-start font-bold hover:bg-[var(--surface)] focus:outline-none focus:ring-2 focus:ring-[var(--primary)]" onClick={() => onSort(headerSort)}>{translate(label)}<SortIndicator active={headerSort === sort} direction={headerSort === sort && sortDirection(headerSort) === 'descending' ? 'descending' : 'ascending'} /></button> : <span className="inline-flex min-h-11 items-center px-1">{translate(label)}</span>}
          </th>)}</tr>
        </thead>
        <tbody>
          {tasks.map((task) => {
            const summary = summarizeTask(task);
            const teamNames = teamNamesFor(task.target_team_ids, teamNameById ?? new Map());
            const reviewEntries = summary.entries.filter(([, entry]) => entry.status === 'under_review');
            const approvedEntries = summary.entries.filter(([, entry]) => entry.status === 'approved');
            return (
              <tr key={task.id}>
                <td data-label={translate("عنوان المهمة")}>
                  <span className="grid gap-1">
                    <span className="min-w-0 break-words font-bold [overflow-wrap:anywhere]">{task.title}</span>
                    {summary.awaitingReview > 0 && (
                      <span className={`inline-flex w-fit items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-bold ${STATUS_META.under_review.tone}`}>
                        <Eye size={13} aria-hidden="true" />{arCount(summary.awaitingReview, AR.submission)}{translate(" للمراجعة")}</span>
                    )}
                  </span>
                </td>
                <td data-label={translate("الموعد والبونص")}><span className="flex flex-wrap items-center gap-1.5"><DeadlineChip task={task} summary={summary} /><BonusChip points={taskBonus(task)} /></span></td>
                <td data-label={translate("المسند لهم")}>
                  <span className="grid gap-1">
                    {teamNames.length > 0 && <span className="inline-flex w-fit max-w-full items-center gap-1 rounded-full bg-[var(--primary-soft)] px-2 py-0.5 text-xs font-bold text-[var(--primary-ink)]" title={teamNames.join('، ')}><UsersRound size={13} className="shrink-0" aria-hidden="true" /><span className="truncate">{formatTeamList(teamNames)}</span></span>}
                    <span>{task.assigned_to === 'ALL' ? translate("كل الفريق ({p0})", {p0: (summary.total)}) : arCount(summary.total, AR.member)}</span>
                  </span>
                </td>
                <td data-label={translate("الإنجاز")}>
                  <span className="grid min-w-28 gap-1">
                    <span className="text-xs font-bold tabular-nums">{isolateBidi(`${summary.approved}/${summary.total}`)}{translate(" اتعتمد · ")}{isolateBidi(`${summary.percent}%`)}</span>
                    <TaskProgress summary={summary} compact />
                  </span>
                </td>
                <td data-label={translate("الإجراءات")}>
                  <div className="tasks-table-actions flex min-w-0 flex-wrap items-center gap-2">
                    <button type="button" className="grid size-11 place-items-center rounded-lg border border-[var(--border)] text-[var(--danger)] transition-colors hover:bg-red-50 dark:hover:bg-red-950/40" aria-label={translate("امسح مهمة {p0}", {p0: (task.title)})} onClick={() => onDelete(task)}>
                      <Trash2 size={17} aria-hidden="true" />
                    </button>
                    {summary.awaitingReview > 0 && <TableMenu
                      id={`review-${task.id}`}
                      openId={openMenuId}
                      onOpenChange={setOpenMenuId}
                      label={translate('مراجعة تسليمات المهمة')}
                      triggerClassName="flex min-h-11 max-w-full cursor-pointer items-center gap-1 rounded-lg border border-[var(--primary)] bg-[var(--primary-soft)] px-2.5 text-xs font-bold text-[var(--primary-ink)] hover:bg-[var(--primary)] hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
                      trigger={<><Eye size={14} aria-hidden="true" />{translate("مراجعة (")}{summary.awaitingReview})</>}
                    >
                      {reviewEntries.map(([id, entry]) => {
                        const memberId = Number(id);
                        const name = memberName(id);
                        return <li key={id} role="none"><button type="button" role="menuitem" onClick={() => { setOpenMenuId(null); onReview({ task, memberId, entry }); }} className="flex min-h-11 w-full items-center gap-2 rounded-lg px-2 py-2 text-start text-xs font-bold hover:bg-[var(--surface-2)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]"><Eye size={13} className="shrink-0 text-primary dark:text-link" aria-hidden="true" /><span className="min-w-0 break-words [overflow-wrap:anywhere]">{translate("مراجعة تسليم ")}{name}</span></button></li>;
                      })}
                    </TableMenu>}
                    {summary.approved > 0 && <TableMenu
                      id={`approved-${task.id}`}
                      openId={openMenuId}
                      onOpenChange={setOpenMenuId}
                      label={translate('اعتمادات المهمة')}
                      triggerClassName="flex min-h-11 max-w-full cursor-pointer items-center gap-1 rounded-lg border border-red-200 px-2 text-xs font-bold text-red-800 hover:bg-red-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--danger)] dark:border-red-900 dark:text-red-200 dark:hover:bg-red-950/40"
                      trigger={<><RotateCcw size={14} aria-hidden="true" />{translate("الاعتمادات (")}{summary.approved})</>}
                    >
                      {approvedEntries.map(([id, entry]) => {
                        const memberId = Number(id);
                        const name = memberName(id);
                        return <li key={id} role="none"><button type="button" role="menuitem" onClick={() => { setOpenMenuId(null); onReview({ task, memberId, entry }); }} className="flex min-h-11 w-full items-center gap-2 rounded-lg px-2 py-2 text-start text-xs font-bold hover:bg-[var(--surface-2)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]"><RotateCcw size={13} className="shrink-0 text-red-700" aria-hidden="true" /><span className="min-w-0 break-words [overflow-wrap:anywhere]">{translate("إلغاء اعتماد ")}{name}</span></button></li>;
                      })}
                    </TableMenu>}
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
