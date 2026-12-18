import React, { useEffect, useState } from 'react';
import { View, Text, ActivityIndicator, StyleSheet, TouchableOpacity } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { colors } from '@/src/theme/colors';
import { api } from '@/src/services/api';
import { useAuth } from '@/src/context/AuthContext';
import { useTranslation } from 'react-i18next';

/**
 * frikt.com/<slug> opened in the app (universal link or frikt://<slug>): open that
 * community, with or without an account. ?k=<key> is a "QR with the code included" for
 * private communities: using it starts a guest session if there is none yet.
 */
export default function CommunityLink() {
  const { t } = useTranslation();
  const router = useRouter();
  const { isLoading } = useAuth();
  const { slug, k } = useLocalSearchParams<{ slug: string; k?: string }>();
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (isLoading || !slug) return;
    (async () => {
      try {
        const c = await api.getCommunityBySlug(String(slug).toLowerCase());
        if (!c.has_access && k) {
          await api.accessCommunity(c.id, undefined, String(k));
        }
        router.replace(`/community/${c.id}`);
      } catch (e: any) {
        setError(e?.response?.status === 404 ? t('community.link.thisCommunityDoesntExist') : e?.response?.data?.detail || t('community.link.couldntOpenThisLinkCheck'));
      }
    })();
  }, [slug, k, isLoading]);

  return (
    <View style={styles.center}>
      {error ? (
        <>
          <Text style={styles.title}>{error}</Text>
          <TouchableOpacity onPress={() => router.replace('/(tabs)/home')} style={styles.btn}>
            <Text style={styles.btnText}>{t('community.link.goHome')}</Text>
          </TouchableOpacity>
        </>
      ) : (
        <ActivityIndicator color={colors.coral} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.bg, padding: 24 },
  title: { fontSize: 22, lineHeight: 28, fontWeight: '700', color: colors.label, textAlign: 'center' },
  btn: { marginTop: 20, backgroundColor: colors.button, borderRadius: 26, height: 52, paddingHorizontal: 28, alignItems: 'center', justifyContent: 'center' },
  btnText: { color: colors.onButton, fontWeight: '600', fontSize: 17 },
});
