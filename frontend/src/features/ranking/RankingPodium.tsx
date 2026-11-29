import { translate, translatePlural, useLocale } from '../../i18n';
import { Trophy, Medal, Award, User } from 'lucide-react';
import type { Member } from '../../types/db';
import { formatSigned } from '../../lib/arabic';
import { InfoTip } from '../../components/ui/Tooltip';

export const BONUS_POINTS_FORMS = {
  ar: {
    zero: '0 نقطة',
    one: '{p0} نقطة',
    two: '{p0} نقطتين',
    few: '{p0} نقاط',
    many: '{p0} نقطة',
    other: '{p0} نقطة',
  },
  en: {
    zero: '0 points',
    one: '{p0} point',
    other: '{p0} points',
  },
};

/** «+15 نقطة» / «+15 points» بصيغة جمع صحيحة ورقم معزول الاتجاه. */
export function bonusPointsLabel(total: number): string {
  return translatePlural(Math.abs(total), BONUS_POINTS_FORMS, { p0: formatSigned(total) });
}

export interface RankedMember extends Member {
  totalBonus: number;
  rank: number;
}

interface RankingPodiumProps {
  topMembers: RankedMember[];
  onSelectMember?: (member: Member) => void;
  onAdjustBonus?: (member: Member) => void;
}

export function RankingPodium({ topMembers, onSelectMember, onAdjustBonus }: RankingPodiumProps) {
  useLocale();
  if (topMembers.length === 0) return null;

  // Podium order: Silver (#2), Gold (#1), Bronze (#3) for aesthetic balance
  const first = topMembers[0];
  const second = topMembers[1];
  const third = topMembers[2];

  const podiumSlots = [
    { member: second, rank: 2, label: 'المركز الثاني', medalClass: 'ranking-medal--silver', borderColor: 'ranking-podium__card--silver', icon: Medal },
    { member: first, rank: 1, label: 'المركز الأول', medalClass: 'ranking-medal--gold', borderColor: 'ranking-podium__card--gold', icon: Trophy },
    { member: third, rank: 3, label: 'المركز الثالث', medalClass: 'ranking-medal--bronze', borderColor: 'ranking-podium__card--bronze', icon: Award },
  ];

  return (
    <div className="ranking-podium">
      {podiumSlots.map(({ member, rank, label, medalClass, borderColor, icon: Icon }) => {
        if (!member) {
          return (
            <div
              key={`empty-${rank}`}
              className={`ranking-podium__card flex flex-col items-center justify-center border border-dashed border-[var(--border)] bg-[var(--surface-2)] p-5 text-[var(--text-muted)] ${rank === 1 ? 'ranking-podium__card--first' : ''}`}
            >
              <div className="mb-2 grid size-10 place-items-center rounded-full border border-[var(--border)] opacity-50">
                <Icon size={18} aria-hidden="true" />
              </div>
              <span className="text-xs font-bold">{translate(label)}</span>
              <span className="mt-1 text-[11px] text-[var(--text-muted)]">{translate("لسه فاضي")}</span>
            </div>
          );
        }

        return (
          <article
            key={member.id}
            aria-label={translate("{p0}، {p1}", {p0: (member.full_name), p1: (label)})}
            className={`ranking-podium__card group relative flex flex-col justify-between border bg-[var(--surface)] p-5 shadow-[var(--shadow-sm)] ${rank === 1 ? 'ranking-podium__card--first' : ''} ${borderColor}`}
          >
            <div className="flex items-center justify-between gap-2">
              <span role="img" className={`inline-flex size-9 shrink-0 items-center justify-center rounded-xl ${medalClass} text-sm font-bold shadow-sm`} aria-label={translate(label)}>
                {rank}
              </span>
              <span className="flex min-w-0 items-center gap-1 text-xs font-bold text-[var(--text-muted)]">
                <Icon size={14} aria-hidden="true" />
                <span className="truncate">{translate(label)}</span>
              </span>
            </div>

            <div className="ranking-podium__member my-4 flex min-w-0 flex-col items-center text-center">
              <div className="mb-2.5 grid size-14 shrink-0 place-items-center rounded-2xl border border-[var(--border)] bg-[var(--surface-2)] text-lg font-bold text-[var(--primary-text)]" aria-hidden="true">
                {member.full_name ? member.full_name.trim().charAt(0) : <User size={22} />}
              </div>
              <h3 className="ranking-podium__name w-full font-bold text-base text-[var(--text)] transition-colors group-hover:text-[var(--primary-text)]">
                {member.full_name}
              </h3>
              <span className="ranking-podium__email mt-0.5 w-full text-xs text-[var(--text-muted)]">
                {member.email}
              </span>

              <div className="ranking-podium__score mt-3 inline-flex max-w-full flex-wrap items-center justify-center gap-1.5 rounded-xl border px-3 py-1 text-sm font-bold">
                {member.bonus_infinite === true ? (
                  <>
                    <span aria-hidden="true">∞</span>
                    <span className="text-xs font-semibold">{translate("بونص غير محدود")}</span>
                    <InfoTip label="شرح البونص غير المحدود" content={translate("البونص غير المحدود يضع العضو قبل كل الأعضاء ذوي النقاط الرقمية. نقاطه المسجلة تظل محفوظة.")} />
                  </>
                ) : (
                  <span>{bonusPointsLabel(member.totalBonus)}</span>
                )}
              </div>
            </div>

            <div className="ranking-podium__actions flex items-center gap-2 border-t border-[var(--border)] pt-2">
              <button
                type="button"
                onClick={(event) => {
                  event.stopPropagation();
                  onSelectMember?.(member);
                }}
                aria-label={translate("اعرض الملف الشخصي لـ {p0}", {p0: (member.full_name)})}
                className="min-h-11 min-w-0 flex-1 rounded-lg border border-[var(--border)] bg-[var(--surface-2)] px-3 text-xs font-bold text-[var(--text)] transition-colors hover:bg-[var(--surface)]"
              >{translate("الملف الشخصي")}</button>
              {onAdjustBonus && (
                <button
                  type="button"
                  onClick={(event) => {
                    event.stopPropagation();
                    onAdjustBonus(member);
                  }}
                  aria-label={translate("تقييم {p0}", {p0: (member.full_name)})}
                  className="min-h-11 rounded-lg bg-[var(--primary)] px-3 text-xs font-bold text-white transition-colors hover:bg-[var(--primary-hover)]"
                >{translate("تقييم")}</button>
              )}
            </div>
          </article>
        );
      })}
    </div>
  );
}
