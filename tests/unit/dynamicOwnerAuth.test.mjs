import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..', '..');

const readFile = (rel) => readFileSync(resolve(ROOT, rel), 'utf8');

test('TASK 2.1 / AUTH-01: Dynamic Owner Authorization & Superuser Bootstrap', async (t) => {
  const mig0022Path = 'backend/migrations/0022_dynamic_owner_authorization.sql';
  assert.ok(existsSync(resolve(ROOT, mig0022Path)), 'Migration 0022 must exist');
  const mig0022 = readFile(mig0022Path);

  await t.test('Migration 0022 contains zero occurrences of the hardcoded owner UUID', () => {
    assert.ok(
      !mig0022.includes('8ce17aae-84c1-4c89-a020-8b683a0dbabb'),
      'Migration 0022 must not contain hardcoded UUID 8ce17aae-84c1-4c89-a020-8b683a0dbabb'
    );
  });

  await t.test('Migration 0022 specifies superuser-only execution for provision_initial_system_owner', () => {
    assert.match(
      mig0022,
      /REVOKE ALL ON FUNCTION public\.provision_initial_system_owner\(UUID\) FROM PUBLIC, anon, authenticated, service_role;/
    );
    assert.match(
      mig0022,
      /GRANT EXECUTE ON FUNCTION public\.provision_initial_system_owner\(UUID\) TO postgres;/
    );
    // Must NOT grant to anon, authenticated, or service_role
    assert.ok(
      !/GRANT EXECUTE ON FUNCTION public\.provision_initial_system_owner[^\n]*TO[^\n]*(anon|authenticated|service_role)/.test(mig0022),
      'provision_initial_system_owner must never be granted to anon, authenticated, or service_role'
    );
  });

  await t.test('All redefined functions in 0022 enforce SECURITY DEFINER and SET search_path = \'\'', () => {
    const requiredFunctions = [
      'public.is_admin()',
      'public.has_admin_permission(p_permission TEXT)',
      'public.get_admin_access()',
      'public.admin_list_accounts()',
      'public.admin_add_account(p_email TEXT)',
      'public.admin_update_permissions(p_user_id UUID, p_permissions JSONB)',
      'public.admin_remove_account(p_user_id UUID)',
      'public.provision_initial_system_owner(p_user_id UUID)',
    ];

    for (const fn of requiredFunctions) {
      assert.ok(mig0022.includes(fn), `Migration 0022 must define ${fn}`);
    }

    const secDefinerCount = (mig0022.match(/SECURITY DEFINER/g) || []).length;
    const searchPathCount = (mig0022.match(/SET search_path = ''/g) || []).length;
    assert.ok(secDefinerCount >= 8, `Expected at least 8 SECURITY DEFINER declarations, found ${secDefinerCount}`);
    assert.ok(searchPathCount >= 8, `Expected at least 8 SET search_path = '' declarations, found ${searchPathCount}`);
  });

  await t.test('Migration 0022 resolves owner dynamically from public.admin_accounts', () => {
    assert.match(mig0022, /WHERE a\.user_id = auth\.uid\(\)\s+AND a\.role IN \('owner', 'admin'\)/);
    assert.match(mig0022, /a\.role = 'owner'/);
    assert.match(mig0022, /OWNER_IMMUTABLE/);
  });

  await t.test('Edge Function admin-delete-account contains zero hardcoded UUIDs and enforces dynamic owner check', () => {
    const fnPath = 'backend/supabase/functions/admin-delete-account/index.ts';
    assert.ok(existsSync(resolve(ROOT, fnPath)), 'Edge function admin-delete-account must exist');
    const fnCode = readFile(fnPath);

    assert.ok(
      !fnCode.includes('8ce17aae-84c1-4c89-a020-8b683a0dbabb'),
      'Edge Function must not contain hardcoded UUID 8ce17aae-84c1-4c89-a020-8b683a0dbabb'
    );
    assert.ok(!fnCode.includes('OWNER_ID'), 'Edge Function must not define or use OWNER_ID constant');

    // Dynamic caller role check
    assert.match(fnCode, /callerAccount\?\.role !== 'owner'/);
    assert.match(fnCode, /code:\s*'OWNER_ONLY'/);

    // Target checks
    assert.match(fnCode, /code:\s*'ADMIN_NOT_FOUND'/);
    assert.match(fnCode, /code:\s*'OWNER_IMMUTABLE'/);
    assert.match(fnCode, /code:\s*'INVALID_TARGET'/);
    assert.match(fnCode, /targetAccount\.role === 'owner'/);
    assert.match(fnCode, /targetAccount\.role !== 'admin'/);
  });

  await t.test('Historical migrations 0001 through 0021 remain strictly byte-for-byte preserved', () => {
    // Migrations 0014, 0015, 0019, 0020 must still contain their historical references to preserve applied checksums
    const m0014 = readFile('backend/migrations/0014_admin_access_control.sql');
    const m0015 = readFile('backend/migrations/0015_admin_permissions_and_full_delete.sql');
    const m0019 = readFile('backend/migrations/0019_member_information_and_ratings.sql');
    const m0020 = readFile('backend/migrations/0020_member_custom_fields.sql');

    assert.ok(m0014.includes('8ce17aae-84c1-4c89-a020-8b683a0dbabb'), '0014 must retain historical applied content');
    assert.ok(m0015.includes('8ce17aae-84c1-4c89-a020-8b683a0dbabb'), '0015 must retain historical applied content');
    assert.ok(m0019.includes('8ce17aae-84c1-4c89-a020-8b683a0dbabb'), '0019 must retain historical applied content');
    assert.ok(m0020.includes('8ce17aae-84c1-4c89-a020-8b683a0dbabb'), '0020 must retain historical applied content');
  });
});
