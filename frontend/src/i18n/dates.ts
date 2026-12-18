import { enUS } from 'date-fns/locale/en-US';
import { es } from 'date-fns/locale/es';
import type { Locale } from 'date-fns';
import { currentLanguage } from './index';

/** date-fns locale for the language the app is showing ("2 hours ago" / "hace 2 horas"). */
export function dateFnsLocale(): Locale {
  return currentLanguage() === 'es' ? es : enUS;
}

/** A date written the way the current language does it (e.g. "Mar 5, 2026" / "5 mar 2026"). */
export function formatDate(date: Date | string | number, options: Intl.DateTimeFormatOptions = { dateStyle: 'medium' }): string {
  const value = date instanceof Date ? date : new Date(date);
  if (isNaN(value.getTime())) return '';
  try {
    return new Intl.DateTimeFormat(currentLanguage(), options).format(value);
  } catch {
    return value.toDateString();
  }
}

/** A number with the current language's separators (1,234 / 1.234). */
export function formatNumber(value: number): string {
  try {
    return new Intl.NumberFormat(currentLanguage()).format(value);
  } catch {
    return String(value);
  }
}
