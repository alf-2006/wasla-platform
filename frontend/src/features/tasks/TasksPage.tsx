import { translate, translatePlural, localeDirection, useLocale } from '../../i18n';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { CheckCircle2, CheckSquare, ChevronDown, Clock3, Eye, Filter, Layers, List, Pencil, Plus, Search, UsersRound } from 'lucide-react';
import type { Task } from '../../types/db';
import { useTasks, useDeleteTask } from './api';
import { useMembers } from '../members/api';
import { useInternalTeams } from '../teams/api';
import { buildTeamsWithMembers } from '../teams/teamUtils';
import { Button } from '../../components/ui/Button';
import { CardSkeletons } from '../../components/ui/Skeleton';
import { ErrorState } from '../../components/ui/ErrorState';
import { EmptyState } from '../../components/ui/EmptyState';
import { SegmentedControl } from '../../components/ui/SegmentedControl';
import { TaskAssignmentModal } from './TaskAssignmentModal';
import { toast } from '../../store/toast';
import { handleSupabaseError } from '../../lib/errorHandler';
import { AR, arCount } from '../../lib/arabic';
import { TaskCard } from './TaskCard';
import { TaskTable } from './TaskTable';
import { TaskReviewModal } from './TaskReviewModal';
import { TaskDeleteModal } from './TaskDeleteModal';
import { summarizeTask } from './taskMeta';
import { buildReviewQueue, filterTasks, taskMatchesStatus, type ReviewItem, type TaskFilterStatus, type TaskSort } from './filters/taskFilters';
import './tasks.css';

type ReviewSelection = ReviewItem;

const STATUS_VALUES: TaskFilterStatus[] = ['all', 'late', 'review', 'changes', 'done'];
const SORT_VALUES: TaskSort[] = ['due', 'latest', 'late'];

function statusValue(value: string | null): TaskFilterStatus {
  return value && STATUS_VALUES.includes(value as TaskFilterStatus) ? value as TaskFilterStatus : 'all';
}

function sortValue(value: string | null): TaskSort {
  return value && SORT_VALUES.includes(value as TaskSort) ? value as TaskSort : 'latest';
}

function reviewQueueLabel(count: number): string {
  return translatePlural(count, {
    ar: {
      zero: 'مفيش تسليمات للمراجعة',
      one: 'ابدأ مراجعة تسليم واحد',
      two: 'ابدأ مراجعة تسليمين',
      few: 'ابدأ مراجعة {count} تسليمات',
      many: 'ابدأ مراجعة {count} تسليم',
      other: 'ابدأ مراجعة {count} تسليم',
    },
    en: { one: 'Start reviewing one submission', other: 'Start reviewing {count} submissions' },
  });
}

