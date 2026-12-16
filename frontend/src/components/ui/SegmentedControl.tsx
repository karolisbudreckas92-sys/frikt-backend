import React from 'react';
import { StyleProp, StyleSheet, Text, TouchableOpacity, View, ViewStyle } from 'react-native';
import { colors } from '@/src/theme/colors';
import { isDark } from '@/src/theme/tokens';
import { tapHaptic } from '@/src/services/haptics';

/** iOS segmented control: capsule track, the selected option is a raised capsule. */
export default function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  style,
  testIDPrefix,
  allowDeselect,
}: {
  options: { value: T; label: string }[];
  value: T | '';
  onChange: (v: T | '') => void;
  /** Tapping the selected option clears it (for optional answers) */
  allowDeselect?: boolean;
  style?: StyleProp<ViewStyle>;
  testIDPrefix?: string;
}) {
  return (
    <View style={[styles.track, style]} accessibilityRole="tablist">
      {options.map((o) => {
        const selected = o.value === value;
        return (
          <TouchableOpacity
            key={o.value}
            style={[styles.segment, selected && styles.selected]}
            onPress={() => {
              if (!selected) {
                tapHaptic();
                onChange(o.value);
              } else if (allowDeselect) {
                tapHaptic();
                onChange('');
              }
            }}
            accessibilityRole="tab"
            accessibilityState={{ selected }}
            accessibilityLabel={o.label}
            hitSlop={{ top: 4, bottom: 4 }}
            testID={testIDPrefix ? `${testIDPrefix}-${o.value}` : undefined}
          >
            <Text style={[styles.label, selected && styles.labelSelected]} numberOfLines={1}>
              {o.label}
            </Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  track: {
    flexDirection: 'row',
    minHeight: 36,
    padding: 2,
    borderRadius: 18,
    backgroundColor: colors.fill,
  },
  segment: { flex: 1, minHeight: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8 },
  selected: {
    backgroundColor: colors.segmentSelected,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: isDark ? 0 : 0.1,
    shadowRadius: 4,
    elevation: isDark ? 0 : 2,
  },
  label: { fontSize: 15, color: colors.label },
  labelSelected: { fontWeight: '600' },
});
