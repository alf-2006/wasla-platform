import type { Member, Task, TaskTrackingEntry } from '../../../types/db';
import { normalizeArabic } from '../../../lib/arabic';
import { parseDeadline } from '../../../lib/dateUtils';
import { summarizeTask } from '../taskMeta';

export type TaskFilterStatus = 'all' | 'late' | 'review' | 'changes' | 'done';
export type TaskSort = 'due' | 'latest' | 'late';
export type ReviewItem = { task: Task; memberId: number; entry: TaskTrackingEntry };

export function taskMatchesStatus(task: Task, status: TaskFilterStatus): boolean {
  if (status === 'all') return true;
  const summary = summarizeTask(task);
  if (status === 'late') return summary.overdue;
  if (status === 'review') return summary.awaitingReview > 0;
  if (status === 'changes') return summary.entries.some(([, entry]) => entry.status === 'revision_requested');
  return summary.isComplete;
}

function taskSearchText(task: Task, members: Member[]): string {
  const assignedIds = task.assigned_to === 'ALL'
    ? members.map((member) => String(member.id))
    : Array.isArray(task.assigned_to) ? task.assigned_to.map(String) : [];
  const names = members
    .filter((member) => assignedIds.includes(String(member.id)))
    .map((member) => member.full_name);
  return normalizeArabic([task.title, ...names].join(' '));
}

function compareDates(left: string | null | undefined, right: string | null | undefined): number {
  const leftTime = left ? new Date(left).getTime() : Number.NaN;
  const rightTime = right ? new Date(right).getTime() : Number.NaN;
  if (!Number.isFinite(leftTime) && !Number.isFinite(rightTime)) return 0;
  if (!Number.isFinite(leftTime)) return 1;
  if (!Number.isFinite(rightTime)) return -1;
  return rightTime - leftTime;
}

export function sortTasks(tasks: Task[], sort: TaskSort): Task[] {
  if (sort === 'late') {
    // «الأكثر تأخيرًا» = المتأخرة أولاً والأقدم موعدًا في المقدمة، ثم غير المتأخرة، والمكتملة آخر القائمة.
    const meta = new Map(tasks.map((task) => {
      const summary = summarizeTask(task);
      const due = parseDeadline(task.has_deadline ? task.deadline_date : null)?.getTime() ?? Number.POSITIVE_INFINITY;
      return [task.id, { rank: summary.isComplete ? 2 : summary.overdue ? 0 : 1, due }] as const;
    }));
    return [...tasks].sort((left, right) => {
      const a = meta.get(left.id);
      const b = meta.get(right.id);
      if (!a || !b) return 0;
      return a.rank - b.rank || a.due - b.due || compareDates(left.created_at, right.created_at);
    });
  }
  return [...tasks].sort((left, right) => {
    if (sort === 'due') {
      const leftDue = parseDeadline(left.has_deadline ? left.deadline_date : null)?.getTime() ?? Number.POSITIVE_INFINITY;
      const rightDue = parseDeadline(right.has_deadline ? right.deadline_date : null)?.getTime() ?? Number.POSITIVE_INFINITY;
      return leftDue - rightDue || compareDates(left.created_at, right.created_at);
    }
    return compareDates(left.created_at, right.created_at);
  });
}

export function filterTasks(
  tasks: Task[],
  members: Member[],
  { status, query, sort }: { status: TaskFilterStatus; query: string; sort: TaskSort },
): Task[] {
  const needle = normalizeArabic(query);
  const matching = tasks.filter((task) => {
    if (!taskMatchesStatus(task, status)) return false;
    return !needle || taskSearchText(task, members).includes(needle);
  });
  return sortTasks(matching, sort);
}

export function buildReviewQueue(tasks: Task[]): ReviewItem[] {
  return tasks
    .flatMap((task) => Object.entries(task.tracking ?? {})
      .filter(([, entry]) => entry.status === 'under_review')
      .map(([memberId, entry]) => ({ task, memberId: Number(memberId), entry })))
    .sort((left, right) => {
      const leftTime = new Date(left.entry.updated_at ?? left.task.created_at).getTime();
      const rightTime = new Date(right.entry.updated_at ?? right.task.created_at).getTime();
      return (Number.isFinite(leftTime) ? leftTime : Number.POSITIVE_INFINITY)
        - (Number.isFinite(rightTime) ? rightTime : Number.POSITIVE_INFINITY)
        || left.task.id - right.task.id
        || left.memberId - right.memberId;
    });
}