export default function TasksPage() {
  useLocale();
  const tasksQuery = useTasks();
  const membersQuery = useMembers();
  const deleteTask = useDeleteTask();
  const [searchParams, setSearchParams] = useSearchParams();
  const [createOpen, setCreateOpen] = useState(false);
  const [view, setView] = useState<'cards' | 'table'>('cards');
  // على الموبايل البحث/الترتيب/الفريق مطويين افتراضيًا حتى تظهر أول مهمة في الشاشة الأولى.
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [review, setReview] = useState<ReviewSelection | null>(null);
  const [reviewQueueSnapshot, setReviewQueueSnapshot] = useState<ReviewItem[] | null>(null);
  const [remove, setRemove] = useState<Task | null>(null);
  const teamsQuery = useInternalTeams();
  const allTasks = tasksQuery.data ?? [];
  const members = membersQuery.data ?? [];
  const teams = useMemo(
    () => buildTeamsWithMembers(teamsQuery.data?.teams ?? [], teamsQuery.data?.memberships ?? [], members),
    [teamsQuery.data, members],
  );
  const teamNameById = useMemo(() => new Map(teams.map((team) => [team.id, team.name])), [teams]);
  const teamTaskCount = (teamId: number) => allTasks.filter((task) => (task.target_team_ids ?? []).map(Number).includes(teamId)).length;
  const requestedTeam = searchParams.get('team') ?? 'ALL';
  const activeTeamFilter = requestedTeam !== 'ALL' && !teams.some((team) => String(team.id) === requestedTeam) ? 'ALL' : requestedTeam;
  const status = statusValue(searchParams.get('status'));
  const sort = sortValue(searchParams.get('sort'));
  const query = searchParams.get('q') ?? '';
  const targetTaskId = Number(searchParams.get('task'));
  const targetTask = Number.isInteger(targetTaskId) && targetTaskId > 0 ? allTasks.find((task) => task.id === targetTaskId) : undefined;
  const initialMemberIds = useMemo(() => {
    const value = searchParams.get('members') ?? '';
    return Array.from(new Set(value.split(',').map((id) => id.trim()).filter((id) => /^\d+$/.test(id))));
  }, [searchParams]);
  const teamTasks = useMemo(
    () => activeTeamFilter === 'ALL' ? allTasks : allTasks.filter((task) => (task.target_team_ids ?? []).map(String).includes(activeTeamFilter)),
    [activeTeamFilter, allTasks],
  );
  const tasks = useMemo(() => filterTasks(teamTasks, members, { status, query, sort }), [members, query, sort, status, teamTasks]);
  const reviewQueue = useMemo(() => buildReviewQueue(allTasks), [allTasks]);
  const statusCounts = useMemo(() => Object.fromEntries(STATUS_VALUES.map((value) => [value, value === 'all' ? teamTasks.length : teamTasks.filter((task) => taskMatchesStatus(task, value)).length])) as Record<TaskFilterStatus, number>, [teamTasks]);
  const teamsError = teamsQuery.isError ? translate('معرفناش نحمّل الفرق الداخلية.') : null;
  const summaries = teamTasks.map(summarizeTask);
  const awaiting = summaries.reduce((sum, summary) => sum + summary.awaitingReview, 0);
  const overdue = summaries.filter((summary) => summary.overdue).length;
  const stats = [
    arCount(teamTasks.length, AR.task),
    awaiting ? translate('{p0} مستنيين المراجعة', { p0: arCount(awaiting, AR.submission) }) : null,
    overdue ? translate('{p0} متأخرة', { p0: overdue }) : null,
  ].filter(Boolean).join(' · ');
  const activeFilterCount = (status !== 'all' ? 1 : 0) + (query ? 1 : 0) + (activeTeamFilter !== 'ALL' ? 1 : 0) + (sort !== 'latest' ? 1 : 0);

  const updateParam = useCallback((key: string, value: string, defaultValue = '') => {
    const next = new URLSearchParams(searchParams);
    if (!value || value === defaultValue) next.delete(key);
    else next.set(key, value);
    setSearchParams(next, { replace: true });
  }, [searchParams, setSearchParams]);

  useEffect(() => {
    if (searchParams.get('new') !== '1') return;
    setCreateOpen(true);
    const next = new URLSearchParams(searchParams);
    next.delete('new');
    setSearchParams(next, { replace: true });
  }, [searchParams, setSearchParams]);

  useEffect(() => {
    if (!targetTask || tasks.some((task) => task.id === targetTask.id)) return;
    const next = new URLSearchParams(searchParams);
    next.delete('status');
    next.delete('q');
    next.delete('team');
    setSearchParams(next, { replace: true });
  }, [searchParams, setSearchParams, targetTask, tasks]);

  useEffect(() => {
    if (targetTask) setView('cards');
  }, [targetTask]);

  useEffect(() => {
    if (!targetTask || !tasks.some((task) => task.id === targetTask.id)) return;
    const frame = window.requestAnimationFrame(() => {
      const element = document.querySelector<HTMLElement>(`#task-${targetTask.id}`) ?? document.querySelector<HTMLElement>(`[data-task-anchor="${targetTask.id}"]`);
      if (!element) return;
      const behavior = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
      window.scrollTo({ top: Math.max(0, element.getBoundingClientRect().top + window.scrollY - 96), behavior });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [targetTask, tasks]);

  const confirmDelete = async () => {
    if (!remove) return;
    try { await deleteTask.mutateAsync(remove.id); setRemove(null); toast.success(translate('اتمسحت المهمة بنجاح.')); }
    catch (cause) { toast.error(handleSupabaseError(cause).message || translate('معرفناش نمسح المهمة.')); }
  };

  const closeCreate = () => {
    setCreateOpen(false);
    if (!searchParams.has('members')) return;
    const next = new URLSearchParams(searchParams);
    next.delete('members');
    setSearchParams(next, { replace: true });
  };

  const openQueue = () => {
    if (!reviewQueue.length) return;
    setReview(null);
    setReviewQueueSnapshot(reviewQueue);
  };

  return (
    <section className="grid grid-cols-1 gap-5" id="page-tasks" dir={localeDirection()}>
      <header className="card-glow grid gap-4 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 shadow-[var(--shadow-sm)] sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="flex items-center gap-2 text-[var(--fs-xl)] font-bold"><CheckSquare size={23} className="shrink-0 text-primary dark:text-link" aria-hidden="true" />{translate('إدارة وتكليف المهام')}</h2>
            <p className="mt-1 text-sm text-[var(--text-muted)]">
              {tasksQuery.isLoading ? translate('بنحمّل المهام...') : translate('{p0} — تابع التسليمات وراجع الإنجاز.', { p0: stats })}
            </p>
          </div>
          <div className="grid min-w-0 gap-2 sm:flex sm:flex-wrap">
            <Button onClick={() => setCreateOpen(true)} icon={<Plus size={18} />} fullOnMobile>{translate('اعمل مهمة جديدة')}</Button>
            {reviewQueue.length > 0 && <Button variant="secondary" onClick={openQueue} icon={<Eye size={17} />} fullOnMobile>{reviewQueueLabel(reviewQueue.length)}</Button>}
          </div>
        </div>

        <div className="grid gap-3 border-t border-[var(--border)] pt-4">
          <div className="flex min-w-0 items-center gap-2 text-sm font-bold text-[var(--text-2)]"><Filter size={16} aria-hidden="true" />{translate('فلترة وترتيب المهام')}</div>
          <div className="tasks-status-control min-w-0">
            <SegmentedControl
              value={status}
              onChange={(value) => updateParam('status', value, 'all')}
              ariaLabel="حالة المهام"
              options={[
                { value: 'all', label: 'الكل', count: statusCounts.all, icon: CheckSquare },
                { value: 'late', label: 'متأخرة', count: statusCounts.late, icon: Clock3 },
                { value: 'review', label: 'للمراجعة', count: statusCounts.review, icon: Eye },
                { value: 'changes', label: 'محتاجة تعديل', count: statusCounts.changes, icon: Pencil },
                { value: 'done', label: 'مكتملة', count: statusCounts.done, icon: CheckCircle2 },
              ]}
            />
          </div>
          <button
            type="button"
            onClick={() => setFiltersOpen((current) => !current)}
            aria-expanded={filtersOpen}
            aria-controls="tasks-search-filters"
            className="flex min-h-11 items-center justify-between gap-2 rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 text-sm font-bold text-[var(--text-2)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)] sm:hidden"
          >
            <span className="flex items-center gap-2"><Search size={16} aria-hidden="true" />{translate('بحث وترتيب وفريق')}</span>
            <span className="flex items-center gap-2 text-xs font-bold">
              {activeFilterCount > 0 && <span className="rounded-full bg-[var(--primary-soft)] px-2 py-0.5 text-[var(--primary-ink)]">{translate('{p0} مفعّل', { p0: activeFilterCount })}</span>}
              <ChevronDown size={16} className={`transition-transform ${filtersOpen ? 'rotate-180' : ''}`} aria-hidden="true" />
            </span>
          </button>
          <div id="tasks-search-filters" className={`${filtersOpen ? 'grid' : 'hidden'} gap-2 sm:grid sm:grid-cols-[minmax(0,1fr)_auto_auto] sm:items-center xl:max-w-3xl`}>
            <label className="relative flex min-w-0 items-center">
              <span className="sr-only">{translate('ابحث في المهام أو الأعضاء')}</span>
              <Search size={17} className="pointer-events-none absolute start-3 text-[var(--text-muted)]" aria-hidden="true" />
              <input type="search" value={query} onChange={(event) => updateParam('q', event.target.value)} placeholder={translate('ابحث في المهام أو الأعضاء')} className="min-h-11 w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] pe-3 ps-10 text-sm text-[var(--text)] placeholder:text-[var(--text-muted)] focus:border-[var(--primary)] focus:outline-none focus:ring-4 focus:ring-[var(--primary-soft)]" />
            </label>
            <label className="relative flex min-w-0 items-center">
              <span className="sr-only">{translate('ترتيب المهام')}</span>
              <select value={sort} onChange={(event) => updateParam('sort', event.target.value, 'latest')} className="min-h-11 w-full min-w-0 rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 text-sm font-bold text-[var(--text)] focus:border-[var(--primary)] focus:outline-none focus:ring-4 focus:ring-[var(--primary-soft)] sm:w-44">
                <option value="due">{translate('أقرب موعد')}</option>
                <option value="latest">{translate('الأحدث')}</option>
                <option value="late">{translate('الأكثر تأخيرًا')}</option>
              </select>
            </label>
            {teams.length > 0 && allTasks.length > 0 && (
              <label className="relative flex min-w-0 items-center">
                <span className="sr-only">{translate('فلتر المهام حسب الفريق الداخلي')}</span>
                <UsersRound size={16} className="pointer-events-none absolute start-3 text-[var(--text-muted)]" aria-hidden="true" />
                <select value={activeTeamFilter} onChange={(event) => updateParam('team', event.target.value, 'ALL')} className="min-h-11 w-full min-w-0 rounded-xl border border-[var(--border)] bg-[var(--bg)] pe-8 ps-9 text-sm font-bold text-[var(--text)] focus:border-[var(--primary)] focus:outline-none focus:ring-4 focus:ring-[var(--primary-soft)] sm:w-56">
                  <option value="ALL">{translate('كل الفرق')}</option>
                  {teams.map((team) => <option key={team.id} value={String(team.id)}>{team.name} ({teamTaskCount(team.id)})</option>)}
                </select>
              </label>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 sm:justify-end">
          {allTasks.length > 0 && <Button variant="secondary" onClick={() => setView((current) => current === 'cards' ? 'table' : 'cards')} icon={view === 'cards' ? <List size={17} /> : <Layers size={17} />} fullOnMobile aria-pressed={view === 'table'}>{view === 'cards' ? translate('عرض جدول') : translate('عرض بطاقات')}</Button>}
          {(status !== 'all' || query || activeTeamFilter !== 'ALL') && <Button variant="ghost" onClick={() => { const next = new URLSearchParams(searchParams); next.delete('status'); next.delete('q'); next.delete('team'); setSearchParams(next, { replace: true }); }} fullOnMobile>{translate('امسح الفلاتر')}</Button>}
          <span className="text-xs font-semibold text-[var(--text-muted)]" aria-live="polite">{translate('{p0} معروض', { p0: arCount(tasks.length, AR.task) })}</span>
        </div>
      </header>

      {tasksQuery.isLoading ? <CardSkeletons count={3} />
        : tasksQuery.isError ? <ErrorState message={translate('معرفناش نحمّل المهام والتكليفات.')} onRetry={() => { void tasksQuery.refetch(); }} />
          : allTasks.length > 0 && tasks.length === 0 ? <EmptyState title={translate('مفيش مهام مطابقة')} description={translate('جرّب تغيّر الحالة أو البحث أو الفريق عشان تلاقي المهمة المطلوبة.')} action={<Button variant="secondary" onClick={() => { const next = new URLSearchParams(searchParams); next.delete('status'); next.delete('q'); next.delete('team'); setSearchParams(next, { replace: true }); }} fullOnMobile>{translate('اعرض كل المهام')}</Button>} />
          : tasks.length === 0 ? <EmptyState title={translate('مفيش مهام دلوقتي')} description={translate('اعمل أول تكليف للفريق عشان تتابع الإنجاز وتراجع التسليمات.')} action={<Button onClick={() => setCreateOpen(true)} icon={<Plus size={17} />} fullOnMobile>{translate('اعمل أول مهمة')}</Button>} />
            : view === 'cards' ? <div className="tasks-card-grid">{tasks.map((task) => <div key={task.id} data-task-anchor={task.id} className="min-w-0 scroll-mt-24"><TaskCard task={task} members={members} teamNameById={teamNameById} onReview={setReview} onDelete={setRemove} /></div>)}</div>
              : <TaskTable tasks={tasks} members={members} teamNameById={teamNameById} onReview={setReview} onDelete={setRemove} sort={sort} onSort={(nextSort) => updateParam('sort', nextSort, 'latest')} />}

      <TaskAssignmentModal isOpen={createOpen} initialMemberIds={initialMemberIds} members={members} membersLoading={membersQuery.isLoading} teams={teams} teamsLoading={teamsQuery.isLoading} teamsError={teamsError} onRetryTeams={() => { void teamsQuery.refetch(); }} onClose={closeCreate} />
      <TaskReviewModal item={review} queueItems={reviewQueueSnapshot ?? undefined} members={members} onClose={() => { setReview(null); setReviewQueueSnapshot(null); }} />
      <TaskDeleteModal task={remove} isDeleting={deleteTask.isPending} onClose={() => setRemove(null)} onConfirm={() => void confirmDelete()} />
    </section>
  );
}
