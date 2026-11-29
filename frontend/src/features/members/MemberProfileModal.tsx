import { translate, localeDirection, useLocale } from '../../i18n';
import { useMemo, useState } from 'react';
import {
  Laptop,
  MapPin,
  Phone,
  Award,
  CheckCircle2,
  XCircle,
  Edit2,
  Shield,
  FileText,
  Briefcase,
  Trash2,
  Tag,
  Crown,
  UsersRound,
  ReceiptText,
  ShieldOff,
  Trophy,
} from 'lucide-react';
import type { Member, MemberCustomField, Note } from '../../types/db';
import { formatCustomFieldValue, getMemberCustomFieldValue, useMemberCustomFields } from './customFieldsApi';
import { Modal } from '../../components/ui/Modal';
import { Button } from '../../components/ui/Button';
import { ErrorState } from '../../components/ui/ErrorState';
import { calculateBonus } from '../dashboard/metrics';
import { formatSigned } from '../../lib/arabic';
import { useAllMemberBadges } from '../badges/api';
import { EarnedBadgesInline } from '../badges/BadgesShowcase';
import { useActiveLeaves } from '../leaves/api';
import { BonusStatementPanel } from '../analytics/BonusStatementPanel';
import { formatDate } from '../../lib/dateUtils';
import { isMemberActive } from './memberDisplay';

interface MemberProfileModalProps {
  isOpen: boolean;
  member: Member | null;
  customFields?: MemberCustomField[];
  notes?: Note[];
  onClose: () => void;
  notesError?: boolean;
  onEdit?: (member: Member) => void;
  onAdjustBonus?: (member: Member) => void;
  onDelete?: (member: Member) => void;
  /** فرق العضو الداخلية (هجرة 0025) */
  teams?: { id: number; name: string; isLead: boolean }[];
}

