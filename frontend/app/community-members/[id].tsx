import React, { useCallback, useState } from 'react';
import {
  View, Text, StyleSheet, TouchableOpacity, FlatList, ActivityIndicator, Alert, Image, RefreshControl,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useLocalSearchParams, useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { colors, fonts } from '@/src/theme/colors';
import { api } from '@/src/services/api';
import ScreenHeader from '@/src/components/ui/ScreenHeader';
import SegmentedControl from '@/src/components/ui/SegmentedControl';
import { EmptyState } from '@/src/components/ui/States';
import { showToast } from '@/src/services/toast';


type Person = { user_id: string; name: string; avatar_url?: string | null; is_guest?: boolean; is_owner?: boolean };

/** Owner-only: see who is in the community, remove people, and undo removals. */
export default function CommunityMembers() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [tab, setTab] = useState<'members' | 'removed'>('members');
  const [members, setMembers] = useState<Person[]>([]);
  const [removed, setRemoved] = useState<Person[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const data = await api.getCommunityMembers(id as string);
      setMembers(data.members || []);
      setRemoved(data.removed || []);
    } catch (error: any) {
      showToast(error?.response?.data?.detail || "Couldn't load members. Pull down to try again.", true);
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, [id]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const confirmRemove = (p: Person) => {
    Alert.alert(
      `Remove ${p.name}?`,
      "They won't be able to read, post or comment here, even with the link or code. You can undo this later.",
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Remove',
          style: 'destructive',
          onPress: async () => {
            setBusyId(p.user_id);
            try {
              await api.removeCommunityMember(id as string, p.user_id);
              showToast(`${p.name} removed`);
              await load();
            } catch (error: any) {
              showToast(error?.response?.data?.detail || "Couldn't remove them. Try again.", true);
            } finally {
              setBusyId(null);
            }
          },
        },
      ]
    );
  };

  const restore = async (p: Person) => {
    setBusyId(p.user_id);
    try {
      await api.restoreCommunityMember(id as string, p.user_id);
      showToast(`${p.name} can join again`);
      await load();
    } catch (error: any) {
      showToast(error?.response?.data?.detail || "Couldn't undo. Try again.", true);
    } finally {
      setBusyId(null);
    }
  };

  const data = tab === 'members' ? members : removed;

  const renderItem = ({ item, index }: { item: Person; index: number }) => (
    <View style={[styles.row, index === 0 && styles.rowFirst, index === data.length - 1 && styles.rowLast]}>
      {item.avatar_url ? (
        <Image source={{ uri: item.avatar_url }} style={styles.avatar} />
      ) : (
        <View style={[styles.avatar, styles.avatarPlaceholder]}>
          <Text style={styles.avatarText}>{(item.name || '?').charAt(0).toUpperCase()}</Text>
        </View>
      )}
      <View style={{ flex: 1 }}>
        <Text style={styles.name} numberOfLines={1}>{item.name}</Text>
        {item.is_owner ? <Text style={styles.meta}>Owner</Text> : item.is_guest ? <Text style={styles.meta}>Posted from the web</Text> : null}
      </View>
      {item.is_owner ? null : busyId === item.user_id ? (
        <ActivityIndicator color={colors.coral} />
      ) : tab === 'members' ? (
        <TouchableOpacity style={styles.removeBtn} onPress={() => confirmRemove(item)} accessibilityRole="button" accessibilityLabel={`Remove ${item.name}`} data-testid={`remove-member-${item.user_id}`}>
          <Text style={styles.removeText}>Remove</Text>
        </TouchableOpacity>
      ) : (
        <TouchableOpacity style={styles.undoBtn} onPress={() => restore(item)} accessibilityRole="button" accessibilityLabel={`Let ${item.name} join again`} data-testid={`restore-member-${item.user_id}`}>
          <Text style={styles.undoText}>Undo</Text>
        </TouchableOpacity>
      )}
    </View>
  );

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <ScreenHeader title="Members" />

      <SegmentedControl
        options={[
          { value: 'members', label: `Members (${members.length})` },
          { value: 'removed', label: `Removed (${removed.length})` },
        ]}
        value={tab}
        onChange={(v) => v && setTab(v as 'members' | 'removed')}
        style={{ marginHorizontal: 16, marginBottom: 4 }}
      />

      {isLoading ? (
        <View style={styles.center}><ActivityIndicator color={colors.coral} /></View>
      ) : (
        <FlatList
          data={data}
          keyExtractor={(p) => p.user_id}
          renderItem={renderItem}
          ItemSeparatorComponent={() => (
            <View style={styles.separatorWrap}>
              <View style={styles.separator} />
            </View>
          )}
          contentContainerStyle={{ paddingBottom: 40 }}
          refreshControl={<RefreshControl refreshing={isRefreshing} onRefresh={() => { setIsRefreshing(true); load(); }} tintColor={colors.coral} />}
          ListHeaderComponent={
            tab === 'members' ? (
              <Text style={styles.hint}>
                To remove someone who posted from the web, open their frikt and tap the shield.
              </Text>
            ) : null
          }
          ListEmptyComponent={
            <EmptyState
              title={tab === 'members' ? 'No members yet' : 'Nobody has been removed'}
              message={tab === 'members' ? 'Share your link to invite people.' : 'People you remove show up here, so you can let them back in.'}
            />
          }
        />
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 12, paddingVertical: 8 },
  iconBtn: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { fontSize: 17, fontWeight: '700', color: colors.text },
  tabs: { flexDirection: 'row', marginHorizontal: 16, marginBottom: 8, borderBottomWidth: 1, borderBottomColor: colors.border },
  tab: { paddingVertical: 10, marginRight: 20, borderBottomWidth: 2, borderBottomColor: 'transparent' },
  tabActive: { borderBottomColor: colors.coral },
  tabText: { fontSize: 15, color: colors.textSecondary, fontWeight: '700' },
  tabTextActive: { color: colors.text },
  hint: { fontSize: 13, lineHeight: 18, color: colors.secondary, marginHorizontal: 20, marginTop: 10, marginBottom: 10 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 10, minHeight: 60, backgroundColor: colors.card, marginHorizontal: 16 },
  avatar: { width: 40, height: 40, borderRadius: 20 },
  avatarPlaceholder: { backgroundColor: colors.button, alignItems: 'center', justifyContent: 'center' },
  avatarText: { color: colors.onButton, fontSize: 17, fontWeight: '700' },
  name: { fontSize: 17, lineHeight: 22, color: colors.label, fontWeight: '600' },
  meta: { fontSize: 13, lineHeight: 18, color: colors.secondary, marginTop: 1 },
  removeBtn: { paddingHorizontal: 14, minHeight: 36, borderRadius: 18, backgroundColor: colors.fill, justifyContent: 'center' },
  removeText: { color: colors.destructive, fontSize: 15, fontWeight: '600' },
  undoBtn: { paddingHorizontal: 14, minHeight: 36, borderRadius: 18, backgroundColor: colors.fill, justifyContent: 'center' },
  undoText: { color: colors.label, fontSize: 15, fontWeight: '600' },
  empty: { textAlign: 'center', color: colors.secondary, marginTop: 40, fontSize: 15 },
  rowFirst: { borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingTop: 14 },
  rowLast: { borderBottomLeftRadius: 28, borderBottomRightRadius: 28, paddingBottom: 14 },
  separatorWrap: { backgroundColor: colors.card, marginHorizontal: 16 },
  separator: { height: StyleSheet.hairlineWidth, backgroundColor: colors.separator, marginLeft: 16 + 40 + 12 },
});
