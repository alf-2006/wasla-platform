import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  canAccessEvaluations,
  hasAdminPermission,
  EVALUATION_PERMISSIONS,
  ADMIN_PERMISSION_OPTIONS,
} from '../../frontend/src/features/admin/access/permissions.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, '../..');

function readProjectFile(relativePath) {
  return fs.readFileSync(path.join(projectRoot, relativePath), 'utf-8');
}

test('AUTH-02: EVALUATION_PERMISSIONS constant contains exact backend RLS permissions', () => {
  assert.deepEqual(
    Array.from(EVALUATION_PERMISSIONS),
    ['evaluations', 'ranking', 'notes', 'members'],
    'EVALUATION_PERMISSIONS must match evaluations, ranking, notes, members in alignment with backend RLS'
  );
});

test('AUTH-02: evaluations permission alone grants evaluations access', () => {
  const permissions = { evaluations: true };
  assert.equal(canAccessEvaluations(permissions, false), true, 'evaluations alone must grant access');
  assert.equal(hasAdminPermission(permissions, EVALUATION_PERMISSIONS, false), true);
});

test('AUTH-02: ranking permission alone grants evaluations access', () => {
  const permissions = { ranking: true };
  assert.equal(canAccessEvaluations(permissions, false), true, 'ranking alone must grant access');
  assert.equal(hasAdminPermission(permissions, EVALUATION_PERMISSIONS, false), true);
});

test('AUTH-02: notes permission alone grants evaluations access', () => {
  const permissions = { notes: true };
  assert.equal(canAccessEvaluations(permissions, false), true, 'notes alone must grant access');
  assert.equal(hasAdminPermission(permissions, EVALUATION_PERMISSIONS, false), true);
});

test('AUTH-02: members permission alone grants evaluations access', () => {
  const permissions = { members: true };
  assert.equal(canAccessEvaluations(permissions, false), true, 'members alone must grant access');
  assert.equal(hasAdminPermission(permissions, EVALUATION_PERMISSIONS, false), true);
});

test('AUTH-02: Having none of ranking, notes, or members denies evaluations access', () => {
  assert.equal(canAccessEvaluations({}, false), false, 'Empty permissions must deny access');
  assert.equal(canAccessEvaluations(null, false), false, 'null permissions must deny access');
  assert.equal(canAccessEvaluations(undefined, false), false, 'undefined permissions must deny access');
  assert.equal(
    hasAdminPermission({}, EVALUATION_PERMISSIONS, false),
    false,
    'hasAdminPermission must return false when no required permission is present'
  );
});

test('AUTH-02: Unrelated permissions do NOT grant evaluations access individually or combined', () => {
  const unrelatedKeys = ['dashboard', 'tasks', 'announcements', 'whatsapp', 'ai_assistant'];

  // Test each unrelated permission individually
  for (const key of unrelatedKeys) {
    const permissions = { [key]: true };
    assert.equal(
      canAccessEvaluations(permissions, false),
      false,
      `Unrelated permission '${key}' must not grant evaluations access`
    );
  }

  // Test all unrelated permissions combined
  const allUnrelated = Object.fromEntries(unrelatedKeys.map((k) => [k, true]));
  assert.equal(
    canAccessEvaluations(allUnrelated, false),
    false,
    'Combination of all unrelated permissions must not grant evaluations access'
  );
});

test('AUTH-02: Combined evaluation permissions continue to grant access', () => {
  assert.equal(canAccessEvaluations({ ranking: true, notes: true }, false), true);
  assert.equal(canAccessEvaluations({ ranking: true, members: true }, false), true);
  assert.equal(canAccessEvaluations({ notes: true, members: true }, false), true);
  assert.equal(canAccessEvaluations({ ranking: true, notes: true, members: true }, false), true);
});

