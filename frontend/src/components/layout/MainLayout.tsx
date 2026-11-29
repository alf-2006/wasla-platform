import { useEffect, useLayoutEffect, useState, type CSSProperties } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { AdminHeader } from './AdminHeader';
import { AdminBottomNav, AppSidebar, useSidebarDrawer } from './AppSidebar';
import { useAuthStore } from '../../store/auth';
import { useThemeStore } from '../../store/theme';
import { useAdminAccess } from '../../features/admin/access/api';
import { AdminChangePasswordModal } from '../../features/auth/AdminChangePasswordModal';
import { useLocale } from '../../i18n';
import { CommandPalette } from '../command-palette/CommandPalette';

function useSidebarPreference() {
  const [wide, setWide] = useState(() => window.matchMedia('(min-width: 1280px)').matches);
  const [preference, setPreference] = useState<boolean | null>(() => {
    try {
      const saved = localStorage.getItem('wasla_sidebar_collapsed');
      return saved === 'true' ? true : saved === 'false' ? false : null;
    } catch { return null; }
  });
  useEffect(() => {
    const media = window.matchMedia('(min-width: 1280px)');
    const update = () => setWide(media.matches);
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);
  const collapsed = preference ?? !wide;
  const toggleCollapse = () => {
    const next = !collapsed;
    setPreference(next);
    try { localStorage.setItem('wasla_sidebar_collapsed', String(next)); } catch { /* Layout remains usable without persistence. */ }
  };
  return { collapsed, toggleCollapse };
}

export default function MainLayout() {
  const user = useAuthStore((state) => state.user);
  const adminAccess = useAdminAccess(user?.id ?? null);
  const { theme, toggle } = useThemeStore();
  const { pathname } = useLocation();
  const { drawerOpen, openDrawer, closeDrawer } = useSidebarDrawer();
  const { collapsed, toggleCollapse } = useSidebarPreference();
  const { dir, t } = useLocale();
  const [passwordOpen, setPasswordOpen] = useState(false);
  const userName = (user?.user_metadata?.full_name as string | undefined) || user?.email?.split('@')[0] || t('المسؤول الإداري');
  const isOwner = adminAccess.data?.is_owner === true;
  const permissions = adminAccess.data?.permissions ?? {};

  useLayoutEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
  }, [pathname]);

  return <div className="app-shell" dir={dir} style={{ '--app-bottom-nav-h': 'calc(var(--bottom-nav-h) + env(safe-area-inset-bottom))' } as CSSProperties}>
    <a className="app-skip-link" href="#wasla-content">{t('انتقل إلى المحتوى')}</a>
    <AppSidebar userName={userName} isOwner={isOwner} permissions={permissions} drawerOpen={drawerOpen} onCloseDrawer={closeDrawer} collapsed={collapsed} onToggleCollapse={toggleCollapse} onChangePassword={() => setPasswordOpen(true)} />
    <div className="app-workspace">
      <AdminHeader path={pathname} userName={userName} isOwner={isOwner} isDark={theme === 'dark'} drawerOpen={drawerOpen} onToggleTheme={toggle} onOpenMenu={openDrawer} onChangePassword={() => setPasswordOpen(true)} />
      <main id="wasla-content" tabIndex={-1} className="app-content"><Outlet /></main>
    </div>
    <AdminBottomNav isOwner={isOwner} permissions={permissions} drawerOpen={drawerOpen} onOpenMenu={openDrawer} />
    <AdminChangePasswordModal isOpen={passwordOpen} onClose={() => setPasswordOpen(false)} />
    <CommandPalette isOwner={isOwner} permissions={permissions} />
  </div>;
}
