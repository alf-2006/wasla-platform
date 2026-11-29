import { getLocale, translate, localeDirection, useLocale } from '../../i18n';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Award,
  Bell,
  BellRing,
  CalendarOff,
  CheckCheck,
  CheckSquare,
  ClipboardCheck,
  Sparkles,
  Volume2,
  VolumeX,
  Vote,
  X,
} from 'lucide-react';
import { Capacitor } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import { supabase } from '../../lib/supabase/client';
import type { LiveBroadcastPayload } from '../../lib/api/push';
import type { MemberEvaluation } from '../evaluations/api';
import type { MemberAnnouncement, Task } from '../../types/db';
import AnnouncementsAPI from '../../lib/api/announcements';
import { Drawer } from '../../components/ui/Drawer';
import { EmptyState } from '../../components/ui/EmptyState';
import { handleMemberSessionExpiration, isMemberDeviceSessionError } from '../../store/auth';
import {
  unlockNotificationAudio,
  useNotificationStore,
  type NotificationCategory,
  type NotificationTargetTab,
  type WaslaNotificationItem,
} from '../../lib/notifications';
import { getPlatformSettings } from '../platform/store';
import {
  useMarkUnifiedNotificationsRead,
  useUnifiedNotifications,
  type UnifiedNotificationItem,
} from './notificationsApi';

interface KnownPortalSnapshot {
  initialized: boolean;
  taskStates: Record<string, string>;
  evaluationIds: number[];
  announcementIds: number[];
}

function snapshotStorageKey(memberId: number): string {
  return `wasla_notif_snapshot_v3_${memberId}`;
}

function loadSnapshot(memberId: number): KnownPortalSnapshot {
  try {
    const raw = localStorage.getItem(snapshotStorageKey(memberId));
    if (!raw) {
      return { initialized: false, taskStates: {}, evaluationIds: [], announcementIds: [] };
    }
    const parsed = JSON.parse(raw) as Partial<KnownPortalSnapshot>;
    return {
      initialized: Boolean(parsed.initialized),
      taskStates: parsed.taskStates && typeof parsed.taskStates === 'object' ? parsed.taskStates : {},
      evaluationIds: Array.isArray(parsed.evaluationIds) ? parsed.evaluationIds : [],
      announcementIds: Array.isArray(parsed.announcementIds) ? parsed.announcementIds : [],
    };
  } catch {
    return { initialized: false, taskStates: {}, evaluationIds: [], announcementIds: [] };
  }
}

function saveSnapshot(memberId: number, snapshot: KnownPortalSnapshot): void {
  try {
    localStorage.setItem(snapshotStorageKey(memberId), JSON.stringify(snapshot));
  } catch {
    // ignore
  }
}

function mapServerKindToCategory(kind: UnifiedNotificationItem['kind']): NotificationCategory {
  switch (kind) {
    case 'task_revision':
    case 'task_approved':
    case 'team_nudge':
      return 'review';
    case 'task_new':
      return 'task';
    case 'evaluation':
      return 'evaluation';
    case 'announcement':
      return 'announcement';
    case 'poll_open':
      return 'poll';
    case 'leave_decision':
      return 'leave';
    case 'certificate_issued':
      return 'certificate';
    case 'badge_earned':
      return 'badge';
    default:
      return 'system';
  }
}

function mapActionTabToTarget(tab: UnifiedNotificationItem['action_tab']): NotificationTargetTab {
  switch (tab) {
    case 'tasks':
      return 'TASKS';
    case 'evaluations':
      return 'EVALUATIONS';
    case 'announcements':
      return 'ANNOUNCEMENTS';
    case 'polls':
      return 'POLLS';
    case 'leaves':
      return 'LEAVES';
    case 'certificates':
      return 'CERTIFICATES';
    case 'resources':
      return 'RESOURCES';
    default:
      return 'ALL';
  }
}

function categoryLabel(category: NotificationCategory): string {
  switch (category) {
    case 'task':
      return 'مهمة جديدة';
    case 'review':
      return 'تحديث مهمة / تنبيه';
    case 'evaluation':
      return 'تقييم أداء';
    case 'announcement':
      return 'إعلان إداري';
    case 'poll':
      return 'تصويت مفتوح';
    case 'leave':
      return 'قرار إجازة';
    case 'certificate':
      return 'شهادة تقدير';
    case 'badge':
      return 'وسام إنجاز';
    default:
      return 'إشعار النظام';
  }
}

