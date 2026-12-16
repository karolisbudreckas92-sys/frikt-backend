import React from 'react';
import { ActivityIndicator, StyleProp, StyleSheet, Text, TouchableOpacity, View, ViewStyle } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors } from '@/src/theme/colors';

type Variant = 'primary' | 'secondary' | 'tinted' | 'destructive';

/**
 * Capsule buttons. One primary (filled) per screen, two at most. Labels in Title Case,
 * starting with a verb when possible ("Invite People", "Post in This Theme").
 */
export default function Button({
  title,
  onPress,
  variant = 'primary',
  icon,
  loading,
  disabled,
  size = 'large',
  style,
  testID,
  accessibilityLabel,
}: {
  title: string;
  onPress: () => void;
  variant?: Variant;
  icon?: keyof typeof Ionicons.glyphMap;
  loading?: boolean;
  disabled?: boolean;
  size?: 'large' | 'medium';
  style?: StyleProp<ViewStyle>;
  testID?: string;
  accessibilityLabel?: string;
}) {
  const v = VARIANTS[variant];
  const height = size === 'large' ? 52 : 44;
  return (
    <TouchableOpacity
      onPress={onPress}
      disabled={disabled || loading}
      activeOpacity={0.75}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel || title}
      accessibilityState={{ disabled: !!(disabled || loading), busy: !!loading }}
      style={[styles.base, { height, borderRadius: height / 2, backgroundColor: v.bg }, (disabled && !loading) && styles.disabled, style]}
      testID={testID}
    >
      {loading ? (
        <ActivityIndicator color={v.fg} />
      ) : (
        <View style={styles.row}>
          {icon ? <Ionicons name={icon} size={size === 'large' ? 20 : 18} color={v.fg} /> : null}
          <Text style={[styles.text, { color: v.fg, fontSize: size === 'large' ? 17 : 15 }]} numberOfLines={1}>
            {title}
          </Text>
        </View>
      )}
    </TouchableOpacity>
  );
}

const VARIANTS: Record<Variant, { bg: string; fg: string }> = {
  primary: { bg: colors.button, fg: colors.onButton },
  secondary: { bg: colors.fill, fg: colors.label },
  tinted: { bg: colors.tint, fg: colors.accentText },
  destructive: { bg: colors.fill, fg: colors.destructive },
};

const styles = StyleSheet.create({
  base: { paddingHorizontal: 22, alignItems: 'center', justifyContent: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  text: { fontWeight: '600' },
  disabled: { opacity: 0.4 },
});
