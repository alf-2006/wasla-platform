import { translate, localeDirection, useLocale } from '../../i18n';
import { useMemo, useState } from 'react';
import { useIsFetching } from '@tanstack/react-query';
import { FileText, LayoutDashboard, Megaphone, RefreshCw, UserRoundPlus } from 'lucide-react';
import { ErrorState } from '../../components/ui/ErrorState';
import { OverflowMenu } from '../../components/ui/OverflowMenu';
import type { OverflowMenuItem } from '../../components/ui/OverflowMenu';
import { PageHeader } from '../../components/ui/PageHeader';
import { Skeleton } from '../../components/ui/Skeleton';
import { useMembers } from '../members/api';
import { useTasks } from '../tasks/api';
import { useNotes } from '../notes/api';
import { useAdminAccess } from '../admin/access/api';
import { hasAdminPermission } from '../admin/access/permissions';
import { useAuthStore } from '../../store/auth';
import { formatRelativeTime } from '../../lib/dateUtils';
import { DashboardMetricsGrid } from './DashboardMetrics';
import { DashboardNeedsAttention } from './DashboardNeedsAttention';
import { DashboardWidgets } from './DashboardWidgets';
import { getDashboardMetrics } from './metrics';
import { PlatformSetupBanner } from '../platform/PlatformSetupBanner';
import { MonthlyReportModal } from '../reports/MonthlyReportModal';
import { WeeklyDigestCard } from '../ai-assistant/WeeklyDigestCard';

/**
 * هيكل تحميل مطابق لهيكل الصفحة الحقيقي (شريط الانتباه + شبكة المؤشرات + اللوحات)
 * حتى لا تقفز الصفحة عند وصول البيانات.
 */
function DashboardLoadingSkeleton() {
  useLocale();
  return (
    <div className="grid gap-5" role="status" aria-busy="true" aria-label={translate('بنحمّل بيانات لوحة التحكم')}>
      <div className="rounded-2xl border border-border bg-card p-4 shadow-xs sm:p-5">
        <div className="flex items-center gap-3">
          <Skeleton className="size-10 shrink-0 rounded-xl" />
          <div className="min-w-0 flex-1">
            <Skeleton className="h-5 w-48 max-w-full" />
            <Skeleton className="mt-2 h-3 w-64 max-w-full" />
          </div>
        </div>
        <div className="mt-4 grid gap-3 md:grid-cols-3">
          {Array.from({ length: 3 }, (_, index) => <Skeleton key={index} className="h-[88px] rounded-xl" />)}
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {Array.from({ length: 4 }, (_, index) => (
          <div key={index} className="rounded-xl border border-border bg-card p-4 shadow-xs">
            <Skeleton className="h-3 w-1/2" />
            <Skeleton className="mt-3 h-8 w-1/3" />
            <Skeleton className="mt-3 h-3 w-full" />
          </div>
        ))}
      </div>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 lg:gap-5">
        {Array.from({ length: 4 }, (_, index) => (
          <div key={index} className="rounded-xl border border-border bg-card p-4 shadow-xs sm:p-5">
            <Skeleton className="h-5 w-40 max-w-full" />
            <Skeleton className="mt-4 h-40 w-full rounded-lg" />
          </div>
        ))}
      </div>
    </div>
  );
}

