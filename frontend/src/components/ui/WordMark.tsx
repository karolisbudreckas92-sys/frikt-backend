import React from 'react';
import { Text } from 'react-native';
import { colors } from '@/src/theme/colors';
import { WORDMARK_FONT } from '@/src/theme/tokens';

/** The "frikt." wordmark: Plus Jakarta Sans 800, coral dot. */
export default function WordMark({ size = 34 }: { size?: number }) {
  return (
    <Text
      style={{ fontFamily: WORDMARK_FONT, fontSize: size, lineHeight: Math.round(size * 1.2), color: colors.label, letterSpacing: -size * 0.03 }}
      accessibilityRole="header"
      accessibilityLabel="Frikt"
    >
      frikt<Text style={{ color: colors.coral }}>.</Text>
    </Text>
  );
}