export function MemberProfileModal({
  isOpen,
  member,
  customFields,
  notes = [],
  notesError = false,
  onClose,
  onEdit,
  onAdjustBonus,
  onDelete,
  teams,
}: MemberProfileModalProps) {
  useLocale();
  const [statementOpen, setStatementOpen] = useState(false);
  const { data: queriedFields } = useMemberCustomFields();
  const badgesQuery = useAllMemberBadges(isOpen);
  const activeLeavesQuery = useActiveLeaves(isOpen);
  const activeCustomFields = customFields ?? queriedFields ?? [];
  const bonus = useMemo(() => {
    if (!member) return 0;
    return calculateBonus(notes, member.id);
  }, [member, notes]);

  const memberNotes = useMemo(() => {
    if (!member) return [];
    return notes.filter((n) => n.target_member_id === member.id);
  }, [member, notes]);

  const memberBadges = useMemo(
    () => (member && badgesQuery.data ? badgesQuery.data.get(member.id) ?? [] : []),
    [member, badgesQuery.data],
  );
  const memberActiveLeave = useMemo(
    () => (member && activeLeavesQuery.data ? activeLeavesQuery.data.find((l) => l.member_id === member.id) ?? null : null),
    [member, activeLeavesQuery.data],
  );

  if (!member) return null;

  const d = (member.device || '').toLowerCase();
  const hasLaptop = d.includes('لاب') || d.includes('الاثنان') || d.includes('laptop');

  const customInfoItems = activeCustomFields.map((field) => {
    const rawVal = getMemberCustomFieldValue(member, field);
    const formatted = formatCustomFieldValue(field, rawVal);
    return {
      icon: Tag,
      label: field.label,
      val: formatted || translate('مش محدد'),
      dir: undefined,
      isAlex: false,
    };
  });

  const infoItems = [
    { icon: Phone, label: translate('رقم الهاتف'), val: member.phone || translate('مش متسجل'), dir: 'ltr' as const, isAlex: false },
    { icon: MapPin, label: translate('محل الإقامة'), val: member.residence || translate('مش محدد'), dir: undefined, isAlex: false },
    {
      icon: Laptop,
      label: translate('العتاد وجاهزية اللابتوب'),
      val: `${member.device || translate('بدون جهاز')} ${hasLaptop ? translate('(معاه لابتوب)') : ''}`,
      dir: undefined,
      isAlex: false,
    },
    {
      icon: member.can_go_alexandria ? CheckCircle2 : XCircle,
      label: translate('النزول لاجتماع الإسكندرية'),
      val: member.can_go_alexandria ? translate('جاهز للنزول الميداني') : translate('مش متاح دلوقتي'),
      dir: undefined,
      isAlex: true,
    },
    { icon: Briefcase, label: translate('ظروف العمل / الدراسة'), val: member.work_conditions || translate('مفيش تفاصيل'), dir: undefined, isAlex: false },
    { icon: Shield, label: translate('معدل الإنجاز'), val: typeof member.completion_rank === 'number' && Number.isFinite(member.completion_rank) ? `${member.completion_rank}%` : '—', dir: undefined, isAlex: false },
    ...customInfoItems,
  ];

  return (
    <>
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={translate("ملف العضو")}
      maxWidth="3xl"
      footer={(
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-between">
          {onDelete ? (
            <Button
              variant="secondary"
              onClick={() => {
                onClose();
                onDelete(member);
              }}
              icon={<Trash2 size={16} aria-hidden="true" />}
              fullOnMobile
              className="border-red-200 text-[var(--danger)] hover:border-red-300 hover:bg-red-50 dark:border-red-900/30 dark:hover:bg-red-950/30"
            >{translate("مسح العضو")}</Button>
          ) : <span />}
          <div className="flex flex-col-reverse gap-2 sm:flex-row">
            <Button variant="secondary" onClick={onClose} fullOnMobile>{translate("إغلاق")}</Button>
            {onEdit && (
              <Button
                onClick={() => {
                  onClose();
                  onEdit(member);
                }}
                icon={<Edit2 size={16} aria-hidden="true" />}
                fullOnMobile
              >{translate("تعديل البيانات")}</Button>
            )}
          </div>
        </div>
      )}
    >
      <div className="grid gap-5 text-start" dir={localeDirection()}>
        {/* Header Summary */}
        <div className="flex flex-col gap-4 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 flex-1 items-center gap-3">
            <div className="grid size-14 shrink-0 place-items-center rounded-2xl bg-[var(--primary)] text-xl font-black text-white">
              {member.full_name.trim().charAt(0)}
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="member-full-name min-w-0 text-lg font-black text-[var(--text)]">{member.full_name}</h3>
                <span
                  className={`rounded-md px-2 py-0.5 text-xs font-bold ${
                    isMemberActive(member.work_status)
                      ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                      : 'bg-[var(--surface-2)] text-[var(--text-muted)]'
                  }`}
                >
                  {isMemberActive(member.work_status) ? translate("نشط") : translate("غير نشط")}
                </span>
                {memberActiveLeave && (
                  <span className="inline-flex items-center gap-1 rounded-md bg-amber-100 px-2 py-0.5 text-xs font-bold text-amber-800 dark:bg-amber-950/50 dark:text-amber-200">
                    <ShieldOff size={12} aria-hidden="true" />
                    {translate("في إجازة حتى {p0}", { p0: formatDate(memberActiveLeave.end_date) })}
                  </span>
                )}
              </div>
              <p className="mt-0.5 truncate text-xs text-[var(--text-muted)]" dir="ltr">
                <bdi>{member.email}</bdi>
              </p>
            </div>
          </div>

          {/* Bonus Badge */}
          <div className="flex items-center gap-3 sm:flex-col sm:items-end">
            <div className="text-xs font-bold text-[var(--text-muted)]">{translate("رصيد التقييم (البونص)")}</div>
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`inline-flex items-center gap-1 rounded-xl border px-3 py-1 font-mono text-sm font-black ${
                  member.bonus_infinite === true
                    ? 'border-[var(--primary)] bg-[var(--primary-soft)] text-primary dark:text-link'
                    : bonus > 0
                    ? 'border-emerald-300 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300'
                    : bonus < 0
                    ? 'border-red-300 bg-red-50 text-red-700 dark:border-red-800 dark:bg-red-950/40 dark:text-red-300'
                    : 'border-[var(--border)] bg-[var(--surface)] text-[var(--text-muted)]'
                }`}
              >
                <Award size={15} />
                {member.bonus_infinite === true ? (
                  <span aria-label={translate("بونص غير محدود")}>{translate("بونص غير محدود")}</span>
                ) : (
                  translate('{p0} نقطة', { p0: formatSigned(bonus) })
                )}
              </span>
              <button
                type="button"
                onClick={() => setStatementOpen(true)}
                className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1 text-xs font-bold text-[var(--text-2)] hover:border-[var(--primary)] hover:text-[var(--primary-text)]"
              >
                <ReceiptText size={13} aria-hidden="true" />
                {translate("كشف البونص")}
              </button>
              {onAdjustBonus && (
                <button
                  type="button"
                  onClick={() => onAdjustBonus(member)}
                  className="min-h-11 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1 text-xs font-bold text-[var(--primary-text)] hover:bg-[var(--primary-soft)]"
                >{translate("تعديل")}</button>
              )}
            </div>
          </div>
        </div>

        {memberBadges.length > 0 && (
          <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3.5">
            <span className="mb-2 flex items-center gap-2 text-xs font-bold text-[var(--text-muted)]">
              <Trophy size={14} className="text-amber-600" aria-hidden="true" />
              {translate("الأوسمة والإنجازات ({p0})", { p0: memberBadges.length })}
            </span>
            <EarnedBadgesInline badges={memberBadges} maxVisible={8} />
          </div>
        )}

        {teams && (
          <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3.5">
            <span className="mb-2 flex items-center gap-2 text-xs font-bold text-[var(--text-muted)]">
              <UsersRound size={14} aria-hidden="true" />{translate("الفرق الداخلية ({p0})", { p0: teams.length })}
            </span>
            {teams.length ? (
              <ul className="flex flex-wrap gap-1.5">
                {teams.map((team) => (
                  <li key={team.id} className="inline-flex items-center gap-1 rounded-full bg-[var(--primary-soft)] px-2.5 py-1 text-xs font-bold text-primary dark:text-link">
                    {team.isLead && <Crown size={12} className="text-amber-500" aria-hidden="true" />}
                    {team.name}{team.isLead ? translate(" — المسؤول") : ''}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-xs text-[var(--text-muted)]">{translate("العضو ده مش في أي فريق داخلي لسه.")}</p>
            )}
          </div>
        )}
        {/* Info Grid */}
        <div className="grid gap-3 sm:grid-cols-2">
          {infoItems.map(({ icon: Icon, label, val, dir, isAlex }, idx) => (
            <div
              key={idx}
              className="flex items-center gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3"
            >
              <div
                className={`grid size-9 shrink-0 place-items-center rounded-lg ${
                  isAlex
                    ? member.can_go_alexandria
                      ? 'bg-emerald-500/10 text-emerald-600'
                      : 'bg-[var(--surface-2)] text-[var(--text-muted)]'
                    : 'bg-[var(--surface-2)] text-[var(--text-muted)]'
                }`}
              >
                <Icon size={17} />
              </div>
              <div className="min-w-0 flex-1">
                <span className="block text-xs font-bold text-[var(--text-muted)]">{label}</span>
                <span className="block break-words text-sm font-semibold text-[var(--text)]" dir={dir}>
                  {dir === 'ltr' ? <bdi>{val}</bdi> : val}
                </span>
              </div>
            </div>
          ))}
        </div>

        {/* Bio */}
        {member.bio && (
          <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3.5">
            <span className="block text-xs font-bold text-[var(--text-muted)]">{translate("نبذة / التخصص")}</span>
            <p className="mt-1 text-sm leading-relaxed text-[var(--text)]">{member.bio}</p>
          </div>
        )}

        {/* Team Notes */}
        {member.team_notes && (
          <div className="rounded-xl border border-[var(--border)] bg-[var(--primary-soft)] p-3.5">
            <span className="block text-xs font-bold text-[var(--primary-text)]">{translate("ملاحظات الإدارة على العضو")}</span>
            <p className="mt-1 text-sm leading-relaxed text-[var(--text)]">{member.team_notes}</p>
          </div>
        )}

        {/* Recent Notes Thread */}
        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3.5">
          <span className="mb-2 flex items-center gap-2 text-xs font-bold text-[var(--text-muted)]">
            <FileText size={14} aria-hidden="true" />{translate("سجل ملاحظات العضو ({p0})", { p0: memberNotes.length })}
          </span>
          {notesError ? (
            <ErrorState message={translate("معرفناش نحمّل ملاحظات العضو دلوقتي.")} />
          ) : memberNotes.length > 0 ? (
            <div
              tabIndex={0}
              role="region"
              aria-label={translate("سجل ملاحظات العضو")}
              className="max-h-36 divide-y divide-[var(--border)] overflow-y-auto focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
            >
              {memberNotes.slice(0, 5).map((n) => (
                <div key={n.id} className="py-2 text-xs">
                  <div className="flex items-center justify-between font-bold text-[var(--text-2)]">
                    <span>{n.author || translate('الإدارة')}</span>
                    <span className="text-[10px] text-[var(--text-muted)]">{n.date || ''}</span>
                  </div>
                  <p className="mt-0.5 text-[var(--text)]">{n.text}</p>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-xs text-[var(--text-muted)]">{translate("مفيش ملاحظات متسجلة للعضو ده لسه.")}</p>
          )}
        </div>

      </div>
    </Modal>

    <Modal
      isOpen={statementOpen}
      onClose={() => setStatementOpen(false)}
      title={translate("كشف حساب البونص — {p0}", { p0: member.full_name })}
      maxWidth="3xl"
    >
      <BonusStatementPanel
        memberId={member.id}
        memberName={member.full_name}
        memberEmail={member.email}
      />
    </Modal>
  </>
  );
}
