/**
 * Languages of the app: English ("en", the default and the fallback) and Spanish ("es").
 *
 * Only the interface is translated. What people write (frikts, comments, community names and
 * descriptions) is always shown as written. The texts live in en.json and es.json (bundled
 * with the app: no network call), grouped by screen: home.*, frikt.*, community.*, profile.*...
 *
 * Which language is used:
 *   1. Signed in: the language of the account (user.language from the server).
 *   2. Not signed in: the one saved on this device if the person picked one, else the phone's.
 *   3. Changing it updates the whole app at once (no restart).
 *
 * To add a language: add its code to SUPPORTED_LANGUAGES and LANGUAGE_NAMES, add a
 * <code>.json next to en.json (same keys; a missing key falls back to English), import it
 * below and add it to `resources`. `npm run check:i18n` lists what is missing.
 */
import i18n from 'i18next';
import { initReactI18next, useTranslation } from 'react-i18next';
import * as Localization from 'expo-localization';
import AsyncStorage from '@react-native-async-storage/async-storage';
import en from './en.json';
import es from './es.json';

export const SUPPORTED_LANGUAGES = ['en', 'es'] as const;
export type Language = (typeof SUPPORTED_LANGUAGES)[number];
export const DEFAULT_LANGUAGE: Language = 'en';

/** Each language written in its own name. Never translated. */
export const LANGUAGE_NAMES: Record<Language, string> = { en: 'English', es: 'Español' };

const STORAGE_KEY = 'app_language';

/** "es", "ES", "es-MX", "es_ES" -> "es". Anything we don't have -> null. */
export function normalizeLanguage(value?: string | null): Language | null {
  if (!value) return null;
  const code = value.trim().toLowerCase().replace('_', '-').split('-')[0];
  return (SUPPORTED_LANGUAGES as readonly string[]).includes(code) ? (code as Language) : null;
}

/** The phone's language if we have it (Spanish for es-ES, es-MX...), else English. */
export function deviceLanguage(): Language {
  try {
    for (const locale of Localization.getLocales()) {
      const found = normalizeLanguage(locale.languageCode || locale.languageTag);
      if (found) return found;
    }
  } catch {
    // no locale information: English
  }
  return DEFAULT_LANGUAGE;
}

i18n.use(initReactI18next).init({
  resources: { en: { translation: en }, es: { translation: es } },
  lng: deviceLanguage(),
  fallbackLng: DEFAULT_LANGUAGE,
  supportedLngs: [...SUPPORTED_LANGUAGES],
  interpolation: { escapeValue: false }, // React Native already escapes
  react: { useSuspense: false },
  initAsync: false,
});

/** The language the app is showing now. For code that is not a component. */
export function currentLanguage(): Language {
  return normalizeLanguage(i18n.language) || DEFAULT_LANGUAGE;
}

/**
 * Show the app in `language` right now. `persist` keeps it on this device, so a person who is
 * not signed in gets the same language next time.
 */
export async function setAppLanguage(language: Language, persist = true): Promise<void> {
  if (language !== currentLanguage()) await i18n.changeLanguage(language);
  if (persist) {
    try {
      await AsyncStorage.setItem(STORAGE_KEY, language);
    } catch {
      // not being able to remember it is not worth an error
    }
  }
}

/** At launch: the language this device chose before (before the first screen is drawn). */
export async function loadSavedLanguage(): Promise<void> {
  try {
    const saved = normalizeLanguage(await AsyncStorage.getItem(STORAGE_KEY));
    if (saved && saved !== currentLanguage()) await i18n.changeLanguage(saved);
  } catch {
    // keep the phone's language
  }
}

/** For components: the current language and a way to change it. Re-renders when it changes. */
export function useLanguage() {
  const { i18n: instance } = useTranslation();
  const language = normalizeLanguage(instance.language) || DEFAULT_LANGUAGE;
  return { language, setLanguage: setAppLanguage };
}

export default i18n;
