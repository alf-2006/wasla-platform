// Local-only platform settings layout regression.
// All Supabase, auth, storage, font, and other external requests are fulfilled or blocked.
// Run only after the source-side platform-settings tab contract is implemented.
import assert from 'node:assert/strict';
import { chromium } from '../../frontend/node_modules/@playwright/test/index.mjs';
import { ALL_ROWS, ADMIN_USER, PLATFORM_SETTINGS, rpcFixture } from '../../frontend/scripts/ux-mock-fixtures.mjs';

const base = process.env.WASLA_TEST_URL || 'http://127.0.0.1:5180';
const baseUrl = new URL(base);
if (!['127.0.0.1', 'localhost'].includes(baseUrl.hostname)) {
  throw new Error('Local server only: WASLA_TEST_URL must use localhost or 127.0.0.1');
}

const TAB_IDS = ['identity', 'logo', 'design', 'messages', 'preview'];
const TAB_NAMES = {
  ar: {
    identity: 'الهوية والنصوص',
    logo: 'الشعارات',
    design: 'المظهر',
    messages: 'قوالب الرسائل',
    preview: 'المعاينة',
  },
  en: {
    identity: 'Identity and text',
    logo: 'Logos',
    design: 'Appearance',
    messages: 'Message templates',
    preview: 'Preview',
  },
};
const SAVE_LABEL = { ar: 'حفظ التغييرات', en: 'Save changes' };
const REVERT_LABEL = { ar: 'تراجع', en: 'Revert' };
const LOCALE_SWITCH_LABEL = { ar: 'Switch to English', en: 'التبديل إلى العربية' };
const EXPECTED_WIDTHS = [360, 390, 768, 1280, 1440];
const SUPABASE_URL = process.env.VITE_SUPABASE_URL || 'https://placeholder.supabase.co';
const SUPABASE_HOST = new URL(SUPABASE_URL).hostname;
const SUPABASE_STORAGE_KEY = `sb-${SUPABASE_HOST.split('.')[0] || 'placeholder'}-auth-token`;

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function authSession(user) {
  const token = `${btoa(JSON.stringify({ alg: 'HS256', typ: 'JWT' }))}.${btoa(JSON.stringify({
    sub: user.id,
    aud: 'authenticated',
    role: 'authenticated',
    exp: Math.floor(Date.now() / 1000) + 3600,
  }))}.mock`;
  return JSON.stringify({
    access_token: token,
    refresh_token: 'mock-refresh',
    token_type: 'bearer',
    expires_in: 3600,
    expires_at: Math.floor(Date.now() / 1000) + 3600,
    user,
  });
}

function corsHeaders() {
  return {
    'access-control-allow-origin': '*',
    'access-control-allow-headers': '*',
    'access-control-allow-methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS',
  };
}

function responseBody(data) {
  return JSON.stringify(data);
}

function bodyOf(request) {
  const raw = request.postData();
  if (!raw) return {};
  try {
    return JSON.parse(raw);
  } catch {
    return {};
  }
}

