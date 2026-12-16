import { palette } from './tokens';

/**
 * App colors, from the design tokens (light or dark, picked when the app starts).
 * The newer names (bg, card, label, secondary, coral, accentText, button, onButton, tint…)
 * follow FRIKT_DESIGN_GUIDE.md; the older names below map onto them so every screen
 * follows the same palette.
 */
export const colors = {
  // ─── Design tokens ───
  bg: palette.bg,
  card: palette.card,
  label: palette.label,
  secondary: palette.secondary,
  body: palette.body,
  separator: palette.separator,
  fill: palette.fill,
  coral: palette.coral, // icons and badges only (never behind white text)
  accentText: palette.accentText, // coral text
  button: palette.button, // filled primary buttons
  onButton: palette.onButton, // text/icons on `button`
  tint: palette.tint, // soft coral backgrounds
  heroCard: palette.heroCard,
  destructive: palette.destructive,
  segmentSelected: palette.segmentSelected,
  green: palette.green,
  greenBg: palette.greenBg,
  glassBorder: palette.glassBorder,

  // ─── Older names, mapped onto the tokens ───
  primary: palette.button, // backgrounds of primary actions
  primaryDark: palette.accentText,
  primaryLight: palette.tint,
  disabledBg: palette.fill,
  disabledText: palette.secondary,
  background: palette.bg,
  surface: palette.card,
  surfaceLight: palette.fill,
  text: palette.label,
  textSecondary: palette.secondary,
  textMuted: palette.secondary, // the old #9A9A9A failed contrast
  accent: palette.green, // calm/positive accents
  accentLight: palette.greenBg,
  amber: palette.amber,
  error: palette.destructive,
  warning: palette.amber,
  success: palette.green,
  info: palette.secondary,
  relateActive: palette.coral,
  relateInactive: palette.secondary,
  border: palette.separator,
  borderLight: palette.separator,
  divider: palette.separator,
  cardBorder: palette.separator,
  overlay: palette.overlay,
  white: '#FFFFFF',
  black: palette.label,
  softRed: palette.tint,
  softGreen: palette.greenBg,
  softAmber: palette.tint,
  softCoral: palette.tint,
};

// Cards have no shadow (white on light gray is enough). Only floating glass gets one.
export const shadows = {
  card: {},
  subtle: {},
  glass: {
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.12,
    shadowRadius: 30,
    elevation: 8,
  },
};

// Corner radius: nothing square. Cards 28, buttons are capsules (height / 2).
export const radius = {
  sm: 12,
  md: 16,
  lg: 28,
  xl: 28,
  pill: 999,
};

/**
 * The UI uses the system font (San Francisco) with fontWeight. Plus Jakarta Sans is only
 * for the "frikt." wordmark and community initials. These names are kept for that.
 */
export const fonts = {
  regular: 'PlusJakartaSans_400Regular',
  medium: 'PlusJakartaSans_500Medium',
  semibold: 'PlusJakartaSans_600SemiBold',
  bold: 'PlusJakartaSans_700Bold',
  wordmark: 'PlusJakartaSans_800ExtraBold',
};
