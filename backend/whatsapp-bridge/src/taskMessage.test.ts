import assert from 'node:assert/strict';
import test from 'node:test';
import { BRIDGE_FEATURES, brandFromSettings, buildAnnouncementMessageText, buildTaskMessageText, DEFAULT_MESSAGE_BRAND, fetchMessageBrand, fetchStoredTemplate, normalizePhone, parseCustomTemplate } from './taskMessage.js';

test('normalizes Egyptian mobile numbers to international format', () => {
  assert.equal(normalizePhone('010 1234 5678'), '201012345678');
  assert.equal(normalizePhone('+20 101 234 5678'), '201012345678');
});

test('rejects missing or malformed phone numbers', () => {
  assert.equal(normalizePhone(''), null);
  assert.equal(normalizePhone('123'), null);
  assert.equal(normalizePhone('20-abc'), null);
});

const member = { full_name: 'أحمد علي' };
const task = { title: 'تصميم البوستر', has_deadline: false, deadline_date: null, bonus_points: 0 };
const announcement = { title: 'اجتماع', content: 'الساعة 7', priority: 'normal' };

test('task message uses the neutral default identity when no platform settings exist', () => {
  const text = buildTaskMessageText(member, task, 'https://example.com');
  assert.match(text, /على منصة الفريق بعنوان/);
  assert.match(text, /ادخل على بوابة الفريق عشان/);
  assert.ok(text.endsWith('فريق الإدارة.'));
  assert.doesNotMatch(text, /وصلة/);
});

test('a configured identity reproduces the original wording exactly', () => {
  const brand = brandFromSettings({ short_name: 'وصلة', admin_signature: 'إدارة وصلة' });
  const text = buildTaskMessageText(member, task, 'https://example.com', brand);
  assert.match(text, /على منصة وصلة بعنوان/);
  assert.match(text, /ادخل على بوابة وصلة عشان/);
  assert.ok(text.endsWith('فريق إدارة وصلة.'));
});

test('task and announcement messages use the customized platform identity', () => {
  const brand = brandFromSettings({ short_name: 'نبض', admin_signature: 'إدارة نبض', platform_name: 'نبض تك' });
  const taskText = buildTaskMessageText(member, task, 'https://example.com', brand);
  assert.match(taskText, /على منصة نبض بعنوان/);
  assert.ok(taskText.endsWith('فريق إدارة نبض.'));
  assert.doesNotMatch(taskText, /وصلة/);
  const annText = buildAnnouncementMessageText(member, announcement, 'https://example.com', brand);
  assert.match(annText, /بوابة نبض عشان/);
  assert.ok(annText.endsWith('إدارة نبض.'));
});

test('brand falls back to defaults for missing, blank or malformed settings', () => {
  assert.deepEqual(brandFromSettings(null), DEFAULT_MESSAGE_BRAND);
  assert.deepEqual(brandFromSettings({ short_name: '   ', admin_signature: 42 }), DEFAULT_MESSAGE_BRAND);
  assert.equal(brandFromSettings({ short_name: 'نبض\n\u0007' }).short_name, 'نبض');
});

test('fetchMessageBrand never throws and falls back when the RPC is missing', async () => {
  const missing = { rpc: async () => ({ data: null, error: { code: 'PGRST202' } }) };
  assert.deepEqual(await fetchMessageBrand(missing), DEFAULT_MESSAGE_BRAND);
  const crashing = { rpc: () => { throw new Error('network'); } };
  assert.deepEqual(await fetchMessageBrand(crashing), DEFAULT_MESSAGE_BRAND);
  const ok = { rpc: async () => ({ data: { short_name: 'نبض', admin_signature: 'إدارة نبض' }, error: null }) };
  assert.deepEqual(await fetchMessageBrand(ok), { short_name: 'نبض', admin_signature: 'إدارة نبض' });
});

