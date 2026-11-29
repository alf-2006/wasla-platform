import { translate, translatePlural, localeDirection, useLocale } from '../../i18n';
import { useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Plus, Search, StickyNote, X } from 'lucide-react';
import { useNotes, useDeleteNote } from './api';
import { useMembers } from '../members/api';
import { NotesList } from './NotesList';
import { NoteEditor } from './NoteEditor';
import { toast } from '../../store/toast';
import { handleSupabaseError } from '../../lib/errorHandler';
import { Modal } from '../../components/ui/Modal';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { PageHeader } from '../../components/ui/PageHeader';
import { normalizeArabic } from '../../lib/arabic';
import { ChipGroup, FilterChip } from '../../components/ui/FilterChip';

type TargetFilter = 'ALL' | 'GENERAL' | 'MEMBER';
const NOTES_PAGE_SIZE = 9;

type MemberFilter = number | null;

export default function NotesPage() {
  useLocale();
  const notesQuery = useNotes();
  const membersQuery = useMembers();
  const deleteNote = useDeleteNote();
  const [isEditorOpen, setIsEditorOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [targetFilter, setTargetFilter] = useState<TargetFilter>('ALL');
  const [memberFilter, setMemberFilter] = useState<MemberFilter>(null);
  const [currentPage, setCurrentPage] = useState(1);
  const [pendingDeleteId, setPendingDeleteId] = useState<number | null>(null);
  const notes = useMemo(() => notesQuery.data ?? [], [notesQuery.data]);
  const members = useMemo(() => membersQuery.data ?? [], [membersQuery.data]);

  // النتائج بعد البحث وفلتر العضو (قبل فلتر النوع) حتى تعكس عدادات التبويبات ما يُعرض فعلاً.
  const searchMatchedNotes = useMemo(() => {
    const needle = normalizeArabic(searchTerm);
    return notes.filter((note) => {
      if (memberFilter !== null && note.target_member_id !== memberFilter) return false;
      if (!needle) return true;
      return normalizeArabic(`${note.text} ${note.target_name ?? ''} ${note.author ?? ''}`).includes(needle);
    });
  }, [memberFilter, notes, searchTerm]);

  const counts = useMemo(() => ({
    ALL: searchMatchedNotes.length,
    GENERAL: searchMatchedNotes.filter((note) => !note.target_member_id).length,
    MEMBER: searchMatchedNotes.filter((note) => Boolean(note.target_member_id)).length,
  }), [searchMatchedNotes]);

  const filteredNotes = useMemo(() => searchMatchedNotes.filter((note) => {
    const isMemberTarget = Boolean(note.target_member_id);
    return targetFilter === 'ALL'
      || (targetFilter === 'GENERAL' && !isMemberTarget)
      || (targetFilter === 'MEMBER' && isMemberTarget);
  }), [searchMatchedNotes, targetFilter]);

  const pageCount = Math.max(1, Math.ceil(filteredNotes.length / NOTES_PAGE_SIZE));
  const visibleNotes = useMemo(() => {
    const start = (currentPage - 1) * NOTES_PAGE_SIZE;
    return filteredNotes.slice(start, start + NOTES_PAGE_SIZE);
  }, [currentPage, filteredNotes]);

  useEffect(() => {
    setCurrentPage(1);
  }, [memberFilter, searchTerm, targetFilter]);

  useEffect(() => {
    setCurrentPage((page) => Math.min(page, pageCount));
  }, [pageCount]);

  const confirmDeleteNote = async () => {
    if (pendingDeleteId == null) return;
    try {
      await deleteNote.mutateAsync(pendingDeleteId);
      toast.success(translate("اتمسحت الملاحظة."));
      setPendingDeleteId(null);
    } catch (cause) {
      toast.error(handleSupabaseError(cause).message || translate("معرفناش نمسح الملاحظة."));
    }
  };

  const tabs: Array<{ value: TargetFilter; label: string }> = [
    { value: 'ALL', label: 'الكل' },
    { value: 'GENERAL', label: 'عامة' },
    { value: 'MEMBER', label: 'لأعضاء' },
  ];

  const hasActiveFilter = Boolean(searchTerm.trim() || targetFilter !== 'ALL' || memberFilter !== null);
  const selectedMember = members.find((member) => member.id === memberFilter);
  const clearFilters = () => {
    setSearchTerm('');
    setTargetFilter('ALL');
    setMemberFilter(null);
  };
  const noteCountLabel = translatePlural(notes.length, {
    ar: {
      zero: 'مفيش ملاحظات',
      one: 'ملاحظة واحدة',
      two: 'ملاحظتين',
      few: '{count} ملاحظات',
      many: '{count} ملاحظة',
      other: '{count} ملاحظة',
    },
    en: {
      zero: 'No notes',
      one: '{count} note',
      other: '{count} notes',
    },
  });
  const closeEditor = () => setIsEditorOpen(false);

  return (
    <div className="grid grid-cols-1 gap-5" dir={localeDirection()}>
      <PageHeader
        icon={<StickyNote size={24} />}
        title={translate("سجل الملاحظات والتوجيهات")}
        description={notesQuery.isLoading ? translate("بنحمّل الملاحظات...") : translate("{p0} — توجيهات عامة وملاحظات موجهة للأعضاء.", {p0: noteCountLabel})}
        actions={<Button onClick={() => setIsEditorOpen(true)} icon={<Plus size={18} />} fullOnMobile>{translate("اكتب ملاحظة")}</Button>}
      />

      <Card className="grid gap-4 p-4 sm:p-5">
        <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_auto_auto] lg:items-center">
          <div className="relative min-w-0">
            <Search size={18} className="pointer-events-none absolute inset-y-0 start-3 my-auto text-[var(--text-muted)]" aria-hidden="true" />
            <input
              type="search"
              value={searchTerm}
              onChange={(event) => setSearchTerm(event.target.value)}
              placeholder={translate("دوّر في الملاحظات أو باسم العضو...")}
              aria-label={translate("البحث في الملاحظات")}
              className="min-h-11 w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] pe-12 ps-10 text-base placeholder:text-[var(--text-muted)] focus:border-[var(--primary)] focus:outline-none focus:ring-4 focus:ring-[var(--primary-soft)] [&::-webkit-search-cancel-button]:appearance-none [&::-webkit-search-decoration]:appearance-none sm:text-sm"
            />
            {searchTerm && (
              <button type="button" onClick={() => setSearchTerm('')} className="absolute inset-y-0 end-1.5 my-auto grid size-11 place-items-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--surface-2)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]" aria-label={translate("مسح البحث")}><X size={16} aria-hidden="true" /></button>
            )}
          </div>
          <label className="grid min-w-0 gap-1 text-xs font-semibold text-[var(--text-muted)]">
            <span>{translate("تصفية حسب العضو")}</span>
            <select
              value={memberFilter ?? ''}
              onChange={(event) => setMemberFilter(event.target.value ? Number(event.target.value) : null)}
              className="min-h-11 min-w-0 rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 text-sm font-semibold text-[var(--text)] focus:border-[var(--primary)] focus:outline-none focus:ring-4 focus:ring-[var(--primary-soft)] lg:min-w-48"
              aria-label={translate("تصفية الملاحظات حسب العضو")}
            >
              <option value="">{translate("كل الأعضاء")}</option>
              {members.map((member) => <option key={member.id} value={member.id}>{member.full_name}</option>)}
            </select>
          </label>
          <div className="grid grid-cols-3 gap-1 rounded-xl bg-[var(--surface-2)] p-1" role="group" aria-label={translate("فلترة الملاحظات")}>
            {tabs.map((tab) => {
              const active = targetFilter === tab.value;
              return (
                <button
                  key={tab.value}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setTargetFilter(tab.value)}
                  className={`inline-flex min-h-11 min-w-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-2 text-sm font-semibold transition-colors ${active ? 'bg-[var(--surface)] text-[var(--text)] shadow-[var(--shadow-sm)]' : 'text-[var(--text-2)] hover:text-[var(--text)]'}`}
                >
                  {translate(tab.label)}
                  <span className={`rounded-full px-1.5 font-mono text-xs tabular-nums ${active ? 'bg-[var(--primary-soft)] text-primary dark:text-link' : 'bg-[var(--surface)]'}`}>{counts[tab.value]}</span>
                </button>
              );
            })}
          </div>
        </div>
        {memberFilter !== null && targetFilter !== 'MEMBER' && (
          <p className="border-t border-[var(--border)] pt-3 text-xs font-semibold text-[var(--text-muted)]">{translate("فلتر العضو يعرض فقط الملاحظات الموجهة له، حتى لو كانت تبويب النوع على «الكل».")}</p>
        )}
      </Card>
      {hasActiveFilter && (
        <ChipGroup onClearAll={clearFilters} ariaLabel="الفلاتر المطبقة">
          {searchTerm.trim() && (
            <li className="list-none">
              <FilterChip label={translate('بحث: {p0}', { p0: searchTerm.trim() })} onRemove={() => setSearchTerm('')} />
            </li>
          )}
          {targetFilter !== 'ALL' && (
            <li className="list-none">
              <FilterChip label={translate('النوع: {p0}', { p0: translate(targetFilter === 'GENERAL' ? 'عامة' : 'لأعضاء') })} onRemove={() => setTargetFilter('ALL')} />
            </li>
          )}
          {memberFilter !== null && (
            <li className="list-none">
              <FilterChip label={translate('العضو: {p0}', { p0: selectedMember?.full_name ?? String(memberFilter) })} onRemove={() => setMemberFilter(null)} />
            </li>
          )}
        </ChipGroup>
      )}

      <NotesList
        notes={visibleNotes}
        isLoading={notesQuery.isLoading}
        isError={notesQuery.isError}
        isFiltered={hasActiveFilter}
        emptyAction={<Button onClick={() => setIsEditorOpen(true)} icon={<Plus size={17} />}>{translate("اكتب أول ملاحظة")}</Button>}
        filteredEmptyAction={<Button variant="secondary" onClick={clearFilters}>{translate("امسح الفلاتر")}</Button>}
        onRetry={() => { void notesQuery.refetch(); }}
        onDelete={setPendingDeleteId}
        pagination={pageCount > 1 ? (
          <nav className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-3 shadow-[var(--shadow-sm)]" aria-label={translate("صفحات الملاحظات")}>
            <span className="text-sm font-semibold text-[var(--text-muted)]">{translate("صفحة ")}{currentPage}{translate(" من ")}{pageCount}</span>
            <div className="flex items-center gap-2">
              <Button variant="secondary" className="px-3" onClick={() => setCurrentPage((page) => Math.max(1, page - 1))} disabled={currentPage === 1} icon={<ChevronRight size={17} aria-hidden="true" />}>{translate("السابق")}</Button>
              <Button variant="secondary" className="px-3" onClick={() => setCurrentPage((page) => Math.min(pageCount, page + 1))} disabled={currentPage === pageCount} icon={<ChevronLeft size={17} aria-hidden="true" />}>{translate("التالي")}</Button>
            </div>
          </nav>
        ) : undefined}
      />

      <NoteEditor
        isOpen={isEditorOpen}
        members={members}
        membersLoading={membersQuery.isLoading}
        membersError={membersQuery.isError}
        onRetryMembers={() => { void membersQuery.refetch(); }}
        onClose={closeEditor}
      />
      <Modal
        isOpen={pendingDeleteId != null}
        onClose={() => setPendingDeleteId(null)}
        title={translate("تمسح الملاحظة؟")}
        subtitle={translate("هتتمسح نهائي، ولو فيها نقط بونص أو خصم رصيد العضو هيتغيّر.")}
        maxWidth="sm"
        footer={
          <div className="grid grid-cols-2 gap-2 sm:flex sm:justify-end">
            <Button variant="secondary" onClick={() => setPendingDeleteId(null)}>{translate("إلغاء")}</Button>
            <Button variant="danger" onClick={() => void confirmDeleteNote()} isLoading={deleteNote.isPending} loadingText={translate("بنمسح...")}>{translate("مسح نهائي")}</Button>
          </div>
        }
      >
        <p className="text-sm leading-7 text-[var(--text-2)]">{translate("مينفعش ترجع في الإجراء ده.")}</p>
      </Modal>
    </div>
  );
}
