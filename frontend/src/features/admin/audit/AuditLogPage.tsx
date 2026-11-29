import { useEffect, useMemo, useState } from 'react';
import { ChevronDown, ChevronUp, Download, RefreshCw, Search, ShieldAlert, X } from 'lucide-react';
import { translate, translatePlural, localeDirection, useLocale } from '../../../i18n';
import { Card } from '../../../components/ui/Card';
import { Button } from '../../../components/ui/Button';
import { EmptyState } from '../../../components/ui/EmptyState';
import { ErrorState } from '../../../components/ui/ErrorState';
import { Skeleton } from '../../../components/ui/Skeleton';
import { formatDate, formatDateTime, isolateBidi } from '../../../lib/dateUtils';
import { toast } from '../../../store/toast';
import { fileSlug, safeSheetName } from '../../platform/settings';
import { getPlatformSettings } from '../../platform/store';
import { saveWorkbookFile } from '../../reports/certificateRenderer';
import {
  isMissingAuditMigration,
  useAdminAuditLogs,
  type AdminAuditLogRow,
  type AuditActorRole,
  type AuditCategory,
} from './api';

const PAGE_SIZE = 50;
/** تأخير بسيط للبحث حتى لا ينطلق استدعاء RPC مع كل ضغطة مفتاح */
const SEARCH_DEBOUNCE_MS = 275;

const CATEGORIES: Array<{ value: AuditCategory | ''; label: string }> = [
  { value: '', label: 'كل الأقسام' },
  { value: 'tasks', label: 'المهام' },
  { value: 'members', label: 'الأعضاء' },
  { value: 'bonus', label: 'البونص' },
  { value: 'evaluations', label: 'التقييمات' },
  { value: 'teams', label: 'الفرق الداخلية' },
  { value: 'announcements', label: 'الإعلانات' },
  { value: 'polls', label: 'الاستطلاعات' },
  { value: 'resources', label: 'الموارد' },
  { value: 'certificates', label: 'الشهادات' },
  { value: 'leaves', label: 'الإجازات' },
  { value: 'whatsapp', label: 'واتساب' },
  { value: 'admins', label: 'المشرفون' },
  { value: 'settings', label: 'إعدادات المنصة' },
];

const CATEGORY_LABELS: Record<string, string> = Object.fromEntries(
  CATEGORIES.filter((item): item is { value: AuditCategory; label: string } => item.value !== '').map((item) => [item.value, item.label]),
);

/** أي قسم مش في القائمة (اتضاف بعد ما الهجرة شالت قيد CHECK) بيتعرض بتسمية مقروءة */
function categoryLabel(code: string): string {
  const known = CATEGORY_LABELS[code];
  return known ? translate(known) : translate('قسم آخر ({p0})', { p0: code });
}

