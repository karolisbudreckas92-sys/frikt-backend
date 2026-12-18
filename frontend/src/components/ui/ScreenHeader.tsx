import React from 'react';
import { StyleProp, StyleSheet, Text, View, ViewStyle } from 'react-native';
import { useRouter } from 'expo-router';
import { colors } from '@/src/theme/colors';
import { GlassButton } from './Glass';
import { useTranslation } from 'react-i18next';

/**
 * Header for pushed screens and sheets: glass back (or close) circle on the left, optional
 * centered title (17 pt semibold), optional actions on the right. No classic nav bar.
 */
export default function ScreenHeader({
  title,
  onBack,
  close,
  right,
  hideBack,
  style,
}: {
  title?: string;
  onBack?: () => void;
  close?: boolean;
  right?: React.ReactNode;
  hideBack?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const { t } = useTranslation();
  const router = useRouter();
  const back = onBack || (() => (router.canGoBack() ? router.back() : router.replace('/(tabs)/home')));
  return (
    <View style={[styles.bar, style]}>
      <View style={styles.side}>
        {hideBack ? null : (
          <GlassButton icon={close ? 'close' : 'chevron-back'} label={close ? t('common.close') : t('common.back')} onPress={back} testID="header-back" />
        )}
      </View>
      {title ? (
        <Text style={styles.title} numberOfLines={1} accessibilityRole="header">
          {title}
        </Text>
      ) : (
        <View style={{ flex: 1 }} />
      )}
      <View style={[styles.side, styles.right]}>{right}</View>
    </View>
  );
}

/** Large title for top-level screens (Profile, Search, Categories). */
export function LargeTitle({ title, right, style }: { title: string; right?: React.ReactNode; style?: StyleProp<ViewStyle> }) {
  return (
    <View style={[styles.large, style]}>
      <Text style={styles.largeText} accessibilityRole="header" numberOfLines={1}>
        {title}
      </Text>
      {right}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingTop: 6, paddingBottom: 8, minHeight: 58, gap: 8 },
  side: { minWidth: 44, flexDirection: 'row', alignItems: 'center' },
  right: { justifyContent: 'flex-end', gap: 8 },
  title: { flex: 1, textAlign: 'center', fontSize: 17, lineHeight: 22, fontWeight: '600', color: colors.label },
  large: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, paddingTop: 8, paddingBottom: 12, gap: 12 },
  largeText: { flex: 1, fontSize: 34, lineHeight: 41, fontWeight: '700', color: colors.label },
});
