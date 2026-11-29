import { localeDirection, useLocale } from '../../i18n';
import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { CheckCircle2, Link2, Settings2, UserCheck, UserPlus, Users } from 'lucide-react';
import type { Member, MemberInsert } from '../../types/db';
import { useMembers, useAddMember, useUpdateMember, useDeleteMember } from './api';
import { useTasks } from '../tasks/api';
import { isOverdue } from '../../lib/dateUtils';
import { useMemberCustomFields } from './customFieldsApi';
import { useNotes } from '../notes/api';
import { Button } from '../../components/ui/Button';
import { Drawer } from '../../components/ui/Drawer';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { CardSkeletons } from '../../components/ui/Skeleton';
import { ErrorState } from '../../components/ui/ErrorState';
import { EmptyState } from '../../components/ui/EmptyState';
import { PageHeader } from '../../components/ui/PageHeader';
import { MetricCard } from '../../components/ui/MetricCard';
import { SegmentedControl } from '../../components/ui/SegmentedControl';
import { EMPTY_MEMBER_FILTERS, MemberToolbar, countMemberFilters } from './MemberToolbar';
import { setMemberInternalTeams, useInternalTeams, INTERNAL_TEAMS_KEY } from '../teams/api';
import { buildTeamsWithMembers, memberMatchesTeamFilter, teamsByMember } from '../teams/teamUtils';
import { useQueryClient } from '@tanstack/react-query';
import type { MemberFiltersValue } from './MemberToolbar';
import { MemberCards, type MemberSortKey } from './MemberCards';
import { MemberTable } from './MemberTable';
import { MemberProfileModal } from './MemberProfileModal';
import { MemberEditor } from './MemberEditor';
import { MemberCustomFieldsModal } from './MemberCustomFieldsModal';
import { MemberInviteModal } from './MemberInviteModal';
import { MemberExcelActions } from './MemberExcelActions';
import { downloadMembersWorkbook } from './memberExcel';
import { sanitizeText, isValidEmail, isValidEgyptianPhone } from '../../lib/validators';
import { handleSupabaseError, logError } from '../../lib/errorHandler';
import { toast } from '../../store/toast';
import { isMemberActive } from './memberDisplay';

const emptyMember: MemberInsert = {
  email: '', full_name: '', completion_rank: null, team_notes: null, residence: '', work_conditions: '', bio: '', phone: '', device: 'لابتوب', gender: '', meeting_attendance: null, work_status: 'active', can_go_alexandria: false, custom_fields: {},
};
const PAGE_SIZES = [12, 24, 48] as const;
const DELETE_UNDO_MS = 5000;

/**
 * مؤقتات الحذف المؤجل على مستوى الوحدة (لا على مستوى المكوّن) حتى لا تُلغى
 * عند مغادرة الصفحة قبل انتهاء مدة التراجع — الحذف يُنفَّذ كما وعد المستخدم.
 */
const deleteTimers = new Map<number, number>();

type ViewMode = 'cards' | 'table';

