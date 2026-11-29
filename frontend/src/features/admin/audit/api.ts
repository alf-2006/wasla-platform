import { useQuery, keepPreviousData } from '@tanstack/react-query';
import { supabase } from '../../../lib/supabase/client';
import { handleSupabaseError } from '../../../lib/errorHandler';
import { translate } from '../../../i18n';

/**
 * أقسام السجل المعروفة. الهجرة 0035 شالت قيد CHECK على العمود، فالسجل ممكن
 * يرجع أقسام مش موجودة هنا — عشان كده صفوف القراءة بتستخدم `string` مع
 * تسمية احتياطية في الواجهة بدل ما تظهر معرّفات إنجليزية خام.
 */
export type AuditCategory =
  | 'members'
  | 'tasks'
  | 'bonus'
  | 'evaluations'
  | 'teams'
  | 'announcements'
  | 'polls'
  | 'resources'
  | 'certificates'
  | 'leaves'
  | 'whatsapp'
  | 'admins'
  | 'settings';

export type AuditActorRole = 'owner' | 'admin' | 'team_lead' | 'system';

export interface AdminAuditLogRow {
  id: number;
  occurred_at: string;
  actor_user_id: string | null;
  actor_member_id: number | null;
  actor_email: string | null;
  actor_role: AuditActorRole;
  /** قسم قد يكون خارج القائمة المعروفة (أُضيف بعد إلغاء قيد CHECK) */
  category: string;
  action: string;
  target_type: string | null;
  target_id: string | null;
  target_label: string | null;
  summary: string;
  metadata: Record<string, unknown>;
}

export interface AuditLogFilters {
  category?: AuditCategory | '';
  actorRole?: AuditActorRole | '';
  actorEmail?: string;
  search?: string;
  from?: string;
  to?: string;
  limit?: number;
  offset?: number;
}

/** أخطاء تعني إن جدول السجل أو دالة القراءة لسه مش موجودة على قاعدة البيانات */
const MISSING_MIGRATION_CODES = new Set(['PGRST202', '42P01', '42883']);

export type AuditLogError = Error & { code?: string };

export function isMissingAuditMigration(error: unknown): boolean {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === 'string' && MISSING_MIGRATION_CODES.has(code);
}

export function useAdminAuditLogs(filters: AuditLogFilters, enabled = true) {
  return useQuery({
    queryKey: ['admin-audit-logs', filters],
    staleTime: 15_000,
    retry: false,
    enabled,
    /** نحتفظ بالصفحة السابقة أثناء إعادة الجلب حتى لا تختفي القائمة مع كل حرف */
    placeholderData: keepPreviousData,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('get_admin_audit_logs', {
        p_category: filters.category || null,
        p_actor_email: filters.actorEmail?.trim() || null,
        p_actor_role: filters.actorRole || null,
        p_search: filters.search?.trim() || null,
        p_from: filters.from ? new Date(filters.from).toISOString() : null,
        p_to: filters.to ? new Date(`${filters.to}T23:59:59Z`).toISOString() : null,
        p_limit: filters.limit ?? 50,
        p_offset: filters.offset ?? 0,
      });
      if (error) {
        const appError = handleSupabaseError(error);
        const failure = new Error(appError.message || translate('تعذر تحميل سجل التدقيق الإداري.')) as AuditLogError;
        failure.code = appError.code;
        throw failure;
      }
      const payload = (data ?? {}) as { total?: number; rows?: AdminAuditLogRow[] };
      return {
        total: Number(payload.total ?? 0),
        rows: Array.isArray(payload.rows) ? payload.rows : [],
      };
    },
  });
}
