import React, { useCallback, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { colors } from '../theme/colors';
import { api } from '../services/api';

type Mission = { id: string; theme: string; prompt: string; posted_today?: number };

/**
 * Today's theme: solid card, white text, one action. It changes at the person's midnight,
 * and "N posted today" is the real count (shown only when there is one).
 */
export default function MissionBanner({ onPost }: { onPost?: () => void }) {
  const router = useRouter();
  const [mission, setMission] = useState<Mission | null>(null);

  useFocusEffect(
    useCallback(() => {
      api.getMission().then(setMission).catch(() => {});
    }, [])
  );

  if (!mission) return null;
  const count = mission.posted_today || 0;

  return (
    <View style={styles.card} accessibilityRole="summary">
      <Text style={styles.label}>Today's theme · ends tonight</Text>
      <Text style={styles.question}>{mission.prompt}</Text>
      <View style={styles.row}>
        <TouchableOpacity
          style={styles.button}
          onPress={() => (onPost ? onPost() : router.push({ pathname: '/new-frikt', params: { theme: '1' } }))}
          accessibilityRole="button"
          testID="theme-post-btn"
        >
          <Text style={styles.buttonText}>Post in This Theme</Text>
        </TouchableOpacity>
        {count > 0 ? <Text style={styles.count}>{count} posted today</Text> : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: colors.heroCard, borderRadius: 28, padding: 20, marginHorizontal: 16, marginTop: 14 },
  label: { fontSize: 13, lineHeight: 18, fontWeight: '700', color: '#FFFFFF' },
  question: { fontSize: 24, lineHeight: 30, fontWeight: '700', color: '#FFFFFF', marginTop: 6 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginTop: 16, flexWrap: 'wrap' },
  button: { minHeight: 44, paddingHorizontal: 20, borderRadius: 22, backgroundColor: '#FFFFFF', justifyContent: 'center' },
  buttonText: { fontSize: 17, fontWeight: '600', color: '#B9442A' },
  count: { fontSize: 15, fontWeight: '600', color: '#FFFFFF' },
});
