import {
  ArrowLeft,
  CheckSquare2,
  Clock3,
  Command,
  Languages,
  Loader2,
  Megaphone,
  Moon,
  Plus,
  Search,
  Users,
  X,
  Zap,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useLocation, useNavigate } from 'react-router-dom';
import { useMembers } from '../../features/members/api';
import { useTasks } from '../../features/tasks/api';
import { normalizeArabic } from '../../lib/arabic';
import { useLocale } from '../../i18n';
import { ADMIN_NAV_GROUPS, canSeeNavItem, flatNavItems, type NavItem } from '../layout/navigation';
import { useCommandPalette } from '../../store/commandPalette';
import { useThemeStore } from '../../store/theme';
import type { AdminPermissions } from '../../types/db';
import './commandPalette.css';

export interface CommandPaletteProps {
  isOwner: boolean;
  permissions: Partial<AdminPermissions>;
}

type EntryKind = 'page' | 'action' | 'member' | 'task' | 'recent';
type RecentKind = Exclude<EntryKind, 'recent'>;

interface RecentSelection {
  key: string;
  kind: RecentKind;
  id: string;
  label: string;
  subtitle?: string;
  href?: string;
}

interface PaletteEntry {
  id: string;
  kind: EntryKind;
  label: string;
  subtitle?: string;
  Icon: LucideIcon;
  href?: string;
  searchText: string[];
  execute?: () => void;
  target?: PaletteEntry;
  recent?: RecentSelection;
}

const RECENT_STORAGE_KEY = 'wasla_cmdk_recent_v1';
const MAX_RECENT = 5;
const MAX_DYNAMIC_RESULTS = 5;
const TEXT_FIELD_TAGS = new Set(['INPUT', 'TEXTAREA', 'SELECT']);

function readRecentSelections(): RecentSelection[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(RECENT_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is RecentSelection => {
      if (!item || typeof item !== 'object') return false;
      const candidate = item as Partial<RecentSelection>;
      return typeof candidate.key === 'string'
        && typeof candidate.kind === 'string'
        && ['page', 'action', 'member', 'task'].includes(candidate.kind)
        && typeof candidate.id === 'string'
        && typeof candidate.label === 'string';
    }).slice(0, MAX_RECENT);
  } catch {
    return [];
  }
}

function writeRecentSelections(items: RecentSelection[]): void {
  try {
    window.localStorage.setItem(RECENT_STORAGE_KEY, JSON.stringify(items.slice(0, MAX_RECENT)));
  } catch {
    // The palette remains useful when browser storage is blocked.
  }
}

function normalizedSearch(value: string): string {
  return normalizeArabic(value).replace(/\s+/g, ' ');
}

function matchesQuery(query: string, values: readonly string[]): boolean {
  const needle = normalizedSearch(query);
  if (!needle) return true;
  return values.some((value) => normalizedSearch(value).includes(needle));
}

function highlightMatch(value: string, query: string): ReactNode {
  const needle = query.trim();
  if (!needle) return value;
  const start = value.toLocaleLowerCase().indexOf(needle.toLocaleLowerCase());
  if (start < 0) return value;
  return <>{value.slice(0, start)}<mark>{value.slice(start, start + needle.length)}</mark>{value.slice(start + needle.length)}</>;
}

function navItemForRoute(to: string): NavItem | undefined {
  return flatNavItems(ADMIN_NAV_GROUPS).find((item) => item.to === to);
}

function isTextFieldTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return TEXT_FIELD_TAGS.has(target.tagName) || target.isContentEditable;
}

