import { Languages, LogOut, Moon, RefreshCw, Sun, UserRound } from 'lucide-react';
import { Link, useLocation } from 'react-router-dom';
import { useEffect, useRef, useState } from 'react';
import { useThemeStore } from '../../../store/theme';
import { useLocale } from '../../../i18n';

interface PortalAvatarMenuProps {
  memberName?: string;
  onLogout: () => void;
  onRefresh?: () => void;
  isRefreshing?: boolean;
}

export function PortalAvatarMenu({ memberName, onLogout, onRefresh, isRefreshing = false }: PortalAvatarMenuProps) {
  const { t, locale, setLocale } = useLocale();
  const { theme, toggle } = useThemeStore();
  const location = useLocation();
  const [open, setOpen] = useState(false);
  const menuId = 'portal-avatar-menu';
  const menuRef = useRef<HTMLDivElement>(null);
  const initial = memberName?.trim().charAt(0) || 'و';

  useEffect(() => {
    if (!open) return;
    const closeOnOutside = (event: MouseEvent) => {
      if (!menuRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', closeOnOutside);
    window.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('mousedown', closeOnOutside);
      window.removeEventListener('keydown', closeOnEscape);
    };
  }, [open]);

  const closeAfter = () => setOpen(false);
  return (
    <div ref={menuRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((current) => !current)}
        className="grid size-11 place-items-center rounded-full border border-primary/30 bg-accent text-sm font-black text-primary shadow-xs transition hover:border-primary/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring dark:text-link"
        aria-expanded={open}
        aria-haspopup="menu"
        aria-controls={open ? menuId : undefined}
        aria-label={t('قائمة الحساب')}
      >
        {initial}
      </button>
      {open && (
        <div
          id={menuId}
          role="menu"
          aria-label={t('قائمة الحساب')}
          className="absolute end-0 top-[calc(100%+0.5rem)] z-[calc(var(--z-sticky)+5)] grid min-w-[15rem] gap-1 rounded-2xl border border-border bg-card p-2 text-foreground shadow-lg"
        >
          <Link
            to="/portal/profile"
            role="menuitem"
            onClick={closeAfter}
            aria-current={location.pathname === '/portal/profile' ? 'page' : undefined}
            className="flex min-h-11 items-center gap-3 rounded-xl px-3 text-sm font-bold transition hover:bg-accent focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ring"
          >
            <UserRound size={17} aria-hidden="true" />
            {t('الملف الشخصي')}
          </Link>
          <button
            type="button"
            role="menuitem"
            onClick={() => { setLocale(locale === 'ar' ? 'en' : 'ar'); closeAfter(); }}
            className="flex min-h-11 items-center justify-between gap-3 rounded-xl px-3 text-start text-sm font-bold transition hover:bg-accent focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ring"
          >
            <span className="flex items-center gap-3">
              <Languages size={17} aria-hidden="true" />
              {t('اللغة')}
            </span>
            <span className="rounded-md border border-border bg-background/70 px-2 py-0.5 font-mono text-[11px] text-muted-foreground" dir="ltr">
              {locale === 'ar' ? 'AR' : 'EN'}
            </span>
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={toggle}
            className="flex min-h-11 items-center gap-3 rounded-xl px-3 text-start text-sm font-bold transition hover:bg-accent focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ring"
          >
            {theme === 'dark' ? <Sun size={17} aria-hidden="true" /> : <Moon size={17} aria-hidden="true" />}
            {t('الوضع الداكن')}
          </button>
          {onRefresh && (
            <button
              type="button"
              role="menuitem"
              onClick={() => { onRefresh(); closeAfter(); }}
              disabled={isRefreshing}
              className="flex min-h-11 items-center gap-3 rounded-xl px-3 text-start text-sm font-bold transition hover:bg-accent disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ring"
            >
              <RefreshCw size={17} className={isRefreshing ? 'animate-spin' : ''} aria-hidden="true" />
              {isRefreshing ? t('جاري التحديث...') : t('تحديث')}
            </button>
          )}
          <button
            type="button"
            role="menuitem"
            onClick={() => { onLogout(); closeAfter(); }}
            className="flex min-h-11 items-center gap-3 rounded-xl px-3 text-start text-sm font-bold text-destructive transition hover:bg-destructive/10 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ring"
          >
            <LogOut size={17} aria-hidden="true" />
            {t('سجّل الخروج')}
          </button>
        </div>
      )}
    </div>
  );
}
