import { Alert, Platform } from 'react-native';
import { api } from './api';
import { showToast } from './toast';

type Router = { replace: (p: any) => void };

/** Sign out, with a confirmation. */
export function confirmSignOut(logout: () => Promise<void>, router: Router) {
  const go = async () => {
    await logout();
    router.replace('/(auth)/login');
  };
  if (Platform.OS === 'web') {
    if (window.confirm('Sign out of Frikt?')) go();
    return;
  }
  Alert.alert('Sign Out?', "You'll need to sign in again to post or relate.", [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Sign Out', style: 'destructive', onPress: go },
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
      showToast("Couldn't delete your account. Check your connection and try again.", true);
    }
  };
  if (Platform.OS === 'web') {
    if (window.confirm('Delete your account? This is permanent: your frikts, comments and data are deleted.')) {
      if (window.confirm('Last check: delete your account and all your data forever?')) go();
    }
    return;
  }
  Alert.alert(
    'Delete Account?',
    'This is permanent. Your frikts, comments and data will be deleted.',
    [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete Account',
        style: 'destructive',
        onPress: () =>
          Alert.alert('Delete Forever?', 'Your account and all your data will be deleted. This can’t be undone.', [
            { text: 'Cancel', style: 'cancel' },
            { text: 'Delete Forever', style: 'destructive', onPress: go },
          ]),
      },
    ]
  );
}