test('AUTH-02: Owner status grants access even with empty or missing permissions', () => {
  assert.equal(canAccessEvaluations({}, true), true, 'Owner must have access even with empty permissions');
  assert.equal(canAccessEvaluations(null, true), true, 'Owner must have access even with null permissions');
  assert.equal(canAccessEvaluations(undefined, true), true, 'Owner must have access even with undefined permissions');
  assert.equal(hasAdminPermission({}, EVALUATION_PERMISSIONS, true), true);
});

test('AUTH-02: Standard admin role does not receive blanket bypass without required permissions', () => {
  // Non-owner admin with empty or irrelevant permissions must be rejected
  const standardAdminEmpty = {};
  assert.equal(canAccessEvaluations(standardAdminEmpty, false), false);

  const standardAdminTasksOnly = { tasks: true };
  assert.equal(canAccessEvaluations(standardAdminTasksOnly, false), false);
});

test('AUTH-02: hasAdminPermission works consistently for single permission and permission arrays', () => {
  // Single permission
  assert.equal(hasAdminPermission({ tasks: true }, 'tasks', false), true);
  assert.equal(hasAdminPermission({ tasks: false }, 'tasks', false), false);
  assert.equal(hasAdminPermission({ members: true }, 'tasks', false), false);
  assert.equal(hasAdminPermission({}, 'tasks', true), true, 'Owner bypass applies to single permission');

  // Array of permissions
  assert.equal(hasAdminPermission({ ranking: true }, ['ranking', 'notes'], false), true);
  assert.equal(hasAdminPermission({ notes: true }, ['ranking', 'notes'], false), true);
  assert.equal(hasAdminPermission({ tasks: true }, ['ranking', 'notes'], false), false);
  assert.equal(hasAdminPermission({}, ['ranking', 'notes'], true), true, 'Owner bypass applies to array');
});

test('AUTH-02: Mathematical consistency check across all 2^9 permission combinations', () => {
  const allKeys = ADMIN_PERMISSION_OPTIONS.map((o) => o.key);
  assert.equal(allKeys.length, 9, 'There must be exactly 9 admin permissions');

  // Exhaustively test all 512 possible permission configurations
  const totalCombinations = 1 << allKeys.length;
  for (let mask = 0; mask < totalCombinations; mask++) {
    const permissions = {};
    for (let bit = 0; bit < allKeys.length; bit++) {
      if ((mask & (1 << bit)) !== 0) {
        permissions[allKeys[bit]] = true;
      }
    }

    const hasEvaluations = permissions.evaluations === true;
    const hasRanking = permissions.ranking === true;
    const hasNotes = permissions.notes === true;
    const hasMembers = permissions.members === true;
    const expectedAccess = hasEvaluations || hasRanking || hasNotes || hasMembers;

    const actualAccessNonOwner = canAccessEvaluations(permissions, false);
    const actualHelperNonOwner = hasAdminPermission(permissions, EVALUATION_PERMISSIONS, false);

    assert.equal(
      actualAccessNonOwner,
      expectedAccess,
      `Mismatch at mask ${mask.toString(2)}: expected ${expectedAccess}, got ${actualAccessNonOwner}`
    );
    assert.equal(
      actualHelperNonOwner,
      expectedAccess,
      `Helper mismatch at mask ${mask.toString(2)}: expected ${expectedAccess}, got ${actualHelperNonOwner}`
    );

    // Owner check must always be true
    assert.equal(canAccessEvaluations(permissions, true), true);
    assert.equal(hasAdminPermission(permissions, EVALUATION_PERMISSIONS, true), true);
  }
});

