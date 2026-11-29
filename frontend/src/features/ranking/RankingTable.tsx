import { translate, useLocale } from '../../i18n';
import { Trophy, Medal, Award, User, Edit3 } from 'lucide-react';
import type { Member } from '../../types/db';
import type { RankedMember } from './RankingPodium';
import { bonusPointsLabel } from './RankingPodium';
import { formatDate } from '../../lib/dateUtils';
import { InfoTip } from '../../components/ui/Tooltip';

interface RankingTableProps {
  members: RankedMember[];
  onSelectMember?: (member: Member) => void;
  onAdjustBonus?: (member: Member) => void;
}

const INFINITE_BONUS_TIP = 'البونص غير المحدود يضع العضو قبل كل الأعضاء ذوي النقاط الرقمية. نقاطه المسجلة تظل محفوظة.';

function bonusClassFor(member: RankedMember) {
  if (member.bonus_infinite === true) return 'ranking-table__bonus--infinite';
  if (member.totalBonus > 0) return 'ranking-table__bonus--positive';
  if (member.totalBonus < 0) return 'ranking-table__bonus--negative';
  return 'ranking-table__bonus--zero';
}

function bonusLabel(member: RankedMember) {
  return member.bonus_infinite === true ? translate('∞ بونص غير محدود') : bonusPointsLabel(member.totalBonus);
}

/** معدل الإنجاز: «—» عند غياب التصنيف بدل «0%» المضلِّلة. */
function completionLabel(member: RankedMember) {
  return typeof member.completion_rank === 'number' && Number.isFinite(member.completion_rank)
    ? `${member.completion_rank}%`
    : '—';
}

function RankBadge({ rank }: { rank: number }) {
  useLocale();
  if (rank === 1) {
    return (
      <span role="img" className="ranking-medal--gold inline-flex size-8 shrink-0 items-center justify-center rounded-lg text-xs font-bold shadow-sm" aria-label={translate("المركز الأول")}>
        <Trophy size={14} aria-hidden="true" />
      </span>
    );
  }
  if (rank === 2) {
    return (
      <span role="img" className="ranking-medal--silver inline-flex size-8 shrink-0 items-center justify-center rounded-lg text-xs font-bold shadow-sm" aria-label={translate("المركز الثاني")}>
        <Medal size={14} aria-hidden="true" />
      </span>
    );
  }
  if (rank === 3) {
    return (
      <span role="img" className="ranking-medal--bronze inline-flex size-8 shrink-0 items-center justify-center rounded-lg text-xs font-bold shadow-sm" aria-label={translate("المركز الثالث")}>
        <Award size={14} aria-hidden="true" />
      </span>
    );
  }
  return (
    <span role="img" aria-label={translate("المركز {p0}", { p0: rank })} className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--surface-2)] font-mono text-xs font-bold tabular-nums text-[var(--text-2)]">
      {rank}
    </span>
  );
}

/**
 * موبايل (أقل من 768px): كارت مضغوط ~135px بدل تفكيك الجدول لصف لكل خانة (~500px).
 * الصف الأول: المركز + العضو (يفتح الملف) + تعديل البونص — الصف الثاني: شريط أرقام ثلاثي.
 */
