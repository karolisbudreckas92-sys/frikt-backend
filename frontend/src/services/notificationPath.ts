/**
 * Pure helpers for tapped push notifications (no React Native imports, so they can be
 * tested on their own).
 */

const ID = /^[A-Za-z0-9_-]{1,64}$/;
const clean = (v: unknown): string | null => (typeof v === 'string' && ID.test(v) ? v : null);

/**
 * Where a tapped notification should take the person, or null to just open the app.
 * The ids come from our server's push payloads; they are checked anyway because they end
 * up inside a route.
 */
export function notificationPath(data: any): string | null {
  if (!data || typeof data !== 'object') return null;
  const problemId = clean(data.problemId);
  if (problemId) return `/problem/${problemId}`;
  const communityId = clean(data.communityId);
  if (communityId && data.type === 'access_request') return `/community-members/${communityId}`;
  if (communityId && data.type === 'access_approved') return `/community/${communityId}`;
  if (communityId) return `/community-dashboard/${communityId}`;
  const userId = clean(data.userId);
  if (userId && data.type === 'new_follower') return `/user/${userId}`;
  return null;
}

/** A stable key for a notification response, to act on each tap only once. */
export function responseKey(response: any): string {
  const id = response?.notification?.request?.identifier ?? '';
  const action = response?.actionIdentifier ?? '';
  const date = response?.notification?.date ?? '';
  return `${id}|${action}|${date}`;
}
