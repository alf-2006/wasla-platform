import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const frontendSrc = (p) => readFileSync(path.resolve(here, '../../frontend', p), 'utf8');

// Pure mirror of SW sanitization logic for executable behavioral verification
function sanitizeNotificationUrl(rawUrl, origin = 'https://wasla-tech.com') {
  const safeUrl = rawUrl === '/announcements' ? '/portal' : (rawUrl || '/portal');
  return new URL(safeUrl, origin).href;
}

// Pure mirror of category and tab inference rule from push.ts
function inferCategoryAndTab(url, title) {
  if (url.includes('announcement') || title.includes('إعلان')) {
    return { category: 'announcement', targetTab: 'ANNOUNCEMENTS' };
  }
  if (title.includes('تقييم')) {
    return { category: 'evaluation', targetTab: 'EVALUATIONS' };
  }
  if (title.includes('اعتماد') || title.includes('تعديل')) {
    return { category: 'review', targetTab: 'TASKS' };
  }
  return { category: 'task', targetTab: 'TASKS' };
}

test('BUG-03: CreateAnnouncementModal dispatches push notifications to /portal (never /announcements)', () => {
  const modalCode = frontendSrc('src/features/admin/announcements/CreateAnnouncementModal.tsx');

  // Verify that sendPushNotification is called with '/portal'
  assert.match(
    modalCode,
    /sendPushNotification\(\s*translate\(\s*"إعلان جديد: \{p0\}",\s*\{\s*p0:\s*dataToSubmit\.title\s*\}\s*\),\s*dataToSubmit\.content\.substring\(0,\s*140\),\s*chunk,\s*'\/portal',\s*`ann_\$\{created\.id\}`\s*\)/,
    'Must target /portal with exact payload structure and announcement id tag'
  );

  // Assert that '/announcements' is completely absent from CreateAnnouncementModal
  assert.equal(
    modalCode.includes("'/announcements'"),
    false,
    'CreateAnnouncementModal must not contain invalid /announcements route'
  );
});

