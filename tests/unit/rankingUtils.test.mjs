import test from 'node:test';
import assert from 'node:assert/strict';

// Direct ESM import of actual production functions
import {
  compareTieBreakers,
  compareMemberBonusRank,
} from '../../frontend/src/features/ranking/rankingUtils.ts';

test('BUG-02: Higher completion_rank must rank ahead of lower completion_rank (descending)', () => {
  const highRank = {
    bonus_infinite: false,
    totalBonus: 100,
    completion_rank: 10,
    created_at: '2026-01-01T00:00:00Z',
  };
  const lowRank = {
    bonus_infinite: false,
    totalBonus: 100,
    completion_rank: 5,
    created_at: '2026-01-01T00:00:00Z',
  };

  // highRank (10) should precede lowRank (5): cmp(highRank, lowRank) < 0
  assert.equal(compareTieBreakers(highRank, lowRank) < 0, true);
  assert.equal(compareTieBreakers(lowRank, highRank) > 0, true);
  assert.equal(compareMemberBonusRank(highRank, lowRank) < 0, true);
  assert.equal(compareMemberBonusRank(lowRank, highRank) > 0, true);
});

test('BUG-02: Rank 0 versus a positive rank treats 0 as a valid numeric rank behind positive rank', () => {
  const rankZero = {
    bonus_infinite: false,
    totalBonus: 50,
    completion_rank: 0,
    created_at: '2026-01-01T00:00:00Z',
  };
  const rankPositive = {
    bonus_infinite: false,
    totalBonus: 50,
    completion_rank: 3,
    created_at: '2026-01-01T00:00:00Z',
  };

  // Positive rank (3) must precede rank 0: cmp(rankPositive, rankZero) < 0
  assert.equal(compareTieBreakers(rankPositive, rankZero) < 0, true);
  assert.equal(compareTieBreakers(rankZero, rankPositive) > 0, true);
  assert.equal(compareMemberBonusRank(rankPositive, rankZero) < 0, true);
  assert.equal(compareMemberBonusRank(rankZero, rankPositive) > 0, true);
});

test('BUG-02: Rank 0 versus null treats 0 as valid rank that ranks ahead of unranked (null)', () => {
  const rankZero = {
    bonus_infinite: false,
    totalBonus: 50,
    completion_rank: 0,
    created_at: '2026-01-01T00:00:00Z',
  };
  const rankNull = {
    bonus_infinite: false,
    totalBonus: 50,
    completion_rank: null,
    created_at: '2026-01-01T00:00:00Z',
  };

  // Rank 0 is ranked, null is unranked -> rankZero must precede rankNull: cmp(rankZero, rankNull) < 0
  assert.equal(compareTieBreakers(rankZero, rankNull) < 0, true);
  assert.equal(compareTieBreakers(rankNull, rankZero) > 0, true);
  assert.equal(compareMemberBonusRank(rankZero, rankNull) < 0, true);
  assert.equal(compareMemberBonusRank(rankNull, rankZero) > 0, true);
});

test('BUG-02: Null versus a valid positive rank ranks unranked (null) behind valid rank', () => {
  const rankNull = {
    bonus_infinite: false,
    totalBonus: 50,
    completion_rank: null,
    created_at: '2026-01-01T00:00:00Z',
  };
  const rankSeven = {
    bonus_infinite: false,
    totalBonus: 50,
    completion_rank: 7,
    created_at: '2026-01-01T00:00:00Z',
  };

  assert.equal(compareTieBreakers(rankNull, rankSeven) > 0, true);
  assert.equal(compareTieBreakers(rankSeven, rankNull) < 0, true);
  assert.equal(compareMemberBonusRank(rankNull, rankSeven) > 0, true);
  assert.equal(compareMemberBonusRank(rankSeven, rankNull) < 0, true);
});

test('BUG-02: Equal ranks fall back deterministically to created_at timestamps', () => {
  const olderMember = {
    bonus_infinite: false,
    totalBonus: 50,
    completion_rank: 4,
    created_at: '2026-01-01T00:00:00Z',
  };
  const newerMember = {
    bonus_infinite: false,
    totalBonus: 50,
    completion_rank: 4,
    created_at: '2026-02-01T00:00:00Z',
  };

  // Equal completion_rank (4): newer timestamp (Feb) minus older timestamp (Jan) > 0
  // newerMember has getTime() 2000, olderMember has 1000
  // bTime - aTime when cmp(older, newer) = 2000 - 1000 = 1000 > 0
  const olderVsNewer = compareTieBreakers(olderMember, newerMember);
  const newerVsOlder = compareTieBreakers(newerMember, olderMember);

  assert.equal(olderVsNewer, -newerVsOlder);
  assert.notEqual(olderVsNewer, 0);
});

