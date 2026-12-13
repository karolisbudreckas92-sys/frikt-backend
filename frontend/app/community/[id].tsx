import React, { useState, useEffect, useCallback } from 'react';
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
import { maybeAskForPush } from '@/src/services/notifications';
import ProblemCard from '@/src/components/ProblemCard';
import CommunityAvatar, { communityColors } from '@/src/components/CommunityAvatar';
import Toast from 'react-native-root-toast';

type SortType = 'trending' | 'new' | 'top';
const CORAL = '#E85D3A';
const VISIBILITY_LABEL: Record<string, string> = { public: 'Public', unlisted: 'Unlisted', private: 'Private' };

const showToast = (message: string, isError: boolean = false) => {
  Toast.show(message, {
    duration: Toast.durations.SHORT,
    position: Toast.positions.BOTTOM,
    backgroundColor: isError ? colors.error : CORAL,
    textColor: '#fff',
    containerStyle: { borderRadius: 8, paddingHorizontal: 20, paddingVertical: 12, marginBottom: 80 },
  });
};

export default function CommunityDetail() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [community, setCommunity] = useState<any>(null);
  const [problems, setProblems] = useState<any[]>([]);
  const [sortBy, setSortBy] = useState<SortType>('new');
  // Category filter (community frikts now have categories)
  const [categoryFilter, setCategoryFilter] = useState<string | null>(null);
  const [availableCats, setAvailableCats] = useState<{ id: string; name: string }[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);

  // For private communities without access
  const [codeInput, setCodeInput] = useState('');
  const [isUnlocking, setIsUnlocking] = useState(false);

  const loadCommunity = useCallback(async () => {
    try {
      const data = await api.getCommunity(id!);
      setCommunity(data);
    } catch (error: any) {
      // 403 → private without access → we already handle that with has_access flag in detail,
      // but if endpoint throws 403, show a message.
      if (error.response?.status === 403) {
        setCommunity({ id, requires_code: true, has_access: false, name: 'Private community' });
      } else {
        showToast('Failed to load community', true);
      }
    }
  }, [id]);

  const loadFeed = useCallback(async (refresh = false) => {
    if (refresh) setIsRefreshing(true);
    try {
      const data = await api.getProblems('local', categoryFilter || undefined, undefined, 0, id, sortBy);
      setProblems(data);
      if (!categoryFilter) {
        // Offer filters for the categories that actually appear in this community
        const seen = new Map<string, string>();
        for (const p of data || []) {
          if (p.category_id && p.category_id !== 'local' && p.category_name) seen.set(p.category_id, p.category_name);
        }
        setAvailableCats(Array.from(seen, ([cid, name]) => ({ id: cid, name })));
      }
    } catch (error) {
      // Community might be private without access; silently keep problems empty.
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
    if (community.visibility && community.visibility !== 'private' && !community.is_member && !community.is_owner) {
      api.accessCommunity(community.id).then(() => maybeAskForPush('join')).catch(() => {});
    }
    loadFeed();
  }, [community, sortBy, loadFeed]);

  const handleUnlock = async () => {
    if (!codeInput.trim()) return;
    setIsUnlocking(true);
    try {
      await api.accessCommunity(id!, codeInput.trim());
      setCodeInput('');
      await loadCommunity();
      showToast('Unlocked ✓');
      maybeAskForPush('join');
    } catch (err: any) {
      showToast(err.response?.data?.detail || 'Invalid access code', true);
    } finally {
      setIsUnlocking(false);
    }
  };

  const handlePost = () => {
    if (!community || !community.id) return;
    router.push({ pathname: '/(tabs)/post', params: { community_id: community.id, community_name: community.name } });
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
      showToast(error.response?.data?.detail || 'Failed to update', true);
    }
  };

  const handleLeave = () => {
    Alert.alert(
      `Leave ${community?.name || 'this community'}?`,
      'It disappears from your communities. You can join again with its link.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Leave',
          style: 'destructive',
          onPress: async () => {
            try {
              await api.leaveAccessCommunity(id!);
              router.back();
            } catch (err: any) {
              showToast(err.response?.data?.detail || 'Could not leave', true);
            }
          },
        },
      ]
    );
  };

  const handleRemoveFromList = () => {
    Alert.alert(
      'Remove from my communities?',
      'You can add it back anytime via its link or code.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Remove',
          style: 'destructive',
          onPress: async () => {
            try {
              await api.leaveAccessCommunity(id!);
              router.back();
            } catch (err: any) {
              showToast(err.response?.data?.detail || 'Failed to remove', true);
            }
          },
        },
      ]
    );
  };

  const renderLockedView = () => (
    <View style={styles.lockedWrap} data-testid="locked-community-view">
      <Ionicons name="lock-closed" size={40} color={CORAL} />
      <Text style={styles.lockedTitle}>This is a private Frikt Community</Text>
      <Text style={styles.lockedSubtitle}>Enter the access code to open it.</Text>
      <TextInput
        style={styles.codeInput}
        placeholder="Access code"
        placeholderTextColor={colors.textMuted}
        value={codeInput}
        onChangeText={setCodeInput}
        autoCapitalize="characters"
        autoCorrect={false}
        data-testid="community-code-input"
      />
      <TouchableOpacity
        style={[styles.unlockButton, (!codeInput.trim() || isUnlocking) && styles.unlockButtonDisabled]}
        onPress={handleUnlock}
        disabled={!codeInput.trim() || isUnlocking}
        data-testid="community-unlock-btn"
      >
        {isUnlocking ? (
          <ActivityIndicator size="small" color="#fff" />
        ) : (
          <Text style={styles.unlockButtonText}>Unlock</Text>
        )}
      </TouchableOpacity>
    </View>
  );

  const renderHeader = () => {
    const tint = communityColors(community?.name);
    const meta = [
      `${community?.member_count || 0} ${community?.member_count === 1 ? 'member' : 'members'}`,
      `${community?.frikt_count || 0} frikts`,
      VISIBILITY_LABEL[community?.visibility] || 'Private',
    ].join(' · ');
    return (
      <View>
        {/* Cover band + avatar */}
        <View style={[styles.cover, { backgroundColor: tint.bg }]}>
          <TouchableOpacity onPress={() => router.back()} style={styles.roundBtn} data-testid="community-back-btn">
            <Ionicons name="arrow-back" size={22} color={colors.text} />
          </TouchableOpacity>
          {community?.is_owner ? (
            <TouchableOpacity
              style={styles.manageBtn}
              onPress={() => router.push(`/community-edit/${community.id}`)}
              data-testid="community-manage-btn"
            >
              <Ionicons name="options-outline" size={18} color={colors.text} />
              <Text style={styles.manageBtnText}>Manage</Text>
            </TouchableOpacity>
          ) : null}
        </View>
        <View style={styles.headerBody}>
          <CommunityAvatar name={community?.name} avatarUrl={community?.avatar_url} size={72} solid style={styles.headerAvatar} />
          <Text style={styles.communityName}>{community?.name}</Text>
          <Text style={styles.communityStats}>{meta}</Text>
          {community?.description ? <Text style={styles.communityDescription}>{community.description}</Text> : null}

          <View style={styles.actionsRow}>
            <TouchableOpacity
              style={styles.outlineBtn}
              onPress={() => router.push(`/community-invite/${community.id}`)}
              data-testid="community-invite-btn"
            >
              <Ionicons name="person-add-outline" size={18} color={colors.text} />
              <Text style={styles.outlineBtnText}>Invite people</Text>
            </TouchableOpacity>
            {!community?.is_owner ? (
              <TouchableOpacity style={styles.outlineBtn} onPress={handleLeave} data-testid="community-joined-btn">
                <Ionicons name="checkmark" size={18} color={colors.text} />
                <Text style={styles.outlineBtnText}>Joined</Text>
              </TouchableOpacity>
            ) : null}
          </View>

          {/* Inline composer */}
          <TouchableOpacity style={styles.composer} onPress={handlePost} activeOpacity={0.8} data-testid="community-post-btn">
            <Text style={styles.composerText} numberOfLines={1}>
              {community?.prompt || `What's bothering you in ${community?.name}?`}
            </Text>
            <View style={styles.composerPlus}>
              <Ionicons name="add" size={24} color="#fff" />
            </View>
          </TouchableOpacity>
        </View>

        {community?.read_mode === 'owner' && (
          <View style={styles.boxNotice} data-testid="suggestion-box-notice">
            <Ionicons name="mail-outline" size={18} color={CORAL} />
            <Text style={styles.boxNoticeText}>
              {community.is_owner
                ? 'Suggestion box: only you can read these frikts.'
                : 'Suggestion box: only the owner reads what you post. You only see your own frikts here.'}
            </Text>
          </View>
        )}

        {/* Sort tabs */}
        <View style={styles.tabsRow}>
          {(['trending', 'new', 'top'] as SortType[]).map((tab) => (
            <TouchableOpacity key={tab} onPress={() => setSortBy(tab)} style={styles.tab} data-testid={`sort-${tab}`}>
              <Text style={[styles.tabText, sortBy === tab && styles.tabTextActive]}>
                {tab.charAt(0).toUpperCase() + tab.slice(1)}
              </Text>
              {sortBy === tab ? <View style={styles.tabUnderline} /> : null}
            </TouchableOpacity>
          ))}
        </View>

        {/* Category filters (only categories present here) */}
        {availableCats.length > 0 && (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.catRow}>
            {[{ id: '', name: 'All' }, ...availableCats].map((c) => {
              const active = (categoryFilter || '') === c.id;
              return (
                <TouchableOpacity
                  key={c.id || 'all'}
                  style={[styles.catChip, active && styles.catChipActive]}
                  onPress={() => setCategoryFilter(c.id || null)}
                  data-testid={`cat-filter-${c.id || 'all'}`}
                >
                  <Text style={[styles.catChipText, active && styles.catChipTextActive]}>{c.name}</Text>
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
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color={CORAL} />
        </View>
      </SafeAreaView>
    );
  }

  const canView = community && (!community.requires_code || community.has_access !== false);

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      {!canView ? (
        <>
          <View style={styles.header}>
            <TouchableOpacity onPress={() => router.back()} style={styles.backButton}>
              <Ionicons name="arrow-back" size={24} color={colors.text} />
            </TouchableOpacity>
            <Text style={styles.headerTitle} numberOfLines={1}>{community?.name || 'Community'}</Text>
            <View style={{ width: 32 }} />
          </View>
          {renderLockedView()}
        </>
      ) : (
        <ScrollView
          refreshControl={
            <RefreshControl
              refreshing={isRefreshing}
              onRefresh={() => { loadCommunity(); loadFeed(true); }}
              tintColor={CORAL}
            />
          }
          contentContainerStyle={styles.listContent}
        >
          {renderHeader()}
          {problems.length > 0 ? (
            problems.map((item) => (
              <ProblemCard
                key={item.id}
                problem={item}
                onPress={() => router.push(`/problem/${item.id}`)}
                onRelate={() => handleRelate(item.id, item.user_has_related)}
                hideCommunityTag
              />
            ))
          ) : (
            <View style={styles.emptyContainer}>
              <Ionicons name="chatbubble-ellipses-outline" size={48} color={colors.textMuted} />
              <Text style={styles.emptyTitle}>No frikts yet</Text>
              <Text style={styles.emptyText}>Be the first to share a friction!</Text>
            </View>
          )}
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  header: {
    flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 12,
    backgroundColor: colors.surface, borderBottomWidth: 1, borderBottomColor: colors.border,
  },
  backButton: { padding: 4 },
  headerTitle: { flex: 1, fontSize: 17, color: colors.text, textAlign: 'center', fontFamily: fonts.semibold },
  loadingContainer: { flex: 1, justifyContent: 'center', alignItems: 'center' },

  communityInfo: { alignItems: 'center', paddingVertical: 20, paddingHorizontal: 16 },
  communityIcon: {
    width: 56, height: 56, borderRadius: 28, backgroundColor: CORAL,
    justifyContent: 'center', alignItems: 'center', marginBottom: 10,
  },
  communityName: { fontSize: 26, color: colors.text, fontFamily: fonts.bold, marginTop: 10 },
  communitySlug: { fontSize: 13, color: colors.textMuted, marginTop: 2 },
  communityDescription: { fontSize: 15, color: colors.textSecondary, marginTop: 10, lineHeight: 21 },
  communityStats: { fontSize: 14, color: colors.textMuted, marginTop: 4, fontFamily: fonts.semibold },
  actionsRow: { flexDirection: 'row', gap: 10, marginTop: 16 },
  primaryBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 6,
    backgroundColor: CORAL, paddingVertical: 10, paddingHorizontal: 18, borderRadius: radius.md,
  },
  primaryBtnText: { color: '#fff', fontSize: 14, fontFamily: fonts.semibold },
  secondaryBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 6,
    borderWidth: 1.5, borderColor: CORAL, paddingVertical: 10, paddingHorizontal: 14, borderRadius: radius.md,
  },
  secondaryBtnText: { color: CORAL, fontSize: 14, fontFamily: fonts.semibold },

  cover: {
    height: 110, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start',
    paddingHorizontal: 16, paddingTop: 10,
  },
  roundBtn: { width: 40, height: 40, borderRadius: 20, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  manageBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: '#fff', paddingHorizontal: 14, paddingVertical: 9, borderRadius: 20 },
  manageBtnText: { fontSize: 14, color: colors.text, fontFamily: fonts.bold },
  headerBody: { paddingHorizontal: 16, marginTop: -40 },
  headerAvatar: { borderWidth: 4, borderColor: colors.background },
  outlineBtn: {
    flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6,
    paddingVertical: 11, borderRadius: 22, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface,
  },
  outlineBtnText: { fontSize: 14, color: colors.text, fontFamily: fonts.bold },
  composer: {
    flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 14, paddingLeft: 16, paddingRight: 6, paddingVertical: 6,
    backgroundColor: colors.surface, borderRadius: 22, borderWidth: 1, borderColor: colors.border,
  },
  composerText: { flex: 1, fontSize: 15, color: colors.textSecondary, fontFamily: fonts.semibold },
  composerPlus: { width: 44, height: 44, borderRadius: 14, backgroundColor: CORAL, alignItems: 'center', justifyContent: 'center' },
  tabsRow: { flexDirection: 'row', gap: 24, paddingHorizontal: 16, marginTop: 18, borderBottomWidth: 1, borderBottomColor: colors.border },
  tab: { paddingBottom: 10 },
  tabText: { fontSize: 15, color: colors.textMuted, fontFamily: fonts.semibold },
  tabTextActive: { color: colors.text, fontFamily: fonts.bold },
  tabUnderline: { position: 'absolute', left: 0, right: 0, bottom: -1, height: 3, borderRadius: 2, backgroundColor: CORAL },
  catRow: { gap: 8, paddingHorizontal: 16, paddingTop: 12 },
  catChip: { paddingHorizontal: 14, paddingVertical: 7, borderRadius: 16, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  catChipActive: { backgroundColor: '#1F1F1F', borderColor: '#1F1F1F' },
  catChipText: { fontSize: 13, color: colors.text, fontFamily: fonts.semibold },
  catChipTextActive: { color: '#fff' },
  boxNotice: {
    flexDirection: 'row', alignItems: 'center', gap: 8, marginHorizontal: 16, marginTop: 12,
    padding: 12, borderRadius: 12, backgroundColor: CORAL + '14',
  },
  boxNoticeText: { flex: 1, fontSize: 13, color: colors.text, lineHeight: 18 },
  sortPills: { flexDirection: 'row', paddingHorizontal: 16, paddingTop: 14, paddingBottom: 4, gap: 8 },
  pill: { paddingVertical: 8, paddingHorizontal: 16, borderRadius: 20, backgroundColor: colors.surface },
  pillActive: { backgroundColor: CORAL },
  pillText: { fontSize: 14, color: colors.textSecondary },
  pillTextActive: { color: '#fff' },

  listContent: { paddingBottom: 100 },
  emptyContainer: { alignItems: 'center', paddingVertical: 60 },
  emptyTitle: { fontSize: 17, color: colors.text, marginTop: 12 },
  emptyText: { fontSize: 14, color: colors.textSecondary, marginTop: 6, textAlign: 'center', paddingHorizontal: 32 },

  lockedWrap: { flex: 1, alignItems: 'center', paddingHorizontal: 32, paddingVertical: 60 },
  lockedTitle: { fontSize: 18, color: colors.text, marginTop: 14, textAlign: 'center', fontFamily: fonts.semibold },
  lockedSubtitle: { fontSize: 14, color: colors.textSecondary, marginTop: 6, textAlign: 'center' },
  codeInput: {
    marginTop: 24, width: '100%', backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border,
    borderRadius: 10, paddingVertical: 12, paddingHorizontal: 14, fontSize: 15, color: colors.text, textAlign: 'center',
  },
  unlockButton: {
    marginTop: 14, backgroundColor: CORAL, paddingVertical: 12, paddingHorizontal: 32, borderRadius: 10,
  },
  unlockButtonDisabled: { backgroundColor: colors.disabledBg },
  unlockButtonText: { color: '#fff', fontSize: 15, fontFamily: fonts.bold },
});
