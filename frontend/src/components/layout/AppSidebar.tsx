import { useLocale } from '../../i18n';
import { useCallback, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import { ChevronDown, KeyRound, LogOut, MoreHorizontal, PanelRightClose, PanelRightOpen, Pin, PinOff } from 'lucide-react';
import { signOutAdmin } from '../../lib/auth/adminSession';
import { Drawer } from '../ui/Drawer';
import type { AdminPermissions } from '../../types/db';
import { ADMIN_NAV_GROUPS, canSeeNavItem, type NavItem, type NavGroup } from './navigation';
import { BrandLogo } from '../../features/platform/BrandLogo';
import { usePlatform } from '../../features/platform/store';

type SidebarLink = NavItem;
const GROUPS = ADMIN_NAV_GROUPS;
const GROUP_PINS_KEY = 'wasla_sidebar_groups_v1';
const SIDEBAR_PINS_KEY = 'wasla_sidebar_pins_v1';
const MAX_PINNED_ITEMS = 6;
const DEFAULT_PREFERENCES: SidebarPreferences = { groups: {}, pins: [] };

interface SidebarPreferences {
  groups: Record<string, boolean>;
  pins: string[];
}

let preferencesSnapshot: SidebarPreferences | null = null;
let storageListenerAttached = false;
const preferenceListeners = new Set<() => void>();

function readJson<T>(key: string, fallback: T): T {
  try {
    const value = window.localStorage.getItem(key);
    return value ? JSON.parse(value) as T : fallback;
  } catch {
    return fallback;
  }
}

function readPreferences(): SidebarPreferences {
  if (typeof window === 'undefined') return DEFAULT_PREFERENCES;
  const storedGroups = readJson<unknown>(GROUP_PINS_KEY, {});
  const storedPins = readJson<unknown>(SIDEBAR_PINS_KEY, []);
  const groups = storedGroups && typeof storedGroups === 'object' && !Array.isArray(storedGroups)
    ? Object.fromEntries(Object.entries(storedGroups).filter((entry): entry is [string, boolean] => typeof entry[1] === 'boolean'))
    : {};
  const pins = Array.isArray(storedPins)
    ? [...new Set(storedPins.filter((value): value is string => typeof value === 'string'))].slice(0, MAX_PINNED_ITEMS)
    : [];
  return { groups, pins };
}

function getPreferences(): SidebarPreferences {
  if (preferencesSnapshot === null) preferencesSnapshot = readPreferences();
  return preferencesSnapshot;
}

function notifyPreferences(): void {
  for (const listener of preferenceListeners) listener();
}

function syncPreferencesFromStorage(): void {
  preferencesSnapshot = readPreferences();
  notifyPreferences();
}

function subscribePreferences(listener: () => void): () => void {
  preferenceListeners.add(listener);
  if (!storageListenerAttached && typeof window !== 'undefined') {
    storageListenerAttached = true;
    window.addEventListener('storage', (event) => {
      if (event.key === GROUP_PINS_KEY || event.key === SIDEBAR_PINS_KEY) syncPreferencesFromStorage();
    });
  }
  return () => preferenceListeners.delete(listener);
}

function updatePreferences(update: (current: SidebarPreferences) => SidebarPreferences): void {
  const next = update(getPreferences());
  preferencesSnapshot = next;
  try {
    window.localStorage.setItem(GROUP_PINS_KEY, JSON.stringify(next.groups));
    window.localStorage.setItem(SIDEBAR_PINS_KEY, JSON.stringify(next.pins));
  } catch {
    // Navigation remains usable when storage is unavailable or blocked.
  }
  notifyPreferences();
}

function useSidebarPreferences() {
  const preferences = useSyncExternalStore(subscribePreferences, getPreferences, () => DEFAULT_PREFERENCES);
  const setGroupOpen = useCallback((groupId: string, open: boolean) => {
    updatePreferences((current) => ({
      ...current,
      groups: { ...current.groups, [groupId]: open },
    }));
  }, []);
  const togglePin = useCallback((to: string) => {
    updatePreferences((current) => {
      const isPinned = current.pins.includes(to);
      if (isPinned) return { ...current, pins: current.pins.filter((item) => item !== to) };
      if (current.pins.length >= MAX_PINNED_ITEMS) return current;
      return { ...current, pins: [...current.pins, to] };
    });
  }, []);
  return { preferences, setGroupOpen, togglePin };
}

function canSeeLink(item: SidebarLink, isOwner: boolean, permissions: Partial<AdminPermissions>) {
  return canSeeNavItem(item, isOwner, permissions);
}

function itemMatchesPath(item: SidebarLink, pathname: string): boolean {
  const normalizedPath = pathname === '/admin' || pathname === '/admin/' ? '/admin/dashboard' : pathname.replace(/\/+$/, '');
  return normalizedPath === item.to || normalizedPath.startsWith(`${item.to}/`);
}

const BOTTOM_NAV_SHORT_LABELS: Record<string, string> = {
  'تحليلات الفرق والبونص': 'التحليلات',
  'الإجازات والأعذار': 'الإجازات',
  'الاستبيانات والتصويت': 'التصويت',
  'إرسال المهام عبر واتساب': 'واتساب',
  'المساعد الذكي': 'المساعد',
  'ترتيب الفريق': 'الترتيب',
};

function shortBottomLabel(label: string): string {
  return BOTTOM_NAV_SHORT_LABELS[label] ?? label;
}

function PinnedToggle({ item, pinned, onToggle }: { item: SidebarLink; pinned: boolean; onToggle: () => void }) {
  const { t } = useLocale();
  const Icon = pinned ? PinOff : Pin;
  const label = t(pinned ? 'شيل التثبيت: {p0}' : 'ثبّت {p0}', { p0: t(item.label) });
  return (
    <button
      type="button"
      className={`app-sidebar-pin${pinned ? ' is-pinned' : ''}`}
      aria-pressed={pinned}
      aria-label={label}
      title={label}
      onClick={(event) => {
        event.preventDefault();
        event.stopPropagation();
        onToggle();
      }}
    >
      <Icon size={16} aria-hidden="true" />
    </button>
  );
}

function SidebarItem({ item, onNavigate, pinned, onTogglePin }: {
  item: SidebarLink;
  onNavigate?: () => void;
  pinned: boolean;
  onTogglePin: () => void;
}) {
  const { t } = useLocale();
  const Icon = item.icon;
  const label = t(item.label);
  return (
    <li className="app-sidebar-link-row">
      <NavLink
        to={item.to}
        end={item.end}
        onClick={onNavigate}
        title={label}
        className={({ isActive }) => `app-sidebar-item${isActive ? ' is-active' : ''}`}
      >
        <Icon size={19} aria-hidden="true" />
        <span className="app-sidebar-item-label">{label}</span>
      </NavLink>
      <PinnedToggle item={item} pinned={pinned} onToggle={onTogglePin} />
    </li>
  );
}

function SidebarGroup({ group, items, pathname, collapsed, onNavigate, pins, setGroupOpen, togglePin, idPrefix }: {
  group: NavGroup;
  items: SidebarLink[];
  pathname: string;
  collapsed: boolean;
  onNavigate?: () => void;
  pins: string[];
  setGroupOpen: (groupId: string, open: boolean) => void;
  togglePin: (to: string) => void;
  idPrefix: string;
}) {
  const { t } = useLocale();
  const groupIsActive = items.some((item) => itemMatchesPath(item, pathname));
  const savedOpen = getPreferences().groups[group.id] ?? true;
  const isExpanded = collapsed || groupIsActive || savedOpen;
  const titleId = `${idPrefix}-${group.id}-title`;
  const listId = `${idPrefix}-${group.id}-items`;

  return (
    <section className={`app-sidebar-group-section${groupIsActive ? ' is-current' : ''}`}>
      {collapsed ? (
        <div className="app-sidebar-group-separator" aria-hidden="true" />
      ) : (
        <button
          type="button"
          id={titleId}
          className="app-sidebar-group-title"
          aria-expanded={isExpanded}
          aria-controls={listId}
          onClick={() => {
            if (!groupIsActive) setGroupOpen(group.id, !isExpanded);
          }}
        >
          <span>{t(group.title)}</span>
          <ChevronDown className={isExpanded ? 'is-expanded' : ''} size={16} aria-hidden="true" />
        </button>
      )}
      <ul id={listId} aria-labelledby={collapsed ? undefined : titleId} className="app-sidebar-group" hidden={!isExpanded}>
        {items.map((item) => (
          <SidebarItem
            key={item.to}
            item={item}
            onNavigate={onNavigate}
            pinned={pins.includes(item.to)}
            onTogglePin={() => togglePin(item.to)}
          />
        ))}
      </ul>
    </section>
  );
}

function SidebarLinks({ onNavigate, isOwner, permissions, collapsed, pathname }: {
  onNavigate?: () => void;
  isOwner: boolean;
  permissions: Partial<AdminPermissions>;
  collapsed: boolean;
  pathname: string;
}) {
  const idPrefix = useId();
  const { preferences, setGroupOpen, togglePin } = useSidebarPreferences();
  const visibleGroups = useMemo(() => GROUPS
    .map((group) => ({ group, items: group.items.filter((item) => canSeeLink(item, isOwner, permissions)) }))
    .filter(({ items }) => items.length > 0), [isOwner, permissions]);
  const pinnedItems = useMemo(() => visibleGroups
    .flatMap(({ items }) => items)
    .filter((item, index, all) => preferences.pins.includes(item.to) && all.findIndex((candidate) => candidate.to === item.to) === index), [preferences.pins, visibleGroups]);
  const pinnedGroup: NavGroup = { id: 'pinned', title: 'المثبّتة', items: pinnedItems };
  const groups = pinnedItems.length > 0 ? [{ group: pinnedGroup, items: pinnedItems }, ...visibleGroups] : visibleGroups;

  return (
    <>
      {groups.map(({ group, items }) => (
        <SidebarGroup
          key={group.id}
          group={group}
          items={items}
          pathname={pathname}
          collapsed={collapsed}
          onNavigate={onNavigate}
          pins={preferences.pins}
          setGroupOpen={setGroupOpen}
          togglePin={togglePin}
          idPrefix={idPrefix}
        />
      ))}
    </>
  );
}

export function AppSidebar({ userName, isOwner, permissions, drawerOpen, onCloseDrawer, collapsed = false, onToggleCollapse, onChangePassword }: {
  userName: string;
  isOwner: boolean;
  permissions: Partial<AdminPermissions>;
  drawerOpen: boolean;
  onCloseDrawer: () => void;
  collapsed?: boolean;
  onToggleCollapse?: () => void;
  onChangePassword?: () => void;
}) {
  const { t } = useLocale();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const navId = useId();
  const closeRef = useRef(onCloseDrawer);
  closeRef.current = onCloseDrawer;
  useEffect(() => { closeRef.current(); }, [pathname]);
  useEffect(() => {
    const media = window.matchMedia('(min-width: 1024px)');
    const closeAtDesktop = () => { if (media.matches) closeRef.current(); };
    media.addEventListener('change', closeAtDesktop);
    return () => media.removeEventListener('change', closeAtDesktop);
  }, []);

  const platform = usePlatform();
  const logout = async () => {
    await signOutAdmin();
    onCloseDrawer();
    navigate('/admin/login');
  };
  const brandName = `${platform.platform_name}${t(' — الرئيسية')}`;
  return <>
    <aside className="app-sidebar" data-collapsed={collapsed} aria-label={t('الشريط الجانبي')}>
      <NavLink to="/admin" className="app-sidebar-brand" title={brandName}>
        <BrandLogo size={40} />
        <span className="app-sidebar-brand-copy"><strong>{platform.platform_name}<span className="sr-only">{t(' — الرئيسية')}</span></strong>{platform.admin_portal_label && <small>{platform.admin_portal_label}</small>}</span>
      </NavLink>
      {onToggleCollapse && <button type="button" className="app-sidebar-collapse" onClick={onToggleCollapse}
        title={collapsed ? t('وسّع الشريط الجانبي') : t('اطوِ الشريط الجانبي')} aria-expanded={!collapsed} aria-controls={navId}>
        {collapsed ? <PanelRightOpen size={18} aria-hidden="true" /> : <PanelRightClose size={18} aria-hidden="true" />}
        <span className="app-sidebar-item-label">{t('اطوِ القائمة')}</span>
      </button>}
      <nav id={navId} aria-label={t('التنقل الرئيسي')} className="app-sidebar-nav">
        <SidebarLinks isOwner={isOwner} permissions={permissions} collapsed={collapsed} pathname={pathname} />
      </nav>
      <div className="app-sidebar-footer">
        <div className="app-sidebar-profile" title={userName}>
          <span className="app-drawer-user-avatar" aria-hidden="true">{userName.trim().charAt(0) || t('م')}</span>
          <div className="app-sidebar-profile-copy"><strong>{userName}</strong><small>{isOwner ? t('مالك النظام') : t('مسؤول إداري')}</small></div>
        </div>
        <button type="button" onClick={() => void logout()} title={t('سجّل الخروج')} className="app-sidebar-item app-sidebar-logout">
          <LogOut size={19} aria-hidden="true" /><span className="app-sidebar-item-label">{t('سجّل الخروج')}</span>
        </button>
      </div>
    </aside>
    <Drawer isOpen={drawerOpen} onClose={onCloseDrawer} title={t('القائمة الرئيسية')}>
      <div className="app-drawer-user">
        <span className="app-drawer-user-avatar" aria-hidden="true">{userName.trim().charAt(0) || t('م')}</span>
        <div className="min-w-0"><p className="truncate text-sm font-bold" title={userName}>{userName}</p><p className="text-xs text-[var(--text-muted)]">{isOwner ? t('مالك النظام') : t('مسؤول إداري')}</p></div>
      </div>
      <nav aria-label={t('التنقل الرئيسي')} className="app-drawer-nav flex flex-col gap-5 py-5">
        <SidebarLinks onNavigate={onCloseDrawer} isOwner={isOwner} permissions={permissions} collapsed={false} pathname={pathname} />
        {onChangePassword && <button type="button" onClick={() => { onCloseDrawer(); onChangePassword(); }} className="app-sidebar-item sm:hidden"><KeyRound size={20} aria-hidden="true" /><span className="app-sidebar-item-label">{t('تغيير كلمة المرور')}</span></button>}
        <button type="button" onClick={() => void logout()} className="app-sidebar-item app-sidebar-logout"><LogOut size={20} aria-hidden="true" /><span className="app-sidebar-item-label">{t('سجّل الخروج')}</span></button>
      </nav>
    </Drawer>
  </>;
}

export function AdminBottomNav({ isOwner, permissions, onOpenMenu, drawerOpen }: {
  isOwner: boolean;
  permissions: Partial<AdminPermissions>;
  onOpenMenu: () => void;
  drawerOpen: boolean;
}) {
  const { t } = useLocale();
  const { preferences } = useSidebarPreferences();
  const preferred = ['/admin/dashboard', '/admin/tasks', '/admin/members', '/admin/ranking'];
  const visible = GROUPS.flatMap((group) => group.items).filter((item) => item.to.startsWith('/admin/') && canSeeLink(item, isOwner, permissions));
  const pinned = preferences.pins.map((to) => visible.find((item) => item.to === to)).filter((item): item is SidebarLink => Boolean(item));
  const links = [...pinned, ...preferred.map((to) => visible.find((item) => item.to === to)).filter((item): item is SidebarLink => Boolean(item)), ...visible]
    .filter((item, index, all) => all.findIndex((candidate) => candidate.to === item.to) === index)
    .slice(0, 4);
  return <nav className="app-bottom-nav" aria-label={t('التنقل السريع')} style={{ gridTemplateColumns: `repeat(${links.length + 1}, minmax(0, 1fr))` }}>
    {links.map(({ to, label, icon: Icon, end }) => <NavLink key={to} to={to} end={end} title={t(label)} className={({ isActive }) => `app-bottom-nav-item${isActive ? ' is-active' : ''}`}>
      <Icon size={21} aria-hidden="true" /><span>{t(shortBottomLabel(label))}</span>
    </NavLink>)}
    <button type="button" className={`app-bottom-nav-item${drawerOpen ? ' is-active' : ''}`} onClick={onOpenMenu} aria-expanded={drawerOpen} aria-haspopup="dialog"><MoreHorizontal size={22} aria-hidden="true" /><span>{t('المزيد')}</span></button>
  </nav>;
}

export function useSidebarDrawer() {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const openDrawer = useCallback(() => setDrawerOpen(true), []);
  const closeDrawer = useCallback(() => setDrawerOpen(false), []);
  return { drawerOpen, openDrawer, closeDrawer };
}
