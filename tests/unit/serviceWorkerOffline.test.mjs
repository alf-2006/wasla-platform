import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// حارس انحدار لإعدادات الأوفلاين: لو حد شال الـ NavigationRoute أو رجّع
// الحزم التقيلة للـ precache، الجولة 5/6 هتتكسر بصمت. التست بيقرأ المصدر
// نفسه (SW + إعداد Vite) وبيتحقق من القواعد الأساسية.
const sw = readFileSync(new URL('../../frontend/src/sw.ts', import.meta.url), 'utf8');
const vite = readFileSync(new URL('../../frontend/vite.config.ts', import.meta.url), 'utf8');

test('SW بيرجّع قشرة التطبيق لأي تنقّل أوفلاين', () => {
  assert.match(sw, /new NavigationRoute\(/, 'NavigationRoute لازم تكون مسجّلة');
  assert.match(sw, /createHandlerBoundToURL\(/, 'الfallback لازم يرجّع index.html من الـ precache');
  assert.match(sw, /precacheManifest\.find\(/, 'لازم يدوّر على index.html جوه قائمة الـ precache');
});

test('denylist بيمنع اعتراض نداءات الـ API', () => {
  const deny = sw.match(/denylist:\s*\[([^\]]+)\]/);
  assert.ok(deny, 'denylist مطلوبة');
  for (const prefix of ['functions', 'rest', 'auth']) {
    assert.ok(deny[1].includes(prefix), `الـ denylist لازم تشمل /${prefix}/`);
  }
});

test('الصور من نفس الدومين ليها كاش وقت التشغيل', () => {
  assert.match(sw, /StaleWhileRevalidate/, 'كاش الصور لازم يستخدم StaleWhileRevalidate');
  assert.match(sw, /cacheName:\s*'wasla-images-v1'/, 'اسم كاش الصور ثابت ومعروف');
  assert.match(sw, /request\.destination === 'image'/, 'الشرط لازم يخص الصور بس');
});

test('الحزم التقيلة مستبعدة من الـ precache', () => {
  const ignores = vite.match(/globIgnores:\s*\[([^\]]+)\]/);
  assert.ok(ignores, 'globIgnores مطلوبة في إعداد PWA');
  for (const pattern of ['xlsx-', 'Chart-', 'en-']) {
    assert.ok(ignores[1].includes(pattern), `${pattern}*.js لازم تفضل برّه الـ precache`);
  }
});

test('الـ workbox packages معرّفة صراحة في package.json', () => {
  const pkg = JSON.parse(readFileSync(new URL('../../frontend/package.json', import.meta.url), 'utf8'));
  for (const name of ['workbox-precaching', 'workbox-routing', 'workbox-strategies']) {
    assert.ok(pkg.dependencies?.[name], `${name} لازم تكون dependency صريحة`);
  }
});

test('الصفحة الأولى فيها splash مدمج بدل شاشة بيضا', () => {
  const html = readFileSync(new URL('../../frontend/index.html', import.meta.url), 'utf8');
  assert.match(html, /id="boot-splash"/, 'splash مطلوب في index.html');
  assert.match(html, /prefers-reduced-motion/, 'لازم يحترم تقليل الحركة');
  assert.doesNotMatch(html, /fonts\.googleapis\.com/, 'ممنوع الاعتماد على خطوط Google الخارجية');
});
