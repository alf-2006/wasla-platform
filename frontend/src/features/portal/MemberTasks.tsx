import { useState } from 'react';
import { CheckCircle2, ClipboardList, Send, Timer } from 'lucide-react';
import { translate, translatePlural, useLocale } from '../../i18n';
import type { Task } from '../../types/db';
import { ErrorState } from '../../components/ui/ErrorState';
import { EmptyState } from '../../components/ui/EmptyState';
import { CardSkeletons } from '../../components/ui/Skeleton';
import { SegmentedControl } from '../../components/ui/SegmentedControl';
import { MemberTaskCard } from './MemberTaskCard';
import { isOverdue, daysRemaining } from '../../lib/dateUtils';

interface MemberTasksProps {
  tasks: Task[];
  memberId: string;
  isLoading: boolean;
  isError: boolean;
  /** هل هناك طلب بدء مهمة قيد التنفيذ؟ (لمنع النقر المزدوج) */
  isStarting?: boolean;
  onRetry: () => void;
  onStart: (task: Task) => void;
  onSubmit: (task: Task) => void;
}

type TaskFilter = 'current' | 'submitted' | 'completed';

const taskCountForms = {
  ar: {
    one: '{count} مهمة',
    two: 'مهمتين',
    few: '{count} مهام',
    many: '{count} مهمة',
    other: '{count} مهمة',
  },
  en: { one: '{count} task', other: '{count} tasks' },
} as const;

const filterCopy: Record<TaskFilter, { title: string; hint: string; emptyTitle: string; emptyDescription: string }> = {
  current: {
    title: 'المهام الحالية',
    hint: 'ابدأ الشغل أو عدّل التسليم المطلوب وبعدين ابعته.',
    emptyTitle: 'مفيش مهام حالية دلوقتي',
    emptyDescription: 'كل مهامك الحالية خلصت أو مستنية مراجعة الإدارة. هتظهر هنا أي مهمة جديدة تتسند ليك.',
  },
  submitted: {
    title: 'المهام المسلّمة',
    hint: 'التسليمات دي عند الإدارة للمراجعة.',
    emptyTitle: 'مفيش تسليمات مستنية المراجعة',
    emptyDescription: 'لما تسلّم مهمة، هتظهر هنا لحد ما الإدارة تراجعها.',
  },
  completed: {
    title: 'المهام المكتملة',
    hint: 'التسليمات اللي الإدارة اعتمدتها.',
    emptyTitle: 'لسه مفيش مهام مكتملة',
    emptyDescription: 'المهام هتظهر هنا بعد اعتماد تسليمها من الإدارة.',
  },
};

