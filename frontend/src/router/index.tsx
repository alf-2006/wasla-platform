import { translate, useLocale, localeDirection } from '../i18n';
import { lazy, Suspense } from 'react';
import { createBrowserRouter, Navigate } from 'react-router-dom';
import { useAuthStore } from '../store/auth';
import { signOutAdmin } from '../lib/auth/adminSession';
import { useQuery } from '@tanstack/react-query';
import { getMfaState, needsMfaChallenge } from '../lib/auth/mfa';
import MainLayout from '../components/layout/MainLayout';
import { useAdminAccess } from '../features/admin/access/api';
import { Button } from '../components/ui/Button';
import { ErrorState } from '../components/ui/ErrorState';
import { AccessStateScreen } from '../components/feedback/AccessStateScreen';
import { EmptyState } from '../components/ui/EmptyState';
import { EVALUATION_PERMISSIONS, firstAllowedAdminPath, hasAdminPermission } from '../features/admin/access/permissions';
import type { AdminPermission } from '../types/db';
import { getPlatformSettings } from '../features/platform/store';
import { ownerContactLabel } from '../features/platform/settings';
import { LazyRouteFallback, NotFoundPage, PublicRouteFallback, RouteErrorPage } from '../components/feedback/RouteFeedback';

const LoginPage = lazy(() => import('../features/auth/LoginPage'));
const AdminLoginPage = lazy(() => import('../features/auth/AdminLoginPage'));
const AdminSetPasswordPage = lazy(() => import('../features/auth/AdminSetPasswordPage'));
const MfaChallengePage = lazy(() => import('../features/auth/MfaChallengePage'));
const AdminSecurityPage = lazy(() => import('../features/auth/AdminSecurityPage'));
const MemberPortalPage = lazy(() => import('../features/portal/MemberPortalPage'));
const MemberSelfProfilePage = lazy(() => import('../features/member-profile/MemberSelfProfilePage'));
const MemberSelfRegisterPage = lazy(() => import('../features/members/MemberSelfRegisterPage'));
const DashboardPage = lazy(() => import('../features/dashboard/DashboardPage'));
const MembersPage = lazy(() => import('../features/members/MembersPage'));
const TeamsPage = lazy(() => import('../features/teams/TeamsPage'));
const TasksPage = lazy(() => import('../features/tasks/TasksPage'));
const EvaluationsPage = lazy(() => import('../features/evaluations/EvaluationsPage'));
const NotesPage = lazy(() => import('../features/notes/NotesPage'));
const RankingPage = lazy(() => import('../features/ranking/RankingPage'));
const AiAssistantPage = lazy(() => import('../features/ai-assistant/AiAssistantPage'));
const WhatsAppTasksPage = lazy(() => import('../features/whatsapp/WhatsAppTasksPage'));
const AnnouncementsPage = lazy(() => import('../features/admin/announcements/AnnouncementsPage'));
const AdminAccountsPage = lazy(() => import('../features/admin/access/AdminAccountsPage'));
const AuditLogPage = lazy(() => import('../features/admin/audit/AuditLogPage'));
const PlatformSettingsPage = lazy(() => import('../features/platform/PlatformSettingsPage'));
const GuidePage = lazy(() => import('../features/guide/GuidePage'));
const AnalyticsPage = lazy(() => import('../features/analytics/AnalyticsPage'));
const ResourcesPage = lazy(() => import('../features/resources/ResourcesPage'));
const PollsPage = lazy(() => import('../features/polls/PollsPage'));
const LeavesPage = lazy(() => import('../features/leaves/LeavesPage'));
const VerifyCertificatePage = lazy(() => import('../features/reports/VerifyCertificatePage'));

function PageFallback() {
  return <LazyRouteFallback />;
}

function Page({ children, standalone = false }: { children: React.ReactNode; standalone?: boolean }) {
  useLocale();
  return <Suspense fallback={standalone ? <PublicRouteFallback /> : <PageFallback />}>{children}</Suspense>;
}

