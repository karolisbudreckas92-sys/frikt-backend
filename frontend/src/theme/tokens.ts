import { Appearance, Platform } from 'react-native';

/**
 * FRIKT design tokens (FRIKT_DESIGN_GUIDE.md). Light and dark follow the iPhone setting, unless the person chose one in Settings.
 *
 * The scheme is read once when the app starts; switching appearance while the app is
 * open applies the next time it opens. To keep native pieces (alerts, keyboard, blur)
 * matching our colors until then, the app's own appearance is pinned to that scheme.
 */
export type Scheme = 'light' | 'dark';

const light = {
  bg: '#F2F2F7',
  card: '#FFFFFF',
  label: '#000000',
  secondary: '#6C6C70',
  body: '#3A3A3C',
  separator: 'rgba(60,60,67,0.16)',
  fill: 'rgba(118,118,128,0.12)',
  coral: '#E85D3A', // icons, active tab icon, badges (never behind white text)
  accentText: '#B9442A', // coral text: links, "Reply", active tab label
  button: '#C94A30', // filled primary buttons
  onButton: '#FFFFFF',
  tint: '#FBEDE8', // soft coral: active Relate pill, active tab capsule
  heroCard: '#C94A30',
  destructive: '#D70015',
  segmentSelected: '#FFFFFF',
  green: '#1F6B4C',
  greenBg: '#E4F4EC',
  amber: '#9A5B00',
  glassBorder: 'rgba(255,255,255,0.95)',
  overlay: 'rgba(0,0,0,0.4)',
};

const dark: typeof light = {
  bg: '#000000',
  card: '#1C1C1E',
  label: '#FFFFFF',
  secondary: '#98989F',
  body: '#EBEBF0',
  separator: 'rgba(84,84,88,0.5)',
  fill: 'rgba(118,118,128,0.24)',
  coral: '#FF7A59',
  accentText: '#FF8A6B',
  button: '#FF7A59',
  onButton: '#000000',
  tint: '#3A2420',
  heroCard: '#B23D24',
  destructive: '#FF6961',
  segmentSelected: '#5A5A5E',
  green: '#6FD3A0',
  greenBg: '#12301F',
  amber: '#FFB340',
  glassBorder: 'rgba(255,255,255,0.14)',
  overlay: 'rgba(0,0,0,0.6)',
};

/** What the person chose in Settings: follow the iPhone ('system'), or always light / dark. */
export type ThemePreference = 'system' | 'light' | 'dark';
const PREF_KEY = 'frikt_theme_preference';

// Read synchronously because the colors are fixed when the app starts
export function readThemePreference(): ThemePreference {
  try {
    const v = Platform.OS === 'web'
      ? (globalThis as any).localStorage?.getItem(PREF_KEY)
      : require('expo-secure-store').getItem(PREF_KEY);
    return v === 'light' || v === 'dark' ? v : 'system';
  } catch {
    return 'system';
  }
}

/** Saved now, applied the next time the app opens. */
export function saveThemePreference(pref: ThemePreference): void {
  try {
    if (Platform.OS === 'web') (globalThis as any).localStorage?.setItem(PREF_KEY, pref);
    else require('expo-secure-store').setItem(PREF_KEY, pref);
  } catch {}
}

export const themePreference: ThemePreference = readThemePreference();

function initialScheme(): Scheme {
  if (themePreference !== 'system') return themePreference;
  try {
    return Appearance.getColorScheme() === 'dark' ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}

export const scheme: Scheme = initialScheme();
export const isDark = scheme === 'dark';
export const palette = isDark ? dark : light;

if (Platform.OS !== 'web') {
  try {
    // Keep alerts, keyboard and blur in the same appearance as our colors
    (Appearance as any).setColorScheme?.(scheme);
  } catch {}
}

/* ─── Category chips: color + text, never color alone (all pairs ≥ 5:1) ─── */

type ChipColors = { bg: string; text: string };
const CHIP_GROUPS: Record<'green' | 'blue' | 'purple' | 'red' | 'coral', { light: ChipColors; dark: ChipColors }> = {
  green: { light: { bg: '#E4F4EC', text: '#1F6B4C' }, dark: { bg: '#12301F', text: '#6FD3A0' } },
  blue: { light: { bg: '#E3EEFB', text: '#1D5FB8' }, dark: { bg: '#132A47', text: '#86B8F5' } },
  purple: { light: { bg: '#EFE9FB', text: '#6A45B8' }, dark: { bg: '#251B40', text: '#BBA4F5' } },
  red: { light: { bg: '#FDE7E7', text: '#B42318' }, dark: { bg: '#3A1515', text: '#FF8A80' } },
  coral: { light: { bg: '#FBEDE8', text: '#B9442A' }, dark: { bg: '#3A2420', text: '#FF8A6B' } },
};

const CATEGORY_GROUP: Record<string, keyof typeof CHIP_GROUPS> = {
  money: 'green',
  services: 'green',
  home: 'green',
  work: 'blue',
  tech: 'blue',
  travel: 'blue',
  other: 'purple',
  school: 'purple',
  relationships: 'purple',
  health: 'red',
  local: 'coral',
};

export function chipColors(categoryId?: string | null): ChipColors {
  const group = CHIP_GROUPS[CATEGORY_GROUP[categoryId || 'other'] || 'purple'];
  return isDark ? group.dark : group.light;
}

/* ─── Icon circles in grouped rows (white glyph on a solid color, like iOS Settings) ─── */

export const iconColors = {
  blue: '#2F6FD6',
  green: '#1F8A5B',
  purple: '#7A55C7',
  amber: '#B25000',
  red: '#D70015',
  gray: '#8E8E93',
};

/* ─── Type: Apple's text styles. System font; Plus Jakarta only for the wordmark ─── */

export const type = {
  largeTitle: { fontSize: 34, lineHeight: 41, fontWeight: '700' as const },
  title1: { fontSize: 28, lineHeight: 34, fontWeight: '700' as const },
  title2: { fontSize: 22, lineHeight: 28, fontWeight: '700' as const },
  title3: { fontSize: 20, lineHeight: 25, fontWeight: '600' as const },
  headline: { fontSize: 17, lineHeight: 22, fontWeight: '600' as const },
  body: { fontSize: 17, lineHeight: 22, fontWeight: '400' as const },
  subhead: { fontSize: 15, lineHeight: 20, fontWeight: '400' as const },
  footnote: { fontSize: 13, lineHeight: 18, fontWeight: '400' as const },
  caption: { fontSize: 11, lineHeight: 13, fontWeight: '600' as const },
};

export const WORDMARK_FONT = 'PlusJakartaSans_800ExtraBold';

/* ─── Spacing and shape ─── */

export const space = {
  screen: 16, // side margin
  card: 12, // between cards
  section: 22, // between sections
  cardPadding: 18,
  tabBarClearance: 110, // bottom padding so content scrolls above the floating tab bar
};

export const shape = {
  card: 28,
  sheet: 42,
  chip: 12,
  pill: 999,
};
