import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import type { Tabs } from 'expo-router';
import { colors } from '@/src/theme/colors';
import { GlassSurface } from './Glass';
import { tapHaptic } from '@/src/services/haptics';
import { useTranslation } from 'react-i18next';

/**
 * iOS 26 style floating tab bar: a glass capsule with Home, Categories, Post and Profile,
 * and Search as its own glass circle on the right. Post opens the New Frikt sheet.
 * Tab presses still go through each screen's listeners (sign-in gate for visitors).
 */
const ITEMS: { name: string; labelKey: 'tabs.home' | 'tabs.categories' | 'tabs.post' | 'tabs.profile'; icon: keyof typeof Ionicons.glyphMap; iconOn: keyof typeof Ionicons.glyphMap }[] = [
  { name: 'home', labelKey: 'tabs.home', icon: 'home-outline', iconOn: 'home' },
  { name: 'categories', labelKey: 'tabs.categories', icon: 'grid-outline', iconOn: 'grid' },
  { name: 'post', labelKey: 'tabs.post', icon: 'add-circle-outline', iconOn: 'add-circle' },
  { name: 'profile', labelKey: 'tabs.profile', icon: 'person-outline', iconOn: 'person' },
];

export const TAB_BAR_HEIGHT = 62;

/**
 * The props expo-router's <Tabs tabBar={...}> passes. Taken from expo-router itself rather than
 * importing BottomTabBarProps: with yarn, expo-router gets its own copy of
 * @react-navigation/bottom-tabs (7.12) next to the project's (7.4), and their types don't match.
 */
type TabBarProps = Parameters<NonNullable<React.ComponentProps<typeof Tabs>['tabBar']>>[0];

export default function FloatingTabBar({ state, navigation }: TabBarProps) {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const bottom = Math.max(insets.bottom - 10, 14);
  const current = state.routes[state.index]?.name;

  const press = (name: string) => {
    const route = state.routes.find((r) => r.name === name);
    if (!route) return;
    const event = navigation.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
    if (event.defaultPrevented) return;
    tapHaptic();
    if (name === 'post') {
      router.push('/new-frikt');
      return;
    }
    if (current !== name) navigation.navigate(route.name, route.params as any);
  };

  return (
    <View style={[styles.wrap, { bottom }]} pointerEvents="box-none">
      <GlassSurface radius={TAB_BAR_HEIGHT / 2} style={styles.capsule}>
        {ITEMS.map((it) => {
          const selected = current === it.name;
          return (
            <TouchableOpacity
              key={it.name}
              style={[styles.item, selected && styles.itemSelected]}
              onPress={() => press(it.name)}
              accessibilityRole="tab"
              accessibilityState={{ selected }}
              accessibilityLabel={t(it.labelKey)}
              testID={`tab-${it.name}`}
            >
              <Ionicons name={selected ? it.iconOn : it.icon} size={25} color={selected ? colors.coral : colors.label} />
              <Text style={[styles.label, selected && styles.labelSelected]} numberOfLines={1} allowFontScaling={false}>
                {t(it.labelKey)}
              </Text>
            </TouchableOpacity>
          );
        })}
      </GlassSurface>
      <TouchableOpacity
        onPress={() => press('search')}
        accessibilityRole="tab"
        accessibilityState={{ selected: current === 'search' }}
        accessibilityLabel={t('common.search')}
        testID="tab-search"
      >
        <GlassSurface radius={TAB_BAR_HEIGHT / 2} style={[styles.search, current === 'search' && { backgroundColor: colors.tint }]}>
          <Ionicons name="search" size={25} color={current === 'search' ? colors.coral : colors.label} />
        </GlassSurface>
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: 16, right: 16, flexDirection: 'row', alignItems: 'center', gap: 10 },
  capsule: { flex: 1, height: TAB_BAR_HEIGHT, flexDirection: 'row', padding: 4 },
  item: { flex: 1, borderRadius: (TAB_BAR_HEIGHT - 8) / 2, alignItems: 'center', justifyContent: 'center', gap: 2 },
  itemSelected: { backgroundColor: colors.tint },
  label: { fontSize: 10, fontWeight: '600', color: colors.label },
  labelSelected: { color: colors.accentText },
  search: { width: TAB_BAR_HEIGHT, height: TAB_BAR_HEIGHT, alignItems: 'center', justifyContent: 'center' },
});