test('BUG-02: Missing rank values (undefined vs undefined) fall back to created_at timestamps', () => {
  const unrankedA = {
    bonus_infinite: false,
    totalBonus: 50,
    completion_rank: undefined,
    created_at: '2026-01-01T00:00:00Z',
  };
  const unrankedB = {
    bonus_infinite: false,
    totalBonus: 50,
    completion_rank: undefined,
    created_at: '2026-03-01T00:00:00Z',
  };

  const cmpAB = compareTieBreakers(unrankedA, unrankedB);
  const cmpBA = compareTieBreakers(unrankedB, unrankedA);

  assert.equal(cmpAB, -cmpBA);
  assert.notEqual(cmpAB, 0);
});

test('BUG-02: Identical objects return 0 (reflexivity)', () => {
  const member = {
    bonus_infinite: false,
    totalBonus: 50,
    completion_rank: 5,
    created_at: '2026-01-01T00:00:00Z',
  };

  assert.equal(compareTieBreakers(member, member), 0);
  assert.equal(compareMemberBonusRank(member, member), 0);
});

test('BUG-02: Comparator symmetry: cmp(a, b) === -cmp(b, a)', () => {
  const list = [
    { bonus_infinite: true, totalBonus: 0, completion_rank: 10, created_at: '2026-01-01T00:00:00Z' },
    { bonus_infinite: false, totalBonus: 200, completion_rank: 5, created_at: '2026-02-01T00:00:00Z' },
    { bonus_infinite: false, totalBonus: 100, completion_rank: 0, created_at: '2026-03-01T00:00:00Z' },
    { bonus_infinite: false, totalBonus: 100, completion_rank: null, created_at: '2026-04-01T00:00:00Z' },
    { bonus_infinite: false, totalBonus: 50, completion_rank: undefined, created_at: '2026-05-01T00:00:00Z' },
  ];

  for (let i = 0; i < list.length; i++) {
    for (let j = 0; j < list.length; j++) {
      const a = list[i];
      const b = list[j];
      const resAB = compareMemberBonusRank(a, b);
      const resBA = compareMemberBonusRank(b, a);

      if (resAB === 0) {
        assert.equal(resBA, 0, `Symmetry failed at equal pair (${i}, ${j})`);
      } else {
        assert.equal(Math.sign(resAB), -Math.sign(resBA), `Symmetry failed at pair (${i}, ${j})`);
      }
    }
  }
});

test('BUG-02: Comparator transitivity: if a < b and b < c then a < c', () => {
  const a = { bonus_infinite: true, totalBonus: 0, completion_rank: 10, created_at: '2026-01-01T00:00:00Z' };
  const b = { bonus_infinite: false, totalBonus: 150, completion_rank: 5, created_at: '2026-01-01T00:00:00Z' };
  const c = { bonus_infinite: false, totalBonus: 100, completion_rank: 5, created_at: '2026-01-01T00:00:00Z' };

  assert.equal(compareMemberBonusRank(a, b) < 0, true);
  assert.equal(compareMemberBonusRank(b, c) < 0, true);
  assert.equal(compareMemberBonusRank(a, c) < 0, true);
});

test('BUG-02: End-to-end array sort produces exact expected ranking order', () => {
  const members = [
    { name: 'Standard Low', bonus_infinite: false, totalBonus: 20, completion_rank: 2, created_at: '2026-01-01T00:00:00Z' },
    { name: 'Infinite Top', bonus_infinite: true, totalBonus: 0, completion_rank: 8, created_at: '2026-01-01T00:00:00Z' },
    { name: 'Infinite Mid', bonus_infinite: true, totalBonus: 0, completion_rank: 4, created_at: '2026-01-01T00:00:00Z' },
    { name: 'Tie High Rank', bonus_infinite: false, totalBonus: 50, completion_rank: 6, created_at: '2026-01-01T00:00:00Z' },
    { name: 'Tie Rank Zero', bonus_infinite: false, totalBonus: 50, completion_rank: 0, created_at: '2026-01-01T00:00:00Z' },
    { name: 'Tie Unranked', bonus_infinite: false, totalBonus: 50, completion_rank: null, created_at: '2026-01-01T00:00:00Z' },
  ];

  const sorted = [...members].sort(compareMemberBonusRank);

  const expectedOrder = [
    'Infinite Top',   // bonus_infinite=true, completion_rank=8
    'Infinite Mid',   // bonus_infinite=true, completion_rank=4
    'Tie High Rank',  // totalBonus=50, completion_rank=6
    'Tie Rank Zero',  // totalBonus=50, completion_rank=0 (beats unranked null)
    'Tie Unranked',   // totalBonus=50, completion_rank=null
    'Standard Low',   // totalBonus=20
  ];

  assert.deepEqual(sorted.map((m) => m.name), expectedOrder);
});
