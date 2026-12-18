import React from 'react';
import { StyleProp, StyleSheet, Text, View, ViewStyle } from 'react-native';
import { useTranslation } from 'react-i18next';
import i18n from '@/src/i18n';
import { chipColors } from '@/src/theme/tokens';

const CATEGORY_IDS = [
  'money', 'work', 'health', 'home', 'tech', 'school', 'relationships', 'travel', 'services', 'other', 'local',
] as const;
type CategoryId = (typeof CATEGORY_IDS)[number];

/** Name of a category in the language of the app (the server's name is only the fallback). */
export function categoryName(id?: string | null, fallback?: string | null): string {
  if (id && (CATEGORY_IDS as readonly string[]).includes(id)) return i18n.t(`categories.names.${id as CategoryId}`);
  return fallback || i18n.t('categories.names.other');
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
  useTranslation(); // redraw when the language changes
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
