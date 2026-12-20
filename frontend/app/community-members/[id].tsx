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
import { useTranslation } from 'react-i18next';


type Person = { user_id: string; name: string; avatar_url?: string | null; is_guest?: boolean; is_owner?: boolean; request_id?: string; message?: string };

/** Owner-only: see who is in the community, remove people, and undo removals. */
export default function CommunityMembers() {
  const { t } = useTranslation();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [tab, setTab] = useState<'members' | 'removed' | 'requests'>('members');
  const [members, setMembers] = useState<Person[]>([]);
  const [removed, setRemoved] = useState<Person[]>([]);
  const [requests, setRequests] = useState<Person[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const data = await api.getCommunityMembers(id as string);
      setMembers(data.members || []);
      setRemoved(data.removed || []);
      try {
        const reqs = await api.getAccessRequests(id as string);
        setRequests((reqs.requests || reqs || []).map((r: any) => ({ user_id: r.user_id, name: r.name, avatar_url: r.avatar_url, message: r.message, request_id: r.id })));
      } catch (e) {
        setRequests([]);
      }
    } catch (error: any) {
      showToast(error?.response?.data?.detail || t('community.members.couldntLoadMembersPullDown'), true);
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, [id]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const confirmRemove = (p: Person) => {
    Alert.alert(
      t('community.members.removeName', { name: p.name }),
      t('community.members.theyWontBeAbleTo'),
      [
        { text: t('common.cancel'), style: 'cancel' },
        {
          text: t('common.remove'),
          style: 'destructive',
          onPress: async () => {
            setBusyId(p.user_id);
            try {
              await api.removeCommunityMember(id as string, p.user_id);
              showToast(`${p.name} removed`);
              await load();
            } catch (error: any) {
              showToast(error?.response?.data?.detail || t('community.members.couldntRemoveThemTryAgain'), true);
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
      showToast(t('community.members.canJoinAgain', { name: p.name }));
      await load();
    } catch (error: any) {
      showToast(error?.response?.data?.detail || t('community.members.couldntUndoTryAgain'), true);
    } finally {
      setBusyId(null);
    }
  };

  const decide = async (p: Person, decision: 'approve' | 'decline') => {
    setBusyId(p.user_id);
    try {
      await api.decideAccessRequest(id as string, p.request_id as string, decision);
      showToast(decision === 'approve' ? t('community.members.approved', { name: p.name }) : t('community.members.declined', { name: p.name }));
      await load();
    } catch (error: any) {
      showToast(error?.response?.data?.detail || t('community.members.couldntUndoTryAgain'), true);
    } finally {
      setBusyId(null);
    }
  };

  const data = tab === 'members' ? members : tab === 'removed' ? removed : requests;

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
        {tab === 'requests' && item.message ? <Text style={styles.meta} numberOfLines={3}>{item.message}</Text> : null}
        {item.is_owner ? <Text style={styles.meta}>{t('community.members.owner')}</Text> : item.is_guest ? <Text style={styles.meta}>{t('community.members.postedFromTheWeb')}</Text> : null}
      </View>
      {item.is_owner ? null : busyId === item.user_id ? (
        <ActivityIndicator color={colors.coral} />
      ) : tab === 'requests' ? (
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <TouchableOpacity style={styles.removeBtn} onPress={() => decide(item, 'decline')} accessibilityRole="button" data-testid={`decline-request-${item.user_id}`}>
            <Text style={styles.removeText}>{t('community.members.decline')}</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.undoBtn} onPress={() => decide(item, 'approve')} accessibilityRole="button" data-testid={`approve-request-${item.user_id}`}>
            <Text style={styles.undoText}>{t('community.members.approve')}</Text>
          </TouchableOpacity>
        </View>
      ) : tab === 'members' ? (
        <TouchableOpacity style={styles.removeBtn} onPress={() => confirmRemove(item)} accessibilityRole="button" accessibilityLabel={t('community.members.removeLabel', { name: item.name })} data-testid={`remove-member-${item.user_id}`}>
          <Text style={styles.removeText}>{t('common.remove')}</Text>
        </TouchableOpacity>
      ) : (
        <TouchableOpacity style={styles.undoBtn} onPress={() => restore(item)} accessibilityRole="button" accessibilityLabel={t('community.members.letJoinAgain', { name: item.name })} data-testid={`restore-member-${item.user_id}`}>
          <Text style={styles.undoText}>{t('community.members.undo')}</Text>
        </TouchableOpacity>
      )}
    </View>
  );

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <ScreenHeader title={t('community.members.members')} />

      <SegmentedControl
        options={[
          { value: 'members', label: t('community.members.membersTab', { count: members.length }) },
          { value: 'removed', label: t('community.members.removedTab', { count: removed.length }) },
          ...(requests.length > 0 || tab === 'requests' ? [{ value: 'requests', label: t('community.members.requestsTab', { count: requests.length }) }] : []),
        ]}
        value={tab}
        onChange={(v) => v && setTab(v as 'members' | 'removed' | 'requests')}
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
                {t('community.members.toRemoveSomeoneWhoPosted')}
              </Text>
            ) : null
          }
          ListEmptyComponent={
            <EmptyState
              title={tab === 'members' ? t('community.members.noMembersYet') : tab === 'requests' ? t('community.members.noRequests') : t('community.members.nobodyHasBeenRemoved')}
              message={tab === 'members' ? t('community.members.shareYourLinkToInvite') : tab === 'requests' ? t('community.members.noRequestsHint') : t('community.members.peopleYouRemoveShowUp')}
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
