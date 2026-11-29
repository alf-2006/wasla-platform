// =====================================================
// تنظيف حالة العميل عند الخروج + مزامنة الخروج بين التبويبات
//
// المشكلة: كان الخروج يسجّل خروج من Supabase فقط، فيفضل في المتصفح:
//  - كاش TanStack Query (بيانات الأعضاء/المهام/الإعلانات) — يظهر لو
//    سجّل حساب تاني على نفس الجهاز.
//  - مفاتيح localStorage فيها بيانات شخصية:
//    wasla_notifications_* / wasla_ann_receipts_* / wasla_member_session /
//    wasla_device_token.
// وكانت بوابة العضو لا تتزامن بين التبويبات: تسجيل الخروج في تبويب
// يترك التبويب الآخر داخل الجلسة.
// =====================================================
// ملاحظة: الملف ده مقصود إنه مستقل عن store/auth (اللي بيستورد منه الاتجاه التاني)
const MEMBER_STORAGE_PREFIXES = [
  'wasla_notifications_',
  'wasla_ann_receipts_',
  'wasla_member_session',
  'wasla_device_token',
];

export type LogoutScope = 'admin' | 'member';

const AUTH_CHANNEL_NAME = 'wasla-auth-sync';

/** حذف كل مفاتيح حالة العضو من localStorage و sessionStorage */
export function purgeSensitiveClientStorage(): void {
  for (const storage of [safeStorage('local'), safeStorage('session')]) {
    if (!storage) continue;
    try {
      const keys: string[] = [];
      for (let i = 0; i < storage.length; i += 1) {
        const key = storage.key(i);
        if (key && MEMBER_STORAGE_PREFIXES.some((prefix) => key.startsWith(prefix))) {
          keys.push(key);
        }
      }
      for (const key of keys) storage.removeItem(key);
    } catch {
      // التخزين ممكن يكون معطّل (وضع خاص) — مفيش حاجة نعملها
    }
  }
}

function safeStorage(kind: 'local' | 'session'): Storage | null {
  try {
    return kind === 'local' ? window.localStorage : window.sessionStorage;
  } catch {
    return null;
  }
}

let channel: BroadcastChannel | null = null;

function getChannel(): BroadcastChannel | null {
  if (typeof window === 'undefined' || typeof BroadcastChannel === 'undefined') return null;
  if (!channel) {
    try {
      channel = new BroadcastChannel(AUTH_CHANNEL_NAME);
    } catch {
      channel = null;
    }
  }
  return channel;
}

/** إبلاغ التبويبات التانية إن المستخدم خرج — بدون أي بيانات شخصية */
export function broadcastLogout(scope: LogoutScope): void {
  const ch = getChannel();
  try {
    ch?.postMessage({ type: 'wasla:logout', scope });
  } catch {
    // ignore
  }
}

/**
 * الاستماع لخروج التبويبات التانية.
 * onRemoteLogout بتتنفذ مرة واحدة لكل رسالة، بدون إعادة بث (منعاً للوب).
 */
export function listenForRemoteLogout(
  onRemoteLogout: (scope: LogoutScope) => void
): () => void {
  const ch = getChannel();
  if (!ch) return () => {};
  const handler = (event: MessageEvent) => {
    const data = event.data as { type?: string; scope?: LogoutScope } | null;
    if (!data || data.type !== 'wasla:logout') return;
    const scope: LogoutScope = data.scope === 'admin' ? 'admin' : 'member';
    onRemoteLogout(scope);
  };
  ch.addEventListener('message', handler);
  return () => ch.removeEventListener('message', handler);
}
