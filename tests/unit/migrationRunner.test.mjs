import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execSync } from 'node:child_process';
import { MIGRATION_ORDER, computeSha256 } from '../../frontend/scripts/run-migrations.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..', '..');

const readFile = (rel) => readFileSync(resolve(ROOT, rel), 'utf8');

test('TASK 2.3 / DB-02: Migration Verification Tool & Manifest', async (t) => {
  const runnerPath = 'frontend/scripts/run-migrations.mjs';
  const manifestPath = 'backend/migrations/manifest.json';

  assert.ok(existsSync(resolve(ROOT, runnerPath)), 'run-migrations.mjs must exist');
  assert.ok(existsSync(resolve(ROOT, manifestPath)), 'manifest.json must exist');

  const runnerCode = readFile(runnerPath);
  const manifest = JSON.parse(readFile(manifestPath));

  await t.test('MIGRATION_ORDER registers exactly 39 migrations in strict sequential order', () => {
    assert.equal(MIGRATION_ORDER.length, 40, 'MIGRATION_ORDER must contain exactly 40 migrations');

    for (let i = 0; i < MIGRATION_ORDER.length; i++) {
      const expectedNum = String(i + 1).padStart(4, '0');
      const actualPrefix = MIGRATION_ORDER[i].file.slice(0, 4);
      assert.equal(actualPrefix, expectedNum, `Migration at index ${i} must have prefix ${expectedNum}`);
    }

    assert.equal(MIGRATION_ORDER[20].file, '0021_member_evaluations.sql');
    assert.equal(MIGRATION_ORDER[21].file, '0022_dynamic_owner_authorization.sql');
    assert.equal(MIGRATION_ORDER[22].file, '0023_evaluations_admin_permission.sql');
    assert.equal(MIGRATION_ORDER[23].file, '0024_platform_customization.sql');
    assert.equal(MIGRATION_ORDER[24].file, '0025_internal_teams.sql');
    assert.equal(MIGRATION_ORDER[25].file, '0026_team_targeting.sql');
    assert.equal(MIGRATION_ORDER[26].file, '0027_message_templates.sql');
    assert.equal(MIGRATION_ORDER[27].file, '0028_member_self_profile.sql');
    assert.equal(MIGRATION_ORDER[28].file, '0029_whatsapp_delivery_and_reminders.sql');
    assert.equal(MIGRATION_ORDER[29].file, '0030_submission_revision_loop.sql');
    assert.equal(MIGRATION_ORDER[30].file, '0031_team_lead_portal.sql');
    assert.equal(MIGRATION_ORDER[31].file, '0032_admin_audit_log.sql');
    assert.equal(MIGRATION_ORDER[32].file, '0033_security_hardening_and_drift_cleanup.sql');
    assert.equal(MIGRATION_ORDER[33].file, '0034_normalize_3nf_tables.sql');
    assert.equal(MIGRATION_ORDER[34].file, '0035_team_resources_and_storage.sql');
    assert.equal(MIGRATION_ORDER[35].file, '0036_polls_and_leave_requests.sql');
    assert.equal(MIGRATION_ORDER[36].file, '0037_badges_certificates_and_unified_notifications.sql');
    assert.equal(MIGRATION_ORDER[37].file, '0038_analytics_views_and_bonus_statement.sql');
    assert.equal(MIGRATION_ORDER[38].file, '0039_security_round2.sql');
    assert.equal(MIGRATION_ORDER[39].file, '0040_poll_reopen_clears_expiry.sql');
  });

  await t.test('manifest.json registers all 40 migrations with verified SHA-256 checksums', () => {
    assert.equal(manifest.totalFiles, 40, 'manifest totalFiles must be 40');
    assert.equal(manifest.files.length, 40, 'manifest files array must contain 40 entries');

    for (const entry of manifest.files) {
      const filePath = resolve(ROOT, 'backend', 'migrations', entry.file);
      assert.ok(existsSync(filePath), `Migration file ${entry.file} must exist on disk`);

      const actualHash = computeSha256(filePath);
      assert.equal(
        actualHash,
        entry.sha256,
        `Cryptographic SHA-256 hash mismatch for ${entry.file}`
      );
      assert.ok(entry.bytes > 0, `File ${entry.file} must have positive byte count`);
    }
  });

  await t.test('Insecure REST anon exec_sql call and hardcoded project reference are purged', () => {
    assert.ok(
      !runnerCode.includes('/rpc/exec_sql'),
      'Insecure /rpc/exec_sql RPC fetch must be completely excised from run-migrations.mjs'
    );
    assert.ok(
      !runnerCode.includes('SUPABASE_ANON'),
      'SUPABASE_ANON must not be used in run-migrations.mjs'
    );
    assert.ok(
      !/[a-z]{20}\.supabase\.co/.test(runnerCode),
      'Hardcoded Supabase project reference URL must be excised'
    );
  });

  await t.test('Static runner check explicitly reports Layer A and warns about Layer B/C boundary', () => {
    const output = execSync('node frontend/scripts/run-migrations.mjs --check', {
      cwd: ROOT,
      encoding: 'utf8',
    });

    assert.match(output, /Layer A \(Local File Integrity\): نجح الفحص/);
    assert.match(output, /Architectural Boundary/);
    assert.match(output, /هذا الفحص استاتيكي محلي فقط/);
    assert.match(output, /supabase migration list/);
  });

  await t.test('Print mode documents Layer A, Layer B, and Layer C verification tools', () => {
    const output = execSync('node frontend/scripts/run-migrations.mjs --print', {
      cwd: ROOT,
      encoding: 'utf8',
    });

    assert.match(output, /Layer A/);
    assert.match(output, /Layer B/);
    assert.match(output, /Layer C/);
    assert.match(output, /supabase db diff --use-migra/);
    assert.match(output, /supabase_migrations\.schema_migrations/);
  });
});
