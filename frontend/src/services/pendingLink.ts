import AsyncStorage from '@react-native-async-storage/async-storage';

/**
 * A link someone opened before having an account (frikt.com/<community>, /f/<id>,
 * /claim/<token>). We keep it through login, registration and onboarding, and open it
 * once they land on Home, so they don't have to find it again.
 */
const KEY = 'pending_link';

export async function savePendingLink(path: string): Promise<void> {
  try {
    await AsyncStorage.setItem(KEY, JSON.stringify({ path, at: Date.now() }));
  } catch {}
}

/** The saved path (and forget it). Links older than a day are dropped. */
export async function takePendingLink(): Promise<string | null> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    if (!raw) return null;
    await AsyncStorage.removeItem(KEY);
    const { path, at } = JSON.parse(raw);
    if (typeof path !== 'string' || !path.startsWith('/') || Date.now() - at > 24 * 60 * 60 * 1000) return null;
    return path;
  } catch {
    return null;
  }
}
