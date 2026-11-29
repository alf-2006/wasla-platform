import { useEffect, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent } from 'react';
import { KeyRound, Languages, LogOut, Moon, ShieldCheck, Sun } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useLocale } from '../../i18n';
import { signOutAdmin } from '../../lib/auth/adminSession';

interface HeaderUserMenuProps {
  userName: string;
  isOwner: boolean;
  isDark: boolean;
  onToggleTheme: () => void;
  onChangePassword: () => void;
}

export function HeaderUserMenu({
  userName,
  isOwner,
  isDark,
  onToggleTheme,
  onChangePassword,
}: HeaderUserMenuProps) {
  const { locale, t, setLocale } = useLocale();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const roleLabel = isOwner ? t('مالك النظام') : t('مسؤول إداري');
  const menuLabel = t('قائمة المستخدم');
  const initial = userName.trim().charAt(0) || t('م');
  const items = [
    { id: 'password', label: t('تغيير كلمة المرور'), icon: KeyRound, onSelect: onChangePassword },
    { id: 'security', label: t('المصادقة الثنائية'), icon: ShieldCheck, onSelect: () => { setOpen(false); navigate('/admin/security'); } },
    {
      id: 'language',
      label: t('اللغة'),
      hint: locale === 'ar' ? t('الإنجليزية') : t('العربية'),
      icon: Languages,
      onSelect: () => setLocale(locale === 'ar' ? 'en' : 'ar'),
    },
    {
      id: 'theme',
      label: isDark ? t('شغّل الوضع الفاتح') : t('شغّل الوضع الداكن'),
      icon: isDark ? Sun : Moon,
      onSelect: onToggleTheme,
    },
    { id: 'logout', label: t('سجّل الخروج'), icon: LogOut, onSelect: () => { void logout(); }, destructive: true },
  ];

  async function logout() {
    setOpen(false);
    await signOutAdmin();
    navigate('/admin/login');
  }

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setOpen(false);
        window.requestAnimationFrame(() => triggerRef.current?.focus());
      }
    };
    const onResize = () => setOpen(false);
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    window.addEventListener('resize', onResize);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('resize', onResize);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    window.requestAnimationFrame(() => itemRefs.current[0]?.focus());
  }, [open]);

  const closeAfterSelect = (action: () => void) => {
    setOpen(false);
    action();
  };

  const moveFocus = (index: number, direction: 1 | -1) => {
    const next = (index + direction + items.length) % items.length;
    itemRefs.current[next]?.focus();
  };

  const onItemKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>, index: number) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      moveFocus(index, 1);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      moveFocus(index, -1);
    } else if (event.key === 'Home') {
      event.preventDefault();
      itemRefs.current[0]?.focus();
    } else if (event.key === 'End') {
      event.preventDefault();
      itemRefs.current.at(-1)?.focus();
    }
  };

  return (
    <div ref={rootRef} className="header-user-menu">
      <button
        ref={triggerRef}
        type="button"
        className="header-user-trigger"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? 'header-user-menu-list' : undefined}
        aria-label={`${initial} ${userName} ${roleLabel} ${menuLabel}`}
        title={menuLabel}
        onClick={() => setOpen((current) => !current)}
      >
        <span className="app-header-avatar" aria-hidden="true">{initial}</span>{' '}
        <span className="header-user-menu-copy" aria-hidden="true">
          <span className="header-user-name">{userName}</span>{' '}
          <span className="header-user-role">{roleLabel}</span>
        </span>
      </button>
      {open && <div id="header-user-menu-list" role="menu" aria-label={menuLabel} className="header-user-menu-list">
        {items.map(({ id, label, hint, icon: Icon, onSelect, destructive }, index) => (
          <button
            key={id}
            ref={(node) => { itemRefs.current[index] = node; }}
            type="button"
            role="menuitem"
            className={`header-user-menu-item${destructive ? ' is-destructive' : ''}`}
            tabIndex={index === 0 ? 0 : -1}
            onClick={() => closeAfterSelect(onSelect)}
            onKeyDown={(event) => onItemKeyDown(event, index)}
          >
            <Icon size={17} aria-hidden="true" />
            <span className="header-user-menu-item-copy">
              <span>{label}</span>
              {hint && <small>{hint}</small>}
            </span>
          </button>
        ))}
      </div>}
    </div>
  );
}
