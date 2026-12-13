import React, { useEffect } from 'react';
import { View, ActivityIndicator, StyleSheet } from 'react-native';
import { useRouter } from 'expo-router';
import { useAuth } from '@/src/context/AuthContext';
import { colors, fonts} from '@/src/theme/colors';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { isBrowsing, setBrowsing } from '@/src/services/browse';

export default function Index() {
  const router = useRouter();
  const { user, isLoading } = useAuth();

  useEffect(() => {
    if (!isLoading) {
      if (user) {
        setBrowsing(false);
        AsyncStorage.getItem('onboarding_complete').then((value) => {
          if (value === 'true') {
            router.replace('/(tabs)/home');
          } else {
            router.replace('/onboarding');
          }
        });
      } else {
        // People who chose "Look around first" go straight to the feed
        isBrowsing().then((browsing) => router.replace(browsing ? '/(tabs)/home' : '/(auth)/login'));
      }
    }
  }, [user, isLoading]);

  return (
    <View style={styles.container}>
      <ActivityIndicator size="large" color={colors.primary} />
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
