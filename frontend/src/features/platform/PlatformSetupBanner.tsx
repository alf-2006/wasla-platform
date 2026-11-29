import { translate, useLocale } from '../../i18n';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Palette, X } from 'lucide-react';
import { useAuthStore } from '../../store/auth';
import { useAdminAccess } from '../admin/access/api';
import { isMissingPlatformMigration, usePlatformSettingsQuery } from './api';
import { usePlatformStore } from './store';

const DISMISS_KEY = 'platform_setup_banner_dismissed';

function readDismissed(): boolean {
  try {
    return window.sessionStorage.getItem(DISMISS_KEY) === '1';
  } catch {
    return false;
  }
}

/**
 * تنبيه لمالك النظام فقط: يظهر لو المنصة لسه بالهوية الافتراضية
 * (أو لو هجرة الإعدادات مش متطبقة)، مع رابط مباشر لصفحة الإعدادات.
 */
export function PlatformSetupBanner() {
  useLocale();
  const user = useAuthStore((state) => state.user);
  const access = useAdminAccess(user?.id ?? null);
  const query = usePlatformSettingsQuery();
  const source = usePlatformStore((state) => state.source);
  const isConfigured = usePlatformStore((state) => state.settings.is_configured);
  const [dismissed, setDismissed] = useState(readDismissed);

  const isOwner = access.data?.is_owner === true;
  const migrationMissing = query.isError && isMissingPlatformMigration(query.error);
  const needsSetup = migrationMissing || (source === 'server' && !isConfigured);
  if (!isOwner || !needsSetup || dismissed) return null;

  const dismiss = () => {
    setDismissed(true);
    try {
      window.sessionStorage.setItem(DISMISS_KEY, '1');
    } catch {
      // ignore
    }
  };

  return (
    <div className="flex items-start gap-3 rounded-2xl border border-primary/30 bg-accent p-4 text-sm text-accent-foreground" role="status">
      <Palette size={20} className="mt-0.5 shrink-0" aria-hidden="true" />
      <div className="grid min-w-0 flex-1 gap-1">
        <strong>{migrationMissing ? translate("إعدادات المنصة محتاجة تتفعّل") : translate("خصّص هوية المنصة")}</strong>
        <span className="leading-6">
          {migrationMissing
            ? translate("طبّق هجرة إعدادات المنصة (0024) على قاعدة البيانات علشان تقدر تغيّر الاسم واللوجو والألوان.")
            : translate("المنصة لسه بالاسم واللوجو والألوان الافتراضية. غيّرها من صفحة الإعدادات وهتتطبق على كل الأعضاء.")}
        </span>
        <Link to="/admin/settings" className="inline-flex min-h-[var(--touch)] w-fit items-center rounded-xl bg-primary px-3 text-sm font-bold text-primary-foreground shadow-sm transition-colors hover:bg-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2">{translate("افتح إعدادات المنصة")}</Link>
      </div>
      <button
        type="button"
        onClick={dismiss}
        className="grid size-11 shrink-0 place-items-center rounded-xl text-accent-foreground/80 transition-colors hover:bg-background/60 hover:text-accent-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
        aria-label={translate("إخفاء التنبيه")}
      >
        <X size={16} aria-hidden="true" />
      </button>
    </div>
  );
}
