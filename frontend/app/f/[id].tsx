import React, { useEffect } from 'react';
import { View, ActivityIndicator } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { colors } from '@/src/theme/colors';
import { useAuth } from '@/src/context/AuthContext';
import { savePendingLink } from '@/src/services/pendingLink';

/** frikt.com/f/<id> (a global frikt's web page) opened in the app. */
export default function FriktLink() {
  const router = useRouter();
  const { user, isLoading } = useAuth();
  const { id } = useLocalSearchParams<{ id: string }>();

  useEffect(() => {
    if (isLoading || !id) return;
    if (!user) {
      savePendingLink(`/problem/${id}`).then(() => router.replace('/(auth)/login'));
      return;
    }
    router.replace(`/problem/${id}`);
  }, [id, user, isLoading]);

  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.background }}>
      <ActivityIndicator color={colors.coral} />
    </View>
  );
}
