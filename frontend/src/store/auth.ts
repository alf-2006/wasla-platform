// =====================================================
// مخزن الجلسة — مصدر واحد للحقيقة: supabase.auth
//
// سابقاً كانت الجلسة تُحفظ في مفتاح localStorage خاص (wasla_admin_session)
// بالتوازي مع تخزين supabase-js نفسه، فكان النسختان تنفصلان بعد أول
// تجديد Token — هنا نعتمد supabase.auth كمصدر وحيد ونرصد أحداثه.
//
// بوابة الأعضاء تبقى جلسة عميل (passwordless) كما في المخطط §8.1 —
// ترقيتها لـ Magic Link مدرجة في المرحلة 3 (Post-MVP).
// =====================================================
import { create } from 'zustand';
import type { Session, User } from '@supabase/supabase-js';
import type { Member } from '../types/db';
import { supabase } from '../lib/supabase/client';
import { toast } from './toast';
import { broadcastLogout, purgeSensitiveClientStorage } from '../lib/auth/clientStorage';
import {
  createSessionExpirationManager,
  isMemberDeviceSessionError,
  type QueryClientLike,
} from '../lib/auth/sessionExpiration';

interface AuthState {
  // Admin State
  user: User | null;
  session: Session | null;
  /** true عند اكتمال فحص الجلسة الأولي — يمنع وميض إعادة التوجيه */
  ready: boolean;
  setSession: (session: Session | null) => void;
  setReady: () => void;
  clear: () => void;

  // Member Portal State
  currentMember: Member | null;
  setMember: (member: Member | null, remember?: boolean) => void;
  logoutMember: () => void;
}

const SAVED_MEMBER_KEY = 'wasla_member_session';
const DEVICE_TOKEN_KEY = 'wasla_device_token';
const MEMBER_REMEMBER_KEY = 'wasla_member_remember';
const ADMIN_REMEMBER_KEY = 'wasla_admin_remember';

/** هل العضو اختار الحفظ الدائم؟ الافتراضي نعم للحفاظ على السلوك الحالي */
export const getMemberRemember = (): boolean => {
  try {
    return localStorage.getItem(MEMBER_REMEMBER_KEY) !== '0';
  } catch {
    return true;
  }
};

export const setMemberRemember = (remember: boolean): void => {
  try {
    localStorage.setItem(MEMBER_REMEMBER_KEY, remember ? '1' : '0');
  } catch {
    // ignore
  }
};

/** هل الإدارة اختارت الحفظ الدائم؟ الافتراضي نعم */
export const getAdminRemember = (): boolean => {
  try {
    return localStorage.getItem(ADMIN_REMEMBER_KEY) !== '0';
  } catch {
    return true;
  }
};

export const setAdminRemember = (remember: boolean): void => {
  try {
    localStorage.setItem(ADMIN_REMEMBER_KEY, remember ? '1' : '0');
  } catch {
    // ignore
  }
};

