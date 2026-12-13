import AsyncStorage from '@react-native-async-storage/async-storage';
import { Alert } from 'react-native';

/**
 * "Look around first": people can read the global feed and frikts before making an
 * account. Anything that writes (post, relate, comment, save, communities) asks them
 * to sign up first.
 */
const KEY = 'browse_without_account';

export async function setBrowsing(on: boolean): Promise<void> {
  try {
    if (on) await AsyncStorage.setItem(KEY, '1');
    else await AsyncStorage.removeItem(KEY);
  } catch {}
}

export async function isBrowsing(): Promise<boolean> {
  try {
    return (await AsyncStorage.getItem(KEY)) === '1';
  } catch {
    return false;
  }
}

/**
 * Returns true if there is an account. Otherwise explains why one is needed and offers
 * to create it (free, anonymous by default) and returns false.
 */
export function requireAccount(user: any, router: { push: (p: any) => void }, action: string): boolean {
  if (user) return true;
  Alert.alert(
    'Create a free account',
    `To ${action}, you need an account. It takes a minute and you stay anonymous by default.`,
    [
      { text: 'Not now', style: 'cancel' },
      { text: 'Log in', onPress: () => router.push('/(auth)/login') },
      { text: 'Sign up', onPress: () => router.push('/(auth)/register') },
    ]
  );
  return false;
}
