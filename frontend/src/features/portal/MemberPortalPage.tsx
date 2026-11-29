import { translate, localeDirection, useLocale } from '../../i18n';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { FormEvent, TouchEvent } from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { AlertTriangle, Award, Bell, BellRing, BookOpen, CalendarOff, CheckSquare, ClipboardCheck, Crown, Layers, RefreshCw, Vote } from 'lucide-react';
import {
  getDeviceToken,
  useAuthStore,
  handleMemberSessionExpiration,
  isMemberDeviceSessionError,
  purgeMemberSessionAndQueries,
} from '../../store/auth';
import { useMemberTasks, useUpdateTaskStatus } from '../tasks/api';
import { logoutMemberDevice, updateMemberReadiness } from '../members/api';
import { useMemberInternalTeams } from '../teams/api';
import type { Task } from '../../types/db';
import { PortalHeader } from './PortalHeader';
import { toast } from '../../store/toast';
import { handleSupabaseError } from '../../lib/errorHandler';
import { MemberHero } from './MemberHero';
import { MemberTasks } from './MemberTasks';
import { MemberEvaluations } from './MemberEvaluations';
import { SubmissionModal } from './SubmissionModal';
import MemberAnnouncements from './announcements/MemberAnnouncements';
import { SubmissionSuccessModal, type SubmissionCelebration } from './SubmissionSuccessModal';
import { useMemberBonus, useMemberInfiniteBonus } from './useMemberBonus';
import { useMemberEvaluations } from '../evaluations/api';
import { taskBonus } from '../tasks/taskMeta';
import { WhatsAppNotificationCenter } from './WhatsAppNotificationCenter';
import { usePWA } from '../../hooks/usePWA';
import { CardSkeletons, Skeleton } from '../../components/ui/Skeleton';
import { ScrollTabs } from '../../components/ui/ScrollTabs';
import { Modal } from '../../components/ui/Modal';
import { EmptyState } from '../../components/ui/EmptyState';
import { Button } from '../../components/ui/Button';
import type { NotificationTargetTab } from '../../lib/notifications';
import { TeamLeadDashboard } from './team-lead/TeamLeadDashboard';
import { useMarkMemberNudgeRead, useMemberNudges } from './team-lead/api';
import { useMemberBadges } from '../badges/api';
import { useMemberLeaves } from '../leaves/api';
import { useMemberPolls } from '../polls/api';
import { useMemberCertificates } from '../reports/certificatesApi';
import { useUnifiedNotifications } from './notificationsApi';
import { MemberResourcesSection } from '../resources/MemberResourcesSection';
import { MemberPollsSection } from '../polls/MemberPollsSection';
import { MemberLeavesSection } from '../leaves/MemberLeavesSection';
import { MemberCertificatesSection } from '../reports/MemberCertificatesSection';
import { BonusStatementPanel } from '../analytics/BonusStatementPanel';
import { PortalBottomNav } from './shell/PortalBottomNav';
import { EvaluationNotice, PortalTodayView } from './shell/PortalTodayView';

type PortalTab = NotificationTargetTab | 'TEAM_LEAD' | 'TODAY';
const PORTAL_SECTIONS: PortalTab[] = ['TODAY', 'ALL', 'TASKS', 'EVALUATIONS', 'ANNOUNCEMENTS', 'POLLS', 'RESOURCES', 'LEAVES', 'CERTIFICATES', 'TEAM_LEAD'];
const normalizePortalSection = (value: string | null): PortalTab | null => {
  const normalized = value?.toUpperCase();
  return normalized && PORTAL_SECTIONS.includes(normalized as PortalTab) ? normalized as PortalTab : null;
};

/** يتتبّع وجود أي حوار مفتوح (مودال/درج/تأكيد) لإخفاء الكروت العائمة فوقه. */
function useAnyDialogOpen() {
  const [dialogOpen, setDialogOpen] = useState(false);
  useEffect(() => {
    const update = () => setDialogOpen(Boolean(document.querySelector('[role="dialog"][aria-modal="true"], [role="alertdialog"][aria-modal="true"]')));
    update();
    const observer = new MutationObserver(update);
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['role', 'aria-modal'] });
    return () => observer.disconnect();
  }, []);
  return dialogOpen;
}

