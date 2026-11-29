import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, readFileSync as readSource, statSync } from 'node:fs';
import { join as joinPath } from 'node:path';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

import {
  contrastRatio,
  ensureContrast,
  generateTheme,
  hexToHsl,
  hslToHex,
  readableOn,
  buttonPair,
} from '../../frontend/src/features/platform/palette.ts';
import {
  DEFAULT_PLATFORM_SETTINGS,
  EDITABLE_KEYS,
  NEUTRAL_PLATFORM_SETTINGS,
  diffPlatformSettings,
  isSafeAssetUrl,
  monogramOf,
  normalizeHex,
  resolveBrandDefaults,
  resolveDocumentTitle,
  resolveFooterText,
  sanitizePlatformSettings,
  toEditable,
  validatePlatformSettings,
} from '../../frontend/src/features/platform/settings.ts';
import {
  FONT_OPTIONS,
  RADIUS_OPTIONS,
  THEME_PRESETS,
  buildThemeCss,
  fontStylesheetHref,
  previewTokens,
  resolveDesign,
} from '../../frontend/src/features/platform/designSystem.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (p) => readFileSync(path.join(root, p), 'utf8');
const existsInRepo = (p) => existsSync(path.join(root, p));

/** مولّد أرقام عشوائية ثابت البذرة (نتائج قابلة للتكرار) */
function seeded(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}
const rand = seeded(20261120);
const randomHex = () => `#${Math.floor(rand() * 0xffffff).toString(16).padStart(6, '0')}`;

// ─────────────────────────────── palette ───────────────────────────────

test('palette: hex ↔ hsl round-trip is stable', () => {
  for (let i = 0; i < 200; i += 1) {
    const hex = randomHex();
    const back = hslToHex(hexToHsl(hex));
    const diff = Math.abs(parseInt(hex.slice(1), 16) - parseInt(back.slice(1), 16));
    assert.ok(contrastRatio(hex, back) < 1.02, `${hex} -> ${back} (${diff})`);
  }
});

test('palette: WCAG contrast reference values', () => {
  assert.equal(Math.round(contrastRatio('#ffffff', '#000000') * 10) / 10, 21);
  assert.equal(contrastRatio('#6d28d9', '#6d28d9'), 1);
  assert.ok(contrastRatio('#ffffff', '#6d28d9') > 7);
});

test('palette: ensureContrast always reaches the target', () => {
  for (let i = 0; i < 300; i += 1) {
    const fg = randomHex();
    assert.ok(contrastRatio(ensureContrast(fg, '#ffffff', 4.5, 'darken'), '#ffffff') >= 4.5);
    assert.ok(contrastRatio(ensureContrast(fg, '#0a0d2b', 4.5, 'lighten'), '#0a0d2b') >= 4.5);
  }
});

test('palette: readableOn picks the more legible of white / ink', () => {
  for (let i = 0; i < 300; i += 1) {
    const bg = randomHex();
    const best = Math.max(contrastRatio('#ffffff', bg), contrastRatio('#0f172a', bg));
    // الأبيض مفضّل متى حقق 4.5، وإلا الأعلى تبايناً (الحد الأدنى النظري ~4.2 — يعالجه buttonPair)
    assert.ok(contrastRatio(readableOn(bg), bg) >= Math.min(4.5, best) - 1e-9, bg);
  }
});

test('palette: buttonPair guarantees 4.5:1 text and 3:1 against the page', () => {
  for (let i = 0; i < 400; i += 1) {
    const c = randomHex();
    for (const page of ['#ffffff', '#04051a', '#09090b']) {
      const { bg, fg } = buttonPair(c, page);
      assert.ok(contrastRatio(fg, bg) >= 4.5, `${c} on ${page}`);
    }
  }
});