export function MemberTasks({ tasks, memberId, isLoading, isError, isStarting = false, onRetry, onStart, onSubmit }: MemberTasksProps) {
  useLocale();
  const [activeFilter, setActiveFilter] = useState<TaskFilter>('current');
  const statusOf = (task: Task) => task.tracking?.[memberId]?.status ?? 'pending';
  // "مطلوب تعديل" يحتاج تحرك العضو نفسه — ليس "قيد المراجعة"
  const actionable = (status: string) => status === 'pending' || status === 'in_progress' || status === 'revision_requested';
  const deadlineOf = (task: Task) => (task.has_deadline ? task.deadline_date : null);
  const urgent = tasks.filter((task) => {
    const status = statusOf(task);
    return status === 'revision_requested' || (actionable(status) && (isOverdue(deadlineOf(task)) || (daysRemaining(deadlineOf(task)) ?? 99) <= 3));
  });
  const ongoing = tasks.filter((task) => actionable(statusOf(task)) && !urgent.includes(task));
  const submitted = tasks.filter((task) => statusOf(task) === 'under_review');
  const completed = tasks.filter((task) => statusOf(task) === 'approved');
  const current = [...urgent, ...ongoing];
  const counts: Record<TaskFilter, number> = {
    current: current.length,
    submitted: submitted.length,
    completed: completed.length,
  };
  const visibleTasks = activeFilter === 'current' ? current : activeFilter === 'submitted' ? submitted : completed;
  const copy = filterCopy[activeFilter];

  const group = (title: string, hint: string, items: Task[]) => items.length ? (
    <div className="grid gap-3">
      <div className="flex items-baseline justify-between gap-3 px-1">
        <div className="min-w-0">
          <h3 className="text-sm font-bold text-foreground">{translate(title)}</h3>
          <p className="mt-1 text-xs text-muted-foreground">{translate(hint)}</p>
        </div>
        <span className="shrink-0 font-mono text-xs font-bold tabular-nums text-muted-foreground">
          {translatePlural(items.length, taskCountForms)}
        </span>
      </div>
      <div className="grid grid-cols-1 items-start gap-3 md:grid-cols-2 xl:grid-cols-3">
        {items.map((task) => <MemberTaskCard key={task.id} task={task} memberId={memberId} isStarting={isStarting} onStart={onStart} onSubmit={onSubmit} />)}
      </div>
    </div>
  ) : null;

  return (
    <section className="grid gap-5" aria-labelledby="member-tasks-title">
      <div className="flex items-center gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-xl border border-primary/25 bg-accent text-primary dark:text-link"><CheckCircle2 size={20} aria-hidden="true" /></span>
        <div className="min-w-0">
          <h2 id="member-tasks-title" className="text-lg font-extrabold text-foreground">{translate('مهامي')}</h2>
          <p className="mt-0.5 text-xs text-muted-foreground">{translatePlural(tasks.length, taskCountForms)}</p>
        </div>
      </div>
      {isLoading ? <CardSkeletons count={2} />
        : isError ? <ErrorState message={translate('معرفناش نحمّل مهامك.')} onRetry={onRetry} />
          : tasks.length === 0 ? <EmptyState title={translate('مفيش مهام متسندة ليك')} description={translate('هتظهر هنا المهام الجديدة أول ما تتسند ليك.')} />
            : <>
                <dl className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                  {[
                    { label: 'محتاجة تحرك', value: urgent.length, tone: 'text-red-700 dark:text-red-300' },
                    { label: 'حالية', value: current.length, tone: 'text-primary dark:text-link' },
                    { label: 'مستنية المراجعة', value: submitted.length, tone: 'text-amber-800 dark:text-amber-300' },
                    { label: 'اتعتمدت', value: completed.length, tone: 'text-emerald-700 dark:text-emerald-300' },
                  ].map((item) => (
                    <div key={item.label} className="card-glow lift rounded-2xl border border-border bg-card/85 px-3.5 py-3 shadow-xs backdrop-blur-md dark:border-primary/20">
                      <dt className="text-xs font-bold text-muted-foreground">{translate(item.label)}</dt>
                      <dd className={`mt-1 font-mono text-2xl font-extrabold tabular-nums ${item.tone}`}>{item.value}</dd>
                    </div>
                  ))}
                </dl>
                <div className="min-w-0 max-w-full [&_.wasla-segmented-option]:min-h-[var(--touch)] [&_.wasla-segmented-option]:gap-1 [&_.wasla-segmented-option]:px-2 [&_.wasla-segmented-option]:text-xs">
                  <SegmentedControl
                    ariaLabel="فلترة المهام"
                    value={activeFilter}
                    onChange={(value) => setActiveFilter(value as TaskFilter)}
                    options={[
                      { value: 'current', label: 'الحالية', count: counts.current, icon: Timer },
                      { value: 'submitted', label: 'المسلّمة', count: counts.submitted, icon: Send },
                      { value: 'completed', label: 'المكتملة', count: counts.completed, icon: ClipboardList },
                    ]}
                  />
                </div>
                {visibleTasks.length === 0 ? (
                  <EmptyState title={translate(copy.emptyTitle)} description={translate(copy.emptyDescription)} />
                ) : activeFilter === 'current' ? (
                  <div className="grid gap-5">
                    {group('محتاجة تحرك دلوقتي', 'تعديل مطلوب أو موعد قريب', urgent)}
                    {group('مهام حالية', 'ابدأ الشغل وبعدها سلّم الرابط', ongoing)}
                  </div>
                ) : (
                  group(copy.title, copy.hint, visibleTasks)
                )}
              </>}
    </section>
  );
}
