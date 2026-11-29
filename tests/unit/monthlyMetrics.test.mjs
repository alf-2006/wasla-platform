import test, { before } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { rolldown } from '../../frontend/node_modules/rolldown/dist/index.mjs';

let mod;

before(async () => {
  globalThis.window = {
    localStorage: { getItem: () => null, setItem: () => {} },
    addEventListener: () => {},
  };
  globalThis.document = { documentElement: { lang: 'ar', dir: 'rtl' } };
  const bundle = await rolldown({
    input: fileURLToPath(new URL('../../frontend/src/features/reports/monthlyMetrics.ts', import.meta.url)),
    platform: 'node',
  });
  try {
    const { output } = await bundle.generate({ format: 'esm' });
    const code = output.find((c) => c.type === 'chunk' && c.isEntry)?.code;
    assert.equal(typeof code, 'string');
    mod = await import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`);
  } finally {
    await bundle.close();
  }
});

test('parseNoteBonus extracts signed integer bonus tags cleanly', () => {
  assert.equal(mod.parseNoteBonus('[B:+10] ممتاز'), 10);
  assert.equal(mod.parseNoteBonus('[B:-5] تأخير'), -5);
  assert.equal(mod.parseNoteBonus('[B:15] مهمة'), 15);
  assert.equal(mod.parseNoteBonus('ملاحظة بدون بونص'), 0);
  assert.equal(mod.parseNoteBonus(null), 0);
});

test('formatMonthLabel and listRecentMonths format month keys safely', () => {
  assert.match(mod.formatMonthLabel('2026-03', 'en'), /March 2026/);
  assert.equal(mod.formatMonthLabel('invalid', 'en'), 'invalid');
  const months = mod.listRecentMonths(3, new Date('2026-03-15T12:00:00Z'));
  assert.deepEqual(months, ['2026-03', '2026-02', '2026-01']);
});

test('buildMonthlyReport computes KPIs, on-time rate, team filter, and ranking order', () => {
  const members = [
    { id: 1, full_name: 'سارة', email: 'sara@example.org', work_status: 'active', bonus_infinite: true, completion_rank: 50 },
    { id: 2, full_name: 'أحمد', email: 'ahmed@example.org', work_status: 'active', bonus_infinite: false, completion_rank: 80 },
    { id: 3, full_name: 'كريم', email: 'karim@example.org', work_status: 'active', bonus_infinite: false, completion_rank: 60 },
    { id: 4, full_name: 'موقوف', email: 'off@example.org', work_status: 'inactive', bonus_infinite: false, completion_rank: 99 },
  ];
  const tasks = [
    {
      id: 10,
      created_at: '2026-03-02T10:00:00Z',
      title: 'مهمة التصميم',
      has_deadline: true,
      deadline_date: '2026-03-10',
      assigned_to: 'ALL',
      tracking: {
        '1': { status: 'approved', updated_at: '2026-03-09T12:00:00Z' }, // on time
        '2': { status: 'approved', updated_at: '2026-03-12T12:00:00Z' }, // late
        '3': { status: 'in_progress', updated_at: '2026-03-05T12:00:00Z' },
      },
    },
    {
      id: 11,
      created_at: '2026-03-05T10:00:00Z',
      title: '[[WASLA_META]]', // internal sentinel ignored
      has_deadline: false,
      assigned_to: 'ALL',
      tracking: {},
    },
    {
      id: 12,
      created_at: '2026-01-10T10:00:00Z',
      title: 'مهمة قديمة',
      has_deadline: false,
      assigned_to: 'ALL',
      tracking: { '2': { status: 'approved', updated_at: '2026-01-15T10:00:00Z' } },
    },
  ];
  const notes = [
    { id: 1, target_member_id: 2, text: '[B:+15] التزام', date: '2026-03-11', created_at: '2026-03-11T10:00:00Z' },
    { id: 2, target_member_id: 2, text: '[B:+5] قديم', date: '2026-01-05', created_at: '2026-01-05T10:00:00Z' },
    { id: 3, target_member_id: 3, text: '[B:+4] مشاركة', date: '2026-03-08', created_at: '2026-03-08T10:00:00Z' },
  ];

  const full = mod.buildMonthlyReport(members, tasks, notes, '2026-03');
  assert.equal(full.activeMembersCount, 3); // inactive excluded
  assert.equal(full.tasksInMonth, 1); // sentinel + Jan task excluded
  assert.equal(full.totalAssignments, 3);
  assert.equal(full.approvedAssignments, 2);
  assert.equal(full.onTimeAssignments, 1);
  assert.equal(full.completionRate, 67);
  assert.equal(full.onTimeRate, 50);
  assert.equal(full.totalMonthlyBonus, 19);
  // Ordering: infinite first (1), then monthlyBonus desc (2 -> 15, 3 -> 4)
  assert.deepEqual(full.memberRows.map((r) => r.id), [1, 2, 3]);
  assert.equal(full.memberRows.find((r) => r.id === 2).totalBonus, 20);

  const scoped = mod.buildMonthlyReport(members, tasks, notes, '2026-03', {
    teamId: 9,
    teamName: 'فريق التصميم',
    memberIds: [2, 3],
  });
  assert.equal(scoped.teamName, 'فريق التصميم');
  assert.equal(scoped.activeMembersCount, 2);
  assert.deepEqual(scoped.memberRows.map((r) => r.id), [2, 3]);
});