async function createMockContext(browser, { width, locale }) {
  const state = {
    platform: {
      ...clone(PLATFORM_SETTINGS),
      is_configured: true,
      updated_at: '2026-11-21T10:00:00.000Z',
    },
    templates: {
      whatsapp_task: 'مهمة جديدة لـ {الاسم}: {عنوان_المهمة}',
      whatsapp_announcement: 'إعلان للفريق: {عنوان_الإعلان}',
      updated_at: '2026-11-21T10:00:00.000Z',
    },
    failNextPlatformSave: false,
    failNextMessageSave: false,
    platformSavePatches: [],
    messageSavePatches: [],
    sentRequests: [],
  };

  const context = await browser.newContext({
    viewport: { width, height: 900 },
    serviceWorkers: 'block',
  });
  await context.addInitScript(({ initialLocale, session, storageKey }) => {
    localStorage.setItem(storageKey, session);
    localStorage.setItem('sb-placeholder-auth-token', session);
    localStorage.setItem('wasla_locale_v1', initialLocale);
  }, { initialLocale: locale, session: authSession(ADMIN_USER), storageKey: SUPABASE_STORAGE_KEY });

  await context.route('**/*', async (route) => {
    const request = route.request();
    const url = new URL(request.url());

    // The local Vite server is the only origin allowed to make a real request.
    if (url.origin === baseUrl.origin) {
      return route.continue();
    }

    // Every non-Supabase external request (Google Fonts, images, analytics, etc.) is blocked.
    if (!(url.hostname === SUPABASE_HOST || url.hostname.endsWith('.supabase.co'))) {
      return route.abort('blockedbyclient');
    }

    if (request.method() === 'OPTIONS') {
      return route.fulfill({ status: 204, headers: corsHeaders(), body: '' });
    }

    const body = bodyOf(request);
    state.sentRequests.push({ method: request.method(), pathname: url.pathname, body });

    if (url.pathname.startsWith('/auth/v1/user')) {
      return route.fulfill({ status: 200, contentType: 'application/json', headers: corsHeaders(), body: responseBody(ADMIN_USER) });
    }
    if (url.pathname.startsWith('/auth/v1/')) {
      return route.fulfill({ status: 200, contentType: 'application/json', headers: corsHeaders(), body: responseBody({}) });
    }

    if (url.pathname.includes('/rpc/')) {
      const rpc = url.pathname.split('/').pop();
      if (rpc === 'update_platform_settings') {
        const patch = body.p_patch && typeof body.p_patch === 'object' ? body.p_patch : {};
        state.platformSavePatches.push(clone(patch));
        if (state.failNextPlatformSave) {
          state.failNextPlatformSave = false;
          return route.fulfill({
            status: 400,
            contentType: 'application/json',
            headers: corsHeaders(),
            body: responseBody({ code: 'MOCK_PLATFORM_SAVE_FAILED', message: 'MOCK_PLATFORM_SAVE_FAILED' }),
          });
        }
        state.platform = {
          ...state.platform,
          ...patch,
          is_configured: true,
          updated_at: '2026-11-21T10:05:00.000Z',
        };
        return route.fulfill({ status: 200, contentType: 'application/json', headers: corsHeaders(), body: responseBody(state.platform) });
      }
      if (rpc === 'get_platform_settings') {
        return route.fulfill({ status: 200, contentType: 'application/json', headers: corsHeaders(), body: responseBody([state.platform]) });
      }
      if (rpc === 'get_admin_access') {
        const fixture = rpcFixture('get_admin_access', body);
        return route.fulfill({ status: 200, contentType: 'application/json', headers: corsHeaders(), body: responseBody(fixture.data) });
      }
      if (rpc === 'get_message_templates') {
        return route.fulfill({ status: 200, contentType: 'application/json', headers: corsHeaders(), body: responseBody(state.templates) });
      }
      if (rpc === 'update_message_templates') {
        const patch = body.p_patch && typeof body.p_patch === 'object' ? body.p_patch : {};
        state.messageSavePatches.push(clone(patch));
        if (state.failNextMessageSave) {
          state.failNextMessageSave = false;
          return route.fulfill({
            status: 400,
            contentType: 'application/json',
            headers: corsHeaders(),
            body: responseBody({ code: 'MOCK_MESSAGE_SAVE_FAILED', message: 'MOCK_MESSAGE_SAVE_FAILED' }),
          });
        }
        state.templates = { ...state.templates, ...patch, updated_at: '2026-11-21T10:06:00.000Z' };
        return route.fulfill({ status: 200, contentType: 'application/json', headers: corsHeaders(), body: responseBody(state.templates) });
      }
      // Keep unrelated admin queries deterministic using the canonical fixtures.
      const fixture = rpcFixture(rpc, body);
      return route.fulfill({ status: 200, contentType: 'application/json', headers: corsHeaders(), body: responseBody(fixture.data) });
    }

    if (url.pathname.startsWith('/rest/v1/')) {
      const table = url.pathname.split('/').filter(Boolean).pop();
      const data = ALL_ROWS[table] || [];
      const wantsObject = (request.headers().accept || '').includes('vnd.pgrst.object');
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: corsHeaders(),
        body: responseBody(wantsObject && Array.isArray(data) ? data[0] || null : data),
      });
    }

    // Storage uploads are not part of this layout test; do not permit real traffic.
    return route.abort('blockedbyclient');
  });

  const page = await context.newPage();
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));
  await page.goto(`${baseUrl.origin}${baseUrl.pathname.replace(/\/$/, '')}/admin/settings`);
  await page.getByTestId('platform-settings').waitFor({ state: 'visible', timeout: 15000 });
  await page.getByRole('tab', { name: TAB_NAMES[locale].identity, exact: true }).waitFor({ state: 'visible', timeout: 15000 });
  return { context, page, state, pageErrors };
}

