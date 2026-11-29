// نموذج التنقل الموحد للوحة الإدارة.
// مصدر واحد للحقيقة تستخدمه القائمة الجانبية، والشريط السفلي، وعنوان/مسار الهيدر، ولوحة الأوامر (⌘K)،
// وتفعيل/تعطيل الوحدات. أي صفحة إدارية جديدة لازم تتضاف هنا بس.
import { BarChart3, BookOpen, BookOpenText, Bot, CalendarOff, CheckSquare, ClipboardCheck, LayoutDashboard, Megaphone, MessageCircle, Palette, ShieldAlert, ShieldCheck, StickyNote, Trophy, Users, UsersRound, Vote } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { AdminPermission, AdminPermissions } from '../../types/db';
import { EVALUATION_PERMISSIONS, hasAdminPermission } from '../../features/admin/access/permissions';

/** الوحدات القابلة للتفعيل/التعطيل من إعدادات المنصة (الوحدات الأساسية مالهاش مفتاح). */
export type ModuleKey =
  | 'analytics' | 'teams' | 'leaves' | 'evaluations' | 'ranking' | 'notes'
  | 'announcements' | 'polls' | 'resources' | 'whatsapp' | 'ai_assistant';

export const MODULE_KEYS: readonly ModuleKey[] = [
  'analytics', 'teams', 'leaves', 'evaluations', 'ranking', 'notes',
  'announcements', 'polls', 'resources', 'whatsapp', 'ai_assistant',
];

export interface NavItem {
  /** مسار الصفحة */
  to: string;
  /** اسم العنصر في القائمة (نص عربي مصدر للترجمة) */
  label: string;
  /** عنوان الصفحة الكامل اللي بيظهر في الهيدر/المسار (نص عربي مصدر للترجمة) */
  title: string;
  icon: LucideIcon;
  end?: boolean;
  ownerOnly?: boolean;
  permission?: AdminPermission | readonly AdminPermission[];
  /** الوحدة اللي الصفحة تابعة لها؛ لو الوحدة متعطلة الصفحة بتختفي */
  module?: ModuleKey;
  /** كلمات بحث إضافية للوحة الأوامر (عربي وإنجليزي) */
  keywords?: readonly string[];
}

export interface NavGroup { id: string; title: string; items: NavItem[]; }

export const ADMIN_NAV_GROUPS: NavGroup[] = [
  { id: 'overview', title: 'نظرة عامة', items: [
    { to: '/admin/dashboard', label: 'الرئيسية', title: 'لوحة التحكم', icon: LayoutDashboard, end: true, permission: 'dashboard', keywords: ['dashboard', 'home'] },
    { to: '/admin/analytics', label: 'تحليلات الفرق والبونص', title: 'تحليلات الفرق والبونص', icon: BarChart3, permission: ['dashboard', 'ranking', 'notes', 'members'], module: 'analytics', keywords: ['analytics', 'bonus'] },
  ] },
  { id: 'operations', title: 'العمليات', items: [
    { to: '/admin/tasks', label: 'المهام', title: 'المهام والتكليفات', icon: CheckSquare, permission: 'tasks', keywords: ['tasks', 'review'] },
    { to: '/admin/members', label: 'الأعضاء', title: 'دليل الأعضاء', icon: Users, permission: 'members', keywords: ['members', 'people'] },
    { to: '/admin/teams', label: 'الفرق الداخلية', title: 'الفرق الداخلية', icon: UsersRound, permission: 'members', module: 'teams', keywords: ['teams'] },
    { to: '/admin/leaves', label: 'الإجازات والأعذار', title: 'الإجازات والأعذار', icon: CalendarOff, permission: ['members', 'tasks'], module: 'leaves', keywords: ['leaves', 'excuses'] },
    { to: '/admin/evaluations', label: 'التقييمات', title: 'تقييمات الأعضاء', icon: ClipboardCheck, permission: EVALUATION_PERMISSIONS, module: 'evaluations', keywords: ['evaluations'] },
    { to: '/admin/ranking', label: 'ترتيب الفريق', title: 'ترتيب الفريق', icon: Trophy, permission: 'ranking', module: 'ranking', keywords: ['ranking', 'leaderboard'] },
    { to: '/admin/notes', label: 'الملاحظات', title: 'الملاحظات والتوجيهات', icon: StickyNote, permission: 'notes', module: 'notes', keywords: ['notes'] },
  ] },
  { id: 'communication', title: 'التواصل', items: [
    { to: '/admin/announcements', label: 'الإعلانات', title: 'الإعلانات والتنبيهات', icon: Megaphone, permission: 'announcements', module: 'announcements', keywords: ['announcements'] },
    { to: '/admin/polls', label: 'الاستبيانات والتصويت', title: 'الاستبيانات والتصويت', icon: Vote, permission: ['announcements', 'members'], module: 'polls', keywords: ['polls', 'vote'] },
    { to: '/admin/resources', label: 'مكتبة الموارد', title: 'مكتبة الموارد', icon: BookOpen, permission: ['announcements', 'tasks', 'members'], module: 'resources', keywords: ['resources', 'library'] },
    { to: '/admin/whatsapp', label: 'إرسال المهام عبر واتساب', title: 'إرسال المهام عبر واتساب', icon: MessageCircle, permission: 'whatsapp', module: 'whatsapp', keywords: ['whatsapp'] },
    { to: '/admin/ai-assistant', label: 'المساعد الذكي', title: 'المساعد الذكي', icon: Bot, permission: 'ai_assistant', module: 'ai_assistant', keywords: ['ai', 'assistant'] },
  ] },
  { id: 'account', title: 'الحساب', items: [{ to: '/portal', label: 'بوابة الأعضاء', title: 'بوابة الأعضاء', icon: Users, keywords: ['portal'] }] },
  { id: 'system', title: 'إدارة النظام', items: [
    { to: '/admin/admins', label: 'إدارة المشرفين', title: 'إدارة المشرفين', icon: ShieldCheck, ownerOnly: true, keywords: ['admins'] },
    { to: '/admin/audit-log', label: 'سجل التدقيق', title: 'سجل التدقيق الإداري', icon: ShieldAlert, ownerOnly: true, keywords: ['audit', 'log'] },
    { to: '/admin/settings', label: 'إعدادات المنصة', title: 'إعدادات المنصة', icon: Palette, ownerOnly: true, keywords: ['settings', 'branding'] },
    { to: '/admin/guide', label: 'الدليل', title: 'الدليل', icon: BookOpenText, keywords: ['guide', 'help'] },
  ] },
];

export function canSeeNavItem(item: NavItem, isOwner: boolean, permissions: Partial<AdminPermissions>) {
  if (item.ownerOnly && !isOwner) return false;
  if (!item.permission) return true;
  return hasAdminPermission(permissions, item.permission, isOwner);
}

export function flatNavItems(groups: readonly NavGroup[] = ADMIN_NAV_GROUPS): NavItem[] {
  return groups.flatMap((group) => group.items);
}

/** أطول تطابق للمسار الحالي (يدعم المسارات الفرعية زي /admin/tasks/123). */
export function findNavEntry(pathname: string): { item: NavItem; group: NavGroup } | null {
  const path = pathname === '/admin' || pathname === '/admin/' ? '/admin/dashboard' : pathname.replace(/\/+$/, '');
  let best: { item: NavItem; group: NavGroup } | null = null;
  for (const group of ADMIN_NAV_GROUPS) {
    for (const item of group.items) {
      if (path === item.to || path.startsWith(`${item.to}/`)) {
        if (!best || item.to.length > best.item.to.length) best = { item, group };
      }
    }
  }
  return best;
}
