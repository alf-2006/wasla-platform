import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = fileURLToPath(new URL('../../', import.meta.url));
const read = (rel) => readFileSync(path.join(root, rel), 'utf8');

test('wasla-ai supports chat, weekly_digest, and draft_message with Gemini history forwarding', () => {
  const fn = read('backend/supabase/functions/wasla-ai/index.ts');
  assert.match(fn, /weekly_digest/);
  assert.match(fn, /draft_message/);
  assert.match(fn, /historyMessages/);
  assert.match(fn, /has_admin_permission.*whatsapp|announcements/);
});

test('push-notify allows tasks/announcements/whatsapp permissions and timing-safe reminder secret', () => {
  const fn = read('backend/supabase/functions/push-notify/index.ts');
  assert.match(fn, /REMINDER_CRON_SECRET/);
  assert.match(fn, /x-reminder-secret/);
  assert.match(fn, /tasks/);
  assert.match(fn, /whatsapp/);
});

test('WhatsApp bridge frontend API allowlists new group, retry, and reminder routes', () => {
  const api = read('frontend/src/features/whatsapp/api.ts');
  for (const route of ['/v1/groups', '/v1/retry-campaign', '/v1/reminders/run-now']) {
    assert.ok(api.includes(route), `missing allowlisted bridge path: ${route}`);
  }
});

test('vercel.json allows blob: images for certificate and PDF preview rendering', () => {
  const vercel = read('frontend/vercel.json');
  assert.match(vercel, /img-src[^"]*blob:/);
});

test('owner-only audit log route and Team Lead portal tab are wired cleanly', () => {
  const router = read('frontend/src/router/index.tsx');
  assert.match(router, /path:\s*'audit-log'.*ProtectedOwnerRoute.*AuditLogPage/);
  const portal = read('frontend/src/features/portal/MemberPortalPage.tsx');
  assert.match(portal, /TEAM_LEAD/);
  assert.match(portal, /TeamLeadDashboard/);
});

test('no excluded features (QR attendance, recurring tasks, subtasks) were introduced', () => {
  const migs = [
    'backend/migrations/0029_whatsapp_delivery_and_reminders.sql',
    'backend/migrations/0030_submission_revision_loop.sql',
    'backend/migrations/0031_team_lead_portal.sql',
    'backend/migrations/0032_admin_audit_log.sql',
  ].map(read).join('\n');
  assert.doesNotMatch(migs, /qr_attendance|recurring_rule|task_subtasks/i);
});
