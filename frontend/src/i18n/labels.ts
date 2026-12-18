/**
 * Small lookups from a value the server sends (visibility, how often, report reason...) to the
 * key of its text, so screens show it in the language of the app: t(visibilityKey(c.visibility)).
 */

const VISIBILITY = {
  public: 'community.visibility.public',
  unlisted: 'community.visibility.unlisted',
  private: 'community.visibility.private',
} as const;

export function visibilityKey(value?: string | null) {
  return VISIBILITY[(value as keyof typeof VISIBILITY) in VISIBILITY ? (value as keyof typeof VISIBILITY) : 'private'];
}

/** Why someone reports a frikt, a comment or a person. `id` is what the server expects. */
export const REPORT_REASONS = [
  { id: 'spam', labelKey: 'report.reasons.spam' },
  { id: 'harassment', labelKey: 'report.reasons.harassment' },
  { id: 'hate', labelKey: 'report.reasons.hate' },
  { id: 'sexual', labelKey: 'report.reasons.sexual' },
  { id: 'other', labelKey: 'report.reasons.other' },
] as const;

const FREQUENCY = {
  daily: 'frequency.daily',
  weekly: 'frequency.weekly',
  monthly: 'frequency.monthly',
  rare: 'frequency.rare',
} as const;

/** Key of the text for how often something happens, or null for a value we don't know. */
export function frequencyKey(value?: string | null) {
  return value && value in FREQUENCY ? FREQUENCY[value as keyof typeof FREQUENCY] : null;
}
