import assert from 'node:assert/strict';
import test from 'node:test';
import { createLogLineFilter } from './logFilter.js';
import { parseMediaDescriptor } from './mediaLoader.js';
import { computeAntiBanDelayMs, maskPhone, WhatsAppSendQueue } from './sendQueue.js';
import { filterMembersOnLeave, getCairoDateString, isWithinQuietHours, matchReminderWindow, parseDeadlineTimestamp } from './reminderScheduler.js';
import { isValidGroupJid, isValidOutboundJid } from './connection.js';
import { resolvePublicPortalOrigin } from './config.js';
import { BRIDGE_FEATURES, buildReminderMessageText } from './taskMessage.js';
import { allowRequest, resetRateLimits } from './rateLimit.js';

test('logFilter drops libsignal SessionEntry blocks and privKey lines while keeping bridge logs', () => {
  const shouldDrop = createLogLineFilter();
  assert.equal(shouldDrop('WhatsApp QR bridge listening on port 3030\n'), false);
  assert.equal(shouldDrop('Closing session: SessionEntry {\n'), true);
  assert.equal(shouldDrop('  _chains: {\n'), true);
  assert.equal(shouldDrop('    privKey: <Buffer 90 4d 62 42>\n'), true);
  assert.equal(shouldDrop('  }\n'), true);
  assert.equal(shouldDrop('}\n'), true);
  assert.equal(shouldDrop('url generation failed\n'), true);
  assert.equal(shouldDrop('Closing open session in favor of incoming prekey bundle\n'), true);
  assert.equal(shouldDrop('Reminder sweep: scanned=4 wa=2 push=1 errors=0\n'), false);
});

test('mediaLoader validates path traversal, bucket allowlist, and MIME allowlist', () => {
  assert.deepEqual(parseMediaDescriptor(undefined), { ok: true, media: null });
  assert.equal(parseMediaDescriptor({ path: '../secret.png', mimeType: 'image/png' }).ok, false);
  assert.equal(parseMediaDescriptor({ path: '/abs/file.png', mimeType: 'image/png' }).ok, false);
  assert.equal(parseMediaDescriptor({ bucket: 'platform-assets', path: 'logo.png', mimeType: 'image/png' }).ok, false);
  assert.equal(parseMediaDescriptor({ path: 'campaign/evil.exe', mimeType: 'application/x-msdownload' }).ok, false);
  const valid = parseMediaDescriptor({ path: 'campaign/cert-1.pdf', mimeType: 'application/pdf', fileName: 'شهادة.pdf' });
  assert.equal(valid.ok, true);
  if (valid.ok && valid.media) {
    assert.equal(valid.media.bucket, 'whatsapp-media');
    assert.equal(valid.media.fileName, 'شهادة.pdf');
  }
});

test('sendQueue applies anti-ban jitter, periodic cooldown, and serializes sends', async () => {
  const pacing = { minDelayMs: 1800, maxDelayMs: 3500, cooldownEvery: 2, cooldownMs: 9000, dryRun: false, random: () => 0.5 };
  assert.equal(computeAntiBanDelayMs(0, pacing), 0);
  const d1 = computeAntiBanDelayMs(1, pacing);
  assert.ok(d1 >= 1800 && d1 <= 3500);
  const d2 = computeAntiBanDelayMs(2, pacing);
  assert.equal(d2, d1 + 9000);
  assert.equal(computeAntiBanDelayMs(2, { ...pacing, dryRun: true }), 0);
  assert.equal(maskPhone('201012345678'), '••••5678');

  const queue = new WhatsAppSendQueue();
  const sentOrder: string[] = [];
  const sleeps: number[] = [];
  const { done } = await queue.enqueueCampaign(
    null,
    { kind: 'task', title: 'اختبار', templateSource: 'default', targetType: 'members' },
    [
      { memberId: 1, recipientType: 'member', recipientName: 'أول', jid: '201000000001@s.whatsapp.net', text: 'hi 1' },
      { memberId: 2, recipientType: 'member', recipientName: 'تاني', jid: '', text: '', preError: 'رقم غير صالح' },
      { memberId: 3, recipientType: 'member', recipientName: 'تالت', jid: '201000000003@s.whatsapp.net', text: 'hi 3' },
    ],
    async (jid) => {
      sentOrder.push(jid);
      return { accepted: true, simulated: false };
    },
    { minDelayMs: 100, maxDelayMs: 100, cooldownEvery: 10, cooldownMs: 0, dryRun: false, sleep: async (ms) => { sleeps.push(ms); } },
  );
  const res = await done;
  assert.deepEqual(sentOrder, ['201000000001@s.whatsapp.net', '201000000003@s.whatsapp.net']);
  assert.deepEqual(sleeps, [100]);
  assert.equal(res.sent, 2);
  assert.equal(res.failed, 1);
  assert.equal(res.status, 'partial');
});

