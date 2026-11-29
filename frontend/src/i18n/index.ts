import { useSyncExternalStore } from 'react';
import {
  directionForLocale,
  getLocale,
  getServerLocale,
  setLocale,
  subscribeLocale,
  translate,
  translatePlural,
} from './core';

export type { Locale, LocaleDirection, PluralForms, TranslationParams } from './core';
export {
  LOCALE_STORAGE_KEY,
  LOCALES,
  directionForLocale,
  formatList,
  formatNumber,
  getLocale,
  getServerLocale,
  hasEnglishDictionary,
  loadEnglishDictionary,
  localeDirection,
  setLocale,
  subscribeLocale,
  syncDocumentLocale,
  translate,
  translateForLocale,
  translatePlural,
  whenLocaleReady,
} from './core';

export function useLocale() {
  const locale = useSyncExternalStore(subscribeLocale, getLocale, getServerLocale);
  const dir = directionForLocale(locale);
  return { locale, dir, t: translate, tp: translatePlural, setLocale } as const;
}
