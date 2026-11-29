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
    input: fileURLToPath(new URL('../../frontend/src/features/ai-assistant/weeklyDigest.ts', import.meta.url)),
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

test('buildWeeklyDigestMetrics detects at-risk members, overdue tasks, and 7-day momentum', () => {
  const now = new Date('2026-03-20T12:00:00Z');
  const members = [
    { id: 1, full_name: 'نشيط', email: 'active@example.org', work_status: 'active' },
    { id: 2, full_name: 'متأخر', email: 'late@example.org', work_status: 'active' },
    { id: 3, full_name: 'غائب', email: 'quiet@example.org', work_status: 'active' },
    { id: 4, full_name: 'متوقف', email: 'off@example.org', work_status: 'inactive' },
  ];
  const tasks = [
    {
      id: 100,
      title: 'مهمة منتهية',
      has_deadline: true,
      deadline_date: '2026-03-18',
      assigned_to: [1, 2],
      tracking: {
        '1': { status: 'approved', updated_at: '2026-03-17T10:00:00Z' },
        '2': { status: 'in_progress', updated_at: '2026-03-16T10:00:00Z' },
      },
    },
    {
      id: 101,
      title: 'مهمة قادمة',
      has_deadline: true,
      deadline_date: '2026-03-25',
      assigned_to: [3],
      tracking: {
        '3': { status: 'pending', updated_at: '2026-02-20T10:00:00Z' }, // >14d inactive
      },
    },
  ];
  const notes = [
    { id: 1, target_member_id: 1, text: '[B:+12] ممتاز', created_at: '2026-03-18T10:00:00Z' },
    { id: 2, target_member_id: 2, text: '[B:-3] خصم', created_at: '2026-03-19T10:00:00Z' },
    { id: 3, target_member_id: 1, text: '[B:+50] قديم', created_at: '2026-03-01T10:00:00Z' },
  ];

  const digest = mod.buildWeeklyDigestMetrics(members, tasks, notes, now);
  assert.equal(digest.activeMembers, 3);
  assert.equal(digest.approvalsLast7d, 1);
  assert.equal(digest.submissionsLast7d, 1);
  assert.equal(digest.overdueAssignments, 1);
  assert.equal(digest.netBonusLast7d, 9);
  assert.deepEqual(digest.topActiveLast7d, [{ memberId: 1, name: 'نشيط', approvedLast7d: 1 }]);

  const riskIds = digest.atRiskMembers.map((r) => r.memberId);
  assert.ok(riskIds.includes(2), 'overdue member must be flagged at-risk');
  assert.ok(riskIds.includes(3), '14d+ inactive member with pending task must be flagged at-risk');
  assert.ok(!riskIds.includes(1), 'active approved member must not be flagged');
  assert.equal(digest.atRiskMembers[0].memberId, 2, 'overdue member sorts ahead of non-overdue');
});