test('AUTH-02: Source verification - Route guard in router/index.tsx uses EVALUATION_PERMISSIONS', () => {
  const routerCode = readProjectFile('frontend/src/router/index.tsx');

  // Verify import
  assert.match(
    routerCode,
    /import\s*\{[^}]*EVALUATION_PERMISSIONS[^}]*\}\s*from\s*['"]\.\.\/features\/admin\/access\/permissions['"]/,
    'router/index.tsx must import EVALUATION_PERMISSIONS from permissions'
  );
  assert.match(
    routerCode,
    /import\s*\{[^}]*hasAdminPermission[^}]*\}\s*from\s*['"]\.\.\/features\/admin\/access\/permissions['"]/,
    'router/index.tsx must import hasAdminPermission from permissions'
  );

  // Verify RequireAdminPermission implementation
  assert.match(
    routerCode,
    /function\s+RequireAdminPermission[\s\S]*?hasAdminPermission\(\s*access\.data\?\.permissions,\s*permission,\s*access\.data\?\.is_owner\s*\)/,
    'RequireAdminPermission must delegate to hasAdminPermission'
  );

  // Verify evaluations route
  assert.match(
    routerCode,
    /path:\s*['"]evaluations['"],\s*element:\s*<AdminSection\s+permission=\{EVALUATION_PERMISSIONS\}>/,
    "evaluations route must be protected with AdminSection permission={EVALUATION_PERMISSIONS}"
  );

  // Verify it does NOT use permission="ranking" anymore
  assert.doesNotMatch(
    routerCode,
    /path:\s*['"]evaluations['"],\s*element:\s*<AdminSection\s+permission=["']ranking["']>/,
    "evaluations route must not be restricted to permission='ranking'"
  );
});

test('AUTH-02: Source verification - AppSidebar.tsx uses EVALUATION_PERMISSIONS and hasAdminPermission', () => {
  // نموذج التنقل اتنقل لـ navigation.ts والقائمة الجانبية بتستخدمه؛ العقد نفسه لازم يفضل متحقق.
  const sidebarCode = readProjectFile('frontend/src/components/layout/navigation.ts');
  assert.match(readProjectFile('frontend/src/components/layout/AppSidebar.tsx'), /from '\.\/navigation'/, 'AppSidebar.tsx must use the shared navigation model');

  // Verify imports
  assert.match(
    sidebarCode,
    /import\s*\{[^}]*EVALUATION_PERMISSIONS[^}]*\}\s*from\s*['"]\.\.\/\.\.\/features\/admin\/access\/permissions['"]/,
    'AppSidebar.tsx must import EVALUATION_PERMISSIONS from permissions'
  );
  assert.match(
    sidebarCode,
    /import\s*\{[^}]*hasAdminPermission[^}]*\}\s*from\s*['"]\.\.\/\.\.\/features\/admin\/access\/permissions['"]/,
    'AppSidebar.tsx must import hasAdminPermission from permissions'
  );

  // Verify SidebarLink item definition
  assert.match(
    sidebarCode,
    /to:\s*['"]\/admin\/evaluations['"][\s\S]*?permission:\s*EVALUATION_PERMISSIONS/,
    'AppSidebar.tsx must define evaluations link with permission: EVALUATION_PERMISSIONS'
  );

  // Verify canSee uses hasAdminPermission
  assert.match(
    sidebarCode,
    /hasAdminPermission\(\s*permissions,\s*item\.permission,\s*isOwner\s*\)/,
    'canSeeNavItem in navigation.ts must evaluate hasAdminPermission'
  );
});

test('AUTH-02: Database RLS contract verification - migration 0021 defines ranking OR notes OR members', () => {
  const migrationCode = readProjectFile('backend/migrations/0021_member_evaluations.sql');

  // Verify the RLS policy text in migration 0021
  assert.match(
    migrationCode,
    /CREATE\s+POLICY\s+"Admins manage member evaluations"[\s\S]*?ON\s+public\.member_evaluations[\s\S]*?USING\s*\(\s*public\.has_admin_permission\('ranking'\)\s*OR\s*public\.has_admin_permission\('notes'\)\s*OR\s*public\.has_admin_permission\('members'\)\s*\)/,
    'Migration 0021 must contain the exact RLS policy with ranking OR notes OR members'
  );
});
