import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  RefreshControl,
  ActivityIndicator,
  TextInput,
  ScrollView,
  Image,
  AppState,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { colors, fonts } from '@/src/theme/colors';
import { api } from '@/src/services/api';
import { maybeAskForPush } from '@/src/services/notifications';
import { takePendingLink } from '@/src/services/pendingLink';
import { setHomeReady } from '@/src/services/notificationRoute';
import { useAuth } from '@/src/context/AuthContext';
import { useRelateHint } from '@/src/hooks/useRelateHint';
import { requireRealAccount } from '@/src/services/browse';
import ProblemCard from '@/src/components/ProblemCard';
import CommunityAvatar from '@/src/components/CommunityAvatar';
import MissionBanner from '@/src/components/MissionBanner';
import WordMark from '@/src/components/ui/WordMark';
import { GlassButton, GlassTextButton } from '@/src/components/ui/Glass';
import SegmentedControl from '@/src/components/ui/SegmentedControl';
import Button from '@/src/components/ui/Button';
import { Group, SectionHeader } from '@/src/components/ui/GroupedList';
import { EmptyState, SkeletonCards } from '@/src/components/ui/States';
import { tapHaptic } from '@/src/services/haptics';
import { showToast } from '@/src/services/toast';
import { syncWidgetCommunities } from '@/src/services/widgetSync';
import { space } from '@/src/theme/tokens';
import { useBadges } from '@/src/contexts/BadgeContext';
import { useNotifications } from '@/src/contexts/NotificationContext';
import { useTranslation } from 'react-i18next';
import { visibilityKey } from '@/src/i18n/labels';

type FeedType = 'foryou' | 'trending' | 'new';

const PAGE_SIZE = 50; // what the server sends per page
// Coming back to the feed after this long refreshes it, so it never shows yesterday's list
const REFRESH_AFTER_MS = 5 * 60 * 1000;
type ViewMode = 'global' | 'comm';


