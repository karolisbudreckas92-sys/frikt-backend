import { notificationPath, responseKey } from './notificationPath';
import { savePendingLink } from './pendingLink';

/**
 * Opens the screen a tapped push notification is about.
 *
 * When the app was closed, the tap that launches it arrives before any screen exists:
 * navigating then would be undone by the first redirect to Home. So until Home is on
 * screen the destination is saved as a pending link, and Home opens it right after it
 * appears (the same way links opened before signing in are handled). Once Home is up,
 * taps navigate straight away.
 */
let homeReady = false;
const handled = new Set<string>();

export function setHomeReady(ready: boolean) {
  homeReady = ready;
}

export function openFromNotification(router: { push: (p: any) => void }, response: any): void {
  // The same tap can reach us twice (read from the OS at launch, and from the listener)
  const key = responseKey(response);
  if (handled.has(key)) return;
  handled.add(key);

  const path = notificationPath(response?.notification?.request?.content?.data);
  if (!path) return;
  if (homeReady) router.push(path);
  else savePendingLink(path);
}
