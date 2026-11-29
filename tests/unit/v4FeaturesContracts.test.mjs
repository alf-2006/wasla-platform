import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..', '..');
const read = (rel) => readFileSync(resolve(ROOT, rel), 'utf8');

test('Wasla V4: all 7 feature migrations, edge function, bridge hooks, and frontend modules exist & uphold security invariants', () => {
  const requiredFiles = [
    'backend/migrations/0035_team_resources_and_storage.sql',
    'backend/migrations/0036_polls_and_leave_requests.sql',
    'backend/migrations/0037_badges_certificates_and_unified_notifications.sql',
    'backend/migrations/0038_analytics_views_and_bonus_statement.sql',
    'backend/migrations/0040_poll_reopen_clears_expiry.sql',
    'backend/migrations/apply_0035_0038.sql',
    'supabase/migrations/20260101000005_v4_team_resources.sql',
    'supabase/migrations/20260101000006_v4_polls_and_leave_requests.sql',
    'supabase/migrations/20260101000007_v4_badges_certificates_and_notifications.sql',
    'supabase/migrations/20260101000008_v4_analytics_and_bonus_statement.sql',
    'supabase/tests/database/05_v4_features.test.sql',
    'backend/supabase/functions/team-resources/index.ts',
    'frontend/src/features/resources/ResourcesPage.tsx',
    'frontend/src/features/resources/MemberResourcesSection.tsx',
    'frontend/src/features/polls/PollsPage.tsx',
    'frontend/src/features/polls/MemberPollsSection.tsx',
    'frontend/src/features/leaves/LeavesPage.tsx',
    'frontend/src/features/leaves/MemberLeavesSection.tsx',
    'frontend/src/features/badges/BadgesShowcase.tsx',
    'frontend/src/features/reports/MemberCertificatesSection.tsx',
    'frontend/src/features/reports/VerifyCertificatePage.tsx',
    'frontend/src/features/analytics/AnalyticsPage.tsx',
    'frontend/src/features/analytics/BonusStatementPanel.tsx',
    'frontend/src/features/portal/notificationsApi.ts',
    'frontend/src/features/portal/team-lead/TeamLeadV4Tabs.tsx',
  ];

  for (const rel of requiredFiles) {
    assert.ok(existsSync(resolve(ROOT, rel)), `Missing required V4 file: ${rel}`);
  }

  // Dual-track SQL parity between backend/migrations/0035..0038 and supabase/migrations/
  const pairs = [
    ['backend/migrations/0035_team_resources_and_storage.sql', 'supabase/migrations/20260101000005_v4_team_resources.sql'],
    ['backend/migrations/0036_polls_and_leave_requests.sql', 'supabase/migrations/20260101000006_v4_polls_and_leave_requests.sql'],
    ['backend/migrations/0037_badges_certificates_and_unified_notifications.sql', 'supabase/migrations/20260101000007_v4_badges_certificates_and_notifications.sql'],
    ['backend/migrations/0038_analytics_views_and_bonus_statement.sql', 'supabase/migrations/20260101000008_v4_analytics_and_bonus_statement.sql'],
  ];
  for (const [a, b] of pairs) {
    assert.equal(read(a), read(b), `Dual-track migration mismatch between ${a} and ${b}`);
  }

  // Leave pause defense-in-depth present in both DB claim_task_reminder and bridge reminderScheduler
  assert.match(read('backend/migrations/0036_polls_and_leave_requests.sql'), /is_member_on_approved_leave/);
  assert.match(read('backend/whatsapp-bridge/src/reminderScheduler.ts'), /filterMembersOnLeave/);
  assert.match(read('backend/whatsapp-bridge/src/server.ts'), /\/v1\/send-poll-reminder/);

  // Reopening an expired poll must clear the old deadline; otherwise it remains effectively closed.
  const reopenMigration = read('backend/migrations/0040_poll_reopen_clears_expiry.sql');
  assert.match(reopenMigration, /SET status = 'open', closes_at = NULL/);
  assert.match(reopenMigration, /admin_set_poll_status/);
  assert.match(read('frontend/src/features/polls/PollsPage.tsx'), /const next = poll\.is_effective_open \? 'closed' : 'open'/);

  // Certificate verification endpoint exposes zero PII columns (no email/phone)
  const m37 = read('backend/migrations/0037_badges_certificates_and_unified_notifications.sql');
  const verifyBlock = m37.slice(m37.indexOf('CREATE OR REPLACE FUNCTION public.verify_certificate_code'));
  const verifyEnd = verifyBlock.indexOf('REVOKE ALL ON FUNCTION public.verify_certificate_code');
  const verifyBody = verifyBlock.slice(0, verifyEnd);
  assert.ok(!verifyBody.includes('m.email') && !verifyBody.includes('m.phone'), 'verify_certificate_code must never leak member email or phone');

  // Router & Sidebar register all 4 new admin pages + public /verify/:code
  const router = read('frontend/src/router/index.tsx');
  for (const route of ["path: 'analytics'", "path: 'resources'", "path: 'polls'", "path: 'leaves'", "path: '/verify/:code'"]) {
    assert.ok(router.includes(route), `Router missing ${route}`);
  }
});

test('Android APK native bridge: file exports, external URLs, and public web URLs work cleanly in WebView', () => {
  const mainActivity = read('frontend/android/app/src/main/java/com/wasla/app/MainActivity.java');
  assert.match(mainActivity, /addJavascriptInterface\(.+"WaslaNativeFiles"\)/);
  assert.match(mainActivity, /setDownloadListener/);
  assert.match(mainActivity, /MediaStore\.Downloads/);
  assert.match(mainActivity, /FileProvider\.getUriForFile/);
  assert.match(mainActivity, /isTrustedOrigin/);
  assert.match(mainActivity, /isSafeExternalHttpUrl/);

  const capTs = read('frontend/src/lib/capacitor.ts');
  assert.match(capTs, /export function resolvePublicWebOrigin/);
  assert.match(capTs, /export async function saveOrShareNativeFile/);
  assert.match(capTs, /export function openExternalUrlSafe/);

  const certRenderer = read('frontend/src/features/reports/certificateRenderer.ts');
  assert.match(certRenderer, /saveOrShareNativeFile/);
  assert.match(certRenderer, /export async function saveWorkbookFile/);

  // All Excel exports must flow through saveWorkbookFile (never raw XLSX.writeFile)
  for (const rel of [
    'frontend/src/features/analytics/exportStatement.ts',
    'frontend/src/features/reports/monthlyReportPdf.ts',
    'frontend/src/features/admin/audit/AuditLogPage.tsx',
    'frontend/src/features/members/memberExcel.ts',
  ]) {
    const content = read(rel);
    assert.ok(!content.includes('XLSX.writeFile('), `${rel} must use saveWorkbookFile instead of XLSX.writeFile for APK support`);
    assert.match(content, /saveWorkbookFile/);
  }

  // Certificate QR & message previews must use resolvePublicWebOrigin (never raw window.location.origin)
  assert.match(read('frontend/src/features/reports/MemberCertificatesSection.tsx'), /resolvePublicWebOrigin/);
  assert.match(read('frontend/src/features/messages/preview.ts'), /resolvePublicWebOrigin/);
  assert.match(read('backend/whatsapp-bridge/src/server.ts'), /resolvePublicPortalOrigin/);
});
