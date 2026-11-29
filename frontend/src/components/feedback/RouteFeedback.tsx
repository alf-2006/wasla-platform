import { AlertTriangle, ArrowLeft, LogIn, Moon, RefreshCw, SearchX, ShieldCheck, Sun } from 'lucide-react';
import { useEffect } from 'react';
import { Link, isRouteErrorResponse, useLocation, useNavigate, useRouteError } from 'react-router-dom';
import { useLocale } from '../../i18n';
import { Button } from '../ui/Button';
import { Skeleton } from '../ui/Skeleton';
import { LanguageToggle } from '../LanguageToggle';
import { BrandLogo } from '../../features/platform/BrandLogo';
import { usePlatform } from '../../features/platform/store';
import { useThemeStore } from '../../store/theme';
import { logError } from '../../lib/errorHandler';
import { useDocumentTitle } from '../../features/auth/useAuthDocumentTitle';

function FeedbackShell({ children }: { children: React.ReactNode }) {
  const { dir, t } = useLocale();
  const platform = usePlatform();
  const { theme, toggle } = useThemeStore();
  return (
    <div className="grid min-h-screen grid-rows-[auto_1fr] bg-[var(--bg)]" dir={dir}>
      <header className="flex min-h-[calc(var(--header-h)+env(safe-area-inset-top))] items-center justify-between gap-3 border-b border-[var(--border)] px-4 pt-[env(safe-area-inset-top)] sm:px-6">
        <Link to="/login" className="flex min-h-11 items-center gap-2.5 rounded-xl text-[var(--text)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)]">
          <BrandLogo size={36} className="size-9 shrink-0" />
          <span className="grid min-w-0 leading-tight">
            <strong className="truncate text-sm font-extrabold sm:text-base">{platform.platform_name}</strong>
            {platform.latin_name && <small className="truncate font-mono text-[10px] font-bold tracking-[0.18em] text-[var(--text-muted)]" dir="ltr">{platform.latin_name}</small>}
          </span>
        </Link>
        <div className="flex shrink-0 items-center gap-2">
          <LanguageToggle />
          <button
            type="button"
            onClick={toggle}
            className="grid size-11 place-items-center rounded-full border border-[var(--border)] bg-[var(--surface)] text-[var(--primary-text)] transition hover:border-[var(--primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)]"
            aria-label={theme === 'dark' ? t('شغّل الوضع الفاتح') : t('شغّل الوضع الداكن')}
          >
            {theme === 'dark' ? <Sun size={18} aria-hidden="true" /> : <Moon size={18} aria-hidden="true" />}
          </button>
        </div>
      </header>
      <main className="grid place-items-center px-5 py-12">{children}</main>
    </div>
  );
}

const primaryLinkClass = 'inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-[var(--primary)] px-5 py-2.5 font-bold text-[var(--primary-foreground)] shadow-sm transition hover:bg-[var(--primary-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]';
const secondaryLinkClass = 'inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-5 py-2.5 font-bold text-[var(--text)] shadow-xs transition hover:border-[var(--primary)] hover:bg-[var(--surface-2)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]';

export function LazyRouteFallback() {
  const { t, dir } = useLocale();
  return (
    <div className="mx-auto grid min-h-64 w-full max-w-3xl content-center gap-4 p-5" dir={dir} role="status" aria-busy="true" aria-label={t('بنحمّل الصفحة...')}>
      <Skeleton className="h-8 w-2/5" />
      <Skeleton className="h-4 w-4/5" />
      <div className="grid gap-3 sm:grid-cols-3"><Skeleton className="h-24" /><Skeleton className="h-24" /><Skeleton className="h-24" /></div>
      <span className="sr-only">{t('بنحمّل الصفحة...')}</span>
    </div>
  );
}

