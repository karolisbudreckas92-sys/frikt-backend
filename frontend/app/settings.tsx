import React, { useState } from 'react';
import { Alert, ScrollView, StyleSheet, Text } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import Constants from 'expo-constants';
import { colors } from '@/src/theme/colors';
import { useAuth } from '@/src/context/AuthContext';
import ScreenHeader from '@/src/components/ui/ScreenHeader';
import { Group, Row, SectionHeader } from '@/src/components/ui/GroupedList';
import { confirmDeleteAccount, confirmSignOut } from '@/src/services/account';
import { useTranslation } from 'react-i18next';
import { themePreference, saveThemePreference, ThemePreference } from '@/src/theme/tokens';
import { showToast } from '@/src/services/toast';
import { LANGUAGE_NAMES, useLanguage } from '@/src/i18n';

/** Settings (gear on Profile): account, legal, then Sign Out and Delete Account on their own. */
export default function Settings() {
  const { t } = useTranslation();
  const { language } = useLanguage();
  const router = useRouter();
  const { logout, isGuest } = useAuth();
  const [pref, setPref] = useState<ThemePreference>(themePreference);
  const chooseAppearance = () => {
    const pick = (p: ThemePreference) => {
      saveThemePreference(p);
      setPref(p);
      if (p !== themePreference) showToast(t('settings.appearanceApplies'));
    };
    Alert.alert(t('settings.appearance'), undefined, [
      { text: t('settings.appearanceAuto'), onPress: () => pick('system') },
      { text: t('settings.appearanceLight'), onPress: () => pick('light') },
      { text: t('settings.appearanceDark'), onPress: () => pick('dark') },
      { text: t('common.cancel'), style: 'cancel' },
    ]);
  };
  const version = Constants.expoConfig?.version;
  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <ScreenHeader title={t('settings.settings')} />
      <ScrollView contentContainerStyle={styles.scroll}>
        {isGuest ? (
          <>
            <SectionHeader title={t('settings.yourAccount')} />
            <Group>
              <Row
                title={t('settings.saveYourAccount')}
                subtitle={t('settings.keepYourFriktsWithApple')}
                icon="person-add"
                iconBg="#D70015"
                onPress={() => router.push('/(auth)/register')}
                testID="settings-save-account"
              />
            </Group>
          </>
        ) : null}

        <SectionHeader title={t('settings.account')} />
        <Group>
          <Row title={t('settings.editProfile')} icon="person" iconBg="#0A66D1" onPress={() => router.push('/edit-profile')} />
          {!isGuest ? <Row title={t('settings.changePassword')} icon="key" iconBg="#6C6C70" onPress={() => router.push('/change-password')} /> : null}
          <Row title={t('settings.notificationSettings')} icon="notifications" iconBg="#D70015" onPress={() => router.push('/notification-settings')} />
          <Row title={t('language.title')} value={LANGUAGE_NAMES[language]} icon="language" iconBg="#0A66D1" onPress={() => router.push('/language')} testID="settings-language" />
          <Row title={t('settings.appearance')} value={pref === 'light' ? t('settings.appearanceLight') : pref === 'dark' ? t('settings.appearanceDark') : t('settings.appearanceAuto')} icon="contrast" iconBg="#6C6C70" onPress={chooseAppearance} testID="settings-appearance" />
          <Row title={t('settings.blockedUsers')} icon="ban" iconBg="#6C6C70" onPress={() => router.push('/blocked-users')} />
        </Group>

        <SectionHeader title={t('settings.about')} />
        <Group>
          <Row title={t('settings.sendFeedback')} icon="chatbubble-ellipses" iconBg="#7D3BBE" onPress={() => router.push('/feedback')} />
          <Row title={t('settings.privacyPolicy')} icon="shield-checkmark" iconBg="#248A3D" onPress={() => router.push('/privacy-policy')} />
          <Row title={t('settings.termsOfService')} icon="document-text" iconBg="#6C6C70" onPress={() => router.push('/terms')} />
        </Group>

        {!isGuest ? (
          <Group style={styles.destructiveGroup}>
            <Row title={t('settings.signOut')} destructive chevron={false} onPress={() => confirmSignOut(logout, router)} testID="sign-out" />
          </Group>
        ) : null}
        <Group style={styles.destructiveGroup}>
          <Row title={t('settings.deleteAccount')} destructive chevron={false} onPress={() => confirmDeleteAccount(logout, router)} testID="delete-account" />
        </Group>

        {version ? <Text style={styles.version}>Frikt {version}</Text> : null}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg },
  scroll: { paddingBottom: 48 },
  destructiveGroup: { marginTop: 22 },
  version: { fontSize: 13, lineHeight: 18, color: colors.secondary, textAlign: 'center', marginTop: 22 },
});
