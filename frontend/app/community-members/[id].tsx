import React, { useCallback, useState } from 'react';
import {
  View, Text, StyleSheet, TouchableOpacity, FlatList, ActivityIndicator, Alert, Image, RefreshControl,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useLocalSearchParams, useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import Toast from 'react-native-root-toast';
import { colors, fonts } from '@/src/theme/colors';
import { api } from '@/src/services/api';

const showToast = (msg: string, isError = false) => {
  Toast.show(msg, {
    duration: Toast.durations.SHORT,
    position: Toast.positions.BOTTOM,
    backgroundColor: isError ? colors.error : '#E85D3A',
    textColor: '#fff',
    containerStyle: { borderRadius: 8, paddingHorizontal: 20, paddingVertical: 12, marginBottom: 80 },
  });
};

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
      showToast(error?.response?.data?.detail || 'Could not load members', true);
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
              showToast(error?.response?.data?.detail || 'Could not remove', true);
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
      showToast(error?.response?.data?.detail || 'Could not undo', true);
    } finally {
      setBusyId(null);
    }
  };

  const data = tab === 'members' ? members : removed;

  const renderItem = ({ item }: { item: Person }) => (
    <View style={styles.row}>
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
        <ActivityIndicator color="#E85D3A" />
      ) : tab === 'members' ? (
        <TouchableOpacity style={styles.removeBtn} onPress={() => confirmRemove(item)} data-testid={`remove-member-${item.user_id}`}>
          <Text style={styles.removeText}>Remove</Text>
        </TouchableOpacity>
      ) : (
        <TouchableOpacity style={styles.undoBtn} onPress={() => restore(item)} data-testid={`restore-member-${item.user_id}`}>
          <Text style={styles.undoText}>Undo</Text>
        </TouchableOpacity>
      )}
    </View>
  );

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()} style={styles.iconBtn}>
          <Ionicons name="arrow-back" size={24} color={colors.text} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Members</Text>
        <View style={{ width: 40 }} />
      </View>

      <View style={styles.tabs}>
        {(['members', 'removed'] as const).map((t) => (
          <TouchableOpacity key={t} style={[styles.tab, tab === t && styles.tabActive]} onPress={() => setTab(t)}>
            <Text style={[styles.tabText, tab === t && styles.tabTextActive]}>
              {t === 'members' ? `Members (${members.length})` : `Removed (${removed.length})`}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      {isLoading ? (
        <View style={styles.center}><ActivityIndicator color="#E85D3A" /></View>
      ) : (
        <FlatList
          data={data}
          keyExtractor={(p) => p.user_id}
          renderItem={renderItem}
          contentContainerStyle={{ paddingBottom: 40 }}
          refreshControl={<RefreshControl refreshing={isRefreshing} onRefresh={() => { setIsRefreshing(true); load(); }} tintColor="#E85D3A" />}
          ListHeaderComponent={
            tab === 'members' ? (
              <Text style={styles.hint}>
                To remove someone who posted from the web, open their frikt and tap the shield.
              </Text>
            ) : null
          }
          ListEmptyComponent={
            <Text style={styles.empty}>{tab === 'members' ? 'No members yet' : 'Nobody has been removed'}</Text>
          }
        />
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 12, paddingVertical: 8 },
  iconBtn: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { fontSize: 18, fontFamily: fonts.bold, color: colors.text },
  tabs: { flexDirection: 'row', marginHorizontal: 16, marginBottom: 8, borderBottomWidth: 1, borderBottomColor: colors.border },
  tab: { paddingVertical: 10, marginRight: 20, borderBottomWidth: 2, borderBottomColor: 'transparent' },
  tabActive: { borderBottomColor: '#E85D3A' },
  tabText: { fontSize: 15, color: colors.textSecondary, fontFamily: fonts.bold },
  tabTextActive: { color: colors.text },
  hint: { fontSize: 13, color: colors.textMuted, marginHorizontal: 16, marginVertical: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 10 },
  avatar: { width: 40, height: 40, borderRadius: 20 },
  avatarPlaceholder: { backgroundColor: '#E85D3A', alignItems: 'center', justifyContent: 'center' },
  avatarText: { color: '#fff', fontSize: 17, fontFamily: fonts.bold },
  name: { fontSize: 15, color: colors.text, fontFamily: fonts.bold },
  meta: { fontSize: 12, color: colors.textMuted, marginTop: 2 },
  removeBtn: { paddingHorizontal: 14, paddingVertical: 7, borderRadius: 16, borderWidth: 1, borderColor: colors.error },
  removeText: { color: colors.error, fontSize: 13, fontFamily: fonts.bold },
  undoBtn: { paddingHorizontal: 14, paddingVertical: 7, borderRadius: 16, borderWidth: 1, borderColor: colors.border },
  undoText: { color: colors.text, fontSize: 13, fontFamily: fonts.bold },
  empty: { textAlign: 'center', color: colors.textMuted, marginTop: 40, fontSize: 14 },
});
