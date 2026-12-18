import React from 'react';
import { Text } from 'react-native';
import { colors } from '@/src/theme/colors';
import { WORDMARK_FONT } from '@/src/theme/tokens';
import { useTranslation } from 'react-i18next';

/** The "frikt." wordmark: Plus Jakarta Sans 800, coral dot. */
export default function WordMark({ size = 34 }: { size?: number }) {
  const { t } = useTranslation();
  return (
    <Text
      style={{ fontFamily: WORDMARK_FONT, fontSize: size, lineHeight: Math.round(size * 1.2), color: colors.label, letterSpacing: -size * 0.03 }}
      accessibilityRole="header"
      accessibilityLabel={t('common.frikt')}
    >
      frikt<Text style={{ color: colors.coral }}>.</Text>
    </Text>
  );
}
