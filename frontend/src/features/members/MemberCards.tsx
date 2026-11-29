import { useLocale } from '../../i18n';
import type { Member, MemberCustomField } from '../../types/db';
import { formatCustomFieldValue, getMemberCustomFieldValue } from './customFieldsApi';
import { DeviceChips, ReadinessChip, WorkStatusChip } from './MemberCells';
import { parseBio } from './memberDisplay';
import { Crown, Eye, Mail, MapPin, MoreHorizontal, Pencil, Trash2, UsersRound } from 'lucide-react';
import { OverflowMenu } from '../../components/ui/OverflowMenu';

export type MemberSortKey = 'name' | 'status' | 'residence' | 'readiness' | 'rank';

export function MemberCards({
  members,
  customFields = [],
  onView,
  onEdit,
  onDelete,
  teamsIndex,
}: {
  teamsIndex?: Map<number, { id: number; name: string; isLead: boolean }[]>;
  members: Member[];
  customFields?: MemberCustomField[];
  onView: (member: Member) => void;
  onEdit: (member: Member) => void;
  onDelete: (member: Member) => void;
}) {
  const { t } = useLocale();
  const cardFields = customFields.filter((field) => field.show_in_card !== false).slice(0, 2);
  return (
    <ul className="member-card-grid" aria-label={t('قائمة الأعضاء')}>
      {members.map((member) => {
        const { specialization } = parseBio(member.bio);
        const memberTeams = teamsIndex?.get(member.id) ?? [];
        return (
          <li key={member.id} className="member-compact-card">
            <div className="flex min-w-0 items-start gap-3">
              <span className="member-avatar" aria-hidden="true">{member.full_name.trim().charAt(0) || t('؟')}</span>
              <div className="min-w-0 flex-1">
                <div className="flex min-w-0 items-start justify-between gap-2">
                  <button type="button" onClick={() => onView(member)} className="member-full-name min-h-11 min-w-0 flex-1 text-start text-base font-bold leading-6 text-[var(--text)] hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]" title={member.full_name}>
                    {member.full_name}<span className="sr-only"> — {t('اعرض الملف الشخصي')}</span>
                  </button>
                  <OverflowMenu
                    label={`${t('خيارات')} ${member.full_name}`}
                    icon={MoreHorizontal}
                    items={[
                      { id: 'view', label: t('عرض التفاصيل'), icon: Eye, onSelect: () => onView(member) },
                      { id: 'edit', label: t('تعديل'), icon: Pencil, onSelect: () => onEdit(member) },
                      { type: 'separator', id: 'separator' },
                      { id: 'delete', label: t('مسح'), icon: Trash2, destructive: true, onSelect: () => onDelete(member) },
                    ]}
                  />
                </div>
                <span className="mt-0.5 flex min-w-0 items-center gap-1.5 text-sm leading-6 text-[var(--text-muted)]"><Mail size={14} className="shrink-0" aria-hidden="true" /><span className="min-w-0 truncate font-mono text-xs" dir="ltr" title={member.email}><bdi>{member.email}</bdi></span></span>
                {specialization && <span className="block truncate text-sm text-[var(--text-2)]">{specialization}</span>}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 border-t border-[var(--border)] pt-3">
              <WorkStatusChip status={member.work_status} />
              <ReadinessChip ready={Boolean(member.can_go_alexandria)} />
              <DeviceChips device={member.device} />
            </div>
            <dl className="grid gap-1.5 text-sm">
              <div className="flex items-start justify-between gap-3"><dt className="flex shrink-0 items-center gap-1.5 text-xs font-semibold text-[var(--text-muted)]"><MapPin size={14} aria-hidden="true" />{t('الإقامة')}</dt><dd className="truncate text-end font-bold text-[var(--text-2)]">{member.residence || '—'}</dd></div>
              {teamsIndex && <div className="flex items-start justify-between gap-3"><dt className="flex shrink-0 items-center gap-1.5 text-xs font-semibold text-[var(--text-muted)]"><UsersRound size={14} aria-hidden="true" />{t('الفرق')}</dt><dd className="flex min-w-0 flex-wrap justify-end gap-1">{memberTeams.length ? memberTeams.map((team) => <span key={team.id} className="inline-flex max-w-full items-center gap-1 rounded-full bg-[var(--primary-soft)] px-2 py-0.5 text-[11px] font-bold text-primary dark:text-link" title={team.isLead ? t('مسؤول {p0}', { p0: team.name }) : team.name}>{team.isLead && <Crown size={11} className="shrink-0 text-amber-500" aria-hidden="true" />}<span className="truncate">{team.name}</span></span>) : <span className="font-bold text-[var(--text-muted)]">—</span>}</dd></div>}
              {cardFields.map((field) => <div key={field.id} className="flex items-start justify-between gap-3"><dt className="min-w-0 truncate text-xs font-semibold text-[var(--text-muted)]">{field.label}</dt><dd className="min-w-0 truncate text-end font-bold text-[var(--text-2)]">{formatCustomFieldValue(field, getMemberCustomFieldValue(member, field)) || '—'}</dd></div>)}
            </dl>
            <button type="button" onClick={() => onView(member)} className="inline-flex min-h-[var(--touch)] w-full items-center justify-center gap-1.5 rounded-[var(--radius-sm)] bg-[var(--primary-soft)] px-3 text-sm font-bold text-primary transition-colors hover:bg-[var(--primary)] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]"><Eye size={16} aria-hidden="true" />{t('اعرض الملف الشخصي')}</button>
          </li>
        );
      })}
    </ul>
  );
}
