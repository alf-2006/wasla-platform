import { QueryClient, QueryCache, MutationCache } from '@tanstack/react-query';

/**
 * Centralized Member Session Expiration & Device Error Handler (BUG-04)
 * Provides explicit error detection, idempotent session cleanup, and query termination.
 */

export const MEMBER_SESSION_ERROR_CODES = [
  'DEVICE_REQUIRED',
  'INVALID_DEVICE_TOKEN',
  'INVALID_MEMBER_SESSION',
  'SESSION_EXPIRED',
] as const;

export type MemberSessionErrorCode = (typeof MEMBER_SESSION_ERROR_CODES)[number];

/**
 * Checks whether an unknown error corresponds to an expired, invalid, or revoked
 * member device session. Generic network, server, or unrelated permission errors
 * are strictly excluded.
 */
export function isMemberDeviceSessionError(error: unknown): boolean {
  if (!error) return false;

  let message = '';
  let code = '';

  if (typeof error === 'string') {
    message = error;
  } else if (error instanceof Error) {
    message = error.message || '';
    code = (error as { code?: string }).code || '';
  } else if (typeof error === 'object' && error !== null) {
    message = String((error as { message?: unknown }).message ?? '');
    code = String((error as { code?: string }).code ?? '');
  }

  // 1. Explicit code property matching
  if (code && MEMBER_SESSION_ERROR_CODES.some((c) => c === code)) {
    return true;
  }

  // 2. Explicit code token inside error message
  for (const targetCode of MEMBER_SESSION_ERROR_CODES) {
    if (message.includes(targetCode)) {
      return true;
    }
  }

  // 3. Exact translated Arabic messages known to be generated for device session errors
  if (
    message.includes('رمز الجهاز مش صحيح') ||
    message.includes('جلسة الجهاز انتهت أو لم تعد صالحة') ||
    message.includes('رمز الجهاز غير صالح') ||
    message.includes('يلزم رمز جهاز صالح') ||
    message.includes('يلزم رمز الجهاز') ||
    message.includes('جلسة العضو غير صالحة') ||
    message.includes('سجّل دخولك من جديد للتحقق من جلسة الجهاز')
  ) {
    return true;
  }

  return false;
}

export interface QueryClientLike {
  cancelQueries: (filters: { queryKey: readonly unknown[] }) => Promise<unknown> | unknown;
  removeQueries: (filters: { queryKey: readonly unknown[] }) => void;
}

export interface SessionExpirationOptions {
  getMember: () => unknown;
  getDeviceToken: () => string | null;
  isAdminAuthenticated?: () => boolean;
  logoutMember: () => void;
  navigate?: (path: string, options?: { replace?: boolean }) => void;
  queryClient?: QueryClientLike | null;
  showToast?: (message: string) => void;
  getCurrentPath?: () => string;
}

export interface SessionExpirationController {
  isExpiring: () => boolean;
  expireSession: (options?: { redirect?: boolean; reason?: string }) => boolean;
  reset: () => void;
}

/**
 * Creates an idempotent session expiration controller.
 * Guarantees that repeated error events do not trigger multiple logouts or redirect loops.
 */
export function createSessionExpirationManager(
  config: SessionExpirationOptions
): SessionExpirationController {
  let isExpiring = false;
  let lastExpiredAt = 0;

  return {
    isExpiring: () => isExpiring,
    expireSession: (options?: { redirect?: boolean; reason?: string }): boolean => {
      const now = Date.now();
      // Guard against race conditions and concurrent calls within 2000ms
      if (isExpiring || (now - lastExpiredAt < 2000)) {
        return false;
      }

      const member = config.getMember();
      const token = config.getDeviceToken();

      // If already logged out and no token exists, do not re-run logout or redirect
      if (!member && !token) {
        return false;
      }

      isExpiring = true;
      lastExpiredAt = now;

      try {
        // 1. Clear session credentials and state
        config.logoutMember();

        // 2. Stop and clear protected member queries
        if (config.queryClient) {
          try {
            void config.queryClient.cancelQueries({ queryKey: ['member-tasks'] });
            void config.queryClient.cancelQueries({ queryKey: ['member_portal_evaluations'] });
            void config.queryClient.cancelQueries({ queryKey: ['member-bonus'] });
            void config.queryClient.cancelQueries({ queryKey: ['member-bonus-infinite'] });
            config.queryClient.removeQueries({ queryKey: ['member-tasks'] });
            config.queryClient.removeQueries({ queryKey: ['member_portal_evaluations'] });
            config.queryClient.removeQueries({ queryKey: ['member-bonus'] });
            config.queryClient.removeQueries({ queryKey: ['member-bonus-infinite'] });
          } catch {
            // ignore
          }
        }

        // 3. User feedback
        if (config.showToast) {
          try {
            config.showToast('انتهت صلاحية جلسة هذا الجهاز — يرجى تسجيل الدخول مجدداً.');
          } catch {
            // ignore
          }
        }

        // 4. Redirect cleanly if not already on /login AND not an authenticated admin session
        const isAdmin = config.isAdminAuthenticated ? config.isAdminAuthenticated() : false;
        const currentPath = config.getCurrentPath ? config.getCurrentPath() : '';
        if (!isAdmin && options?.redirect !== false && currentPath !== '/login' && config.navigate) {
          try {
            config.navigate('/login', { replace: true });
          } catch {
            // ignore
          }
        }

        return true;
      } finally {
        const timer = setTimeout(() => {
          isExpiring = false;
        }, 500);
        if (typeof (timer as unknown as { unref?: () => void })?.unref === 'function') {
          (timer as unknown as { unref: () => void }).unref();
        }
      }
    },
    reset: () => {
      isExpiring = false;
      lastExpiredAt = 0;
    },
  };
}

/**
 * Factory for creating a QueryClient instance with identical handlers
 * to the production main.tsx configuration.
 */
export function createSessionAwareQueryClient(
  handleExpiration: () => void = () => {}
): QueryClient {
  return new QueryClient({
    queryCache: new QueryCache({
      onError: (error: unknown) => {
        if (isMemberDeviceSessionError(error)) {
          handleExpiration();
        }
      },
    }),
    mutationCache: new MutationCache({
      onError: (error: unknown) => {
        if (isMemberDeviceSessionError(error)) {
          handleExpiration();
        }
      },
    }),
    defaultOptions: {
      queries: {
        staleTime: 10_000,
        refetchOnWindowFocus: true,
        retry: (failureCount: number, error: unknown) => {
          if (isMemberDeviceSessionError(error)) {
            return false;
          }
          return failureCount < 1;
        },
      },
    },
  });
}
