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
import { showToast } from '@/src/services/toast';
import { api } from '@/src/services/api';
import ScreenHeader from '@/src/components/ui/ScreenHeader';
import SegmentedControl from '@/src/components/ui/SegmentedControl';
import { useTranslation } from 'react-i18next';
import { normalizeLanguage } from '@/src/i18n';
import { formatDate } from '@/src/i18n/dates';

const CORAL = colors.coral;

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
    return formatDate(d, { month: 'short', day: 'numeric' });
  } catch { return ''; }
};

export default function CommunityDashboard() {
  const { t } = useTranslation();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [data, setData] = useState<any>(null);
  const [days, setDays] = useState(90);
  const [sort, setSort] = useState<'new' | 'top'>('new');
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await api.getCommunityDashboard(id!, days, 50, 0, sort);
      setData(res);
    } catch (e: any) {
      showToast(t('community.dashboard.couldntLoadDashboardTryAgain'), true);
      router.back();
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, [id, days, sort, router]);

  useEffect(() => { load(); }, [load]);

  const community = data?.community;
  const peakCount = (data?.frikts_by_date || []).reduce((m: number, r: any) => Math.max(m, r.count || 0), 0) || 1;

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <ScreenHeader title={community?.name || t('community.dashboard.dashboard')} />

      {isLoading ? (
        <View style={styles.center}><ActivityIndicator color={CORAL} /></View>
      ) : (
        <ScrollView
          contentContainerStyle={styles.scroll}
          refreshControl={<RefreshControl refreshing={isRefreshing} onRefresh={() => { setIsRefreshing(true); load(); }} tintColor={CORAL} />}
        >
          {/* Period */}
          <SegmentedControl
            options={PERIODS.map((p) => ({ value: String(p.days), label: `${p.days} Days` }))}
            value={String(days)}
            onChange={(v) => v && setDays(Number(v))}
            testIDPrefix="period"
          />

          {(data?.total_frikts ?? 0) === 0 ? (
            /* Empty: the only useful thing to do is share the link */
            <View style={styles.emptyCard} data-testid="dashboard-empty">
              <Ionicons name="megaphone-outline" size={28} color={CORAL} />
              <Text style={styles.emptyTitle}>{t('community.dashboard.shareYourLinkToGet')}</Text>
              <Text style={styles.emptyUrl}>{(data?.share_url || '').replace('https://', '')}</Text>
              <View style={styles.emptyActions}>
                <TouchableOpacity
                  style={styles.emptyBtn}
                  onPress={() => Share.share({ message: t('community.ready.shareMessage', { name: data?.name, url: data?.share_url, lng: normalizeLanguage(data?.language) || undefined }), url: data?.share_url })}
                >
                  <Ionicons name="share-outline" size={16} color={colors.onButton} />
                  <Text style={styles.emptyBtnText}>{t('community.dashboard.shareLink')}</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.emptyBtnOutline} onPress={() => router.push(`/community-ready/${id}`)}>
                  <Ionicons name="qr-code-outline" size={16} color={CORAL} />
                  <Text style={styles.emptyBtnOutlineText}>{t('community.dashboard.qr')}</Text>
                </TouchableOpacity>
              </View>
            </View>
          ) : (
            <>
              {/* This week vs last week */}
              <View style={styles.weekCard}>
                <Text style={styles.weekTitle}>{t('community.dashboard.thisWeek')}</Text>
                <View style={styles.weekRow}>
                  {[
                    { label: t('community.dashboard.newFrikts'), now: data?.this_week?.frikts ?? 0, before: data?.last_week?.frikts ?? 0 },
                    { label: 'relates', now: data?.this_week?.relates ?? 0, before: data?.last_week?.relates ?? 0 },
                  ].map((m) => (
                    <View key={m.label} style={styles.weekItem}>
                      <Text style={styles.weekValue}>{m.now}</Text>
                      <Text style={styles.weekLabel}>{m.label}</Text>
                      <Text style={[styles.weekDelta, { color: m.now >= m.before ? colors.green : colors.error }]}>
                        {m.now === m.before ? t('community.dashboard.sameAsLastWeek') : `${m.now > m.before ? '↑' : '↓'} ${Math.abs(m.now - m.before)} vs last week`}
                      </Text>
                    </View>
                  ))}
                </View>
              </View>

              {/* Top issues: what people relate to most */}
              <Text style={styles.sectionTitle}>{t('community.dashboard.topIssues')}</Text>
              {(data?.top_frikts || []).length === 0 ? (
                <Text style={styles.emptyText}>
                  {community?.read_mode === 'owner'
                    ? t('community.dashboard.inASuggestionBoxPeople')
                    : t('community.dashboard.noRelatesYetWhenPeople')}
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
                  <Text style={styles.sectionTitle}>{t('community.dashboard.whatKeepsComingUp')}</Text>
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
                  <Text style={styles.statLabel}>{t('community.dashboard.frikts')}</Text>
                </View>
                <View style={styles.statCard}>
                  <Text style={styles.statValue}>{data?.period_relates ?? data?.total_relates ?? 0}</Text>
                  <Text style={styles.statLabel}>{t('community.dashboard.relates')}</Text>
                </View>
                <View style={styles.statCard}>
                  <Text style={styles.statValue}>{data?.participants ?? 0}</Text>
                  <Text style={styles.statLabel}>{t('community.dashboard.people')}</Text>
                </View>
              </View>
            </>
          )}

          {/* Bar chart */}
          <Text style={styles.sectionTitle}>{t('community.dashboard.friktsOverTime')}</Text>
          <View style={styles.chartCard}>
            {(data?.frikts_by_date || []).length === 0 ? (
              <Text style={styles.emptyText}>{t('community.dashboard.noFriktsInThisPeriod')}</Text>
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
          <Text style={styles.sectionTitle}>{t('community.dashboard.latestFrikts')}</Text>
          <SegmentedControl
            options={[
              { value: 'new', label: t('community.detail.new') },
              { value: 'top', label: t('community.detail.top') },
            ]}
            value={sort}
            onChange={(v) => v && setSort(v as 'new' | 'top')}
            style={{ marginBottom: 8 }}
            testIDPrefix="dashboard-sort"
          />
          {(data?.frikts || []).length === 0 ? (
            <Text style={styles.emptyText}>{t('community.dashboard.noRecentFrikts')}</Text>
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
                    {fmtDate(f.created_at)} · {f.author_name || t('community.dashboard.anon')}
                    {f.source === 'web' ? t('community.dashboard.web') : ''}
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
  emptyCard: { alignItems: 'center', padding: 20, marginTop: 12, borderRadius: 28, backgroundColor: colors.card, gap: 8 },
  emptyTitle: { fontSize: 17, fontWeight: '700', color: colors.text, textAlign: 'center' },
  emptyUrl: { fontSize: 15, color: colors.textSecondary },
  emptyActions: { flexDirection: 'row', gap: 10, marginTop: 6 },
  emptyBtn: { flexDirection: 'row', gap: 6, alignItems: 'center', backgroundColor: colors.button, borderRadius: 22, paddingHorizontal: 18, minHeight: 44 },
  emptyBtnText: { color: colors.onButton, fontWeight: '600', fontSize: 17 },
  emptyBtnOutline: { flexDirection: 'row', gap: 6, alignItems: 'center', backgroundColor: colors.fill, borderRadius: 22, paddingHorizontal: 18, minHeight: 44 },
  emptyBtnOutlineText: { color: colors.label, fontWeight: '600', fontSize: 17 },
  weekCard: { marginTop: 12, padding: 18, borderRadius: 28, backgroundColor: colors.card },
  weekTitle: { fontSize: 15, color: colors.secondary, fontWeight: '600' },
  weekRow: { flexDirection: 'row', marginTop: 8 },
  weekItem: { flex: 1 },
  weekValue: { fontSize: 28, lineHeight: 34, fontWeight: '700', color: colors.label },
  weekLabel: { fontSize: 13, color: colors.textSecondary },
  weekDelta: { fontSize: 13, marginTop: 2, fontWeight: '600' },
  topRow: {
    flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 12,
    borderBottomWidth: 1, borderBottomColor: colors.border,
  },
  topRank: { width: 22, fontSize: 15, fontWeight: '700', color: colors.accentText },
  topTitle: { flex: 1, fontSize: 15, color: colors.text },
  topRelates: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: colors.tint, paddingHorizontal: 8, paddingVertical: 4, borderRadius: 12 },
  topRelatesText: { fontSize: 13, color: colors.accentText, fontWeight: '700' },
  wordsWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  wordChip: { flexDirection: 'row', gap: 4, alignItems: 'center', paddingHorizontal: 10, paddingVertical: 6, borderRadius: 14, backgroundColor: colors.card },
  wordText: { fontSize: 13, color: colors.text, fontWeight: '600' },
  wordCount: { fontSize: 13, color: colors.secondary },
  container: { flex: 1, backgroundColor: colors.bg },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  header: {
    flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 12,
    backgroundColor: colors.surface, borderBottomWidth: 1, borderBottomColor: colors.border,
  },
  backButton: { padding: 4 },
  headerTitle: { flex: 1, fontSize: 17, color: colors.text, textAlign: 'center', fontWeight: '600' },
  scroll: { paddingHorizontal: 16, paddingTop: 4, paddingBottom: 120 },

  periodRow: { flexDirection: 'row', gap: 8 },
  periodBtn: { paddingVertical: 6, paddingHorizontal: 14, borderRadius: 16, backgroundColor: colors.surface },
  periodBtnActive: { backgroundColor: colors.button, borderColor: colors.coral },
  periodText: { fontSize: 13, color: colors.text },
  periodTextActive: { color: colors.onButton, fontWeight: '600' },

  statsRow: { flexDirection: 'row', gap: 10, marginTop: 14 },
  statCard: { flex: 1, backgroundColor: colors.card, borderRadius: 22, paddingVertical: 14, alignItems: 'center' },
  statValue: { fontSize: 20, lineHeight: 25, color: colors.label, fontWeight: '700' },
  statLabel: { fontSize: 13, color: colors.secondary, marginTop: 2 },

  sectionTitle: { fontSize: 20, lineHeight: 25, color: colors.label, fontWeight: '600', marginTop: 22, marginBottom: 10 },
  chartCard: { backgroundColor: colors.card, borderRadius: 28, padding: 16 },
  bars: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'center', gap: 4, minHeight: 140 },
  // maxWidth: with only a few days the bars shouldn't stretch across the whole card
  barCol: { flex: 1, maxWidth: 44, alignItems: 'center' },
  barCount: { fontSize: 11, color: colors.secondary, marginBottom: 2 },
  bar: { width: '100%', backgroundColor: colors.button, borderTopLeftRadius: 6, borderTopRightRadius: 6, minWidth: 4 },
  barLabel: { fontSize: 11, color: colors.secondary, marginTop: 4 },

  friktRow: {
    flexDirection: 'row', alignItems: 'center', gap: 10,
    paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: colors.border,
  },
  friktTitle: { fontSize: 15, color: colors.text, fontWeight: '600' },
  friktMeta: { fontSize: 13, color: colors.secondary, marginTop: 2 },
  friktStats: { alignItems: 'flex-end', gap: 4 },
  friktStat: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  friktStatText: { fontSize: 13, color: colors.secondary },

  emptyText: { fontSize: 13, color: colors.secondary, textAlign: 'center', paddingVertical: 24 },
});
