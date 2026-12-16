import React from 'react';
import { Image, Text, View } from 'react-native';
import { colors } from '@/src/theme/colors';

/** Solid coral circle with white initial, or the person's photo. */
export default function Avatar({ name, uri, size = 40 }: { name?: string | null; uri?: string | null; size?: number }) {
  if (uri) {
    return <Image source={{ uri }} style={{ width: size, height: size, borderRadius: size / 2 }} accessibilityIgnoresInvertColors />;
  }
  const initial = (name || '?').trim().charAt(0).toUpperCase() || '?';
  return (
    <View
      style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: colors.button, alignItems: 'center', justifyContent: 'center' }}
      accessibilityElementsHidden
      importantForAccessibility="no"
    >
      <Text style={{ color: colors.onButton, fontSize: Math.round(size * 0.42), fontWeight: '700' }} allowFontScaling={false}>
        {initial}
      </Text>
    </View>
  );
}
