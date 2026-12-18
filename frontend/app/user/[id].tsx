import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  Image,
  RefreshControl,
  Alert,
  Platform,
  Modal,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { formatDistanceToNow } from 'date-fns';
import { dateFnsLocale } from '@/src/i18n/dates';
import { parseUTCDate } from '@/src/utils/formatTimeAgo';
import { colors, radius, fonts} from '@/src/theme/colors';
import { api } from '@/src/services/api';
import { getCategoryStyle } from '@/src/theme/categoryStyles';
import { useAuth } from '@/src/context/AuthContext';
import ScreenHeader from '@/src/components/ui/ScreenHeader';
import { GlassButton } from '@/src/components/ui/Glass';
import { showActionSheet } from '@/src/components/ui/ActionSheet';
import { showToast } from '@/src/services/toast';
import SegmentedControl from '@/src/components/ui/SegmentedControl';
import { EmptyState, SkeletonCards } from '@/src/components/ui/States';
import { useTranslation } from 'react-i18next';
import { REPORT_REASONS } from '@/src/i18n/labels';

type SortOption = 'newest' | 'top';


export default function UserProfile() {
  const { t } = useTranslation();
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { user: currentUser } = useAuth();
  
  const [profile, setProfile] = useState<any>(null);
  const [posts, setPosts] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [sortBy, setSortBy] = useState<SortOption>('newest');
  const [showMenu, setShowMenu] = useState(false);
  const [showReportModal, setShowReportModal] = useState(false);
  const [selectedReason, setSelectedReason] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const isOwnProfile = currentUser?.id === id;

  const loadData = async (refresh = false) => {
    if (!id) return;
    
    if (refresh) setIsRefreshing(true);
    else setIsLoading(true);
    
    try {
      const [profileData, postsData] = await Promise.all([
        api.getUserProfile(id),
        api.getUserPosts(id, sortBy),
      ]);
      setProfile(profileData);
      setPosts(postsData);
    } catch (error) {
      console.error('Error loading user profile:', error);
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [id]);

  useEffect(() => {
    if (profile) {
      api.getUserPosts(id!, sortBy).then(setPosts).catch(console.error);
    }
  }, [sortBy]);

  const handleBlockUser = async () => {
    setShowMenu(false);
    const userName = profile?.displayName ? `@${profile.displayName}` : t('profile.user.thisUser');
    
    const confirmBlock = async () => {
      try {
        await api.blockUser(id!);
        showToast(t('profile.user.userBlockedYouWontSee'));
        router.back();
      } catch (error) {
        console.error('Error blocking user:', error);
        showToast(t('profile.user.couldntBlockThisUserCheck'), true);
      }
    };

    if (Platform.OS === 'web') {
      if (window.confirm(`${t('profile.user.blockUser', { name: userName })}\n\n${t('profile.user.youWontSeeTheirPosts')}`)) {
        confirmBlock();
      }
    } else {
      Alert.alert(
        t('profile.user.blockUser', { name: userName }),
        t('profile.user.youWontSeeTheirPosts'),
        [
          { text: t('common.cancel'), style: 'cancel' },
          { text: t('common.block'), style: 'destructive', onPress: confirmBlock },
        ]
      );
    }
  };

  const handleReportUser = () => {
    setShowMenu(false);
    setShowReportModal(true);
  };

  const submitReport = async () => {
    if (!selectedReason) return;
    
    setIsSubmitting(true);
    try {
      await api.reportUser(id!, selectedReason);
      setShowReportModal(false);
      setSelectedReason('');
      
      showToast(t('profile.user.reportSentThanksForHelping'));
    } catch (error: any) {
      const message = error.response?.data?.detail || t('profile.user.couldntSendReport');
      showToast(message, true);
    } finally {
      setIsSubmitting(false);
    }
  };

  if (isLoading) {
    return (
      <SafeAreaView style={styles.container} edges={['top']}>
        <ScreenHeader title={t('profile.user.profile')} />
        <SkeletonCards count={2} />
      </SafeAreaView>
    );
  }

  if (!profile) {
    return (
      <SafeAreaView style={styles.container} edges={['top']}>
        <ScreenHeader title={t('profile.user.profile')} />
        <EmptyState title={t('profile.user.profileNotFound')} message={t('profile.user.thisAccountMayHaveBeen')} />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <ScreenHeader
        title={t('profile.user.profile')}
        right={
          !isOwnProfile ? (
            <GlassButton
              icon="ellipsis-horizontal"
              label={t('profile.user.moreOptions')}
              onPress={() =>
                showActionSheet([
                  { label: t('profile.user.reportUser'), onPress: handleReportUser },
                  { label: t('profile.user.blockUser'), onPress: handleBlockUser, destructive: true },
                ])
              }
            />
          ) : null
        }
      />

      {/* Report Modal */}
      <Modal
        visible={showReportModal}
        transparent
        animationType="slide"
        onRequestClose={() => setShowReportModal(false)}
      >
        <View style={styles.reportOverlay}>
          <View style={styles.reportContainer}>
            <View style={styles.reportHeader}>
              <Text style={styles.reportTitle}>{t('profile.user.reportUser')}</Text>
              <GlassButton icon="close" label={t('common.close')} onPress={() => setShowReportModal(false)} />
            </View>
            <Text style={styles.reportSubtitle}>{t('profile.user.whyAreYouReportingThis')}</Text>
            
            {REPORT_REASONS.map((reason) => (
              <TouchableOpacity
                key={reason.id}
                style={[
                  styles.reportReasonItem,
                  selectedReason === reason.id && styles.reportReasonSelected
                ]}
                onPress={() => setSelectedReason(reason.id)}
              >
                <Text style={[
                  styles.reportReasonText,
                  selectedReason === reason.id && styles.reportReasonTextSelected
                ]}>
                  {t(reason.labelKey)}
                </Text>
                {selectedReason === reason.id && (
                  <Ionicons name="checkmark" size={20} color={colors.coral} />
                )}
              </TouchableOpacity>
            ))}

            <TouchableOpacity
              style={[styles.reportSubmitButton, !selectedReason && styles.reportSubmitDisabled]}
              onPress={submitReport}
              disabled={!selectedReason || isSubmitting}
            >
              {isSubmitting ? (
                <ActivityIndicator color={colors.onButton} />
              ) : (
                <Text style={styles.reportSubmitText}>{t('profile.user.sendReport')}</Text>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      <ScrollView
        style={styles.content}
        refreshControl={
          <RefreshControl
            refreshing={isRefreshing}
            onRefresh={() => loadData(true)}
            tintColor={colors.coral}
          />
        }
      >
        {/* Profile Header */}
        <View style={styles.profileHeader}>
          {profile.avatarUrl ? (
            <Image source={{ uri: profile.avatarUrl }} style={styles.avatar} />
          ) : (
            <View style={[styles.avatar, styles.avatarPlaceholder]}>
              <Text style={styles.avatarText}>
                {(profile.displayName || 'U').charAt(0).toUpperCase()}
              </Text>
            </View>
          )}
          <Text style={styles.displayName}>{profile.displayName}</Text>
          {profile.community_name && (
            <View style={styles.communityTag} data-testid="user-community-tag">
              <Ionicons name="people" size={13} color={colors.coral} />
              <Text style={styles.communityTagText}>{profile.community_name}</Text>
            </View>
          )}
          {profile.bio ? (
            <Text style={styles.bio}>{profile.bio}</Text>
          ) : null}
        </View>

        {/* Stats */}
        <View style={styles.statsRow}>
          <View style={styles.statItem}>
            <Text style={styles.statValue}>{profile.posts_count}</Text>
            <Text style={styles.statLabel}>{t('profile.user.frikts')}</Text>
          </View>
          <View style={styles.statDivider} />
          <View style={styles.statItem}>
            <Text style={styles.statValue}>{profile.comments_count}</Text>
            <Text style={styles.statLabel}>{t('profile.user.comments')}</Text>
          </View>
          <View style={styles.statDivider} />
          <View style={styles.statItem}>
            <Text style={styles.statValue}>{profile.relates_count}</Text>
            <Text style={styles.statLabel}>{t('profile.user.relates')}</Text>
          </View>
        </View>

        {/* Posts Section */}
        <View style={styles.postsSection}>
          <View style={styles.sectionHeader}>
            <Text style={styles.sectionTitle}>{t('profile.user.frikts')}</Text>
            <SegmentedControl
              options={[
                { value: 'newest', label: t('profile.user.newest') },
                { value: 'top', label: t('profile.user.top') },
              ]}
              value={sortBy}
              onChange={(v) => v && setSortBy(v as SortOption)}
              style={{ width: 170 }}
            />
          </View>

          {posts.length === 0 ? (
            <EmptyState title={t('profile.user.noFriktsYet')} message={t('profile.user.theyHaventPostedAnythingYet')} />
          ) : (
            posts.map((post) => {
              const categoryStyle = getCategoryStyle(post.category_id || '');
              return (
                <TouchableOpacity
                  key={post.id}
                  style={styles.postCard}
                  onPress={() => router.push(`/problem/${post.id}`)}
                  activeOpacity={0.7}
                >
                  <View style={[styles.categoryPill, { backgroundColor: categoryStyle.bgColor }]}>
                    <Text style={[styles.categoryText, { color: categoryStyle.color }]}>
                      {post.category_name || categoryStyle.name}
                    </Text>
                  </View>
                  <Text style={styles.postTitle} numberOfLines={2}>{post.title}</Text>
                  <View style={styles.postFooter}>
                    <View style={styles.postStats}>
                      <View style={styles.postStat}>
                        <Ionicons name="heart" size={14} color={colors.coral} />
                        <Text style={styles.postStatText}>{post.relates_count}</Text>
                      </View>
                      <View style={styles.postStat}>
                        <Ionicons name="chatbubble-outline" size={14} color={colors.secondary} />
                        <Text style={styles.postStatText}>{post.comments_count}</Text>
                      </View>
                    </View>
                    <Text style={styles.postTime}>
                      {formatDistanceToNow(parseUTCDate(post.created_at), { addSuffix: true, locale: dateFnsLocale() })}
                    </Text>
                  </View>
                </TouchableOpacity>
              );
            })
          )}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  errorContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  errorText: {
    fontSize: 17,
    color: colors.textSecondary,
    marginTop: 16,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    backgroundColor: colors.surface,
  },
  backButton: {
    padding: 4,
  },
  headerTitle: {
    fontSize: 17,
    fontWeight: '600',
    color: colors.text,
  },
  content: { flex: 1 },
  profileHeader: { alignItems: 'center', paddingVertical: 22, paddingHorizontal: 18, backgroundColor: colors.card, borderRadius: 28, marginHorizontal: 16, marginTop: 4 },
  avatar: { width: 76, height: 76, borderRadius: 38, marginBottom: 12 },
  avatarPlaceholder: { backgroundColor: colors.button, justifyContent: 'center', alignItems: 'center' },
  avatarText: { fontSize: 32, fontWeight: '700', color: colors.onButton },
  displayName: { fontSize: 22, lineHeight: 28, fontWeight: '700', color: colors.label, textAlign: 'center' },
  bio: { fontSize: 15, lineHeight: 20, color: colors.secondary, textAlign: 'center', marginTop: 8 },
  communityTag: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 8, paddingHorizontal: 10, minHeight: 26, borderRadius: 13, backgroundColor: colors.tint },
  communityTagText: { fontSize: 13, fontWeight: '600', color: colors.accentText },
  statsRow: { flexDirection: 'row', backgroundColor: colors.card, borderRadius: 28, marginHorizontal: 16, marginTop: 12, paddingVertical: 16 },
  statItem: { flex: 1, alignItems: 'center' },
  statValue: { fontSize: 20, lineHeight: 25, fontWeight: '700', color: colors.label },
  statLabel: { fontSize: 13, lineHeight: 18, color: colors.secondary, marginTop: 2 },
  statDivider: { width: StyleSheet.hairlineWidth, backgroundColor: colors.separator, marginVertical: 4 },
  postsSection: { paddingHorizontal: 16, paddingTop: 22, paddingBottom: 40 },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12, gap: 12 },
  sectionTitle: { fontSize: 20, lineHeight: 25, fontWeight: '600', color: colors.label },
  sortTabs: {
    flexDirection: 'row',
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    padding: 4,
  },
  sortTab: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: radius.sm,
  },
  sortTabActive: {
    backgroundColor: colors.primary,
  },
  sortTabText: {
    fontSize: 13,
    fontWeight: '500',
    color: colors.textSecondary,
  },
  sortTabTextActive: {
    color: colors.onButton,
  },
  emptyState: {
    alignItems: 'center',
    paddingVertical: 48,
  },
  emptyTitle: {
    fontSize: 17,
    fontWeight: '600',
    color: colors.text,
    marginTop: 12,
  },
  emptySubtitle: {
    fontSize: 15,
    color: colors.secondary,
    marginTop: 4,
  },
  postCard: { backgroundColor: colors.card, borderRadius: 28, paddingTop: 18, paddingHorizontal: 18, paddingBottom: 16, marginBottom: 12 },
  categoryPill: { alignSelf: 'flex-start', minHeight: 24, paddingHorizontal: 10, borderRadius: 12, justifyContent: 'center' },
  categoryText: { fontSize: 13, fontWeight: '600' },
  postTitle: { fontSize: 17, lineHeight: 22, fontWeight: '600', color: colors.label, marginTop: 10 },
  postFooter: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 12 },
  postStats: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  postStat: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  postStatText: { fontSize: 13, color: colors.secondary },
  postTime: { fontSize: 13, color: colors.secondary },
  menuButton: {
    padding: 4,
  },
  menuOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    justifyContent: 'flex-end',
  },
  menuContainer: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    paddingBottom: 34,
  },
  menuItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 16,
    paddingHorizontal: 20,
    gap: 12,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  menuItemText: {
    fontSize: 17,
    color: colors.text,
  },
  menuItemCancel: {
    justifyContent: 'center',
    borderBottomWidth: 0,
    marginTop: 8,
  },
  menuItemCancelText: {
    fontSize: 17,
    fontWeight: '600',
    color: colors.textSecondary,
    textAlign: 'center',
  },
  reportOverlay: { flex: 1, backgroundColor: colors.overlay, justifyContent: 'flex-end' },
  reportContainer: { backgroundColor: colors.bg, borderTopLeftRadius: 42, borderTopRightRadius: 42, padding: 20, paddingBottom: 40 },
  reportHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 },
  reportTitle: { fontSize: 20, lineHeight: 25, fontWeight: '700', color: colors.label },
  reportSubtitle: { fontSize: 15, lineHeight: 20, color: colors.secondary, marginBottom: 14 },
  reportReasonItem: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 52, paddingHorizontal: 18, backgroundColor: colors.card, borderRadius: 16, marginBottom: 8 },
  reportReasonSelected: { backgroundColor: colors.tint },
  reportReasonText: { fontSize: 17, color: colors.label },
  reportReasonTextSelected: { color: colors.accentText, fontWeight: '600' },
  reportSubmitButton: { height: 52, borderRadius: 26, backgroundColor: colors.destructive, alignItems: 'center', justifyContent: 'center', marginTop: 12 },
  reportSubmitDisabled: { opacity: 0.4 },
  reportSubmitText: { fontSize: 17, fontWeight: '600', color: colors.onButton },
});
