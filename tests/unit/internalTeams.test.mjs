import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  normalizeTeamName,
  validateTeamDraft,
  finalizeTeamMemberIds,
  buildTeamsWithMembers,
  teamsByMember,
  memberMatchesTeamFilter,
} from '../../frontend/src/features/teams/teamUtils.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

const team = (id, name, lead = null) => ({
  id,
  name,
  description: null,
  lead_member_id: lead,
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
  created_by: null,
});
const members = [
  { id: 1, full_name: 'أحمد', email: 'a@x.com' },
  { id: 2, full_name: 'بسمة', email: 'b@x.com' },
  { id: 3, full_name: 'تامر', email: 't@x.com' },
];

test('normalizeTeamName trims and collapses whitespace', () => {
  assert.equal(normalizeTeamName('   تيم   الهارد  '), 'تيم الهارد');
});

test('validateTeamDraft rejects empty, too long and duplicate names', () => {
  const draft = { name: '', description: '', leadMemberId: null, memberIds: [] };
  assert.ok(validateTeamDraft(draft, [], null));
  assert.ok(validateTeamDraft({ ...draft, name: 'x'.repeat(61) }, [], null));
  assert.ok(validateTeamDraft({ ...draft, name: 'Hard Team' }, [team(5, 'hard team')], null));
  assert.equal(validateTeamDraft({ ...draft, name: 'Hard Team' }, [team(5, 'hard team')], 5), null);
  assert.equal(validateTeamDraft({ ...draft, name: 'تيم السوفت' }, [team(5, 'تيم الهارد')], null), null);
  assert.ok(validateTeamDraft({ ...draft, name: 'ok', description: 'y'.repeat(301) }, [], null));
});

test('finalizeTeamMemberIds de-duplicates and auto-adds the lead', () => {
  assert.deepEqual(finalizeTeamMemberIds({ name: 'a', description: '', leadMemberId: 3, memberIds: [2, 2, 1] }), [1, 2, 3]);
  assert.deepEqual(finalizeTeamMemberIds({ name: 'a', description: '', leadMemberId: null, memberIds: [] }), []);
});

test('a member can belong to several teams and lead is optional', () => {
  const teams = buildTeamsWithMembers(
    [team(10, 'تيم الهارد', 2), team(11, 'تيم السوفت')],
    [
      { team_id: 10, member_id: 1 },
      { team_id: 10, member_id: 2 },
      { team_id: 11, member_id: 2 },
      { team_id: 11, member_id: 3 },
    ],
    members,
  );
  const hard = teams.find((t) => t.id === 10);
  const soft = teams.find((t) => t.id === 11);
  assert.equal(hard.lead.id, 2);
  assert.equal(hard.members[0].id, 2, 'lead is listed first');
  assert.equal(soft.lead, null);

  const index = teamsByMember(teams);
  assert.equal(index.get(2).length, 2);
  assert.ok(index.get(2).some((t) => t.id === 10 && t.isLead));
  assert.ok(index.get(2).some((t) => t.id === 11 && !t.isLead));

  assert.ok(memberMatchesTeamFilter(1, 'ALL', index));
  assert.ok(memberMatchesTeamFilter(1, '10', index));
  assert.ok(!memberMatchesTeamFilter(1, '11', index));
  assert.ok(memberMatchesTeamFilter(99, 'NONE', index));
  assert.ok(!memberMatchesTeamFilter(2, 'NONE', index));
});

test('migration 0025 keeps membership many-to-many with an optional lead', () => {
  const sql = read('backend/migrations/0025_internal_teams.sql');
  assert.match(sql, /create table if not exists public\.internal_teams/i);
  assert.match(sql, /create table if not exists public\.internal_team_members/i);
  assert.match(sql, /primary key\s*\(\s*team_id\s*,\s*member_id\s*\)/i);
  assert.match(sql, /lead_member_id\s+bigint(?![^,\n]*not null)/i);
  assert.match(sql, /enable row level security/i);
  assert.match(sql, /assert_member_device/);
});