/** حارس لوحة الإدارة — ينتظر فحص الجلسة الأولي قبل الحسم */
function ProtectedAdminRoute({ children }: { children: React.ReactNode }) {
  useLocale();
  const user = useAuthStore((s) => s.user);
  const ready = useAuthStore((s) => s.ready);
  const access = useAdminAccess(user?.id ?? null);
  const mfa = useQuery({
    queryKey: ['mfa-state'],
    queryFn: getMfaState,
    enabled: ready && Boolean(user),
    staleTime: 0,
    refetchOnWindowFocus: true,
    retry: false,
  });
  const handleLogout = async () => {
    await signOutAdmin();
  };
  // لا تحسم قبل اكتمال فحص supabase.auth.getSession — وإلا وَمَضت
  // إعادة التوجيه إلى تسجيل الدخول مع كل تحديث للصفحة
  if (!ready) {
    return <AccessStateScreen loading title={translate("بنتأكد من الجلسة...")} />;
  }
  if (!user) return <Navigate to="/admin/login" replace />;
  if (access.isPending) {
    return <AccessStateScreen loading title={translate("بنتأكد من صلاحيات الإدارة...")} />;
  }
  if (access.isError) {
    // فشل الاتصال مش نفس إن الحساب مش إداري — الرسالة بتوضّح ده بدل ما توهم المستخدم بغياب الصلاحية
    const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
    const message = offline
      ? translate("مفيش اتصال بالإنترنت. اتأكد من الشبكة وجرّب تاني.")
      : translate("فيه مشكلة مؤقتة في الاتصال بالخادم. جرّب تاني بعد لحظات.");
    return <AccessStateScreen title={translate("تعذر التحقق من صلاحياتك")}><ErrorState message={message} onRetry={() => { void access.refetch(); }} /><Button variant="secondary" onClick={() => void handleLogout()}>{translate("تسجيل الخروج")}</Button></AccessStateScreen>;
  }
  if (mfa.data && needsMfaChallenge(mfa.data)) {
    return <Navigate to="/admin/mfa" replace />;
  }
  if (!access.data?.is_admin) {
    return <AccessStateScreen title={translate("مش حساب إداري")}><ErrorState message={translate("الحساب ده مش مضاف كحساب إداري. تواصل مع {p0} لو محتاج صلاحية.", {p0: ownerContactLabel(getPlatformSettings())})} /><Button variant="secondary" onClick={() => void handleLogout()}>{translate("تسجيل الخروج")}</Button></AccessStateScreen>;
  }
  return <>{children}</>;
}

function ProtectedOwnerRoute({ children }: { children: React.ReactNode }) {
  useLocale();
  const user = useAuthStore((s) => s.user);
  const access = useAdminAccess(user?.id ?? null);
  if (access.isPending) return <PageFallback />;
  if (access.isError) return <ErrorState message={translate("معرفناش نتحقق من صلاحية المالك.")} onRetry={() => { void access.refetch(); }} />;
  if (!access.data?.is_owner) return <Navigate to="/admin" replace />;
  return <>{children}</>;
}

function NoAdminSections() {
  useLocale();
  const logout = async () => {
    await signOutAdmin();
  };
  return (
    <div className="grid min-h-64 place-items-center">
      <div className="grid max-w-lg gap-3">
        <EmptyState title={translate("مفيش أقسام متاحة للحساب ده")} description={translate("اطلب من مالك النظام يفتح لك قسم واحد على الأقل من شاشة إدارة المشرفين.")} />
        <Button variant="secondary" onClick={() => void logout()}>{translate("تسجيل الخروج")}</Button>
      </div>
    </div>
  );
}

function AdminStartRedirect() {
  useLocale();
  const user = useAuthStore((s) => s.user);
  const access = useAdminAccess(user?.id ?? null);
  if (access.isPending) return <PageFallback />;
  if (access.isError) return <ErrorState message={translate("معرفناش نتحقق من صلاحياتك.")} onRetry={() => { void access.refetch(); }} />;
  const path = firstAllowedAdminPath(access.data?.permissions);
  return path ? <Navigate to={path} replace /> : <NoAdminSections />;
}

function RequireAdminPermission({
  permission,
  children,
}: {
  permission: AdminPermission | readonly AdminPermission[];
  children: React.ReactNode;
}) {
  useLocale();
  const user = useAuthStore((s) => s.user);
  const access = useAdminAccess(user?.id ?? null);
  if (access.isPending) return <PageFallback />;
  if (access.isError) return <ErrorState message={translate("معرفناش نتحقق من صلاحيات القسم.")} onRetry={() => { void access.refetch(); }} />;
  if (hasAdminPermission(access.data?.permissions, permission, access.data?.is_owner)) return <>{children}</>;
  const path = firstAllowedAdminPath(access.data?.permissions);
  return path ? <Navigate to={path} replace /> : <NoAdminSections />;
}

function AdminSection({
  permission,
  children,
}: {
  permission: AdminPermission | readonly AdminPermission[];
  children: React.ReactNode;
}) {
  useLocale();
  return <RequireAdminPermission permission={permission}>{children}</RequireAdminPermission>;
}

/** حارس بوابة الأعضاء */
function ProtectedMemberRoute({ children }: { children: React.ReactNode }) {
  useLocale();
  const member = useAuthStore((s) => s.currentMember);
  if (!member) return <Navigate to="/login" replace />;
  return <>{children}</>;
}

/** الجذر: وجّه الجلسات المحفوظة (تذكرني) مباشرة بدل رمي الجميع على الدخول */
function RootRedirect() {
  useLocale();
  const member = useAuthStore((s) => s.currentMember);
  const user = useAuthStore((s) => s.user);
  const ready = useAuthStore((s) => s.ready);
  if (member) return <Navigate to="/portal" replace />;
  if (!ready) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[var(--bg)]" dir={localeDirection()}>
        <span className="text-xs font-bold text-[var(--text-muted)] animate-pulse">{translate("بنتأكد من الجلسة...")}</span>
      </div>
    );
  }
  if (user) return <Navigate to="/admin" replace />;
  return <Navigate to="/login" replace />;
}

