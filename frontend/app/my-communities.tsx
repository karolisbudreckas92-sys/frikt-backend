import React, { useState, useCallback, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  ActivityIndicator,
  RefreshControl,
  Image,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { colors, fonts, radius } from '@/src/theme/colors';
import { api } from '@/src/services/api';
import ScreenHeader from '@/src/components/ui/ScreenHeader';
import Button from '@/src/components/ui/Button';
import { SectionHeader } from '@/src/components/ui/GroupedList';
import { EmptyState } from '@/src/components/ui/States';
import CommunityAvatar from '@/src/components/CommunityAvatar';
import { useTranslation } from 'react-i18next';
import { visibilityKey } from '@/src/i18n/labels';

const CORAL = colors.coral;

export default function MyCommunities() {
  const { t } = useTranslation();
  const router = useRouter();
  const [communities, setCommunities] = useState<any[]>([]);
  const [joined, setJoined] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const load = useCallback(async () => {
    try {
      const [data, mine] = await Promise.all([
        api.getCommunitiesOwned(),
        api.getCommunitiesMine().catch(() => []),
      ]);
      const owned = Array.isArray(data) ? data : [];
      setCommunities(owned);
      // The ones you are in but did not create (the Profile count includes both)
      const ownedIds = new Set(owned.map((c: any) => c.id));
      setJoined((Array.isArray(mine) ? mine : []).filter((c: any) => !ownedIds.has(c.id) && !c.is_owner));
    } catch (e) {
      setCommunities([]);
      setJoined([]);
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, []);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const visibilityLabel = (v: string) => t(visibilityKey(v));

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <ScreenHeader title={t('community.mine.myCommunitiesTitle')} />

      <ScrollView
        contentContainerStyle={styles.scroll}
        refreshControl={
          <RefreshControl refreshing={isRefreshing} onRefresh={() => { setIsRefreshing(true); load(); }} tintColor={CORAL} />
        }
      >
        <Button
          title={t('community.mine.createACommunity')}
          onPress={() => router.push('/community-create')}
          testID="create-community-btn"
          style={{ marginBottom: 6 }}
        />

        {isLoading ? (
          <ActivityIndicator color={CORAL} style={{ marginTop: 24 }} />
        ) : communities.length === 0 && joined.length === 0 ? (
          <EmptyState title={t('community.mine.noCommunitiesYet')} message={t('community.mine.createOneToInviteYour')} />
        ) : (
          <>
            <SectionHeader title={t('community.mine.yourCommunities')} style={{ marginLeft: 4 }} />
            <View style={styles.group}>
              {communities.map((c: any, i: number) => (
                <View key={c.id}>
                  {i > 0 ? <View style={styles.separator} /> : null}
                  <TouchableOpacity
                    style={styles.row}
                    onPress={() => router.push(`/community-edit/${c.id}`)}
                    activeOpacity={0.6}
                    accessibilityRole="button"
                    accessibilityLabel={t('community.mine.manageName', { name: c.name })}
                    data-testid={`owned-community-${c.id}`}
                  >
                    {c.avatar_url ? (
                      <Image source={{ uri: c.avatar_url }} style={styles.avatar} />
                    ) : (
                      <CommunityAvatar name={c.name} size={44} />
                    )}
                    <View style={styles.info}>
                      <Text style={styles.name} numberOfLines={1}>{c.name}</Text>
                      <Text style={styles.meta} numberOfLines={1}>
                        frikt.com/{c.slug} · {visibilityLabel(c.visibility)}
                      </Text>
                      <Text style={styles.meta}>
                        {t('counts.members', { count: c.member_count })} · {t('counts.friktsLower', { count: c.frikt_count })}
                      </Text>
                    </View>
                    <Ionicons name="chevron-forward" size={15} color={colors.secondary} />
                  </TouchableOpacity>
                </View>
              ))}
            </View>
            {joined.length > 0 ? (
              <>
                <SectionHeader title={t('community.mine.joinedCommunities')} style={{ marginLeft: 4, marginTop: 16 }} />
                <View style={styles.group}>
                  {joined.map((c: any, i: number) => (
                    <View key={c.id}>
                      {i > 0 ? <View style={styles.separator} /> : null}
                      <TouchableOpacity
                        style={styles.row}
                        onPress={() => router.push(`/community/${c.id}`)}
                        activeOpacity={0.6}
                        accessibilityRole="button"
                        data-testid={`joined-community-${c.id}`}
                      >
                        {c.avatar_url ? (
                          <Image source={{ uri: c.avatar_url }} style={styles.avatar} />
                        ) : (
                          <CommunityAvatar name={c.name} size={44} />
                        )}
                        <View style={styles.info}>
                          <Text style={styles.name} numberOfLines={1}>{c.name}</Text>
                          <Text style={styles.meta} numberOfLines={1}>
                            {visibilityLabel(c.visibility)}{c.creator_label ? ` · ${c.creator_label}` : ''} · {t('counts.members', { count: c.member_count })}
                          </Text>
                        </View>
                        <Ionicons name="chevron-forward" size={15} color={colors.secondary} />
                      </TouchableOpacity>
                    </View>
                  ))}
                </View>
              </>
            ) : null}
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg },
  header: {
    flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 12,
    backgroundColor: colors.surface, borderBottomWidth: 1, borderBottomColor: colors.border,
  },
  backButton: { padding: 4 },
  headerTitle: { flex: 1, fontSize: 17, color: colors.text, textAlign: 'center', fontWeight: '600' },
  scroll: { paddingHorizontal: 16, paddingTop: 4, paddingBottom: 100 },
  createBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
    backgroundColor: colors.button, paddingVertical: 14, borderRadius: radius.md, marginBottom: 12,
  },
  createBtnText: { color: colors.onButton, fontSize: 15, fontWeight: '700' },
  emptyWrap: { alignItems: 'center', paddingVertical: 40, paddingHorizontal: 24 },
  emptyTitle: { fontSize: 17, color: colors.text, marginTop: 12, fontWeight: '600' },
  emptyText: { fontSize: 13, color: colors.textSecondary, marginTop: 6, textAlign: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 12, minHeight: 64 },
  avatar: { width: 44, height: 44, borderRadius: 22 },
  avatarPlaceholder: { backgroundColor: colors.surface, justifyContent: 'center', alignItems: 'center' },
  info: { flex: 1 },
  name: { fontSize: 17, lineHeight: 22, color: colors.label, fontWeight: '600' },
  meta: { fontSize: 13, lineHeight: 18, color: colors.secondary, marginTop: 1 },
  group: { backgroundColor: colors.card, borderRadius: 28, overflow: 'hidden' },
  separator: { height: StyleSheet.hairlineWidth, backgroundColor: colors.separator, marginLeft: 16 + 44 + 12 },
});
