import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  RefreshControl,
  ActivityIndicator,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { colors, fonts} from '@/src/theme/colors';
import { api } from '@/src/services/api';
import ProblemCard from '@/src/components/ProblemCard';
import { useAuth } from '@/src/context/AuthContext';
import ScreenHeader from '@/src/components/ui/ScreenHeader';
import { GlassTextButton } from '@/src/components/ui/Glass';
import { EmptyState, ErrorState, SkeletonCards } from '@/src/components/ui/States';
import { showToast } from '@/src/services/toast';
import { useTranslation } from 'react-i18next';
import { categoryName } from '@/src/components/ui/CategoryChip';


export default function CategoryProblems() {
  const { t } = useTranslation();
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { user } = useAuth();
  
  const [category, setCategory] = useState<any>(null);
  const [problems, setProblems] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isFollowing, setIsFollowing] = useState(false);
  const [hasError, setHasError] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);

  const loadData = async (refresh = false) => {
    if (!id) return;
    
    if (refresh) setIsRefreshing(true);
    else setIsLoading(true);
    setHasError(false);

    try {
      const [categoriesData, problemsData] = await Promise.all([
        api.getCategories(),
        api.getProblems('new', id),
      ]);
      
      const cat = categoriesData.find((c: any) => c.id === id);
      setCategory(cat);
      setProblems(problemsData);
      setHasMore(Array.isArray(problemsData) && problemsData.length >= 50);
      setIsFollowing(user?.followed_categories?.includes(id) || false);
    } catch (error) {
      console.error('Error loading category:', error);
      if (refresh) showToast(t('categories.detail.couldntRefreshCheckYourConnection'), true);
      else setHasError(true);
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [id]);

  // More frikts at the end of the list (the server sends 50 at a time)
  const loadMore = async () => {
    if (!id || isLoadingMore || isLoading || isRefreshing || !hasMore || problems.length === 0) return;
    setIsLoadingMore(true);
    try {
      const page = await api.getProblems('new', id, undefined, problems.length);
      setProblems((prev) => {
        const seen = new Set(prev.map((p) => p.id));
        return [...prev, ...(Array.isArray(page) ? page.filter((p: any) => !seen.has(p.id)) : [])];
      });
      setHasMore(Array.isArray(page) && page.length >= 50);
    } catch (error) {
      console.error('Error loading more:', error);
    } finally {
      setIsLoadingMore(false);
    }
  };

  const handleFollow = async () => {
    if (!id) return;
    
    // Optimistic update
    const wasFollowing = isFollowing;
    setIsFollowing(!wasFollowing);

    try {
      if (wasFollowing) {
        await api.unfollowCategory(id);
        showToast(t('categories.detail.unfollowedName', { name: categoryName(id, category?.name) }));
      } else {
        await api.followCategory(id);
        showToast(t('categories.detail.followingName', { name: categoryName(id, category?.name) }));
      }
    } catch (error) {
      setIsFollowing(wasFollowing);
      showToast(t('categories.detail.couldntUpdateCheckYourConnection'), true);
    }
  };

  const handleRelate = async (problemId: string, isRelated: boolean) => {
    // Optimistic update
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
    } catch (error) {
      // Rollback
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
      showToast(t('categories.detail.couldntUpdateCheckYourConnection'), true);
    }
  };

  if (isLoading || !category) {
    return (
      <SafeAreaView style={styles.container} edges={['top']}>
        <ScreenHeader title={category?.name || t('categories.detail.category')} />
        {isLoading ? (
          <SkeletonCards count={3} />
        ) : hasError ? (
          <ErrorState title={t('categories.detail.couldntLoadThisCategory')} onRetry={() => loadData()} />
        ) : (
          <EmptyState
            title={t('categories.detail.categoryNotFound')}
            message={t('categories.detail.itMayHaveBeenRenamed')}
          />
        )}
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <ScreenHeader
        title={category.name}
        right={<GlassTextButton title={isFollowing ? t('categories.detail.following') : t('categories.detail.follow')} onPress={handleFollow} testID="category-follow" />}
      />

      <FlatList
        data={problems}
        keyExtractor={(item) => item.id}
        renderItem={({ item }) => (
          <ProblemCard
            problem={item}
            onPress={() => router.push(`/problem/${item.id}`)}
            onRelate={() => handleRelate(item.id, item.user_has_related)}
          />
        )}
        contentContainerStyle={styles.listContent}
        onEndReached={loadMore}
        onEndReachedThreshold={0.6}
        ListFooterComponent={isLoadingMore ? <ActivityIndicator style={{ paddingVertical: 24 }} color={colors.coral} /> : null}
        refreshControl={
          <RefreshControl
            refreshing={isRefreshing}
            onRefresh={() => loadData(true)}
            tintColor={colors.coral}
          />
        }
        ListEmptyComponent={
          <EmptyState
            title={t('categories.detail.noFriktsYet')}
            message={t('categories.detail.beTheFirstIn', { name: categoryName(id, category?.name) })}
            actionTitle={t('common.dropAFrikt')}
            onAction={() => router.push('/new-frikt')}
          />
        }
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  listContent: {
    paddingBottom: 40,
  },
});