function tab(page, locale, id) {
  return page.getByRole('tab', { name: TAB_NAMES[locale][id], exact: true });
}

function panel(page, id) {
  return page.locator(`#settings-panel-${id}[data-settings-panel="${id}"]`);
}

async function openTab(page, locale, id) {
  await tab(page, locale, id).click();
  await assertTabIsActive(page, locale, id);
  await panel(page, id).waitFor({ state: 'visible' });
}

async function assertTabIsActive(page, locale, id) {
  assert.equal(await tab(page, locale, id).getAttribute('aria-selected'), 'true', `${id} should be active`);
}

async function assertNoHorizontalOverflow(page, label) {
  const result = await page.evaluate(() => {
    const root = document.querySelector('[data-testid="platform-settings"]');
    return {
      html: document.documentElement.scrollWidth <= window.innerWidth + 1,
      body: document.body.scrollWidth <= window.innerWidth + 1,
      root: !root || root.scrollWidth <= root.clientWidth + 1,
      tablists: [...document.querySelectorAll('[data-testid="platform-settings"] [role="tablist"]')].every((el) => el.scrollWidth <= el.clientWidth + 1),
    };
  });
  assert.deepEqual(result, { html: true, body: true, root: true, tablists: true }, `${label} must not overflow horizontally: ${JSON.stringify(result)}`);
}

async function checkLayoutAtViewport(browser, width, locale) {
  const { context, page, pageErrors } = await createMockContext(browser, { width, locale });
  try {
    const root = page.getByTestId('platform-settings');
    assert.equal(await page.locator('[data-settings-panel]').count(), 5, `${locale}/${width}: five mounted settings panels`);
    for (const id of TAB_IDS) {
      assert.equal(await tab(page, locale, id).count(), 1, `${locale}/${width}: one ${id} tab`);
      assert.equal(await panel(page, id).count(), 1, `${locale}/${width}: one ${id} panel`);
      assert.equal(await tab(page, locale, id).getAttribute('aria-controls'), `settings-panel-${id}`);
    }
    assert.equal(await page.locator('html').getAttribute('dir'), locale === 'ar' ? 'rtl' : 'ltr');
    await assertTabIsActive(page, locale, 'identity');
    assert.equal(await panel(page, 'identity').isVisible(), true, `${locale}/${width}: identity starts visible`);
    for (const id of TAB_IDS.slice(1)) assert.equal(await panel(page, id).isVisible(), false, `${locale}/${width}: ${id} starts hidden`);

    const tablist = page.getByRole('tablist').first();
    const orientation = await tablist.getAttribute('aria-orientation');
    assert(orientation === null || orientation === 'horizontal', 'settings tablist must be horizontal, not vertical');
    assert.equal(await tablist.locator('[role="tab"]').count(), 5);
    await assertNoHorizontalOverflow(page, `${locale}/${width}`);

    if (width === 1280) {
      const rootBox = await root.boundingBox();
      const identityBox = await panel(page, 'identity').boundingBox();
      assert(rootBox && identityBox, 'settings root and identity panel must have layout boxes');
      assert(identityBox.width > rootBox.width * 0.7, `1280px editor should use the available width, not a 380px sidebar (${identityBox.width}/${rootBox.width})`);
      assert.equal(await root.locator('aside:visible').count(), 0, 'preview must not remain a persistent sidebar');
    }
    for (const id of TAB_IDS.slice(1)) {
      await openTab(page, locale, id);
      await assertNoHorizontalOverflow(page, `${locale}/${width}/${id}`);
    }
    await openTab(page, locale, 'identity');
    await page.locator('#platform_name').fill('اختبار ظهور الحفظ');
    const save = page.getByRole('button', { name: SAVE_LABEL[locale], exact: true });
    await save.scrollIntoViewIfNeeded();
    const hit = await save.evaluate((element) => {
      const box = element.getBoundingClientRect();
      const target = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
      return { clickable: !!target && element.contains(target), target: target?.closest('nav')?.className || target?.tagName };
    });
    assert(hit.clickable, `${locale}/${width}: save button is covered by ${hit.target}`);
  } finally {
    assert.deepEqual(pageErrors, [], `${locale}/${width}: no page errors`);
    await context.close();
  }
}

