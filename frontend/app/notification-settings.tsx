import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Switch,
  TouchableOpacity,
  ActivityIndicator,
  Alert,
  ScrollView,
  Linking,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { colors, fonts} from '@/src/theme/colors';
import { api } from '@/src/services/api';
import { useAuth } from '@/src/context/AuthContext';
import { hasPushPermission, enablePushNotifications } from '@/src/services/notifications';
import ScreenHeader from '@/src/components/ui/ScreenHeader';
import { Group, Row, SectionHeader } from '@/src/components/ui/GroupedList';
import Button from '@/src/components/ui/Button';
import { iconColors } from '@/src/theme/tokens';
import { showToast } from '@/src/services/toast';
import { useTranslation } from 'react-i18next';

export default function NotificationSettings() {
  const { t } = useTranslation();
  const router = useRouter();
  const { isGuest } = useAuth();
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [settings, setSettings] = useState({
    pushNotifications: true,
    newComments: true,
    newRelates: true,
    commentReplies: true,
    follows: true,
    trending: true,
    localNewFrikts: true,
    communityNewFrikts: false,
    reminders: true,
    emailUpdates: true,
  });
  const [pushEnabled, setPushEnabled] = useState(false);

  useEffect(() => {
    loadSettings();
    checkPushStatus();
  }, []);

  const loadSettings = async () => {
    try {
      const data = await api.getNotificationSettings();
      setSettings({
        pushNotifications: data.push_notifications,
        newComments: data.new_comments,
        newRelates: data.new_relates,
        commentReplies: data.comment_replies ?? true,
        follows: data.follows ?? true,
        trending: data.trending,
        localNewFrikts: data.local_new_frikts ?? true,
        communityNewFrikts: data.community_new_frikts ?? false,
        reminders: data.reminders ?? true,
        emailUpdates: data.email_updates ?? true,
      });
    } catch (error) {
      console.error('Error loading settings:', error);
    } finally {
      setIsLoading(false);
    }
  };

  const checkPushStatus = async () => {
    setPushEnabled(await hasPushPermission());
  };

  const handleToggle = async (key: string, value: boolean) => {
    const newSettings = { ...settings, [key]: value };
    setSettings(newSettings);
    
    setIsSaving(true);
    try {
      await api.updateNotificationSettings({
        push_notifications: newSettings.pushNotifications,
        new_comments: newSettings.newComments,
        new_relates: newSettings.newRelates,
        comment_replies: newSettings.commentReplies,
        follows: newSettings.follows,
        trending: newSettings.trending,
        local_new_frikts: newSettings.localNewFrikts,
        community_new_frikts: newSettings.communityNewFrikts,
        reminders: newSettings.reminders,
        email_updates: newSettings.emailUpdates,
      });
    } catch (error) {
      console.error('Error saving settings:', error);
      // Revert on error
      setSettings(settings);
      showToast(t('settings.notifications.couldntSaveCheckYourConnection'), true);
    } finally {
      setIsSaving(false);
    }
  };

  if (isLoading) {
    return (
      <SafeAreaView style={styles.container} edges={['top']}>
        <ScreenHeader title={t('settings.notifications.notificationSettings')} />
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color={colors.coral} />
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <ScreenHeader
        title={t('settings.notifications.notificationSettings')}
        right={isSaving ? <ActivityIndicator size="small" color={colors.coral} /> : null}
      />

      <ScrollView contentContainerStyle={styles.content}>
        {pushEnabled ? (
          <Group style={{ marginTop: 4 }}>
            <Row
              title={t('settings.notifications.notificationsAreOn')}
              subtitle={t('settings.notifications.youllGetNotificationsOnThis')}
              icon="notifications"
              iconBg={iconColors.green}
            />
          </Group>
        ) : (
          <View style={styles.statusCard}>
            <Text style={styles.statusTitle}>{t('settings.notifications.notificationsAreOffOnThis')}</Text>
            <Text style={styles.statusText}>
              {t('settings.notifications.turnThemOnToHear')}
            </Text>
            <Button
              title={t('settings.notifications.turnOnNotifications')}
              size="medium"
              onPress={async () => {
                const ok = await enablePushNotifications();
                if (ok) setPushEnabled(true);
                else Linking.openSettings().catch(() => {});
              }}
              style={{ marginTop: 14, alignSelf: 'flex-start' }}
              testID="enable-push-btn"
            />
          </View>
        )}

        <SectionHeader title={t('settings.notifications.pushNotifications')} />
        <Group>
          <Row
            title={t('settings.notifications.allowNotifications')}
            subtitle={t('settings.notifications.turnAllFriktNotificationsOn')}
            switchValue={settings.pushNotifications}
            onSwitch={(value) => handleToggle('pushNotifications', value)}
          />
          <Row
            title={t('settings.notifications.dailyThemeReminder')}
            subtitle={t('settings.notifications.aNudgeWithTodaysTheme')}
            icon="sunny"
            iconBg={iconColors.amber}
            switchValue={settings.reminders}
            onSwitch={(value) => handleToggle('reminders', value)}
            switchDisabled={!settings.pushNotifications}
            testID="toggle-reminders"
          />
        </Group>

        <SectionHeader title={t('settings.notifications.yourFrikts')} />
        <Group style={!settings.pushNotifications ? styles.disabled : undefined}>
          <Row
            title={t('settings.notifications.newComments')}
            subtitle={t('settings.notifications.whenSomeoneCommentsOnYour')}
            icon="chatbubble"
            iconBg={iconColors.blue}
            switchValue={settings.newComments}
            onSwitch={(value) => handleToggle('newComments', value)}
            switchDisabled={!settings.pushNotifications}
          />
          <Row
            title={t('settings.notifications.newRelates')}
            subtitle={t('settings.notifications.whenSomeoneRelatesToYour')}
            icon="heart"
            iconBg={colors.button}
            switchValue={settings.newRelates}
            onSwitch={(value) => handleToggle('newRelates', value)}
            switchDisabled={!settings.pushNotifications}
          />
          <Row
            title={t('settings.notifications.commentReplies')}
            subtitle={t('settings.notifications.whenSomeoneRepliesToYour')}
            icon="arrow-undo"
            iconBg={iconColors.blue}
            switchValue={settings.commentReplies}
            onSwitch={(value) => handleToggle('commentReplies', value)}
            switchDisabled={!settings.pushNotifications}
          />
          <Row
            title={t('settings.notifications.newFollowers')}
            subtitle={t('settings.notifications.whenSomeoneFollowsYou')}
            icon="person-add"
            iconBg={iconColors.purple}
            switchValue={settings.follows}
            onSwitch={(value) => handleToggle('follows', value)}
            switchDisabled={!settings.pushNotifications}
          />
          <Row
            title={t('settings.notifications.trendingUpdates')}
            subtitle={t('settings.notifications.whenYourFriktStartsTrending')}
            icon="trending-up"
            iconBg={colors.button}
            switchValue={settings.trending}
            onSwitch={(value) => handleToggle('trending', value)}
            switchDisabled={!settings.pushNotifications}
          />
        </Group>

        <SectionHeader title={t('settings.notifications.communities')} />
        <Group style={!settings.pushNotifications ? styles.disabled : undefined}>
          <Row
            title={t('settings.notifications.communitiesYouRun')}
            subtitle={t('settings.notifications.whenSomeonePostsANew')}
            icon="people"
            iconBg={iconColors.green}
            switchValue={settings.localNewFrikts}
            onSwitch={(value) => handleToggle('localNewFrikts', value)}
            switchDisabled={!settings.pushNotifications}
            testID="toggle-local-new-frikts"
          />
          <Row
            title={t('settings.notifications.communitiesYouJoined')}
            subtitle={t('settings.notifications.everyNewFriktInCommunities')}
            icon="people-outline"
            iconBg={iconColors.green}
            switchValue={settings.communityNewFrikts}
            onSwitch={(value) => handleToggle('communityNewFrikts', value)}
            switchDisabled={!settings.pushNotifications}
            testID="toggle-community-new-frikts"
          />
        </Group>

        {!isGuest ? (
          <>
            <SectionHeader title={t('settings.notifications.email')} />
            <Group>
              <Row
                title={t('settings.notifications.weeklyEmail')}
                subtitle={t('settings.notifications.whatHappenedOnYourFrikts')}
                icon="mail"
                iconBg={iconColors.blue}
                switchValue={settings.emailUpdates}
                onSwitch={(value) => handleToggle('emailUpdates', value)}
                testID="toggle-email-updates"
              />
            </Group>
            <Text style={styles.footerText}>
              {t('settings.notifications.everyEmailAlsoHasAn')}
            </Text>
          </>
        ) : null}

        <Text style={styles.footerText}>
          {settings.pushNotifications
            ? t('settings.notifications.notificationsAreSentToThis')
            : t('settings.notifications.allNotificationsAreOffTurn')}
        </Text>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.bg,
  },
  content: {
    paddingBottom: 40,
  },
  statusCard: {
    backgroundColor: colors.card,
    borderRadius: 28,
    marginHorizontal: 16,
    marginTop: 4,
    padding: 18,
  },
  statusTitle: {
    fontSize: 17,
    lineHeight: 22,
    fontWeight: '600',
    color: colors.label,
  },
  statusText: {
    fontSize: 15,
    lineHeight: 20,
    color: colors.secondary,
    marginTop: 4,
  },
  disabled: {
    opacity: 0.45,
  },
  loadingContainer: {
    paddingTop: 60,
    alignItems: 'center',
  },
  footerText: {
    fontSize: 13,
    lineHeight: 18,
    color: colors.secondary,
    marginHorizontal: 32,
    marginTop: 10,
  },
});
