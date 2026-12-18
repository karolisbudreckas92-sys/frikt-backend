import 'i18next';
import type en from './en.json';

// Typed keys: t('home.title') is checked against en.json, so a typo is a compile error
declare module 'i18next' {
  interface CustomTypeOptions {
    defaultNS: 'translation';
    resources: { translation: typeof en };
  }
}
