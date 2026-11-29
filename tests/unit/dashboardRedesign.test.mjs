import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { rolldown } from '../../frontend/node_modules/rolldown/dist/index.mjs';

// Bundle the real TypeScript module to resolve Vite's extensionless imports in Node.
// This does not mirror the implementation or modify application imports.
const bundle = await rolldown({
  input: fileURLToPath(new URL('../../frontend/src/features/dashboard/metrics.ts', import.meta.url)),
  platform: 'node',
});
let source;
try {
  const { output } = await bundle.generate({ format: 'esm' });
  source = output.find((item) => item.type === 'chunk' && item.isEntry)?.code;
  assert.equal(typeof source, 'string', 'the real dashboard module must compile');
} finally {
  await bundle.close();
}
const { getDashboardMetrics, normalizeDateKey } = await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);

function member(id, full_name) {
  return {
    id,
    created_at: '2026-01-01T00:00:00Z',
    email: `${id}@example.test`,
    full_name,
    completion_rank: null,
    team_notes: null,
    residence: null,
    work_conditions: null,
    bio: null,
    phone: null,
    device: null,
    gender: null,
    meeting_attendance: null,
    work_status: null,
    can_go_alexandria: false,
    bonus_infinite: false,
    session_token: null,
    custom_fields: {},
    push_subscription: null,
  };
}

function note(id, target_member_id, text, date) {
  return {
    id,
    created_at: `${date}T12:00:00Z`,
    text,
    author: 'اختبار',
    author_role: 'admin',
    date,
    target_member_id,
    target_name: null,
    source_task_id: null,
    source_member_id: null,
  };
}

test('dashboard keeps zero balance separate from negative follow-up members', () => {
  const metrics = getDashboardMetrics(
    [member(1, 'عضو موجب'), member(2, 'عضو سالب'), member(3, 'عضو بلا نقاط')],
    [],
    [
      note(1, 1, '[B:+5] مكافأة', '2026-02-01'),
      note(2, 2, '[B:-3] خصم', '2026-02-03'),
    ],
  );

  assert.deepEqual(metrics.topMembers.map((item) => item.id), [1]);
  assert.deepEqual(metrics.lowestMembers.map((item) => item.id), [2]);
  assert.deepEqual(metrics.zeroBalanceMembers.map((item) => item.id), [3]);
  assert.equal(metrics.lowestMembers.some((item) => item.totalBonus === 0), false);
});

test('dashboard timeline is a normalized seven-calendar-day net-delta window', () => {
  const metrics = getDashboardMetrics(
    [member(1, 'عضو')],
    [],
    [
      note(1, 1, '[B:+5] إضافة', '2026-02-01'),
      note(2, 1, '[B:-3] خصم', '2026-02-03'),
    ],
  );

  assert.deepEqual(metrics.timelineData.map((point) => point.date), [
    '2026-01-28',
    '2026-01-29',
    '2026-01-30',
    '2026-01-31',
    '2026-02-01',
    '2026-02-02',
    '2026-02-03',
  ]);
  assert.equal(metrics.timelineData.find((point) => point.date === '2026-02-01')?.bonus, 5);
  assert.equal(metrics.timelineData.find((point) => point.date === '2026-02-03')?.bonus, -3);
});

test('normalizeDateKey rejects invalid dates and preserves ISO calendar dates', () => {
  assert.equal(normalizeDateKey('2026-02-03T23:45:00+02:00'), '2026-02-03');
  assert.equal(normalizeDateKey('2026-02-31'), null);
  assert.equal(normalizeDateKey('not-a-date'), null);
});