function assertThemeIsAccessible(primary, accent, surface) {
  const { light, dark, report } = generateTheme(primary, accent, surface);
  const label = `${primary}/${accent}/${surface}`;
  assert.ok(contrastRatio(light['--primary-foreground'], light['--primary']) >= 4.5, `light button text ${label}`);
  assert.ok(contrastRatio(light['--primary'], '#ffffff') >= 3, `light primary UI ${label}`);
  assert.ok(contrastRatio(light['--link-text'], '#ffffff') >= 4.5, `light link ${label}`);
  assert.ok(contrastRatio(light['--accent-foreground'], light['--accent']) >= 4.5, `light accent ${label}`);
  assert.ok(contrastRatio(dark['--primary-foreground'], dark['--primary']) >= 4.5, `dark button text ${label}`);
  assert.ok(contrastRatio(dark['--primary'], dark['--background']) >= 3, `dark primary UI ${label}`);
  assert.ok(contrastRatio(dark['--link'], dark['--card']) >= 4.5, `dark link ${label}`);
  assert.ok(contrastRatio(dark['--accent-foreground'], dark['--accent']) >= 4.5, `dark accent ${label}`);
  assert.ok(contrastRatio('#f8fafc', dark['--card']) >= 7, `dark body text on card ${label}`);
  assert.ok(contrastRatio('#f8fafc', dark['--background']) >= 7, `dark body text on bg ${label}`);
  assert.ok(report.checks.every((c) => c.pass), `report ${label}: ${JSON.stringify(report.checks.filter((c) => !c.pass))}`);
}

test('palette: every preset is WCAG-safe in light and dark', () => {
  for (const p of THEME_PRESETS) {
    assertThemeIsAccessible(p.primary, p.accent, p.surface);
    assertThemeIsAccessible(p.primary, p.accent, p.surface === 'tinted' ? 'neutral' : 'tinted');
  }
});

test('palette: random brand colors (incl. near-white / near-black / yellow) stay WCAG-safe', () => {
  const edge = ['#ffffff', '#000000', '#ffff00', '#fde047', '#00ff00', '#7f7f7f', '#0000ff', '#ff0000', '#01031b', '#f5f3ff'];
  for (const c of edge) assertThemeIsAccessible(c, c, 'tinted');
  for (let i = 0; i < 250; i += 1) assertThemeIsAccessible(randomHex(), randomHex(), rand() > 0.5 ? 'tinted' : 'neutral');
});

test('palette: dark overrides cover every light color key (no light colors leak into dark mode)', () => {
  const { light, dark } = generateTheme('#0f766e', '#14b8a6', 'tinted');
  for (const key of Object.keys(light)) {
    if (key === '--shadow-ink') continue; // الظل الملون مشترك بين الوضعين كما في tokens.css
    assert.ok(key in dark, `missing dark override for ${key}`);
  }
});

// ─────────────────────────────── settings ───────────────────────────────

test('settings: defaults are a neutral, brand-free identity', () => {
  assert.equal(DEFAULT_PLATFORM_SETTINGS.platform_name, 'منصة الفريق');
  assert.equal(DEFAULT_PLATFORM_SETTINGS.short_name, 'الفريق');
  assert.equal(DEFAULT_PLATFORM_SETTINGS.team_name, 'فريق العمل');
  assert.equal(DEFAULT_PLATFORM_SETTINGS.admin_signature, 'الإدارة');
  assert.equal(DEFAULT_PLATFORM_SETTINGS.theme_preset, 'graphite');
  assert.equal(DEFAULT_PLATFORM_SETTINGS.primary_color, '#334155');
  assert.equal(DEFAULT_PLATFORM_SETTINGS.accent_color, '#64748b');
  assert.equal(DEFAULT_PLATFORM_SETTINGS.surface_style, 'neutral');
  assert.equal(DEFAULT_PLATFORM_SETTINGS.logo_url, '', 'no bundled logo by default — the monogram is used');
  assert.equal(buildThemeCss(DEFAULT_PLATFORM_SETTINGS), '', 'default identity must not inject any CSS override');
  const graphite = THEME_PRESETS.find((p) => p.id === DEFAULT_PLATFORM_SETTINGS.theme_preset);
  assert.equal(graphite.primary, DEFAULT_PLATFORM_SETTINGS.primary_color);
  assert.equal(graphite.accent, DEFAULT_PLATFORM_SETTINGS.accent_color);
  assert.equal(graphite.surface, DEFAULT_PLATFORM_SETTINGS.surface_style);
});

