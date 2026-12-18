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

export default function NotificationSettings() {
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
      showToast("Couldn't save. Check your connection and try again.", true);
    } finally {
      setIsSaving(false);
    }
  };

  if (isLoading) {
    return (
      <SafeAreaView style={styles.container} edges={['top']}>
        <ScreenHeader title="Notification Settings" />
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color={colors.coral} />
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <ScreenHeader
        title="Notification Settings"
        right={isSaving ? <ActivityIndicator size="small" color={colors.coral} /> : null}
      />

      <ScrollView contentContainerStyle={styles.content}>
        {pushEnabled ? (
          <Group style={{ marginTop: 4 }}>
            <Row
              title="Notifications Are On"
              subtitle="You'll get notifications on this device."
              icon="notifications"
              iconBg={iconColors.green}
            />
          </Group>
        ) : (
          <View style={styles.statusCard}>
            <Text style={styles.statusTitle}>Notifications Are Off on This Device</Text>
            <Text style={styles.statusText}>
              Turn them on to hear when people relate to or comment on your Frikts.
            </Text>
            <Button
              title="Turn On Notifications"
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

        <SectionHeader title="Push Notifications" />
        <Group>
          <Row
            title="Allow Notifications"
            subtitle="Turn all FRIKT notifications on or off."
            switchValue={settings.pushNotifications}
            onSwitch={(value) => handleToggle('pushNotifications', value)}
          />
          <Row
            title="Daily Theme Reminder"
            subtitle="A nudge with today's theme the day after you join"
            icon="sunny"
            iconBg={iconColors.amber}
            switchValue={settings.reminders}
            onSwitch={(value) => handleToggle('reminders', value)}
            switchDisabled={!settings.pushNotifications}
            testID="toggle-reminders"
          />
        </Group>

        <SectionHeader title="Your Frikts" />
        <Group style={!settings.pushNotifications ? styles.disabled : undefined}>
          <Row
            title="New Comments"
            subtitle="When someone comments on your Frikt"
            icon="chatbubble"
            iconBg={iconColors.blue}
            switchValue={settings.newComments}
            onSwitch={(value) => handleToggle('newComments', value)}
            switchDisabled={!settings.pushNotifications}
          />
          <Row
            title="New Relates"
            subtitle="When someone relates to your Frikt"
            icon="heart"
            iconBg={colors.button}
            switchValue={settings.newRelates}
            onSwitch={(value) => handleToggle('newRelates', value)}
            switchDisabled={!settings.pushNotifications}
          />
          <Row
            title="Comment Replies"
            subtitle="When someone replies to your comment"
            icon="arrow-undo"
            iconBg={iconColors.blue}
            switchValue={settings.commentReplies}
            onSwitch={(value) => handleToggle('commentReplies', value)}
            switchDisabled={!settings.pushNotifications}
          />
          <Row
            title="New Followers"
            subtitle="When someone follows you"
            icon="person-add"
            iconBg={iconColors.purple}
            switchValue={settings.follows}
            onSwitch={(value) => handleToggle('follows', value)}
            switchDisabled={!settings.pushNotifications}
          />
          <Row
            title="Trending Updates"
            subtitle="When your Frikt starts trending"
            icon="trending-up"
            iconBg={colors.button}
            switchValue={settings.trending}
            onSwitch={(value) => handleToggle('trending', value)}
            switchDisabled={!settings.pushNotifications}
          />
        </Group>

        <SectionHeader title="Communities" />
        <Group style={!settings.pushNotifications ? styles.disabled : undefined}>
          <Row
            title="Communities You Run"
            subtitle="When someone posts a new Frikt in a community you created"
            icon="people"
            iconBg={iconColors.green}
            switchValue={settings.localNewFrikts}
            onSwitch={(value) => handleToggle('localNewFrikts', value)}
            switchDisabled={!settings.pushNotifications}
            testID="toggle-local-new-frikts"
          />
          <Row
            title="Communities You Joined"
            subtitle="Every new Frikt in communities you're part of. Off by default so busy communities don't flood you."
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
            <SectionHeader title="Email" />
            <Group>
              <Row
                title="Weekly Email"
                subtitle="What happened on your Frikts this week. Only sent if notifications are off on all your devices."
                icon="mail"
                iconBg={iconColors.blue}
                switchValue={settings.emailUpdates}
                onSwitch={(value) => handleToggle('emailUpdates', value)}
                testID="toggle-email-updates"
              />
            </Group>
            <Text style={styles.footerText}>
              Every email also has an unsubscribe link at the bottom. Emails about your password are always sent.
            </Text>
          </>
        ) : null}

        <Text style={styles.footerText}>
          {settings.pushNotifications
            ? 'Notifications are sent to this device for the types you turn on.'
            : 'All notifications are off. Turn on Allow Notifications to get alerts again.'}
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
