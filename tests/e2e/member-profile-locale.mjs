// Local-only regression. Every external HTTP request is mocked or blocked.
// Run a local Vite server, then: node tests/e2e/member-profile-locale.mjs
import assert from 'node:assert/strict';
import { chromium } from '../../frontend/node_modules/@playwright/test/index.mjs';
import { ALL_ROWS, rpcFixture } from '../../frontend/scripts/ux-mock-fixtures.mjs';

const base = process.env.WASLA_TEST_URL || 'http://127.0.0.1:5180';
if (!['127.0.0.1', 'localhost'].includes(new URL(base).hostname)) throw new Error('This test requires a local server');
const original = {
  id: 1, email: 'profile@example.test', full_name: 'عضو اختبار', phone: null,
  residence: 'القاهرة', work_conditions: null, bio: null, device: 'جهاز قديم',
  gender: 'قيمة قديمة', can_go_alexandria: false, custom_fields: { '91': 'الرئيسية' },
};
const fields = [{ id: 91, label: 'اسم الفريق', field_type: 'select', options: ['الرئيسية', 'المهام'], placeholder: '', is_required: false, sort_order: 1, show_in_card: true, is_active: true }];
let saved = { ...original };
let failNext = true;
const patches = [];
const browser = await chromium.launch({ headless: true });
try {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  await context.addInitScript((profile) => {
    if (!localStorage.getItem('wasla_member_session')) {
      localStorage.setItem('wasla_member_session', JSON.stringify({ ...profile, completion_rank: 45, session_token: null }));
      localStorage.setItem('wasla_device_token', 'test-device-token');
      localStorage.setItem('wasla_member_remember', '1');
    }
  }, original);
  await context.route('**/*', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.origin === new URL(base).origin) return route.continue();
    if (!url.hostname.endsWith('.supabase.co')) return route.abort('blockedbyclient');
    let payload = null;
    let status = 200;
    const body = req.postData() ? JSON.parse(req.postData()) : {};
    if (url.pathname.endsWith('/rpc/get_member_self_profile')) payload = { profile: saved, custom_fields: fields };
    else if (url.pathname.endsWith('/rpc/update_member_self_profile')) {
      patches.push(body);
      await new Promise((resolve) => setTimeout(resolve, 350));
      if (failNext) { failNext = false; status = 400; payload = { code: 'P0001', message: 'INVALID_PROFILE_VALUE: راجع البيانات.' }; }
      else { saved = { ...saved, ...body.p_patch, custom_fields: { ...saved.custom_fields, ...body.p_patch.custom_fields } }; payload = { ...saved, completion_rank: 999, session_token: 'must-not-store' }; }
    } else if (url.pathname.includes('/rest/v1/rpc/')) payload = rpcFixture(url.pathname.split('/').pop(), body).data;
    else if (url.pathname.startsWith('/rest/v1/')) payload = ALL_ROWS[url.pathname.split('/').pop()] || [];
    else if (url.pathname.startsWith('/auth/v1/')) payload = {};
    else return route.abort('blockedbyclient');
    return route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(payload), headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' } });
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(`${base}/portal/profile`);
  const form = page.locator('form');
  const name = form.locator('input').nth(1);
  await name.waitFor();
  assert.equal(await page.locator('html').getAttribute('dir'), 'rtl');
  assert.equal(await form.getByLabel('اسم الفريق', { exact: false }).inputValue(), 'الرئيسية');
  assert.equal(await form.locator('select').nth(0).inputValue(), 'جهاز قديم');
  await name.fill('عضو جديد للاختبار');
  await page.getByRole('button', { name: 'Switch to English', exact: true }).first().click();
  assert.equal(await name.inputValue(), 'عضو جديد للاختبار');
  assert.equal(await page.locator('html').getAttribute('dir'), 'ltr');
  assert.equal(await form.evaluate((el) => getComputedStyle(el).direction), 'ltr');
  assert.equal(await form.getByLabel('اسم الفريق', { exact: false }).inputValue(), 'الرئيسية');
  assert.equal(await form.getByLabel('اسم الفريق', { exact: false }).locator('option').nth(1).textContent(), 'الرئيسية');
  await form.locator('button[type="submit"]').click();
  await page.waitForFunction(() => document.querySelector('form input:not([type="email"])')?.disabled || document.querySelector('form fieldset')?.disabled);
  assert.equal(await name.isDisabled(), true);
  await page.waitForFunction(() => !document.querySelector('form fieldset')?.disabled);
  assert.equal(await name.inputValue(), 'عضو جديد للاختبار', 'failed save must preserve typed edits');
  await form.locator('button[type="submit"]').click();
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('wasla_member_session') || '{}').full_name === 'عضو جديد للاختبار');
  assert.equal(patches.length, 2);
  assert.deepEqual(patches[1].p_patch, { full_name: 'عضو جديد للاختبار' });
  assert.equal(patches[1].p_device_token, 'test-device-token');
  const session = await page.evaluate(() => JSON.parse(localStorage.getItem('wasla_member_session')));
  assert.equal(session.completion_rank, 45, 'protected fields cannot be overwritten by an RPC response');
  assert.equal(session.session_token, null);
  await page.reload();
  await page.locator('form input').nth(1).waitFor();
  assert.equal(await page.locator('html').getAttribute('lang'), 'en', 'language persists after reload');
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 2);
  assert.equal(overflow, false, 'narrow English form must not overflow');
  assert.deepEqual(errors, []);
  console.log('PASS: member profile language, direction, draft retention, dirty-only PATCH, protected response filtering, persistence, mobile width (mocked API only)');
  await context.close();
  const authContext = await browser.newContext({ serviceWorkers: 'block' });
  await authContext.route('**/*', (route) => {
    if (new URL(route.request().url()).origin === new URL(base).origin) return route.continue();
    if (new URL(route.request().url()).pathname.endsWith('/rpc/get_platform_settings')) {
      return route.fulfill({ contentType: 'application/json', body: JSON.stringify(rpcFixture('get_platform_settings').data) });
    }
    return route.abort('blockedbyclient');
  });
  const authPage = await authContext.newPage();
  await authPage.goto(`${base}/admin/login`);
  const email = authPage.locator('input[type="email"]');
  const password = authPage.locator('input[type="password"]');
  await email.fill('administrator@example.test');
  await password.fill('mock-password-not-submitted');
  await authPage.getByRole('button', { name: 'Switch to English', exact: true }).first().click();
  assert.equal(await email.inputValue(), 'administrator@example.test');
  assert.equal(await password.inputValue(), 'mock-password-not-submitted');
  assert.equal(await authPage.locator('html').getAttribute('dir'), 'ltr');
  console.log('PASS: admin login language switch preserves unsent form values (all external requests blocked)');
  await authContext.close();
  const inviteContext = await browser.newContext({ serviceWorkers: 'block' });
  await inviteContext.addInitScript(() => localStorage.setItem('wasla_locale_v1', 'en'));
  let inviteValid = true;
  await inviteContext.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (url.origin === new URL(base).origin) return route.continue();
    if (url.pathname.endsWith('/rpc/get_member_invite_context')) {
      const data = inviteValid ? { valid: true, custom_fields: [] } : { valid: false, reason: 'EXPIRED' };
      return route.fulfill({ contentType: 'application/json', body: JSON.stringify(data) });
    }
    if (url.pathname.endsWith('/rpc/get_platform_settings')) {
      return route.fulfill({ contentType: 'application/json', body: JSON.stringify(rpcFixture('get_platform_settings').data) });
    }
    return route.abort('blockedbyclient');
  });
  const invitePage = await inviteContext.newPage();
  await invitePage.goto(`${base}/join/wsl_${'a'.repeat(96)}`);
  const device = invitePage.locator('form select').nth(1);
  await device.selectOption({ label: 'Laptop' });
  assert.equal(await device.inputValue(), 'لابتوب', 'English option labels must retain canonical stored values');
  inviteValid = false;
  await invitePage.goto(`${base}/join/wsl_${'b'.repeat(96)}`);
  const reason = invitePage.locator('p.rounded-xl');
  await reason.waitFor();
  assert.doesNotMatch(await reason.textContent(), /[\u0600-\u06ff]/, 'expired invite reason must be English');
  console.log('PASS: English registration retains canonical device values and translates expired invite reason (mocked API only)');
  await inviteContext.close();
} finally {
  await browser.close();
}