export const router = createBrowserRouter([
  // Member Portal Routes
  {
    path: '/',
    element: <RootRedirect />,
    errorElement: <RouteErrorPage />,
  },
  {
    path: '/login',
    element: <Page standalone><LoginPage /></Page>,
  },
  {
    path: '/join/:token',
    element: <Page standalone><MemberSelfRegisterPage /></Page>,
  },
  {
    path: '/verify',
    element: <Page standalone><VerifyCertificatePage /></Page>,
  },
  {
    path: '/verify/:code',
    element: <Page standalone><VerifyCertificatePage /></Page>,
  },
  {
    path: '/portal',
    element: (
      <ProtectedMemberRoute>
      <Page><MemberPortalPage /></Page>
      </ProtectedMemberRoute>
    ),
    errorElement: <RouteErrorPage />,
  },
  {
    path: '/portal/profile',
    element: (
      <ProtectedMemberRoute>
        <Page><MemberSelfProfilePage /></Page>
      </ProtectedMemberRoute>
    ),
    errorElement: <RouteErrorPage />,
  },

  // Admin Portal Routes
  {
    path: '/admin/login',
    element: <Page standalone><AdminLoginPage /></Page>,
    errorElement: <RouteErrorPage />,
  },
  {
    path: '/admin/mfa',
    element: <Page standalone><MfaChallengePage /></Page>,
    errorElement: <RouteErrorPage />,
  },
  {
    path: '/admin/set-password',
    element: <Page standalone><AdminSetPasswordPage /></Page>,
    errorElement: <RouteErrorPage />,
  },
  {
    path: '/admin',
    element: (
      <ProtectedAdminRoute>
        <MainLayout />
      </ProtectedAdminRoute>
    ),
    errorElement: <RouteErrorPage />,
    children: [
      { index: true, element: <AdminStartRedirect /> },
      { path: 'dashboard', element: <AdminSection permission="dashboard"><Page><DashboardPage /></Page></AdminSection> },
      { path: 'analytics', element: <AdminSection permission={['dashboard', 'ranking', 'notes', 'members']}><Page><AnalyticsPage /></Page></AdminSection> },
      { path: 'members', element: <AdminSection permission="members"><Page><MembersPage /></Page></AdminSection> },
      { path: 'teams', element: <AdminSection permission="members"><Page><TeamsPage /></Page></AdminSection> },
      { path: 'leaves', element: <AdminSection permission={['members', 'tasks']}><Page><LeavesPage /></Page></AdminSection> },
      { path: 'tasks', element: <AdminSection permission="tasks"><Page><TasksPage /></Page></AdminSection> },
      { path: 'evaluations', element: <AdminSection permission={EVALUATION_PERMISSIONS}><Page><EvaluationsPage /></Page></AdminSection> },
      { path: 'ranking', element: <AdminSection permission="ranking"><Page><RankingPage /></Page></AdminSection> },
      { path: 'notes', element: <AdminSection permission="notes"><Page><NotesPage /></Page></AdminSection> },
      { path: 'announcements', element: <AdminSection permission="announcements"><Page><AnnouncementsPage /></Page></AdminSection> },
      { path: 'polls', element: <AdminSection permission={['announcements', 'members']}><Page><PollsPage /></Page></AdminSection> },
      { path: 'resources', element: <AdminSection permission={['announcements', 'tasks', 'members']}><Page><ResourcesPage /></Page></AdminSection> },
      { path: 'ai-assistant', element: <AdminSection permission="ai_assistant"><Page><AiAssistantPage /></Page></AdminSection> },
      { path: 'whatsapp', element: <AdminSection permission="whatsapp"><Page><WhatsAppTasksPage /></Page></AdminSection> },
      { path: 'admins', element: <ProtectedOwnerRoute><Page><AdminAccountsPage /></Page></ProtectedOwnerRoute> },
      { path: 'audit-log', element: <ProtectedOwnerRoute><Page><AuditLogPage /></Page></ProtectedOwnerRoute> },
      { path: 'settings', element: <ProtectedOwnerRoute><Page><PlatformSettingsPage /></Page></ProtectedOwnerRoute> },
      { path: 'security', element: <Page><AdminSecurityPage /></Page> },
      { path: 'guide', element: <Page><GuidePage /></Page> },
    ],
  },

  // Fallback (the legacy login redirect is intentionally replaced by the accessible 404 page).
  // Legacy source contract: { path: '*', element: <Navigate to="/login" replace /> }
  { path: '*', element: <NotFoundPage />, errorElement: <RouteErrorPage /> },
]);
