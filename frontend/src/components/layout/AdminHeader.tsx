import { useEffect, useState } from 'react';
import { Menu, Moon, Search, Sun } from 'lucide-react';
import AnnouncementsAPI from '../../lib/api/announcements';
import { usePlatform } from '../../features/platform/store';
import { useLocale } from '../../i18n';
import { usePageHeadingStore } from '../../store/pageHeading';
import { useCommandPalette } from '../../store/commandPalette';
import { LanguageToggle } from '../LanguageToggle';
import { findNavEntry } from './navigation';
import { Breadcrumbs } from './Breadcrumbs';
import { HeaderUserMenu } from './HeaderUserMenu';
import '../../styles/header.css';

/** عناوين صفحات مش في القائمة الجانبية (محتاجها في عنوان الهيدر). */
const EXTRA_TITLES: Record<string, string> = {
  '/admin/security': 'أمان الحساب',
  '/admin/mfa': 'المصادقة الثنائية',
  '/admin/set-password': 'تعيين كلمة المرور',
};

interface AdminHeaderProps {
  path: string;
  userName: string;
  isOwner: boolean;
  isDark: boolean;
  drawerOpen?: boolean;
  onToggleTheme: () => void;
  onOpenMenu: () => void;
  onChangePassword: () => void;
}

function isApplePlatform(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /Mac|iPhone|iPad|iPod/.test(navigator.platform || navigator.userAgent);
}

export function AdminHeader({
  path,
  userName,
  isOwner,
  isDark,
  drawerOpen = false,
  onToggleTheme,
  onOpenMenu,
  onChangePassword,
}: AdminHeaderProps) {
  const platform = usePlatform();
  const { locale, t } = useLocale();
  const pageHeadingMounted = usePageHeadingStore((state) => state.mounted);
  const [applePlatform, setApplePlatform] = useState(false);
  const navEntry = findNavEntry(path);
  const normalizedPath = path.replace(/\/+$/, '') || '/admin';
  const title = path === '/admin/ai-assistant'
    ? platform.assistant_name
    : t(navEntry?.item.title ?? EXTRA_TITLES[normalizedPath] ?? 'لوحة التحكم');
  const now = new Date();
  const dateLabel = now.toLocaleDateString(locale === 'en' ? 'en-US' : 'ar-EG-u-nu-latn', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    timeZone: 'Africa/Cairo',
  });

  useEffect(() => {
    setApplePlatform(isApplePlatform());
  }, []);
  useEffect(() => {
    void AnnouncementsAPI.getAnnouncements().catch(() => {});
  }, []);

  const openCommandPalette = () => useCommandPalette.getState().open();
  const commandLabel = t('ابحث أو نفّذ أمر…');

  return (
    <header className="app-header">
      <div className="header-leading">
        <button
          type="button"
          onClick={onOpenMenu}
          aria-expanded={drawerOpen}
          className="app-header-action lg:hidden"
          aria-label={t('افتح القائمة الرئيسية')}
          aria-haspopup="dialog"
        >
          <Menu size={20} aria-hidden="true" />
        </button>
        <div className="header-title-block">
          {pageHeadingMounted === 0
            ? <h1 className="header-title" title={title}>{title}</h1>
            : <div className="header-title" aria-hidden="true" title={title}>{title}</div>}
          <Breadcrumbs path={path} title={title} />
        </div>
      </div>
      <div className="header-actions">
        <button
          type="button"
          className="header-command-trigger hidden sm:flex"
          onClick={openCommandPalette}
          aria-keyshortcuts="Control+K Meta+K"
        >
          <Search size={17} aria-hidden="true" />
          <span>{commandLabel}</span>
          <kbd>{applePlatform ? '⌘K' : 'Ctrl K'}</kbd>
        </button>
        <button
          type="button"
          className="header-command-mobile sm:hidden"
          onClick={openCommandPalette}
          aria-label={commandLabel}
          aria-keyshortcuts="Control+K Meta+K"
        >
          <Search size={19} aria-hidden="true" />
        </button>
        <time dateTime={now.toISOString()} className="header-date hidden px-1 text-xs font-medium text-muted-foreground xl:block">{dateLabel}</time>
        <LanguageToggle className="header-language-toggle" />
        <button
          type="button"
          onClick={onToggleTheme}
          className="app-header-action header-theme-toggle"
          aria-label={isDark ? t('شغّل الوضع الفاتح') : t('شغّل الوضع الداكن')}
        >
          {isDark ? <Sun size={18} aria-hidden="true" /> : <Moon size={18} aria-hidden="true" />}
        </button>
        <HeaderUserMenu
          userName={userName}
          isOwner={isOwner}
          isDark={isDark}
          onToggleTheme={onToggleTheme}
          onChangePassword={onChangePassword}
        />
      </div>
    </header>
  );
}