function RankingMobileList({ members, onSelectMember, onAdjustBonus }: RankingTableProps) {
  useLocale();
  return (
    <ol
      className="grid min-w-0 grid-cols-1 gap-2.5 md:hidden"
      aria-label={translate("الترتيب الكامل")}
      start={members[0]?.rank ?? 1}
    >
      {members.map((member) => (
        <li key={member.id} className="min-w-0 rounded-[var(--radius-lg)] border border-[var(--border)] bg-[var(--surface)] p-3 shadow-[var(--shadow-sm)]">
          <div className="flex items-center gap-2.5">
            <RankBadge rank={member.rank} />
            <button
              type="button"
              onClick={() => onSelectMember?.(member)}
              className="flex min-h-11 min-w-0 flex-1 items-center gap-2.5 rounded-xl text-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
            >
              <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-[var(--primary-soft)] text-sm font-bold text-[var(--primary-text)]" aria-hidden="true">
                {member.full_name.trim().charAt(0) || <User size={16} />}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-bold text-[var(--text)]">{member.full_name}</span>
                <span className="block truncate font-mono text-[11px] text-[var(--text-muted)]" dir="ltr">{member.email}</span>
              </span>
              <span className="sr-only">{translate("الملف الشخصي")}</span>
            </button>
            {onAdjustBonus && (
              <button
                type="button"
                aria-label={translate("عدّل نقاط البونص لـ {p0}", {p0: (member.full_name)})}
                title={translate("تعديل البونص")}
                onClick={() => onAdjustBonus(member)}
                className="grid size-11 shrink-0 place-items-center rounded-xl bg-[var(--primary-soft)] text-[var(--primary-text)] transition-colors hover:bg-[var(--primary)] hover:text-white"
              >
                <Edit3 size={16} aria-hidden="true" />
              </button>
            )}
          </div>
          <dl className="mt-2.5 grid grid-cols-[minmax(0,1fr)_minmax(0,0.8fr)_minmax(0,1.3fr)] gap-1.5 text-center">
            <div className="min-w-0 rounded-lg bg-[var(--surface-2)] px-1.5 py-1.5">
              <dt className="text-[11px] font-bold text-[var(--text-2)]">{translate("البونص")}</dt>
              <dd className="mt-0.5">
                <span className={`ranking-table__bonus max-w-full justify-center whitespace-nowrap border px-1.5 py-0.5 text-[11px] ${bonusClassFor(member)}`} title={bonusLabel(member)}>
                  {member.bonus_infinite === true ? <><span role="img" aria-label={translate("∞ بونص غير محدود")}><span aria-hidden="true">∞</span><span className="sr-only">{translate("بونص غير محدود")}</span></span><InfoTip label="شرح البونص غير المحدود" content={translate(INFINITE_BONUS_TIP)} /></> : bonusLabel(member)}
                </span>
              </dd>
            </div>
            <div className="min-w-0 rounded-lg bg-[var(--surface-2)] px-1.5 py-1.5">
              <dt className="text-[11px] font-bold text-[var(--text-2)]">{translate("الإنجاز")}</dt>
              <dd className="mt-0.5 font-mono text-sm font-bold tabular-nums text-[var(--text)]">{completionLabel(member)}</dd>
            </div>
            <div className="min-w-0 rounded-lg bg-[var(--surface-2)] px-1.5 py-1.5">
              <dt className="text-[11px] font-bold text-[var(--text-2)]">{translate("الانضمام")}</dt>
              <dd className="mt-0.5 truncate text-xs font-semibold text-[var(--text-2)]" title={member.created_at ? formatDate(member.created_at, 'd MMMM yyyy') : undefined}>{member.created_at ? formatDate(member.created_at, 'MMM yyyy') : '—'}</dd>
            </div>
          </dl>
        </li>
      ))}
    </ol>
  );
}

