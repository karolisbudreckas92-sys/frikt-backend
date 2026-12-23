import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  RefreshControl,
  ActivityIndicator,
  TextInput,
  ScrollView,
  Image,
  Alert,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { colors, radius, fonts } from '@/src/theme/colors';
import { api } from '@/src/services/api';
import { useAuth } from '@/src/context/AuthContext';
import { useRelateHint } from '@/src/hooks/useRelateHint';
import { maybeAskForPush } from '@/src/services/notifications';
import ProblemCard from '@/src/components/ProblemCard';
import CommunityAvatar from '@/src/components/CommunityAvatar';
import ScreenHeader from '@/src/components/ui/ScreenHeader';
import { GlassTextButton } from '@/src/components/ui/Glass';
import Button from '@/src/components/ui/Button';
import SegmentedControl from '@/src/components/ui/SegmentedControl';
import { EmptyState, ErrorState, SkeletonCards } from '@/src/components/ui/States';
import { showToast } from '@/src/services/toast';
import { useTranslation } from 'react-i18next';
import { visibilityKey } from '@/src/i18n/labels';
import { categoryName } from '@/src/components/ui/CategoryChip';

type SortType = 'trending' | 'new' | 'top';


export default function CommunityDetail() {
  const { t } = useTranslation();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { user } = useAuth();
  // Read when the community loads, without reloading the feed when a guest session starts
  const userRef = useRef(user);
  userRef.current = user;
  const [community, setCommunity] = useState<any>(null);
  const [problems, setProblems] = useState<any[]>([]);
  const { hintProblemId, dismissRelateHint } = useRelateHint(problems, user?.id);
  const [sortBy, setSortBy] = useState<SortType>('new');
  // Category filter (community frikts now have categories)
  const [categoryFilter, setCategoryFilter] = useState<string | null>(null);
  const [availableCats, setAvailableCats] = useState<{ id: string; name: string }[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  // 'error' = the community itself couldn't be loaded; 'missing' = it was deleted
  const [loadIssue, setLoadIssue] = useState<null | 'error' | 'missing'>(null);
  const [feedError, setFeedError] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);

  // For private communities without access
  const [codeInput, setCodeInput] = useState('');
  const [isUnlocking, setIsUnlocking] = useState(false);
  const [askingAccess, setAskingAccess] = useState(false);
  const [accessMessage, setAccessMessage] = useState('');
  const [isSendingRequest, setIsSendingRequest] = useState(false);

  const loadCommunity = useCallback(async () => {
    try {
      const data = await api.getCommunity(id!);
      setLoadIssue(null);
      setCommunity(data);
    } catch (error: any) {
      // 403 → private without access → we already handle that with has_access flag in detail,
      // but if endpoint throws 403, show a message.
      if (error.response?.status === 403) {
        setCommunity({ id, requires_code: true, has_access: false, name: t('community.detail.privateCommunity') });
      } else {
        // Stop the loading skeleton: show what happened, with a way to retry
        setLoadIssue(error.response?.status === 404 ? 'missing' : 'error');
        setIsLoading(false);
        setIsRefreshing(false);
      }
    }
  }, [id]);

  const loadFeed = useCallback(async (refresh = false) => {
    if (refresh) setIsRefreshing(true);
    setFeedError(false);
    try {
      const data = await api.getProblems('local', categoryFilter || undefined, undefined, 0, id, sortBy);
      setProblems(data);
      setHasMore(Array.isArray(data) && data.length >= 50);
      if (!categoryFilter) {
        // Offer filters for the categories that actually appear in this community
        const seen = new Map<string, string>();
        for (const p of data || []) {
          if (p.category_id && p.category_id !== 'local' && p.category_name) seen.set(p.category_id, p.category_name);
        }
        setAvailableCats(Array.from(seen, ([cid, name]) => ({ id: cid, name })));
      }
    } catch (error) {
      setFeedError(true);
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, [id, sortBy, categoryFilter]);

  // On first load: fetch community and auto-access if public/unlisted and not in list yet
  useEffect(() => {
    (async () => {
      await loadCommunity();
    })();
  }, [id, loadCommunity]);

  useEffect(() => {
    if (!community) return;
    const canView = !community.requires_code || community.has_access !== false;
    if (!canView) {
      setIsLoading(false);
      return;
    }
    // Auto-access for public/unlisted communities so they show up in "My communities".
    // (The server reports has_access=true for every public/unlisted community, so check
    // membership instead.)
    // (Only for people who already have a session: just looking at a community never
    // starts a guest one.)
    if (userRef.current && community.visibility && community.visibility !== 'private' && !community.is_member && !community.is_owner) {
      api.accessCommunity(community.id)
        .then(() => {
          setCommunity((c: any) => (c ? { ...c, is_member: true } : c));
          maybeAskForPush('join');
        })
        .catch(() => {});
    }
    loadFeed();
  }, [community, sortBy, loadFeed]);

  // The server sends 50 frikts at a time: "Show More" brings the next ones
  const loadMoreFeed = async () => {
    if (isLoadingMore || !hasMore || problems.length === 0) return;
    setIsLoadingMore(true);
    try {
      const page = await api.getProblems('local', categoryFilter || undefined, undefined, problems.length, id, sortBy);
      setProblems((prev) => {
        const seen = new Set(prev.map((p) => p.id));
        return [...prev, ...(Array.isArray(page) ? page.filter((p: any) => !seen.has(p.id)) : [])];
      });
      setHasMore(Array.isArray(page) && page.length >= 50);
    } catch (e) {
      showToast(t('community.detail.couldntLoadMoreCheckYour'), true);
    } finally {
      setIsLoadingMore(false);
    }
  };

  const handleUnlock = async () => {
    if (!codeInput.trim()) return;
    setIsUnlocking(true);
    try {
      await api.accessCommunity(id!, codeInput.trim());
      setCodeInput('');
      await loadCommunity();
      showToast(t('community.detail.unlocked'));
      maybeAskForPush('join');
    } catch (err: any) {
      showToast(err.response?.data?.detail || t('community.detail.invalidAccessCode'), true);
    } finally {
      setIsUnlocking(false);
    }
  };

  const handleRequestAccess = async () => {
    setIsSendingRequest(true);
    try {
      await api.requestJoinCommunity(id!, accessMessage.trim() || undefined);
      setCommunity((c: any) => (c ? { ...c, has_pending_request: true } : c));
      setAskingAccess(false);
      setAccessMessage('');
      showToast(t('community.access.requestSent'));
    } catch (err: any) {
      showToast(typeof err?.response?.data?.detail === 'string' ? err.response.data.detail : t('community.access.requestFailed'), true);
    } finally {
      setIsSendingRequest(false);
    }
  };

  const handlePost = () => {
    if (!community || !community.id) return;
    router.push({ pathname: '/new-frikt', params: { community_id: community.id, community_name: community.name } });
  };

  const handleRelate = async (problemId: string, isRelated: boolean) => {
    setProblems(prev => prev.map(p => {
      if (p.id === problemId) {
        return {
          ...p,
          user_has_related: !isRelated,
          relates_count: isRelated ? p.relates_count - 1 : p.relates_count + 1,
        };
      }
      return p;
    }));
    try {
      if (isRelated) {
        await api.unrelateToProblem(problemId);
      } else {
        await api.relateToProblem(problemId);
      }
    } catch (error: any) {
      setProblems(prev => prev.map(p => {
        if (p.id === problemId) {
          return {
            ...p,
            user_has_related: isRelated,
            relates_count: isRelated ? p.relates_count : p.relates_count - 1,
          };
        }
        return p;
      }));
      showToast(error.response?.data?.detail || t('community.detail.failedToUpdate'), true);
    }
  };

  // Looking at a community doesn't join it: "Join" does (and starts a guest session if needed)
  const handleJoin = async () => {
    if (!community) return;
    try {
      await api.accessCommunity(community.id);
      setCommunity((c: any) => (c ? { ...c, is_member: true, member_count: (c.member_count || 0) + 1 } : c));
      showToast(t('home.joinedName', { name: community.name }));
      maybeAskForPush('join');
    } catch (err: any) {
      showToast(err.response?.data?.detail || t('community.detail.couldntJoinCheckYourConnection'), true);
    }
  };

  const handleLeave = () => {
    Alert.alert(
      t('community.detail.leaveName', { name: community?.name || t('community.detail.thisCommunity') }),
      t('community.detail.itDisappearsFromYourCommunities'),
      [
        { text: t('common.cancel'), style: 'cancel' },
        {
          text: t('community.detail.leave'),
          style: 'destructive',
          onPress: async () => {
            try {
              await api.leaveAccessCommunity(id!);
              router.back();
            } catch (err: any) {
              showToast(err.response?.data?.detail || t('community.detail.couldNotLeave'), true);
            }
          },
        },
      ]
    );
  };

  const handleRemoveFromList = () => {
    Alert.alert(
      t('community.detail.removeFromMyCommunities'),
      t('community.detail.youCanAddItBack'),
      [
        { text: t('common.cancel'), style: 'cancel' },
        {
          text: t('common.remove'),
          style: 'destructive',
          onPress: async () => {
            try {
              await api.leaveAccessCommunity(id!);
              router.back();
            } catch (err: any) {
              showToast(err.response?.data?.detail || t('community.detail.failedToRemove'), true);
            }
          },
        },
      ]
    );
  };

  const renderLockedView = () => (
    <View style={styles.lockedWrap} testID="locked-community-view">
      <CommunityAvatar name={community?.name} avatarUrl={community?.avatar_url} size={84} />
      <Text style={styles.communityName}>{community?.name || t('community.detail.privateCommunity')}</Text>
      {community?.description ? <Text style={styles.lockedSubtitle}>{community.description}</Text> : null}
      {community?.creator_label ? <Text style={styles.lockedSubtitle}>{community.creator_label}</Text> : null}
      <Text style={styles.lockedSubtitle}>{t('community.detail.thisCommunityIsPrivateEnter')}</Text>
      <View style={styles.codeField}>
        <Ionicons name="lock-closed-outline" size={18} color={colors.secondary} />
        <TextInput
          style={styles.codeInput}
          placeholder={t('community.detail.accessCode')}
          placeholderTextColor={colors.secondary}
          value={codeInput}
          onChangeText={setCodeInput}
          autoCapitalize="characters"
          autoCorrect={false}
          returnKeyType="go"
          onSubmitEditing={handleUnlock}
          accessibilityLabel={t('community.detail.accessCode')}
          testID="community-code-input"
        />
      </View>
      <Button title={t('community.detail.unlock')} onPress={handleUnlock} disabled={!codeInput.trim()} loading={isUnlocking} style={styles.unlockBtn} testID="community-unlock-btn" />
      {community?.visibility === 'private' && community?.listed ? (
        community?.has_pending_request ? (
          <Text style={styles.lockedSubtitle}>{t('community.access.requestPending')}</Text>
        ) : askingAccess ? (
          <View style={{ alignSelf: 'stretch', marginTop: 16 }}>
            <TextInput
              style={styles.codeInput}
              placeholder={t('community.access.messagePlaceholder')}
              placeholderTextColor={colors.secondary}
              value={accessMessage}
              onChangeText={setAccessMessage}
              maxLength={300}
              multiline
              testID="community-request-message"
            />
            <Button title={t('community.access.sendRequest')} onPress={handleRequestAccess} loading={isSendingRequest} style={styles.unlockBtn} testID="community-request-send" />
          </View>
        ) : (
          <Button title={t('community.access.requestAccess')} variant="secondary" onPress={() => setAskingAccess(true)} style={styles.unlockBtn} testID="community-request-btn" />
        )
      ) : null}
    </View>
  );

  const renderHeader = () => {
    const isPrivate = (community?.visibility || 'private') === 'private';
    const memberText = t('counts.members', { count: community?.member_count || 0 });
    return (
      <View>
        <View style={styles.headerBody}>
          <CommunityAvatar name={community?.name} avatarUrl={community?.avatar_url} size={84} />
          <Text style={styles.communityName} accessibilityRole="header">{community?.name}</Text>
          <View style={styles.metaRow}>
            {isPrivate ? <Ionicons name="lock-closed-outline" size={15} color={colors.secondary} /> : null}
            <Text style={styles.communityStats}>
              {t(visibilityKey(community?.visibility))}{community?.creator_label ? ` · ${community.creator_label}` : ''} · {memberText}
              {community?.read_mode === 'owner' ? t('community.detail.suggestionBox') : ''}
            </Text>
          </View>
          {community?.description ? <Text style={styles.communityDescription}>{community.description}</Text> : null}

          <View style={styles.actionsRow}>
            <Button
              title={t('community.detail.invitePeople')}
              onPress={() => router.push(`/community-invite/${community.id}`)}
              style={{ flex: 1 }}
              testID="community-invite-btn"
            />
            {community?.is_owner ? (
              <Button
                title={t('community.detail.insights')}
                variant="secondary"
                icon="stats-chart"
                onPress={() => router.push(`/community-dashboard/${community.id}`)}
                style={{ flex: 1 }}
                testID="community-insights-btn"
              />
            ) : community?.is_member ? (
              <Button
                title={t('community.detail.joined')}
                variant="secondary"
                icon="checkmark"
                onPress={handleLeave}
                style={{ flex: 1 }}
                accessibilityLabel={t('community.detail.joinedTapToLeave')}
                testID="community-joined-btn"
              />
            ) : (
              <Button
                title={t('community.detail.join')}
                variant="secondary"
                icon="add"
                onPress={handleJoin}
                style={{ flex: 1 }}
                testID="community-join-btn"
              />
            )}
          </View>
        </View>

        {/* Write here: the community's own question */}
        <TouchableOpacity style={styles.composer} onPress={handlePost} activeOpacity={0.8} accessibilityRole="button" testID="community-post-btn">
          <Text style={styles.composerText} numberOfLines={2}>
            {community?.prompt || t('community.detail.whatsBotheringYouIn', { name: community?.name })}
          </Text>
          <View style={styles.composerPlus}>
            <Ionicons name="add" size={24} color={colors.onButton} />
          </View>
        </TouchableOpacity>

        {community?.read_mode === 'owner' && (
          <View style={styles.boxNotice} testID="suggestion-box-notice">
            <Ionicons name="mail-outline" size={18} color={colors.secondary} />
            <Text style={styles.boxNoticeText}>
              {community.is_owner
                ? t('community.detail.suggestionBoxOnlyYouCan')
                : t('community.detail.suggestionBoxOnlyTheOwner')}
            </Text>
          </View>
        )}

        <SegmentedControl
          options={[
            { value: 'trending', label: t('community.detail.trending') },
            { value: 'new', label: t('community.detail.new') },
            { value: 'top', label: t('community.detail.top') },
          ]}
          value={sortBy}
          onChange={(v) => v && setSortBy(v as SortType)}
          style={styles.sort}
          testIDPrefix="sort"
        />

        {availableCats.length > 0 && (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.catRow}>
            {[{ id: '', name: t('community.detail.all') }, ...availableCats].map((c) => {
              const active = (categoryFilter || '') === c.id;
              return (
                <TouchableOpacity
                  key={c.id || 'all'}
                  style={[styles.catChip, active && styles.catChipActive]}
                  onPress={() => setCategoryFilter(c.id || null)}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  hitSlop={{ top: 4, bottom: 4 }}
                  testID={`cat-filter-${c.id || 'all'}`}
                >
                  <Text style={[styles.catChipText, active && styles.catChipTextActive]}>{c.id ? categoryName(c.id, c.name) : c.name}</Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        )}
      </View>
    );
  };

  if (!community && isLoading) {
    return (
      <SafeAreaView style={styles.container} edges={['top']}>
        <ScreenHeader />
        <SkeletonCards count={2} />
      </SafeAreaView>
    );
  }

  if (!community && loadIssue) {
    return (
      <SafeAreaView style={styles.container} edges={['top']}>
        <ScreenHeader />
        {loadIssue === 'missing' ? (
          <EmptyState title={t('community.detail.thisCommunityIsntHereAnymore')} message={t('community.detail.itMayHaveBeenDeleted')} />
        ) : (
          <ErrorState
            title={t('community.detail.couldntLoadThisCommunity')}
            onRetry={() => {
              setLoadIssue(null);
              setIsLoading(true);
              loadCommunity();
            }}
          />
        )}
      </SafeAreaView>
    );
  }

  const canView = community && (!community.requires_code || community.has_access !== false);

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <ScreenHeader
        right={
          community?.is_owner && canView ? (
            <GlassTextButton title={t('community.detail.manage')} onPress={() => router.push(`/community-edit/${community.id}`)} testID="community-manage-btn" />
          ) : undefined
        }
      />
      {!canView ? (
        renderLockedView()
      ) : (
        <ScrollView
          refreshControl={
            <RefreshControl
              refreshing={isRefreshing}
              onRefresh={() => { loadCommunity(); loadFeed(true); }}
              tintColor={colors.coral}
            />
          }
          contentContainerStyle={styles.listContent}
        >
          {renderHeader()}
          {isLoading ? (
            <SkeletonCards count={2} />
          ) : problems.length > 0 ? (
            problems.map((item) => (
              <ProblemCard
                key={item.id}
                problem={item}
                onPress={() => router.push(`/problem/${item.id}`)}
                onRelate={() => handleRelate(item.id, item.user_has_related)}
                hideCommunityTag
                showRelateHint={item.id === hintProblemId && community?.read_mode !== 'owner'}
                onRelateHintDone={dismissRelateHint}
              />
            ))
          ) : feedError ? (
            <ErrorState title={t('community.detail.couldntLoadTheFrikts')} onRetry={() => { setIsLoading(true); loadFeed(); }} />
          ) : (
            <EmptyState title={t('community.detail.noFriktsYet')} message={t('community.detail.beTheFirstToShare')} actionTitle={t('common.dropAFrikt')} onAction={handlePost} />
          )}
          {hasMore && !isLoading ? (
            <Button title={t('community.detail.showMore')} variant="secondary" onPress={loadMoreFeed} loading={isLoadingMore} style={{ marginHorizontal: 16, marginTop: 16 }} testID="community-show-more" />
          ) : null}
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg },
  listContent: { paddingBottom: 40 },
  headerBody: { alignItems: 'center', paddingHorizontal: 20, paddingTop: 4 },
  communityName: { fontSize: 28, lineHeight: 34, fontWeight: '700', color: colors.label, textAlign: 'center', marginTop: 14 },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 6 },
  communityStats: { fontSize: 15, lineHeight: 20, color: colors.secondary, textAlign: 'center' },
  communityDescription: { fontSize: 17, lineHeight: 22, color: colors.body, textAlign: 'center', marginTop: 8 },
  actionsRow: { flexDirection: 'row', gap: 12, alignSelf: 'stretch', marginTop: 18 },
  composer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: colors.card,
    borderRadius: 28,
    marginHorizontal: 16,
    marginTop: 18,
    paddingVertical: 12,
    paddingLeft: 20,
    paddingRight: 12,
    minHeight: 64,
  },
  composerText: { flex: 1, fontSize: 17, lineHeight: 22, color: colors.secondary },
  composerPlus: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.button, alignItems: 'center', justifyContent: 'center' },
  boxNotice: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    backgroundColor: colors.fill,
    borderRadius: 20,
    marginHorizontal: 16,
    marginTop: 12,
    padding: 14,
  },
  boxNoticeText: { flex: 1, fontSize: 15, lineHeight: 20, color: colors.label },
  sort: { marginHorizontal: 16, marginTop: 22 },
  catRow: { gap: 8, paddingHorizontal: 16, paddingTop: 12 },
  catChip: { minHeight: 36, paddingHorizontal: 14, borderRadius: 18, backgroundColor: colors.fill, justifyContent: 'center' },
  catChipActive: { backgroundColor: colors.label },
  catChipText: { fontSize: 15, color: colors.label },
  catChipTextActive: { color: colors.bg, fontWeight: '600' },
  lockedWrap: { alignItems: 'center', paddingHorizontal: 24, paddingTop: 24 },
  lockedSubtitle: { fontSize: 17, lineHeight: 22, color: colors.secondary, textAlign: 'center', marginTop: 8 },
  codeField: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    alignSelf: 'stretch',
    minHeight: 52,
    borderRadius: 26,
    backgroundColor: colors.card,
    paddingHorizontal: 18,
    marginTop: 22,
  },
  codeInput: { flex: 1, fontSize: 17, color: colors.label, letterSpacing: 2, paddingVertical: 12 },
  unlockBtn: { alignSelf: 'stretch', marginTop: 12 },
});