test('reminderScheduler handles Cairo quiet hours and deadline window matching', () => {
  assert.equal(isWithinQuietHours(23, 23, 8), true);
  assert.equal(isWithinQuietHours(3, 23, 8), true);
  assert.equal(isWithinQuietHours(8, 23, 8), false);
  assert.equal(isWithinQuietHours(14, 23, 8), false);
  assert.equal(isWithinQuietHours(12, 12, 12), false);

  const now = Date.parse('2026-11-22T12:00:00Z');
  assert.equal(matchReminderWindow('2026-11-23T06:00:00Z', now, [24, 3]), 24);
  assert.equal(matchReminderWindow('2026-11-22T14:00:00Z', now, [24, 3]), 3);
  assert.equal(matchReminderWindow('2026-11-25T12:00:00Z', now, [24, 3]), null);
  assert.equal(matchReminderWindow('2026-11-22T11:00:00Z', now, [24, 3]), null);
  assert.ok(parseDeadlineTimestamp('2026-12-01') !== null);

  const reminderText = buildReminderMessageText(
    { full_name: 'محمد أحمد' },
    { title: 'تقرير الشهر', has_deadline: true, deadline_date: '2026-12-01', bonus_points: 5 },
    3,
    'https://admin-wasla.vercel.app',
  );
  assert.match(reminderText, /تذكير سريع يا محمد/);
  assert.match(reminderText, /تقرير الشهر/);
});

test('validates WhatsApp group and user JIDs and advertises upgraded bridge features', () => {
  assert.equal(isValidGroupJid('120363123456789012@g.us'), true);
  assert.equal(isValidGroupJid('201012345678-1620000000@g.us'), true);
  assert.equal(isValidGroupJid('invalid@g.us'), false);
  assert.equal(isValidOutboundJid('201012345678@s.whatsapp.net'), true);
  assert.equal(isValidOutboundJid('120363123456789012@g.us'), true);
  assert.equal(isValidOutboundJid('javascript:alert(1)'), false);

  for (const feat of ['message-templates', 'task-details', 'delivery-queue', 'groups', 'media-attachments', 'auto-reconnect', 'reminders']) {
    assert.ok(BRIDGE_FEATURES.includes(feat), `missing feature ${feat}`);
  }
});

test('reminderScheduler pauses reminders for members on approved leave and computes Cairo date', () => {
  assert.match(getCairoDateString(new Date('2026-11-22T22:30:00Z')), /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(getCairoDateString(new Date('2026-11-22T22:30:00Z')), '2026-11-23');

  const members = [
    { id: 1, full_name: 'نشط' },
    { id: 2, full_name: 'مجاز' },
    { id: 3, full_name: 'نشط 2' },
  ];
  const filtered = filterMembersOnLeave(members, new Set([2]));
  assert.equal(filtered.skippedOnLeave, 1);
  assert.deepEqual(filtered.eligible.map((m) => m.id), [1, 3]);
});

test('resolvePublicPortalOrigin replaces Android APK localhost/capacitor origins with public web URL', () => {
  const pub = 'https://admin-wasla.vercel.app';
  assert.equal(resolvePublicPortalOrigin('https://localhost', pub), pub);
  assert.equal(resolvePublicPortalOrigin('http://localhost:5173', pub), pub);
  assert.equal(resolvePublicPortalOrigin('capacitor://localhost', pub), pub);
  assert.equal(resolvePublicPortalOrigin('', pub), pub);
  assert.equal(resolvePublicPortalOrigin('https://portal.custom-team.org/', pub), 'https://portal.custom-team.org');
});

test('rateLimit blocks requests over the window budget and isolates keys', () => {
  resetRateLimits();
  for (let i = 0; i < 3; i += 1) assert.equal(allowRequest('ip:1.2.3.4', 3, 60_000), true);
  assert.equal(allowRequest('ip:1.2.3.4', 3, 60_000), false);
  assert.equal(allowRequest('ip:5.6.7.8', 3, 60_000), true);
  resetRateLimits();
  assert.equal(allowRequest('ip:1.2.3.4', 3, 60_000), true);
});
