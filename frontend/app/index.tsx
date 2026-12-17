import React, { useEffect } from 'react';
import { View, ActivityIndicator, StyleSheet } from 'react-native';
import { useRouter } from 'expo-router';
import { useAuth } from '@/src/context/AuthContext';
import { colors } from '@/src/theme/colors';
import { isBrowsing, setBrowsing, hasSeenIntro } from '@/src/services/browse';

export default function Index() {
  const router = useRouter();
  const { user, isLoading } = useAuth();

  useEffect(() => {
    if (isLoading) return;
    let cancelled = false;
    (async () => {
      if (user) {
        setBrowsing(false);
        const seen = await hasSeenIntro();
        if (!cancelled) router.replace(seen ? '/(tabs)/home' : '/onboarding');
        return;
      }
      // First launch: the 3-screen intro, then the feed without an account. People who
      // already saw it either keep looking around or go to sign-in.
      const [browsing, seen] = await Promise.all([isBrowsing(), hasSeenIntro()]);
      if (cancelled) return;
      router.replace(browsing ? '/(tabs)/home' : seen ? '/(auth)/login' : '/onboarding');
    })();
    return () => {
      cancelled = true;
    };
  }, [user, isLoading]);

  return (
    <View style={styles.container}>
      <ActivityIndicator size="large" color={colors.coral} />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: colors.background,
  },
});
