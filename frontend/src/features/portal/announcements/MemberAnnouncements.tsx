import { getLocale, translate, translatePlural, localeDirection, useLocale } from '../../../i18n';
import { useState, useEffect } from 'react';
import { Bell, Check, CheckCheck, EyeOff, Clock, AlertTriangle, Info } from 'lucide-react';
import AnnouncementsAPI from '../../../lib/api/announcements';
import type { MemberAnnouncement } from '../../../types/db';
import { Card } from '../../../components/ui/Card';
import { Button } from '../../../components/ui/Button';
import { Badge } from '../../../components/ui/Badge';
import { ErrorState } from '../../../components/ui/ErrorState';
import { EmptyState } from '../../../components/ui/EmptyState';
import { CardSkeletons } from '../../../components/ui/Skeleton';
import { toast } from '../../../store/toast';
import { handleMemberSessionExpiration, isMemberDeviceSessionError } from '../../../store/auth';

interface MemberAnnouncementsProps {
  memberId: number;
}

export default function MemberAnnouncements({ memberId }: MemberAnnouncementsProps) {
  useLocale();
  const [announcements, setAnnouncements] = useState<MemberAnnouncement[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionsLoading, setActionsLoading] = useState<Set<number>>(new Set());
  const [expandedIds, setExpandedIds] = useState<Set<number>>(new Set());

  const loadAnnouncements = async (silent = false) => {
    try {
      if (!silent) setLoading(true);
      setError(null);
      const data = await AnnouncementsAPI.getMemberAnnouncements(memberId);
      setAnnouncements(data);
      for (const ann of data) {
        void AnnouncementsAPI.markAnnouncementViewed(ann.id, memberId).catch(() => {});
      }
    } catch (err) {
      if (isMemberDeviceSessionError(err)) {
        handleMemberSessionExpiration();
        return;
      }
      if (!silent) {
        setError(err instanceof Error ? err.message : translate("حصلت مشكلة وإحنا بنحمّل الإعلانات"));
      }
    } finally {
      if (!silent) setLoading(false);
    }
  };

  useEffect(() => {
    if (!memberId) return;
    void loadAnnouncements(false);
    const onUpdated = () => {
      void loadAnnouncements(true);
    };
    const onManualRefresh = () => {
      void loadAnnouncements(false);
    };
    const intervalId = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
      void loadAnnouncements(true);
    }, 15_000);
    window.addEventListener('wasla-announcements-updated', onUpdated);
    window.addEventListener('wasla-portal-refresh', onManualRefresh);
    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener('wasla-announcements-updated', onUpdated);
      window.removeEventListener('wasla-portal-refresh', onManualRefresh);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [memberId]);

  const handleMarkAsRead = async (announcementId: number) => {
    if (actionsLoading.has(announcementId)) return;

    try {
      setActionsLoading(prev => new Set([...prev, announcementId]));

      const success = await AnnouncementsAPI.markAnnouncementRead(announcementId, memberId);
      if (success) {
        setAnnouncements(prev =>
          prev.map(ann =>
            ann.id === announcementId
              ? { ...ann, is_read: true }
              : ann
          )
        );
        toast.success(translate("الإعلان اتعلّم كمقروء."));
      }
    } catch (err) {
      if (isMemberDeviceSessionError(err)) {
        handleMemberSessionExpiration();
        return;
      }
      toast.error(err instanceof Error ? err.message : translate("معرفناش نعلّم الإعلان كمقروء."));
    } finally {
      setActionsLoading(prev => {
        const newSet = new Set(prev);
        newSet.delete(announcementId);
        return newSet;
      });
    }
  };

  const handleDismiss = async (announcementId: number) => {
    if (actionsLoading.has(announcementId)) return;

    try {
      setActionsLoading(prev => new Set([...prev, announcementId]));

      const success = await AnnouncementsAPI.dismissAnnouncement(announcementId, memberId);
      if (success) {
        setAnnouncements(prev =>
          prev.filter(ann => ann.id !== announcementId)
        );
        toast.success(translate("الإعلان اتخفى."));
      }
    } catch (err) {
      if (isMemberDeviceSessionError(err)) {
        handleMemberSessionExpiration();
        return;
      }
      toast.error(err instanceof Error ? err.message : translate("معرفناش نخفي الإعلان."));
    } finally {
      setActionsLoading(prev => {
        const newSet = new Set(prev);
        newSet.delete(announcementId);
        return newSet;
      });
    }
  };

  const getPriorityIcon = (priority: string) => {
    switch (priority) {
      case 'urgent':
        return <AlertTriangle className="text-red-600 dark:text-red-400" size={18} aria-hidden="true" />;
      case 'high':
        return <AlertTriangle className="text-amber-600 dark:text-amber-400" size={18} aria-hidden="true" />;
      case 'normal':
        return <Info className="text-primary dark:text-link" size={18} aria-hidden="true" />;
      case 'low':
        return <Clock className="text-muted-foreground" size={18} aria-hidden="true" />;
      default:
        return <Bell className="text-primary dark:text-link" size={18} aria-hidden="true" />;
    }
  };

  const getPriorityVariant = (priority: string): 'neutral' | 'info' | 'warning' | 'danger' => {
    if (priority === 'urgent') return 'danger';
    if (priority === 'high') return 'warning';
    if (priority === 'normal') return 'info';
    return 'neutral';
  };

  const formatDate = (dateString: string) => {
    return new Intl.DateTimeFormat(getLocale() === 'en' ? 'en-GB' : 'ar-EG-u-nu-latn', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    }).format(new Date(dateString));
  };

  const unreadCount = announcements.filter(ann => !ann.is_read).length;

  const extractAttachments = (content: string): string[] => {
    const urls = content.match(/https?:\/\/[^\s<]+/g) ?? [];
    return Array.from(new Set(urls.map((url) => url.replace(/[),.;،؟]+$/g, ''))));
  };

  if (loading) {
    return (
      <div dir={localeDirection()} aria-label={translate("بنحمّل الإعلانات")}>
        <CardSkeletons count={2} />
      </div>
    );
  }

  if (error) {
    return (
      <div dir={localeDirection()}>
        <ErrorState message={error} onRetry={() => { void loadAnnouncements(false); }} />
      </div>
    );
  }

  return (
    <section className="grid gap-3" dir={localeDirection()} aria-labelledby="member-announcements-title">
      {/* Header */}
      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <span className="grid size-10 shrink-0 place-items-center rounded-xl border border-primary/25 bg-accent text-primary dark:text-link">
            <Bell size={20} aria-hidden="true" />
          </span>
          <h2 id="member-announcements-title" className="text-lg font-extrabold text-foreground">{translate("الإعلانات")}</h2>
          {unreadCount > 0 && (
            <Badge variant="danger">
              {translatePlural(unreadCount, {
                ar: { one: 'إعلان جديد', other: '{count} إعلانات جديدة' },
                en: { one: 'One new announcement', other: '{count} new announcements' },
              })}
            </Badge>
          )}
        </div>

        {announcements.length > 0 && (
          <p className="shrink-0 font-mono text-sm text-muted-foreground">
            {translatePlural(announcements.length, {
              ar: { one: 'إعلان واحد', two: 'إعلانين', few: '{count} إعلانات', many: '{count} إعلان', other: '{count} إعلان' },
              en: { one: 'One announcement', other: '{count} announcements' },
            })}
          </p>
        )}
      </div>

      {announcements.length === 0 ? (
        <EmptyState title={translate("مفيش إعلانات")} description={translate("هتظهر هنا الإعلانات الجديدة من الإدارة.")} />
      ) : (
        <div className="grid gap-3">
          {announcements.map((announcement) => (
            <Card
              key={announcement.id}
              className={`grid gap-3 p-4 transition-colors sm:p-5 ${
                !announcement.is_read
                  ? 'border-s-4 border-s-primary bg-accent/80'
                  : ''
              }`}
            >
                {/* Header with title and priority */}
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
                    {getPriorityIcon(announcement.priority)}
                    <h3 className="font-bold text-foreground">
                      {announcement.title}
                    </h3>
                    <Badge variant={getPriorityVariant(announcement.priority)}>
                      {AnnouncementsAPI.getPriorityLabel(announcement.priority)}
                    </Badge>
                    {!announcement.is_read && (
                      <Badge variant="info">{translate("جديد")}</Badge>
                    )}
                  </div>

                  <time className="shrink-0 font-mono text-xs text-muted-foreground">
                    {formatDate(announcement.created_at)}
                  </time>
                </div>

                {/* Content */}
                <p className={`text-sm leading-6 ${
                  !announcement.is_read ? 'font-semibold text-[var(--text)]' : 'text-[var(--text-2)]'
                } ${expandedIds.has(announcement.id) ? '' : 'line-clamp-3'}`}>
                  {announcement.content}
                </p>

                {(announcement.content.length > 220 || extractAttachments(announcement.content).length > 0) && (
                  <div className="grid gap-2">
                    {announcement.content.length > 220 && (
                      <button
                        type="button"
                        onClick={() => setExpandedIds((prev) => {
                          const next = new Set(prev);
                          if (next.has(announcement.id)) next.delete(announcement.id);
                          else next.add(announcement.id);
                          return next;
                        })}
                        className="min-h-11 justify-self-start rounded-xl px-2 text-sm font-bold text-primary underline-offset-4 hover:bg-accent hover:underline dark:text-link"
                        aria-expanded={expandedIds.has(announcement.id)}
                      >
                        {expandedIds.has(announcement.id) ? translate('اقرا أقل') : translate('اقرا أكتر')}
                      </button>
                    )}
                    {extractAttachments(announcement.content).length > 0 && (
                      <div className="grid gap-2 rounded-xl border border-border bg-muted/40 p-3" aria-label={translate('مرفقات الإعلان')}>
                        <p className="text-xs font-extrabold text-foreground">{translate('مرفقات الإعلان')}</p>
                        {extractAttachments(announcement.content).map((url) => (
                          <a
                            key={url}
                            href={url}
                            target="_blank"
                            rel="noreferrer"
                            className="min-h-11 min-w-0 truncate rounded-lg px-2 py-2 text-sm font-bold text-primary underline underline-offset-4 hover:bg-accent dark:text-link"
                          >
                            {translate('فتح المرفق')}: {url}
                          </a>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* Actions */}
                <div className="flex items-center justify-between gap-2 border-t border-[var(--border)] pt-3">
                  <div>
                    {!announcement.is_read ? (
                      <Button
                        variant="secondary"
                        onClick={() => handleMarkAsRead(announcement.id)}
                        isLoading={actionsLoading.has(announcement.id)}
                        loadingText={translate("بنحمّل...")}
                        icon={<Check size={16} aria-hidden="true" />}
                      >{translate("علّم كمقروء")}</Button>
                    ) : (
                      <span className="flex min-h-11 items-center gap-1.5 text-sm font-bold text-emerald-700 dark:text-emerald-400">
                        <CheckCheck size={16} aria-hidden="true" />{translate("اتقرا")}</span>
                    )}
                  </div>

                  <Button
                    variant="ghost"
                    onClick={() => handleDismiss(announcement.id)}
                    isLoading={actionsLoading.has(announcement.id)}
                    loadingText={translate("بنخفي...")}
                    icon={<EyeOff size={16} aria-hidden="true" />}
                    aria-label={translate("خبّي إعلان {p0}", {p0: (announcement.title)})}
                  >{translate("خبّي")}</Button>
                </div>
            </Card>
          ))}
        </div>
      )}
    </section>
  );
}
