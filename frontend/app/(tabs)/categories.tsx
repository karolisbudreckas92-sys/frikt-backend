import React, { useState, useEffect } from 'react';
import { View, Text, StyleSheet, FlatList, TouchableOpacity, RefreshControl } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { colors } from '@/src/theme/colors';
import { chipColors } from '@/src/theme/tokens';
import { api } from '@/src/services/api';
import { useAuth } from '@/src/context/AuthContext';
import { LargeTitle } from '@/src/components/ui/ScreenHeader';
import { tapHaptic } from '@/src/services/haptics';
import { showToast } from '@/src/services/toast';
import { ErrorState } from '@/src/components/ui/States';
import { useTranslation } from 'react-i18next';
import { categoryName } from '@/src/components/ui/CategoryChip';

export default function Categories() {
  const { t } = useTranslation();
  const router = useRouter();
  const { user, refreshUser } = useAuth();
  const [categories, setCategories] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [followedCategories, setFollowedCategories] = useState<string[]>([]);
  const [hasError, setHasError] = useState(false);

  // Sync local state with user's followed categories
  useEffect(() => {
    if (user?.followed_categories) {
      setFollowedCategories(user.followed_categories);
    }
  }, [user?.followed_categories]);

  const loadCategories = async (refresh = false) => {
    if (refresh) setIsRefreshing(true);
    else setIsLoading(true);
    setHasError(false);

    try {
      const data = await api.getCategories(true);
      // "Local" became Communities (Comm tab): it's not a browsable category anymore
      setCategories((Array.isArray(data) ? data : []).filter((c: any) => c.id !== 'local'));
    } catch (error) {
      console.error('Error loading categories:', error);
      if (refresh) showToast(t('categories.couldntRefreshCheckYourConnection'), true);
      else setHasError(true);
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  };

  useEffect(() => {
    loadCategories();
  }, []);

  const handleFollowCategory = async (categoryId: string, isFollowing: boolean) => {
    tapHaptic();
    // Optimistic update - update UI immediately
    if (isFollowing) {
      setFollowedCategories((prev) => prev.filter((id) => id !== categoryId));
    } else {
      setFollowedCategories((prev) => [...prev, categoryId]);
    }

    try {
      if (isFollowing) {
        await api.unfollowCategory(categoryId);
      } else {
        await api.followCategory(categoryId);
      }
      // Refresh user to sync the state
      await refreshUser();
    } catch (error) {
      console.error('Error toggling follow:', error);
      // Revert optimistic update on error
      if (isFollowing) {
        setFollowedCategories((prev) => [...prev, categoryId]);
      } else {
        setFollowedCategories((prev) => prev.filter((id) => id !== categoryId));
      }
      showToast(t('categories.couldntUpdateCheckYourConnection'), true);
    }
  };

  const renderCategory = ({ item }: { item: any }) => {
    const isFollowing = followedCategories.includes(item.id);
    const chip = chipColors(item.id);
    const count = typeof item.count === 'number' ? item.count : null;

    return (
      <TouchableOpacity
        style={styles.card}
        onPress={() => router.push(`/category/${item.id}`)}
        accessibilityRole="button"
        accessibilityLabel={count !== null ? `${categoryName(item.id, item.name)}, ${t('counts.frikts', { count })}` : categoryName(item.id, item.name)}
        testID={`category-${item.id}`}
      >
        <View style={styles.cardTop}>
          <View style={[styles.iconCircle, { backgroundColor: chip.bg }]}>
            <Ionicons name={item.icon as any} size={22} color={chip.text} />
          </View>
          <TouchableOpacity
            style={[styles.followButton, isFollowing && styles.followButtonActive]}
            onPress={() => handleFollowCategory(item.id, isFollowing)}
            hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
            accessibilityRole="button"
            accessibilityLabel={isFollowing ? t('categories.unfollowName', { name: categoryName(item.id, item.name) }) : t('categories.followName', { name: categoryName(item.id, item.name) })}
            accessibilityState={{ selected: isFollowing }}
          >
            <Ionicons name={isFollowing ? 'checkmark' : 'add'} size={20} color={isFollowing ? colors.coral : colors.label} />
          </TouchableOpacity>
        </View>
        <Text style={styles.name} numberOfLines={2}>
          {categoryName(item.id, item.name)}
        </Text>
        {count !== null && count > 0 ? (
          <Text style={styles.count}>
            {t('counts.frikts', { count })}
            {isFollowing ? t('categories.following') : ''}
          </Text>
        ) : isFollowing ? (
          <Text style={styles.count}>{t('categories.following2')}</Text>
        ) : null}
      </TouchableOpacity>
    );
  };

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <FlatList
        data={isLoading ? [] : categories}
        keyExtractor={(item) => item.id}
        renderItem={renderCategory}
        extraData={followedCategories}
        numColumns={2}
        columnWrapperStyle={styles.row}
        ItemSeparatorComponent={() => <View style={{ height: 12 }} />}
        ListHeaderComponent={
          <View>
            <LargeTitle title={t('categories.categories')} style={{ paddingHorizontal: 4 }} />
            <Text style={styles.subtitle}>{t('categories.followCategoriesToSeeMore')}</Text>
          </View>
        }
        ListEmptyComponent={
          isLoading ? (
            <View style={styles.skeletonGrid} accessibilityLabel={t('common.loading')} accessible>
              {Array.from({ length: 6 }).map((_, i) => (
                <View key={i} style={[styles.card, styles.skeletonCard]} />
              ))}
            </View>
          ) : hasError ? (
            <ErrorState title={t('categories.couldntLoadCategories')} onRetry={() => loadCategories()} />
          ) : null
        }
        contentContainerStyle={styles.listContent}
        refreshControl={<RefreshControl refreshing={isRefreshing} onRefresh={() => loadCategories(true)} tintColor={colors.coral} />}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.bg,
  },
  subtitle: {
    fontSize: 15,
    lineHeight: 20,
    color: colors.secondary,
    paddingHorizontal: 4,
    marginTop: -6,
    marginBottom: 16,
  },
  listContent: {
    paddingHorizontal: 16,
    paddingBottom: 110,
  },
  row: {
    gap: 12,
  },
  card: {
    flex: 1,
    backgroundColor: colors.card,
    borderRadius: 28,
    padding: 16,
    minHeight: 132,
  },
  cardTop: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    marginBottom: 14,
  },
  iconCircle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  followButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.fill,
  },
  followButtonActive: {
    backgroundColor: colors.tint,
  },
  name: {
    fontSize: 17,
    lineHeight: 22,
    fontWeight: '600',
    color: colors.label,
  },
  count: {
    fontSize: 13,
    lineHeight: 18,
    color: colors.secondary,
    marginTop: 2,
  },
  skeletonGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
  },
  skeletonCard: {
    flexBasis: '46%',
    flexGrow: 1,
    backgroundColor: colors.fill,
  },
});
