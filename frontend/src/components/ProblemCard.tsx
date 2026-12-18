import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet, Share } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors } from '../theme/colors';
import { formatTimeAgo } from '../utils/formatTimeAgo';
import CategoryChip from './ui/CategoryChip';
import { tapHaptic } from '../services/haptics';
import { useAuth } from '../context/AuthContext';
import { useTranslation } from 'react-i18next';

interface Problem {
  id: string;
  user_id?: string;
  title: string;
  category_id?: string;
  category_name: string;
  category_color: string;
  relates_count: number;
  comments_count: number;
  when_happens?: string | null;
  created_at: string;
  user_has_related: boolean;
  is_local?: boolean;
  community_name?: string | null;
}

interface ProblemCardProps {
  problem: Problem;
  onPress: () => void;
  onRelate: () => void;
  /** First-time tip under the heart: "Tap if this bugs you too" */
  showRelateHint?: boolean;
  onRelateHintDone?: () => void;
  // Inside a community screen the tag is redundant (you already know where you are)
  hideCommunityTag?: boolean;
}

/** Feed card: chip + time (+ community), title, snippet, Relate · Comments · Share. */
export default function ProblemCard({ problem, onPress, onRelate, hideCommunityTag = false, showRelateHint = false, onRelateHintDone }: ProblemCardProps) {
  const { t } = useTranslation();
  const { user } = useAuth();
  // Nobody can relate to their own frikt: the owner sees the count without a button
  const isMine = !!user && !!problem.user_id && problem.user_id === user.id;
  const timeAgo = formatTimeAgo(problem.created_at);
  const snippet = (problem.when_happens || '').trim();
  const related = problem.user_has_related;
  const showCategory = !(problem.is_local && (!problem.category_id || problem.category_id === 'local'));
  const communityLabel = problem.is_local && !hideCommunityTag ? problem.community_name || t('frikt.card.community') : null;

  const share = () => {
    // Global frikts have a public page on frikt.com
    Share.share({ message: t('frikt.card.shareText', { title: problem.title, url: `https://frikt.com/f/${problem.id}` }) }).catch(() => {});
  };

  return (
    <TouchableOpacity
      style={styles.card}
      onPress={onPress}
      activeOpacity={0.85}
      accessibilityRole="button"
      accessibilityLabel={problem.title}
      accessibilityHint={t('frikt.card.opensTheFrikt')}
    >
      <View style={styles.meta}>
        {showCategory ? <CategoryChip categoryId={problem.category_id} name={problem.category_name} /> : null}
        <Text style={styles.time}>
          {timeAgo}
          {communityLabel ? ' · ' : ''}
          {communityLabel ? <Text style={styles.community}>{communityLabel}</Text> : null}
        </Text>
      </View>

      <Text style={styles.title} numberOfLines={2}>{problem.title}</Text>
      {snippet ? (
        <Text style={styles.snippet} numberOfLines={2}>{snippet}</Text>
      ) : null}

      <View style={styles.actions}>
        {isMine ? (
          <View
            style={styles.countOnly}
            accessible
            accessibilityLabel={t('frikt.card.relatesToYourFrikt', { count: problem.relates_count })}
            testID={`relate-count-${problem.id}`}
          >
            <Ionicons name="heart-outline" size={20} color={colors.secondary} />
            <Text style={styles.pillText}>{problem.relates_count}</Text>
          </View>
        ) : (
        <TouchableOpacity
          style={[styles.pill, related && styles.pillActive]}
          onPress={() => {
            tapHaptic();
            onRelateHintDone?.();
            onRelate();
          }}
          accessibilityRole="button"
          accessibilityLabel={t('frikt.card.relateAction', { count: problem.relates_count })}
          accessibilityState={{ selected: related }}
          testID={`relate-${problem.id}`}
        >
          <Ionicons name={related ? 'heart' : 'heart-outline'} size={20} color={related ? colors.coral : colors.secondary} />
          {problem.relates_count > 0 ? (
            <Text style={[styles.pillText, related && styles.pillTextActive]}>{problem.relates_count}</Text>
          ) : null}
        </TouchableOpacity>
        )}

        <TouchableOpacity
          style={styles.pill}
          onPress={onPress}
          accessibilityRole="button"
          accessibilityLabel={`${problem.comments_count} comments`}
        >
          <Ionicons name="chatbubble-outline" size={18} color={colors.secondary} />
          {problem.comments_count > 0 ? <Text style={styles.pillText}>{problem.comments_count}</Text> : null}
        </TouchableOpacity>

        <View style={{ flex: 1 }} />

        {!problem.is_local ? (
          <TouchableOpacity style={styles.shareCircle} onPress={share} accessibilityRole="button" accessibilityLabel={t('common.share')}>
            <Ionicons name="share-outline" size={20} color={colors.secondary} />
          </TouchableOpacity>
        ) : null}
      </View>

      {showRelateHint && !isMine ? (
        <TouchableOpacity
          style={styles.hint}
          onPress={onRelateHintDone}
          hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
          accessibilityRole="button"
          accessibilityLabel={t('frikt.card.tipTapTheHeartIf')}
          testID={`relate-hint-${problem.id}`}
        >
          <Ionicons name="arrow-up" size={13} color={colors.accentText} />
          <Text style={styles.hintText}>{t('frikt.card.tapIfThisBugsYou')}</Text>
        </TouchableOpacity>
      ) : null}
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.card,
    marginHorizontal: 16,
    marginTop: 12,
    borderRadius: 28,
    paddingTop: 18,
    paddingHorizontal: 18,
    paddingBottom: 14,
  },
  meta: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8 },
  time: { fontSize: 13, lineHeight: 18, color: colors.secondary },
  community: { color: colors.accentText, fontWeight: '600' },
  title: { fontSize: 17, lineHeight: 22, fontWeight: '600', color: colors.label, marginTop: 10 },
  snippet: { fontSize: 15, lineHeight: 20, color: colors.secondary, marginTop: 6 },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 14 },
  pill: {
    minHeight: 44,
    minWidth: 52,
    paddingHorizontal: 16,
    borderRadius: 22,
    backgroundColor: colors.fill,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  hint: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    alignSelf: 'flex-start',
    marginTop: 10,
    marginLeft: 10,
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 16,
    backgroundColor: colors.tint,
  },
  hintText: { fontSize: 13, lineHeight: 18, fontWeight: '600', color: colors.accentText },
  // The owner's own count: no pill, so it doesn't look tappable
  countOnly: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 6, paddingLeft: 6, paddingRight: 10 },
  pillActive: { backgroundColor: colors.tint },
  pillText: { fontSize: 15, fontWeight: '600', color: colors.secondary },
  pillTextActive: { color: colors.accentText },
  shareCircle: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.fill, alignItems: 'center', justifyContent: 'center' },
});