/**
 * بديل التحميل للراوتس العامة (تسجيل الدخول، التحقق...) — الصفحة دي أول حاجة المستخدم
 * يشوفها، فلازم تبقى landmark رئيسي فيه عنوان h1 واحد لقارئ الشاشة بدل سكيليتون عايم.
 */
export function PublicRouteFallback() {
  const { t, dir } = useLocale();
  return (
    <main className="grid min-h-dvh place-items-center bg-[var(--bg)] px-5 py-12" dir={dir}>
      <h1 className="sr-only">{t('بنحمّل الصفحة...')}</h1>
      <div className="grid w-full max-w-md gap-4" role="status" aria-busy="true" aria-label={t('بنحمّل الصفحة...')}>
        <Skeleton className="mx-auto h-12 w-12 rounded-2xl" />
        <Skeleton className="h-8 w-3/5" />
        <Skeleton className="h-4 w-4/5" />
        <Skeleton className="h-11" />
        <Skeleton className="h-11" />
      </div>
    </main>
  );
}

export function NotFoundPage() {
  const { t } = useLocale();
  useDocumentTitle(t('الصفحة مش موجودة'));
  return (
    <FeedbackShell>
      <section className="grid w-full max-w-xl justify-items-center gap-5 text-center">
        <span className="grid size-16 place-items-center rounded-2xl border border-[var(--border)] bg-[var(--surface)] text-[var(--primary-text)] shadow-sm"><SearchX size={30} aria-hidden="true" /></span>
        <div className="grid gap-2">
          <p className="text-sm font-extrabold uppercase tracking-[0.18em] text-[var(--text-muted)]">404</p>
          <h1 className="text-3xl font-black text-[var(--text)]">{t('الصفحة مش موجودة')}</h1>
          <p className="text-sm leading-7 text-[var(--text-muted)]">{t('الصفحة اللي بتدور عليها مش موجودة أو اتنقلت.')}</p>
        </div>
        <div className="flex flex-wrap justify-center gap-3">
          <Link to="/login" className={primaryLinkClass}>
            <LogIn size={17} aria-hidden="true" />
            <span>{t('الذهاب لتسجيل الدخول')}</span>
          </Link>
          <Link to="/admin/login" className={secondaryLinkClass}>
            <ShieldCheck size={17} aria-hidden="true" />
            <span>{t('دخول الإدارة')}</span>
          </Link>
        </div>
      </section>
    </FeedbackShell>
  );
}

export function RouteErrorPage() {
  const error = useRouteError();
  const navigate = useNavigate();
  const location = useLocation();
  const { t } = useLocale();
  useDocumentTitle(t('حصلت مشكلة'));
  useEffect(() => { logError(error, `route:${location.pathname}`); }, [error, location.pathname]);
  const retry = () => { window.location.reload(); };
  return (
    <FeedbackShell>
      <section className="grid w-full max-w-xl justify-items-center gap-5 text-center" role="alert">
        <span className="grid size-16 place-items-center rounded-2xl border border-red-200 bg-red-50 text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200"><AlertTriangle size={30} aria-hidden="true" /></span>
        <div className="grid gap-2">
          <h1 className="text-3xl font-black text-[var(--text)]">{t('حصلت مشكلة')}</h1>
          <p className="text-sm leading-7 text-[var(--text-muted)]">{isRouteErrorResponse(error) && error.status === 404 ? t('الصفحة اللي بتدور عليها مش موجودة أو اتنقلت.') : t('مش قادرين نحمّل الصفحة دلوقتي.')}</p>
        </div>
        <div className="flex flex-wrap justify-center gap-3">
          <Button icon={<RefreshCw size={17} aria-hidden="true" />} onClick={retry}>{t('جرّب تاني')}</Button>
          <Button variant="secondary" icon={<ArrowLeft size={17} aria-hidden="true" />} onClick={() => void navigate('/login')}>{t('الذهاب لتسجيل الدخول')}</Button>
        </div>
      </section>
    </FeedbackShell>
  );
}