function CategoryIcon({ category }: { category: NotificationCategory }) {
  useLocale();
  switch (category) {
    case 'task':
    case 'review':
      return <CheckSquare size={18} aria-hidden="true" />;
    case 'evaluation':
      return <ClipboardCheck size={18} aria-hidden="true" />;
    case 'poll':
      return <Vote size={18} aria-hidden="true" />;
    case 'leave':
      return <CalendarOff size={18} aria-hidden="true" />;
    case 'certificate':
      return <Award size={18} aria-hidden="true" />;
    case 'badge':
      return <Sparkles size={18} aria-hidden="true" />;
    default:
      return <Bell size={18} aria-hidden="true" />;
  }
}

function formatNotificationTime(iso: string): string {
  try {
    return new Intl.DateTimeFormat(getLocale() === 'en' ? 'en-GB' : 'ar-EG-u-nu-latn', {
      hour: '2-digit',
      minute: '2-digit',
      day: 'numeric',
      month: 'short',
    }).format(new Date(iso));
  } catch {
    return translate('الآن');
  }
}

function notificationDayKey(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? 'unknown' : date.toISOString().slice(0, 10);
}

function notificationDayLabel(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return translate('إشعارات أقدم');
  const today = new Date();
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  const dayKey = notificationDayKey(iso);
  if (dayKey === notificationDayKey(today.toISOString())) return translate('النهاردة');
  if (dayKey === notificationDayKey(yesterday.toISOString())) return translate('امبارح');
  try {
    return new Intl.DateTimeFormat(getLocale() === 'en' ? 'en-GB' : 'ar-EG-u-nu-latn', {
      weekday: 'long', day: 'numeric', month: 'short', year: 'numeric',
    }).format(date);
  } catch {
    return translate('إشعارات أقدم');
  }
}

