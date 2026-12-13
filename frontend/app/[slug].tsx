import React, { useEffect, useState } from 'react';
import { View, Text, ActivityIndicator, StyleSheet, TouchableOpacity } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { colors, fonts } from '@/src/theme/colors';
import { api } from '@/src/services/api';
import { useAuth } from '@/src/context/AuthContext';
import { savePendingLink } from '@/src/services/pendingLink';

/**
 * frikt.com/<slug> opened in the app (universal link or frikt://<slug>): open that
 * community. ?k=<key> is a "QR with the code included" for private communities.
 */
export default function CommunityLink() {
  const router = useRouter();
  const { user, isLoading } = useAuth();
  const { slug, k } = useLocalSearchParams<{ slug: string; k?: string }>();
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (isLoading || !slug) return;
    const path = `/${slug}${k ? `?k=${encodeURIComponent(k)}` : ''}`;
    if (!user) {
      savePendingLink(path).then(() => router.replace('/(auth)/login'));
      return;
    }
    (async () => {
      try {
        const c = await api.getCommunityBySlug(String(slug).toLowerCase());
        if (!c.has_access && k) {
          await api.accessCommunity(c.id, undefined, String(k));
        }
        router.replace(`/community/${c.id}`);
      } catch (e: any) {
        setError(e?.response?.status === 404 ? "This community doesn't exist" : e?.response?.data?.detail || 'Could not open this link');
      }
    })();
  }, [slug, k, user, isLoading]);

  return (
    <View style={styles.center}>
      {error ? (
        <>
          <Text style={styles.title}>{error}</Text>
          <TouchableOpacity onPress={() => router.replace('/(tabs)/home')} style={styles.btn}>
            <Text style={styles.btnText}>Go home</Text>
          </TouchableOpacity>
        </>
      ) : (
        <ActivityIndicator color="#E85D3A" />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.background, padding: 24 },
  title: { fontSize: 18, fontFamily: fonts.bold, color: colors.text, textAlign: 'center' },
  btn: { marginTop: 16, backgroundColor: '#E85D3A', borderRadius: 20, paddingHorizontal: 20, paddingVertical: 10 },
  btnText: { color: '#fff', fontFamily: fonts.bold },
});