test('task message includes the task details, team and bonus, and drops empty lines', () => {
  const brand = brandFromSettings({ short_name: 'وصلة', admin_signature: 'إدارة وصلة' });
  const detailed = { title: 'تصميم البوستر', description: 'صمم بوستر للحدث\nمقاس A4', has_deadline: true, deadline_date: '2026-12-01', bonus_points: 10 };
  const text = buildTaskMessageText(member, detailed, 'https://example.com/', brand, undefined, ['تيم الهارد']);
  assert.match(text, /📝 \*تفاصيل المهمة:\* صمم بوستر للحدث\nمقاس A4/);
  assert.match(text, /👥 \*الفريق:\* تيم الهارد/);
  assert.match(text, /🎁 \*بونص المهمة بعد الاعتماد:\* 10 نقطة/);
  assert.match(text, /📅 \*الموعد النهائي لإنجاز المهمة:\* .*2026/);
  assert.match(text, /🔗 https:\/\/example\.com\/login/);
  const bare = buildTaskMessageText(member, task, 'https://example.com', brand);
  assert.doesNotMatch(bare, /تفاصيل المهمة:|الفريق:|الموعد النهائي|بونص/);
  assert.doesNotMatch(bare, /\n{3,}/);
  assert.equal(bare, 'أهلًا أحمد علي 👋،\n\nحابين نبلغك إن اتسندت لك مهمة جديدة على منصة وصلة بعنوان:\n📌 *«تصميم البوستر»*\n\nمن فضلك ادخل على بوابة وصلة عشان تراجع تفاصيل المهمة وتبدأ التنفيذ:\n🔗 https://example.com/login\n\nنتمنالك التوفيق،\nفريق إدارة وصلة.');
});
test('a custom template edited at send time replaces the default wording', () => {
  const custom = 'يا {الاسم_الأول}، عندك مهمة: {عنوان_المهمة}\nالتفاصيل: {تفاصيل_المهمة}\n{متغير_غريب}';
  const text = buildTaskMessageText(member, { ...task, description: 'اعمل كذا' }, 'https://example.com', DEFAULT_MESSAGE_BRAND, custom);
  assert.equal(text, 'يا أحمد، عندك مهمة: تصميم البوستر\nالتفاصيل: اعمل كذا\n{متغير_غريب}');
  const blank = buildTaskMessageText(member, task, 'https://example.com', DEFAULT_MESSAGE_BRAND, '   ');
  assert.equal(blank, buildTaskMessageText(member, task, 'https://example.com'));
  const ann = buildAnnouncementMessageText(member, { ...announcement, priority: 'urgent' }, 'https://example.com', DEFAULT_MESSAGE_BRAND, '{رمز_الأولوية} {الأولوية}: {عنوان_الإعلان}\n{نص_الإعلان}');
  assert.equal(ann, '🚨 عاجل: اجتماع\nالساعة 7');
});
test('custom message input is validated', () => {
  assert.deepEqual(parseCustomTemplate(undefined), { ok: true, template: '' });
  assert.deepEqual(parseCustomTemplate(null), { ok: true, template: '' });
  assert.deepEqual(parseCustomTemplate('أهلًا {الاسم}'), { ok: true, template: 'أهلًا {الاسم}' });
  assert.equal(parseCustomTemplate(42).ok, false);
  assert.equal(parseCustomTemplate('ب'.repeat(2001)).ok, false);
  assert.equal(parseCustomTemplate('ب'.repeat(2000)).ok, true);
});
test('stored templates fall back to the built-in template when missing', async () => {
  const missing = { rpc: async () => ({ data: null, error: { code: 'PGRST202' } }) };
  assert.equal(await fetchStoredTemplate(missing, 'task'), '');
  const crashing = { rpc: () => { throw new Error('network'); } };
  assert.equal(await fetchStoredTemplate(crashing, 'announcement'), '');
  const ok = { rpc: async () => ({ data: { whatsapp_task: 'T {الاسم}', whatsapp_announcement: 'A' }, error: null }) };
  assert.equal(await fetchStoredTemplate(ok, 'task'), 'T {الاسم}');
  assert.equal(await fetchStoredTemplate(ok, 'announcement'), 'A');
  assert.ok(BRIDGE_FEATURES.includes('message-templates'));
});
