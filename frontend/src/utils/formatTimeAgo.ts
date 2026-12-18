/**
 * Utility to format timestamps consistently as "X ago" ("hace X" in Spanish).
 * Handles MongoDB UTC timestamps correctly.
 */
import i18n from '@/src/i18n';

/**
 * Parse a backend ISO date string as UTC.
 * MongoDB / FastAPI return naive ISO timestamps (no "Z"). Without normalization,
 * `new Date(str)` treats them as LOCAL time → wrong "X ago" by user's TZ offset.
 * This helper ensures the string is always interpreted as UTC.
 */
export function parseUTCDate(dateString: string): Date {
  if (!dateString) return new Date(NaN);
  // If string already has Z or +/-HH:MM offset, leave it alone.
  const hasTz = /Z$|[+-]\d{2}:?\d{2}$/.test(dateString);
  return new Date(hasTz ? dateString : dateString + 'Z');
}

export function formatTimeAgo(dateString: string): string {
  if (!dateString) return i18n.t('time.justNow');

  // Parse the date - MongoDB stores naive UTC; normalize through helper.
  let created: Date;
  try {
    created = parseUTCDate(dateString);

    // Check if parsing failed
    if (isNaN(created.getTime())) {
      console.warn('[formatTimeAgo] Invalid date:', dateString);
      return i18n.t('time.justNow');
    }
  } catch (e) {
    console.warn('[formatTimeAgo] Error parsing date:', dateString, e);
    return i18n.t('time.justNow');
  }

  const diffMs = Date.now() - created.getTime();

  // Handle negative diff (future dates or parsing errors)
  if (diffMs < 0) {
    return i18n.t('time.justNow');
  }

  const diffSeconds = Math.floor(diffMs / 1000);
  const diffMinutes = Math.floor(diffSeconds / 60);
  const diffHours = Math.floor(diffMinutes / 60);
  const diffDays = Math.floor(diffHours / 24);
  const diffWeeks = Math.floor(diffDays / 7);
  const diffMonths = Math.floor(diffDays / 30);

  if (diffMinutes < 1) {
    return i18n.t('time.justNow');
  } else if (diffMinutes < 60) {
    return i18n.t('time.minutesAgo', { count: diffMinutes });
  } else if (diffHours < 24) {
    return i18n.t('time.hoursAgo', { count: diffHours });
  } else if (diffDays < 7) {
    return i18n.t('time.daysAgo', { count: diffDays });
  } else if (diffWeeks < 4) {
    return i18n.t('time.weeksAgo', { count: diffWeeks });
  } else {
    return i18n.t('time.monthsAgo', { count: diffMonths });
  }
}

export default formatTimeAgo;
