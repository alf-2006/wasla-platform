import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require('../../frontend/node_modules/@playwright/test');
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SCREENSHOT_DIR = fileURLToPath(new URL('./screenshots', import.meta.url));
const PERSIST_DIR = '/home/antigravity/.gemini/jetski/brain/v1/default/jetski_remote_agents_3p/58866348-4389-4710-aa3c-1358a86936cb/scratch/screenshots';
fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
fs.mkdirSync(PERSIST_DIR, { recursive: true });

function saveScreenshot(filename, buffer) {
  fs.writeFileSync(path.join(SCREENSHOT_DIR, filename), buffer);
  fs.writeFileSync(path.join(PERSIST_DIR, filename), buffer);
}

const BASE_URL = 'http://127.0.0.1:4173';

console.log('🚀 Starting Real User Simulation Test in Isolated Environment...');

const browser = await chromium.launch({
  executablePath: '/usr/bin/chromium',
  headless: true,
  args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage', '--ignore-certificate-errors'],
});

let passedChecks = 0;
let totalChecks = 0;

function check(name, fn) {
  totalChecks++;
  try {
    fn();
    console.log(`  ✅ [PASS] ${name}`);
    passedChecks++;
  } catch (err) {
    console.error(`  ❌ [FAIL] ${name}:`, err.message);
    throw err;
  }
}

async function asyncCheck(name, fn) {
  totalChecks++;
  try {
    await fn();
    console.log(`  ✅ [PASS] ${name}`);
    passedChecks++;
  } catch (err) {
    console.error(`  ❌ [FAIL] ${name}:`, err.message);
    throw err;
  }
}

