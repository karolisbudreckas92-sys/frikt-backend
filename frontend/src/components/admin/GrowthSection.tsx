import React, { useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { colors } from '@/src/theme/colors';

/**
 * Admin > Overview: is the launch working? Per day: new guests, sign-ups, first frikts, active
 * people and the ones who came back, plus three conversions for the whole period.
 */
type Row = { date: string; guests: number; signups: number; first_posts: number; active: number; returning: number };

const RANGES = [7, 14, 30];

const pctText = (v: number | null | undefined) => (v === null || v === undefined ? '—' : `${v}%`);

const dayLabel = (iso: string) => {
  const d = new Date(`${iso}T12:00:00Z`);
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
};

export default function GrowthSection({
  funnel,
  days,
  onChangeDays,
  loading,
  failed,
  onRetry,
}: {
  funnel: any | null;
  days: number;
  onChangeDays: (d: number) => void;
  loading: boolean;
  failed: boolean;
  onRetry: () => void;
}) {
  const [showHelp, setShowHelp] = useState(false);
  const rows: Row[] = funnel?.rows ? [...funnel.rows].reverse() : [];
  const conv = funnel?.conversions || {};
  const totals = funnel?.totals || {};
  const defs = funnel?.definitions || {};

  return (
    <View testID="admin-growth">
      <View style={styles.titleRow}>
        <Text style={styles.title}>Growth</Text>
        <View style={styles.ranges}>
          {RANGES.map((d) => (
            <TouchableOpacity
              key={d}
              onPress={() => onChangeDays(d)}
              style={[styles.chip, d === days && styles.chipOn]}
              accessibilityRole="button"
              accessibilityState={{ selected: d === days }}
              testID={`growth-range-${d}`}
            >
              <Text style={[styles.chipText, d === days && styles.chipTextOn]}>{d} days</Text>
            </TouchableOpacity>
          ))}
        </View>
      </View>

      {failed ? (
        <View style={styles.card}>
          <Text style={styles.muted}>Couldn't load the growth numbers.</Text>
          <TouchableOpacity onPress={onRetry} accessibilityRole="button" style={styles.retry}>
            <Text style={styles.retryText}>Try Again</Text>
          </TouchableOpacity>
        </View>
      ) : loading && !funnel ? (
        <View style={styles.card}><ActivityIndicator color={colors.coral} /></View>
      ) : funnel ? (
        <>
          <View style={styles.convRow}>
            <View style={styles.convCard} accessible accessibilityLabel={`Sign-ups who posted: ${pctText(conv.signup_to_first_post_pct)}`}>
              <Text style={styles.convValue}>{pctText(conv.signup_to_first_post_pct)}</Text>
              <Text style={styles.convLabel}>Sign-ups who posted</Text>
            </View>
            <View style={styles.convCard} accessible accessibilityLabel={`Guests who saved their account: ${pctText(conv.guest_to_account_pct)}`}>
              <Text style={styles.convValue}>{pctText(conv.guest_to_account_pct)}</Text>
              <Text style={styles.convLabel}>Guests who saved</Text>
            </View>
            <View style={styles.convCard} accessible accessibilityLabel={`New people who came back: ${pctText(conv.new_people_who_came_back_pct)}`}>
              <Text style={styles.convValue}>{pctText(conv.new_people_who_came_back_pct)}</Text>
              <Text style={styles.convLabel}>New people who came back</Text>
            </View>
          </View>

          <View style={styles.card}>
            <View style={[styles.row, styles.head]}>
              <Text style={[styles.cell, styles.dayCell, styles.headText]}>Day</Text>
              <Text style={[styles.cell, styles.headText]}>Guests</Text>
              <Text style={[styles.cell, styles.headText]}>Sign-ups</Text>
              <Text style={[styles.cell, styles.headText]}>1st frikt</Text>
              <Text style={[styles.cell, styles.headText]}>Active</Text>
              <Text style={[styles.cell, styles.headText]}>Back</Text>
            </View>
            {rows.map((r) => (
              <View key={r.date} style={styles.row} testID={`growth-row-${r.date}`}>
                <Text style={[styles.cell, styles.dayCell]}>{dayLabel(r.date)}</Text>
                <Text style={styles.cell}>{r.guests}</Text>
                <Text style={styles.cell}>{r.signups}</Text>
                <Text style={styles.cell}>{r.first_posts}</Text>
                <Text style={styles.cell}>{r.active}</Text>
                <Text style={styles.cell}>{r.returning}</Text>
              </View>
            ))}
            <View style={[styles.row, styles.totalRow]}>
              <Text style={[styles.cell, styles.dayCell, styles.totalText]}>Total</Text>
              <Text style={[styles.cell, styles.totalText]}>{totals.guests ?? 0}</Text>
              <Text style={[styles.cell, styles.totalText]}>{totals.signups ?? 0}</Text>
              <Text style={[styles.cell, styles.totalText]}>{totals.first_posts ?? 0}</Text>
              <Text style={[styles.cell, styles.totalText]}>{totals.active_people ?? 0}</Text>
              <Text style={[styles.cell, styles.totalText]}> </Text>
            </View>
          </View>

          <TouchableOpacity onPress={() => setShowHelp((v) => !v)} style={styles.helpLink} accessibilityRole="button">
            <Text style={styles.helpLinkText}>{showHelp ? 'Hide' : 'What do these numbers mean?'}</Text>
          </TouchableOpacity>
          {showHelp ? (
            <View style={styles.card}>
              {['guests', 'signups', 'first_posts', 'active', 'returning', 'signup_to_first_post_pct', 'guest_to_account_pct', 'new_people_who_came_back_pct'].map((k) => (
                <Text key={k} style={styles.help}>
                  <Text style={styles.helpTerm}>{{
                    guests: 'Guests', signups: 'Sign-ups', first_posts: '1st frikt', active: 'Active', returning: 'Back',
                    signup_to_first_post_pct: 'Sign-ups who posted', guest_to_account_pct: 'Guests who saved', new_people_who_came_back_pct: 'New people who came back',
                  }[k]}: </Text>
                  {defs[k]}
                </Text>
              ))}
            </View>
          ) : null}
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  titleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 4, marginBottom: 12 },
  title: { fontSize: 15, fontWeight: '600', color: colors.secondary, letterSpacing: 0.5 },
  ranges: { flexDirection: 'row', gap: 6 },
  chip: { minHeight: 32, paddingHorizontal: 12, borderRadius: 16, backgroundColor: colors.fill, justifyContent: 'center' },
  chipOn: { backgroundColor: colors.button },
  chipText: { fontSize: 13, color: colors.label },
  chipTextOn: { color: colors.onButton, fontWeight: '600' },
  convRow: { flexDirection: 'row', gap: 8 },
  convCard: { flex: 1, backgroundColor: colors.card, borderRadius: 20, paddingVertical: 14, paddingHorizontal: 10, alignItems: 'center' },
  convValue: { fontSize: 24, lineHeight: 30, fontWeight: '700', color: colors.label },
  convLabel: { fontSize: 12, lineHeight: 16, color: colors.secondary, textAlign: 'center', marginTop: 2 },
  card: { backgroundColor: colors.card, borderRadius: 20, marginTop: 10, padding: 14 },
  row: { flexDirection: 'row', alignItems: 'center', minHeight: 34 },
  head: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.separator, paddingBottom: 6, marginBottom: 2 },
  headText: { fontSize: 11, color: colors.secondary, fontWeight: '600' },
  cell: { flex: 1, fontSize: 14, color: colors.label, textAlign: 'center' },
  dayCell: { flex: 1.4, textAlign: 'left' },
  totalRow: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.separator, marginTop: 4, paddingTop: 4 },
  totalText: { fontWeight: '700' },
  muted: { fontSize: 15, color: colors.secondary },
  retry: { marginTop: 10, alignSelf: 'flex-start', minHeight: 36, justifyContent: 'center' },
  retryText: { fontSize: 15, fontWeight: '600', color: colors.accentText },
  helpLink: { minHeight: 36, justifyContent: 'center', marginTop: 4 },
  helpLinkText: { fontSize: 14, color: colors.accentText },
  help: { fontSize: 13, lineHeight: 18, color: colors.secondary, marginBottom: 6 },
  helpTerm: { fontWeight: '600', color: colors.label },
});
