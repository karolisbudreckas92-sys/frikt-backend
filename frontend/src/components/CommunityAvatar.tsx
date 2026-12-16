import React from 'react';
import { View, Text, Image, ViewStyle } from 'react-native';
import { colors } from '@/src/theme/colors';
import { WORDMARK_FONT } from '@/src/theme/tokens';

export function initialsOf(name?: string | null): string {
  const words = (name || '').replace(/[^A-Za-z0-9À-ɏ\s]/g, ' ').trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return 'F';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return (words[0][0] + words[1][0]).toUpperCase();
}

/** Kept for older callers: every community uses the same solid coral now. */
export function communityColors(_name?: string | null) {
  return { bg: colors.button, fg: colors.onButton };
}

interface Props {
  name?: string | null;
  avatarUrl?: string | null;
  size?: number;
  /** Older prop (soft vs solid); communities are always solid now */
  solid?: boolean;
  style?: ViewStyle;
}

/** A community: its photo, or a solid coral circle with its initials (Plus Jakarta 800). */
export default function CommunityAvatar({ name, avatarUrl, size = 44, style }: Props) {
  if (avatarUrl) {
    return (
      <Image
        source={{ uri: avatarUrl }}
        style={[{ width: size, height: size, borderRadius: size / 2 }, style as any]}
        accessibilityIgnoresInvertColors
      />
    );
  }
  return (
    <View
      style={[{ width: size, height: size, borderRadius: size / 2, backgroundColor: colors.button, alignItems: 'center', justifyContent: 'center' }, style]}
      accessibilityElementsHidden
      importantForAccessibility="no"
    >
      <Text style={{ fontFamily: WORDMARK_FONT, fontSize: Math.round(size * 0.38), color: colors.onButton }} allowFontScaling={false}>
        {initialsOf(name)}
      </Text>
    </View>
  );
}
