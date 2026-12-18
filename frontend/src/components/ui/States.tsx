import React, { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, StyleSheet, Text, View } from 'react-native';
import { colors } from '@/src/theme/colors';
import Button from './Button';
import { useTranslation } from 'react-i18next';

/** Empty state: short title, one line, one primary button. */
export function EmptyState({
  title,
  message,
  actionTitle,
  onAction,
}: {
  title: string;
  message?: string;
  actionTitle?: string;
  onAction?: () => void;
}) {
  return (
    <View style={styles.empty}>
      <Text style={styles.emptyTitle}>{title}</Text>
      {message ? <Text style={styles.emptyText}>{message}</Text> : null}
      {actionTitle && onAction ? <Button title={actionTitle} onPress={onAction} style={{ marginTop: 18, alignSelf: 'center' }} /> : null}
    </View>
  );
}

/** A load that failed. Never show "nothing here yet" for it: say what happened and offer a retry. */
export function ErrorState({
  title,
  message,
  onRetry,
}: {
  title?: string;
  message?: string;
  onRetry: () => void;
}) {
  const { t } = useTranslation();
  return (
    <EmptyState
      title={title ?? t('common.couldNotLoadThis')}
      message={message ?? t('common.checkYourConnection')}
      actionTitle={t('common.tryAgain')}
      onAction={onRetry}
    />
  );
}

/** Loading placeholders shaped like Frikt cards (instead of a full-screen spinner). */
export function SkeletonCards({ count = 3 }: { count?: number }) {
  const { t } = useTranslation();
  const opacity = useRef(new Animated.Value(0.55)).current;
  const [reduceMotion, setReduceMotion] = useState(false);
  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled?.().then((v) => setReduceMotion(!!v)).catch(() => {});
  }, []);
  useEffect(() => {
    if (reduceMotion) return;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(opacity, { toValue: 1, duration: 700, useNativeDriver: true }),
        Animated.timing(opacity, { toValue: 0.55, duration: 700, useNativeDriver: true }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [reduceMotion, opacity]);
  return (
    <View accessibilityLabel={t('common.loading')} accessible>
      {Array.from({ length: count }).map((_, i) => (
        <Animated.View key={i} style={[styles.card, { opacity }]}>
          <View style={[styles.bar, { width: 72, height: 22, borderRadius: 11 }]} />
          <View style={[styles.bar, { width: '90%', marginTop: 14 }]} />
          <View style={[styles.bar, { width: '70%', marginTop: 8 }]} />
          <View style={{ flexDirection: 'row', gap: 10, marginTop: 18 }}>
            <View style={[styles.bar, { width: 72, height: 40, borderRadius: 20 }]} />
            <View style={[styles.bar, { width: 64, height: 40, borderRadius: 20 }]} />
          </View>
        </Animated.View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  empty: { paddingHorizontal: 32, paddingVertical: 48, alignItems: 'center' },
  emptyTitle: { fontSize: 20, lineHeight: 25, fontWeight: '600', color: colors.label, textAlign: 'center' },
  emptyText: { fontSize: 15, lineHeight: 20, color: colors.secondary, textAlign: 'center', marginTop: 6 },
  card: { backgroundColor: colors.card, borderRadius: 28, padding: 18, marginHorizontal: 16, marginBottom: 12 },
  bar: { height: 14, borderRadius: 7, backgroundColor: colors.fill },
});