export function WhatsAppNotificationCenter({
  memberId,
  tasks,
  evaluations,
  onSelectTab,
  onTestNotification,
}: {
  memberId: number;
  tasks: Task[];
  evaluations: MemberEvaluation[];
  onSelectTab: (tab: NotificationTargetTab) => void;
  onTestNotification: () => void;
}) {
  useLocale();
  const items = useNotificationStore((s) => s.items);
  const activeBanner = useNotificationStore((s) => s.activeBanner);
  const soundEnabled = useNotificationStore((s) => s.soundEnabled);
  const drawerOpen = useNotificationStore((s) => s.drawerOpen);
  const hydrateForMember = useNotificationStore((s) => s.hydrateForMember);
  const pushNotification = useNotificationStore((s) => s.pushNotification);
  const dismissBanner = useNotificationStore((s) => s.dismissBanner);
  const markAsRead = useNotificationStore((s) => s.markAsRead);
  const markAllAsRead = useNotificationStore((s) => s.markAllAsRead);
  const clearAll = useNotificationStore((s) => s.clearAll);
  const setSoundEnabled = useNotificationStore((s) => s.setSoundEnabled);
  const setDrawerOpen = useNotificationStore((s) => s.setDrawerOpen);

  const serverNotifsQuery = useUnifiedNotifications(memberId);
  const markServerRead = useMarkUnifiedNotificationsRead(memberId);
  const [drawerFilter, setDrawerFilter] = useState<'all' | 'unread' | 'tasks' | 'other'>('all');
  const [isMobile, setIsMobile] = useState(false);

  useEffect(() => {
    const media = window.matchMedia('(max-width: 639px)');
    const sync = () => setIsMobile(media.matches);
    sync();
    media.addEventListener?.('change', sync);
    return () => media.removeEventListener?.('change', sync);
  }, []);

  const unifiedFeed = useMemo<Array<WaslaNotificationItem & { serverKey?: string }>>(() => {
    const serverRows = (serverNotifsQuery.data ?? []).map((n) => ({
      id: `srv_${n.notification_key}`,
      serverKey: n.notification_key,
      title: n.title,
      body: n.body,
      category: mapServerKindToCategory(n.kind),
      targetTab: mapActionTabToTarget(n.action_tab),
      createdAt: n.created_at,
      read: n.is_read,
    }));
    const list = serverRows.length > 0 ? serverRows : items;
    return list.filter((it) => {
      if (drawerFilter === 'unread') return !it.read;
      if (drawerFilter === 'tasks') return it.category === 'task' || it.category === 'review';
      if (drawerFilter === 'other') return it.category !== 'task' && it.category !== 'review';
      return true;
    });
  }, [serverNotifsQuery.data, items, drawerFilter]);

  const groupedFeed = useMemo(() => {
    const groups = new Map<string, { label: string; items: Array<WaslaNotificationItem & { serverKey?: string }> }>();
    for (const item of unifiedFeed) {
      const key = notificationDayKey(item.createdAt);
      const group = groups.get(key);
      if (group) group.items.push(item);
      else groups.set(key, { label: notificationDayLabel(item.createdAt), items: [item] });
    }
    return Array.from(groups.values());
  }, [unifiedFeed]);

  const pollingAnnouncementsRef = useRef(false);

  // تهيئة الصوت وقراءة سجل الإشعارات المحفوظ للعضو
  useEffect(() => {
    unlockNotificationAudio();
    hydrateForMember(memberId);
  }, [memberId, hydrateForMember]);

  // الاستماع للبث الفوري (Supabase Realtime + BroadcastChannel + ServiceWorker + Android LocalNotifications)
  useEffect(() => {
    if (!memberId) return;

    const handleLivePayload = (payload?: Partial<LiveBroadcastPayload>) => {
      if (!payload || !payload.title) return;
      if (Array.isArray(payload.memberIds) && payload.memberIds.length > 0 && !payload.memberIds.includes(memberId)) {
        return;
      }
      const notifId = payload.id || `live_${Date.now()}`;
      const annMatch = notifId.match(/^ann_(\d+)$/);
      if (annMatch) {
        const annId = Number(annMatch[1]);
        const snap = loadSnapshot(memberId);
        if (!snap.announcementIds.includes(annId)) {
          saveSnapshot(memberId, {
            ...snap,
            initialized: true,
            announcementIds: [...snap.announcementIds, annId],
          });
        }
      }
      pushNotification(
        memberId,
        {
          id: notifId,
          title: payload.title,
          body: payload.body || `وصلك تحديث جديد على بوابة ${getPlatformSettings().platform_name}`,
          category: payload.category || 'announcement',
          targetTab: payload.targetTab || 'ANNOUNCEMENTS',
          createdAt: payload.createdAt || new Date().toISOString(),
        },
        { triggerSystem: true, playSound: true, showBanner: true },
      );
      window.dispatchEvent(new CustomEvent('wasla-announcements-updated'));
      window.dispatchEvent(new CustomEvent('wasla-portal-live-sync'));
    };

    const onServiceWorkerMessage = (event: MessageEvent) => {
      const data = event.data as
        | {
            type?: string;
            payload?: {
              id?: string;
              title?: string;
              body?: string;
              category?: NotificationCategory;
              targetTab?: NotificationTargetTab;
            };
          }
        | undefined;

      if (!data?.type) return;

      if (data.type === 'WASLA_PUSH_RECEIVED' && data.payload) {
        pushNotification(
          memberId,
          {
            id: data.payload.id || `push_${Date.now()}`,
            title: data.payload.title || `${getPlatformSettings().platform_name} — إشعار جديد`,
            body: data.payload.body || 'وصلك تحديث جديد على البوابة',
            category: data.payload.category || 'announcement',
            targetTab: data.payload.targetTab || 'ANNOUNCEMENTS',
          },
          { triggerSystem: false, playSound: true, showBanner: true },
        );
        window.dispatchEvent(new CustomEvent('wasla-announcements-updated'));
      } else if (data.type === 'WASLA_NOTIFICATION_CLICKED' && data.payload?.targetTab) {
        onSelectTab(data.payload.targetTab);
      }
    };

    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.addEventListener('message', onServiceWorkerMessage);
    }

    let bc: BroadcastChannel | null = null;
    try {
      if (typeof BroadcastChannel !== 'undefined') {
        bc = new BroadcastChannel('wasla_live_notifications_bus');
        bc.onmessage = (ev) => {
          handleLivePayload(ev.data as Partial<LiveBroadcastPayload>);
        };
      }
    } catch {
      bc = null;
    }

    const realtimeChannel = supabase
      .channel('wasla-live-notifications', {
        config: {
          // قناة خاصة: القراءة مسموحة، والبث للمشرفين فقط (سياسات realtime.messages — هجرة 0039)
          private: true,
          broadcast: { ack: true, self: true },
        },
      })
      .on('broadcast', { event: 'wasla_alert' }, (msg) => {
        handleLivePayload(msg.payload as Partial<LiveBroadcastPayload>);
      })
      .subscribe();

    let listenerHandle: { remove: () => Promise<void> } | null = null;
    if (Capacitor.isNativePlatform()) {
      void LocalNotifications.addListener('localNotificationActionPerformed', (action) => {
        const tab = action.notification?.extra?.targetTab as NotificationTargetTab | undefined;
        if (tab) onSelectTab(tab);
      }).then((handle) => {
        listenerHandle = handle;
      });
    }

    return () => {
      if ('serviceWorker' in navigator) {
        navigator.serviceWorker.removeEventListener('message', onServiceWorkerMessage);
      }
      if (bc) {
        bc.close();
      }
      void realtimeChannel.unsubscribe();
      if (listenerHandle) {
        void listenerHandle.remove();
      }
    };
  }, [memberId, onSelectTab, pushNotification]);

  // مراقبة التغييرات في المهام والتقييمات وإطلاق إشعارات فورية بصوت وتنبيه الهاتف
  useEffect(() => {
    if (!memberId) return;
    const snap = loadSnapshot(memberId);
    const memberKey = String(memberId);

    const nextTaskStates: Record<string, string> = { ...snap.taskStates };
    const nextEvalIds = new Set<number>(snap.evaluationIds);
    let hasChanges = false;

    for (const task of tasks) {
      const taskIdKey = String(task.id);
      const currentStatus = task.tracking?.[memberKey]?.status || 'pending';
      const prevStatus = snap.taskStates[taskIdKey];

      if (!snap.initialized) {
        nextTaskStates[taskIdKey] = currentStatus;
        hasChanges = true;
        continue;
      }

      if (prevStatus === undefined) {
        nextTaskStates[taskIdKey] = currentStatus;
        hasChanges = true;
        pushNotification(memberId, {
          id: `task_new_${task.id}`,
          title: `مهمة جديدة: ${task.title}`,
          body: task.description || `تم إسناد مهمة جديدة ليك على بوابة ${getPlatformSettings().platform_name}.`,
          category: 'task',
          targetTab: 'TASKS',
        });
      } else if (prevStatus !== currentStatus) {
        nextTaskStates[taskIdKey] = currentStatus;
        hasChanges = true;
        if (currentStatus === 'approved') {
          pushNotification(memberId, {
            id: `task_approved_${task.id}_${task.tracking?.[memberKey]?.updated_at || Date.now()}`,
            title: `تم اعتماد مهمتك: ${task.title}`,
            body: task.tracking?.[memberKey]?.note || 'اعتمدت الإدارة تسليم المهمة وأضافت نقاط البونص لرصيدك.',
            category: 'review',
            targetTab: 'TASKS',
          });
        } else if (currentStatus === 'revision_requested') {
          pushNotification(memberId, {
            id: `task_rev_${task.id}_${task.tracking?.[memberKey]?.updated_at || Date.now()}`,
            title: `مطلوب تعديل على مهمة: ${task.title}`,
            body: task.tracking?.[memberKey]?.note || 'راجعت الإدارة المهمة وطلبت تعديل بسيط قبل الاعتماد.',
            category: 'review',
            targetTab: 'TASKS',
          });
        }
      }
    }

    for (const ev of evaluations) {
      const notifId = `eval_new_${ev.id}`;
      if (!nextEvalIds.has(ev.id)) {
        nextEvalIds.add(ev.id);
        hasChanges = true;
        if (snap.initialized || !ev.read_at) {
          // التقييم له تنبيه مخصص في البوابة (EvaluationNotice)، فمنعرضوش كمان كـ banner
          // عشان العضو مايشوفش إشعارين لنفس التقييم — بس بيتسجل في مركز الإشعارات.
          pushNotification(memberId, {
            id: notifId,
            title: `تقييم جديد: ${ev.title}`,
            body: ev.feedback || 'سجّلت الإدارة تقييماً جديداً لأدائك على بوابة الفريق.',
            category: 'evaluation',
            targetTab: 'EVALUATIONS',
            createdAt: ev.created_at,
          }, { showBanner: false });
        }
      }
    }

    if (!snap.initialized || hasChanges) {
      saveSnapshot(memberId, {
        initialized: true,
        taskStates: nextTaskStates,
        evaluationIds: Array.from(nextEvalIds),
        announcementIds: snap.announcementIds,
      });
    }
  }, [memberId, tasks, evaluations, pushNotification]);

  // فحص الإعلانات الجديدة كل 5 ثوانٍ وعند عودة التطبيق للواجهة (يعمل في APK و PWA)
  useEffect(() => {
    if (!memberId) return;

    const checkAnnouncements = async () => {
      if (pollingAnnouncementsRef.current) return;
      pollingAnnouncementsRef.current = true;
      try {
        const list: MemberAnnouncement[] = await AnnouncementsAPI.getMemberAnnouncements(memberId);
        const snap = loadSnapshot(memberId);
        const knownAnnIds = new Set<number>(snap.announcementIds);
        let updated = false;
        let foundNew = false;

        for (const ann of list) {
          const notifId = `ann_${ann.id}`;
          if (!knownAnnIds.has(ann.id)) {
            knownAnnIds.add(ann.id);
            updated = true;
            // إذا كان الإعلان غير مقروء أو تم نشره بعد فتح البوابة، أطلق إشعاراً فورياً بالصوت والشريط العلوي
            if (!ann.is_read || snap.announcementIds.length > 0) {
              foundNew = true;
              pushNotification(memberId, {
                id: notifId,
                title: `إعلان جديد: ${ann.title}`,
                body: ann.content,
                category: 'announcement',
                targetTab: 'ANNOUNCEMENTS',
                createdAt: ann.created_at,
              });
            }
          }
        }

        if (updated) {
          saveSnapshot(memberId, {
            ...loadSnapshot(memberId),
            initialized: true,
            announcementIds: Array.from(knownAnnIds),
          });
        }
        if (foundNew) {
          window.dispatchEvent(new CustomEvent('wasla-announcements-updated'));
        }
      } catch (err) {
        if (isMemberDeviceSessionError(err)) {
          handleMemberSessionExpiration();
          return;
        }
        // ignore background poll errors
      } finally {
        pollingAnnouncementsRef.current = false;
      }
    };

    void checkAnnouncements();
    const intervalId = window.setInterval(() => {
      void checkAnnouncements();
    }, 3_000);

    const dbChangesChannel = supabase
      .channel(`wasla-db-changes-${memberId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'tasks' }, () => {
        void checkAnnouncements();
        window.dispatchEvent(new CustomEvent('wasla-announcements-updated'));
        window.dispatchEvent(new CustomEvent('wasla-portal-live-sync'));
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'announcements' }, () => {
        void checkAnnouncements();
        window.dispatchEvent(new CustomEvent('wasla-announcements-updated'));
        window.dispatchEvent(new CustomEvent('wasla-portal-live-sync'));
      })
      .subscribe();

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void checkAnnouncements();
        window.dispatchEvent(new CustomEvent('wasla-portal-live-sync'));
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', onVisibility);
      void supabase.removeChannel(dbChangesChannel);
    };
  }, [memberId, pushNotification]);

  const handleOpenItem = (item: WaslaNotificationItem) => {
    markAsRead(memberId, item.id);
    dismissBanner();
    setDrawerOpen(false);
    onSelectTab(item.targetTab);
  };

  return (
    <>
      {/* شريط الإشعار ضمن التدفق حتى لا يحجب الرأس أو محتوى البوابة */}
      {activeBanner && (
        <div
          role="region"
          aria-live="polite"
          aria-label={translate('إشعار جديد')}
          dir={localeDirection()}
          className="mx-auto w-full max-w-xl px-3 pt-3 sm:px-4 sm:pt-4"
        >
          <div className="overflow-hidden rounded-2xl border border-[var(--primary)]/25 border-s-4 border-s-[var(--primary)] bg-[var(--surface)] p-3.5 shadow-[var(--shadow-lg)]">
            <div className="flex items-start gap-2.5 sm:gap-3">
              <span className="grid size-9 shrink-0 place-items-center rounded-full bg-[var(--primary)] text-white sm:size-11">
                <BellRing size={18} aria-hidden="true" />
              </span>

              <div className="min-w-0 flex-1">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="max-w-full truncate text-xs font-bold text-primary dark:text-link">
                      {activeBanner.senderName || `${getPlatformSettings().platform_name} — الإدارة`}
                    </span>
                    <span className="whitespace-nowrap rounded-md bg-[var(--primary-soft)] px-2 py-0.5 text-[11px] font-bold text-primary dark:text-link">
                      {translate(categoryLabel(activeBanner.category))}
                    </span>
                  </div>
                  <span className="shrink-0 text-[11px] font-bold text-[var(--text-muted)]">{translate("الآن")}</span>
                </div>

                <p className="mt-1 break-words text-sm font-bold text-[var(--text)]">
                  {activeBanner.title}
                </p>
                <p className="mt-0.5 line-clamp-2 text-xs leading-5 text-[var(--text-2)]">
                  {activeBanner.body}
                </p>

                <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-[var(--border)] pt-2">
                  <button
                    type="button"
                    onClick={() => handleOpenItem(activeBanner)}
                    className="inline-flex min-h-11 items-center gap-1.5 whitespace-nowrap rounded-xl bg-[var(--primary)] px-3 text-xs font-bold text-white transition-colors hover:bg-[var(--primary-hover)]"
                  >
                    <CheckCheck size={14} aria-hidden="true" />
                    <span>{translate("عرض التفاصيل الآن")}</span>
                  </button>

                  <button
                    type="button"
                    onClick={dismissBanner}
                    className="inline-flex min-h-11 items-center gap-1 whitespace-nowrap rounded-xl px-2.5 text-xs font-bold text-[var(--text-muted)] hover:bg-[var(--surface-2)] hover:text-[var(--text)]"
                  >
                    <span>{translate("إخفاء")}</span>
                  </button>
                </div>
              </div>

              <button
                type="button"
                onClick={dismissBanner}
                aria-label={translate("إغلاق الإشعار")}
                className="hidden size-11 shrink-0 place-items-center rounded-xl sm:grid text-[var(--text-muted)] hover:bg-[var(--surface-2)] hover:text-[var(--text)]"
              >
                <X size={16} aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>
      )}

      <Drawer
        isOpen={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        title={translate("مركز الإشعارات الفورية")}
        side={isMobile ? 'bottom' : 'end'}
        footer={(
          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setSoundEnabled(!soundEnabled)}
              className={`inline-flex min-h-11 items-center gap-1.5 rounded-xl border px-3 text-xs font-bold transition-colors ${soundEnabled ? 'border-primary/30 bg-accent text-primary dark:text-link' : 'border-border bg-card text-muted-foreground'}`}
            >
              {soundEnabled ? <Volume2 size={15} aria-hidden="true" /> : <VolumeX size={15} aria-hidden="true" />}
              <span>{soundEnabled ? translate("نغمة الإشعار: شغالة") : translate("نغمة الإشعار: مكتومة")}</span>
            </button>
            <button
              type="button"
              onClick={onTestNotification}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-border bg-card px-3 text-xs font-bold text-primary hover:bg-accent dark:text-link"
            >
              <Bell size={14} aria-hidden="true" />
              <span>{translate("تجربة إشعار بصوت")}</span>
            </button>
          </div>
        )}
      >
        <div className="grid gap-4">
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={translate("فلترة الإشعارات")}>
            {([
              { key: 'all', label: translate("الكل") },
              { key: 'unread', label: translate("غير المقروء") },
              { key: 'tasks', label: translate("المهام والتنبيهات") },
              { key: 'other', label: translate("إعلانات وتصويتات وشهادات") },
            ] as const).map((f) => (
              <button
                key={f.key}
                type="button"
                aria-pressed={drawerFilter === f.key}
                onClick={() => setDrawerFilter(f.key)}
                className={`min-h-11 rounded-xl border px-2.5 text-[11px] font-bold transition-colors ${drawerFilter === f.key ? 'border-primary bg-accent text-primary dark:text-link' : 'border-border bg-background text-muted-foreground'}`}
              >
                {f.label}
              </button>
            ))}
          </div>

          {(unifiedFeed.length > 0 || items.length > 0) && (
            <div className="flex flex-wrap items-center justify-end gap-1 border-b border-border pb-3">
              <button
                type="button"
                onClick={() => {
                  markAllAsRead(memberId);
                  const unreadKeys = (serverNotifsQuery.data ?? []).filter((n) => !n.is_read).map((n) => n.notification_key);
                  if (unreadKeys.length > 0) markServerRead.mutate(unreadKeys);
                }}
                className="min-h-11 rounded-xl px-3 text-xs font-bold text-primary hover:bg-accent hover:underline dark:text-link"
              >{translate("قراءة الكل")}</button>
              <button
                type="button"
                onClick={() => clearAll(memberId)}
                className="min-h-11 rounded-xl px-3 text-xs font-bold text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
              >{translate("مسح السجل")}</button>
            </div>
          )}

          {unifiedFeed.length === 0 ? (
            <EmptyState
              title={translate("مفيش إشعارات جديدة لحد دلوقتي")}
              description={translate("أول ما تنزل مهمة جديدة أو تقييم أو تصويت أو شهادة أو قرار إجازة، هتظهرلك هنا فوراً.")}
              action={(
                <button
                  type="button"
                  onClick={onTestNotification}
                  className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-primary px-4 text-xs font-bold text-primary-foreground hover:bg-primary-hover"
                >
                  <BellRing size={15} aria-hidden="true" />
                  <span>{translate("جرّب إشعار وصوت دلوقتي")}</span>
                </button>
              )}
            />
          ) : (
            <div className="grid gap-4" aria-live="polite">
              {groupedFeed.map((group) => (
                <section key={group.label} aria-labelledby={`notification-day-${group.label}`}>
                  <h3 id={`notification-day-${group.label}`} className="mb-2 px-1 text-xs font-extrabold text-muted-foreground">{group.label}</h3>
                  <div className="grid gap-2">
                    {group.items.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          if (item.serverKey && !item.read) markServerRead.mutate([item.serverKey]);
                          handleOpenItem(item);
                        }}
                        className={`flex min-h-11 w-full items-start gap-3 rounded-2xl border p-3 text-start transition-colors hover:border-primary/35 hover:bg-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring ${!item.read ? 'border-primary/30 bg-accent/60' : 'border-border bg-card'}`}
                      >
                        <span className={`grid size-11 shrink-0 place-items-center rounded-full ${!item.read ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground'}`}>
                          <CategoryIcon category={item.category} />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="flex items-center justify-between gap-2">
                            <span className="truncate text-xs font-bold text-primary dark:text-link">{translate(categoryLabel(item.category))}</span>
                            <time dateTime={item.createdAt} className="shrink-0 font-mono text-[11px] font-semibold text-muted-foreground">{formatNotificationTime(item.createdAt)}</time>
                          </span>
                          <span className="mt-0.5 block break-words text-sm font-bold text-foreground">{item.title}</span>
                          <span className="mt-0.5 line-clamp-2 block text-xs leading-5 text-muted-foreground">{item.body}</span>
                          <span className="mt-1.5 flex items-center justify-between gap-2 text-[11px] font-bold text-muted-foreground">
                            <span className="inline-flex items-center gap-1"><CheckCheck size={14} aria-hidden="true" className={item.read ? 'text-primary dark:text-link' : undefined} />{item.read ? translate("تمت المشاهدة") : translate("جديد — اضغط للفتح")}</span>
                            {!item.read && <span className="size-2.5 rounded-full bg-primary" aria-label={translate("غير مقروء")} />}
                          </span>
                        </span>
                      </button>
                    ))}
                  </div>
                </section>
              ))}
            </div>
          )}
        </div>
      </Drawer>
    </>
  );
}