test('settings: SQL column defaults match the TS defaults', () => {
  const sql = read('backend/migrations/0024_platform_customization.sql');
  for (const key of ['platform_name', 'short_name', 'latin_name', 'tagline', 'team_name', 'admin_signature', 'assistant_name', 'theme_preset', 'primary_color', 'accent_color', 'surface_style']) {
    const m = sql.match(new RegExp(`\\b${key}\\s+TEXT\\s+NOT NULL\\s+DEFAULT\\s+'([^']*)'`));
    assert.ok(m, `SQL default for ${key} not found`);
    assert.equal(m[1], NEUTRAL_PLATFORM_SETTINGS[key], `SQL default for ${key}`);
  }
});

// ─────────────────────────── brand packs (BRAND_PACK) ───────────────────────────

test('brand pack: without BRAND_PACK the effective defaults are the neutral identity', () => {
  assert.equal(DEFAULT_PLATFORM_SETTINGS, NEUTRAL_PLATFORM_SETTINGS);
  assert.deepEqual(resolveBrandDefaults(null), { settings: NEUTRAL_PLATFORM_SETTINGS, invalid: [] });
  assert.deepEqual(resolveBrandDefaults(undefined), { settings: NEUTRAL_PLATFORM_SETTINGS, invalid: [] });
});

test('brand pack: resolveBrandDefaults merges over neutral and rejects unknown keys or invalid values', () => {
  const ok = resolveBrandDefaults({ platform_name: 'منصة النور', primary_color: '#1D4ED8' });
  assert.deepEqual(ok.invalid, []);
  assert.equal(ok.settings.platform_name, 'منصة النور');
  assert.equal(ok.settings.primary_color, '#1d4ed8');
  assert.equal(ok.settings.accent_color, NEUTRAL_PLATFORM_SETTINGS.accent_color);
  assert.equal(ok.settings.is_configured, false);
  assert.equal(ok.settings.updated_at, null);
  assert.ok(Object.isFrozen(ok.settings));
  const bad = resolveBrandDefaults({ platform_name: 'x', primary_color: 'zzz', logo_url: 'javascript:alert(1)', theme_preset: 'hacker', is_configured: true, nope: 1 });
  assert.deepEqual([...bad.invalid].sort(), ['is_configured', 'logo_url', 'nope', 'platform_name', 'primary_color', 'theme_preset']);
  assert.equal(bad.settings, NEUTRAL_PLATFORM_SETTINGS, 'an invalid pack never half-applies');
  assert.deepEqual(resolveBrandDefaults(['x']).invalid.length, 1);
});

function readBrandPack(name) {
  return JSON.parse(read(`frontend/branding/${name}/brand.json`));
}

test('brand pack: wasla brand.json is valid, round-trips through toEditable, and makes Wasla the build default', () => {
  const pack = readBrandPack('wasla');
  assert.deepEqual(Object.keys(pack).sort(), ['settings', 'theme_color_dark']);
  const { settings, invalid } = resolveBrandDefaults(pack.settings);
  assert.deepEqual(invalid, []);
  assert.equal(settings.platform_name, 'وصلة تك');
  assert.equal(settings.logo_url, '/wasla-logo.png');
  assert.equal(settings.theme_preset, 'violet');
  assert.equal(resolveDocumentTitle(settings), 'وصلة تك — نظام إدارة الفريق', 'same tab title as before the white-label work');
  // vite.config.ts بيحقن toEditable(settings) — لازم يتقري تاني من غير ما يترفض
  assert.deepEqual(resolveBrandDefaults(toEditable(settings)), { settings, invalid: [] });
  assert.ok(existsInRepo('frontend/branding/wasla/wasla-logo.png'), 'logo_url must point to a file shipped by the pack');
});