/** هل العرض الحالي سطح مكتب؟ (لإسناد aria-labelledby للتبويبات الظاهرة فقط) */
function useDesktopViewport() {
  const [isDesktop, setIsDesktop] = useState(() => typeof window !== 'undefined' && window.matchMedia('(min-width: 1024px)').matches);
  useEffect(() => {
    const media = window.matchMedia('(min-width: 1024px)');
    const update = () => setIsDesktop(media.matches);
    update();
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);
  return isDesktop;
}

function PortalSkeletonScreen() {
  useLocale();
  return (
    <div className="grid gap-6" dir={localeDirection()} aria-label={translate("جاري تحديث بيانات البوابة")}>
      {/* Skeleton لبطاقة العضو */}
      <section className="rounded-[var(--radius-lg)] border border-[var(--border)] bg-[var(--surface)] p-5 shadow-[var(--shadow-sm)] sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <Skeleton className="size-14 rounded-2xl" />
            <div className="grid gap-2">
              <Skeleton className="h-6 w-36" />
              <Skeleton className="h-4 w-56" />
              <Skeleton className="h-3.5 w-44" />
            </div>
          </div>
          <Skeleton className="h-10 w-32 rounded-xl" />
        </div>
        <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Skeleton className="h-14 w-full rounded-xl" />
          <Skeleton className="h-14 w-full rounded-xl" />
          <Skeleton className="h-14 w-full rounded-xl" />
        </div>
      </section>

      {/* Skeleton لشريط الأقسام */}
      <div className="grid grid-cols-2 gap-1.5 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-1.5 sm:grid-cols-4">
        <Skeleton className="h-10 w-full rounded-xl" />
        <Skeleton className="h-10 w-full rounded-xl" />
        <Skeleton className="h-10 w-full rounded-xl" />
        <Skeleton className="h-10 w-full rounded-xl" />
      </div>

      {/* Skeleton لقسم المهام والتقييمات والإعلانات */}
      <section className="grid gap-4">
        <div className="flex items-center gap-3">
          <Skeleton className="size-10 rounded-xl" />
          <Skeleton className="h-6 w-36" />
        </div>
        <CardSkeletons count={4} />
      </section>

      <section className="grid gap-4">
        <div className="flex items-center gap-3">
          <Skeleton className="size-10 rounded-xl" />
          <Skeleton className="h-6 w-44" />
        </div>
        <CardSkeletons count={2} />
      </section>
    </div>
  );
}

export default function MemberPortalPage() {
  useLocale();
  const member = useAuthStore((state) => state.currentMember);
  const navigate = useNavigate();
  const tasksQuery = useMemberTasks(member?.id);
  const evaluationsQuery = useMemberEvaluations(member?.id);
  const updateTask = useUpdateTaskStatus();
  const [searchParams] = useSearchParams();
  const tabParam = searchParams.get('tab')?.toUpperCase();
  const sectionParam = searchParams.get('section');
  const initialTab = normalizePortalSection(sectionParam) ?? normalizePortalSection(tabParam ?? null) ?? 'TODAY';
  const [activeTab, setActiveTab] = useState<PortalTab>(initialTab);
  const selectSection = useCallback((section: PortalTab) => {
    setActiveTab(section);
    const params = new URLSearchParams(searchParams);
    params.delete('tab');
    params.set('section', section.toLowerCase());
    navigate({ pathname: '/portal', search: `?${params.toString()}` }, { replace: true });
  }, [navigate, searchParams]);
  const [bonusStatementOpen, setBonusStatementOpen] = useState(false);

  useEffect(() => {
    const currentTab = searchParams.get('tab')?.toUpperCase();
    if (
      tabParam === 'ANNOUNCEMENTS' ||
      currentTab === 'ANNOUNCEMENTS' ||
      currentTab === 'TASKS' ||
      currentTab === 'EVALUATIONS' ||
      currentTab === 'POLLS' ||
      currentTab === 'RESOURCES' ||
      currentTab === 'LEAVES' ||
      currentTab === 'CERTIFICATES' ||
      currentTab === 'TEAM_LEAD' ||
      currentTab === 'ALL'
    ) {
      setActiveTab(currentTab as PortalTab);
      return;
    }
    const currentSection = normalizePortalSection(searchParams.get('section'));
    if (currentSection) setActiveTab(currentSection);
    else if (!searchParams.get('section')) navigate('/portal?section=today', { replace: true });
  }, [navigate, searchParams]);
  const [selectedTask, setSelectedTask] = useState<Task | null>(null);
  const [submissionUrl, setSubmissionUrl] = useState('');
  const [submissionNote, setSubmissionNote] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isTogglingReadiness, setIsTogglingReadiness] = useState(false);
  const [celebration, setCelebration] = useState<SubmissionCelebration | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [evaluationNoticeDismissed, setEvaluationNoticeDismissed] = useState(false);
  const [pullDistance, setPullDistance] = useState(0);
  const touchStartYRef = useRef<number | null>(null);

  const bonusQuery = useMemberBonus(member?.id);
  const bonusInfiniteQuery = useMemberInfiniteBonus(member?.id);
  const myTeamsQuery = useMemberInternalTeams(member?.id);
  const isTeamLead = Boolean(myTeamsQuery.data?.some((t) => t.is_lead));
  const nudgesQuery = useMemberNudges(member?.id);
  const markNudgeRead = useMarkMemberNudgeRead(member?.id);
  const badgesQuery = useMemberBadges(member?.id);
  const leavesQuery = useMemberLeaves(member?.id);
  const pollsQuery = useMemberPolls(member?.id);
  const certsQuery = useMemberCertificates(member?.id);
  const unifiedNotifsQuery = useUnifiedNotifications(member?.id);
  const unreadNudges = (nudgesQuery.data ?? []).filter((n) => !n.read_at);
  const activeLeave = (leavesQuery.data ?? []).find((l) => l.is_active_now) ?? null;
  const openUnvotedPollsCount = (pollsQuery.data ?? []).filter((p) => p.is_effective_open && !p.has_voted).length;
  const serverUnreadNotifsCount = (unifiedNotifsQuery.data ?? []).filter((n) => !n.is_read).length;
  const { sendTestNotification } = usePWA({
    memberId: member?.id,
    memberEmail: member?.email,
  });

  // مراقبة أخطاء جلسة الجهاز في استعلامات بوابة العضو — تسجيل خروج فوري عند عدم الصلاحية
  useEffect(() => {
    const errors = [
      tasksQuery.error,
      evaluationsQuery.error,
      bonusQuery.error,
      bonusInfiniteQuery.error,
      leavesQuery.error,
      pollsQuery.error,
      unifiedNotifsQuery.error,
    ];
    for (const err of errors) {
      if (isMemberDeviceSessionError(err)) {
        handleMemberSessionExpiration();
        break;
      }
    }
  }, [
    tasksQuery.error,
    evaluationsQuery.error,
    bonusQuery.error,
    bonusInfiniteQuery.error,
    leavesQuery.error,
    pollsQuery.error,
    unifiedNotifsQuery.error,
  ]);

  const syncAllSilently = useCallback(() => {
    void tasksQuery.refetch();
    void evaluationsQuery.refetch();
    void bonusQuery.refetch();
    void bonusInfiniteQuery.refetch();
    void unifiedNotifsQuery.refetch();
    window.dispatchEvent(new CustomEvent('wasla-announcements-updated'));
  }, [tasksQuery, evaluationsQuery, bonusQuery, bonusInfiniteQuery, unifiedNotifsQuery]);

  const handleManualRefresh = useCallback(async () => {
    if (isRefreshing) return;
    setIsRefreshing(true);
    window.dispatchEvent(new CustomEvent('wasla-portal-refresh'));
    try {
      await Promise.all([
        tasksQuery.refetch(),
        evaluationsQuery.refetch(),
        bonusQuery.refetch(),
        bonusInfiniteQuery.refetch(),
        badgesQuery.refetch(),
        leavesQuery.refetch(),
        pollsQuery.refetch(),
        certsQuery.refetch(),
        unifiedNotifsQuery.refetch(),
        nudgesQuery.refetch(),
        new Promise((resolve) => window.setTimeout(resolve, 450)),
      ]);
      toast.success(translate("تم تحديث بيانات البوابة بنجاح."));
    } catch (cause) {
      if (isMemberDeviceSessionError(cause)) {
        handleMemberSessionExpiration();
        return;
      }
      toast.error(translate("تعذر تحديث بعض البيانات — حاول مرة أخرى."));
    } finally {
      setIsRefreshing(false);
      setPullDistance(0);
    }
  }, [
    isRefreshing,
    tasksQuery,
    evaluationsQuery,
    bonusQuery,
    bonusInfiniteQuery,
    badgesQuery,
    leavesQuery,
    pollsQuery,
    certsQuery,
    unifiedNotifsQuery,
    nudgesQuery,
  ]);

  // مزامنة دورية للمهام والتقييمات والبونص والإعلانات — توقف تمامًا عندما يكون التطبيق في الخلفية
  // وتعتمد أساسًا على قناة wasla-portal-live-sync للتحديث الفوري، مع تحديث عند العودة للتبويب.
  useEffect(() => {
    if (!member?.id) return;
    const intervalId = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      syncAllSilently();
    }, 30_000);

    const onLiveSync = () => {
      syncAllSilently();
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') syncAllSilently();
    };
    window.addEventListener('wasla-portal-live-sync', onLiveSync);
    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener('wasla-portal-live-sync', onLiveSync);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [member?.id, syncAllSilently]);

  const memberId = member ? String(member.id) : '';

  const myTasks = tasksQuery.data ?? [];
  const myEvaluations = evaluationsQuery.data ?? [];
  const unreadEvaluationsCount = myEvaluations.filter((e) => !e.read_at).length;
  const noticeEvaluation = myEvaluations.find((evaluation) => !evaluation.read_at) ?? null;
  const dialogOpen = useAnyDialogOpen();
  const isDesktop = useDesktopViewport();
  if (!member) return <Navigate to="/login" replace />;
  const isInitialLoading = tasksQuery.isLoading && evaluationsQuery.isLoading;
  // فشل تحميل البيانات الأساسية: مانعرضش «مفيش مهام» وكأن كل حاجة فاضية
  const dataLoadError = !isInitialLoading && (tasksQuery.isError || evaluationsQuery.isError || bonusQuery.isError);
  const tasksLoadError = !tasksQuery.isLoading && tasksQuery.isError;
  const evaluationsLoadError = !evaluationsQuery.isLoading && evaluationsQuery.isError;

  const handleTouchStart = (e: TouchEvent<HTMLDivElement>) => {
    if (window.scrollY <= 5 && !isRefreshing) {
      touchStartYRef.current = e.touches[0]?.clientY ?? null;
    } else {
      touchStartYRef.current = null;
    }
  };

  const handleTouchMove = (e: TouchEvent<HTMLDivElement>) => {
    if (touchStartYRef.current === null || isRefreshing) return;
    const currentY = e.touches[0]?.clientY ?? touchStartYRef.current;
    const delta = currentY - touchStartYRef.current;
    if (delta > 0 && window.scrollY <= 5) {
      setPullDistance(Math.min(delta * 0.5, 90));
    } else {
      setPullDistance(0);
    }
  };

  const handleTouchEnd = () => {
    if (pullDistance >= 60 && !isRefreshing) {
      void handleManualRefresh();
    } else {
      setPullDistance(0);
    }
    touchStartYRef.current = null;
  };

  const logout = async () => {
    const deviceToken = getDeviceToken();
    try {
      if (deviceToken) await logoutMemberDevice(member.id, deviceToken);
    } catch (cause) {
      toast.error(handleSupabaseError(cause).message || translate("حصلت مشكلة وإحنا بنسجّل خروج الجهاز."));
    } finally {
      purgeMemberSessionAndQueries();
      navigate('/login', { replace: true });
    }
  };

  const startTask = async (task: Task) => {
    if (updateTask.isPending) return;
    try {
      const current = task.tracking?.[String(member.id)];
      await updateTask.mutateAsync({
        taskId: task.id,
        memberId: member.id,
        status: 'in_progress',
        note: current?.note ?? '',
        submissionUrl: current?.submission_url ?? '',
        currentTracking: task.tracking ?? {},
      });
      toast.success(translate("بدأت المهمة — بالتوفيق!"));
    } catch (cause) {
      if (isMemberDeviceSessionError(cause)) {
        handleMemberSessionExpiration();
        return;
      }
      toast.error(handleSupabaseError(cause).message || translate("معرفناش نبدأ المهمة — مفيش حاجة اتغيرت."));
    }
  };

  const submitTask = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!selectedTask) return;
    setIsSubmitting(true);
    try {
      await updateTask.mutateAsync({
        taskId: selectedTask.id,
        memberId: member.id,
        status: 'under_review',
        submissionUrl: submissionUrl.trim(),
        note: submissionNote.trim(),
        currentTracking: selectedTask.tracking ?? {},
      });
      const submitted = selectedTask;
      setSelectedTask(null);
      setSubmissionUrl('');
      setSubmissionNote('');
      void bonusQuery.refetch();
      setCelebration({
        taskId: submitted.id,
        taskTitle: submitted.title,
        firstName: member.full_name.trim().split(/\s+/)[0] || member.full_name,
        bonus: taskBonus(submitted),
        deadline: submitted.has_deadline ? submitted.deadline_date : null,
        submittedAt: new Date().toISOString(),
        isResubmission: submitted.tracking?.[String(member.id)]?.status === 'revision_requested',
      });
    } catch (cause) {
      if (isMemberDeviceSessionError(cause)) {
        handleMemberSessionExpiration();
        return;
      }
      toast.error(handleSupabaseError(cause).message || translate("معرفناش نسلّم المهمة — جرّب تاني."));
    } finally {
      setIsSubmitting(false);
    }
  };

  const toggleFieldReadiness = async () => {
    const canGo = !member.can_go_alexandria;
    setIsTogglingReadiness(true);
    try {
      await updateMemberReadiness(member.id, canGo);
      useAuthStore.getState().setMember({ ...member, can_go_alexandria: canGo });
      toast.success(canGo ? translate("جاهزية النزول الميداني اتفعّلت.") : translate("جاهزية النزول الميداني اتوقفت."));
    } catch (cause) {
      if (isMemberDeviceSessionError(cause)) {
        handleMemberSessionExpiration();
        return;
      }
      toast.error(handleSupabaseError(cause).message || translate("معرفناش نحدّث حالة الجاهزية."));
    } finally {
      setIsTogglingReadiness(false);
    }
  };

  const openSubmission = (task: Task) => {
    const entry = task.tracking?.[memberId];
    setSelectedTask(task);
    setSubmissionNote(entry?.admin_feedback ? (entry.note ?? '') : (entry?.status === 'revision_requested' ? '' : (entry?.note ?? '')));
    setSubmissionUrl(entry?.submission_url ?? '');
  };

  const tabs: Array<{ key: PortalTab; label: string; icon: typeof Layers; badge?: number }> = [
    { key: 'TODAY', label: 'النهارده', icon: Layers },
    { key: 'ALL', label: 'كل الأقسام', icon: Layers },
    { key: 'TASKS', label: 'المهام', icon: CheckSquare, badge: myTasks.length || undefined },
    {
      key: 'EVALUATIONS',
      label: 'التقييمات',
      icon: ClipboardCheck,
      badge: unreadEvaluationsCount || undefined,
    },
    { key: 'ANNOUNCEMENTS', label: 'الإعلانات', icon: Bell },
    { key: 'POLLS', label: 'التصويتات', icon: Vote, badge: openUnvotedPollsCount || undefined },
    { key: 'RESOURCES', label: 'الموارد', icon: BookOpen },
    { key: 'LEAVES', label: 'الإجازات', icon: CalendarOff },
    { key: 'CERTIFICATES', label: 'شهاداتي', icon: Award, badge: (certsQuery.data?.length ?? 0) || undefined },
    ...(isTeamLead ? [{ key: 'TEAM_LEAD' as PortalTab, label: 'قيادة الفريق', icon: Crown }] : []),
  ];

  return (
    <div
      className="min-h-dvh bg-[var(--bg)] text-foreground"
      dir={localeDirection()}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
    >
      <PortalHeader
        onLogout={logout}
        onRefresh={() => {
          void handleManualRefresh();
        }}
        isRefreshing={isRefreshing}
        serverUnreadCount={serverUnreadNotifsCount}
        memberName={member.full_name}
      />
      <WhatsAppNotificationCenter
        memberId={member.id}
        tasks={myTasks}
        evaluations={myEvaluations}
        onSelectTab={selectSection}
        onTestNotification={() => {
          void sendTestNotification();
        }}
      />

      {/* مؤشر السحب لأسفل للتحديث في تطبيق الأندرويد والهاتف */}
      {pullDistance > 10 && !isRefreshing && (
        <div
          className="glass-nav flex items-center justify-center gap-2 border-b border-border py-2.5 text-xs font-bold text-primary transition-all dark:text-link"
          style={{ height: `${Math.max(36, pullDistance)}px` }}
        >
          <RefreshCw
            size={16}
            className={pullDistance >= 60 ? 'rotate-180 transition-transform' : 'transition-transform'}
            aria-hidden="true"
          />
          <span>{pullDistance >= 60 ? translate("اترك الإصبع لتحديث البوابة الآن") : translate("اسحب لأسفل لتحديث البيانات...")}</span>
        </div>
      )}

      <main className="mx-auto grid w-full max-w-[var(--content-max)] gap-6 px-4 pb-28 pt-5 sm:px-6 sm:pt-7 lg:pb-8">
        {dataLoadError && (
          <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--destructive)]/40 bg-[var(--destructive)]/5 p-3 text-sm text-[var(--text)]">
            <span className="flex min-w-0 items-center gap-2 font-bold">
              <AlertTriangle size={17} className="shrink-0 text-[var(--destructive)]" aria-hidden="true" />
              {translate('تعذر تحميل بيانات البوابة. جرّب تحديث البيانات.')}
            </span>
            <Button variant="secondary" size="sm" icon={<RefreshCw size={15} />} onClick={() => { void handleManualRefresh(); }}>
              {translate('إعادة المحاولة')}
            </Button>
          </div>
        )}
        {isRefreshing || isInitialLoading ? (
          <PortalSkeletonScreen />
        ) : (
          <>
            <MemberHero
              member={member}
              onToggleField={toggleFieldReadiness}
              isUpdating={isTogglingReadiness}
              totalBonus={bonusQuery.data ?? null}
              bonusInfinite={bonusInfiniteQuery.data === true}
              bonusLoading={bonusQuery.isLoading}
              bonusStateLoading={bonusInfiniteQuery.isLoading}
              bonusStateError={bonusInfiniteQuery.isError}
              badges={badgesQuery.data ?? []}
              activeLeave={activeLeave}
              onOpenBonusStatement={() => setBonusStatementOpen(true)}
            />

            {unreadNudges.length > 0 && (
              <div className="grid gap-2">
                {unreadNudges.slice(0, 3).map((n) => (
                  <div
                    key={n.id}
                    role="status"
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-100"
                  >
                    <div className="flex min-w-0 flex-1 items-start gap-2">
                      <BellRing size={17} className="mt-0.5 shrink-0 text-amber-700 dark:text-amber-300" aria-hidden="true" />
                      <div className="min-w-0">
                        <p className="font-bold">{translate("تذكير من مسؤول فريق {p0}:", { p0: n.team_name })} {n.task_title}</p>
                        <p className="text-xs opacity-90">{n.message}</p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => markNudgeRead.mutate(n.id)}
                      className="min-h-11 shrink-0 rounded-lg border border-amber-400/50 bg-[var(--surface)] px-3 text-xs font-bold text-[var(--text)]"
                    >
                      {translate("تم الاطلاع")}
                    </button>
                  </div>
                ))}
              </div>
            )}

            <div className="hidden lg:block">
              <ScrollTabs
                value={activeTab}
                onChange={(value) => selectSection(value as PortalTab)}
                ariaLabel="أقسام بوابة العضو"
                tabs={tabs.map(({ key, label, icon: Icon, badge }) => ({ id: key, label, icon: Icon, count: badge }))}
              />
            </div>
            <div
              role="tabpanel"
              id={`scroll-tabs-panel-${activeTab}`}
              aria-labelledby={isDesktop ? `scroll-tabs-tab-${activeTab}` : undefined}
              aria-label={isDesktop ? undefined : translate('محتوى القسم')}
              tabIndex={0}
            >
            {activeTab === 'TODAY' && (
              <PortalTodayView
                memberId={member.id}
                tasks={myTasks}
                evaluations={myEvaluations}
                tasksError={tasksLoadError}
                evaluationsError={evaluationsLoadError}
                bonus={bonusQuery.data ?? null}
                bonusInfinite={bonusInfiniteQuery.data === true}
                bonusLoading={bonusQuery.isLoading || bonusInfiniteQuery.isLoading}
                onSelect={selectSection}
                onOpenBonusStatement={() => setBonusStatementOpen(true)}
              />
            )}
            {activeTab === 'TEAM_LEAD' && isTeamLead && (
              <TeamLeadDashboard leadMemberId={member.id} />
            )}
            {activeTab === 'TEAM_LEAD' && !isTeamLead && myTeamsQuery.isLoading && <CardSkeletons count={2} />}
            {activeTab === 'TEAM_LEAD' && !isTeamLead && !myTeamsQuery.isLoading && (
              <EmptyState
                title={translate('مش مسؤول عن فريق حاليًا')}
                description={translate('صفحة قيادة الفريق بتظهر للمسؤولين عن فريق داخلي بس. ارجع للنهارده أو افتح المهام.')}
                action={(
                  <Button variant="secondary" onClick={() => selectSection('TODAY')}>
                    {translate('ارجع للنهارده')}
                  </Button>
                )}
              />
            )}

            {(activeTab === 'ALL' || activeTab === 'TASKS') && (
              <MemberTasks
                tasks={myTasks}
                memberId={memberId}
                isLoading={tasksQuery.isLoading}
                isError={tasksQuery.isError}
                isStarting={updateTask.isPending}
                onRetry={() => {
                  void tasksQuery.refetch();
                }}
                onStart={startTask}
                onSubmit={openSubmission}
              />
            )}

            {(activeTab === 'ALL' || activeTab === 'EVALUATIONS') && (
              <MemberEvaluations memberId={member.id} />
            )}

            {(activeTab === 'ALL' || activeTab === 'ANNOUNCEMENTS') && (
              <MemberAnnouncements memberId={member.id} />
            )}

            {activeTab === 'POLLS' && (
              <MemberPollsSection memberId={member.id} />
            )}

            {activeTab === 'RESOURCES' && (
              <MemberResourcesSection memberId={member.id} />
            )}

            {activeTab === 'LEAVES' && (
              <MemberLeavesSection memberId={member.id} />
            )}

            {activeTab === 'CERTIFICATES' && (
              <MemberCertificatesSection memberId={member.id} memberName={member.full_name} />
            )}
            </div>
          </>
        )}
      </main>
      {!evaluationNoticeDismissed && noticeEvaluation && !dialogOpen && (
        <EvaluationNotice
          evaluation={noticeEvaluation}
          onOpen={() => { setEvaluationNoticeDismissed(true); selectSection('EVALUATIONS'); }}
          onDismiss={() => setEvaluationNoticeDismissed(true)}
        />
      )}
      <PortalBottomNav
        activeSection={activeTab}
        isTeamLead={isTeamLead}
        onSelect={selectSection}
        onProfile={() => navigate('/portal/profile')}
      />
      <Modal
        isOpen={bonusStatementOpen}
        onClose={() => setBonusStatementOpen(false)}
        title={translate("كشف حساب البونص الخاص بك")}
        maxWidth="3xl"
      >
        <BonusStatementPanel
          memberId={member.id}
          memberName={member.full_name}
          memberEmail={member.email}
          asMemberPortal
        />
      </Modal>
      <SubmissionModal
        task={selectedTask}
        memberId={member.id}
        url={submissionUrl}
        note={submissionNote}
        isSubmitting={isSubmitting}
        onUrlChange={setSubmissionUrl}
        onNoteChange={setSubmissionNote}
        onClose={() => setSelectedTask(null)}
        onSubmit={submitTask}
      />
      <SubmissionSuccessModal
        celebration={celebration}
        totalBonus={bonusQuery.data}
        bonusInfinite={bonusInfiniteQuery.data === true}
        bonusStateError={bonusInfiniteQuery.isError}
        totalLoading={
          bonusQuery.isLoading ||
          bonusQuery.isFetching ||
          bonusInfiniteQuery.isLoading ||
          bonusInfiniteQuery.isFetching
        }
        onClose={() => setCelebration(null)}
      />
    </div>
  );
}
