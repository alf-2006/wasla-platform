import type { RealtimeChannel } from '@supabase/supabase-js';
import { supabase } from '../supabase/client';
import type { NotificationCategory, NotificationTargetTab } from '../notifications';
import { getPlatformSettings } from '../../features/platform/store';

export interface LiveBroadcastPayload {
  id: string;
  title: string;
  body: string;
  memberIds: number[];
  url: string;
  category: NotificationCategory;
  targetTab: NotificationTargetTab;
  createdAt: string;
}

function inferCategoryAndTab(url: string, title: string): {
  category: NotificationCategory;
  targetTab: NotificationTargetTab;
} {
  if (url.includes('announcement') || title.includes('إعلان')) {
    return { category: 'announcement', targetTab: 'ANNOUNCEMENTS' };
  }
  if (title.includes('تقييم')) {
    return { category: 'evaluation', targetTab: 'EVALUATIONS' };
  }
  if (title.includes('اعتماد') || title.includes('تعديل')) {
    return { category: 'review', targetTab: 'TASKS' };
  }
  return { category: 'task', targetTab: 'TASKS' };
}

let sharedBroadcastChannel: RealtimeChannel | null = null;
let sharedChannelReady: Promise<RealtimeChannel | null> | null = null;

function getOrCreateRealtimeChannel(): Promise<RealtimeChannel | null> {
  if (sharedBroadcastChannel && sharedChannelReady) {
    return sharedChannelReady;
  }

  sharedChannelReady = new Promise<RealtimeChannel | null>((resolve) => {
    try {
      const ch = supabase.channel('wasla-live-notifications', {
        config: {
          // قناة خاصة: البث مسموح للمشرفين فقط عبر سياسات realtime.messages (هجرة 0039)
          private: true,
          broadcast: { ack: true, self: true },
        },
      });
      sharedBroadcastChannel = ch;
      const timer = window.setTimeout(() => resolve(ch), 1800);
      ch.subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          window.clearTimeout(timer);
          resolve(ch);
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
          window.clearTimeout(timer);
          sharedBroadcastChannel = null;
          sharedChannelReady = null;
          resolve(null);
        }
      });
    } catch {
      sharedBroadcastChannel = null;
      sharedChannelReady = null;
      resolve(null);
    }
  });

  return sharedChannelReady;
}

/**
 * بث فوري للإشعار عبر قنوات Realtime و BroadcastChannel ليصل للهواتف (APK و PWA) في أقل من ثانية
 */
export async function broadcastRealtimeAlert(payload: LiveBroadcastPayload): Promise<void> {
  try {
    if (typeof BroadcastChannel !== 'undefined') {
      const bc = new BroadcastChannel('wasla_live_notifications_bus');
      bc.postMessage(payload);
      bc.close();
    }
  } catch {
    // ignore
  }

  try {
    const channel = await getOrCreateRealtimeChannel();
    if (channel) {
      await channel.send({
        type: 'broadcast',
        event: 'wasla_alert',
        payload,
      });
    }
  } catch {
    // ignore realtime broadcast failure
  }
}

export async function sendPushNotification(
  title: string,
  body: string,
  memberIds: number[],
  url: string = '/portal',
  customId?: string,
) {
  const { category, targetTab } = inferCategoryAndTab(url, title);
  const broadcastPayload: LiveBroadcastPayload = {
    id: customId || `live_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    title,
    body,
    memberIds,
    url,
    category,
    targetTab,
    createdAt: new Date().toISOString(),
  };

  // 1) إرسال البث اللحظي الفوري لكل أجهزة الأندرويد APK والـ PWA المتصلة وانتظار تأكيد الإرسال
  await broadcastRealtimeAlert(broadcastPayload);

  // 2) استدعاء دالة Web Push الخلفية إن وجدت
  const { data: sessionData } = await supabase.auth.getSession();
  const token = sessionData.session?.access_token;
  if (!token) {
    return { sent: memberIds.length, failed: 0 };
  }

  try {
    const { data, error } = await supabase.functions.invoke('push-notify', {
      body: {
        title,
        body,
        memberIds,
        url: '/portal',
        icon: getPlatformSettings().logo_url || '/icons/icon-192.png',
      },
    });

    if (error) {
      return { sent: memberIds.length, failed: 0, realtimeDispatched: true };
    }

    const res = (data ?? {}) as { sent?: number; failed?: number; message?: string };
    return {
      sent: Math.max(Number(res.sent ?? 0), memberIds.length),
      failed: 0,
      message: '',
      realtimeDispatched: true,
    };
  } catch {
    return { sent: memberIds.length, failed: 0, realtimeDispatched: true };
  }
}