test('brand pack: wasla brand.json and seed.sql describe the exact same identity', () => {
  const { settings } = resolveBrandDefaults(readBrandPack('wasla').settings);
  const seed = read('frontend/branding/wasla/seed.sql');
  const assigned = Object.fromEntries(
    [...seed.matchAll(/^\s*([a-z_]+)\s*=\s*('(?:[^']|'')*'|true|false)\s*,?\s*$/gm)].map(([, key, value]) => [
      key,
      value.startsWith("'") ? value.slice(1, -1).replace(/''/g, "'") : value === 'true',
    ]),
  );
  for (const key of EDITABLE_KEYS) {
    if (key in assigned) assert.equal(assigned[key], settings[key], `seed.sql vs brand.json for ${key}`);
  }
  for (const key of ['platform_name', 'short_name', 'latin_name', 'tagline', 'team_name', 'admin_signature', 'assistant_name', 'logo_url', 'theme_preset', 'primary_color', 'accent_color', 'surface_style']) {
    assert.ok(key in assigned, `seed.sql must set ${key}`);
  }
});

test('brand pack: a non-neutral build default still injects its theme (baseline is tokens.css, not the build default)', () => {
  const pack = readBrandPack('wasla');
  const { settings } = resolveBrandDefaults(pack.settings);
  const css = buildThemeCss(settings);
  assert.match(css, /:root:root\{/);
  assert.ok(css.includes(`--background:${pack.theme_color_dark};`), 'violet classic dark background (Cosmic Midnight)');
  assert.equal(resolveDesign(settings).dark['--background'], pack.theme_color_dark, 'theme_color_dark matches the dark theme');
  assert.equal(buildThemeCss(NEUTRAL_PLATFORM_SETTINGS), '');
});

test('brand pack: internal pack files (brand.json, seed.sql, README) are never published', () => {
  const config = read('frontend/vite.config.ts');
  assert.match(config, /isPackInternalFile = \(path: string\) => \/\\\.\(md\|sql\)\$\/i\.test\(path\) \|\| basename\(path\) === 'brand\.json'/);
  assert.match(config, /__BRAND_DEFAULTS__: JSON\.stringify\(brandDefaults \? toEditable\(brandDefaults\.settings\) : null\)/);
});

test('settings: sanitize falls back to defaults for missing, wrong-typed or unsafe values', () => {
  assert.deepEqual(sanitizePlatformSettings(null), { ...DEFAULT_PLATFORM_SETTINGS });
  assert.deepEqual(sanitizePlatformSettings([]), { ...DEFAULT_PLATFORM_SETTINGS });
  const s = sanitizePlatformSettings({
    platform_name: '  منصة النور  ',
    primary_color: '1D4ED8',
    accent_color: 'not-a-color',
    logo_url: 'javascript:alert(1)',
    logo_dark_url: '//evil.example/logo.png',
    theme_preset: 'hacker',
    radius_scale: 'sharp',
    ambient_effects: 'yes',
    support_email: 'Team@Example.ORG ',
    short_name: 'x'.repeat(80),
    is_configured: true,
  });
  assert.equal(s.platform_name, 'منصة النور');
  assert.equal(s.primary_color, '#1d4ed8');
  assert.equal(s.accent_color, DEFAULT_PLATFORM_SETTINGS.accent_color);
  assert.equal(s.logo_url, DEFAULT_PLATFORM_SETTINGS.logo_url);
  assert.equal(s.logo_dark_url, '');
  assert.equal(s.theme_preset, 'graphite');
  assert.equal(s.radius_scale, 'sharp');
  assert.equal(s.ambient_effects, true);
  assert.equal(s.support_email, 'team@example.org');
  assert.equal(s.short_name, DEFAULT_PLATFORM_SETTINGS.short_name);
  assert.equal(s.is_configured, true);
});

test('settings: asset URLs accept https + internal paths only', () => {
  for (const ok of ['', '/brand-logo.png', '/icons/a.webp', 'https://x.supabase.co/storage/v1/object/public/platform-assets/logos/light-1.png']) {
    assert.ok(isSafeAssetUrl(ok), ok);
  }
  for (const bad of ['javascript:alert(1)', 'http://x.com/a.png', '//x.com/a.png', 'data:image/png;base64,AAA', 'https://x.com/a b.png', 'https://x.com/"onerror=1', 'logo.png']) {
    assert.ok(!isSafeAssetUrl(bad), bad);
  }
});

test('settings: validation messages are Arabic and field-specific', () => {
  const draft = { ...toEditable(DEFAULT_PLATFORM_SETTINGS), platform_name: 'x', primary_color: 'zzz', support_email: 'nope', logo_url: 'http://a.b/c.png' };
  const errors = validatePlatformSettings(draft);
  // رسائل التحقق أصبحت قابلة للترجمة: نص عادي أو { key, params }
  const asText = (error) => (typeof error === 'string' ? error : `${error?.key ?? ''} ${JSON.stringify(error?.params ?? {})}`);
  assert.match(asText(errors.platform_name), /اسم المنصة/);
  assert.ok(errors.primary_color);
  assert.ok(errors.support_email);
  assert.ok(errors.logo_url);
  assert.deepEqual(validatePlatformSettings(toEditable(DEFAULT_PLATFORM_SETTINGS)), {});
});

test('settings: diff sends only changed, normalized fields', () => {
  const base = toEditable(DEFAULT_PLATFORM_SETTINGS);
  assert.deepEqual(diffPlatformSettings(base, { ...base }), {});
  const patch = diffPlatformSettings(base, { ...base, platform_name: ' منصة النور ', primary_color: '#1D4ED8', ambient_effects: false, support_email: 'A@B.CO' });
  assert.deepEqual(patch, { platform_name: 'منصة النور', primary_color: '#1d4ed8', ambient_effects: false, support_email: 'a@b.co' });
});

test('settings: TS whitelist matches the SQL RPC whitelist exactly', () => {
  const sql = read('backend/migrations/0024_platform_customization.sql');
  const textKeys = sql.match(/v_text_keys CONSTANT TEXT\[\] := ARRAY\[([\s\S]*?)\];/)[1].match(/'([a-z_]+)'/g).map((k) => k.slice(1, -1));
  const boolKeys = sql.match(/v_bool_keys CONSTANT TEXT\[\] := ARRAY\[([\s\S]*?)\];/)[1].match(/'([a-z_]+)'/g).map((k) => k.slice(1, -1));
  assert.deepEqual([...textKeys, ...boolKeys].sort(), [...EDITABLE_KEYS].sort());
});

test('settings: helpers for footer, title and monogram', () => {
  assert.equal(resolveFooterText({ footer_text: '', platform_name: 'منصة النور' }, 2027), 'منصة النور © 2027');
  assert.equal(resolveFooterText({ footer_text: ' حقوق الفريق ', platform_name: 'x' }), 'حقوق الفريق');
  assert.equal(resolveDocumentTitle({ platform_name: 'منصة النور', tagline: '' }), 'منصة النور');
  assert.equal(resolveDocumentTitle({ platform_name: 'منصة النور', tagline: 'نظام إدارة الفريق' }), 'منصة النور — نظام إدارة الفريق');
  assert.equal(monogramOf('النور'), 'ن');
  assert.equal(monogramOf('Acme'), 'A');
  assert.equal(normalizeHex('#ABC'), '#aabbcc');
});

// ─────────────────────────────── design system ───────────────────────────────

test('design: radius "rounded" and Cairo font are the zero-override baseline', () => {
  const base = { ...DEFAULT_PLATFORM_SETTINGS };
  assert.deepEqual(resolveDesign(base).shared, {});
  const rounded = RADIUS_OPTIONS.find((r) => r.id === 'rounded').values;
  const tokens = read('frontend/src/styles/tokens.css');
  for (const key of ['--radius', '--radius-xs', '--radius-sm', '--radius-lg']) {
    assert.match(tokens, new RegExp(`${key}: ${rounded[key]}px;`), `${key} baseline mismatch with tokens.css`);
  }
  assert.equal(fontStylesheetHref('cairo'), null);
});

test('design: custom brand produces scoped light, dark and shared CSS without !important', () => {
  const css = buildThemeCss({ ...DEFAULT_PLATFORM_SETTINGS, primary_color: '#047857', accent_color: '#10b981', radius_scale: 'sharp', font_family: 'tajawal', ambient_effects: false });
  assert.match(css, /^:root:root\{--primary:#[0-9a-f]{6};/);
  assert.match(css, /:root:root\.dark,:root:root\[data-theme="dark"\]\{--background:/);
  assert.match(css, /--brand-font:"Tajawal";/);
  assert.match(css, /--radius-lg:8px;/);
  assert.match(css, /--glow:transparent;/);
  assert.doesNotMatch(css, /!important|<|>|url\(|expression/i);
});

test('design: every font option is a Google Fonts family (or preloaded Cairo)', () => {
  for (const f of FONT_OPTIONS) {
    const href = fontStylesheetHref(f.id);
    if (f.id === 'cairo') assert.equal(href, null);
    else assert.match(href, /^https:\/\/fonts\.googleapis\.com\/css2\?family=[A-Za-z+]+:wght@[\d;.]+&display=swap$/);
  }
});

test('design: preview tokens follow the draft colors for local panes', () => {
  const t = previewTokens({ ...DEFAULT_PLATFORM_SETTINGS, primary_color: '#be123c', accent_color: '#f43f5e' }, 'dark');
  assert.ok(t['--primary'] && t['--background']);
  // المعاينة تثبّت الزوايا والخط دائماً حتى لا ترث الهوية المحفوظة من :root
  assert.equal(t['--radius-lg'], '20px');
  assert.equal(t['--brand-font'], '"Cairo Variable", "Cairo"');
  const d = previewTokens({ ...DEFAULT_PLATFORM_SETTINGS }, 'light');
  assert.equal(d['--primary'], undefined, 'default colors come from tokens.css scope classes');
  assert.match(read('frontend/src/styles/tokens.css'), /^:root,\n[^\n]*\n\.theme-light-scope \{/);
});

function tokenBlocks(css) {
  const parse = (block) => Object.fromEntries([...block.matchAll(/^\s*(--[a-z0-9-]+):\s*([^;]+);/gm)].map((m) => [m[1], m[2].trim()]));
  const darkStart = css.search(/^\.dark|^\[data-theme="dark"\]/m);
  return { light: parse(css.slice(0, css.indexOf('\n}'))), dark: parse(css.slice(darkStart, css.indexOf('\n}', darkStart))) };
}

test('design: tokens.css baseline is exactly the graphite engine output (so defaults need no override)', () => {
  const base = tokenBlocks(read('frontend/src/styles/tokens.css'));
  const { light, dark } = generateTheme(DEFAULT_PLATFORM_SETTINGS.primary_color, DEFAULT_PLATFORM_SETTINGS.accent_color, DEFAULT_PLATFORM_SETTINGS.surface_style);
  for (const [k, v] of Object.entries(light)) assert.equal(base.light[k], v, `light ${k}`);
  for (const [k, v] of Object.entries(dark)) assert.equal(base.dark[k], v, `dark ${k}`);
});

test('design: the violet preset restores the classic handcrafted look (Cosmic Midnight dark)', () => {
  const violet = THEME_PRESETS.find((p) => p.id === 'violet');
  assert.ok(violet.tokens, 'violet must carry handcrafted tokens');
  const engine = generateTheme(violet.primary, violet.accent, violet.surface);
  for (const mode of ['light', 'dark']) {
    for (const key of Object.keys(engine[mode])) assert.ok(key in violet.tokens[mode], `violet ${mode} misses ${key}`);
  }
  for (const key of Object.keys(violet.tokens.light)) {
    if (key === '--shadow-ink') continue;
    assert.ok(key in violet.tokens.dark, `violet dark misses ${key} (light would leak into dark)`);
  }
  const s = { ...DEFAULT_PLATFORM_SETTINGS, theme_preset: 'violet', primary_color: violet.primary, accent_color: violet.accent, surface_style: violet.surface };
  const resolved = resolveDesign(s);
  assert.equal(resolved.light['--primary'], '#6d28d9');
  assert.equal(resolved.dark['--background'], '#01031b');
  assert.equal(resolved.dark['--card'], '#0a0d2b');
  assert.equal(previewTokens(s, 'dark')['--background'], '#01031b');
  // نفس الألوان بسطح مختلف = محرك الألوان (مش التوكنز اليدوية)
  assert.notEqual(resolveDesign({ ...s, surface_style: 'neutral' }).dark['--background'], '#01031b');
});

test('design: tokens.css derives glows and colored shadows from brand variables', () => {
  const tokens = read('frontend/src/styles/tokens.css');
  const index = read('frontend/src/index.css');
  assert.doesNotMatch(tokens, /rgb\((109 40 217|139 92 246|124 58 237|76 29 149)/, 'hardcoded violet glows left in tokens.css');
  assert.doesNotMatch(index, /rgb\((109 40 217|139 92 246|76 29 149)|#a78bfa|#2a1172/, 'hardcoded violet left in index.css');
  assert.match(index, /--font-sans: var\(--brand-font\)/);
  assert.match(tokens, /--brand-font: "Cairo Variable", "Cairo";/);
});

// ---------------------------------------------------------------------------
// حماية: مفيش هوية "وصلة" مكتوبة يدوياً في الواجهة — حتى القيم الافتراضية محايدة
// ---------------------------------------------------------------------------

function listSources(dir) {
  return readdirSync(dir).flatMap((name) => {
    const full = joinPath(dir, name);
    if (statSync(full).isDirectory()) return listSources(full);
    return /\.(ts|tsx)$/.test(name) ? [full] : [];
  });
}

function stripComments(code) {
  return code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');
}

test('frontend source, manifest and index.html carry no hardcoded Wasla identity (neutral open-source defaults)', () => {
  const srcRoot = new URL('../../frontend/src/', import.meta.url).pathname;
  const forbidden = [/وصلة/, /AHMEDROMU4/, /WASLA TECH/i, /Wasla Tech/i, /wasla-logo/];
  const offenders = [];
  const extra = ['../public/manifest.json', '../index.html'].map((p) => joinPath(srcRoot, p));
  // دليل الاستخدام يحتفظ بنسبة فضل ثابتة وصريحة للفريق الأصلي حسب متطلبات المشروع.
  // باقي التطبيق يظل بلا هوية مفروضة؛ محتوى الشكر وروابطه مغطاة في guideContent.test.mjs.
  const attributionFiles = new Set([
    joinPath(srcRoot, 'features/guide/GuidePage.tsx'),
    joinPath(srcRoot, 'features/guide/guideContent.ts'),
  ]);
  for (const file of [...listSources(srcRoot).filter((source) => !attributionFiles.has(source)), ...extra]) {
    const code = stripComments(readSource(file, 'utf8'));
    for (const pattern of forbidden) {
      if (pattern.test(code)) offenders.push(`${file.slice(srcRoot.length)} → ${pattern}`);
    }
  }
  assert.deepEqual(offenders, []);
});

test('service worker reads the same platform meta cache the app writes', () => {
  const sw = readSource(new URL('../../frontend/src/sw.ts', import.meta.url), 'utf8');
  const apply = readSource(new URL('../../frontend/src/features/platform/applyDocument.ts', import.meta.url), 'utf8');
  for (const name of ['PLATFORM_META_CACHE', 'PLATFORM_META_PATH']) {
    const pick = (code) => code.match(new RegExp(`${name} = '([^']+)'`))?.[1];
    assert.ok(pick(sw), `${name} missing in sw.ts`);
    assert.equal(pick(sw), pick(apply), `${name} differs between sw.ts and applyDocument.ts`);
  }
  assert.doesNotMatch(stripComments(sw), /وصلة/);
});
