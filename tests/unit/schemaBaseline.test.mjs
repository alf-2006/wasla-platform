import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..', '..');

const readFile = (rel) => readFileSync(resolve(ROOT, rel), 'utf8');

test('TASK 2.2 / DB-01: Consolidated Baseline Schema (schema_baseline_v2.sql)', async (t) => {
  const baselinePath = 'backend/schema_baseline_v2.sql';
  assert.ok(existsSync(resolve(ROOT, baselinePath)), 'backend/schema_baseline_v2.sql must exist');
  const baseline = readFile(baselinePath);

  await t.test('Baseline includes all 11 active tables and excludes dropped/deprecated tables', () => {
    const activeTables = [
      'public.members',
      'public.tasks',
      'public.notes',
      'public.whatsapp_settings',
      'public.announcements',
      'public.member_device_sessions',
      'public.admin_accounts',
      'public.member_infinite_bonus_events',
      'public.member_custom_fields',
      'public.member_registration_invites',
      'public.member_evaluations',
    ];

    for (const tbl of activeTables) {
      assert.ok(
        baseline.includes(`CREATE TABLE IF NOT EXISTS ${tbl}`),
        `Baseline must define active table ${tbl}`
      );
    }

    // Excluded tables
    assert.ok(
      !baseline.includes('CREATE TABLE IF NOT EXISTS public.admin_emails'),
      'Baseline must omit deprecated admin_emails table'
    );
    assert.ok(
      !baseline.includes('public.member_info_fields'),
      'Baseline must omit dropped member_info_fields table'
    );
    assert.ok(
      !baseline.includes('public.member_info_submissions'),
      'Baseline must omit dropped member_info_submissions table'
    );
  });

  await t.test('Baseline includes required cryptographic and UUID extensions', () => {
    assert.match(baseline, /CREATE EXTENSION IF NOT EXISTS "uuid-ossp";/);
    assert.match(baseline, /CREATE EXTENSION IF NOT EXISTS "pgcrypto";/);
  });

  await t.test('Baseline contains zero hardcoded UUID credentials or owner records', () => {
    assert.ok(
      !baseline.includes('8ce17aae-84c1-4c89-a020-8b683a0dbabb'),
      'Baseline must not contain hardcoded owner UUID'
    );
    assert.ok(
      !/^INSERT\s+INTO\s+public\.admin_accounts/m.test(baseline),
      'Baseline must not contain static top-level seed inserts into admin_accounts'
    );
  });

  await t.test('Baseline includes superuser-only provision_initial_system_owner bootstrap function', () => {
    assert.match(baseline, /CREATE OR REPLACE FUNCTION public\.provision_initial_system_owner/);
    assert.match(
      baseline,
      /REVOKE ALL ON FUNCTION public\.provision_initial_system_owner\(UUID\) FROM PUBLIC, anon, authenticated, service_role;/
    );
    assert.match(
      baseline,
      /GRANT EXECUTE ON FUNCTION public\.provision_initial_system_owner\(UUID\) TO postgres;/
    );
  });

  await t.test('Baseline enforces Row Level Security on all 11 active tables', () => {
    const activeTables = [
      'public.members',
      'public.tasks',
      'public.notes',
      'public.whatsapp_settings',
      'public.announcements',
      'public.member_device_sessions',
      'public.admin_accounts',
      'public.member_infinite_bonus_events',
      'public.member_custom_fields',
      'public.member_registration_invites',
      'public.member_evaluations',
    ];

    for (const tbl of activeTables) {
      assert.ok(
        baseline.includes(`ALTER TABLE ${tbl} ENABLE ROW LEVEL SECURITY;`),
        `Baseline must enable RLS on ${tbl}`
      );
    }
  });

  await t.test('Baseline includes all canonical member and operational RPCs (Section 8)', () => {
    const canonicalRpcs = [
      'guard_member_bonus_infinite_write',
      'assert_member_device',
      'lookup_member_by_email',
      'logout_member_device',
      'submit_task_status',
      'update_member_readiness',
      'get_member_tasks',
      'approve_task_submission',
      'revoke_task_approval',
      'admin_add_member_rating',
      'get_member_announcements',
      'mark_announcement_viewed',
      'mark_announcement_read',
      'dismiss_announcement',
      'get_announcement_details',
      'get_announcement_stats',
      'save_push_subscription',
      'set_member_bonus_infinite',
      'get_member_bonus_infinite',
      'get_member_bonus_total',
      'create_member_invite',
      'get_member_invite_context',
      'submit_member_registration_invite',
      'get_member_evaluations',
      'mark_member_evaluation_read',
    ];

    for (const rpc of canonicalRpcs) {
      assert.ok(
        baseline.includes(`FUNCTION public.${rpc}`),
        `Baseline must include canonical RPC/function public.${rpc}`
      );
    }

    // Verify SECURITY DEFINER & empty search_path for device assertion
    assert.match(
      baseline,
      /CREATE OR REPLACE FUNCTION public\.assert_member_device[\s\S]*?SECURITY DEFINER[\s\S]*?SET search_path = ''/,
      'assert_member_device must be SECURITY DEFINER with fixed empty search_path'
    );

    // Verify advisory transaction lock in provision_initial_system_owner
    assert.match(
      baseline,
      /pg_catalog\.pg_advisory_xact_lock\(pg_catalog\.hashtext\('wasla_owner_bootstrap'\)\)/,
      'provision_initial_system_owner must take an advisory transaction lock'
    );
  });

  await t.test('Legacy backend/supabase_setup.sql contains explicit deprecation notice', () => {
    const legacy = readFile('backend/supabase_setup.sql');
    assert.match(legacy, /DEPRECATED — DO NOT USE FOR NEW DEPLOYMENTS/);
    assert.match(legacy, /backend\/schema_baseline_v2\.sql/);
  });
});
