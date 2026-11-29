import { Bell } from 'lucide-react';
import { useNotificationStore } from '../../lib/notifications';
import { BrandLogo } from '../platform/BrandLogo';
import { usePlatform } from '../platform/store';
import { translatePlural, useLocale } from '../../i18n';
import { PortalAvatarMenu } from './shell/PortalAvatarMenu';

interface PortalHeaderProps {
  onLogout: () => void;
  onRefresh?: () => void;
  isRefreshing?: boolean;
  serverUnreadCount?: number;
  memberName?: string;
}

export function PortalHeader({ onLogout, onRefresh, isRefreshing = false, serverUnreadCount = 0, memberName }: PortalHeaderProps) {
  const platform = usePlatform();
  const { t } = useLocale();
  const items = useNotificationStore((s) => s.items);
  const setDrawerOpen = useNotificationStore((s) => s.setDrawerOpen);
  const localUnread = items.filter((item) => !item.read).length;
  const unreadCount = serverUnreadCount > 0 ? serverUnreadCount : localUnread;
  const notificationLabel = unreadCount > 0
    ? translatePlural(unreadCount, {
      ar: { one: '{count} إشعار', other: '{count} إشعارات' },
      en: { one: '{count} notification', other: '{count} notifications' },
    })
    : t('الإشعارات');
  return (
    <header className="portal-header glass-nav sticky top-0 z-[var(--z-sticky)] flex min-h-[calc(var(--header-h)+env(safe-area-inset-top))] items-center gap-3 border-b border-border px-4 pt-[env(safe-area-inset-top)] sm:px-6">
      <div className="flex min-w-0 flex-1 items-center gap-2 sm:gap-3">
        <BrandLogo size={40} className="size-9 shrink-0 sm:size-10" />
        <div className="min-w-0">
          <strong className="block break-words text-sm font-extrabold leading-5 tracking-tight text-foreground sm:text-base" title={platform.platform_name}>{platform.platform_name}</strong>
          {platform.member_portal_label && <span className="eyebrow block break-words text-[11px] leading-4 sm:text-xs">{platform.member_portal_label}</span>}
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
        <button
          type="button"
          onClick={() => setDrawerOpen(true)}
          className="relative grid size-11 place-items-center rounded-full border border-border bg-card/80 text-primary transition-all hover:border-primary/40 hover:bg-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring dark:text-link"
          aria-label={notificationLabel}
        >
          <Bell size={18} aria-hidden="true" />
          {unreadCount > 0 && <span aria-hidden="true" className="absolute -end-0.5 -top-0.5 grid min-w-5 place-items-center rounded-full bg-primary px-1 font-mono text-[10px] font-bold text-white shadow-brand tabular-nums">{unreadCount > 9 ? '+9' : unreadCount}</span>}
        </button>
        <PortalAvatarMenu memberName={memberName} onLogout={onLogout} onRefresh={onRefresh} isRefreshing={isRefreshing} />
      </div>
    </header>
  );
}