// Extract slug from "frikt.com/<slug>" or similar input. Returns null if invalid.
const extractSlug = (raw: string): string | null => {
  let s = (raw || '').trim();
  if (!s) return null;
  // Strip protocol
  s = s.replace(/^https?:\/\//i, '');
  // Strip www.
  s = s.replace(/^www\./i, '');
  // Strip host + leading slash
  s = s.replace(/^frikt\.com\/?/i, '');
  // Strip any trailing path/query
  s = s.split(/[/?#]/)[0];
  s = s.toLowerCase().trim();
  // Validate against slug rules
  if (!/^[a-z0-9-]{3,40}$/.test(s)) return null;
  return s;
};

export default function Home() {
  const { t } = useTranslation();
  const router = useRouter();
  const { user } = useAuth();
  const [viewMode, setViewMode] = useState<ViewMode>('global');
  const { view: viewParam } = useLocalSearchParams<{ view?: string }>();
  // A link opened before having an account (community, frikt, claim) or a notification
  // tapped while the app was closed: open it now that Home is on screen
  useEffect(() => {
    setHomeReady(true);
    takePendingLink().then((path) => {
      if (path) setTimeout(() => router.push(path as any), 300);
    });
    return () => setHomeReady(false);
  }, []);
  useEffect(() => {
    if (viewParam === 'comm' || viewParam === 'global') {
      setViewMode(viewParam);
      router.setParams({ view: undefined } as any);
    }
  }, [viewParam]);
  const [feed, setFeed] = useState<FeedType>('new');
  // The server picks the layout: a single "Top" list while the feed is quiet, For You /
  // Trending / New once enough people are posting. null = not known yet.
  const [homeMode, setHomeMode] = useState<'top' | 'new' | null>(null);
  const [problems, setProblems] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [hasError, setHasError] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const lastLoadedAt = useRef(0);
  const hasTrackedVisit = useRef(false);
  const { hintProblemId, dismissRelateHint } = useRelateHint(problems, user?.id);

  // Comm state
  const [myCommunities, setMyCommunities] = useState<any[]>([]);
  const [exploreCommunities, setExploreCommunities] = useState<any[]>([]);
  const [exploreSearch, setExploreSearch] = useState('');
  const [commLoaded, setCommLoaded] = useState(false);
  const [linkInput, setLinkInput] = useState('');
  const [isOpeningLink, setIsOpeningLink] = useState(false);

  const { unreadCount, refreshCount } = useNotifications();

  let trackVisit: (() => Promise<any[]>) | undefined;
  try {
    const badgeContext = useBadges();
    trackVisit = badgeContext.trackVisit;
  } catch (e) {}

  const loadCommData = useCallback(async () => {
    try {
      const [mine, explore] = await Promise.all([
        api.getCommunitiesMine().catch(() => []),
        api.getCommunitiesExplore(undefined, 30, 0).catch(() => []),
      ]);
      setMyCommunities(Array.isArray(mine) ? mine : []);
      syncWidgetCommunities(Array.isArray(mine) ? mine : []);
      setExploreCommunities(Array.isArray(explore) ? explore : []);
    } finally {
      setCommLoaded(true);
    }
  }, []);

  const loadExploreSearch = useCallback(async (query: string) => {
    try {
      const data = await api.getCommunitiesExplore(query || undefined, 30, 0);
      setExploreCommunities(Array.isArray(data) ? data : []);
    } catch (e) {
      // keep existing list
    }
  }, []);

  const loadProblems = useCallback(async (refresh = false) => {
    if (refresh) setIsRefreshing(true);
    else setIsLoading(true);
    setHasError(false);

    try {
      let list: any[];
      if (feed === 'new') {
        const data = await api.getHomeFeed();
        setHomeMode(data.mode === 'top' ? 'top' : 'new');
        list = Array.isArray(data.problems) ? data.problems : [];
      } else {
        const data = await api.getProblems(feed);
        list = Array.isArray(data) ? data : [];
      }
      setProblems(list);
      setHasMore(list.length >= PAGE_SIZE);
      lastLoadedAt.current = Date.now();
    } catch (error) {
      console.error('Error loading Frikts:', error);
      setHasError(true);
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, [feed]);

  // Load communities every time Home comes back into view, so a community just created,
  // joined or removed shows up without restarting the app
  useFocusEffect(
    useCallback(() => {
      loadCommData();
    }, [loadCommData])
  );

  // More frikts when the person reaches the end of the list (the server sends 50 at a time)
  const loadMore = useCallback(async () => {
    if (isLoadingMore || isLoading || isRefreshing || !hasMore || problems.length === 0) return;
    setIsLoadingMore(true);
    try {
      let page: any[];
      if (feed === 'new') {
        const data = await api.getHomeFeed(PAGE_SIZE, problems.length);
        page = Array.isArray(data.problems) ? data.problems : [];
      } else {
        const data = await api.getProblems(feed, undefined, undefined, problems.length);
        page = Array.isArray(data) ? data : [];
      }
      setProblems((prev) => {
        const seen = new Set(prev.map((p) => p.id));
        return [...prev, ...page.filter((p) => !seen.has(p.id))];
      });
      setHasMore(page.length >= PAGE_SIZE);
    } catch (error) {
      // Keep what is on screen: reaching the end again tries once more
      console.error('Error loading more Frikts:', error);
    } finally {
      setIsLoadingMore(false);
    }
  }, [feed, problems.length, hasMore, isLoading, isLoadingMore, isRefreshing]);

  // Back in the app (or back on this screen) after a while: refresh the list
  const refreshIfStale = useCallback(() => {
    if (viewMode !== 'global' || isLoading || isRefreshing) return;
    if (lastLoadedAt.current > 0 && Date.now() - lastLoadedAt.current > REFRESH_AFTER_MS) loadProblems(true);
  }, [viewMode, isLoading, isRefreshing, loadProblems]);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') refreshIfStale();
    });
    return () => sub.remove();
  }, [refreshIfStale]);

  useFocusEffect(
    useCallback(() => {
      refreshIfStale();
    }, [refreshIfStale])
  );

  // Load problems for Global feed when tab is active
  useEffect(() => {
    if (viewMode !== 'global') return;
    loadProblems();
    refreshCount();
    if (!hasTrackedVisit.current && trackVisit) {
      hasTrackedVisit.current = true;
      trackVisit();
    }
  }, [feed, viewMode, loadProblems, refreshCount, trackVisit]);

  // Debounced explore search
  useEffect(() => {
    if (viewMode !== 'comm') return;
    const t = setTimeout(() => {
      loadExploreSearch(exploreSearch.trim());
    }, 350);
    return () => clearTimeout(t);
  }, [exploreSearch, viewMode, loadExploreSearch]);

  const joinFromExplore = async (c: any) => {
    try {
      await api.accessCommunity(c.id);
      showToast(t('home.joinedName', { name: c.name }));
      await loadCommData();
      maybeAskForPush('join');
    } catch (e: any) {
      showToast(e.response?.data?.detail || t('home.couldNotJoin'), true);
    }
  };

  // Join with an access code (e.g. "3182" printed on a poster). Returns true if it was handled.
  const tryJoinWithCode = async (code: string): Promise<boolean> => {
    try {
      const res = await api.joinCommunity(code);
      setLinkInput('');
      await loadCommData();
      if (res?.community?.id) router.push(`/community/${res.community.id}`);
      return true;
    } catch (e: any) {
      if (e.response?.status === 400) {
        // Already in that community
        setLinkInput('');
        showToast(e.response?.data?.detail || t('home.youreAlreadyInThisCommunity'));
        await loadCommData();
        return true;
      }
      return false;
    }
  };

  const handleOpenLinkOrCode = async () => {
    const raw = linkInput.trim();
    if (!raw) return;
    const looksLikeLink = /frikt\.com|\//i.test(raw);
    const slug = extractSlug(raw);
    setIsOpeningLink(true);
    try {
      if (slug) {
        try {
          const data = await api.getCommunityBySlug(slug);
          if (data?.id) {
            setLinkInput('');
            // A private community's link with the code included (…?k=…)
            const key = raw.match(/[?&]k=([A-Za-z0-9_-]+)/)?.[1];
            if (key && !data.has_access) {
              await api.accessCommunity(data.id, undefined, key).catch(() => {});
            }
            // Private communities without access show their own code screen
            // (a TextInput, so it works on Android too; Alert.prompt is iOS-only).
            router.push(`/community/${data.id}`);
            return;
          }
        } catch (e: any) {
          if (e.response?.status !== 404) throw e;
        }
      }
      // Not a community link: it may be an access code (older communities share codes)
      if (!looksLikeLink && (await tryJoinWithCode(raw))) return;
      showToast(looksLikeLink ? t('home.communityNotFound') : t('home.noCommunityFoundWithThat'), true);
    } catch (e: any) {
      showToast(e.response?.data?.detail || t('home.couldNotOpenCommunity'), true);
    } finally {
      setIsOpeningLink(false);
    }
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
      showToast(error.response?.data?.detail || t('home.failedToUpdate'), true);
    }
  };

  const renderToggle = () => (
    <SegmentedControl
      options={[{ value: 'global', label: t('home.global') }, { value: 'comm', label: t('home.communities') }]}
      value={viewMode}
      onChange={(v) => {
        if (v) setViewMode(v as ViewMode);
      }}
      style={styles.toggle}
      testIDPrefix="view"
    />
  );

  const FEEDS: { value: FeedType; label: string }[] = [
    { value: 'foryou', label: t('home.forYou') },
    { value: 'trending', label: t('home.trending') },
    { value: 'new', label: t('home.new') },
  ];

  const renderGlobalHeader = () => (
    <View>
      {renderToggle()}
      <MissionBanner />
      {homeMode === 'top' ? (
        <Text style={styles.topTitle} accessibilityRole="header">{t('home.top')}</Text>
      ) : homeMode === 'new' ? (
        <View style={styles.feedTabs} accessibilityRole="tablist">
          {FEEDS.map((f) => {
            const on = feed === f.value;
            return (
              <TouchableOpacity
                key={f.value}
                style={[styles.feedTab, on && styles.feedTabOn]}
                onPress={() => setFeed(f.value)}
                accessibilityRole="tab"
                accessibilityState={{ selected: on }}
                hitSlop={{ top: 4, bottom: 4 }}
              >
                <Text style={[styles.feedTabText, on && styles.feedTabTextOn]}>{f.label}</Text>
              </TouchableOpacity>
            );
          })}
        </View>
      ) : null}
      {isLoading ? <SkeletonCards /> : null}
    </View>
  );

  const renderCommView = () => (
    <ScrollView
      contentContainerStyle={styles.commScroll}
      keyboardShouldPersistTaps="handled"
      refreshControl={
        <RefreshControl
          refreshing={isRefreshing}
          onRefresh={async () => {
            setIsRefreshing(true);
            await loadCommData();
            await loadExploreSearch(exploreSearch.trim());
            setIsRefreshing(false);
          }}
          tintColor={colors.coral}
        />
      }
    >
      {renderToggle()}

      <Button
        title={t('home.createACommunity')}
        icon="add"
        onPress={() => { if (requireRealAccount(user, router, t('services.actionCreateCommunity'))) router.push('/community-create'); }}
        style={styles.createBtn}
        testID="comm-create-btn"
      />

      <SectionHeader title={t('home.joinWithALinkOr')} />
      <View style={styles.inputRow} testID="comm-link-section">
        <View style={styles.inputCapsule}>
          <Ionicons name="link-outline" size={18} color={colors.secondary} />
          <TextInput
            style={styles.input}
            placeholder={t('home.friktComOrAccessCode')}
            placeholderTextColor={colors.secondary}
            value={linkInput}
            onChangeText={setLinkInput}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="url"
            returnKeyType="go"
            onSubmitEditing={handleOpenLinkOrCode}
            accessibilityLabel={t('home.communityLinkOrAccessCode')}
            testID="comm-link-input"
          />
        </View>
        <Button
          title={t('home.join')}
          variant="secondary"
          size="medium"
          onPress={handleOpenLinkOrCode}
          disabled={!linkInput.trim()}
          loading={isOpeningLink}
          testID="comm-link-open"
        />
      </View>

      <SectionHeader title={t('home.yourCommunities')} />
      {!commLoaded ? (
        <SkeletonCards count={1} />
      ) : myCommunities.length === 0 ? (
        <Text style={styles.note}>{t('home.youreNotInAnyCommunity')}</Text>
      ) : (
        <Group>
          {myCommunities.map((c: any) => (
            <TouchableOpacity
              key={c.id}
              style={styles.commRow}
              onPress={() => router.push(`/community/${c.id}`)}
              accessibilityRole="button"
              accessibilityLabel={c.is_owner ? t('home.nameYouRunIt', { name: c.name }) : c.name}
              testID={`my-community-${c.id}`}
            >
              <CommunityAvatar name={c.name} avatarUrl={c.avatar_url} size={40} />
              <View style={styles.commInfo}>
                <Text style={styles.commName} numberOfLines={1}>{c.name}</Text>
                <Text style={styles.commMeta} numberOfLines={1}>
                  {[
                    c.is_owner ? t('home.youRun') : null,
                    t('counts.members', { count: c.member_count }),
                    t(visibilityKey(c.visibility)),
                    c.read_mode === 'owner' ? t('home.suggestionBox') : null,
                  ].filter(Boolean).join(' · ')}
                </Text>
              </View>
              <Ionicons name="chevron-forward" size={15} color={colors.secondary} />
            </TouchableOpacity>
          ))}
        </Group>
      )}

      <SectionHeader title={t('home.explore')} />
      <View style={[styles.inputCapsule, { marginHorizontal: 16, marginBottom: 12 }]}>
        <Ionicons name="search" size={18} color={colors.secondary} />
        <TextInput
          style={styles.input}
          placeholder={t('home.searchPublicCommunities')}
          placeholderTextColor={colors.secondary}
          value={exploreSearch}
          onChangeText={setExploreSearch}
          autoCapitalize="none"
          autoCorrect={false}
          accessibilityLabel={t('home.searchPublicCommunities')}
          testID="explore-search-input"
        />
        {exploreSearch.length > 0 && (
          <TouchableOpacity onPress={() => setExploreSearch('')} accessibilityLabel={t('home.clearSearch')} hitSlop={10}>
            <Ionicons name="close-circle" size={18} color={colors.secondary} />
          </TouchableOpacity>
        )}
      </View>
      {!commLoaded ? (
        <SkeletonCards count={1} />
      ) : exploreCommunities.length === 0 ? (
        <Text style={styles.note}>
          {exploreSearch.trim() ? t('home.noCommunitiesMatchYourSearch') : t('home.noPublicCommunitiesYetCreate')}
        </Text>
      ) : (
        <Group>
          {exploreCommunities.map((c: any) => {
            const joined = c.has_access || myCommunities.some((m: any) => m.id === c.id);
            return (
              <TouchableOpacity
                key={c.id}
                style={styles.commRow}
                onPress={() => router.push(`/community/${c.id}`)}
                accessibilityRole="button"
                accessibilityLabel={c.name}
                testID={`explore-community-${c.id}`}
              >
                <CommunityAvatar name={c.name} avatarUrl={c.avatar_url} size={40} />
                <View style={styles.commInfo}>
                  <Text style={styles.commName} numberOfLines={1}>{c.name}</Text>
                  <Text style={styles.commMeta} numberOfLines={1}>
                    {[t('counts.members', { count: c.member_count }), c.language ? String(c.language).toUpperCase() : null].filter(Boolean).join(' · ')}
                  </Text>
                </View>
                {joined ? (
                  <View style={styles.joinedPill}>
                    <Ionicons name="checkmark" size={15} color={colors.label} />
                    <Text style={styles.joinedText}>{t('home.joined')}</Text>
                  </View>
                ) : (
                  <TouchableOpacity
                    style={styles.joinPill}
                    onPress={() => {
                      tapHaptic();
                      joinFromExplore(c);
                    }}
                    accessibilityRole="button"
                    accessibilityLabel={t('home.joinName', { name: c.name })}
                    testID={`explore-join-${c.id}`}
                  >
                    <Text style={styles.joinPillText}>{t('home.join')}</Text>
                  </TouchableOpacity>
                )}
              </TouchableOpacity>
            );
          })}
        </Group>
      )}
    </ScrollView>
  );

  const renderEmpty = () => {
    if (isLoading) return null;
    if (hasError) {
      return (
        <EmptyState
          title={t('home.couldntLoadFrikts')}
          message={t('home.checkYourConnectionAndTry')}
          actionTitle={t('common.tryAgain')}
          onAction={() => loadProblems()}
        />
      );
    }
    return (
      <EmptyState
        title={t('home.noFriktsYet')}
        message={t('home.beTheFirstToShare')}
        actionTitle={t('common.dropAFrikt')}
        onAction={() => router.push('/new-frikt')}
      />
    );
  };

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <View style={styles.header}>
        <WordMark size={34} />
        {user ? (
          <GlassButton
            icon="notifications-outline"
            label={t('home.notifications')}
            badge={unreadCount}
            onPress={() => router.push('/notifications')}
            testID="home-bell"
          />
        ) : (
          <GlassTextButton
            title={t('common.signIn')}
            primary
            onPress={() => router.push('/(auth)/login')}
            testID="home-sign-in"
          />
        )}
      </View>

      {viewMode === 'comm' ? (
        renderCommView()
      ) : (
        <FlatList
          data={isLoading ? [] : problems}
          keyExtractor={(item) => item.id}
          renderItem={({ item }) => (
            <ProblemCard
              problem={item}
              onPress={() => router.push(`/problem/${item.id}`)}
              onRelate={() => handleRelate(item.id, item.user_has_related)}
              showRelateHint={item.id === hintProblemId}
              onRelateHintDone={dismissRelateHint}
            />
          )}
          extraData={hintProblemId}
          onEndReached={loadMore}
          onEndReachedThreshold={0.6}
          ListFooterComponent={isLoadingMore ? <ActivityIndicator style={styles.moreSpinner} color={colors.coral} /> : null}
          ListHeaderComponent={renderGlobalHeader}
          ListEmptyComponent={renderEmpty}
          refreshControl={
            <RefreshControl
              refreshing={isRefreshing}
              onRefresh={() => loadProblems(true)}
              tintColor={colors.coral}
            />
          }
          contentContainerStyle={styles.listContent}
        />
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingTop: 6,
    paddingBottom: 10,
  },
  toggle: { marginHorizontal: 16 },
  moreSpinner: { paddingVertical: 24 },
  topTitle: { fontSize: 22, lineHeight: 28, fontWeight: '700', color: colors.label, marginHorizontal: 20, marginTop: 20, marginBottom: 4 },
  feedTabs: { flexDirection: 'row', gap: 8, paddingHorizontal: 16, marginTop: 18, marginBottom: 2 },
  feedTab: { minHeight: 36, paddingHorizontal: 14, borderRadius: 18, justifyContent: 'center' },
  feedTabOn: { backgroundColor: colors.fill },
  feedTabText: { fontSize: 15, color: colors.secondary },
  feedTabTextOn: { color: colors.label, fontWeight: '600' },
  listContent: { paddingBottom: space.tabBarClearance, flexGrow: 1 },
  commScroll: { paddingBottom: space.tabBarClearance },
  createBtn: { marginHorizontal: 16, marginTop: 16 },
  inputRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginHorizontal: 16 },
  inputCapsule: {
    flex: 1,
    minHeight: 44,
    borderRadius: 22,
    backgroundColor: colors.fill,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
  },
  input: { flex: 1, fontSize: 17, color: colors.label, paddingVertical: 10 },
  note: { fontSize: 15, lineHeight: 20, color: colors.secondary, marginHorizontal: 20 },
  commRow: { minHeight: 64, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 10 },
  commInfo: { flex: 1 },
  commName: { fontSize: 17, lineHeight: 22, fontWeight: '600', color: colors.label },
  commMeta: { fontSize: 13, lineHeight: 18, color: colors.secondary, marginTop: 2 },
  joinPill: { minHeight: 36, paddingHorizontal: 16, borderRadius: 18, backgroundColor: colors.tint, justifyContent: 'center' },
  joinPillText: { fontSize: 15, fontWeight: '600', color: colors.accentText },
  joinedPill: { minHeight: 36, paddingHorizontal: 12, borderRadius: 18, backgroundColor: colors.fill, flexDirection: 'row', alignItems: 'center', gap: 4 },
  joinedText: { fontSize: 15, color: colors.label },
});
