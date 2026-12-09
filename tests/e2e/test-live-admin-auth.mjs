// Live admin login smoke test.
//
// Credentials are read from the environment — never hardcode real accounts
// in this repository. Run it against a disposable/local deployment with a
// dedicated test admin:
//
//   WASLA_TEST_ADMIN_EMAIL=owner.demo@wasla.example \
//   WASLA_TEST_ADMIN_PASSWORD='...' \
//   node tests/e2e/test-live-admin-auth.mjs
//
// Optional: WASLA_TEST_BASE_URL (default http://127.0.0.1:4174).
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require('../../frontend/node_modules/@playwright/test');
import assert from 'node:assert/strict';

const BASE_URL = process.env.WASLA_TEST_BASE_URL || 'http://127.0.0.1:4174';
const ADMIN_EMAIL = process.env.WASLA_TEST_ADMIN_EMAIL;
const ADMIN_PASSWORD = process.env.WASLA_TEST_ADMIN_PASSWORD;

if (!ADMIN_EMAIL || !ADMIN_PASSWORD) {
  console.error('Skipping: set WASLA_TEST_ADMIN_EMAIL and WASLA_TEST_ADMIN_PASSWORD for a disposable test admin account.');
  process.exit(0);
}

console.log(`Running live admin login test for ${ADMIN_EMAIL} against ${BASE_URL}...`);

const browser = await chromium.launch({
  executablePath: '/usr/bin/chromium',
  headless: true,
  args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage', '--ignore-certificate-errors'],
});

try {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 900 },
    locale: 'ar-EG',
    serviceWorkers: 'block',
  });

  const page = await context.newPage();

  console.log('1. Navigating to /admin/login...');
  await page.goto(`${BASE_URL}/admin/login`, { waitUntil: 'networkidle' });

  console.log('2. Entering test admin credentials...');
  await page.fill('#admin-email', ADMIN_EMAIL);
  await page.fill('#admin-password', ADMIN_PASSWORD);

  console.log('3. Submitting login form...');
  await page.click('button[type="submit"]');

  console.log('4. Waiting for dashboard navigation...');
  await page.waitForURL('**/admin/dashboard', { timeout: 15000 });

  console.log(`   Current URL after login: ${page.url()}`);
  assert.match(page.url(), /\/admin\/dashboard/, 'URL must redirect to /admin/dashboard');

  // Verify no error alert is present
  const errorAlert = await page.$('.bg-red-500, .text-red-500');
  assert.equal(errorAlert, null, 'No error alert should be visible');

  await page.screenshot({ path: 'tests/e2e/screenshots/admin-login-verified.png' });
  console.log('✅ [SUCCESS] Test admin logged in to /admin/dashboard! Screenshot saved to tests/e2e/screenshots/admin-login-verified.png');

  console.log('5. Navigating to /admin/ranking to verify the completion-rate header...');
  await page.goto(`${BASE_URL}/admin/ranking`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1000);

  const thText = await page.textContent('th:has-text("معدل الإنجاز")');
  assert.ok(thText, 'Column header "معدل الإنجاز" must exist in table');

  await page.screenshot({ path: 'tests/e2e/screenshots/ranking-page-verified.png', fullPage: true });
  console.log('✅ [SUCCESS] Ranking page verified. Screenshot saved to tests/e2e/screenshots/ranking-page-verified.png');
} finally {
  await browser.close();
}
