import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  Alert,
  ActivityIndicator,
  Image,
  Platform,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { colors, radius, fonts} from '@/src/theme/colors';
import { api } from '@/src/services/api';
import { parseUTCDate } from '@/src/utils/formatTimeAgo';
import ScreenHeader from '@/src/components/ui/ScreenHeader';
import { EmptyState } from '@/src/components/ui/States';
import { showToast } from '@/src/services/toast';
import { useTranslation } from 'react-i18next';
import { formatDate } from '@/src/i18n/dates';

interface BlockedUser {
  id: string;
  blocked_user_id: string;
  blocked_user_name: string;
  blocked_user_avatar: string | null;
  created_at: string;
}

export default function BlockedUsers() {
  const { t } = useTranslation();
  const router = useRouter();
  const [blockedUsers, setBlockedUsers] = useState<BlockedUser[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [unblockingId, setUnblockingId] = useState<string | null>(null);

  const loadBlockedUsers = async () => {
    try {
      const data = await api.getBlockedUsers();
      setBlockedUsers(data);
    } catch (error) {
      console.error('Error loading blocked users:', error);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadBlockedUsers();
  }, []);

  const handleUnblock = async (blockedUserId: string, userName: string) => {
    const confirmUnblock = () => {
      setUnblockingId(blockedUserId);
      performUnblock(blockedUserId);
    };

    if (Platform.OS === 'web') {
      if (window.confirm(t('profile.blocked.unblockUser', { name: userName }))) {
        confirmUnblock();
      }
    } else {
      Alert.alert(
        t('profile.blocked.unblockUser', { name: userName }),
        t('profile.blocked.theirContentWillBecomeVisible'),
        [
          { text: t('common.cancel'), style: 'cancel' },
          { text: t('common.unblock'), onPress: confirmUnblock },
        ]
      );
    }
  };

  const performUnblock = async (blockedUserId: string) => {
    try {
      await api.unblockUser(blockedUserId);
      setBlockedUsers(prev => prev.filter(u => u.blocked_user_id !== blockedUserId));
      
      showToast(t('profile.blocked.unblocked'));
    } catch (error) {
      console.error('Error unblocking user:', error);
      showToast(t('profile.blocked.couldntUnblockCheckYourConnection'), true);
    } finally {
      setUnblockingId(null);
    }
  };

  const renderItem = ({ item, index }: { item: BlockedUser; index: number }) => (
    <View style={[styles.userRow, index === 0 && styles.rowFirst, index === blockedUsers.length - 1 && styles.rowLast]}>
      <View style={styles.userInfo}>
        {item.blocked_user_avatar ? (
          <Image source={{ uri: item.blocked_user_avatar }} style={styles.avatar} />
        ) : (
          <View style={styles.avatarPlaceholder}>
            <Text style={styles.avatarText}>
              {item.blocked_user_name?.charAt(0).toUpperCase() || '?'}
            </Text>
          </View>
        )}
        <View style={styles.nameContainer}>
          <Text style={styles.userName}>{item.blocked_user_name || t('profile.blocked.unknownUser')}</Text>
          <Text style={styles.blockedDate}>
            {t('profile.blocked.blockedOn', { date: formatDate(parseUTCDate(item.created_at)) })}
          </Text>
        </View>
      </View>
      <TouchableOpacity
        style={styles.unblockButton}
        onPress={() => handleUnblock(item.blocked_user_id, item.blocked_user_name)}
        disabled={unblockingId === item.blocked_user_id}
        accessibilityRole="button"
        accessibilityLabel={t('profile.blocked.unblockLabel', { name: item.blocked_user_name || t('profile.blocked.unknownUser') })}
      >
        {unblockingId === item.blocked_user_id ? (
          <ActivityIndicator size="small" color={colors.coral} />
        ) : (
          <Text style={styles.unblockText}>{t('common.unblock')}</Text>
        )}
      </TouchableOpacity>
    </View>
  );

  if (isLoading) {
    return (
      <SafeAreaView style={styles.container} edges={['top', 'bottom']}>
        <ScreenHeader title={t('profile.blocked.blockedUsers')} />
        <View style={styles.loadingContainer}>
          <ActivityIndicator color={colors.coral} />
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container} edges={['top', 'bottom']}>
      <ScreenHeader title={t('profile.blocked.blockedUsers')} />
      {blockedUsers.length === 0 ? (
        <EmptyState title={t('profile.blocked.noBlockedUsers')} message={t('profile.blocked.peopleYouBlockShowUp')} />
      ) : (
        <FlatList
          data={blockedUsers}
          renderItem={renderItem}
          keyExtractor={(item) => item.id}
          ItemSeparatorComponent={() => (
            <View style={styles.separatorWrap}>
              <View style={styles.separator} />
            </View>
          )}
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
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  backButton: {
    padding: 4,
  },
  headerTitle: {
    fontSize: 17,
    fontWeight: '600',
    color: colors.text,
  },
  loadingContainer: { paddingTop: 60, alignItems: 'center' },
  emptyContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 32,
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
    textAlign: 'center',
  },
  listContent: { paddingTop: 4, paddingBottom: 40 },
  userRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, backgroundColor: colors.card, marginHorizontal: 16, paddingHorizontal: 16, paddingVertical: 10, minHeight: 64 },
  userInfo: { flexDirection: 'row', alignItems: 'center', gap: 12, flex: 1 },
  avatar: { width: 40, height: 40, borderRadius: 20 },
  avatarPlaceholder: { width: 40, height: 40, borderRadius: 20, backgroundColor: colors.button, alignItems: 'center', justifyContent: 'center' },
  avatarText: { fontSize: 17, fontWeight: '700', color: colors.onButton },
  nameContainer: { flex: 1 },
  userName: { fontSize: 17, lineHeight: 22, fontWeight: '600', color: colors.label },
  blockedDate: { fontSize: 13, lineHeight: 18, color: colors.secondary, marginTop: 1 },
  unblockButton: { paddingHorizontal: 14, minHeight: 36, borderRadius: 18, backgroundColor: colors.fill, justifyContent: 'center', alignItems: 'center' },
  unblockText: { fontSize: 15, fontWeight: '600', color: colors.accentText },
  rowFirst: { borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingTop: 14 },
  rowLast: { borderBottomLeftRadius: 28, borderBottomRightRadius: 28, paddingBottom: 14 },
  separatorWrap: { backgroundColor: colors.card, marginHorizontal: 16 },
  separator: { height: StyleSheet.hairlineWidth, backgroundColor: colors.separator, marginLeft: 16 + 40 + 12 },
});
