import AsyncStorage from '@react-native-async-storage/async-storage';
import { Alert } from 'react-native';
import i18n from '@/src/i18n';

/**
 * "Look around first": people can read the feed, frikts and communities before doing
 * anything. The first thing they do (relate, comment, post...) gives them a guest session.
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
 * Everything a person can do (relate, comment, post, save, follow...) works as a guest, with
 * a nickname: the first action starts the guest session (see api.ts), so there is nothing to
 * ask for. A few things still need a real account because someone must be able to come back
 * to them, like running a community. Returns true if there is one; otherwise explains and
 * offers to save the account (or create / sign in, for someone with no session at all).
 */
export function requireRealAccount(user: any, router: { push: (p: any) => void }, action: string): boolean {
  if (user && !user.is_guest) return true;
  if (user) {
    Alert.alert(
      i18n.t('services.saveYourAccount'),
      i18n.t('services.toActionSaveAccount', { action }),
      [
        { text: i18n.t('services.notNow'), style: 'cancel' },
        { text: i18n.t('services.saveAccount'), onPress: () => router.push('/(auth)/register') },
      ]
    );
  } else {
    Alert.alert(i18n.t('services.createAFreeAccount'), i18n.t('services.toActionNeedAccount', { action }), [
      { text: i18n.t('services.notNow'), style: 'cancel' },
      { text: i18n.t('services.logIn'), onPress: () => router.push('/(auth)/login') },
      { text: i18n.t('services.signUp'), onPress: () => router.push('/(auth)/register') },
    ]);
  }
  return false;
}

/**
 * The 3-screen intro is shown once per device, before anything else. After it people land
 * on the feed without an account (see Onboarding), so the flag outlives sign-out.
 */
const INTRO_KEY = 'onboarding_complete';

export async function hasSeenIntro(): Promise<boolean> {
  try {
    return (await AsyncStorage.getItem(INTRO_KEY)) === 'true';
  } catch {
    return false;
  }
}

export async function markIntroSeen(): Promise<void> {
  try {
    await AsyncStorage.setItem(INTRO_KEY, 'true');
  } catch {}
}

/**
 * Where to go right after sign-up / sign-in: straight to the feed when the intro was
 * already seen on this device (or the account finished it before), otherwise the intro.
 */
export async function routeAfterSignIn(accountFinishedIntro?: boolean): Promise<'/(tabs)/home' | '/onboarding'> {
  if (accountFinishedIntro) return '/(tabs)/home';
  return (await hasSeenIntro()) ? '/(tabs)/home' : '/onboarding';
}
