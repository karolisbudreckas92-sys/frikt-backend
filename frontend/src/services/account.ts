import { Alert, Platform } from 'react-native';
import { api } from './api';
import { showToast } from './toast';
import i18n from '@/src/i18n';

type Router = { replace: (p: any) => void };

/** Sign out, with a confirmation. */
export function confirmSignOut(logout: () => Promise<void>, router: Router) {
  const go = async () => {
    await logout();
    router.replace('/(auth)/login');
  };
  if (Platform.OS === 'web') {
    if (window.confirm(i18n.t('services.signOutOfFrikt'))) go();
    return;
  }
  Alert.alert(i18n.t('services.signOut'), i18n.t('services.youllNeedToSignIn'), [
    { text: i18n.t('common.cancel'), style: 'cancel' },
    { text: i18n.t('services.signOut2'), style: 'destructive', onPress: go },
  ]);
}

/** Delete the account, with two confirmations. */
export function confirmDeleteAccount(logout: () => Promise<void>, router: Router) {
  const go = async () => {
    try {
      await api.deleteAccount();
      await logout();
      router.replace('/(auth)/login');
    } catch {
      showToast(i18n.t('services.couldntDeleteYourAccountCheck'), true);
    }
  };
  if (Platform.OS === 'web') {
    if (window.confirm(i18n.t('services.deleteYourAccountThisIsPermanent'))) {
      if (window.confirm(i18n.t('services.lastCheckDeleteYourAccount'))) go();
    }
    return;
  }
  Alert.alert(
    i18n.t('services.deleteAccount'),
    i18n.t('services.thisIsPermanentYourFrikts'),
    [
      { text: i18n.t('common.cancel'), style: 'cancel' },
      {
        text: i18n.t('services.deleteAccount2'),
        style: 'destructive',
        onPress: () =>
          Alert.alert(i18n.t('services.deleteForever'), i18n.t('services.yourAccountAndAllYour'), [
            { text: i18n.t('common.cancel'), style: 'cancel' },
            { text: i18n.t('services.deleteForever2'), style: 'destructive', onPress: go },
          ]),
      },
    ]
  );
}