function readFromBoth(key: string): string | null {
  try {
    const s = sessionStorage.getItem(key);
    if (s !== null) return s;
  } catch {
    // ignore
  }
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeByRemember(key: string, value: string, remember: boolean): void {
  try {
    if (remember) {
      localStorage.setItem(key, value);
      try {
        sessionStorage.removeItem(key);
      } catch {
        // ignore
      }
    } else {
      sessionStorage.setItem(key, value);
      try {
        localStorage.removeItem(key);
      } catch {
        // ignore
      }
    }
  } catch {
    // ignore
  }
}

function removeFromBoth(key: string): void {
  try {
    localStorage.removeItem(key);
  } catch {
    // ignore
  }
  try {
    sessionStorage.removeItem(key);
  } catch {
    // ignore
  }
}

/** رمز الجهاز لهذا المتصفح — إثبات ملكية سجل العضو في RPCs العضوية */
export const getDeviceToken = (): string | null => {
  try {
    const raw = readFromBoth(DEVICE_TOKEN_KEY);
    if (!raw || raw.length > 128) return null;
    return raw;
  } catch {
    return null;
  }
};

export const setDeviceToken = (token: string, remember?: boolean): void => {
  try {
    if (!token || token.length > 128) return;
    writeByRemember(DEVICE_TOKEN_KEY, token, remember ?? getMemberRemember());
  } catch {
    // ignore
  }
};

export const clearDeviceToken = (): void => {
  removeFromBoth(DEVICE_TOKEN_KEY);
};

const getInitialMember = (): Member | null => {
  try {
    const raw = readFromBoth(SAVED_MEMBER_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Member;
    // إزالة token من التخزين المحلي لتقليل أثر سرقة الجلسة عبر XSS/الامتدادات
    if (parsed && 'session_token' in parsed) {
      (parsed as Member).session_token = null;
    }
    return parsed;
  } catch {
    return null;
  }
};

export const useAuthStore = create<AuthState>((set) => ({
  user: null,
  session: null,
  ready: false,
  setSession: (session) =>
    set({ session, user: session?.user ?? null, ready: true }),
  setReady: () => set({ ready: true }),
  clear: () => set({ session: null, user: null, ready: true }),

  currentMember: getInitialMember(),
  setMember: (member, remember?: boolean) => {
    // لا نحتفظ بـ session_token في أي تخزين أو state لتقليل سطح الهجوم.
    // رمز الجهاز يعيش في مفتاح مستقل (wasla_device_token) ويُمرر لكل RPC عضوية.
    // remember=false تعني sessionStorage (تُمسح مع قفل التاب) — remember=true تعني localStorage.
    const sanitized = member ? ({ ...member, session_token: null } as Member) : null;
    const wantRemember = remember ?? getMemberRemember();

    if (sanitized) {
      writeByRemember(SAVED_MEMBER_KEY, JSON.stringify(sanitized), wantRemember);
    } else {
      removeFromBoth(SAVED_MEMBER_KEY);
    }
    set({ currentMember: sanitized });
  },
  logoutMember: () => {
    removeFromBoth(SAVED_MEMBER_KEY);
    clearDeviceToken();
    removeFromBoth(MEMBER_REMEMBER_KEY);
    // بيانات شخصية كانت تفضل في المتصفح بعد الخروج (إشعارات، إيصالات إعلانات...)
    purgeSensitiveClientStorage();
    set({ currentMember: null });
    // خروج في تبويب = خروج في باقي التبويبات المفتوحة على البوابة
    broadcastLogout('member');
  },
}));

// ---- مدير انتهاء صلاحية جلسة الجهاز (BUG-04) ----
let globalNavigator: ((path: string, options?: { replace?: boolean }) => void) | null = null;
let globalQueryClient: QueryClientLike | null = null;

export const sessionExpirationManager = createSessionExpirationManager({
  getMember: () => useAuthStore.getState().currentMember,
  getDeviceToken: () => getDeviceToken(),
  isAdminAuthenticated: () => Boolean(useAuthStore.getState().session || useAuthStore.getState().user),
  logoutMember: () => useAuthStore.getState().logoutMember(),
  navigate: (path, opts) => {
    if (globalNavigator) {
      globalNavigator(path, opts);
    } else if (typeof window !== 'undefined' && window.location.pathname !== path) {
      window.location.replace(path);
    }
  },
  queryClient: {
    cancelQueries: (filters) => globalQueryClient?.cancelQueries(filters),
    removeQueries: (filters) => globalQueryClient?.removeQueries(filters),
  },
  showToast: (msg) => toast.error(msg),
  getCurrentPath: () => (typeof window !== 'undefined' ? window.location.pathname : ''),
});

export const setSessionExpirationNavigator = (
  navigator: (path: string, options?: { replace?: boolean }) => void
): void => {
  globalNavigator = navigator;
};

export const setSessionExpirationQueryClient = (client: QueryClientLike): void => {
  globalQueryClient = client;
};

export const purgeMemberSessionAndQueries = (): void => {
  useAuthStore.getState().logoutMember();
  try {
    void globalQueryClient?.cancelQueries({ queryKey: ['member-tasks'] });
    void globalQueryClient?.cancelQueries({ queryKey: ['member_portal_evaluations'] });
    void globalQueryClient?.cancelQueries({ queryKey: ['member-bonus'] });
    void globalQueryClient?.cancelQueries({ queryKey: ['member-bonus-infinite'] });
    globalQueryClient?.removeQueries({ queryKey: ['member-tasks'] });
    globalQueryClient?.removeQueries({ queryKey: ['member_portal_evaluations'] });
    globalQueryClient?.removeQueries({ queryKey: ['member-bonus'] });
    globalQueryClient?.removeQueries({ queryKey: ['member-bonus-infinite'] });
  } catch {
    // ignore
  }
};

export const handleMemberSessionExpiration = (
  options?: { redirect?: boolean; reason?: string }
): boolean => {
  return sessionExpirationManager.expireSession(options);
};

export { isMemberDeviceSessionError };

// ---- المزامنة مع supabase.auth (المصدر الوحيد) ----
// الفحص الأولي ثم رصد كل الأحداث (SIGN_IN / TOKEN_REFRESHED / SIGNED_OUT)
supabase.auth.getSession().then(({ data }) => {
  useAuthStore.getState().setSession(data.session);
});

supabase.auth.onAuthStateChange((_event, session) => {
  const state = useAuthStore.getState();
  state.setSession(session);
});
