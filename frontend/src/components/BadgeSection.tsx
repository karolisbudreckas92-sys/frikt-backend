import React, { useState, useEffect } from 'react';
import { 
  View, 
  Text, 
  TouchableOpacity, 
  Modal, 
  StyleSheet, 
  ScrollView, 
  ActivityIndicator,
  SafeAreaView,
  Dimensions 
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { api } from '@/src/services/api';
import { parseUTCDate } from '@/src/utils/formatTimeAgo';
import { fonts } from '@/src/theme/colors';
import { colors as theme } from '@/src/theme/colors';
import { badgeIconName } from './ui/BadgeIcon';
import { Row } from './ui/GroupedList';
import { useTranslation } from 'react-i18next';
import i18n, { currentLanguage, useLanguage } from '@/src/i18n';
import { formatDate } from '@/src/i18n/dates';
import { categoryName } from './ui/CategoryChip';

const { width } = Dimensions.get('window');
const BADGE_SIZE = (width - 80) / 4;

const colors = {
  ...theme,
  background: theme.bg,
  cardBg: theme.card,
  surface: theme.fill,
  primary: theme.coral,
  textPrimary: theme.label,
  textSecondary: theme.secondary,
  textMuted: theme.secondary,
  border: theme.separator,
  unlocked: theme.coral,
  locked: theme.secondary,
};

interface Badge {
  badge_id: string;
  name: string;
  icon: string;
  category: string;
  threshold: number | null;
  description?: string;
  requirement?: string;
  unlocked?: boolean;
  unlocked_at?: string;
  progress?: { current: number; target: number } | null;
}

interface BadgeData {
  unlocked: Badge[];
  locked: Badge[];
  total_unlocked: number;
  total_possible: number;
  stats: any;
}

// Badge category definitions with exact order
const BADGE_CATEGORIES = [
  { id: 'streaks', titleKey: 'profile.badges.catStreaks', subtitleKey: 'profile.badges.catStreaksSub',
    badgeIds: ['streak_2', 'streak_7', 'streak_14', 'streak_30', 'streak_100'] },
  { id: 'explorer', titleKey: 'profile.badges.catExplorer', subtitleKey: 'profile.badges.catExplorerSub',
    badgeIds: ['explorer_3', 'explorer_25', 'explorer_100'] },
  { id: 'relater', titleKey: 'profile.badges.catRelater', subtitleKey: 'profile.badges.catRelaterSub',
    badgeIds: ['relater_1', 'relater_10', 'relater_50', 'relater_200', 'relater_500'] },
  { id: 'creator', titleKey: 'profile.badges.catCreator', subtitleKey: 'profile.badges.catCreatorSub',
    badgeIds: ['creator_1', 'creator_5', 'creator_10', 'drama_influencer', 'universal_problem'] },
  { id: 'commenter', titleKey: 'profile.badges.catCommenter', subtitleKey: 'profile.badges.catCommenterSub',
    badgeIds: ['commenter_1', 'commenter_10', 'commenter_25'] },
  { id: 'impact', titleKey: 'profile.badges.catImpact', subtitleKey: 'profile.badges.catImpactSub',
    badgeIds: ['impact_5', 'impact_25', 'impact_100'] },
  { id: 'special', titleKey: 'profile.badges.catSpecial', subtitleKey: 'profile.badges.catSpecialSub',
    badgeIds: ['follow_5', 'og_member', 'early_frikter'] },
  { id: 'category_specialist', titleKey: 'profile.badges.catSpecialist', subtitleKey: 'profile.badges.catSpecialistSub',
    badgeIds: [] as string[] }, // Will be populated dynamically based on user's posts
] as const;

// All category badge IDs
const CATEGORY_BADGE_IDS = [
  'category_money_apprentice', 'category_money_master',
  'category_work_apprentice', 'category_work_master',
  'category_health_apprentice', 'category_health_master',
  'category_home_apprentice', 'category_home_master',
  'category_tech_apprentice', 'category_tech_master',
  'category_school_apprentice', 'category_school_master',
  'category_relationships_apprentice', 'category_relationships_master',
  'category_travel_apprentice', 'category_travel_master',
  'category_services_apprentice', 'category_services_master'
];

// Hidden badges that should only appear when unlocked
const HIDDEN_UNTIL_UNLOCKED = ['drama_influencer', 'universal_problem'];

// How to get a badge / why you got it, written from the badge's id (streak_7, relater_50,
// category_money_master...) so each language has a handful of sentences, not one per badge
function badgeCopy(badgeId: string): { how: string; why: string } | null {
  const count = parseInt(badgeId.split('_').pop() || '', 10);
  const t = i18n.t.bind(i18n);
  if (badgeId.startsWith('streak_')) return { how: t('profile.badges.req.streakHow', { count }), why: t('profile.badges.req.streakWhy', { count }) };
  if (badgeId.startsWith('explorer_')) {
    return { how: t('profile.badges.req.explorerHow', { count }), why: count <= 3 ? t('profile.badges.req.explorerWhyOpened', { count }) : t('profile.badges.req.explorerWhyExplored', { count }) };
  }
  if (badgeId.startsWith('relater_')) {
    return count === 1
      ? { how: t('profile.badges.req.relaterFirstHow'), why: t('profile.badges.req.relaterFirstWhy') }
      : { how: t('profile.badges.req.relaterHow', { count }), why: t('profile.badges.req.relaterWhy', { count }) };
  }
  if (badgeId.startsWith('creator_')) {
    return count === 1
      ? { how: t('profile.badges.req.creatorFirstHow'), why: t('profile.badges.req.creatorFirstWhy') }
      : { how: t('profile.badges.req.creatorHow', { count }), why: t('profile.badges.req.creatorWhy', { count }) };
  }
  if (badgeId === 'drama_influencer') return { how: t('profile.badges.req.viralHow', { count: 20 }), why: t('profile.badges.req.viralWhy', { count: 20 }) };
  if (badgeId === 'universal_problem') return { how: t('profile.badges.req.viralHow', { count: 50 }), why: t('profile.badges.req.viralWhy', { count: 50 }) };
  if (badgeId.startsWith('commenter_')) {
    return count === 1
      ? { how: t('profile.badges.req.commenterFirstHow'), why: t('profile.badges.req.commenterFirstWhy') }
      : { how: t('profile.badges.req.commenterHow', { count }), why: t('profile.badges.req.commenterWhy', { count }) };
  }
  if (badgeId === 'follow_5') return { how: t('profile.badges.req.followHow', { count: 5 }), why: t('profile.badges.req.followWhy', { count: 5 }) };
  if (badgeId.startsWith('impact_')) return { how: t('profile.badges.req.impactHow', { count }), why: t('profile.badges.req.impactWhy', { count }) };
  if (badgeId === 'og_member') return { how: t('profile.badges.req.ogHow'), why: t('profile.badges.req.ogWhy') };
  if (badgeId === 'early_frikter') return { how: t('profile.badges.req.earlyHow'), why: t('profile.badges.req.earlyWhy') };
  const category = /^category_([a-z]+)_(apprentice|master)$/.exec(badgeId);
  if (category) {
    const name = categoryName(category[1]);
    // Spanish writes the category in lower case inside the sentence ("sobre dinero")
    const params = { category: currentLanguage() === 'es' ? name.toLowerCase() : name };
    return category[2] === 'apprentice'
      ? { how: t('profile.badges.req.apprenticeHow', params), why: t('profile.badges.req.apprenticeWhy', params) }
      : { how: t('profile.badges.req.masterHow', params), why: t('profile.badges.req.masterWhy', params) };
  }
  return null;
}

// Get requirement text for a badge
function getBadgeText(badge: Badge | null): { title: string; text: string } {
  if (!badge) {
    return { title: '', text: '' };
  }
  
  const req = badgeCopy(badge.badge_id);
  
  if (badge.unlocked) {
    return {
      title: i18n.t('profile.badges.youEarnedThisBecause'),
      text: req?.why || badge.description || i18n.t('profile.badges.youCompletedTheRequiredAction')
    };
  } else {
    return {
      title: i18n.t('profile.badges.howToUnlock'),
      text: req?.how || badge.requirement || i18n.t('profile.badges.completeTheRequiredAction')
    };
  }
}

// Badge Component
function BadgeItem({ badge, onPress }: { badge: Badge; onPress: () => void }) {
  const { t } = useTranslation();
  if (!badge) return null;
  
  const isUnlocked = badge.unlocked === true;
  const progress = badge.progress;
  const progressPercent = progress && progress.target > 0 
    ? Math.min(100, (progress.current / progress.target) * 100) 
    : 0;
  
  return (
    <TouchableOpacity style={styles.badgeContainer} onPress={onPress}>
      <View style={[
        styles.badgeIcon,
        isUnlocked ? styles.badgeIconUnlocked : styles.badgeIconLocked
      ]}>
        {isUnlocked ? (
          <Ionicons name={badgeIconName(badge)} size={26} color={colors.onButton} />
        ) : (
          <View style={styles.lockedBadge}>
            <Ionicons name={badgeIconName(badge)} size={26} color={colors.secondary} />
            <View style={styles.lockOverlay}>
              <Ionicons name="lock-closed" size={14} color="#9CA3AF" />
            </View>
          </View>
        )}
      </View>
      
      <Text style={[
        styles.badgeLabel,
        !isUnlocked && styles.badgeLabelLocked
      ]} numberOfLines={2}>
        {badge.name || t('profile.badges.badge')}
      </Text>
      
      {/* Progress bar for locked badges */}
      {!isUnlocked && progress && progress.target > 0 && (
        <View style={styles.miniProgressContainer}>
          <View style={styles.miniProgressBar}>
            <View style={[styles.miniProgressFill, { width: `${progressPercent}%` }]} />
          </View>
          <Text style={styles.miniProgressText}>
            {progress.current}/{progress.target}
          </Text>
        </View>
      )}
    </TouchableOpacity>
  );
}

// Badge Detail Content
function BadgeDetailContent({ badge, onClose }: { badge: Badge; onClose: () => void }) {
  const { t } = useTranslation();
  if (!badge) return null;
  
  const isUnlocked = badge.unlocked === true;
  const badgeText = getBadgeText(badge);
  const progress = badge.progress;
  const progressPercent = progress && progress.target > 0 
    ? Math.min(100, (progress.current / progress.target) * 100) 
    : 0;
  
  return (
    <View style={styles.detailContent}>
      <View style={[
        styles.detailBadgeIcon,
        isUnlocked ? styles.badgeIconUnlocked : styles.badgeIconLocked
      ]}>
        {isUnlocked ? (
          <Ionicons name={badgeIconName(badge)} size={44} color={colors.onButton} />
        ) : (
          <Ionicons name="lock-closed" size={40} color="#9CA3AF" />
        )}
      </View>
      
      <Text style={styles.detailTitle}>{badge.name || t('profile.badges.badge')}</Text>
      
      <View style={styles.requirementBox}>
        <Text style={[
          styles.requirementLabel,
          isUnlocked ? styles.requirementLabelUnlocked : styles.requirementLabelLocked
        ]}>
          {badgeText.title}
        </Text>
        <Text style={styles.requirementText}>
          {badgeText.text}
        </Text>
      </View>

      {isUnlocked && badge.unlocked_at && (
        <Text style={styles.detailDate}>
          {t('profile.badges.earnedOn', { date: formatDate(parseUTCDate(badge.unlocked_at)) })}
        </Text>
      )}

      {!isUnlocked && progress && progress.target > 0 && (
        <View style={styles.progressContainer}>
          <View style={styles.progressBar}>
            <View style={[styles.progressFill, { width: `${progressPercent}%` }]} />
          </View>
          <Text style={styles.progressText}>
            {t('profile.badges.progress', { current: progress.current, target: progress.target })}
          </Text>
        </View>
      )}

      <TouchableOpacity style={styles.detailCloseButton} onPress={onClose}>
        <Text style={styles.detailCloseText}>{t('profile.badges.gotIt')}</Text>
      </TouchableOpacity>
    </View>
  );
}

// Summary Header with progress
function SummaryHeader({ totalUnlocked, totalPossible }: { totalUnlocked: number; totalPossible: number }) {
  const { t } = useTranslation();
  const progressPercent = totalPossible > 0 ? (totalUnlocked / totalPossible) * 100 : 0;
  
  return (
    <View style={styles.summaryContainer}>
      <Text style={styles.summaryText}>
        {t('profile.badges.earnedCount', { earned: totalUnlocked, total: totalPossible })}
      </Text>
      <View style={styles.summaryProgressBar}>
        <View style={[styles.summaryProgressFill, { width: `${progressPercent}%` }]} />
      </View>
    </View>
  );
}

// Category Section
function CategorySection({ 
  title, 
  subtitle, 
  badges, 
  onBadgePress 
}: { 
  title: string; 
  subtitle: string; 
  badges: Badge[]; 
  onBadgePress: (badge: Badge) => void;
}) {
  if (badges.length === 0) return null;
  
  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>{title}</Text>
      <Text style={styles.sectionSubtitle}>{subtitle}</Text>
      <View style={styles.badgeGrid}>
        {badges.map((badge) => (
          <BadgeItem 
            key={badge.badge_id} 
            badge={badge}
            onPress={() => onBadgePress(badge)}
          />
        ))}
      </View>
    </View>
  );
}