export default function DashboardPage() {
  const { locale } = useLocale();
  const [reportOpen, setReportOpen] = useState(false);
  const userId = useAuthStore((state) => state.user?.id ?? null);
  const access = useAdminAccess(userId);
  const membersQuery = useMembers();
  const tasksQuery = useTasks();
  const notesQuery = useNotes();
  const members = membersQuery.data ?? [];
  const tasks = tasksQuery.data ?? [];
  const notes = notesQuery.data ?? [];
  const metrics = useMemo(() => getDashboardMetrics(members, tasks, notes, locale), [members, tasks, notes, locale]);
  const retry = () => {
    void Promise.all([membersQuery.refetch(), tasksQuery.refetch(), notesQuery.refetch()]);
  };
  const isLoading = membersQuery.isLoading || tasksQuery.isLoading || notesQuery.isLoading;
  const isError = membersQuery.isError || tasksQuery.isError || notesQuery.isError;
  const dataReady = !isLoading && !isError;

  // مؤشر حداثة البيانات: أحدث وقت نجاح لأي من الاستعلامات الثلاثة
  const updatedAt = Math.max(membersQuery.dataUpdatedAt, tasksQuery.dataUpdatedAt, notesQuery.dataUpdatedAt);
  const fetchingCount = useIsFetching({ queryKey: ['members'] })
    + useIsFetching({ queryKey: ['tasks'] })
    + useIsFetching({ queryKey: ['notes'] });
  const isRefreshing = fetchingCount > 0;

  const permissions = access.data?.permissions;
  const isOwner = access.data?.is_owner === true;
  const can = (permission: Parameters<typeof hasAdminPermission>[1]) => hasAdminPermission(permissions, permission, isOwner);
  const quickActionCandidates: Array<OverflowMenuItem | null> = [
    can('tasks') ? { id: 'new-task', label: 'مهمة جديدة', to: '/admin/tasks?new=1', icon: FileText } : null,
    can('members') ? { id: 'new-member', label: 'عضو جديد', to: '/admin/members?new=1', icon: UserRoundPlus } : null,
    can('announcements') ? { id: 'new-announcement', label: 'إعلان', to: '/admin/announcements?new=1', icon: Megaphone } : null,
  ];
  const quickActions = quickActionCandidates.filter((item): item is OverflowMenuItem => item !== null);

  // 'آخر تحديث: ' مفتاح موجود بالفعل في ملفات الترجمة (عربي/إنجليزي)
  const updatedLabel = updatedAt > 0
    ? `${translate('آخر تحديث: ')}${formatRelativeTime(new Date(updatedAt).toISOString())}`
    : '';

  return (
    <div className="grid gap-5" dir={localeDirection()}>
      <PlatformSetupBanner />
      <PageHeader
        icon={<LayoutDashboard size={20} />}
        title="ملخص الفريق"
        description={(
          <div className="grid gap-2">
            <p>{translate('الأعضاء والتكليفات ونشاط الفريق في نظرة واحدة.')}</p>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-semibold">
              {updatedLabel && <span className="text-muted-foreground" role="status" aria-live="polite">{updatedLabel}</span>}
              <button
                type="button"
                onClick={retry}
                disabled={isRefreshing}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-xl px-2.5 text-xs font-bold text-primary transition-colors hover:bg-accent disabled:opacity-60 dark:text-link"
              >
                <RefreshCw size={14} className={isRefreshing ? 'animate-spin' : undefined} aria-hidden="true" />
                {translate('تحديث')}
                {isRefreshing && <span className="sr-only">{translate('بنحدّث البيانات...')}</span>}
              </button>
            </div>
          </div>
        )}
        primaryAction={quickActions.length > 0 ? (
          <OverflowMenu
            label="جديد"
            buttonLabel="جديد"
            trigger="button"
            variant="primary"
            items={quickActions}
          />
        ) : undefined}
        secondaryActions={[
          { id: 'monthly-report', label: 'تقرير الشهر PDF', icon: FileText, onSelect: () => setReportOpen(true), disabled: !dataReady },
        ]}
      />
      {isError ? (
        <ErrorState
          message={translate('معرفناش نحمّل بيانات لوحة التحكم، فمش هنعرض أرقام ممكن تكون غلط. جرّب تاني.')}
          onRetry={retry}
        />
      ) : isLoading ? (
        <DashboardLoadingSkeleton />
      ) : (
        <>
          <DashboardNeedsAttention metrics={metrics} />
          <DashboardMetricsGrid metrics={metrics} />
          <WeeklyDigestCard members={members} tasks={tasks} notes={notes} compact />
          <DashboardWidgets metrics={metrics} tasks={tasks} />
        </>
      )}
      <MonthlyReportModal
        isOpen={reportOpen}
        onClose={() => setReportOpen(false)}
        members={members}
        tasks={tasks}
        notes={notes}
      />
    </div>
  );
}
