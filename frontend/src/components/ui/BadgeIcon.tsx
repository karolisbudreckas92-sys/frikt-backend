import { Ionicons } from '@expo/vector-icons';

/** Badges get an icon by kind (no emoji as icons). */
const BY_CATEGORY: Record<string, keyof typeof Ionicons.glyphMap> = {
  category_specialist: 'ribbon',
  commenter: 'chatbubbles',
  creator: 'create',
  explorer: 'compass',
  impact: 'trending-up',
  relater: 'heart',
  special: 'star',
  streak: 'flame',
  viral: 'rocket',
};

export function badgeIconName(badge: { category?: string; badge_id?: string } | null | undefined): keyof typeof Ionicons.glyphMap {
  if (!badge) return 'medal';
  if (badge.category && BY_CATEGORY[badge.category]) return BY_CATEGORY[badge.category];
  const id = badge.badge_id || '';
  if (id.startsWith('category_')) return 'ribbon';
  if (id.includes('streak')) return 'flame';
  if (id.includes('relate')) return 'heart';
  if (id.includes('comment')) return 'chatbubbles';
  if (id.includes('viral')) return 'rocket';
  if (id.includes('explor')) return 'compass';
  return 'medal';
}
