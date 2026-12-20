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
import { useRouter, useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { formatDistanceToNow } from 'date-fns';
import { dateFnsLocale } from '@/src/i18n/dates';
import { parseUTCDate } from '@/src/utils/formatTimeAgo';
import { colors, fonts} from '@/src/theme/colors';
import { api } from '@/src/services/api';
import { useNotifications } from '@/src/contexts/NotificationContext';
import { clearNotificationBadge, syncBadgeWithUnreadCount } from '@/src/services/notifications';
import ScreenHeader from '@/src/components/ui/ScreenHeader';
import { EmptyState, ErrorState } from '@/src/components/ui/States';
import { showToast } from '@/src/services/toast';
import { iconColors } from '@/src/theme/tokens';
import { useTranslation } from 'react-i18next';

export default function Notifications() {
  const { t } = useTranslation();
  const router = useRouter();
  const [notifications, setNotifications] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [hasError, setHasError] = useState(false);
  const { markAllAsRead } = useNotifications();

  const loadNotifications = async (refresh = false) => {
    if (refresh) setIsRefreshing(true);
    else setIsLoading(true);
    setHasError(false);

    try {
      const data = await api.getNotifications();
      setNotifications(data.notifications);
    } catch (error) {
      console.error('Error loading notifications:', error);
      if (refresh) showToast(t('notifications.couldntRefreshCheckYourConnection'), true);
      else setHasError(true);
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  };

  useEffect(() => {
    // On mount: mark all as read in DB first, then sync the badge with the
    // server's authoritative unread count (now 0). This avoids a race where
    // the badge is cleared but a subsequent foreground sync reads the old
    // unread count and brings the red bubble back.
    (async () => {
      try {
        await markAllAsRead();
      } catch (_) {}
      try {
        await clearNotificationBadge();
      } catch (_) {}
      try {
        // Also sync explicitly from server to confirm the badge stays at 0
        await syncBadgeWithUnreadCount();
      } catch (_) {}
    })();
    loadNotifications();
  }, []);

  const getIcon = (type: string): { name: string; bg: string } => {
    switch (type) {
      case 'new_relate':
      case 'relate_added':
        return { name: 'heart', bg: colors.button };
      case 'new_comment':
      case 'comment_posted':
        return { name: 'chatbubble', bg: ICON_BLUE };
      case 'comment_reply':
        return { name: 'arrow-undo', bg: ICON_BLUE };
      case 'local_new_frikt':
      case 'weekly_summary':
      case 'community_access':
      case 'access_request':
      case 'access_approved':
        return { name: 'people', bg: ICON_GREEN };
      case 'problem_trending':
        return { name: 'trending-up', bg: colors.button };
      case 'new_follower':
        return { name: 'person-add', bg: ICON_PURPLE };
      case 'broadcast':
        return { name: 'megaphone', bg: colors.button };
      case 'badge_earned':
        return { name: 'ribbon', bg: ICON_AMBER };
      case 'needs_context':
        return { name: 'help', bg: ICON_AMBER };
      case 'community_report':
      case 'admin_report':
      case 'content_removed':
        return { name: 'flag', bg: ICON_RED };
      case 'new_feedback':
        return { name: 'chatbox-ellipses', bg: ICON_PURPLE };
      default:
        return { name: 'notifications', bg: ICON_GRAY };
    }
  };

  const renderNotification = ({ item, index }: { item: any; index: number }) => {
    const icon = getIcon(item.type);
    const timeAgo = formatDistanceToNow(parseUTCDate(item.created_at), { addSuffix: true, locale: dateFnsLocale() });
    const first = index === 0;
    const last = index === notifications.length - 1;

    // Determine navigation based on notification type
    const handlePress = () => {
      if (item.type === 'new_follower') {
        router.push(`/user/${item.related_user_id || ''}`);
      } else if (item.type === 'broadcast') {
        router.push('/(tabs)/home');
      } else if (item.type === 'badge_earned') {
        router.push('/(tabs)/profile');
      } else if (item.type === 'access_request' && item.community_id) {
        router.push(`/community-members/${item.community_id}`);
      } else if (item.type === 'access_approved' && item.community_id) {
        router.push(`/community/${item.community_id}`);
      } else if (item.problem_id) {
        router.push(`/problem/${item.problem_id}`);
      }
    };

    return (
      <TouchableOpacity
        style={[styles.row, first && styles.rowFirst, last && styles.rowLast]}
        onPress={handlePress}
        activeOpacity={0.6}
        accessibilityRole="button"
        accessibilityLabel={`${item.is_read ? '' : t('notifications.unreadPrefix')}${item.message}, ${timeAgo}`}
      >
        <View style={[styles.iconCircle, { backgroundColor: icon.bg }]}>
          <Ionicons name={icon.name as any} size={17} color="#FFFFFF" />
        </View>
        <View style={styles.rowContent}>
          <Text style={[styles.message, !item.is_read && styles.messageUnread]}>{item.message}</Text>
          <Text style={styles.time}>{timeAgo}</Text>
        </View>
        {!item.is_read ? <View style={styles.unreadDot} /> : null}
      </TouchableOpacity>
    );
  };

  if (isLoading) {
    return (
      <SafeAreaView style={styles.container} edges={['top']}>
        <ScreenHeader title={t('notifications.notifications')} />
        <View style={styles.skeleton} accessibilityLabel={t('common.loading')} accessible>
          {[0, 1, 2, 3].map((i) => (
            <View key={i} style={styles.skeletonRow}>
              <View style={[styles.iconCircle, { backgroundColor: colors.fill }]} />
              <View style={{ flex: 1, gap: 8 }}>
                <View style={[styles.skeletonBar, { width: '85%' }]} />
                <View style={[styles.skeletonBar, { width: '35%' }]} />
              </View>
            </View>
          ))}
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <ScreenHeader title={t('notifications.notifications')} />

      <FlatList
        data={notifications}
        keyExtractor={(item) => item.id}
        renderItem={renderNotification}
        ItemSeparatorComponent={() => (
          <View style={styles.separatorWrap}>
            <View style={styles.separator} />
          </View>
        )}
        contentContainerStyle={styles.listContent}
        refreshControl={
          <RefreshControl
            refreshing={isRefreshing}
            onRefresh={() => loadNotifications(true)}
            tintColor={colors.coral}
          />
        }
        ListEmptyComponent={
          hasError ? (
            <ErrorState title={t('notifications.couldntLoadNotifications')} onRetry={() => loadNotifications()} />
          ) : (
            <EmptyState
              title={t('notifications.noNotificationsYet')}
              message={t('notifications.relatesCommentsAndRepliesTo')}
            />
          )
        }
      />
    </SafeAreaView>
  );
}

const ICON_BLUE = iconColors.blue;
const ICON_GREEN = iconColors.green;
const ICON_PURPLE = iconColors.purple;
const ICON_AMBER = iconColors.amber;
const ICON_RED = iconColors.red;
const ICON_GRAY = iconColors.gray;

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.bg,
  },
  listContent: {
    paddingTop: 4,
    paddingBottom: 40,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    backgroundColor: colors.card,
    marginHorizontal: 16,
    paddingHorizontal: 16,
    paddingVertical: 12,
    minHeight: 60,
  },
  rowFirst: {
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingTop: 16,
  },
  rowLast: {
    borderBottomLeftRadius: 28,
    borderBottomRightRadius: 28,
    paddingBottom: 16,
  },
  separatorWrap: {
    backgroundColor: colors.card,
    marginHorizontal: 16,
  },
  separator: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: colors.separator,
    marginLeft: 16 + 32 + 14,
  },
  iconCircle: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowContent: {
    flex: 1,
  },
  message: {
    fontSize: 17,
    lineHeight: 22,
    color: colors.label,
  },
  messageUnread: {
    fontWeight: '600',
  },
  time: {
    fontSize: 13,
    lineHeight: 18,
    color: colors.secondary,
    marginTop: 2,
  },
  unreadDot: {
    width: 9,
    height: 9,
    borderRadius: 4.5,
    backgroundColor: colors.coral,
  },
  skeleton: {
    backgroundColor: colors.card,
    borderRadius: 28,
    marginHorizontal: 16,
    marginTop: 4,
    paddingVertical: 8,
  },
  skeletonRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  skeletonBar: {
    height: 14,
    borderRadius: 7,
    backgroundColor: colors.fill,
  },
});