function PaletteDialog({ isOwner, permissions }: CommandPaletteProps) {
  const { locale, t, setLocale } = useLocale();
  const navigate = useNavigate();
  const location = useLocation();
  const query = useCommandPalette((state) => state.query);
  const setQuery = useCommandPalette((state) => state.setQuery);
  const close = useCommandPalette((state) => state.close);
  const { theme, toggle: toggleTheme } = useThemeStore();
  const memberQuery = useMembers();
  const taskQuery = useTasks();
  const inputId = useId();
  const listboxId = useId();
  const dialogTitleId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const [activeIndex, setActiveIndex] = useState(0);
  const [recentSelections, setRecentSelections] = useState<RecentSelection[]>(readRecentSelections);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => inputRef.current?.focus({ preventScroll: true }));
    return () => window.cancelAnimationFrame(frame);
  }, []);

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, []);

  const visiblePages = useMemo(() => flatNavItems(ADMIN_NAV_GROUPS).filter((item) => canSeeNavItem(item, isOwner, permissions)), [isOwner, permissions]);
  const pageEntries = useMemo<PaletteEntry[]>(() => visiblePages.map<PaletteEntry>((item) => {
    const label = t(item.label);
    const subtitle = t(item.title);
    return {
      id: `page:${item.to}`,
      kind: 'page',
      label,
      subtitle,
      Icon: item.icon,
      href: item.to,
      searchText: [item.label, item.title, ...(item.keywords ?? []), label, subtitle],
    };
  }).filter((entry) => matchesQuery(query, entry.searchText)), [query, t, visiblePages]);

  const hasRoutePermission = (to: string) => {
    const item = navItemForRoute(to);
    return !item || canSeeNavItem(item, isOwner, permissions);
  };

  const actionEntries = useMemo<PaletteEntry[]>(() => {
    const actions: Array<PaletteEntry | false> = [
      hasRoutePermission('/admin/tasks') && {
        id: 'action:new-task',
        kind: 'action',
        label: t('كلّف بمهمة جديدة'),
        subtitle: t('إدارة المهام'),
        Icon: Plus,
        href: '/admin/tasks?new=1',
        searchText: ['كلّف بمهمة جديدة', 'مهمة جديدة', 'new task', 'assign task'],
      },
      hasRoutePermission('/admin/members') && {
        id: 'action:new-member',
        kind: 'action',
        label: t('ضيف عضو'),
        subtitle: t('إضافة عضو'),
        Icon: Plus,
        href: '/admin/members?new=1',
        searchText: ['ضيف عضو', 'إضافة عضو', 'add member', 'new member'],
      },
      hasRoutePermission('/admin/announcements') && {
        id: 'action:new-announcement',
        kind: 'action',
        label: t('إعلان جديد'),
        subtitle: t('إدارة الإعلانات'),
        Icon: Megaphone,
        href: '/admin/announcements?new=1',
        searchText: ['إعلان جديد', 'إضافة إعلان', 'new announcement', 'announcement'],
      },
      hasRoutePermission('/admin/tasks') && {
        id: 'action:review-submissions',
        kind: 'action',
        label: t('راجع التسليمات المستنية'),
        subtitle: t('إدارة المهام'),
        Icon: CheckSquare2,
        href: '/admin/tasks?status=review',
        searchText: ['راجع التسليمات المستنية', 'التسليمات', 'review submissions', 'review'],
      },
      {
        id: 'action:language',
        kind: 'action',
        label: t('غيّر اللغة'),
        subtitle: locale === 'ar' ? 'English' : 'العربية',
        Icon: Languages,
        searchText: ['غيّر اللغة', 'اللغة', 'language', 'english', 'العربية'],
        execute: () => setLocale(locale === 'ar' ? 'en' : 'ar'),
      },
      {
        id: 'action:theme',
        kind: 'action',
        label: t('بدّل الوضع الداكن'),
        subtitle: theme === 'dark' ? t('الوضع الداكن') : t('الوضع الفاتح'),
        Icon: Moon,
        searchText: ['بدّل الوضع الداكن', 'الوضع الداكن', 'الوضع الفاتح', 'dark mode', 'theme'],
        execute: toggleTheme,
      },
      {
        id: 'action:portal',
        kind: 'action',
        label: t('افتح بوابة الأعضاء'),
        subtitle: t('بوابة الأعضاء'),
        Icon: Users,
        href: '/portal',
        searchText: ['افتح بوابة الأعضاء', 'بوابة الأعضاء', 'member portal', 'portal'],
      },
    ];
    return actions.filter((entry): entry is PaletteEntry => {
      if (!entry) return false;
      return matchesQuery(query, entry.searchText);
    });
  }, [isOwner, locale, permissions, query, setLocale, t, theme, toggleTheme]);

  const memberEntries = useMemo<PaletteEntry[]>(() => {
    return (memberQuery.data ?? []).map((member) => ({
      id: `member:${member.id}`,
      kind: 'member',
      label: member.full_name,
      subtitle: member.email,
      Icon: Users,
      href: `/admin/members?q=${encodeURIComponent(member.full_name)}`,
      searchText: [member.full_name, member.email],
    }));
  }, [memberQuery.data]);

  const visibleMemberEntries = useMemo(() => query.trim()
    ? memberEntries.filter((entry) => matchesQuery(query, entry.searchText)).slice(0, MAX_DYNAMIC_RESULTS)
    : [], [memberEntries, query]);

  const taskEntries = useMemo<PaletteEntry[]>(() => {
    return (taskQuery.data ?? []).map((task) => ({
      id: `task:${task.id}`,
      kind: 'task',
      label: task.title,
      subtitle: task.description ?? t('إدارة المهام'),
      Icon: CheckSquare2,
      href: `/admin/tasks?task=${encodeURIComponent(String(task.id))}`,
      searchText: [task.title, task.description ?? ''],
    }));
  }, [t, taskQuery.data]);

  const visibleTaskEntries = useMemo(() => query.trim()
    ? taskEntries.filter((entry) => matchesQuery(query, entry.searchText)).slice(0, MAX_DYNAMIC_RESULTS)
    : [], [query, taskEntries]);

  const entryById = useMemo(() => new Map([...pageEntries, ...actionEntries, ...memberEntries, ...taskEntries].map((entry) => [entry.id, entry])), [actionEntries, memberEntries, pageEntries, taskEntries]);
  const recentEntries = useMemo<PaletteEntry[]>(() => recentSelections.flatMap((recent) => {
    const current = entryById.get(`${recent.kind}:${recent.id}`);
    if (!current) return [];
    return [{ ...current, id: `recent:${recent.key}`, kind: 'recent', target: current, recent }];
  }), [entryById, recentSelections]);

  const sections = useMemo(() => [
    { id: 'recent', label: t('الأخيرة'), entries: recentEntries },
    { id: 'pages', label: t('الصفحات'), entries: pageEntries },
    { id: 'actions', label: t('إجراءات سريعة'), entries: actionEntries },
    { id: 'members', label: t('الأعضاء'), entries: visibleMemberEntries },
    { id: 'tasks', label: t('المهام'), entries: visibleTaskEntries },
  ].filter((section) => section.entries.length > 0), [actionEntries, pageEntries, recentEntries, t, visibleMemberEntries, visibleTaskEntries]);
  const selectableEntries = useMemo(() => sections.flatMap((section) => section.entries), [sections]);
  const selectableIds = selectableEntries.map((entry) => entry.id).join('|');

  useEffect(() => {
    setActiveIndex(0);
  }, [query, selectableIds]);

  useEffect(() => {
    setActiveIndex((index) => Math.min(index, Math.max(0, selectableEntries.length - 1)));
  }, [selectableEntries.length]);

  const remember = (entry: PaletteEntry) => {
    const selected = entry.target ?? entry;
    if (!['page', 'action', 'member', 'task'].includes(selected.kind)) return;
    const recent: RecentSelection = {
      key: `${selected.kind}:${selected.id.replace(/^[^:]+:/, '')}`,
      kind: selected.kind as RecentKind,
      id: selected.id.replace(/^[^:]+:/, ''),
      label: selected.label,
      subtitle: selected.subtitle,
      href: selected.href,
    };
    const next = [recent, ...recentSelections.filter((item) => item.key !== recent.key)].slice(0, MAX_RECENT);
    setRecentSelections(next);
    writeRecentSelections(next);
  };

  const selectEntry = (entry: PaletteEntry | undefined) => {
    if (!entry) return;
    const selected = entry.target ?? entry;
    remember(entry);
    close();
    if (selected.execute) {
      selected.execute();
      return;
    }
    if (selected.href && selected.href !== `${location.pathname}${location.search}`) {
      navigate(selected.href);
    }
  };

  const moveActive = (delta: number) => {
    if (selectableEntries.length === 0) return;
    setActiveIndex((index) => (index + delta + selectableEntries.length) % selectableEntries.length);
  };

  const handleInputKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      moveActive(1);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      moveActive(-1);
    } else if (event.key === 'Home') {
      event.preventDefault();
      setActiveIndex(0);
    } else if (event.key === 'End') {
      event.preventDefault();
      setActiveIndex(Math.max(0, selectableEntries.length - 1));
    } else if (event.key === 'Enter') {
      event.preventDefault();
      selectEntry(selectableEntries[activeIndex]);
    }
  };

  const handleDialogKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'Tab') return;
    const focusable = dialogRef.current?.querySelectorAll<HTMLElement>('button:not([disabled]), input:not([disabled])');
    if (!focusable?.length) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  };

  const activeEntry = selectableEntries[activeIndex];
  let optionIndex = -1;

  return createPortal(
    <div className="command-palette-layer" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) close(); }}>
      <div
        ref={dialogRef}
        className="command-palette-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby={dialogTitleId}
        onKeyDown={handleDialogKeyDown}
      >
        <header className="command-palette-header">
          <div className="command-palette-heading">
            <span className="command-palette-heading-icon" aria-hidden="true"><Command size={19} /></span>
            <div>
              <h2 id={dialogTitleId}>{t('لوحة الأوامر')}</h2>
              <p>{t('اكتب للبحث أو استخدم الأسهم للتنقل')}</p>
            </div>
          </div>
          <button type="button" className="command-palette-close" onClick={close} aria-label={t('اقفل')}>
            <X size={19} aria-hidden="true" />
          </button>
        </header>

        <div className="command-palette-search-wrap">
          <Search className="command-palette-search-icon" size={19} aria-hidden="true" />
          <input
            ref={inputRef}
            id={inputId}
            className="command-palette-input"
            type="search"
            autoComplete="off"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={handleInputKeyDown}
            placeholder={t('ابحث في الصفحات والأعضاء والمهام')}
            aria-label={t('ابحث في الصفحات والأعضاء والمهام')}
            role="combobox"
            aria-expanded="true"
            aria-controls={listboxId}
            aria-activedescendant={activeEntry ? `${listboxId}-${activeEntry.id.replace(/[^a-zA-Z0-9_-]/g, '-')}` : undefined}
          />
          <kbd className="command-palette-key" aria-hidden="true"><span className="command-palette-key-desktop">⌘</span><span className="command-palette-key-mobile">Ctrl</span>K</kbd>
        </div>

        <div className="command-palette-results" id={listboxId} role="listbox" aria-label={t('نتائج البحث')}>
          {sections.map((section) => (
            <div key={section.id} className="command-palette-section" role="group" aria-label={section.label}>
              <h3 className="command-palette-section-title" role="presentation">
                {section.id === 'recent' && <Clock3 size={15} aria-hidden="true" />}
                {section.id === 'actions' && <Zap size={15} aria-hidden="true" />}
                {section.label}
              </h3>
              <div className="command-palette-options">
                {section.entries.map((entry) => {
                  optionIndex += 1;
                  const currentIndex = optionIndex;
                  const optionId = `${listboxId}-${entry.id.replace(/[^a-zA-Z0-9_-]/g, '-')}`;
                  const isActive = currentIndex === activeIndex;
                  const Icon = entry.Icon;
                  return (
                    <button
                      key={entry.id}
                      id={optionId}
                      type="button"
                      role="option"
                      tabIndex={-1}
                      aria-selected={isActive}
                      className={`command-palette-option${isActive ? ' is-active' : ''}`}
                      onMouseEnter={() => setActiveIndex(currentIndex)}
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={() => selectEntry(entry)}
                    >
                      <span className="command-palette-option-icon" aria-hidden="true"><Icon size={18} /></span>
                      <span className="command-palette-option-copy">
                        <span className="command-palette-option-label">{highlightMatch(entry.label, query)}</span>
                        {entry.subtitle && <span className="command-palette-option-subtitle">{highlightMatch(entry.subtitle, query)}</span>}
                      </span>
                      {entry.kind === 'recent' && <span className="command-palette-recent-badge">{t('الأخيرة')}</span>}
                      {entry.href && <ArrowLeft className="command-palette-option-arrow" size={17} aria-hidden="true" />}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}

          {memberQuery.isFetching || taskQuery.isFetching ? (
            <div className="command-palette-status" role="status"><Loader2 size={17} className="command-palette-spinner" aria-hidden="true" />{t('بنحمّل النتائج...')}</div>
          ) : sections.length === 0 ? (
            <div className="command-palette-status" role="status"><Search size={18} aria-hidden="true" />{t('مفيش نتائج مطابقة')}</div>
          ) : null}
          {(memberQuery.isError || taskQuery.isError) && <p className="command-palette-error" role="alert">{t('معرفناش نحمّل النتائج')}</p>}
        </div>

        <footer className="command-palette-footer">
          <span>{t('↑↓ للتنقل · Enter للفتح · Esc للإغلاق')}</span>
          <span className="command-palette-footer-hint"><span className="command-palette-footer-dot" aria-hidden="true" />{theme === 'dark' ? t('الوضع الداكن') : t('الوضع الفاتح')}</span>
        </footer>
      </div>
    </div>,
    document.body,
  );
}

export function CommandPalette({ isOwner, permissions }: CommandPaletteProps) {
  const isOpen = useCommandPalette((state) => state.isOpen);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const handleShortcut = (event: KeyboardEvent) => {
      if (event.isComposing) return;
      const key = event.key.toLowerCase();
      if ((event.ctrlKey || event.metaKey) && key === 'k') {
        event.preventDefault();
        useCommandPalette.getState().toggle();
        return;
      }
      if (event.key === '/' && !event.ctrlKey && !event.metaKey && !event.altKey && !isTextFieldTarget(event.target)) {
        event.preventDefault();
        useCommandPalette.getState().toggle();
        return;
      }
      if (event.key === 'Escape' && useCommandPalette.getState().isOpen) {
        event.preventDefault();
        useCommandPalette.getState().close();
      }
    };
    window.addEventListener('keydown', handleShortcut);
    return () => window.removeEventListener('keydown', handleShortcut);
  }, []);

  useEffect(() => {
    if (isOpen) {
      previousFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      return;
    }
    const previousFocus = previousFocusRef.current;
    previousFocusRef.current = null;
    if (previousFocus && document.contains(previousFocus)) {
      window.requestAnimationFrame(() => previousFocus.focus({ preventScroll: true }));
    }
  }, [isOpen]);

  if (!isOpen) return null;
  return <PaletteDialog isOwner={isOwner} permissions={permissions} />;
}
