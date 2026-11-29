import { toAppError } from './supabase/errors';
import { translate } from '../i18n';

export type AppError = {
  message: string;
  code?: string;
};

/** Convert any backend or browser failure into a localized, user-safe message. */
export function handleSupabaseError(error: unknown): AppError {
  const safe = toAppError(error, 'حصلت مشكلة غير متوقعة');
  const code = typeof (safe as Error & { code?: unknown }).code === 'string'
    ? (safe as Error & { code: string }).code
    : undefined;
  return { message: safe.message || translate('حصلت مشكلة غير متوقعة'), code };
}

/** Keep technical details available to developers without exposing them to users. */
export function logError(error: unknown, context?: string): void {
  if (import.meta.env.DEV) {
    console.error(`[Error${context ? ` in ${context}` : ''}]:`, error);
  }
}

/** Central toast entry point for non-React callers. */
export function showErrorToast(error: unknown, context?: string): void {
  logError(error, context);
  const appError = handleSupabaseError(error);
  import('../store/toast').then(({ toast }) => toast.error(appError.message)).catch(() => {
    if (import.meta.env.DEV) console.error(appError.message);
  });
}
