import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { unionTeamMemberIds, teamNamesFor, formatTeamList } from '../../frontend/src/features/teams/teamUtils.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

test('unionTeamMemberIds merges selected teams without duplicates', () => {
  const teams = [
    { id: 1, memberIds: [5, 2, 3] },
    { id: 2, memberIds: [3, 4] },
    { id: 3, memberIds: [9] },
  ];
  assert.deepEqual(unionTeamMemberIds(teams, [1, 2]), [2, 3, 4, 5]);
  assert.deepEqual(unionTeamMemberIds(teams, []), []);
  assert.deepEqual(unionTeamMemberIds(teams, [42]), []);
});

test('teamNamesFor keeps order and skips deleted teams', () => {
  const names = new Map([[1, 'تيم الهارد'], [2, 'تيم السوفت']]);
  assert.deepEqual(teamNamesFor([2, 7, 1, 2], names), ['تيم السوفت', 'تيم الهارد']);
  assert.deepEqual(teamNamesFor(undefined, names), []);
});

test('formatTeamList joins Arabic names naturally', () => {
  assert.equal(formatTeamList([]), '');
  assert.equal(formatTeamList(['تيم الهارد']), 'تيم الهارد');
  assert.equal(formatTeamList(['تيم الهارد', 'تيم السوفت']), 'تيم الهارد وتيم السوفت');
  assert.equal(formatTeamList(['أ', 'ب', 'ج', 'د']), 'أ، ب و2 كمان');
});

test('migration 0026 expands teams server-side and syncs join/leave', () => {
  const sql = read('backend/migrations/0026_team_targeting.sql');
  assert.match(sql, /target_team_ids\s+bigint\[\]\s+not null\s+default/i);
  assert.match(sql, /create trigger\s+trg_tasks_apply_team_targets/i);
  assert.match(sql, /create trigger\s+trg_announcements_apply_team_targets/i);
  assert.match(sql, /after insert on public\.internal_team_members/i);
  assert.match(sql, /after delete on public\.internal_team_members/i);
  assert.match(sql, /after delete on public\.internal_teams/i);
  assert.match(sql, /'team_names'/);
  // الدوال الداخلية مش متاحة للعامة
  assert.match(sql, /revoke all on function public\.internal_team_member_ids\(bigint\[\]\) from public, anon, authenticated/i);
});

test('task and announcement forms offer internal-team targeting', () => {
  const taskModal = read('frontend/src/features/tasks/TaskAssignmentModal.tsx');
  assert.match(taskModal, /'teams'/);
  assert.match(taskModal, /target_team_ids/);
  const annModal = read('frontend/src/features/admin/announcements/CreateAnnouncementModal.tsx');
  assert.match(annModal, /team_ids: selectedTeamsValid/);
  // الإشعارات تتبعت لأعضاء الصف الراجع من الخادم (بعد التوسيع)
  assert.match(annModal, /created\.target_audience/);
  const tasksApi = read('frontend/src/features/tasks/api.ts');
  assert.match(tasksApi, /\(data as Task \| null\)\?\.tracking/);
});
