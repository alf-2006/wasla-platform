import test, { afterEach, before } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { rolldown } from '../../frontend/node_modules/rolldown/dist/index.mjs';

let locale;
let storage;

function createStorage() {
  const values = new Map();
  return {
    getItem: (key) => values.has(key) ? values.get(key) : null,
    setItem: (key, value) => values.set(key, String(value)),
    clear: () => values.clear(),
  };
}

before(async () => {
  storage = createStorage();
  globalThis.window = {
    localStorage: storage,
    addEventListener: () => {},
  };
  globalThis.document = { documentElement: { lang: 'ar', dir: 'rtl' } };

  const bundle = await rolldown({
    input: fileURLToPath(new URL('../../frontend/src/i18n/core.ts', import.meta.url)),
    platform: 'node',
  });
  try {
    const { output } = await bundle.generate({ format: 'esm' });
    const source = output.find((item) => item.type === 'chunk' && item.isEntry)?.code;
    assert.equal(typeof source, 'string', 'locale core must compile');
    locale = await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
  } finally {
    await bundle.close();
  }
});

afterEach(() => {
  storage.clear();
  locale.setLocale('ar');
});

const forms = {
  ar: {
    zero: 'مفيش مهام متأخرة',
    one: 'مهمة متأخرة واحدة',
    two: 'مهمتين متأخرتين',
    few: '{count} مهام متأخرة',
    many: '{count} مهمة متأخرة',
    other: '{count} مهمة متأخرة',
  },
  en: {
    zero: 'No overdue tasks',
    one: '{count} overdue task',
    other: '{count} overdue tasks',
  },
};

test('Arabic selects all six CLDR plural categories with Latin digits', () => {
  const expected = new Map([
    [0, 'مفيش مهام متأخرة'],
    [1, 'مهمة متأخرة واحدة'],
    [2, 'مهمتين متأخرتين'],
    [3, '3 مهام متأخرة'],
    [10, '10 مهام متأخرة'],
    [11, '11 مهمة متأخرة'],
    [99, '99 مهمة متأخرة'],
    [100, '100 مهمة متأخرة'],
    [101, '101 مهمة متأخرة'],
  ]);

  for (const [count, message] of expected) {
    assert.equal(locale.translatePlural(count, forms), message, `Arabic count ${count}`);
  }
});

test('English selects zero, one, and other', () => {
  locale.setLocale('en');
  assert.equal(locale.translatePlural(0, forms), 'No overdue tasks');
  assert.equal(locale.translatePlural(1, forms), '1 overdue task');
  assert.equal(locale.translatePlural(2, forms), '2 overdue tasks');
});

test('plural interpolation formats count and preserves named parameters', () => {
  assert.equal(
    locale.translatePlural(3, {
      ar: { few: '{count} مهام لـ {name}', other: '{count} مهمة لـ {name}' },
      en: { one: '{count} task for {name}', other: '{count} tasks for {name}' },
    },
    { name: 'سارة' },
  ),
  '3 مهام لـ سارة');

  locale.setLocale('en');
  assert.equal(
    locale.translatePlural(2, {
      ar: { other: '{count} عنصر لـ {name}' },
      en: { one: '{count} item for {name}', other: '{count} items for {name}' },
    },
    { name: 'Ada' }),
    '2 items for Ada');
});

test('missing categories fall back to other', () => {
  assert.equal(locale.translatePlural(3, {
    ar: { other: '{count} عنصر' },
    en: { one: '{count} item', other: '{count} items' },
  }), '3 عنصر');

  locale.setLocale('en');
  assert.equal(locale.translatePlural(2, {
    ar: { other: '{count} عنصر' },
    en: { one: '{count} item', other: '{count} items' },
  }), '2 items');
});

test('unavailable Intl.PluralRules uses the documented one-versus-other fallback', () => {
  const descriptor = Object.getOwnPropertyDescriptor(Intl, 'PluralRules');
  try {
    Object.defineProperty(Intl, 'PluralRules', { configurable: true, value: undefined });
    locale.setLocale('en');
    assert.equal(locale.translatePlural(0, forms), '0 overdue tasks');
    assert.equal(locale.translatePlural(1, forms), '1 overdue task');
    assert.equal(locale.translatePlural(2, forms), '2 overdue tasks');

    locale.setLocale('ar');
    assert.equal(locale.translatePlural(1, forms), 'مهمة متأخرة واحدة');
    assert.equal(locale.translatePlural(2, forms), '2 مهمة متأخرة');
  } finally {
    Object.defineProperty(Intl, 'PluralRules', descriptor);
  }
});

test('formatNumber and formatList follow the active locale', () => {
  assert.equal(locale.formatNumber(1234567), '1,234,567');
  assert.equal(locale.formatList(['أ', 'ب', 'ج'], 'conjunction'), 'أ وب وج');
  locale.setLocale('en');
  assert.equal(locale.formatNumber(1234567), '1,234,567');
  assert.equal(locale.formatList(['a', 'b', 'c'], 'disjunction'), 'a, b, or c');
});