// Full Badges Screen Modal
function BadgesModal({ 
  visible, 
  onClose, 
  badgeData 
}: { 
  visible: boolean; 
  onClose: () => void; 
  badgeData: BadgeData | null;
}) {
  const { t } = useTranslation();
  const [selectedBadge, setSelectedBadge] = useState<Badge | null>(null);

  if (!badgeData) return null;

  // Create a map of all badges for easy lookup
  const allBadgesMap: Record<string, Badge> = {};
  
  (badgeData.unlocked || []).forEach(badge => {
    allBadgesMap[badge.badge_id] = { ...badge, unlocked: true };
  });
  
  (badgeData.locked || []).forEach(badge => {
    allBadgesMap[badge.badge_id] = { ...badge, unlocked: false };
  });

  // Get badges for a category, filtering out hidden ones if not unlocked
  const getBadgesForCategory = (badgeIds: readonly string[]): Badge[] => {
    return badgeIds
      .map(id => allBadgesMap[id])
      .filter(badge => {
        if (!badge) return false;
        // Hide certain badges until unlocked
        if (HIDDEN_UNTIL_UNLOCKED.includes(badge.badge_id) && !badge.unlocked) {
          return false;
        }
        return true;
      });
  };

  // Get category badges that user has interacted with
  const getCategorySpecialistBadges = (): Badge[] => {
    const categoryBadges: Badge[] = [];
    const categories = ['money', 'work', 'health', 'home', 'tech', 'school', 'relationships', 'travel', 'services'];
    
    categories.forEach(cat => {
      const apprenticeId = `category_${cat}_apprentice`;
      const masterId = `category_${cat}_master`;
      const apprentice = allBadgesMap[apprenticeId];
      const master = allBadgesMap[masterId];
      
      // Show category badges if user has made any progress OR has unlocked any
      const hasProgress = apprentice?.progress && apprentice.progress.current > 0;
      const hasUnlocked = apprentice?.unlocked || master?.unlocked;
      
      if (hasProgress || hasUnlocked) {
        if (apprentice) categoryBadges.push(apprentice);
        if (master) categoryBadges.push(master);
      }
    });
    
    return categoryBadges;
  };

  const totalUnlocked = badgeData.total_unlocked || 0;
  const totalPossible = badgeData.total_possible || 45;

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet">
      <SafeAreaView style={styles.modalContainer}>
        <View style={styles.modalHeader}>
          <TouchableOpacity style={styles.backButton} onPress={onClose}>
            <Ionicons name="chevron-back" size={24} color={colors.textPrimary} />
          </TouchableOpacity>
          <Text style={styles.modalTitle}>{t('profile.badges.badges')}</Text>
          <View style={styles.backButton} />
        </View>

        <ScrollView style={styles.modalScroll} showsVerticalScrollIndicator={false}>
          {/* Summary Header */}
          <SummaryHeader totalUnlocked={totalUnlocked} totalPossible={totalPossible} />

          {/* Category Sections */}
          {BADGE_CATEGORIES.map((category) => {
            let badges: Badge[];
            
            if (category.id === 'category_specialist') {
              badges = getCategorySpecialistBadges();
            } else {
              badges = getBadgesForCategory(category.badgeIds);
            }
            
            return (
              <CategorySection
                key={category.id}
                title={t(category.titleKey)}
                subtitle={t(category.subtitleKey)}
                badges={badges}
                onBadgePress={setSelectedBadge}
              />
            );
          })}

          <View style={{ height: 40 }} />
        </ScrollView>

        {/* Badge Detail Modal */}
        <Modal
          visible={selectedBadge !== null}
          transparent
          animationType="fade"
          onRequestClose={() => setSelectedBadge(null)}
        >
          <TouchableOpacity 
            style={styles.detailOverlay} 
            activeOpacity={1} 
            onPress={() => setSelectedBadge(null)}
          >
            {selectedBadge && (
              <BadgeDetailContent 
                badge={selectedBadge} 
                onClose={() => setSelectedBadge(null)} 
              />
            )}
          </TouchableOpacity>
        </Modal>
      </SafeAreaView>
    </Modal>
  );
}