async function switchLocale(page, from, to) {
  await page.getByRole('button', { name: LOCALE_SWITCH_LABEL[from], exact: true }).first().click();
  await page.locator('html').waitFor({ state: 'attached' });
  await page.waitForFunction((expected) => document.documentElement.lang === expected, to);
  await page.getByRole('tab', { name: TAB_NAMES[to].identity, exact: true }).waitFor({ state: 'visible' });
}

async function testTabKeyboard(page, locale) {
  const tabs = TAB_IDS.map((id) => tab(page, locale, id));
  await tabs[0].focus();
  await page.keyboard.press('End');
  await assertTabIsActive(page, locale, 'preview');
  assert.equal(await tabs[4].evaluate((element) => document.activeElement === element), true, `${locale}: End moves focus to the last tab`);

  await page.keyboard.press('Home');
  await assertTabIsActive(page, locale, 'identity');
  assert.equal(await tabs[0].evaluate((element) => document.activeElement === element), true, `${locale}: Home moves focus to the first tab`);

  const forward = locale === 'ar' ? 'ArrowLeft' : 'ArrowRight';
  await page.keyboard.press(forward);
  assert.equal(await tab(page, locale, 'logo').getAttribute('aria-selected'), 'true', `${locale}: ${forward} advances to the next logical tab`);
  assert.equal(await tabs[1].evaluate((element) => document.activeElement === element), true, `${locale}: arrow advances focus`);
}

