import React, { useEffect, useState } from 'react';
import { ActionSheetIOS, Modal, Platform, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { colors } from '@/src/theme/colors';
import { useTranslation } from 'react-i18next';
import i18n from '@/src/i18n';

/**
 * "More" menus. iOS uses the native action sheet; Android (and web) get the same list
 * in a bottom sheet. Mount <ActionSheetHost /> once in the root layout.
 */
export type SheetOption = { label: string; onPress: () => void; destructive?: boolean };

let listener: ((s: { title?: string; options: SheetOption[] }) => void) | null = null;

export function showActionSheet(options: SheetOption[], title?: string) {
  if (options.length === 0) return;
  if (Platform.OS === 'ios') {
    const labels = [...options.map((o) => o.label), i18n.t('common.cancel')];
    ActionSheetIOS.showActionSheetWithOptions(
      {
        options: labels,
        cancelButtonIndex: labels.length - 1,
        destructiveButtonIndex: options.map((o, i) => (o.destructive ? i : -1)).filter((i) => i >= 0),
        title,
      },
      (i) => {
        if (i < options.length) options[i].onPress();
      }
    );
    return;
  }
  listener?.({ title, options });
}

export function ActionSheetHost() {
  const { t } = useTranslation();
  const [sheet, setSheet] = useState<{ title?: string; options: SheetOption[] } | null>(null);
  useEffect(() => {
    listener = setSheet;
    return () => {
      listener = null;
    };
  }, []);
  if (!sheet) return null;
  const pick = (o?: SheetOption) => {
    setSheet(null);
    if (o) setTimeout(o.onPress, 150);
  };
  return (
    <Modal transparent animationType="fade" visible onRequestClose={() => pick()}>
      <TouchableOpacity style={styles.backdrop} activeOpacity={1} onPress={() => pick()} accessibilityLabel={t('common.closeMenu')}>
        <View style={styles.wrap}>
          <View style={styles.group}>
            {sheet.title ? <Text style={styles.title}>{sheet.title}</Text> : null}
            {sheet.options.map((o, i) => (
              <TouchableOpacity
                key={o.label}
                style={[styles.option, (i > 0 || !!sheet.title) && styles.separator]}
                onPress={() => pick(o)}
                accessibilityRole="button"
              >
                <Text style={[styles.optionText, o.destructive && { color: colors.destructive }]}>{o.label}</Text>
              </TouchableOpacity>
            ))}
          </View>
          <TouchableOpacity style={[styles.group, styles.cancel]} onPress={() => pick()} accessibilityRole="button">
            <Text style={[styles.optionText, { fontWeight: '600' }]}>{t('common.cancel')}</Text>
          </TouchableOpacity>
        </View>
      </TouchableOpacity>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: colors.overlay, justifyContent: 'flex-end' },
  wrap: { padding: 10, paddingBottom: 30, gap: 8, width: '100%', maxWidth: 640, alignSelf: 'center' },
  group: { backgroundColor: colors.card, borderRadius: 28, overflow: 'hidden' },
  title: { fontSize: 13, lineHeight: 18, color: colors.secondary, textAlign: 'center', paddingVertical: 14, paddingHorizontal: 16 },
  option: { minHeight: 56, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16 },
  separator: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.separator },
  optionText: { fontSize: 17, color: colors.accentText },
  cancel: { minHeight: 56, alignItems: 'center', justifyContent: 'center' },
});
