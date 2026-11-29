import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require('../../frontend/node_modules/@playwright/test');
import assert from 'node:assert/strict';

const BASE_URL = 'http://127.0.0.1:4174';

console.log('🚀 Running Live Real-User Login Test for Maryam (maryamelshirbeny629@gmail.com)...');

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

  console.log('2. Entering Maryam credentials...');
  await page.fill('#admin-email', 'maryamelshirbeny629@gmail.com');
  await page.fill('#admin-password', '12345678');

  console.log('3. Submitting login form...');
  await page.click('button[type="submit"]');

  console.log('4. Waiting for dashboard navigation...');
  await page.waitForURL('**/admin/dashboard', { timeout: 15000 });

  console.log(`   Current URL after login: ${page.url()}`);
  assert.match(page.url(), /\/admin\/dashboard/, 'URL must redirect to /admin/dashboard');

  // Verify dashboard header or greeting is visible
  const heading = await page.textContent('h1, h2, h3, header');
  console.log(`   Header text found: ${heading?.slice(0, 50)}...`);

  // Verify no error alert is present
  const errorAlert = await page.$('.bg-red-500, .text-red-500');
  assert.equal(errorAlert, null, 'No error alert should be visible');

  // Take screenshot as proof
  await page.screenshot({ path: 'tests/e2e/screenshots/maryam-login-verified.png' });
  console.log('✅ [SUCCESS] Maryam logged in successfully to /admin/dashboard! Screenshot saved to tests/e2e/screenshots/maryam-login-verified.png');

  console.log('5. Navigating to /admin/ranking to verify updated completion rate header and percentages...');
  await page.goto(`${BASE_URL}/admin/ranking`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1000);

  // Verify column header is now "معدل الإنجاز"
  const thText = await page.textContent('th:has-text("معدل الإنجاز")');
  assert.ok(thText, 'Column header "معدل الإنجاز" must exist in table');

  // Verify no hashtag '#' exists in completion rate column
  const tableContent = await page.textContent('table.data-table');
  assert.ok(!tableContent?.includes('#31'), 'No hashtag #31 should appear');
  assert.ok(!tableContent?.includes('#22'), 'No hashtag #22 should appear');
  assert.ok(tableContent?.includes('31%'), '31% should be rendered');
  assert.ok(tableContent?.includes('22%'), '22% should be rendered');
  assert.ok(tableContent?.includes('0%'), '0% should be rendered for 0 completion instead of dash');

  await page.screenshot({ path: 'tests/e2e/screenshots/ranking-page-verified.png', fullPage: true });
  console.log('✅ [SUCCESS] Ranking page verified with "معدل الإنجاز" and "%" format! Screenshot saved to tests/e2e/screenshots/ranking-page-verified.png');
} finally {
  await browser.close();
}
