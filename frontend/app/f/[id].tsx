import React, { useEffect } from 'react';
import { View, ActivityIndicator } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { colors } from '@/src/theme/colors';
import { useAuth } from '@/src/context/AuthContext';

/** frikt.com/f/<id> (a global frikt's web page) opened in the app: anyone can read it. */
export default function FriktLink() {
  const router = useRouter();
  const { isLoading } = useAuth();
  const { id } = useLocalSearchParams<{ id: string }>();

  useEffect(() => {
    if (isLoading || !id) return;
    router.replace(`/problem/${id}`);
  }, [id, isLoading]);

  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.background }}>
      <ActivityIndicator color={colors.coral} />
    </View>
  );
}