/** أسماء الإجراءات اللي بيكتبها الـ backend (record_admin_audit / trg_audit_simple_tables) */
const ACTION_LABELS: Record<string, string> = {
  'member.created': 'إضافة عضو',
  'member.updated': 'تعديل بيانات عضو',
  'member.deleted': 'حذف عضو',
  'bonus.added': 'إضافة بونص',
  'bonus.adjusted': 'تعديل بونص',
  'bonus.removed': 'خصم بونص',
  'bonus.infinite_toggled': 'تبديل البونص غير المحدود',
  'bonus.note_deleted': 'حذف ملاحظة بونص',
  'task.created': 'إنشاء مهمة',
  'task.updated': 'تعديل مهمة',
  'task.deleted': 'حذف مهمة',
  'evaluation.insert': 'إضافة تقييم',
  'evaluation.delete': 'حذف تقييم',
  create_evaluation: 'إضافة تقييم',
  'internal_team.insert': 'إنشاء فريق داخلي',
  'internal_team.update': 'تعديل فريق داخلي',
  'internal_team.delete': 'حذف فريق داخلي',
  update_team: 'تعديل فريق داخلي',
  'announcement.insert': 'نشر إعلان',
  'announcement.delete': 'حذف إعلان',
  'announcement.created': 'نشر إعلان',
  create_poll: 'إنشاء استطلاع',
  close_poll: 'إغلاق استطلاع',
  reopen_poll: 'إعادة فتح استطلاع',
  delete_poll: 'حذف استطلاع',
  team_lead_create_poll: 'إنشاء استطلاع (مسؤول فريق)',
  team_lead_close_poll: 'إغلاق استطلاع (مسؤول فريق)',
  poll_target_teams: 'تحديد فرق الاستطلاع',
  create_resource: 'إضافة مورد',
  update_resource: 'تعديل مورد',
  delete_resource: 'حذف مورد',
  team_lead_create_resource: 'إضافة مورد (مسؤول فريق)',
  team_lead_update_resource: 'تعديل مورد (مسؤول فريق)',
  team_lead_delete_resource: 'حذف مورد (مسؤول فريق)',
  issue_certificate: 'إصدار شهادة',
  approve_leave: 'اعتماد إجازة',
  reject_leave: 'رفض إجازة',
  approve_leave_request: 'اعتماد طلب إجازة',
  reject_leave_request: 'رفض طلب إجازة',
  team_lead_approve_leave: 'اعتماد إجازة (مسؤول فريق)',
  team_lead_reject_leave: 'رفض إجازة (مسؤول فريق)',
  'admin_account.insert': 'إضافة حساب مشرف',
  'admin_account.update': 'تعديل حساب مشرف',
  'admin_account.delete': 'حذف حساب مشرف',
  'platform_settings.update': 'تحديث إعدادات المنصة',
  'whatsapp_campaign.insert': 'إرسال حملة واتساب',
};

/** إجراء غير معروف: تسمية مقروءة مبنية على الكود بدل ما يظهر خام في واجهة المستخدم */
function actionLabel(code: string): string {
  const known = ACTION_LABELS[code];
  if (known) return translate(known);
  return translate('إجراء: {p0}', { p0: code.replace(/[._]+/g, ' ').trim() });
}

const ROLES: Array<{ value: AuditActorRole | ''; label: string }> = [
  { value: '', label: 'كل الأدوار' },
  { value: 'owner', label: 'المالك' },
  { value: 'admin', label: 'مشرف' },
  { value: 'team_lead', label: 'مسؤول فريق' },
  { value: 'system', label: 'النظام' },
];

const ROLE_TONES: Record<AuditActorRole, string> = {
  owner: 'border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200',
  admin: 'border-[var(--primary)]/30 bg-[var(--primary-soft)] text-primary dark:text-link',
  team_lead: 'border-emerald-300 bg-emerald-50 text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-200',
  system: 'border-[var(--border)] bg-[var(--surface-2)] text-[var(--text-muted)]',
};

/** تسميات مفاتيح metadata الشائعة حتى لا تظهر إنجليزية خام في التفاصيل */
const METADATA_KEY_LABELS: Record<string, string> = {
  scope: 'النطاق',
  options_count: 'عدد الاختيارات',
  resource_type: 'نوع المورد',
  team_id: 'الفريق',
  member_id: 'العضو',
  verification_code: 'كود التحقق',
  decision: 'القرار',
  leave_type: 'نوع الإجازة',
  points: 'النقاط',
  grade: 'التقدير',
  member_count: 'عدد الأعضاء',
  changed_fields: 'الحقول المتغيرة',
  role: 'الدور',
  permissions: 'الصلاحيات',
  kind: 'النوع',
  total_count: 'إجمالي المستلمين',
  target_type: 'نوع المستهدف',
  target_ids: 'المستهدفون',
  count: 'العدد',
};

const METADATA_VALUE_LABELS: Record<string, string> = {
  approved: 'معتمد',
  rejected: 'مرفوض',
  pending: 'قيد المراجعة',
  medical: 'مرضية',
  annual: 'سنوية',
  casual: 'عارضة',
  unpaid: 'بدون أجر',
  all: 'الكل',
  teams: 'فرق محددة',
  link: 'رابط',
  file: 'ملف',
  member: 'عضو',
  excellent: 'ممتاز',
  very_good: 'جيد جداً',
  good: 'جيد',
  warning: 'إنذار',
  inactive: 'غير نشط',
  active: 'نشط',
};

