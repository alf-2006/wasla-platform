import type { AdminPermission, AdminPermissions } from '../../../types/db';

export const ADMIN_PERMISSION_OPTIONS: ReadonlyArray<{
  key: AdminPermission;
  label: string;
  description: string;
}> = [
  { key: 'dashboard', label: 'الرئيسية', description: 'عرض ملخص لوحة الإدارة.' },
  { key: 'members', label: 'الأعضاء', description: 'عرض بيانات الأعضاء وإضافتها وتعديلها.' },
  { key: 'tasks', label: 'المهام', description: 'إدارة المهام ومراجعة التسليمات.' },
  { key: 'evaluations', label: 'التقييمات', description: 'عرض وإدارة تقييمات أداء الأعضاء والدرجات.' },
  { key: 'ranking', label: 'ترتيب الفريق', description: 'عرض ترتيب الأعضاء ونقاطهم.' },
  { key: 'notes', label: 'الملاحظات', description: 'عرض ملاحظات الأعضاء وإضافتها وتعديلها.' },
  { key: 'announcements', label: 'الإعلانات', description: 'إدارة الإعلانات وإرسال التنبيهات.' },
  { key: 'whatsapp', label: 'واتساب', description: 'إرسال المهام ومتابعة اتصال واتساب.' },
  { key: 'ai_assistant', label: 'المساعد الذكي', description: 'استخدام خدمات المساعد الذكي.' },
];

export const FULL_ADMIN_PERMISSIONS: AdminPermissions = {
  dashboard: true,
  members: true,
  tasks: true,
  evaluations: true,
  ranking: true,
  notes: true,
  announcements: true,
  whatsapp: true,
  ai_assistant: true,
};

export function normalizeAdminPermissions(value: unknown): AdminPermissions {
  const source = value && typeof value === 'object' ? value as Record<string, unknown> : {};
  const normalized = Object.fromEntries(
    ADMIN_PERMISSION_OPTIONS.map(({ key }) => [key, source[key] === true]),
  ) as AdminPermissions;
  if (typeof source.member_info === 'boolean') {
    normalized.member_info = source.member_info;
  }
  return normalized;
}

export function firstAllowedAdminPath(permissions: Partial<AdminPermissions> | null | undefined) {
  const option = ADMIN_PERMISSION_OPTIONS.find(({ key }) => permissions?.[key] === true);
  return option ? ({
    dashboard: '/admin/dashboard',
    members: '/admin/members',
    tasks: '/admin/tasks',
    evaluations: '/admin/evaluations',
    ranking: '/admin/ranking',
    notes: '/admin/notes',
    announcements: '/admin/announcements',
    whatsapp: '/admin/whatsapp',
    ai_assistant: '/admin/ai-assistant',
  } satisfies Record<AdminPermission, string>)[option.key] : null;
}

/**
 * Permissions that grant access to Member Evaluations.
 * Aligns with the database RLS policy "Admins manage member evaluations":
 * (has_admin_permission('evaluations') OR has_admin_permission('ranking') OR has_admin_permission('notes') OR has_admin_permission('members'))
 */
export const EVALUATION_PERMISSIONS: ReadonlyArray<AdminPermission> = [
  'evaluations',
  'ranking',
  'notes',
  'members',
] as const;

/**
 * Checks whether an administrator has permission for a specific section or any of multiple sections.
 * Returns true if the user is owner or has the required permission(s).
 */
export function hasAdminPermission(
  permissions: Partial<AdminPermissions> | null | undefined,
  permission: AdminPermission | readonly AdminPermission[],
  isOwner?: boolean
): boolean {
  if (isOwner) return true;
  if (!permissions) return false;
  if (Array.isArray(permission)) {
    return (permission as readonly AdminPermission[]).some((p) => permissions[p] === true);
  }
  return permissions[permission as AdminPermission] === true;
}

/**
 * Checks whether an administrator has permission to access evaluations.
 * In alignment with backend RLS policy on member_evaluations:
 * returns true if the user is owner or has ANY ONE of: ranking, notes, or members.
 */
export function canAccessEvaluations(
  permissions: Partial<AdminPermissions> | null | undefined,
  isOwner?: boolean
): boolean {
  return hasAdminPermission(permissions, EVALUATION_PERMISSIONS, isOwner);
}
