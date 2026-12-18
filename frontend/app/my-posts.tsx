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
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { colors, fonts} from '@/src/theme/colors';
import { api } from '@/src/services/api';
import ProblemCard from '@/src/components/ProblemCard';
import ScreenHeader from '@/src/components/ui/ScreenHeader';
import { EmptyState, ErrorState, SkeletonCards } from '@/src/components/ui/States';
import { showToast } from '@/src/services/toast';
import { useTranslation } from 'react-i18next';

export default function MyPosts() {
  const { t } = useTranslation();
  const router = useRouter();
  const [problems, setProblems] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [hasError, setHasError] = useState(false);

  const loadMyPosts = async (refresh = false) => {
    if (refresh) setIsRefreshing(true);
    else setIsLoading(true);
    setHasError(false);

    try {
      const data = await api.getMyPosts();
      setProblems(data);
    } catch (error) {
      console.error('Error loading posts:', error);
      if (refresh) showToast(t('profile.posts.couldntRefreshCheckYourConnection'), true);
      else setHasError(true);
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  };

  useEffect(() => {
    loadMyPosts();
  }, []);

  const handleRelate = async (problemId: string, isRelated: boolean) => {
    try {
      if (isRelated) {
        await api.unrelateToProblem(problemId);
      } else {
        await api.relateToProblem(problemId);
      }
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
    } catch (error) {
      console.error('Error toggling relate:', error);
    }
  };

  if (isLoading) {
    return (
      <SafeAreaView style={styles.container} edges={['top']}>
        <ScreenHeader title={t('profile.posts.myFrikts')} />
        <SkeletonCards count={3} />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <ScreenHeader title={t('profile.posts.myFrikts')} />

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
        refreshControl={
          <RefreshControl
            refreshing={isRefreshing}
            onRefresh={() => loadMyPosts(true)}
            tintColor={colors.coral}
          />
        }
        ListEmptyComponent={
          hasError ? (
            <ErrorState title={t('profile.posts.couldntLoadYourFrikts')} onRetry={() => loadMyPosts()} />
          ) : (
            <EmptyState
              title={t('profile.posts.noFriktsYet')}
              message={t('profile.posts.beTheFirstToShare')}
              actionTitle={t('common.dropAFrikt')}
              onAction={() => router.push('/new-frikt')}
            />
          )
        }
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.bg,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  backButton: {
    padding: 4,
  },
  title: {
    fontSize: 17,
    fontWeight: '600',
    color: colors.text,
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  listContent: {
    paddingBottom: 100,
  },
  emptyContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingVertical: 80,
  },
  emptyTitle: {
    fontSize: 17,
    fontWeight: '600',
    color: colors.text,
    marginTop: 16,
  },
  emptyText: {
    fontSize: 15,
    color: colors.textSecondary,
    marginTop: 8,
  },
  postButton: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.primary,
    paddingVertical: 12,
    paddingHorizontal: 20,
    borderRadius: 12,
    marginTop: 20,
    gap: 8,
  },
  postButtonText: {
    fontSize: 15,
    fontWeight: '600',
    color: colors.onButton,
  },
});
