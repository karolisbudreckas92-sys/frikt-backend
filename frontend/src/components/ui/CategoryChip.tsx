import React from 'react';
import { StyleProp, StyleSheet, Text, View, ViewStyle } from 'react-native';
import { chipColors } from '@/src/theme/tokens';

const NAMES: Record<string, string> = {
  money: 'Money', work: 'Work', health: 'Health', home: 'Home', tech: 'Tech', school: 'School',
  relationships: 'Relationships', travel: 'Travel', services: 'Services', other: 'Other', local: 'Community',
};

export function categoryName(id?: string | null, fallback?: string | null): string {
  return (id && NAMES[id]) || fallback || 'Other';
}

/** Category chip: color + text (never color alone). */
export default function CategoryChip({
  categoryId,
  name,
  style,
}: {
  categoryId?: string | null;
  name?: string | null;
  style?: StyleProp<ViewStyle>;
}) {
  const c = chipColors(categoryId);
  return (
    <View style={[styles.chip, { backgroundColor: c.bg }, style]}>
      <Text style={[styles.text, { color: c.text }]} numberOfLines={1}>
        {categoryName(categoryId, name)}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  chip: { minHeight: 24, paddingHorizontal: 10, borderRadius: 12, justifyContent: 'center', alignSelf: 'flex-start' },
  text: { fontSize: 13, lineHeight: 18, fontWeight: '600' },
});