type DiffEntry = { path: string; before: unknown; after: unknown };

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function collectDiffs(before: unknown, after: unknown, path = ''): DiffEntry[] {
  if (isRecord(before) && isRecord(after)) {
    const keys = Array.from(new Set([...Object.keys(before), ...Object.keys(after)])).sort();
    return keys.flatMap((key) => collectDiffs(before[key], after[key], path ? `${path}.${key}` : key));
  }
  return Object.is(before, after) ? [] : [{ path: path || 'value', before, after }];
}

function formatDiffValue(value: unknown): string {
  if (value === null || value === undefined || value === '') return translate('فارغ');
  if (typeof value === 'string') return translate(METADATA_VALUE_LABELS[value] ?? value);
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

/** قيمة مختصرة لمصفوفة/كائن جوه التفاصيل بدون ما نطبع JSON خام للمستخدم */
function formatMetadataValue(value: unknown): string {
  if (Array.isArray(value)) return value.length === 0 ? translate('فارغ') : value.map((item) => formatDiffValue(item)).join('، ');
  if (isRecord(value)) return Object.entries(value).map(([key, item]) => `${translate(METADATA_KEY_LABELS[key] ?? key)}: ${formatDiffValue(item)}`).join(' · ');
  return formatDiffValue(value);
}

function metadataEntries(row: AdminAuditLogRow): Array<{ key: string; label: string; value: string }> {
  const metadata = row.metadata ?? {};
  if (!isRecord(metadata)) return [];
  return Object.entries(metadata)
    .filter(([key]) => key !== 'before' && key !== 'after')
    .map(([key, value]) => ({ key, label: translate(METADATA_KEY_LABELS[key] ?? key), value: formatMetadataValue(value) }));
}

function getDiff(row: AdminAuditLogRow): DiffEntry[] {
  const metadata = row.metadata ?? {};
  if (!isRecord(metadata) || (!Object.prototype.hasOwnProperty.call(metadata, 'before') && !Object.prototype.hasOwnProperty.call(metadata, 'after'))) return [];
  return collectDiffs(metadata.before, metadata.after);
}

/** تاريخ محلي مقروء ومعزول اتجاهياً داخل الجملة العربية */
function bidiDate(value: string): string {
  return isolateBidi(formatDate(value));
}

export default function AuditLogPage() {
  useLocale();
  const [category, setCategory] = useState<AuditCategory | ''>('');
  const [actorRole, setActorRole] = useState<AuditActorRole | ''>('');
  const [actorEmail, setActorEmail] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [page, setPage] = useState(0);
  const [expandedId, setExpandedId] = useState<number | null>(null);
  const [exporting, setExporting] = useState(false);

  // تأخير البحث قبل ما يدخل في مفتاح الاستعلام
  useEffect(() => {
    const next = searchInput.trim();
    const timer = window.setTimeout(() => {
      setSearch((previous) => (previous === next ? previous : next));
      setPage(0);
    }, SEARCH_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const rangeError = from && to && from > to
    ? translate('تاريخ البداية بعد تاريخ النهاية — عدّل التاريخين عشان النتائج تظهر.')
    : null;

  const query = useAdminAuditLogs({
    category,
    actorRole,
    actorEmail,
    search,
    from: from || undefined,
    to: to || undefined,
    limit: PAGE_SIZE,
    offset: page * PAGE_SIZE,
  }, !rangeError);

  const rows = query.data?.rows ?? [];
  const total = query.data?.total ?? 0;
  /** نطاق تاريخ غير صالح: نخفي آخر نتائج محفوظة بدل ما تبان كأنها نتائج النطاق الجديد */
  const visibleRows = rangeError ? [] : rows;
  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const firstResult = total === 0 ? 0 : page * PAGE_SIZE + 1;
  const lastResult = Math.min((page + 1) * PAGE_SIZE, total);
  const searchPending = searchInput.trim() !== search;

  const activeFilters = useMemo(() => [
    category ? { id: 'category', label: translate('القسم: {p0}', { p0: categoryLabel(category) }), clear: () => { setCategory(''); setPage(0); } } : null,
    actorRole ? { id: 'role', label: translate('الدور: {p0}', { p0: translate(ROLES.find((item) => item.value === actorRole)?.label ?? actorRole) }), clear: () => { setActorRole(''); setPage(0); } } : null,
    actorEmail ? { id: 'actor', label: translate('المنفّذ: {p0}', { p0: isolateBidi(actorEmail) }), clear: () => { setActorEmail(''); setPage(0); } } : null,
    from ? { id: 'from', label: translate('من: {p0}', { p0: bidiDate(from) }), clear: () => { setFrom(''); setPage(0); } } : null,
    to ? { id: 'to', label: translate('إلى: {p0}', { p0: bidiDate(to) }), clear: () => { setTo(''); setPage(0); } } : null,
  ].filter((filter): filter is { id: string; label: string; clear: () => void } => filter !== null), [actorEmail, actorRole, category, from, to]);

  const hasFilters = activeFilters.length > 0 || search.trim() !== '';

  const clearFilters = () => {
    setCategory('');
    setActorRole('');
    setActorEmail('');
    setSearchInput('');
    setSearch('');
    setFrom('');
    setTo('');
    setPage(0);
  };

  const exportExcel = async () => {
    if (rows.length === 0) return;
    setExporting(true);
    try {
      const XLSX = await import('xlsx');
      const platform = getPlatformSettings();
      const sheetRows = rows.map((r) => ({
        [translate('التاريخ والوقت')]: formatDateTime(r.occurred_at),
        [translate('الدور')]: translate(ROLES.find((role) => role.value === r.actor_role)?.label ?? r.actor_role),
        [translate('المنفّذ')]: r.actor_email ?? '',
        [translate('القسم')]: categoryLabel(r.category),
        [translate('القسم (الكود)')]: r.category,
        [translate('الإجراء')]: actionLabel(r.action),
        [translate('الإجراء (الكود)')]: r.action,
        [translate('الهدف')]: r.target_label ?? '',
        [translate('الملخص')]: r.summary,
        [translate('تفاصيل')]: JSON.stringify(r.metadata ?? {}),
      }));
      const ws = XLSX.utils.json_to_sheet(sheetRows);
      (ws as unknown as Record<string, unknown>)['!dir'] = 'rtl';
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, safeSheetName('AuditLog'));
      const fname = `${fileSlug(platform)}-audit-log-${new Date().toISOString().slice(0, 10)}.xlsx`;
      await saveWorkbookFile(XLSX, wb, fname);
      toast.success(translate('تم تصدير {p0} سجل من الصفحة الحالية.', { p0: rows.length }));
    } catch {
      toast.error(translate('تعذر تصدير ملف Excel.'));
    } finally {
      setExporting(false);
    }
  };

  const missingMigration = query.isError && isMissingAuditMigration(query.error);
  const errorMessage = missingMigration
    ? translate('سجل التدقيق يحتاج تطبيق هجرة 0032 على Supabase أولاً.')
    : query.error instanceof Error
      ? query.error.message
      : translate('حصلت مشكلة غير متوقعة.');

  return (
    <section className="grid min-w-0 gap-4" dir={localeDirection()}>
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-[var(--primary-soft)] text-primary dark:text-link">
            <ShieldAlert aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <h2 className="text-[var(--fs-xl)] font-bold text-[var(--text)]">{translate('سجل التدقيق الإداري')}</h2>
            <p className="mt-1 text-sm leading-6 text-[var(--text-2)]">{translate('سجل محمي غير قابل للتعديل أو الحذف يوثّق كل عمليات المشرفين ومسؤولي الفرق.')}</p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="secondary" size="sm" icon={<RefreshCw size={15} className={query.isFetching ? 'animate-spin' : ''} aria-hidden="true" />} onClick={() => void query.refetch()} disabled={query.isFetching || Boolean(rangeError)}>{translate('تحديث')}</Button>
          <Button type="button" variant="secondary" size="sm" isLoading={exporting} disabled={rows.length === 0} icon={<Download size={15} aria-hidden="true" />} title={translate('بيصدّر السجلات المعروضة في الصفحة دي بس ({p0} سجل).', { p0: rows.length })} onClick={() => void exportExcel()}>{translate('تصدير الصفحة الحالية')}</Button>
        </div>
      </header>

      <Card className="grid gap-3">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,1.6fr)_repeat(4,minmax(0,1fr))]">
          <label htmlFor="audit-search" className="grid min-w-0 gap-1 text-xs font-bold text-[var(--text-2)] sm:col-span-2 lg:col-span-1">
            <span className="flex items-center justify-between gap-2">
              <span>{translate('بحث')}</span>
              {searchPending && <span className="text-[11px] font-normal text-[var(--text-muted)]" role="status">{translate('بنبحث...')}</span>}
            </span>
            <span className="relative block">
              <Search size={15} className="pointer-events-none absolute top-1/2 start-3 -translate-y-1/2 text-[var(--text-muted)]" aria-hidden="true" />
              <input id="audit-search" type="search" value={searchInput} onChange={(e) => setSearchInput(e.target.value)} placeholder={translate('بحث في السجل...')} className="min-h-11 w-full rounded-xl border border-[var(--border)] bg-[var(--surface-2)] ps-9 pe-3 text-sm font-normal text-[var(--text)]" />
            </span>
          </label>
          <label htmlFor="audit-category" className="grid min-w-0 gap-1 text-xs font-bold text-[var(--text-2)]">
            <span>{translate('القسم')}</span>
            <select id="audit-category" value={category} onChange={(e) => { setCategory(e.target.value as AuditCategory | ''); setPage(0); }} className="min-h-11 w-full rounded-xl border border-[var(--border)] bg-[var(--surface-2)] px-3 text-sm font-bold text-[var(--text)]">
              {CATEGORIES.map((c) => <option key={c.value} value={c.value}>{translate(c.label)}</option>)}
            </select>
          </label>
          <label htmlFor="audit-role" className="grid min-w-0 gap-1 text-xs font-bold text-[var(--text-2)]">
            <span>{translate('الدور')}</span>
            <select id="audit-role" value={actorRole} onChange={(e) => { setActorRole(e.target.value as AuditActorRole | ''); setPage(0); }} className="min-h-11 w-full rounded-xl border border-[var(--border)] bg-[var(--surface-2)] px-3 text-sm font-bold text-[var(--text)]">
              {ROLES.map((r) => <option key={r.value} value={r.value}>{translate(r.label)}</option>)}
            </select>
          </label>
          <label htmlFor="audit-from" className="grid min-w-0 gap-1 text-xs font-bold text-[var(--text-2)]">
            <span>{translate('من تاريخ')}</span>
            <input id="audit-from" type="date" dir="ltr" value={from} max={to || undefined} onChange={(e) => { setFrom(e.target.value); setPage(0); }} aria-invalid={Boolean(rangeError) || undefined} aria-describedby={rangeError ? 'audit-range-error' : undefined} className="min-h-11 w-full rounded-xl border border-[var(--border)] bg-[var(--surface-2)] px-3 text-sm text-[var(--text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)] aria-[invalid=true]:border-[var(--destructive)]" />
          </label>
          <label htmlFor="audit-to" className="grid min-w-0 gap-1 text-xs font-bold text-[var(--text-2)]">
            <span>{translate('إلى تاريخ')}</span>
            <input id="audit-to" type="date" dir="ltr" value={to} min={from || undefined} onChange={(e) => { setTo(e.target.value); setPage(0); }} aria-invalid={Boolean(rangeError) || undefined} aria-describedby={rangeError ? 'audit-range-error' : undefined} className="min-h-11 w-full rounded-xl border border-[var(--border)] bg-[var(--surface-2)] px-3 text-sm text-[var(--text)] aria-[invalid=true]:border-[var(--destructive)]" />
          </label>
        </div>

        {rangeError && (
          <p id="audit-range-error" role="alert" className="rounded-xl border border-[var(--destructive)] bg-[color-mix(in_srgb,var(--destructive)_8%,transparent)] px-3 py-2 text-xs font-bold leading-5 text-[var(--destructive)]">{rangeError}</p>
        )}

        {activeFilters.length > 0 && (
          <div className="grid gap-2 border-t border-[var(--border)] pt-3" aria-label={translate('الفلاتر النشطة')}>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-bold text-[var(--text-muted)]">{translate('الفلاتر النشطة')}</span>
              {activeFilters.map((filter) => (
                <button key={filter.id} type="button" onClick={filter.clear} className="inline-flex min-h-11 max-w-full items-center gap-1.5 rounded-full border border-[var(--primary)]/30 bg-[var(--primary-soft)] px-3 text-xs font-bold text-primary dark:text-link" aria-label={translate('إزالة الفلتر: {p0}', { p0: filter.label })}>
                  <span className="truncate">{filter.label}</span><X size={14} aria-hidden="true" />
                </button>
              ))}
              <button type="button" onClick={clearFilters} className="min-h-11 rounded-xl px-2 text-xs font-bold text-[var(--text-muted)] underline underline-offset-4 hover:text-[var(--text)]">{translate('مسح الفلاتر')}</button>
            </div>
          </div>
        )}

        {!rangeError && query.data && !query.isError && total > 0 && (
          <p className="text-xs font-bold text-[var(--text-muted)]" aria-live="polite">{translatePlural(total, { ar: { zero: 'مفيش سجلات مطابقة', one: 'سجل واحد مطابق', two: 'سجلان مطابقان', few: '{count} سجلات مطابقة', many: '{count} سجل مطابق', other: '{count} سجل مطابق' }, en: { zero: 'No matching records', one: '{count} matching record', other: '{count} matching records' } })}</p>
        )}

        {query.isLoading && !rangeError && (
          <div className="grid gap-2" role="status" aria-busy="true" aria-label={translate('بنحمّل سجل التدقيق...')}>
            {[0, 1, 2].map((index) => (
              <div key={index} className="grid gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-3">
                <Skeleton className="h-4 w-32" />
                <Skeleton className="h-4 w-3/4" />
                <Skeleton className="h-3 w-1/2" />
              </div>
            ))}
          </div>
        )}

        {query.isError && <ErrorState message={errorMessage} onRetry={() => void query.refetch()} />}

        {!rangeError && !query.isLoading && !query.isError && rows.length === 0 && (
          <EmptyState
            level={3}
            title={hasFilters ? translate('لا توجد سجلات مطابقة للفلاتر الحالية') : translate('السجل فارغ لسه')}
            description={hasFilters
              ? translate('جرّب توسيع نطاق التاريخ أو مسح بعض الفلاتر عشان تلاقي عمليات أقدم.')
              : translate('أول ما يبدأ المشرفون يعدّلوا بيانات الفريق، العمليات هتظهر هنا تلقائياً.')}
            action={hasFilters ? <Button type="button" variant="secondary" onClick={clearFilters}>{translate('مسح الفلاتر')}</Button> : undefined}
          />
        )}

        <div className="grid gap-2">
          {visibleRows.map((row) => {
            const expanded = expandedId === row.id;
            const hasMeta = row.metadata && Object.keys(row.metadata).length > 0;
            const diff = getDiff(row);
            const metaEntries = metadataEntries(row);
            return (
              <article key={row.id} className="rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-3 text-sm">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className={`rounded-full border px-2 py-0.5 text-[11px] font-bold ${ROLE_TONES[row.actor_role] ?? ''}`}>{translate(ROLES.find((r) => r.value === row.actor_role)?.label ?? row.actor_role)}</span>
                      <span className="rounded-full border border-[var(--border)] bg-[var(--surface)] px-2 py-0.5 text-[11px] font-bold text-[var(--text-2)]" title={row.category}>{categoryLabel(row.category)}</span>
                      <span className="rounded-full bg-[var(--surface)] px-2 py-0.5 text-[11px] font-bold text-[var(--text-2)]" title={row.action}>{actionLabel(row.action)}</span>
                    </div>
                    <p className="mt-1.5 break-words font-bold text-[var(--text)]">{row.summary}</p>
                    <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                      {row.actor_email ? (
                        <button type="button" onClick={() => { setActorEmail(row.actor_email ?? ''); setPage(0); }} className="inline-flex min-h-11 max-w-full items-center rounded-md px-1 align-middle underline decoration-dotted underline-offset-4 hover:text-[var(--text)]" aria-label={translate('اعرض كل عمليات {p0}', { p0: row.actor_email })}><bdi dir="ltr" className="truncate">{row.actor_email}</bdi></button>
                      ) : <span>{translate('النظام')}</span>}
                      {' · '}<span>{formatDateTime(row.occurred_at)}</span>
                      {row.target_label ? <span> · {row.target_label}</span> : null}
                    </p>
                  </div>
                  {hasMeta && <button type="button" onClick={() => setExpandedId(expanded ? null : row.id)} className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 text-xs font-bold text-[var(--text-2)]" aria-expanded={expanded}>{expanded ? translate('طي التفاصيل') : translate('عرض التفاصيل')}{expanded ? <ChevronUp size={14} aria-hidden="true" /> : <ChevronDown size={14} aria-hidden="true" />}</button>}
                </div>
                {expanded && hasMeta && (
                  <div className="mt-3 grid gap-3 border-t border-[var(--border)] pt-3">
                    {diff.length > 0 ? (
                      <div className="grid gap-2" aria-label={translate('تفاصيل التغيير')}>
                        <div className="grid grid-cols-2 gap-2 text-xs font-bold text-[var(--text-muted)]"><span>{translate('قبل')}</span><span>{translate('بعد')}</span></div>
                        {diff.map((entry) => <div key={entry.path} className="grid gap-1 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-2"><code dir="ltr" className="font-mono text-[11px] text-[var(--text-2)]">{entry.path}</code><div className="grid gap-2 sm:grid-cols-2"><pre dir="ltr" className="overflow-x-auto whitespace-pre-wrap break-words rounded-md bg-red-50 p-2 font-mono text-xs text-red-900 dark:bg-red-950/30 dark:text-red-100">{formatDiffValue(entry.before)}</pre><pre dir="ltr" className="overflow-x-auto whitespace-pre-wrap break-words rounded-md bg-emerald-50 p-2 font-mono text-xs text-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-100">{formatDiffValue(entry.after)}</pre></div></div>)}
                      </div>
                    ) : null}
                    {metaEntries.length > 0 && (
                      <div className="grid gap-1.5" aria-label={translate('تفاصيل العملية')}>
                        <span className="text-xs font-bold text-[var(--text-muted)]">{translate('تفاصيل العملية')}</span>
                        <dl className="grid gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-2 sm:grid-cols-2">
                          {metaEntries.map((entry) => (
                            <div key={entry.key} className="grid min-w-0 gap-0.5">
                              <dt className="text-[11px] font-bold text-[var(--text-muted)]">{entry.label}</dt>
                              <dd className="break-words text-xs text-[var(--text)]">{entry.value}</dd>
                            </div>
                          ))}
                        </dl>
                      </div>
                    )}
                  </div>
                )}
              </article>
            );
          })}
        </div>

        {!rangeError && total > 0 && <div className="grid gap-3 border-t border-[var(--border)] pt-3">
          <p className="text-xs font-bold text-[var(--text-muted)]">{translate('عرض {p0}–{p1} من {p2}', { p0: firstResult, p1: lastResult, p2: total })}</p>
          <p className="text-xs leading-5 text-[var(--text-muted)]">{translate('الصفحة بتعرض حتى {p0} سجل — التصدير بيشمل الصفحة الحالية بس.', { p0: PAGE_SIZE })}</p>
          {pageCount > 1 && <div className="flex items-center justify-between gap-2 sm:justify-end"><Button type="button" variant="secondary" size="sm" disabled={page === 0} onClick={() => setPage((p) => Math.max(0, p - 1))}>{translate('السابق')}</Button><span className="min-w-28 text-center text-xs font-bold text-[var(--text-muted)]" aria-live="polite">{translate('صفحة {p0} من {p1}', { p0: page + 1, p1: pageCount })}</span><Button type="button" variant="secondary" size="sm" disabled={page >= pageCount - 1} onClick={() => setPage((p) => Math.min(pageCount - 1, p + 1))}>{translate('التالي')}</Button></div>}
        </div>}
      </Card>
    </section>
  );
}