// Main Export - Button for Profile
// `refreshKey` changes when the screen comes back into view: the badge count is re-read quietly
export function BadgeSection({ refreshKey = 0 }: { refreshKey?: number }) {
  const { t } = useTranslation();
  const { language } = useLanguage(); // badge names and descriptions come from the server in this language
  const [badgeData, setBadgeData] = useState<BadgeData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [modalVisible, setModalVisible] = useState(false);

  useEffect(() => {
    let mounted = true;
    
    const loadBadges = async () => {
      try {
        const data = await api.getMyBadges();
        if (mounted && data) {
          setBadgeData(data);
        }
      } catch (err) {
        console.error('[BadgeSection] Error:', err);
        if (mounted) setError(true);
      } finally {
        if (mounted) setLoading(false);
      }
    };

    loadBadges();
    return () => { mounted = false; };
  }, [refreshKey, language]);

  if (loading || error || !badgeData) {
    return <Row title={t('profile.badges.badges')} icon="ribbon" iconBg="#B25000" value={loading ? '…' : ''} testID="badges-row" />;
  }

  const totalUnlocked = badgeData.total_unlocked || 0;
  const totalPossible = badgeData.total_possible || 45;
  const unlockedBadges = badgeData.unlocked || [];

  return (
    <>
      <Row
        title={t('profile.badges.badges')}
        icon="ribbon"
        iconBg="#B25000"
        value={`${totalUnlocked} of ${totalPossible}`}
        onPress={() => setModalVisible(true)}
        testID="badges-row"
      />

      <BadgesModal 
        visible={modalVisible} 
        onClose={() => setModalVisible(false)} 
        badgeData={badgeData}
      />
    </>
  );
}

