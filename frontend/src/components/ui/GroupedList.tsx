import React from 'react';
import { StyleProp, StyleSheet, Switch, Text, TouchableOpacity, View, ViewStyle } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors } from '@/src/theme/colors';

/** Section header above an inset grouped list ("Your Activity", "Account"). */
export function SectionHeader({ title, style }: { title: string; style?: StyleProp<ViewStyle> }) {
  return (
    <Text style={[styles.sectionHeader, style as any]} accessibilityRole="header">
      {title}
    </Text>
  );
}

/** Inset grouped list: rows on one rounded card, hairlines between them. */
export function Group({ children, style }: { children: React.ReactNode; style?: StyleProp<ViewStyle> }) {
  const items = React.Children.toArray(children).filter(Boolean);
  return (
    <View style={[styles.group, style]}>
      {items.map((child, i) => (
        <React.Fragment key={i}>
          {child}
          {i < items.length - 1 ? <View style={styles.separator} /> : null}
        </React.Fragment>
      ))}
    </View>
  );
}

/** A row: optional colored icon circle, title, value, chevron or switch. */
export function Row({
  title,
  subtitle,
  value,
  icon,
  iconBg,
  onPress,
  destructive,
  chevron = !!onPress,
  switchValue,
  onSwitch,
  switchDisabled,
  right,
  testID,
}: {
  title: string;
  subtitle?: string;
  value?: string | number | null;
  icon?: keyof typeof Ionicons.glyphMap;
  iconBg?: string;
  onPress?: () => void;
  destructive?: boolean;
  chevron?: boolean;
  switchValue?: boolean;
  onSwitch?: (v: boolean) => void;
  switchDisabled?: boolean;
  right?: React.ReactNode;
  testID?: string;
}) {
  const content = (
    <View style={[styles.row, !icon && styles.rowNoIcon]}>
      {icon ? (
        <View style={[styles.iconCircle, { backgroundColor: iconBg || colors.button }]}>
          <Ionicons name={icon} size={17} color="#FFFFFF" />
        </View>
      ) : null}
      <View style={styles.texts}>
        <Text style={[styles.title, destructive && { color: colors.destructive }]}>{title}</Text>
        {subtitle ? <Text style={styles.subtitle}>{subtitle}</Text> : null}
      </View>
      {value !== undefined && value !== null && value !== '' ? <Text style={styles.value} numberOfLines={1}>{String(value)}</Text> : null}
      {right}
      {onSwitch ? (
        <Switch
          value={!!switchValue}
          onValueChange={onSwitch}
          disabled={switchDisabled}
          trackColor={{ false: colors.fill, true: colors.button }}
          thumbColor="#FFFFFF"
          accessibilityLabel={title}
        />
      ) : chevron ? (
        <Ionicons name="chevron-forward" size={15} color={colors.secondary} />
      ) : null}
    </View>
  );
  if (!onPress) return <View testID={testID}>{content}</View>;
  return (
    <TouchableOpacity onPress={onPress} activeOpacity={0.6} accessibilityRole="button" accessibilityLabel={title} testID={testID}>
      {content}
    </TouchableOpacity>
  );
}

const ICON_SIZE = 32;

const styles = StyleSheet.create({
  sectionHeader: { fontSize: 15, lineHeight: 20, fontWeight: '600', color: colors.label, marginLeft: 20, marginTop: 22, marginBottom: 8 },
  group: { backgroundColor: colors.card, borderRadius: 28, marginHorizontal: 16, overflow: 'hidden' },
  separator: { height: StyleSheet.hairlineWidth, backgroundColor: colors.separator, marginLeft: 16 + ICON_SIZE + 14 },
  row: { minHeight: 52, paddingVertical: 10, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', gap: 14 },
  rowNoIcon: { paddingLeft: 20 },
  iconCircle: { width: ICON_SIZE, height: ICON_SIZE, borderRadius: ICON_SIZE / 2, alignItems: 'center', justifyContent: 'center' },
  texts: { flex: 1 },
  title: { fontSize: 17, lineHeight: 22, color: colors.label },
  subtitle: { fontSize: 13, lineHeight: 18, color: colors.secondary, marginTop: 2 },
  value: { fontSize: 17, color: colors.secondary, maxWidth: '45%' },
});
