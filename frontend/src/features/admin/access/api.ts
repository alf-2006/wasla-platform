import { translate } from '../../../i18n';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '../../../lib/supabase/client';
import { toAppError } from '../../../lib/supabase/errors';
import type { AdminAccess, AdminAccount } from '../../../types/db';
import type { AdminPermissions } from '../../../types/db';

export const adminAccessKey = (userId: string | null) => ['admin-access', userId] as const;
export const adminAccountsKey = ['admin-accounts'] as const;

export interface AdminInviteResult {
  account: AdminAccount;
  invited: boolean;
}

async function functionError(error: unknown, fallback: string): Promise<Error> {
  const response = (error as Error & { context?: unknown })?.context;
  if (response instanceof Response) {
    const payload = await response.clone().json().catch(() => null) as { code?: unknown; message?: unknown } | null;
    if (typeof payload?.code === 'string') {
      const msg = typeof payload.message === 'string' && payload.message.trim() ? payload.message.trim() : '';
      return toAppError(new Error(msg ? `${payload.code}: ${msg}` : `${payload.code}: ${fallback}`), fallback);
    }
  }
  return toAppError(error, fallback);
}

export function useAdminAccess(userId: string | null) {
  return useQuery({
    queryKey: adminAccessKey(userId),
    enabled: Boolean(userId),
    queryFn: async (): Promise<AdminAccess> => {
      const { data, error } = await supabase.rpc('get_admin_access');
      if (error) throw toAppError(error, translate("معرفناش نتحقق من صلاحيات الحساب."));
      return data as AdminAccess;
    },
    staleTime: 60_000,
    // الصلاحيات نادراً ما تتغير: تحديث عند الرجوع للتبويب بدل بولينج كل 30 ثانية
    refetchOnWindowFocus: true,
    refetchInterval: 5 * 60_000,
    retry: false,
  });
}

export function useAdminAccounts() {
  return useQuery({
    queryKey: adminAccountsKey,
    queryFn: async (): Promise<AdminAccount[]> => {
      const { data, error } = await supabase.rpc('admin_list_accounts');
      if (error) throw toAppError(error, translate("معرفناش نحمّل قائمة المشرفين."));
      return data ?? [];
    },
  });
}

export function useAddAdminAccount() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (params: string | { email: string; password?: string }) => {
      const payload = typeof params === 'string' ? { email: params } : params;
      const { data, error } = await supabase.functions.invoke<AdminInviteResult>('admin-invite', { body: payload });
      if (error) {
        throw await functionError(error, 'معرفناش نضيف المشرف.');
      }
      if (!data?.account) throw new Error(translate("معرفناش نضيف المشرف."));
      return data;
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: adminAccountsKey });
    },
  });
}

export function useRemoveAdminAccount() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (userId: string) => {
      const { data, error } = await supabase.functions.invoke<{ deleted: boolean }>('admin-delete-account', { body: { user_id: userId } });
      if (error) throw await functionError(error, 'معرفناش نحذف الحساب.');
      if (!data?.deleted) throw new Error(translate("معرفناش نحذف الحساب. جرّب تاني."));
      return data;
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: adminAccountsKey });
      await queryClient.invalidateQueries({ queryKey: ['admin-access'] });
    },
  });
}

export function useUpdateAdminPermissions() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ userId, permissions }: { userId: string; permissions: AdminPermissions }) => {
      // قاعدة البيانات الحالية (0019) تتطلب 9 مفاتيح تشمل member_info متزامناً مع صلاحية الأعضاء.
      // الإصدارات الأخرى (0020+) تتطلب 8 مفاتيح فقط بدون member_info.
      // نرسل أولاً الحزمة مع member_info لتوافق بيئة الإنتاج الحالية،
      // وفي حال إرجاع INVALID_PERMISSIONS نعيد المحاولة تلقائياً بدون member_info.
      const raw = { ...permissions } as Record<string, boolean | undefined>;
      const memberInfoValue = raw.member_info ?? raw.members ?? true;
      const withMemberInfo = {
        ...raw,
        member_info: memberInfoValue,
      };
      const withoutMemberInfo = { ...raw };
      delete withoutMemberInfo.member_info;

      let { data, error } = await supabase.rpc('admin_update_permissions', {
        p_user_id: userId,
        p_permissions: withMemberInfo as unknown as AdminPermissions,
      });

      if (error && error.message?.includes('INVALID_PERMISSIONS')) {
        const retry = await supabase.rpc('admin_update_permissions', {
          p_user_id: userId,
          p_permissions: withoutMemberInfo as unknown as AdminPermissions,
        });
        data = retry.data;
        error = retry.error;
      }

      if (error) throw toAppError(error, translate("معرفناش نحفظ الصلاحيات."));
      if (data !== true) throw new Error(translate("مقدرناش نحفظ الصلاحيات. راجع اختياراتك وجرّب تاني."));
      return data;
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: adminAccountsKey });
      await queryClient.invalidateQueries({ queryKey: ['admin-access'] });
    },
  });
}
