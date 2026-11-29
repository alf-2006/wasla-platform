import { useLocale } from '../../i18n';
import type { Member } from '../../types/db';
import { DeviceChips, ReadinessChip, WorkStatusChip } from './MemberCells';
import { Eye, ArrowDown, ArrowUp, ChevronsUpDown, MoreHorizontal, Pencil, Trash2 } from 'lucide-react';
import { OverflowMenu } from '../../components/ui/OverflowMenu';
import type { MemberSortKey } from './MemberCards';

export function MemberTable({
  members,
  selectedIds,
  allVisibleSelected,
  someVisibleSelected,
  sortKey,
  sortDirection,
  onSort,
  onToggle,
  onToggleAll,
  onView,
  onEdit,
  onDelete,
}: {
  members: Member[];
  selectedIds: Set<number>;
  allVisibleSelected: boolean;
  someVisibleSelected: boolean;
  sortKey: MemberSortKey;
  sortDirection: 'asc' | 'desc';
  onSort: (key: MemberSortKey) => void;
  onToggle: (id: number) => void;
  onToggleAll: () => void;
  onView: (member: Member) => void;
  onEdit: (member: Member) => void;
  onDelete: (member: Member) => void;
}) {
  const { t } = useLocale();
  const sortLabel = (key: MemberSortKey, label: string) => {
    const active = sortKey === key;
    const Icon = active ? sortDirection === 'asc' ? ArrowUp : ArrowDown : ChevronsUpDown;
    return <button type="button" onClick={() => onSort(key)} className="inline-flex min-h-11 items-center gap-1 rounded-md text-start hover:text-[var(--primary-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]" aria-label={`${t('رتّب حسب')} ${t(label)}`}>{t(label)}<Icon size={14} aria-hidden="true" /></button>;
  };
  return (
    <div className="member-table-shell" tabIndex={0} aria-label={t('جدول الأعضاء')}>
      <table className="member-table member-dir-table">
        <caption className="sr-only">{t('جدول الأعضاء')}</caption>
        <thead><tr>
          <th scope="col" className="member-col-check"><input type="checkbox" checked={allVisibleSelected} ref={(element) => { if (element) element.indeterminate = someVisibleSelected && !allVisibleSelected; }} onChange={onToggleAll} aria-label={t('حدد كل الأعضاء الظاهرين')} className="size-5 accent-[var(--primary)]" /></th>
          <th scope="col" className="member-col-member" aria-sort={sortKey === 'name' ? sortDirection === 'asc' ? 'ascending' : 'descending' : 'none'}>{sortLabel('name', 'العضو')}</th>
          <th scope="col" className="member-col-status" aria-sort={sortKey === 'status' ? sortDirection === 'asc' ? 'ascending' : 'descending' : 'none'}>{sortLabel('status', 'الحالة')}</th>
          <th scope="col" className="member-col-devices">{t('الأجهزة')}</th>
          <th scope="col" className="member-col-location" aria-sort={sortKey === 'residence' ? sortDirection === 'asc' ? 'ascending' : 'descending' : 'none'}>{sortLabel('residence', 'الموقع')}</th>
          <th scope="col" className="member-col-ready" aria-sort={sortKey === 'readiness' ? sortDirection === 'asc' ? 'ascending' : 'descending' : 'none'}>{sortLabel('readiness', 'الميدان')}</th>
          <th scope="col" className="member-col-actions">{t('الإجراءات')}</th>
        </tr></thead>
        <tbody>
          {members.map((member) => (
            <tr key={member.id} className={`member-dir-row ${selectedIds.has(member.id) ? 'is-selected' : ''}`}>
              <td className="member-col-check"><input type="checkbox" checked={selectedIds.has(member.id)} onChange={() => onToggle(member.id)} aria-label={`${t('حدد')} ${member.full_name}`} className="size-5 accent-[var(--primary)]" /></td>
              <td className="member-col-member"><button type="button" onClick={() => onView(member)} className="member-identity min-h-11 w-full text-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]"><span className="member-avatar" aria-hidden="true">{member.full_name.trim().charAt(0) || t('؟')}</span><span className="member-identity-copy"><span className="member-name member-full-name">{member.full_name}</span><span className="member-email" dir="ltr"><bdi>{member.email}</bdi></span></span><span className="sr-only"> — {t('اعرض الملف الشخصي')}</span></button></td>
              <td className="member-col-status"><WorkStatusChip status={member.work_status} /></td>
              <td className="member-col-devices"><DeviceChips device={member.device} /></td>
              <td className="member-col-location"><span className="member-location" title={member.residence || t('مش محدد')}>{member.residence || '—'}</span></td>
              <td className="member-col-ready"><ReadinessChip ready={Boolean(member.can_go_alexandria)} /></td>
              <td className="member-col-actions"><OverflowMenu label={`${t('خيارات')} ${member.full_name}`} icon={MoreHorizontal} items={[{ id: 'view', label: t('عرض التفاصيل'), icon: Eye, onSelect: () => onView(member) }, { id: 'edit', label: t('تعديل'), icon: Pencil, onSelect: () => onEdit(member) }, { type: 'separator', id: 'separator' }, { id: 'delete', label: t('مسح'), icon: Trash2, destructive: true, onSelect: () => onDelete(member) }]} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