async function testDraftsPersistenceAndSaving(browser) {
  const { context, page, state, pageErrors } = await createMockContext(browser, { width: 1280, locale: 'ar' });
  try {
    const root = page.getByTestId('platform-settings');
    const identityInput = page.locator('#platform_name');
    const savedName = `وصلة اختبار ${Date.now()}`;
    await identityInput.fill(savedName);

    // Drafts survive switching among all settings tabs.
    await openTab(page, 'ar', 'logo');
    await openTab(page, 'ar', 'design');
    await openTab(page, 'ar', 'preview');
    const previewPaneCount = page.locator('[data-settings-panel="preview"] [data-preview-mode]:visible');
    assert(await previewPaneCount.count() >= 2, 'preview tab exposes visible light and dark panes');
    assert(await panel(page, 'preview').getByText(savedName, { exact: false }).count() > 0, 'preview reflects the unsaved identity draft');
    assert.equal(await page.locator('[data-settings-panel="identity"] [data-preview-mode]:visible').count(), 0, 'preview modes are only available in preview tab');
    await openTab(page, 'ar', 'identity');
    assert.equal(await identityInput.inputValue(), savedName, 'identity draft survives tab changes');

    // The active tab and draft both survive a locale change.
    await switchLocale(page, 'ar', 'en');
    assert.equal(await page.locator('#platform_name').inputValue(), savedName, 'identity draft survives AR/EN switching');
    await assertTabIsActive(page, 'en', 'identity');
    await openTab(page, 'en', 'preview');
    assert(await panel(page, 'preview').getByText(savedName, { exact: false }).count() > 0, 'English preview still reflects the unsaved draft');

    // Message editor draft survives settings tabs and locale changes, then persists through its own RPC.
    await openTab(page, 'en', 'messages');
    const messagePanel = panel(page, 'messages');
    const messageEditor = messagePanel.locator('textarea').first();
    const messageDraft = `[[WASLA_LAYOUT_MESSAGE_${Date.now()}]]`;
    await messageEditor.fill(messageDraft);
    await openTab(page, 'en', 'identity');
    await switchLocale(page, 'en', 'ar');
    await openTab(page, 'ar', 'messages');
    assert.equal(await panel(page, 'messages').locator('textarea').first().inputValue(), messageDraft, 'message draft survives tabs and locale switching');
    const messageSave = page.getByRole('button', { name: 'حفظ القالب الأساسي', exact: true });
    await messageSave.waitFor({ state: 'visible' });
    const messageResponse = page.waitForResponse((response) => response.url().includes('/rpc/update_message_templates'));
    await messageSave.click();
    await messageResponse;
    assert.equal(state.messageSavePatches.length, 1, 'message editor uses its separate update RPC');
    assert.equal(state.messageSavePatches[0].whatsapp_task, messageDraft, 'message RPC receives the edited canonical template content');
    assert.equal(state.sentRequests.some((request) => /send|whatsapp.*dispatch/i.test(request.pathname)), false, 'message-template save does not send a real message');

    // Platform save success is mocked locally and then reloaded from mocked state.
    await openTab(page, 'ar', 'identity');
    const save = page.getByRole('button', { name: SAVE_LABEL.ar, exact: true });
    const platformResponse = page.waitForResponse((response) => response.url().includes('/rpc/update_platform_settings'));
    await save.click();
    await platformResponse;
    assert.equal(state.platformSavePatches.length, 1, 'platform editor uses the mocked update RPC');
    assert.equal(state.platformSavePatches[0].platform_name, savedName, 'platform RPC receives the edited identity');
    await root.getByRole('region', { name: SAVE_LABEL.ar, exact: true }).waitFor({ state: 'hidden' });
    await assertTabIsActive(page, 'ar', 'identity');
    assert.equal(await page.getByRole('button', { name: SAVE_LABEL.ar, exact: true }).count(), 0, 'successful platform save clears dirty state');
    await page.reload();
    await page.getByTestId('platform-settings').waitFor({ state: 'visible' });
    assert.equal(await page.locator('#platform_name').inputValue(), savedName, 'successful save persists through a local reload');

    // Failed persistence keeps the draft and leaves the dirty save affordance available.
    await page.locator('#team_name').fill('فشل حفظ محلي متوقع');
    state.failNextPlatformSave = true;
    const failedResponse = page.waitForResponse((response) => response.url().includes('/rpc/update_platform_settings'));
    await page.getByRole('button', { name: SAVE_LABEL.ar, exact: true }).click();
    await failedResponse;
    await page.getByRole('button', { name: SAVE_LABEL.ar, exact: true }).waitFor({ state: 'visible' });
    assert.equal(await page.locator('#team_name').inputValue(), 'فشل حفظ محلي متوقع', 'failed save keeps the draft in the editor');
    assert.equal(await page.getByRole('button', { name: SAVE_LABEL.ar, exact: true }).count(), 1, 'failed save keeps Save changes available');

    // Validation reveals the owning tab and focuses its first invalid field.
    await page.locator('#platform_name').fill('');
    await openTab(page, 'ar', 'preview');
    await page.getByRole('button', { name: SAVE_LABEL.ar, exact: true }).click();
    await assertTabIsActive(page, 'ar', 'identity');
    assert.equal(await page.locator('#platform_name').getAttribute('aria-invalid'), 'true', 'invalid identity field is revealed');
    assert.equal(await page.locator('#platform_name').evaluate((element) => document.activeElement === element), true, 'first invalid field receives focus');

    // Revert is local and restores the last saved platform snapshot only.
    await page.locator('#platform_name').fill('مسودة للتراجع');
    await page.getByRole('button', { name: REVERT_LABEL.ar, exact: true }).click();
    assert.equal(await page.locator('#platform_name').inputValue(), savedName, 'revert restores the last saved platform draft');
    assert.equal(await page.getByRole('button', { name: SAVE_LABEL.ar, exact: true }).count(), 0, 'revert clears the dirty state');

    await testTabKeyboard(page, 'ar');
    await switchLocale(page, 'ar', 'en');
    await testTabKeyboard(page, 'en');
    await assertNoHorizontalOverflow(page, 'persistence context');
  } finally {
    assert.deepEqual(pageErrors, [], 'platform settings interactions must not produce page errors');
    await context.close();
  }
}

const browser = await chromium.launch({ headless: true });
try {
  for (const width of EXPECTED_WIDTHS) {
    for (const locale of ['ar', 'en']) {
      await checkLayoutAtViewport(browser, width, locale);
      console.log(`PASS: platform settings ${locale} layout at ${width}px has accessible tabs, mounted panels, and no horizontal overflow`);
    }
  }
  await testDraftsPersistenceAndSaving(browser);
  console.log('PASS: platform settings drafts, locale retention, preview, message-template persistence, platform save/revert, failed save, validation focus, and tab keyboard behavior are locally mocked');
} finally {
  await browser.close();
}
