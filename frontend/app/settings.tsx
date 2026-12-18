import React from 'react';
import { ScrollView, StyleSheet, Text } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import Constants from 'expo-constants';
import { colors } from '@/src/theme/colors';
import { useAuth } from '@/src/context/AuthContext';
import ScreenHeader from '@/src/components/ui/ScreenHeader';
import { Group, Row, SectionHeader } from '@/src/components/ui/GroupedList';
import { confirmDeleteAccount, confirmSignOut } from '@/src/services/account';

/** Settings (gear on Profile): account, legal, then Sign Out and Delete Account on their own. */
export default function Settings() {
  const router = useRouter();
  const { logout, isGuest } = useAuth();
  const version = Constants.expoConfig?.version;
  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <ScreenHeader title="Settings" />
      <ScrollView contentContainerStyle={styles.scroll}>
        {isGuest ? (
          <>
            <SectionHeader title="Your Account" />
            <Group>
              <Row
                title="Save Your Account"
                subtitle="Keep your frikts with Apple, Google or email"
                icon="person-add"
                iconBg="#D70015"
                onPress={() => router.push('/(auth)/register')}
                testID="settings-save-account"
              />
            </Group>
          </>
        ) : null}

        <SectionHeader title="Account" />
        <Group>
          <Row title="Edit Profile" icon="person" iconBg="#0A66D1" onPress={() => router.push('/edit-profile')} />
          {!isGuest ? <Row title="Change Password" icon="key" iconBg="#6C6C70" onPress={() => router.push('/change-password')} /> : null}
          <Row title="Notification Settings" icon="notifications" iconBg="#D70015" onPress={() => router.push('/notification-settings')} />
          <Row title="Blocked Users" icon="ban" iconBg="#6C6C70" onPress={() => router.push('/blocked-users')} />
        </Group>

        <SectionHeader title="About" />
        <Group>
          <Row title="Send Feedback" icon="chatbubble-ellipses" iconBg="#7D3BBE" onPress={() => router.push('/feedback')} />
          <Row title="Privacy Policy" icon="shield-checkmark" iconBg="#248A3D" onPress={() => router.push('/privacy-policy')} />
          <Row title="Terms of Service" icon="document-text" iconBg="#6C6C70" onPress={() => router.push('/terms')} />
        </Group>

        {!isGuest ? (
          <Group style={styles.destructiveGroup}>
            <Row title="Sign Out" destructive chevron={false} onPress={() => confirmSignOut(logout, router)} testID="sign-out" />
          </Group>
        ) : null}
        <Group style={styles.destructiveGroup}>
          <Row title="Delete Account" destructive chevron={false} onPress={() => confirmDeleteAccount(logout, router)} testID="delete-account" />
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