const styles = StyleSheet.create({
  // Profile button styles
  statsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.card,
    paddingHorizontal: 16,
    paddingVertical: 14,
    marginHorizontal: 16,
    marginBottom: 8,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.separator,
  },
  statsLabel: {
    fontSize: 17,
    fontWeight: '500',
    color: colors.label,
    flex: 1,
  },
  statsBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.tint,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 20,
    marginLeft: 8,
  },
  statsIcon: {
    fontSize: 17,
    marginRight: 6,
  },
  statsCount: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.accentText,
  },
  
  // Modal styles
  modalContainer: {
    flex: 1,
    backgroundColor: colors.background,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  backButton: {
    width: 40,
    height: 40,
    justifyContent: 'center',
    alignItems: 'center',
  },
  modalTitle: {
    fontSize: 17,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  modalScroll: {
    flex: 1,
    paddingHorizontal: 16,
  },
  
  // Summary header
  summaryContainer: {
    marginTop: 20,
    marginBottom: 8,
    paddingHorizontal: 4,
  },
  summaryText: {
    fontSize: 17,
    fontWeight: '600',
    color: colors.textPrimary,
    marginBottom: 8,
  },
  summaryProgressBar: {
    height: 8,
    backgroundColor: colors.surface,
    borderRadius: 4,
    overflow: 'hidden',
  },
  summaryProgressFill: {
    height: '100%',
    backgroundColor: colors.button,
    borderRadius: 4,
  },
  
  // Section styles
  section: {
    marginTop: 28,
  },
  sectionTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: colors.textPrimary,
    marginBottom: 4,
  },
  sectionSubtitle: {
    fontSize: 13,
    color: colors.textSecondary,
    marginBottom: 16,
  },
  badgeGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  
  // Badge item styles
  badgeContainer: {
    width: BADGE_SIZE,
    alignItems: 'center',
    marginBottom: 20,
  },
  badgeIcon: {
    width: BADGE_SIZE - 16,
    height: BADGE_SIZE - 16,
    borderRadius: (BADGE_SIZE - 16) / 2,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 6,
  },
  badgeIconUnlocked: {
    backgroundColor: colors.button,
  },
  badgeIconLocked: {
    backgroundColor: colors.fill,
  },
  badgeEmoji: {
    fontSize: 28,
  },
  badgeEmojiLocked: {
    fontSize: 28,
    opacity: 0.3,
  },
  lockedBadge: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  lockOverlay: {
    position: 'absolute',
    backgroundColor: 'rgba(0,0,0,0.5)',
    borderRadius: 10,
    padding: 4,
  },
  badgeLabel: {
    fontSize: 11,
    color: colors.textPrimary,
    textAlign: 'center',
    lineHeight: 14,
    paddingHorizontal: 2,
  },
  badgeLabelLocked: {
    color: colors.textSecondary,
  },
  
  // Mini progress bar on badge
  miniProgressContainer: {
    width: BADGE_SIZE - 20,
    marginTop: 4,
  },
  miniProgressBar: {
    height: 4,
    backgroundColor: colors.surface,
    borderRadius: 2,
    overflow: 'hidden',
  },
  miniProgressFill: {
    height: '100%',
    backgroundColor: colors.button,
    borderRadius: 2,
  },
  miniProgressText: {
    fontSize: 11,
    color: colors.secondary,
    textAlign: 'center',
    marginTop: 2,
  },
  
  // Detail modal styles
  detailOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.8)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  detailContent: {
    backgroundColor: colors.cardBg,
    borderRadius: 24,
    padding: 28,
    width: '88%',
    alignItems: 'center',
  },
  detailBadgeIcon: {
    width: 88,
    height: 88,
    borderRadius: 18,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 20,
  },
  detailEmoji: {
    fontSize: 44,
  },
  detailTitle: {
    fontSize: 22,
    fontWeight: '700',
    color: colors.textPrimary,
    marginBottom: 16,
    textAlign: 'center',
  },
  requirementBox: {
    backgroundColor: colors.surface,
    borderRadius: 12,
    padding: 16,
    width: '100%',
    marginBottom: 16,
  },
  requirementLabel: {
    fontSize: 13,
    fontWeight: '600',
    letterSpacing: 0.5,
    marginBottom: 6,
  },
  requirementLabelUnlocked: {
    color: '#10B981',
  },
  requirementLabelLocked: {
    color: colors.accentText,
  },
  requirementText: {
    fontSize: 15,
    color: colors.textPrimary,
    lineHeight: 22,
  },
  detailDate: {
    fontSize: 13,
    color: colors.secondary,
    marginBottom: 16,
  },
  progressContainer: {
    width: '100%',
    marginBottom: 16,
  },
  progressBar: {
    height: 10,
    backgroundColor: colors.surface,
    borderRadius: 5,
    overflow: 'hidden',
    marginBottom: 6,
  },
  progressFill: {
    height: '100%',
    backgroundColor: colors.button,
    borderRadius: 5,
  },
  progressText: {
    fontSize: 13,
    color: colors.textSecondary,
    textAlign: 'center',
  },
  detailCloseButton: {
    backgroundColor: colors.primary,
    paddingHorizontal: 40,
    paddingVertical: 14,
    borderRadius: 12,
    marginTop: 4,
  },
  detailCloseText: {
    color: colors.onButton,
    fontSize: 17,
    fontWeight: '600',
  },
});

export default BadgeSection;