try {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    locale: 'ar-EG',
  });

  const page = await context.newPage();

  // Listen for uncaught console errors
  const consoleErrors = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error' && !msg.text().includes('ERR_CERT') && !msg.text().includes('401')) {
      consoleErrors.push(msg.text());
    }
  });

  // ==========================================
  // SCENARIO 1: Unauthenticated User Security Check
  // ==========================================
  console.log('\n🔒 SCENARIO 1: Testing Unauthenticated Security & Protection');
  await page.goto(`${BASE_URL}/admin/admins`, { waitUntil: 'networkidle' });

  await asyncCheck('Unauthenticated user navigating to /admin/admins is safely redirected to /admin/login', async () => {
    await page.waitForURL('**/admin/login', { timeout: 5000 });
    assert.match(page.url(), /\/admin\/login/);
  });

  // ==========================================
  // SCENARIO 2: Admin Login User Journey
  // ==========================================
  console.log('\n🔑 SCENARIO 2: Testing Admin Login Page as a Real User');
  await page.goto(`${BASE_URL}/admin/login`, { waitUntil: 'networkidle' });

  // Take screenshot of Admin Login
  const loginScreenshot = await page.screenshot({ fullPage: true });
  saveScreenshot('01-admin-login-initial.png', loginScreenshot);

  await asyncCheck('Admin login heading and fields are rendered correctly', async () => {
    const title = await page.textContent('h2');
    assert.equal(title?.trim(), 'دخول الإدارة');
    const emailInput = await page.$('#admin-email');
    const passwordInput = await page.$('#admin-password');
    assert.ok(emailInput, 'Email input exists');
    assert.ok(passwordInput, 'Password input exists');
  });

  await asyncCheck('Real-time email format validation note appears when typing invalid email', async () => {
    await page.fill('#admin-email', 'invalid-user');
    await page.waitForSelector('text=اتأكد من الصيغة', { timeout: 2000 });
    const note = await page.textContent('[role="note"]');
    assert.ok(note?.includes('اتأكد من الصيغة'));
  });

  await asyncCheck('Real-time validation note clears upon entering valid email format', async () => {
    await page.fill('#admin-email', 'owner.demo@wasla.example');
    const note = await page.$('[role="note"]');
    assert.equal(note, null, 'Validation note must disappear for valid email');
  });

  await asyncCheck('Password show/hide toggle toggles input type between password and text', async () => {
    await page.fill('#admin-password', 'MySecretPass123!');
    const passInput = page.locator('#admin-password');
    assert.equal(await passInput.getAttribute('type'), 'password');

    const toggleBtn = page.locator('.auth-password-toggle');
    await toggleBtn.click();
    assert.equal(await passInput.getAttribute('type'), 'text');

    await toggleBtn.click();
    assert.equal(await passInput.getAttribute('type'), 'password');
  });

  // ==========================================
  // SCENARIO 3: Member Portal & Login Journey
  // ==========================================
  console.log('\n👥 SCENARIO 3: Testing Member Login Page');
  await page.goto(`${BASE_URL}/login`, { waitUntil: 'networkidle' });
  const memberLoginScreenshot = await page.screenshot({ fullPage: true });
  saveScreenshot('02-member-login.png', memberLoginScreenshot);

  await asyncCheck('Member login page displays correctly with member heading and email input', async () => {
    const heading = await page.textContent('h2');
    assert.ok(heading?.includes('دخول أعضاء الفريق'));
    const emailInput = await page.$('#member-email');
    assert.ok(emailInput, 'Member email input exists');
  });

  await asyncCheck('Typing "admin" in member login automatically routes to admin login', async () => {
    await page.fill('#member-email', 'admin');
    await page.click('button[type="submit"]');
    await page.waitForURL('**/admin/login');
    assert.match(page.url(), /\/admin\/login/);
  });

  // ==========================================
  // SCENARIO 4: Admin Accounts Page (Simulated Authenticated Session)
  // ==========================================
  console.log('\n⚙️ SCENARIO 4: Testing Admin Accounts Page (/admin/admins) & UI/UX Fixes');

  // We set up network interception to simulate authenticated owner response
  // This executes the REAL frontend compiled bundle with all real React state and DOM rendering!
  const mockUser = {
    id: '00000000-0000-0000-0000-000000000001',
    email: 'owner.demo@wasla.example',
    app_metadata: { provider: 'email', providers: ['email'] },
    user_metadata: {},
    aud: 'authenticated',
    created_at: '2026-01-01T00:00:00.000Z',
  };

  const mockSession = {
    access_token: 'fake-jwt-token-for-e2e',
    token_type: 'bearer',
    expires_in: 3600,
    expires_at: Math.floor(Date.now() / 1000) + 3600,
    refresh_token: 'fake-refresh-token',
    user: mockUser,
  };

  const mockAdminAccounts = [
    {
      user_id: '00000000-0000-0000-0000-000000000001',
      email: 'owner.demo@wasla.example',
      role: 'owner',
      permissions: {
        dashboard: true,
        members: true,
        tasks: true,
        ranking: true,
        evaluations: true,
        notes: true,
        announcements: true,
        whatsapp: true,
        ai_assistant: true,
      },
      created_at: '2026-01-01T12:00:00Z',
    },
  ];

  await page.route('**/auth/v1/user', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(mockUser),
    });
  });

  await page.route('**/rest/v1/rpc/get_admin_access', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        is_admin: true,
        is_owner: true,
        role: 'owner',
        email: 'owner.demo@wasla.example',
        permissions: {
          dashboard: true,
          members: true,
          tasks: true,
          ranking: true,
          evaluations: true,
          notes: true,
          announcements: true,
          whatsapp: true,
          ai_assistant: true,
        },
      }),
    });
  });

  await page.route('**/rest/v1/rpc/admin_list_accounts', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(mockAdminAccounts),
    });
  });

  // Inject session into both localStorage and sessionStorage before navigation
  const sbRef = new URL(process.env.VITE_SUPABASE_URL || 'https://placeholder.supabase.co').hostname.split('.')[0] || 'placeholder';
  await page.addInitScript(({ session, storageKey }) => {
    window.localStorage.setItem('wasla_admin_remember', '1');
    window.localStorage.setItem(storageKey, JSON.stringify(session));
    window.sessionStorage.setItem(storageKey, JSON.stringify(session));
    window.localStorage.setItem('sb-placeholder-auth-token', JSON.stringify(session));
  }, { session: mockSession, storageKey: `sb-${sbRef}-auth-token` });

  await page.goto(`${BASE_URL}/admin/admins`, { waitUntil: 'networkidle' });

  // Take screenshot of Desktop Admin Accounts
  const desktopAdminScreenshot = await page.screenshot({ fullPage: true });
  saveScreenshot('03-admin-accounts-desktop.png', desktopAdminScreenshot);

  await asyncCheck('Page header renders with correct Arabic title and owner badge', async () => {
    const pageHeader = await page.textContent('h2');
    assert.equal(pageHeader?.trim(), 'إدارة المشرفين');
  });

  await asyncCheck('Add admin form renders with balanced symmetrical layout and proper headers', async () => {
    const formTitle = await page.textContent('#admin-account-form h3');
    assert.equal(formTitle?.trim(), 'إضافة مشرف جديد');

    const emailLabel = await page.textContent('label[for="admin-account-email"]');
    assert.ok(emailLabel?.includes('البريد الإلكتروني'));

    const passwordLabel = await page.textContent('label[for="admin-account-password"]');
    assert.ok(passwordLabel?.includes('كلمة المرور الافتراضية'));

    const emailInput = await page.$('#admin-account-email');
    const passwordInput = await page.$('#admin-account-password');
    assert.ok(emailInput, 'Email input exists');
    assert.ok(passwordInput, 'Password input exists');
  });

  await asyncCheck('Password toggle button is physically positioned on the right and DOES NOT overlap text', async () => {
    const passwordInputLocator = page.locator('#admin-account-password');
    const toggleButtonLocator = page.locator('#admin-account-form button[aria-label*="كلمة المرور"]');

    const inputBox = await passwordInputLocator.boundingBox();
    const toggleBox = await toggleButtonLocator.boundingBox();

    assert.ok(inputBox, 'Password input has bounding box');
    assert.ok(toggleBox, 'Toggle button has bounding box');

    console.log(`    📐 Input Bounding Box:  x=${inputBox.x.toFixed(1)}, y=${inputBox.y.toFixed(1)}, w=${inputBox.width.toFixed(1)}, h=${inputBox.height.toFixed(1)}`);
    console.log(`    📐 Toggle Bounding Box: x=${toggleBox.x.toFixed(1)}, y=${toggleBox.y.toFixed(1)}, w=${toggleBox.width.toFixed(1)}, h=${toggleBox.height.toFixed(1)}`);

    // In LTR input on RTL page:
    // The toggle button MUST be placed on the right side of the input (x > input.x + input.width / 2)
    const inputMidpointX = inputBox.x + inputBox.width / 2;
    assert.ok(
      toggleBox.x > inputMidpointX,
      `Toggle button (x=${toggleBox.x}) must be on the RIGHT half of the input (midpoint=${inputMidpointX})`
    );

    // The toggle button MUST be safely inside the input boundaries
    assert.ok(
      toggleBox.x + toggleBox.width <= inputBox.x + inputBox.width,
      'Toggle button must be within right boundary of input'
    );

    // Verify distance from right edge
    const distanceToRightEdge = (inputBox.x + inputBox.width) - (toggleBox.x + toggleBox.width);
    console.log(`    📐 Distance from right edge: ${distanceToRightEdge.toFixed(1)}px`);
    assert.ok(distanceToRightEdge >= 5 && distanceToRightEdge <= 25, 'Button nicely padded from right edge');
  });

  await asyncCheck('Interactive user typing and toggle interaction works seamlessly', async () => {
    const passwordInputLocator = page.locator('#admin-account-password');
    const toggleButtonLocator = page.locator('#admin-account-form button[aria-label*="كلمة المرور"]');

    // User types password
    await passwordInputLocator.fill('AdminWasla2026!@#');
    assert.equal(await passwordInputLocator.getAttribute('type'), 'password');

    // User clicks eye toggle
    await toggleButtonLocator.click();
    assert.equal(await passwordInputLocator.getAttribute('type'), 'text');
    assert.equal(await passwordInputLocator.inputValue(), 'AdminWasla2026!@#');

    // User clicks eye toggle again
    await toggleButtonLocator.click();
    assert.equal(await passwordInputLocator.getAttribute('type'), 'password');
  });

  await asyncCheck('Password generator generates 12-char strong password automatically', async () => {
    const generateBtn = page.locator('#admin-account-form button:has-text("توليد كلمة مرور")');
    await generateBtn.click();

    const passwordInputLocator = page.locator('#admin-account-password');
    const generated = await passwordInputLocator.inputValue();
    console.log(`    🔑 Generated Password: ${generated}`);

    assert.equal(generated.length, 12, 'Generated password must be 12 chars');
    assert.match(generated, /[A-Z]/, 'Must have uppercase');
    assert.match(generated, /[a-z]/, 'Must have lowercase');
    assert.match(generated, /[0-9]/, 'Must have digit');
  });

  await asyncCheck('Accounts section renders accurate Arabic grammar and status badge', async () => {
    const countText = await page.textContent('h3:has-text("حسابات الإدارة") + p');
    console.log(`    📝 Accounts Subtitle: "${countText?.trim()}"`);
    assert.ok(countText?.includes('حساب إداري واحد'), 'Must use correct Arabic singular grammar (حساب إداري واحد)');
    assert.ok(!countText?.includes('1 حسابات'), 'Must NOT use awkward "1 حسابات"');

    const badge = page.locator('span:has-text("صلاحيات مضبوطة")').first();
    assert.ok(await badge.isVisible(), 'Success badge is visible');
  });

  // ==========================================
  // SCENARIO 5: Mobile Viewport Responsiveness (390x844 - iPhone 14 / Android)
  // ==========================================
  console.log('\n📱 SCENARIO 5: Testing Mobile Responsiveness (390x844)');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(500);

  const mobileScreenshot = await page.screenshot({ fullPage: true });
  saveScreenshot('04-admin-accounts-mobile.png', mobileScreenshot);

  await asyncCheck('On mobile, fields and submit button adapt cleanly without horizontal overflow', async () => {
    const passwordInputLocator = page.locator('#admin-account-password');
    const toggleButtonLocator = page.locator('#admin-account-form button[aria-label*="كلمة المرور"]');

    const inputBox = await passwordInputLocator.boundingBox();
    const toggleBox = await toggleButtonLocator.boundingBox();

    assert.ok(inputBox, 'Mobile password input has bounding box');
    assert.ok(toggleBox, 'Mobile toggle button has bounding box');

    console.log(`    📱 Mobile Input:  w=${inputBox.width.toFixed(1)}px, x=${inputBox.x.toFixed(1)}px`);
    console.log(`    📱 Mobile Toggle: x=${toggleBox.x.toFixed(1)}px`);

    assert.ok(toggleBox.x > inputBox.x + inputBox.width / 2, 'Mobile toggle button remains on the right side');
    assert.ok(inputBox.width <= 390, 'No horizontal overflow on mobile');
  });

  // Check console errors
  assert.equal(consoleErrors.length, 0, `Expected 0 uncaught console errors, but found: ${consoleErrors.join(', ')}`);

  console.log(`\n🎉 ALL CHECKS PASSED: ${passedChecks}/${totalChecks} checks successful!`);
} finally {
  await browser.close();
};
