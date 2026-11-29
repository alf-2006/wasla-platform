import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, '../..');

const readSrc = (rel) => fs.readFileSync(path.join(projectRoot, rel), 'utf8');

test('TASK 2.4 / TYP-01: Database Type Contracts and RPC Integrity', async (t) => {
  const dbTs = readSrc('frontend/src/types/db.ts');
  const legacyDbTs = readSrc('frontend/src/types/legacyDb.ts');

  await t.test('TABLES dictionary registers 14 tables (13 active + 1 legacy-retained)', () => {
    const expectedTables = [
      'members',
      'tasks',
      'notes',
      'announcements',
      'whatsapp_settings',
      'member_device_sessions',
      'admin_accounts',
      'member_infinite_bonus_events',
      'member_custom_fields',
      'member_registration_invites',
      'member_evaluations',
      'admin_emails',
      'internal_teams',
      'internal_team_members',
    ];

    const tablesBlockMatch = dbTs.match(/export const TABLES = \{([\s\S]*?)\} as const;/);
    assert.ok(tablesBlockMatch, 'TABLES constant must exist');
    const tablesBlock = tablesBlockMatch[1];

    for (const table of expectedTables) {
      assert.match(
        tablesBlock,
        new RegExp(`\\b${table}\\s*:\\s*'${table}'`),
        `TABLES must contain ${table}`,
      );
    }

    // Check Database.public.Tables contains all 14
    const tablesInterfaceMatch = dbTs.match(/Tables:\s*\{([\s\S]*?)\n\s*\};\s*Views:/);
    assert.ok(tablesInterfaceMatch, 'Database.public.Tables block must exist');
    const tablesInterface = tablesInterfaceMatch[1];

    for (const table of expectedTables) {
      assert.match(
        tablesInterface,
        new RegExp(`\\b${table}\\s*:\\s*\\{`),
        `Database.public.Tables must contain ${table}`,
      );
    }
  });

  await t.test('Phantom RPC functions are purged from Database.public.Functions', () => {
    const functionsBlockMatch = dbTs.match(/Functions:\s*\{([\s\S]*?)\n\s*\};\s*Enums:/);
    assert.ok(functionsBlockMatch, 'Functions block must exist');
    const fns = functionsBlockMatch[1];

    assert.ok(!fns.includes('admin_set_role:'), 'admin_set_role is a phantom function and must not exist');
    assert.ok(!fns.includes('admin_delete_account:'), 'admin_delete_account is a phantom name (real is admin_remove_account)');
    assert.ok(!fns.includes('revoke_member_invite:'), 'revoke_member_invite is not an RPC and must not exist');
    assert.ok(!fns.includes('admin_update_member_custom_fields:'), 'admin_update_member_custom_fields is not an RPC and must not exist');

    // Verify valid replacement
    assert.match(fns, /admin_remove_account:\s*\{\s*Args:\s*\{\s*p_user_id:\s*string\s*\};\s*Returns:\s*boolean\s*\}/);
  });

  await t.test('RPC return contracts match migration 0020 exact behavior', () => {
    // create_member_invite returns id, note, expires_at, created_at
    assert.match(
      dbTs,
      /create_member_invite:\s*\{\s*Args:\s*\{[^}]*p_token:\s*string[^}]*\};\s*Returns:\s*\{\s*id:\s*number;\s*note:\s*string;\s*expires_at:\s*string;\s*created_at:\s*string\s*\};\s*\}/,
    );

    // get_member_invite_context returns valid, reason on false, note, expires_at, custom_fields on true
    assert.match(dbTs, /export type MemberInviteContextResult\s*=/);
    assert.match(dbTs, /reason:\s*'INVALID_TOKEN'\s*\|\s*'EXPIRED_OR_USED'\s*\|\s*string;/);
    assert.match(dbTs, /custom_fields:\s*Array<\{/);

    // submit_member_registration_invite returns member_id, full_name, email
    assert.match(
      dbTs,
      /submit_member_registration_invite:\s*\{\s*Args:\s*\{[\s\S]*?\};\s*Returns:\s*\{\s*member_id:\s*number;\s*full_name:\s*string;\s*email:\s*string\s*\};\s*\}/,
    );
  });

  await t.test('Row types strictly represent PostgreSQL schema columns and nullability', () => {
    // Member row
    const memberTypeMatch = dbTs.match(/export type Member = \{([\s\S]*?)\};/);
    assert.ok(memberTypeMatch, 'Member type must exist');
    const memberCols = memberTypeMatch[1];

    assert.match(memberCols, /\bpush_subscription:\s*Record<string,\s*unknown>\s*\|\s*null;/, 'push_subscription must be nullable key');
    assert.match(memberCols, /\bsession_token:\s*string\s*\|\s*null;/, 'session_token must be nullable (not optional ?)');
    assert.match(memberCols, /\bcustom_fields:\s*Record<string,\s*string\s*\|\s*number\s*\|\s*boolean\s*\|\s*null>;/, 'custom_fields must be required key (NOT NULL DEFAULT {})');

    // Task row
    const taskTypeMatch = dbTs.match(/export type Task = \{([\s\S]*?)\};/);
    assert.ok(taskTypeMatch, 'Task type must exist');
    const taskCols = taskTypeMatch[1];
    assert.match(taskCols, /\bbonus_points:\s*number;/, 'tasks.bonus_points must be non-nullable number');

    // Note row
    const noteTypeMatch = dbTs.match(/export type Note = \{([\s\S]*?)\};/);
    assert.ok(noteTypeMatch, 'Note type must exist');
    const noteCols = noteTypeMatch[1];
    assert.match(noteCols, /\bsource_task_id:\s*number\s*\|\s*null;/, 'source_task_id must be nullable (not optional ?)');
    assert.match(noteCols, /\bsource_member_id:\s*number\s*\|\s*null;/, 'source_member_id must be nullable (not optional ?)');

    // MemberEvaluation row
    const evalTypeMatch = dbTs.match(/export type MemberEvaluation = \{([\s\S]*?)\};/);
    assert.ok(evalTypeMatch, 'MemberEvaluation type must exist');
    const evalCols = evalTypeMatch[1];
    assert.match(evalCols, /\bcreated_by:\s*string\s*\|\s*null;/, 'created_by must be nullable (not optional ?)');
  });

  await t.test('Zero database-related any casts in frontend src', () => {
    const customFieldsApi = readSrc('frontend/src/features/members/customFieldsApi.ts');
    const memberInviteApi = readSrc('frontend/src/features/members/memberInviteApi.ts');

    assert.ok(!customFieldsApi.includes('(supabase as any)'), 'customFieldsApi must not use (supabase as any)');
    assert.ok(!memberInviteApi.includes('(supabase as any)'), 'memberInviteApi must not use (supabase as any)');

    // Check all .ts / .tsx files for (supabase as any)
    const scanDir = (dir) => {
      const files = fs.readdirSync(dir, { withFileTypes: true });
      for (const file of files) {
        const full = path.join(dir, file.name);
        if (file.isDirectory()) {
          scanDir(full);
        } else if (file.name.endsWith('.ts') || file.name.endsWith('.tsx')) {
          const content = fs.readFileSync(full, 'utf8');
          assert.ok(
            !content.includes('(supabase as any)'),
            `File ${full} must not contain (supabase as any)`,
          );
        }
      }
    };
    scanDir(path.join(projectRoot, 'frontend/src'));
  });

  await t.test('Legacy pre-0020 database types are strictly typed in legacyDb.ts', () => {
    assert.ok(legacyDbTs.includes('LegacyMemberInfoField'), 'LegacyMemberInfoField must be defined');
    assert.ok(legacyDbTs.includes('LegacyMemberInfoSubmission'), 'LegacyMemberInfoSubmission must be defined');
    assert.ok(legacyDbTs.includes('LegacyPre0020Database'), 'LegacyPre0020Database must be defined');
  });
});
