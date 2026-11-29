import type { Member } from '../../types/db';

export type BonusRank = Pick<Member, 'bonus_infinite' | 'completion_rank' | 'created_at'> & { totalBonus: number };

export function compareTieBreakers(a: BonusRank, b: BonusRank): number {
  const aRank = a.completion_rank;
  const bRank = b.completion_rank;
  const aHasRank = typeof aRank === 'number' && Number.isFinite(aRank);
  const bHasRank = typeof bRank === 'number' && Number.isFinite(bRank);

  if (aHasRank && bHasRank) {
    if (bRank !== aRank) {
      // Higher completion_rank takes precedence (descending)
      return bRank - aRank;
    }
  } else if (aHasRank) {
    // Valid numeric rank takes precedence over unranked
    return -1;
  } else if (bHasRank) {
    // Unranked placed behind ranked
    return 1;
  }

  const aTime = a.created_at ? new Date(a.created_at).getTime() : 0;
  const bTime = b.created_at ? new Date(b.created_at).getTime() : 0;

  if (Number.isFinite(aTime) && Number.isFinite(bTime) && bTime !== aTime) {
    return bTime - aTime;
  }

  return 0;
}

export function compareMemberBonusRank(a: BonusRank, b: BonusRank): number {
  const aInfinite = a.bonus_infinite === true;
  const bInfinite = b.bonus_infinite === true;
  if (aInfinite !== bInfinite) return aInfinite ? -1 : 1;
  if (aInfinite) return compareTieBreakers(a, b);
  if (a.totalBonus !== b.totalBonus) return b.totalBonus - a.totalBonus;
  return compareTieBreakers(a, b);
}
