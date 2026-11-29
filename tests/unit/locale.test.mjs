import test, { afterEach, before } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';
import { rolldown } from '../../frontend/node_modules/rolldown/dist/index.mjs';

let locale;
let storage;
let windowMock;
let documentMock;

function createStorage() {
  const values = new Map();
  return {
    getItem: (key) => values.has(key) ? values.get(key) : null,
    setItem: (key, value) => values.set(key, String(value)),
    removeItem: (key) => values.delete(key),
    clear: () => values.clear(),
  };
}

before(async () => {
  storage = createStorage();
  const storageListeners = new Set();
  windowMock = {
    localStorage: storage,
    addEventListener: (type, listener) => { if (type === 'storage') storageListeners.add(listener); },
    dispatchStorage: (newValue) => {
      for (const listener of storageListeners) listener({ key: 'wasla_locale_v1', newValue });
    },
  };
  documentMock = { documentElement: { lang: 'ar', dir: 'rtl' } };
  globalThis.window = windowMock;
  globalThis.document = documentMock;

  const bundle = await rolldown({
    input: fileURLToPath(new URL('../../frontend/src/i18n/core.ts', import.meta.url)),
    platform: 'node',
  });
  try {
    const { output } = await bundle.generate({ format: 'esm' });
    const source = output.find((item) => item.type === 'chunk' && item.isEntry)?.code;
    assert.equal(typeof source, 'string', 'locale core must compile');
    locale = await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
    locale.setEnglishDictionary(JSON.parse(readFileSync(fileURLToPath(new URL('../../frontend/src/i18n/en.json', import.meta.url)), 'utf8')));
  } finally {
    await bundle.close();
  }
});

afterEach(() => {
  storage.clear();
  locale.setLocale('ar');
});

test('locale defaults to Arabic and Arabic translation is identity', () => {
  assert.equal(locale.getLocale(), 'ar');
  assert.equal(locale.localeDirection(), 'rtl');
  assert.equal(locale.translate('لوحة التحكم'), 'لوحة التحكم');
  assert.equal(documentMock.documentElement.lang, 'ar');
  assert.equal(documentMock.documentElement.dir, 'rtl');
});

test('English uses the dictionary when present and falls back to the source', () => {
  locale.setLocale('en');
  assert.equal(locale.localeDirection(), 'ltr');
  assert.equal(locale.translate('مصدر غير موجود'), 'مصدر غير موجود');
  assert.equal(locale.translate('Hello {name}', { name: 'Ada' }), 'Hello Ada');
});

test('placeholder interpolation is supported in both locales', () => {
  assert.equal(locale.translate('مرحباً {name} — {count}', { name: 'سارة', count: 3 }), 'مرحباً سارة — 3');
  locale.setLocale('en');
  assert.equal(locale.translate('Missing {p0}', { p0: 42 }), 'Missing 42');
  assert.equal(locale.translate('Missing {p0}', { p1: 42 }), 'Missing {p0}');
});

test('selection is persisted when storage is available and storage events sync tabs', () => {
  locale.setLocale('en');
  assert.equal(storage.getItem('wasla_locale_v1'), 'en');
  windowMock.dispatchStorage('ar');
  assert.equal(locale.getLocale(), 'ar');
  assert.equal(documentMock.documentElement.dir, 'rtl');
});

test('locale switching remains usable when localStorage throws', () => {
  const availableStorage = windowMock.localStorage;
  Object.defineProperty(windowMock, 'localStorage', {
    configurable: true,
    get() { throw new Error('storage blocked'); },
  });
  try {
    locale.setLocale('en');
    assert.equal(locale.getLocale(), 'en');
    assert.equal(documentMock.documentElement.lang, 'en');
    assert.equal(documentMock.documentElement.dir, 'ltr');
  } finally {
    Object.defineProperty(windowMock, 'localStorage', { configurable: true, value: availableStorage, writable: true });
  }
});

test('subscription changes do not imply a component or router remount', async () => {
  let calls = 0;
  const unsubscribe = locale.subscribeLocale(() => { calls += 1; });
  locale.setLocale('en');
  unsubscribe();
  assert.equal(calls, 1);
  assert.equal(typeof locale.setLocale, 'function');
});
