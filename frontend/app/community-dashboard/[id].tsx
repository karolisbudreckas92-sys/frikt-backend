import React, { useState, useCallback, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  ActivityIndicator,
  RefreshControl,
  Alert,
  Share,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { colors, fonts, radius } from '@/src/theme/colors';
import { api } from '@/src/services/api';

const CORAL = '#E85D3A';

const PERIODS: { label: string; days: number }[] = [
  { label: '7d', days: 7 },
  { label: '30d', days: 30 },
  { label: '90d', days: 90 },
];

const fmtDate = (iso?: string | null) => {
  if (!iso) return '';
  try {
    // Day buckets come as "YYYY-MM-DD": build a local date (appending "Z" made them invalid)
    const dayOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
    const d = dayOnly
      ? new Date(Number(dayOnly[1]), Number(dayOnly[2]) - 1, Number(dayOnly[3]))
      : new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(iso) ? iso : iso + 'Z');
    if (isNaN(d.getTime())) return '';
    return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  } catch { return ''; }
};

export default function CommunityDashboard() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [data, setData] = useState<any>(null);
  const [days, setDays] = useState(90);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await api.getCommunityDashboard(id!, days, 50, 0);
      setData(res);
    } catch (e: any) {
      Alert.alert('Error', 'Failed to load dashboard', [{ text: 'OK', onPress: () => router.back() }]);
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, [id, days, router]);

  useEffect(() => { load(); }, [load]);

  const community = data?.community;
  const peakCount = (data?.frikts_by_date || []).reduce((m: number, r: any) => Math.max(m, r.count || 0), 0) || 1;

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backButton}>
          <Ionicons name="arrow-back" size={24} color={colors.text} />
        </TouchableOpacity>
        <Text style={styles.headerTitle} numberOfLines={1}>{community?.name || 'Dashboard'}</Text>
        <View style={{ width: 32 }} />
      </View>

      {isLoading ? (
        <View style={styles.center}><ActivityIndicator color={CORAL} /></View>
      ) : (
        <ScrollView
          contentContainerStyle={styles.scroll}
          refreshControl={<RefreshControl refreshing={isRefreshing} onRefresh={() => { setIsRefreshing(true); load(); }} tintColor={CORAL} />}
        >
          {/* Period */}
          <View style={styles.periodRow}>
            {PERIODS.map((p) => (
              <TouchableOpacity
                key={p.days}
                style={[styles.periodBtn, days === p.days && styles.periodBtnActive]}
                onPress={() => setDays(p.days)}
                data-testid={`period-${p.label}`}
              >
                <Text style={[styles.periodText, days === p.days && styles.periodTextActive]}>{p.label}</Text>
              </TouchableOpacity>
            ))}
          </View>

          {(data?.total_frikts ?? 0) === 0 ? (
            /* Empty: the only useful thing to do is share the link */
            <View style={styles.emptyCard} data-testid="dashboard-empty">
              <Ionicons name="megaphone-outline" size={28} color={CORAL} />
              <Text style={styles.emptyTitle}>Share your link to get your first frikts</Text>
              <Text style={styles.emptyUrl}>{(data?.share_url || '').replace('https://', '')}</Text>
              <View style={styles.emptyActions}>
                <TouchableOpacity
                  style={styles.emptyBtn}
                  onPress={() => Share.share({ message: `Tell us what's bothering you, anonymously: ${data?.share_url}`, url: data?.share_url })}
                >
                  <Ionicons name="share-outline" size={16} color="#fff" />
                  <Text style={styles.emptyBtnText}>Share link</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.emptyBtnOutline} onPress={() => router.push(`/community-ready/${id}`)}>
                  <Ionicons name="qr-code-outline" size={16} color={CORAL} />
                  <Text style={styles.emptyBtnOutlineText}>QR</Text>
                </TouchableOpacity>
              </View>
            </View>
          ) : (
            <>
              {/* This week vs last week */}
              <View style={styles.weekCard}>
                <Text style={styles.weekTitle}>This week</Text>
                <View style={styles.weekRow}>
                  {[
                    { label: 'new frikts', now: data?.this_week?.frikts ?? 0, before: data?.last_week?.frikts ?? 0 },
                    { label: 'relates', now: data?.this_week?.relates ?? 0, before: data?.last_week?.relates ?? 0 },
                  ].map((m) => (
                    <View key={m.label} style={styles.weekItem}>
                      <Text style={styles.weekValue}>{m.now}</Text>
                      <Text style={styles.weekLabel}>{m.label}</Text>
                      <Text style={[styles.weekDelta, { color: m.now >= m.before ? '#2E9F5F' : colors.error }]}>
                        {m.now === m.before ? 'same as last week' : `${m.now > m.before ? '↑' : '↓'} ${Math.abs(m.now - m.before)} vs last week`}
                      </Text>
                    </View>
                  ))}
                </View>
              </View>

              {/* Top issues: what people relate to most */}
              <Text style={styles.sectionTitle}>Top issues</Text>
              {(data?.top_frikts || []).length === 0 ? (
                <Text style={styles.emptyText}>
                  {community?.read_mode === 'owner'
                    ? 'In a suggestion box people don\'t relate. Check the repeated words below.'
                    : 'No relates yet. When people tap Relate, the most shared issues show up here.'}
                </Text>
              ) : (
                (data?.top_frikts || []).map((f: any, i: number) => (
                  <TouchableOpacity key={f.id} style={styles.topRow} onPress={() => router.push(`/problem/${f.id}`)} activeOpacity={0.7}>
                    <Text style={styles.topRank}>{i + 1}</Text>
                    <Text style={styles.topTitle} numberOfLines={2}>{f.title}</Text>
                    <View style={styles.topRelates}>
                      <Ionicons name="heart" size={14} color={CORAL} />
                      <Text style={styles.topRelatesText}>{f.relates_count}</Text>
                    </View>
                  </TouchableOpacity>
                ))
              )}

              {/* Most repeated words */}
              {(data?.top_words || []).length > 0 && (
                <>
                  <Text style={styles.sectionTitle}>What keeps coming up</Text>
                  <View style={styles.wordsWrap}>
                    {(data?.top_words || []).map((w: any) => (
                      <View key={w.word} style={styles.wordChip}>
                        <Text style={styles.wordText}>{w.word}</Text>
                        <Text style={styles.wordCount}>×{w.count}</Text>
                      </View>
                    ))}
                  </View>
                </>
              )}

              {/* Period totals */}
              <View style={styles.statsRow}>
                <View style={styles.statCard}>
                  <Text style={styles.statValue}>{data?.period_frikts ?? 0}</Text>
                  <Text style={styles.statLabel}>Frikts</Text>
                </View>
                <View style={styles.statCard}>
                  <Text style={styles.statValue}>{data?.total_relates ?? 0}</Text>
                  <Text style={styles.statLabel}>Relates</Text>
                </View>
                <View style={styles.statCard}>
                  <Text style={styles.statValue}>{data?.participants ?? 0}</Text>
                  <Text style={styles.statLabel}>People</Text>
                </View>
              </View>
            </>
          )}

          {/* Bar chart */}
          <Text style={styles.sectionTitle}>Frikts over time</Text>
          <View style={styles.chartCard}>
            {(data?.frikts_by_date || []).length === 0 ? (
              <Text style={styles.emptyText}>No frikts in this period.</Text>
            ) : (
              <View style={styles.bars}>
                {[...(data?.frikts_by_date || [])].reverse().map((row: any) => (
                  <View key={row.date} style={styles.barCol}>
                    <Text style={styles.barCount}>{row.count}</Text>
                    <View style={[styles.bar, { height: Math.max(4, (row.count / peakCount) * 110) }]} />
                    <Text style={styles.barLabel}>{fmtDate(row.date)}</Text>
                  </View>
                ))}
              </View>
            )}
          </View>

          {/* Recent frikts */}
          <Text style={styles.sectionTitle}>Latest frikts</Text>
          {(data?.frikts || []).length === 0 ? (
            <Text style={styles.emptyText}>No recent frikts.</Text>
          ) : (
            (data?.frikts || []).map((f: any) => (
              <TouchableOpacity
                key={f.id}
                style={styles.friktRow}
                onPress={() => router.push(`/problem/${f.id}`)}
                activeOpacity={0.7}
                data-testid={`dashboard-frikt-${f.id}`}
              >
                <View style={{ flex: 1 }}>
                  <Text style={styles.friktTitle} numberOfLines={2}>{f.title}</Text>
                  <Text style={styles.friktMeta}>
                    {fmtDate(f.created_at)} · {f.author_name || 'Anon'}
                    {f.source === 'web' ? ' · web' : ''}
                  </Text>
                </View>
                <View style={styles.friktStats}>
                  <View style={styles.friktStat}>
                    <Ionicons name="heart-outline" size={14} color={colors.textMuted} />
                    <Text style={styles.friktStatText}>{f.relates_count ?? 0}</Text>
                  </View>
                  <View style={styles.friktStat}>
                    <Ionicons name="chatbubble-outline" size={14} color={colors.textMuted} />
                    <Text style={styles.friktStatText}>{f.comments_count ?? 0}</Text>
                  </View>
                </View>
              </TouchableOpacity>
            ))
          )}
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  emptyCard: {
    alignItems: 'center', padding: 20, marginTop: 12, borderRadius: radius.lg,
    backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, gap: 8,
  },
  emptyTitle: { fontSize: 17, fontFamily: fonts.bold, color: colors.text, textAlign: 'center' },
  emptyUrl: { fontSize: 14, color: colors.textSecondary },
  emptyActions: { flexDirection: 'row', gap: 10, marginTop: 6 },
  emptyBtn: { flexDirection: 'row', gap: 6, alignItems: 'center', backgroundColor: CORAL, borderRadius: radius.md, paddingHorizontal: 16, paddingVertical: 10 },
  emptyBtnText: { color: '#fff', fontFamily: fonts.semibold, fontSize: 14 },
  emptyBtnOutline: { flexDirection: 'row', gap: 6, alignItems: 'center', borderWidth: 1, borderColor: CORAL, borderRadius: radius.md, paddingHorizontal: 16, paddingVertical: 10 },
  emptyBtnOutlineText: { color: CORAL, fontFamily: fonts.semibold, fontSize: 14 },
  weekCard: { marginTop: 12, padding: 16, borderRadius: radius.lg, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  weekTitle: { fontSize: 13, color: colors.textMuted, fontFamily: fonts.semibold, textTransform: 'uppercase' },
  weekRow: { flexDirection: 'row', marginTop: 8 },
  weekItem: { flex: 1 },
  weekValue: { fontSize: 28, fontFamily: fonts.bold, color: colors.text },
  weekLabel: { fontSize: 13, color: colors.textSecondary },
  weekDelta: { fontSize: 12, marginTop: 2, fontFamily: fonts.semibold },
  topRow: {
    flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 12,
    borderBottomWidth: 1, borderBottomColor: colors.border,
  },
  topRank: { width: 22, fontSize: 15, fontFamily: fonts.bold, color: CORAL },
  topTitle: { flex: 1, fontSize: 15, color: colors.text },
  topRelates: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: CORAL + '14', paddingHorizontal: 8, paddingVertical: 4, borderRadius: 12 },
  topRelatesText: { fontSize: 13, color: CORAL, fontFamily: fonts.bold },
  wordsWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  wordChip: { flexDirection: 'row', gap: 4, alignItems: 'center', paddingHorizontal: 10, paddingVertical: 6, borderRadius: 14, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  wordText: { fontSize: 13, color: colors.text, fontFamily: fonts.semibold },
  wordCount: { fontSize: 12, color: colors.textMuted },
  container: { flex: 1, backgroundColor: colors.background },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  header: {
    flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 12,
    backgroundColor: colors.surface, borderBottomWidth: 1, borderBottomColor: colors.border,
  },
  backButton: { padding: 4 },
  headerTitle: { flex: 1, fontSize: 17, color: colors.text, textAlign: 'center', fontFamily: fonts.semibold },
  scroll: { padding: 16, paddingBottom: 120 },

  periodRow: { flexDirection: 'row', gap: 8 },
  periodBtn: { paddingVertical: 6, paddingHorizontal: 14, borderRadius: 16, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  periodBtnActive: { backgroundColor: CORAL, borderColor: CORAL },
  periodText: { fontSize: 13, color: colors.text },
  periodTextActive: { color: '#fff', fontFamily: fonts.semibold },

  statsRow: { flexDirection: 'row', gap: 10, marginTop: 14 },
  statCard: { flex: 1, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, paddingVertical: 14, alignItems: 'center' },
  statValue: { fontSize: 22, color: colors.text, fontFamily: fonts.bold },
  statLabel: { fontSize: 12, color: colors.textMuted, marginTop: 2 },

  sectionTitle: { fontSize: 15, color: colors.text, fontFamily: fonts.bold, marginTop: 20, marginBottom: 8 },
  chartCard: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, padding: 12 },
  bars: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'center', gap: 4, minHeight: 140 },
  // maxWidth: with only a few days the bars shouldn't stretch across the whole card
  barCol: { flex: 1, maxWidth: 44, alignItems: 'center' },
  barCount: { fontSize: 11, color: colors.textMuted, marginBottom: 2 },
  bar: { width: '100%', backgroundColor: CORAL, borderTopLeftRadius: 3, borderTopRightRadius: 3, minWidth: 4 },
  barLabel: { fontSize: 9, color: colors.textMuted, marginTop: 4 },

  friktRow: {
    flexDirection: 'row', alignItems: 'center', gap: 10,
    paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: colors.border,
  },
  friktTitle: { fontSize: 14, color: colors.text, fontFamily: fonts.semibold },
  friktMeta: { fontSize: 11, color: colors.textMuted, marginTop: 2 },
  friktStats: { alignItems: 'flex-end', gap: 4 },
  friktStat: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  friktStatText: { fontSize: 12, color: colors.textMuted },

  emptyText: { fontSize: 13, color: colors.textMuted, textAlign: 'center', paddingVertical: 24 },
});
