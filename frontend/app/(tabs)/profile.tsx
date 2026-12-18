import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Alert,
  ActivityIndicator,
  Image,
  Platform,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { colors, radius, fonts} from '@/src/theme/colors';
import { api } from '@/src/services/api';
import { useAuth } from '@/src/context/AuthContext';
import { BadgeSection } from '@/src/components/BadgeSection';
import { ErrorBoundary } from '@/src/components/ErrorBoundary';
import Avatar from '@/src/components/ui/Avatar';
import Button from '@/src/components/ui/Button';
import { GlassButton } from '@/src/components/ui/Glass';
import { Group, Row, SectionHeader } from '@/src/components/ui/GroupedList';
import { LargeTitle } from '@/src/components/ui/ScreenHeader';
import SaveAccountCard from '@/src/components/SaveAccountCard';
import { showActionSheet } from '@/src/components/ui/ActionSheet';
import { space } from '@/src/theme/tokens';
import { Trans, useTranslation } from 'react-i18next';
import { LANGUAGE_NAMES, useLanguage } from '@/src/i18n';

export default function Profile() {
  const { t } = useTranslation();
  const { language } = useLanguage();
  const router = useRouter();
  const { user, logout, isAdmin, isGuest, refreshUser } = useAuth();
  const [stats, setStats] = useState<any>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [pendingReports, setPendingReports] = useState<number>(0);

  const loadStats = async () => {
    if (!user) return;
    
    try {
      const data = await api.getUserStats(user.id);
      setStats(data);
    } catch (error) {
      console.error('Error loading stats:', error);
    } finally {
      setIsLoading(false);
    }
  };

  const loadPendingReports = async () => {
    if (!isAdmin) return;
    try {
      const data = await api.getPendingReportsCount();
      setPendingReports(data?.count || 0);
    } catch (e) {
      // Silent fail - badge just won't show
    }
  };

  // Refresh user data when screen comes into focus
  useEffect(() => {
    refreshUser();
  }, []);

  const [myCommunities, setMyCommunities] = useState<any[]>([]);
  const [badgeRefresh, setBadgeRefresh] = useState(0);
  const seenFirstFocus = useRef(false);
  // Every time the tab comes back into view the numbers are re-read quietly (no spinner),
  // so a Frikt posted or a badge earned elsewhere shows up without restarting the app
  useFocusEffect(
    useCallback(() => {
      loadStats();
      loadPendingReports();
      api.getCommunitiesMine().then((l: any) => setMyCommunities(Array.isArray(l) ? l : [])).catch(() => {});
      if (seenFirstFocus.current) setBadgeRefresh((n) => n + 1);
      seenFirstFocus.current = true;
    }, [user?.id, isAdmin])
  );

  const getDisplayName = () => {
    return user?.displayName || user?.name || t('profile.userFallback');
  };

  const getInitial = () => {
    return getDisplayName().charAt(0).toUpperCase();
  };

  // Looking around without having done anything yet: there is no profile to show
  if (!user) {
    return (
      <SafeAreaView style={styles.container} edges={['top']}>
        <LargeTitle title={t('profile.profile')} />
        <View style={styles.joinCard} testID="profile-join">
          <Ionicons name="person-circle-outline" size={64} color={colors.secondary} />
          <Text style={styles.joinTitle}>{t('profile.yourProfileLivesHere')}</Text>
          <Text style={styles.joinText}>
            {t('profile.relateToAFriktOr')}
          </Text>
          <Button title={t('common.createAccount')} onPress={() => router.push('/(auth)/register')} style={{ marginTop: 18, alignSelf: 'stretch' }} testID="profile-create-account" />
          <TouchableOpacity onPress={() => router.push('/(auth)/login')} style={styles.joinLink} accessibilityRole="button" testID="profile-sign-in">
            <Text style={styles.joinLinkText}>
              <Trans i18nKey="auth.haveAccountSignIn" components={{ b: <Text style={styles.joinLinkBold} /> }} />
            </Text>
          </TouchableOpacity>
        </View>
        <Group style={{ marginTop: 18 }}>
          <Row title={t('language.title')} value={LANGUAGE_NAMES[language]} icon="language" iconBg="#0A66D1" onPress={() => router.push('/language')} testID="profile-language" />
        </Group>
      </SafeAreaView>
    );
  }

  const streak = stats?.streak_days || 0;
  const showPrivacyTerms = () =>
    showActionSheet([
      { label: t('profile.privacyPolicy'), onPress: () => router.push('/privacy-policy') },
      { label: t('profile.termsOfService'), onPress: () => router.push('/terms') },
    ]);

  return (
    <ErrorBoundary screenName="Profile">
    <SafeAreaView style={styles.container} edges={['top']}>
      <ScrollView contentContainerStyle={styles.scrollContent}>
        <LargeTitle
          title={t('profile.profile')}
          right={<GlassButton icon="settings-outline" label={t('profile.settings')} onPress={() => router.push('/settings')} testID="settings-btn" />}
        />

        {/* Who you are */}
        <View style={styles.profileCard}>
          <TouchableOpacity onPress={() => router.push('/edit-profile')} accessibilityRole="button" accessibilityLabel={t('profile.changeYourPhoto')}>
            <Avatar name={getDisplayName()} uri={user.avatarUrl} size={76} />
          </TouchableOpacity>
          <Text style={styles.name} numberOfLines={1}>{getDisplayName()}</Text>
          {user.showCity && user.city ? <Text style={styles.subline}>{user.city}</Text> : null}
          {user.bio ? <Text style={styles.bio} numberOfLines={3}>{user.bio}</Text> : null}
          <Button title={t('profile.editProfile')} variant="secondary" size="medium" onPress={() => router.push('/edit-profile')} style={styles.editBtn} testID="edit-profile-btn" />
          <View style={styles.stats}>
            {[
              { label: t('profile.frikts'), value: String(stats?.posts_count || 0) },
              { label: t('profile.relates'), value: String(stats?.relates_count || 0) },
              { label: t('profile.streak'), value: `${streak} ${streak === 1 ? 'day' : 'days'}`, accent: streak > 0 },
            ].map((t) => (
              <View key={t.label} style={styles.stat} accessible accessibilityLabel={`${t.label}: ${t.value}`}>
                <Text style={[styles.statValue, t.accent && { color: colors.accentText }]}>{t.value}</Text>
                <Text style={styles.statLabel}>{t.label}</Text>
              </View>
            ))}
          </View>
        </View>

        {isGuest ? (
          <SaveAccountCard
            name={user.displayName || user.name}
            onSave={() => router.push('/(auth)/register')}
            onSignIn={() => router.push('/(auth)/login')}
          />
        ) : null}

        <SectionHeader title={t('profile.yourActivity')} />
        <Group>
          <Row title={t('profile.myFrikts')} icon="document-text" iconBg={colors.button} value={stats?.posts_count || 0} onPress={() => router.push('/my-posts')} />
          <Row title={t('profile.savedFrikts')} icon="bookmark" iconBg="#0A66D1" onPress={() => router.push('/saved')} />
          <Row
            title={t('profile.myCommunities')}
            icon="people"
            iconBg="#248A3D"
            value={myCommunities.length || ''}
            onPress={() => router.push('/my-communities')}
            testID="my-communities-link"
          />
          <BadgeSection refreshKey={badgeRefresh} />
        </Group>

        {isAdmin ? (
          <>
            <SectionHeader title={t('profile.admin')} />
            <Group>
              <Row
                title={t('profile.adminPanel')}
                icon="shield"
                iconBg="#6C6C70"
                value={pendingReports > 0 ? `${pendingReports > 99 ? '99+' : pendingReports} to review` : ''}
                onPress={() => router.push('/admin')}
                testID="admin-panel-link"
              />
            </Group>
          </>
        ) : null}

        <SectionHeader title={t('profile.account')} />
        <Group>
          <Row title={t('profile.notifications')} icon="notifications" iconBg="#D70015" onPress={() => router.push('/notifications')} />
          <Row title={t('profile.blockedUsers')} icon="ban" iconBg="#6C6C70" onPress={() => router.push('/blocked-users')} />
          <Row title={t('profile.sendFeedback')} icon="chatbubble-ellipses" iconBg="#7D3BBE" onPress={() => router.push('/feedback')} />
          <Row title={t('profile.privacyAndTerms')} icon="shield-checkmark" iconBg="#248A3D" onPress={showPrivacyTerms} />
        </Group>
      </ScrollView>
    </SafeAreaView>
    </ErrorBoundary>
  );
}

