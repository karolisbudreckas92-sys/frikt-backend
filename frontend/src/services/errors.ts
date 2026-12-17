/**
 * Turns whatever the server (or the network) answered into a sentence a person can act on.
 * FastAPI answers {detail: "text"} for our own errors and {detail: [{loc, msg, type}]} when
 * a field fails validation (for example an email without "@"), which used to end up as a
 * misleading "check your connection".
 */

export function isValidEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test((value || '').trim());
}

export function friendlyError(err: any, fallback: string): string {
  const res = err?.response;

  // No answer at all: offline, DNS, or the server took too long
  if (!res) {
    if (err?.code === 'ECONNABORTED' || /timeout/i.test(String(err?.message || ''))) {
      return 'Frikt is taking too long to answer. Try again in a moment.';
    }
    return "Can't reach Frikt. Check your connection and try again.";
  }

  const status: number = res.status;
  const detail = res.data?.detail;

  if (status === 429) return 'Too many attempts. Wait a minute and try again.';

  // Field validation: say which field is wrong
  if (Array.isArray(detail)) {
    const fields = detail.map((d: any) => (Array.isArray(d?.loc) ? d.loc.join('.') : ''));
    if (fields.some((f: string) => /email/i.test(f))) return 'Check your email address.';
    if (fields.some((f: string) => /password/i.test(f))) return 'Check your password. Use at least 6 characters.';
    return 'Check what you typed and try again.';
  }

  if (typeof detail === 'string' && detail.trim()) return detail;
  if (status >= 500) return 'Frikt had a problem on our side. Try again in a moment.';
  return fallback;
}
