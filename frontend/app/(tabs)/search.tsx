import React, { useState, useCallback, useEffect, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TextInput,
  FlatList,
  TouchableOpacity,
  ActivityIndicator,
  Keyboard,
  Image,
  ScrollView,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { colors, radius, fonts} from '@/src/theme/colors';
import { api } from '@/src/services/api';
import ProblemCard from '@/src/components/ProblemCard';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { LargeTitle } from '@/src/components/ui/ScreenHeader';
import SegmentedControl from '@/src/components/ui/SegmentedControl';
import { Group, Row, SectionHeader } from '@/src/components/ui/GroupedList';
import { EmptyState, SkeletonCards } from '@/src/components/ui/States';
import Avatar from '@/src/components/ui/Avatar';
import { showToast } from '@/src/services/toast';
import { useTranslation } from 'react-i18next';

const RECENTS_KEY = 'recent_searches';
const MAX_RECENTS = 6;

type SearchType = 'frikts' | 'users' | 'communities';

interface UserResult {
  id: string;
  displayName: string;
  avatarUrl?: string;
  bio?: string;
  posts_count: number;
}

interface CommunityResult {
  id: string;
  name: string;
  member_count: number;
  frikt_count: number;
  avatar_url?: string | null;
  is_member?: boolean;
  has_pending_request?: boolean;
}


export default function Search() {
  const { t } = useTranslation();
  const router = useRouter();
  const [query, setQuery] = useState('');
  const [searchType, setSearchType] = useState<SearchType>('frikts');
  const [friktsResults, setFriktsResults] = useState<any[]>([]);
  const [usersResults, setUsersResults] = useState<UserResult[]>([]);
  const [communitiesResults, setCommunitiesResults] = useState<CommunityResult[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [recents, setRecents] = useState<string[]>([]);

  useEffect(() => {
    AsyncStorage.getItem(RECENTS_KEY)
      .then((raw) => {
        const list = raw ? JSON.parse(raw) : [];
        if (Array.isArray(list)) setRecents(list.filter((x) => typeof x === 'string').slice(0, MAX_RECENTS));
      })
      .catch(() => {});
  }, []);

  const rememberSearch = (q: string) => {
    const term = q.trim();
    if (term.length < 2) return;
    setRecents((prev) => {
      const next = [term, ...prev.filter((x) => x.toLowerCase() !== term.toLowerCase())].slice(0, MAX_RECENTS);
      AsyncStorage.setItem(RECENTS_KEY, JSON.stringify(next)).catch(() => {});
      return next;
    });
  };

  const clearRecents = () => {
    setRecents([]);
    AsyncStorage.removeItem(RECENTS_KEY).catch(() => {});
  };

  // Load communities on mount (no search needed)
  useEffect(() => {
    if (searchType === 'communities') {
      loadCommunitiesSearch();
    }
  }, [searchType]);

  // Debounce search for frikts and users
  useEffect(() => {
    if (searchType === 'communities') return;
    if (debounceRef.current) clearTimeout(debounceRef.current);
    if (!query.trim()) return;
    debounceRef.current = setTimeout(() => {
      handleSearch();
    }, 300);
    return () => { if (debounceRef.current) clearTimeout(debounceRef.current); };
  }, [query, searchType]);

  const loadCommunitiesSearch = async (search?: string) => {
    setIsLoading(true);
    try {
      const data = await api.getCommunities(search || undefined);
      if (Array.isArray(data)) {
        setCommunitiesResults(data);
      } else {
        setCommunitiesResults([]);
      }
    } catch (error) {
      console.error('Error loading communities:', error);
      setCommunitiesResults([]);
      showToast(t('search.couldntSearchCheckYourConnection'), true);
    } finally {
      setIsLoading(false);
    }
  };

  const handleSearch = useCallback(async () => {
    if (searchType === 'communities') {
      await loadCommunitiesSearch(query.trim() || undefined);
      return;
    }
    if (!query.trim()) return;
    
    Keyboard.dismiss();
    setIsLoading(true);
    setHasSearched(true);
    
    try {
      if (searchType === 'frikts') {
        const data = await api.getProblems('new', undefined, query.trim());
        setFriktsResults(data);
      } else {
        const data = await api.searchUsers(query.trim());
        setUsersResults(data);
      }
      rememberSearch(query);
    } catch (error) {
      console.error('Error searching:', error);
      showToast(t('search.couldntSearchCheckYourConnection'), true);
    } finally {
      setIsLoading(false);
    }
  }, [query, searchType]);

  const handleSearchTypeChange = (type: SearchType) => {
    setSearchType(type);
    // Clear results when switching type
    if (type === 'frikts') {
      setUsersResults([]);
    } else if (type === 'users') {
      setFriktsResults([]);
    }
    // Re-search if there's a query and we've searched before
    if (type !== 'communities' && query.trim() && hasSearched) {
      setTimeout(() => {
        handleSearchWithType(type);
      }, 100);
    }
  };

  const handleSearchWithType = async (type: SearchType) => {
    if (type === 'communities') return;
    if (!query.trim()) return;
    
    setIsLoading(true);
    try {
      if (type === 'frikts') {
        const data = await api.getProblems('new', undefined, query.trim());
        setFriktsResults(data);
      } else {
        const data = await api.searchUsers(query.trim());
        setUsersResults(data);
      }
    } catch (error) {
      console.error('Error searching:', error);
      showToast(t('search.couldntSearchCheckYourConnection'), true);
    } finally {
      setIsLoading(false);
    }
  };

  const handleRelate = async (problemId: string, isRelated: boolean) => {
    // Optimistic update
    setFriktsResults(prev => prev.map(p => {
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
    } catch (error) {
      // Rollback
      setFriktsResults(prev => prev.map(p => {
        if (p.id === problemId) {
          return {
            ...p,
            user_has_related: isRelated,
            relates_count: isRelated ? p.relates_count : p.relates_count - 1,
          };
        }
        return p;
      }));
      showToast(t('search.couldntUpdateCheckYourConnection'), true);
    }
  };

  const renderUserRow = (item: UserResult) => (
    <TouchableOpacity
      key={item.id}
      style={styles.userRow}
      onPress={() => router.push(`/user/${item.id}`)}
      activeOpacity={0.6}
      accessibilityRole="button"
      accessibilityLabel={`${item.displayName}, ${t('counts.frikts', { count: item.posts_count })}`}
      data-testid={`user-card-${item.id}`}
    >
      <Avatar name={item.displayName} uri={item.avatarUrl} size={40} />
      <View style={styles.userInfo}>
        <Text style={styles.userName} numberOfLines={1}>{item.displayName}</Text>
        {item.bio ? (
          <Text style={styles.userBio} numberOfLines={2}>{item.bio}</Text>
        ) : null}
        <Text style={styles.userStats}>
          {t('counts.frikts', { count: item.posts_count })}
        </Text>
      </View>
      <Ionicons name="chevron-forward" size={15} color={colors.secondary} />
    </TouchableOpacity>
  );

  const showStart = !query.trim() && searchType !== 'communities';

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <LargeTitle title={t('common.search')} />

      <View style={styles.searchContainer}>
        <View style={styles.searchBox}>
          <Ionicons name="search" size={18} color={colors.secondary} />
          <TextInput
            style={styles.searchInput}
            placeholder={searchType === 'communities' ? t('search.searchCommunities') : searchType === 'frikts' ? t('search.searchFrikts') : t('search.searchPeople')}
            placeholderTextColor={colors.secondary}
            value={query}
            onChangeText={(text) => {
              setQuery(text);
              if (searchType === 'communities') {
                loadCommunitiesSearch(text.trim() || undefined);
              }
            }}
            onSubmitEditing={handleSearch}
            returnKeyType="search"
            autoComplete="off"
            autoCorrect={false}
            textContentType="none"
            accessibilityLabel={t('common.search')}
            data-testid="search-input"
          />
          {query.length > 0 && (
            <TouchableOpacity
              onPress={() => { setQuery(''); if (searchType === 'communities') loadCommunitiesSearch(); }}
              activeOpacity={0.7}
              hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
              accessibilityRole="button"
              accessibilityLabel={t('search.clearSearch')}
            >
              <Ionicons name="close-circle" size={18} color={colors.secondary} />
            </TouchableOpacity>
          )}
        </View>
      </View>

      {searchType !== 'communities' ? (
        <SegmentedControl
          options={[
            { value: 'frikts', label: t('search.frikts') },
            { value: 'users', label: t('search.people') },
          ]}
          value={searchType}
          onChange={(v) => v && handleSearchTypeChange(v as SearchType)}
          style={styles.segmented}
          testIDPrefix="search-tab"
        />
      ) : null}

      {showStart ? (
        <ScrollView contentContainerStyle={styles.listContent} keyboardShouldPersistTaps="handled">
          {recents.length > 0 ? (
            <>
              <View style={styles.recentHeader}>
                <SectionHeader title={t('search.recentSearches')} style={{ marginTop: 0, marginBottom: 0 }} />
                <TouchableOpacity onPress={clearRecents} hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }} accessibilityRole="button">
                  <Text style={styles.clearText}>{t('search.clear')}</Text>
                </TouchableOpacity>
              </View>
              <Group>
                {recents.map((q) => (
                  <Row key={q} title={q} chevron={false} onPress={() => setQuery(q)} />
                ))}
              </Group>
            </>
          ) : searchType === 'frikts' ? (
            <EmptyState title={t('search.searchFrikts')} message={t('search.findFrictionsOthersHaveShared')} />
          ) : (
            <EmptyState title={t('search.findPeople')} message={t('search.searchByName')} />
          )}
        </ScrollView>
      ) : isLoading ? (
        searchType === 'frikts' ? (
          <SkeletonCards count={3} />
        ) : (
          <View style={styles.loadingContainer}>
            <ActivityIndicator size="large" color={colors.coral} />
          </View>
        )
      ) : searchType === 'frikts' ? (
        <FlatList
          data={friktsResults}
          keyExtractor={(item) => item.id}
          renderItem={({ item }) => (
            <ProblemCard
              problem={item}
              onPress={() => router.push(`/problem/${item.id}`)}
              onRelate={() => handleRelate(item.id, item.user_has_related)}
            />
          )}
          ListEmptyComponent={
            hasSearched ? <EmptyState title={t('search.noFriktsFound')} message={t('search.tryDifferentKeywords')} /> : null
          }
          contentContainerStyle={styles.listContent}
          keyboardShouldPersistTaps="handled"
        />
      ) : searchType === 'users' ? (
        <ScrollView contentContainerStyle={styles.listContent} keyboardShouldPersistTaps="handled">
          {usersResults.length > 0 ? (
            <Group style={{ marginTop: 4 }}>{usersResults.map(renderUserRow)}</Group>
          ) : hasSearched ? (
            <EmptyState title={t('search.noPeopleFound')} message={t('search.tryADifferentName')} />
          ) : null}
        </ScrollView>
      ) : (
        <FlatList
          data={communitiesResults}
          keyExtractor={(item) => item.id}
          renderItem={({ item }) => (
            <TouchableOpacity
              style={styles.communityCard}
              onPress={() => router.push(`/community/${item.id}`)}
              activeOpacity={0.7}
              data-testid={`community-card-${item.id}`}
            >
              <View style={styles.communityIcon}>
                {item.avatar_url ? (
                  <Image source={{ uri: item.avatar_url }} style={{ width: 44, height: 44, borderRadius: 22 }} />
                ) : (
                  <Ionicons name="people" size={22} color={colors.onButton} />
                )}
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.communityName}>{item.name}</Text>
                <Text style={styles.communityStats}>
                  {t('counts.members', { count: item.member_count })} · {t('counts.friktsLower', { count: item.frikt_count })}
                </Text>
              </View>
              <Ionicons name="chevron-forward" size={15} color={colors.secondary} />
            </TouchableOpacity>
          )}
          ListEmptyComponent={() => (
            <EmptyState
              title={t('search.noCommunitiesFound')}
              message={t('search.tryADifferentSearchOr')}
              actionTitle={t('search.requestACommunity')}
              onAction={() => router.push('/request-community')}
            />
          )}
          contentContainerStyle={styles.listContent}
        />
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.bg,
  },
  searchContainer: {
    paddingHorizontal: 16,
    paddingBottom: 12,
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.fill,
    borderRadius: 22,
    minHeight: 44,
    paddingHorizontal: 14,
    gap: 8,
  },
  searchInput: {
    flex: 1,
    fontSize: 17,
    color: colors.label,
    paddingVertical: 10,
  },
  segmented: {
    marginHorizontal: 16,
    marginBottom: 4,
  },
  recentHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingRight: 20,
    marginTop: 18,
    marginBottom: 8,
  },
  clearText: {
    fontSize: 15,
    fontWeight: '600',
    color: colors.accentText,
  },
  loadingContainer: {
    paddingTop: 60,
    alignItems: 'center',
  },
  listContent: {
    paddingBottom: 110,
  },
  userRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 12,
    minHeight: 64,
  },
  userInfo: {
    flex: 1,
  },
  userName: {
    fontSize: 17,
    lineHeight: 22,
    fontWeight: '600',
    color: colors.label,
  },
  userBio: {
    fontSize: 15,
    lineHeight: 20,
    color: colors.secondary,
    marginTop: 1,
  },
  userStats: {
    fontSize: 13,
    lineHeight: 18,
    color: colors.secondary,
    marginTop: 2,
  },
  communityCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: colors.card,
    borderRadius: 28,
    padding: 16,
    marginHorizontal: 16,
    marginTop: 12,
  },
  communityIcon: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.button,
    alignItems: 'center',
    justifyContent: 'center',
  },
  communityName: {
    fontSize: 17,
    fontWeight: '600',
    color: colors.label,
  },
  communityStats: {
    fontSize: 13,
    color: colors.secondary,
    marginTop: 2,
  },
});