export function RankingTable({ members, onSelectMember, onAdjustBonus }: RankingTableProps) {
  useLocale();
  if (members.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center rounded-[var(--radius-lg)] border border-[var(--border)] bg-[var(--surface)] p-10 text-center text-[var(--text-muted)] shadow-[var(--shadow-sm)]">
        <Trophy size={36} className="mb-3 text-[var(--primary-text)] opacity-30" aria-hidden="true" />
        <h3 className="mb-1 text-base font-bold text-[var(--text)]">{translate("مفيش أعضاء في الترتيب")}</h3>
        <p className="text-xs text-[var(--text-muted)]">{translate("ملقيناش أعضاء مطابقين لفلترة دلوقتي.")}</p>
      </div>
    );
  }

  return (
    <>
    <RankingMobileList members={members} onSelectMember={onSelectMember} onAdjustBonus={onAdjustBonus} />
    <div className="ranking-page__table-shell ranking-table-shell hidden w-full rounded-[var(--radius-lg)] md:block border border-[var(--border)] bg-[var(--surface)] shadow-[var(--shadow-sm)]">
      <table className="ranking-table data-table w-full text-start text-sm">
        <caption className="sr-only">{translate("الترتيب الكامل")}</caption>
        <thead className="bg-[var(--bg)] text-[var(--text-muted)]">
          <tr>
            {['الترتيب', 'العضو', 'نقاط البونص', 'معدل الإنجاز', 'تاريخ الانضمام', 'الإجراءات'].map((label) => (
              <th key={label} scope="col" className="font-bold">
                {translate(label)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {members.map((member) => {
            return (
              <tr key={member.id} className="group transition-colors hover:bg-[var(--bg)]">
                <td data-label={translate("الترتيب")} data-col="rank">
                  <span className="inline-flex items-center gap-1.5">
                    <RankBadge rank={member.rank} />
                  </span>
                </td>
                <td data-label={translate("العضو")} data-col="member">
                  <span className="ranking-table__member flex items-center gap-3">
                    <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-[var(--primary-soft)] text-sm font-bold text-[var(--primary-text)]" aria-hidden="true">
                      {member.full_name.trim().charAt(0) || <User size={16} />}
                    </span>
                    <span className="min-w-0">
                      {/* اسم العضو زر حقيقي: متاح بالفأرة ولوحة المفاتيح بدل onClick على الصف. */}
                      <button
                        type="button"
                        onClick={() => onSelectMember?.(member)}
                        className="ranking-table__member-name block text-start font-bold text-sm text-[var(--text)] underline-offset-4 transition-colors group-hover:text-[var(--primary-text)] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                      >
                        {member.full_name}
                      </button>
                      <span className="ranking-table__member-email block text-xs text-[var(--text-muted)]">
                        {member.email}
                      </span>
                    </span>
                  </span>
                </td>

                <td data-label={translate("نقاط البونص")} data-col="bonus">
                  <span className={`ranking-table__bonus border px-2.5 py-1 text-xs ${bonusClassFor(member)}`}>
                    {member.bonus_infinite === true ? <><span role="img" aria-label={translate("∞ بونص غير محدود")} className="inline-flex items-center gap-1.5"><span aria-hidden="true">∞</span><span>{translate("بونص غير محدود")}</span></span><InfoTip label="شرح البونص غير المحدود" content={translate(INFINITE_BONUS_TIP)} /></> : bonusLabel(member)}
                  </span>
                </td>

                <td data-label={translate("معدل الإنجاز")} data-col="completion" className="text-xs font-bold text-[var(--text-muted)]">
                  <span className="inline-flex items-center gap-1 font-semibold tabular-nums">
                    {completionLabel(member)}
                  </span>
                </td>

                <td data-label={translate("تاريخ الانضمام")} data-col="joined" className="whitespace-nowrap text-xs font-medium text-[var(--text-muted)]">
                  {member.created_at ? formatDate(member.created_at, 'd MMMM yyyy') : '—'}
                </td>

                <td data-label={translate("الإجراءات")} data-col="actions">
                  <span className="flex items-center gap-1.5 sm:justify-end">
                    <button
                      type="button"
                      aria-label={translate("اعرض الملف الشخصي لـ {p0}", {p0: (member.full_name)})}
                      title={translate("الملف الشخصي")}
                      onClick={() => onSelectMember?.(member)}
                      className="grid size-11 min-h-[44px] min-w-[44px] place-items-center rounded-xl border border-[var(--border)] bg-[var(--surface-2)] text-[var(--text-muted)] transition-colors hover:bg-[var(--surface)] hover:text-[var(--primary-text)]"
                    >
                      <User size={16} aria-hidden="true" />
                    </button>
                    {onAdjustBonus && (
                      <button
                        type="button"
                        aria-label={translate("عدّل نقاط البونص لـ {p0}", {p0: (member.full_name)})}
                        title={translate("تعديل البونص")}
                        onClick={() => onAdjustBonus(member)}
                        className="grid size-11 min-h-[44px] min-w-[44px] place-items-center rounded-xl bg-[var(--primary-soft)] text-[var(--primary-text)] transition-colors hover:bg-[var(--primary)] hover:text-white"
                      >
                        <Edit3 size={16} aria-hidden="true" />
                      </button>
                    )}
                  </span>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
    </>
  );
}