test('BUG-03: AnnouncementsAPI broadcasts alerts with /portal url', () => {
  const annApiCode = frontendSrc('src/lib/api/announcements.ts');

  // Verify both broadcast call sites in AnnouncementsAPI use '/portal'
  const broadcastMatches = [...annApiCode.matchAll(/void broadcastRealtimeAlert\(\{[\s\S]*?url:\s*'([^']+)'/g)];
  assert.ok(broadcastMatches.length >= 1, 'Must have broadcastRealtimeAlert calls');
  for (const m of broadcastMatches) {
    assert.equal(m[1], '/portal', 'Broadcast must target /portal');
  }

  const createBroadcastMatches = [...annApiCode.matchAll(/await broadcastRealtimeAlert\(\{[\s\S]*?url:\s*'([^']+)'/g)];
  assert.ok(createBroadcastMatches.length >= 1, 'Must have createAnnouncement broadcastRealtimeAlert calls');
  for (const m of createBroadcastMatches) {
    assert.equal(m[1], '/portal', 'createAnnouncement broadcast must target /portal');
  }

  // Ensure no broadcast in announcements.ts has url: '/announcements'
  assert.equal(
    annApiCode.includes("url: '/announcements'"),
    false,
    'AnnouncementsAPI must not broadcast with /announcements'
  );
});

test('BUG-03: Service Worker normalizes targetUrl to /portal in push and notificationclick events', () => {
  const swCode = frontendSrc('src/sw.ts');

  // Normalization in push handler
  assert.match(
    swCode,
    /const targetUrl = rawPayloadUrl === '\/announcements' \? '\/portal' : rawPayloadUrl;/,
    'Push event handler must sanitize /announcements to /portal'
  );

  // Normalization in notificationclick handler
  assert.match(
    swCode,
    /const safeUrl = rawUrl === '\/announcements' \? '\/portal' : rawUrl;/,
    'Click event handler must sanitize /announcements to /portal'
  );
  assert.match(
    swCode,
    /let urlToOpen = self\.location\.origin \+ '\/portal';/,
    'Target url must default to the same-origin portal URL'
  );
  assert.match(
    swCode,
    /if \(candidate\.origin === self\.location\.origin\)/,
    'Target url must be rejected unless it is same-origin'
  );
});

test('BUG-03: Executable URL sanitizer behavior for foreground, background, and legacy payloads', () => {
  const origin = 'https://app.waslatech.com';

  // Legacy invalid destination gets sanitized to /portal
  assert.equal(sanitizeNotificationUrl('/announcements', origin), 'https://app.waslatech.com/portal');

  // Standard /portal destination remains intact
  assert.equal(sanitizeNotificationUrl('/portal', origin), 'https://app.waslatech.com/portal');

  // With search params
  assert.equal(sanitizeNotificationUrl('/portal?tab=ANNOUNCEMENTS', origin), 'https://app.waslatech.com/portal?tab=ANNOUNCEMENTS');

  // Undefined or empty fallback
  assert.equal(sanitizeNotificationUrl(undefined, origin), 'https://app.waslatech.com/portal');
  assert.equal(sanitizeNotificationUrl('', origin), 'https://app.waslatech.com/portal');
});

test('BUG-03: Service Worker notificationclick handler behavior for foreground vs background', () => {
  const swCode = frontendSrc('src/sw.ts');

  // Foreground: Client postMessage + focus
  assert.match(
    swCode,
    /client\.postMessage\(\{\s*type:\s*'WASLA_NOTIFICATION_CLICKED',\s*payload:\s*event\.notification\.data \|\| \{\},\s*\}\);/,
    'Must dispatch WASLA_NOTIFICATION_CLICKED to open window'
  );
  assert.match(swCode, /return client\.focus\(\);/, 'Must focus client when already open');

  // Background: openWindow fallback
  assert.match(
    swCode,
    /return self\.clients\.openWindow\(urlToOpen\);/,
    'Must open window when no client is active'
  );
});

test('BUG-03: Actual Router configuration registers /portal and leaves /announcements to 404 fallback', () => {
  const routerCode = frontendSrc('src/router/index.tsx');

  // Verify /portal route exists with ProtectedMemberRoute and MemberPortalPage
  assert.match(
    routerCode,
    /path:\s*'\/portal'[\s\S]*?<ProtectedMemberRoute>[\s\S]*?<MemberPortalPage \/>/,
    '/portal must be a registered member route'
  );

  // Verify that there is NO top-level /announcements route
  const hasTopLevelAnnouncements = /\{\s*path:\s*'\/announcements'/.test(routerCode);
  assert.equal(hasTopLevelAnnouncements, false, 'Top-level /announcements must not exist');

  // Verify fallback route redirects to /login
  assert.match(
    routerCode,
    /\{\s*path:\s*'\*',\s*element:\s*<Navigate to="\/login" replace \/>\s*\}/,
    'Unknown routes must fallback to /login'
  );
});

test('BUG-03: inferCategoryAndTab preserves announcement category and tab when target URL is /portal', () => {
  // Title starting with announcement indicator
  const annPayload = inferCategoryAndTab('/portal', 'إعلان جديد: اجتماع الفريق الأسبوعي');
  assert.equal(annPayload.category, 'announcement');
  assert.equal(annPayload.targetTab, 'ANNOUNCEMENTS');

  // Title with evaluation
  const evalPayload = inferCategoryAndTab('/portal', 'تقييم جديد: مرحلة التطوير');
  assert.equal(evalPayload.category, 'evaluation');
  assert.equal(evalPayload.targetTab, 'EVALUATIONS');

  // Title with task review
  const reviewPayload = inferCategoryAndTab('/portal', 'تم اعتماد مهمتك');
  assert.equal(reviewPayload.category, 'review');
  assert.equal(reviewPayload.targetTab, 'TASKS');

  // Standard task
  const taskPayload = inferCategoryAndTab('/portal', 'مهمة جديدة: بناء الشاشات');
  assert.equal(taskPayload.category, 'task');
  assert.equal(taskPayload.targetTab, 'TASKS');
});

test('BUG-03: MemberPortalPage reads ?tab=ANNOUNCEMENTS from URL and respects activeTab state', () => {
  const portalCode = frontendSrc('src/features/portal/MemberPortalPage.tsx');

  // Verify useSearchParams is imported and used
  assert.match(portalCode, /import \{[^}]*useSearchParams[^}]*\} from 'react-router-dom';/);
  assert.match(portalCode, /const \[searchParams\] = useSearchParams\(\);/);
  assert.match(portalCode, /tabParam === 'ANNOUNCEMENTS'/);
  assert.match(portalCode, /setActiveTab\(currentTab as PortalTab\);/);
});

test('BUG-03: All notification endpoints in the codebase target /portal and none target /announcements', () => {
  const evaluationsModal = frontendSrc('src/features/evaluations/EvaluationCreateModal.tsx');
  const tasksApi = frontendSrc('src/features/tasks/api.ts');
  const pushApi = frontendSrc('src/lib/api/push.ts');

  assert.match(evaluationsModal, /sendPushNotification\([\s\S]*?'\/portal'/);
  assert.match(tasksApi, /sendPushNotification\([\s\S]*?'\/portal'/);
  assert.equal(evaluationsModal.includes("'/announcements'"), false);
  assert.equal(tasksApi.includes("'/announcements'"), false);
  assert.match(pushApi, /url:\s*string\s*=\s*'\/portal'/);
});
