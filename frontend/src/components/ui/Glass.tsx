import React, { useEffect, useState } from 'react';
import { AccessibilityInfo, Platform, StyleProp, StyleSheet, Text, TouchableOpacity, View, ViewStyle } from 'react-native';
import { BlurView } from 'expo-blur';
import { Ionicons } from '@expo/vector-icons';
import { colors, shadows } from '@/src/theme/colors';
import { isDark } from '@/src/theme/tokens';

/**
 * "Liquid glass" for the floating layer only (tab bar, header buttons, comment composer).
 * Never behind content text. With Reduce Transparency on, it's a solid card color.
 */
export function useReduceTransparency(): boolean {
  const [reduce, setReduce] = useState(false);
  useEffect(() => {
    let alive = true;
    AccessibilityInfo.isReduceTransparencyEnabled?.()
      .then((v) => alive && setReduce(!!v))
      .catch(() => {});
    const sub = AccessibilityInfo.addEventListener?.('reduceTransparencyChanged', (v: boolean) => setReduce(!!v));
    return () => {
      alive = false;
      sub?.remove?.();
    };
  }, []);
  return reduce;
}

export function GlassSurface({
  style,
  children,
  radius,
}: {
  style?: StyleProp<ViewStyle>;
  children?: React.ReactNode;
  radius: number;
}) {
  const reduce = useReduceTransparency();
  // Android blur is experimental: use a solid, slightly translucent card there
  const solid = reduce || Platform.OS === 'android';
  return (
    <View style={[styles.shadowWrap, { borderRadius: radius }, style]}>
      <View style={[StyleSheet.absoluteFill, styles.clip, { borderRadius: radius }]}>
        {solid ? (
          <View style={[StyleSheet.absoluteFill, { backgroundColor: reduce ? colors.card : isDark ? 'rgba(28,28,30,0.96)' : 'rgba(255,255,255,0.96)' }]} />
        ) : (
          <BlurView
            intensity={60}
            tint={isDark ? 'systemChromeMaterialDark' : 'systemChromeMaterial'}
            style={StyleSheet.absoluteFill}
          />
        )}
        <View style={[StyleSheet.absoluteFill, { borderRadius: radius, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.glassBorder }]} />
      </View>
      {children}
    </View>
  );
}

/** 44 pt glass circle with an icon (back, close, bell, settings…). */
export function GlassButton({
  icon,
  onPress,
  label,
  size = 44,
  iconSize = 22,
  badge,
  style,
  testID,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  onPress: () => void;
  label: string;
  size?: number;
  iconSize?: number;
  badge?: number;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}) {
  return (
    <TouchableOpacity
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={badge ? `${label}, ${badge} new` : label}
      hitSlop={8}
      activeOpacity={0.7}
      style={style}
      testID={testID}
    >
      <GlassSurface radius={size / 2} style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
        <Ionicons name={icon} size={iconSize} color={colors.label} />
      </GlassSurface>
      {badge ? (
        <View style={styles.badge} pointerEvents="none">
          <Text style={styles.badgeText} allowFontScaling={false}>{badge > 99 ? '99+' : badge}</Text>
        </View>
      ) : null}
    </TouchableOpacity>
  );
}

/** Two or more related icon actions in one glass capsule (e.g. Share + More). */
export function GlassIconGroup({
  items,
  style,
}: {
  items: { icon: keyof typeof Ionicons.glyphMap; label: string; onPress: () => void; color?: string; testID?: string }[];
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <GlassSurface radius={22} style={[{ height: 44, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 4 }, style]}>
      {items.map((it) => (
        <TouchableOpacity
          key={it.label}
          onPress={it.onPress}
          accessibilityRole="button"
          accessibilityLabel={it.label}
          style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}
          testID={it.testID}
        >
          <Ionicons name={it.icon} size={22} color={it.color || colors.label} />
        </TouchableOpacity>
      ))}
    </GlassSurface>
  );
}

/** Text action in the header ("Manage", "Save"). `primary` makes it a filled capsule. */
export function GlassTextButton({
  title,
  onPress,
  primary,
  disabled,
  style,
  testID,
}: {
  title: string;
  onPress: () => void;
  primary?: boolean;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}) {
  if (primary) {
    return (
      <TouchableOpacity
        onPress={onPress}
        disabled={disabled}
        accessibilityRole="button"
        accessibilityState={{ disabled: !!disabled }}
        style={[styles.primaryCapsule, disabled && { opacity: 0.4 }, style]}
        testID={testID}
      >
        <Text style={styles.primaryCapsuleText}>{title}</Text>
      </TouchableOpacity>
    );
  }
  return (
    <TouchableOpacity onPress={onPress} disabled={disabled} accessibilityRole="button" style={style} testID={testID}>
      <GlassSurface radius={22} style={{ height: 44, paddingHorizontal: 18, justifyContent: 'center' }}>
        <Text style={[styles.capsuleText, disabled && { opacity: 0.4 }]}>{title}</Text>
      </GlassSurface>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  shadowWrap: { ...shadows.glass, backgroundColor: 'transparent' },
  clip: { overflow: 'hidden' },
  badge: {
    position: 'absolute',
    top: -4,
    right: -4,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    paddingHorizontal: 4,
    backgroundColor: colors.button,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: { color: colors.onButton, fontSize: 11, fontWeight: '700' },
  capsuleText: { fontSize: 17, color: colors.label },
  primaryCapsule: {
    height: 44,
    paddingHorizontal: 20,
    borderRadius: 22,
    backgroundColor: colors.button,
    justifyContent: 'center',
    alignItems: 'center',
  },
  primaryCapsuleText: { fontSize: 17, fontWeight: '600', color: colors.onButton },
});