const styles = StyleSheet.create({
  joinCard: { backgroundColor: colors.card, borderRadius: 28, padding: 24, marginHorizontal: 16, marginTop: 16, alignItems: 'center' },
  joinTitle: { fontSize: 22, lineHeight: 28, fontWeight: '700', color: colors.label, marginTop: 10, textAlign: 'center' },
  joinText: { fontSize: 15, lineHeight: 20, color: colors.secondary, marginTop: 8, textAlign: 'center' },
  joinLink: { minHeight: 44, justifyContent: 'center', marginTop: 8 },
  joinLinkText: { fontSize: 15, color: colors.secondary },
  joinLinkBold: { fontWeight: '600', color: colors.accentText },
  container: { flex: 1, backgroundColor: colors.bg },
  scrollContent: { paddingBottom: space.tabBarClearance },
  profileCard: {
    backgroundColor: colors.card,
    borderRadius: 28,
    marginHorizontal: 16,
    paddingVertical: 22,
    paddingHorizontal: 18,
    alignItems: 'center',
  },
  name: { fontSize: 22, lineHeight: 28, fontWeight: '700', color: colors.label, marginTop: 12 },
  subline: { fontSize: 15, lineHeight: 20, color: colors.secondary, marginTop: 2 },
  bio: { fontSize: 15, lineHeight: 20, color: colors.body, textAlign: 'center', marginTop: 6 },
  editBtn: { marginTop: 12 },
  stats: { flexDirection: 'row', alignSelf: 'stretch', marginTop: 18 },
  stat: { flex: 1, alignItems: 'center' },
  statValue: { fontSize: 20, lineHeight: 25, fontWeight: '700', color: colors.label },
  statLabel: { fontSize: 13, lineHeight: 18, color: colors.secondary, marginTop: 2 },
});