export default function MembersPage() {
  const { t } = useLocale();
  const [searchParams, setSearchParams] = useSearchParams();
  const urlQuery = searchParams.get('q') ?? '';
  const urlFollowUp = searchParams.get('filter') === 'needs-follow-up';
  const query = useMembers();
  const tasksQuery = useTasks();
  const customFieldsQuery = useMemberCustomFields();
  const notesQuery = useNotes();
  const add = useAddMember();
  const update = useUpdateMember();
  const remove = useDeleteMember();
  const teamsQuery = useInternalTeams();
  const queryClient = useQueryClient();
  const [filters, setFilters] = useState<MemberFiltersValue>(() => ({ ...EMPTY_MEMBER_FILTERS, search: searchParams.get('q') ?? '', followUp: searchParams.get('filter') === 'needs-follow-up' }));
  const [teamIds, setTeamIds] = useState<number[]>([]);
  const [view, setView] = useState<ViewMode>(() => {
    try { return window.localStorage.getItem('wasla_members_view_v1') === 'table' ? 'table' : 'cards'; } catch { return 'cards'; }
  });
  const [sortKey, setSortKey] = useState<MemberSortKey>('name');
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('asc');
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [hiddenIds, setHiddenIds] = useState<Set<number>>(new Set());
  const [filterDrawerOpen, setFilterDrawerOpen] = useState(false);
  const [editing, setEditing] = useState<Member | null>(null);
  const [drawerMember, setDrawerMember] = useState<Member | null>(null);
  const [form, setForm] = useState<MemberInsert>(emptyMember);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [customFieldsModalOpen, setCustomFieldsModalOpen] = useState(false);
  const [inviteModalOpen, setInviteModalOpen] = useState(false);
  const [formError, setFormError] = useState('');
  const [deleteConfirmMember, setDeleteConfirmMember] = useState<Member | null>(null);
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState<number>(12);

  const members = query.data ?? [];
  const tasks = tasksQuery.data ?? [];
  const customFields = customFieldsQuery.data ?? [];
  const teams = useMemo(() => buildTeamsWithMembers(teamsQuery.data?.teams ?? [], teamsQuery.data?.memberships ?? [], members), [teamsQuery.data, members]);
  const teamsIndex = useMemo(() => teamsByMember(teams), [teams]);
  const teamsReady = teamsQuery.isSuccess;
  const followUpIds = useMemo(() => {
    const ids = new Set<number>();
    for (const task of tasks) {
      if (!task.has_deadline || !isOverdue(task.deadline_date)) continue;
      const assigned = task.assigned_to === 'ALL' ? members.map((member) => member.id) : Array.isArray(task.assigned_to) ? task.assigned_to.map(Number) : [];
      for (const id of assigned) {
        const status = task.tracking?.[String(id)]?.status;
        if (status !== 'approved' && status !== 'under_review') ids.add(id);
      }
    }
    return ids;
  }, [members, tasks]);

  useEffect(() => {
    try { window.localStorage.setItem('wasla_members_view_v1', view); } catch { /* storage can be unavailable */ }
  }, [view]);
  useEffect(() => {
    setFilters((current) => ({ ...current, search: urlQuery, followUp: urlFollowUp }));
  }, [urlQuery, urlFollowUp]);
  useEffect(() => { setPage(0); setSelectedIds(new Set()); }, [filters, pageSize, view]);

  const workConditions = useMemo(() => [...new Set(members.map((member) => member.work_conditions).filter((condition): condition is string => Boolean(condition)))], [members]);
  const visibleMembers = useMemo(() => members.filter((member) => {
    if (hiddenIds.has(member.id)) return false;
    const term = filters.search.trim().toLowerCase();
    const customValuesText = Object.values(member.custom_fields ?? {}).filter((value) => value !== null && value !== undefined).join(' ');
    const matchesText = !term || `${member.full_name} ${member.email} ${member.phone ?? ''} ${member.residence ?? ''} ${member.bio ?? ''} ${customValuesText}`.toLowerCase().includes(term);
    const matchesWorkConditions = filters.work_conditions === 'ALL' || member.work_conditions === filters.work_conditions;
    const matchesAccountStatus = filters.account_status === 'ALL' || isMemberActive(member.work_status) === (filters.account_status === 'ACTIVE');
    const matchesDevice = filters.device === 'ALL' || (member.device ?? '').includes(filters.device);
    const matchesAlexandria = filters.alexandria === 'ALL' || member.can_go_alexandria === (filters.alexandria === 'YES');
    const matchesTeam = memberMatchesTeamFilter(member.id, filters.team, teamsIndex);
    const matchesFollowUp = !filters.followUp || followUpIds.has(member.id);
    return matchesText && matchesWorkConditions && matchesAccountStatus && matchesDevice && matchesAlexandria && matchesTeam && matchesFollowUp;
  }), [filters, followUpIds, hiddenIds, members, teamsIndex]);
  const sortedMembers = useMemo(() => {
    const result = [...visibleMembers];
    result.sort((a, b) => {
      const av = sortKey === 'name' ? a.full_name : sortKey === 'status' ? (isMemberActive(a.work_status) ? 1 : 0) : sortKey === 'residence' ? a.residence ?? '' : sortKey === 'readiness' ? (a.can_go_alexandria ? 1 : 0) : a.completion_rank ?? 0;
      const bv = sortKey === 'name' ? b.full_name : sortKey === 'status' ? (isMemberActive(b.work_status) ? 1 : 0) : sortKey === 'residence' ? b.residence ?? '' : sortKey === 'readiness' ? (b.can_go_alexandria ? 1 : 0) : b.completion_rank ?? 0;
      const compared = typeof av === 'number' && typeof bv === 'number' ? av - bv : String(av).localeCompare(String(bv), 'ar');
      return (sortDirection === 'asc' ? 1 : -1) * compared;
    });
    return result;
  }, [sortDirection, sortKey, visibleMembers]);
  const totalPages = Math.max(1, Math.ceil(sortedMembers.length / pageSize));
  const safePage = Math.min(page, totalPages - 1);
  const pageMembers = sortedMembers.slice(safePage * pageSize, safePage * pageSize + pageSize);
  const rangeStart = sortedMembers.length ? safePage * pageSize + 1 : 0;
  const rangeEnd = Math.min(sortedMembers.length, safePage * pageSize + pageSize);
  const activeCount = members.filter((member) => isMemberActive(member.work_status)).length;
  const readyCount = members.filter((member) => member.can_go_alexandria).length;
  const hasActiveFilters = Boolean(filters.search.trim()) || countMemberFilters(filters) > 0;
  const allVisibleSelected = pageMembers.length > 0 && pageMembers.every((member) => selectedIds.has(member.id));
  const someVisibleSelected = pageMembers.some((member) => selectedIds.has(member.id));

  const openNew = () => { setEditing(null); setForm({ ...emptyMember, custom_fields: {} }); setTeamIds([]); setFormError(''); setDialogOpen(true); };
  useEffect(() => {
    if (searchParams.get('new') !== '1') return;
    openNew();
    const next = new URLSearchParams(searchParams);
    next.delete('new');
    setSearchParams(next, { replace: true });
  }, [searchParams, setSearchParams]);
  const openEdit = (member: Member) => {
    setDrawerMember(null); setEditing(member); setTeamIds((teamsIndex.get(member.id) ?? []).map((team) => team.id)); setForm({ email: member.email, full_name: member.full_name, completion_rank: member.completion_rank, team_notes: member.team_notes, residence: member.residence ?? '', work_conditions: member.work_conditions ?? '', bio: member.bio ?? '', phone: member.phone ?? '', device: member.device ?? 'لابتوب', gender: member.gender ?? '', meeting_attendance: member.meeting_attendance, work_status: member.work_status ?? '', can_go_alexandria: member.can_go_alexandria, custom_fields: { ...member.custom_fields } }); setFormError(''); setDialogOpen(true);
  };
  const save = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault(); setFormError('');
    const trimmedName = sanitizeText(form.full_name.trim()); const trimmedEmail = form.email.trim().toLowerCase();
    if (!trimmedName || !trimmedEmail) { setFormError(t('الاسم والبريد الإلكتروني لازم يتكتبوا.')); return; }
    if (!isValidEmail(trimmedEmail)) { setFormError(t('البريد الإلكتروني مش صالح. لازم يكون فيه @ ونطاق صحيح.')); return; }
    const trimmedPhone = (form.phone || '').trim(); if (trimmedPhone && !isValidEgyptianPhone(trimmedPhone)) { setFormError(t('رقم الهاتف مش صالح. استخدم رقم مصري صحيح: 01xxxxxxxxx أو +20xxxxxxxxxx.')); return; }
    try {
      const cleanedForm: MemberInsert = { ...form, full_name: trimmedName, email: trimmedEmail, phone: trimmedPhone || null, bio: sanitizeText(form.bio || ''), work_status: form.work_status ? form.work_status : null, custom_fields: form.custom_fields ?? {} };
      const saved = editing ? await update.mutateAsync({ id: editing.id, ...cleanedForm }) : await add.mutateAsync(cleanedForm);
      if (teamsReady) { const before = (teamsIndex.get(saved.id) ?? []).map((team) => team.id).sort((a, b) => a - b).join(','); const after = [...new Set(teamIds)].sort((a, b) => a - b).join(','); if (before !== after) { await setMemberInternalTeams(saved.id, teamIds); await queryClient.invalidateQueries({ queryKey: INTERNAL_TEAMS_KEY }); } }
      setDialogOpen(false); toast.success(editing ? t('بيانات العضو اتحفظت بنجاح.') : t('العضو الجديد اتسجّل بنجاح.'));
    } catch (cause) { logError(cause, 'MembersPage.save'); setFormError(handleSupabaseError(cause).message); }
  };
  const queueDelete = (member: Member) => {
    setDrawerMember(null); setHiddenIds((current) => new Set(current).add(member.id)); setSelectedIds((current) => { const next = new Set(current); next.delete(member.id); return next; });
    const timer = window.setTimeout(() => {
      deleteTimers.delete(member.id);
      void remove.mutateAsync(member.id).then(() => undefined, (cause: unknown) => {
        setHiddenIds((current) => { const next = new Set(current); next.delete(member.id); return next; });
        toast.error(handleSupabaseError(cause).message || t('معرفناش نمسح العضو.'));
      });
    }, DELETE_UNDO_MS);
    deleteTimers.set(member.id, timer);
    toast.undo(t('{p0} اتمسح.', { p0: member.full_name }), () => { const pending = deleteTimers.get(member.id); if (pending) window.clearTimeout(pending); deleteTimers.delete(member.id); setHiddenIds((current) => { const next = new Set(current); next.delete(member.id); return next; }); toast.info(t('اتلغى الحذف.')); });
  };
  /** العضو اللي عنده مهام مسندة أو ملاحظات بياخد تأكيد صريح قبل الحذف (مع إمكانية التراجع زي المعتاد). */
  const hasLinkedData = (member: Member) => {
    const hasNotes = (notesQuery.data ?? []).some((note) => note.target_member_id === member.id);
    const hasTasks = tasks.some((task) => task.assigned_to === 'ALL' || (Array.isArray(task.assigned_to) && task.assigned_to.map(Number).includes(member.id)));
    return hasNotes || hasTasks;
  };
  const requestDelete = (member: Member) => {
    if (hasLinkedData(member)) {
      setDrawerMember(null);
      setDeleteConfirmMember(member);
      return;
    }
    queueDelete(member);
  };
  const toggleSelected = (id: number) => setSelectedIds((current) => { const next = new Set(current); if (next.has(id)) next.delete(id); else next.add(id); return next; });
  const toggleAll = () => setSelectedIds((current) => { const next = new Set(current); if (allVisibleSelected) pageMembers.forEach((member) => next.delete(member.id)); else pageMembers.forEach((member) => next.add(member.id)); return next; });
  const onSort = (key: MemberSortKey) => { if (sortKey === key) setSortDirection((direction) => direction === 'asc' ? 'desc' : 'asc'); else { setSortKey(key); setSortDirection('asc'); } };
  const selectedMembers = members.filter((member) => selectedIds.has(member.id));
  const exportSelected = () => { void downloadMembersWorkbook(selectedMembers, customFields).then(() => toast.success(t('تم تصدير الأعضاء المحددين.')), (cause: unknown) => toast.error(cause instanceof Error ? cause.message : t('فشل تصدير ملف Excel.'))); };

  return (
    <section className="flex min-w-0 w-full flex-col gap-5" id="page-members" dir={localeDirection()}>
      <PageHeader icon={<Users size={24} />} title={t('دليل الأعضاء وجاهزيتهم')} description={<>{t('كل بيانات الفريق في مكان واحد: حالة العمل، الأجهزة، الحقول الإضافية والاستعداد للنزول.')}<span className="mx-1 font-mono font-bold tabular-nums text-primary dark:text-link">{members.length}</span>{t('عضو مسجّل.')}</>} actions={<><Button onClick={openNew} icon={<UserPlus size={18} aria-hidden="true" />} fullOnMobile>{t('إضافة عضو')}</Button><Button variant="secondary" onClick={() => setInviteModalOpen(true)} icon={<Link2 size={17} aria-hidden="true" />} fullOnMobile>{t('رابط تسجيل عضو')}</Button></>} />
      <div className="member-kpi-strip" role="group" aria-label={t('ملخص الأعضاء')}>
        <MetricCard title="إجمالي الأعضاء" shortLabel="الإجمالي" value={query.isLoading ? '—' : members.length} description={t('الأعضاء الظاهرون في الدليل قبل التصفية')} icon={<Users size={18} />} tone="brand" />
        <MetricCard title="أعضاء نشطون" shortLabel="نشطون" value={query.isLoading ? '—' : activeCount} description={t('حسابات متاحة للعمل والمتابعة')} icon={<UserCheck size={18} />} tone="success" />
        <MetricCard title="جاهزون للنزول" shortLabel="جاهزون" value={query.isLoading ? '—' : readyCount} description={t('حسب جاهزية الإسكندرية المسجلة')} icon={<CheckCircle2 size={18} />} tone="warning" />
      </div>
      <div className="sm:hidden"><MemberToolbar mode="mobile" workConditions={workConditions} value={filters} onChange={setFilters} teams={teams} resultCount={sortedMembers.length} totalCount={members.length} onOpenFilters={() => setFilterDrawerOpen(true)} /></div>
      <section className="member-tools-card hidden sm:block" aria-labelledby="members-tools-title"><div className="mb-4 flex flex-col gap-2 border-b border-[var(--border)] pb-4 lg:flex-row lg:items-center lg:justify-between"><div><h2 id="members-tools-title" className="text-base font-bold text-[var(--text)]">{t('ابحث وصَفِّ الدليل')}</h2><p className="mt-1 text-sm text-[var(--text-muted)]">{t('استخدم أكثر من فلتر للوصول للعضو المطلوب بسرعة.')}</p></div><div className="grid w-full grid-cols-2 gap-2 lg:w-auto lg:flex lg:flex-wrap"><Button variant="secondary" onClick={() => setCustomFieldsModalOpen(true)} icon={<Settings2 size={16} aria-hidden="true" />} fullOnMobile>{t('الحقول المخصصة')}{customFields.length > 0 ? ` (${customFields.length})` : ''}</Button><MemberExcelActions members={members} customFields={customFields} /></div></div><MemberToolbar workConditions={workConditions} value={filters} onChange={setFilters} teams={teams} resultCount={sortedMembers.length} totalCount={members.length} /></section>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"><SegmentedControl ariaLabel="طريقة عرض الأعضاء" value={view} onChange={(next) => setView(next as ViewMode)} options={[{ value: 'cards', label: 'بطاقات', icon: Users }, { value: 'table', label: 'جدول', icon: Settings2 }]} /><div className="flex items-center gap-3 text-sm font-bold text-[var(--text-2)]"><span>{t('النتائج: ')}{sortedMembers.length}</span>{selectedIds.size > 0 && <span className="text-primary dark:text-link">{t('محدد: ')}{selectedIds.size}</span>}</div></div>
      {selectedIds.size > 0 && <div className="member-bulk-bar" role="region" aria-label={t('إجراءات جماعية')}><strong>{tPluralSelected(selectedIds.size, t)}</strong><Link to={`/admin/tasks?new=1&members=${selectedMembers.map((member) => member.id).join(',')}`} className="member-bulk-action">{t('كلّف بمهمة')}</Link><button type="button" onClick={exportSelected} className="member-bulk-action">{t('صدّر المحدد')}</button><button type="button" onClick={() => setSelectedIds(new Set())} className="member-bulk-action">{t('إلغاء التحديد')}</button></div>}
      <div className="min-w-0 w-full">{query.isLoading ? <CardSkeletons count={6} /> : query.isError ? <ErrorState message={t('معرفناش نحمّل سجلات الأعضاء.')} onRetry={() => { void query.refetch(); }} /> : sortedMembers.length ? <>{view === 'cards' ? <MemberCards members={pageMembers} customFields={customFields} onView={setDrawerMember} onEdit={openEdit} onDelete={requestDelete} teamsIndex={teamsReady ? teamsIndex : undefined} /> : <MemberTable members={pageMembers} selectedIds={selectedIds} allVisibleSelected={allVisibleSelected} someVisibleSelected={someVisibleSelected} sortKey={sortKey} sortDirection={sortDirection} onSort={onSort} onToggle={toggleSelected} onToggleAll={toggleAll} onView={setDrawerMember} onEdit={openEdit} onDelete={requestDelete} />}<nav className="member-pagination" aria-label={t('التنقل بين الصفحات')}><label className="flex min-h-[var(--touch)] items-center gap-2 text-sm font-bold text-[var(--text-muted)]" htmlFor="member-page-size">{t('لكل صفحة')}<select id="member-page-size" value={pageSize} onChange={(event) => setPageSize(Number(event.target.value))} className="h-[var(--touch)] rounded-[var(--radius-sm)] border border-[var(--border)] bg-[var(--surface-2)] px-3 text-sm font-bold text-[var(--text)]">{PAGE_SIZES.map((size) => <option key={size} value={size}>{size}</option>)}</select></label><p className="text-sm font-bold tabular-nums text-[var(--text-muted)]" role="status">{rangeStart}–{rangeEnd} {t('من')} {sortedMembers.length}</p><div className="flex items-center gap-2"><button type="button" className="member-page-btn" onClick={() => setPage((current) => Math.max(0, current - 1))} disabled={safePage === 0} aria-label={t('الصفحة السابقة')}>‹</button><span className="text-sm font-bold tabular-nums">{safePage + 1} / {totalPages}</span><button type="button" className="member-page-btn" onClick={() => setPage((current) => Math.min(totalPages - 1, current + 1))} disabled={safePage >= totalPages - 1} aria-label={t('الصفحة التالية')}>›</button></div></nav></> : members.length === 0 ? <EmptyState level={2} title={t('لسه مفيش أعضاء')} description={t('أضف أول عضو يدويًا أو شارك رابط تسجيل محمي مع العضو الجديد.')} action={<Button onClick={openNew} icon={<UserPlus size={16} />} className="mt-2">{t('إضافة عضو')}</Button>} /> : <EmptyState level={2} title={t('مفيش أعضاء مطابقين')} description={t('جرّب تغيير كلمات البحث أو الفلاتر الحالية لعرض نتائج أخرى.')} action={hasActiveFilters ? <Button variant="secondary" onClick={() => setFilters(EMPTY_MEMBER_FILTERS)} className="mt-2">{t('عرض كل الأعضاء')}</Button> : undefined} />}</div>
      <Drawer isOpen={filterDrawerOpen} onClose={() => setFilterDrawerOpen(false)} side="bottom" title={t('فلترة الأعضاء')} footer={<Button fullOnMobile onClick={() => setFilterDrawerOpen(false)}>{t('عرض النتائج')} ({sortedMembers.length})</Button>}><MemberToolbar mode="sheet" workConditions={workConditions} value={filters} onChange={setFilters} teams={teams} resultCount={sortedMembers.length} totalCount={members.length} /></Drawer>
      <MemberProfileModal isOpen={Boolean(drawerMember)} member={drawerMember} customFields={customFields} notes={notesQuery.data ?? []} notesError={notesQuery.isError} onClose={() => setDrawerMember(null)} onEdit={openEdit} onDelete={requestDelete} teams={teamsReady && drawerMember ? teamsIndex.get(drawerMember.id) ?? [] : undefined} />
      <MemberEditor isOpen={dialogOpen} isSaving={add.isPending || update.isPending} member={editing} value={form} customFields={customFields} error={formError} onChange={setForm} onClose={() => setDialogOpen(false)} onSubmit={save} onManageCustomFields={() => setCustomFieldsModalOpen(true)} teams={teamsReady ? teams : undefined} selectedTeamIds={teamIds} onTeamIdsChange={setTeamIds} onOpenInviteModal={() => { setDialogOpen(false); setInviteModalOpen(true); }} />
      <MemberCustomFieldsModal isOpen={customFieldsModalOpen} fields={customFields} members={members} onClose={() => setCustomFieldsModalOpen(false)} />
      <MemberInviteModal isOpen={inviteModalOpen} onClose={() => { setInviteModalOpen(false); void query.refetch(); }} />
      <ConfirmDialog
        isOpen={Boolean(deleteConfirmMember)}
        onClose={() => setDeleteConfirmMember(null)}
        onConfirm={() => { const target = deleteConfirmMember; setDeleteConfirmMember(null); if (target) queueDelete(target); }}
        title={t('مسح العضو')}
        itemName={deleteConfirmMember?.full_name}
        description={t('العضو ده عنده مهام أو ملاحظات مرتبطة بيه. مسحه مش هيمسح المهام، بس هيتشال من دليل الأعضاء — وتقدر ترجّعه من زر التراجع خلال ثوانٍ.')}
        confirmLabel={t('مسح العضو')}
      />
    </section>
  );
}

function tPluralSelected(count: number, t: (source: string, params?: Record<string, string | number | boolean | null | undefined>) => string): string {
  return count === 1 ? t('عضو واحد متحدد') : t('{count} أعضاء متحددين', { count });
}
