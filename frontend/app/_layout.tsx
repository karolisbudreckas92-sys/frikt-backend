import React, { useEffect, useState } from 'react';
import { Stack, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { View } from 'react-native';
import { colors } from '@/src/theme/colors';
import { AuthProvider, useAuth } from '@/src/context/AuthContext';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { usePushNotifications, syncBadgeWithUnreadCount } from '@/src/services/notifications';
import PushPrompt from '@/src/components/PushPrompt';
import { ActionSheetHost } from '@/src/components/ui/ActionSheet';
import { setBrowsing } from '@/src/services/browse';
import { openFromNotification } from '@/src/services/notificationRoute';
import * as Notifications from 'expo-notifications';
import { RootSiblingParent } from 'react-native-root-siblings';
import { BadgeProvider } from '@/src/contexts/BadgeContext';
import { NotificationProvider } from '@/src/contexts/NotificationContext';
import { useFonts } from 'expo-font';
import * as Font from 'expo-font';
import * as SplashScreen from 'expo-splash-screen';
import * as Sentry from '@sentry/react-native';
import { loadSavedLanguage } from '@/src/i18n';

// Initialize Sentry BEFORE anything else
Sentry.init({
  dsn: process.env.EXPO_PUBLIC_SENTRY_DSN,
  environment: __DEV__ ? 'development' : 'production',
  tracesSampleRate: 0.2,
  enableNative: true,
  enabled: !__DEV__, // Only send in production builds
});

// Log crashes, then hand them to the previous handler (Sentry reports them). People never
// see a debug dialog: the app either recovers or restarts.
if ((global as any).ErrorUtils) {
  const defaultHandler = (global as any).ErrorUtils.getGlobalHandler();
  (global as any).ErrorUtils.setGlobalHandler((error: any, isFatal: boolean) => {
    console.error('[NATIVE CRASH]', isFatal ? 'FATAL' : 'NON-FATAL', error?.message || error);
    defaultHandler(error, isFatal);
  });
}

SplashScreen.preventAutoHideAsync().catch(() => {});

// Debug: Show backend URL on first launch
const BACKEND_URL = 'https://frikt-backend-production.up.railway.app';
let hasShownDebug = false;

// On iPad (and any wide window) the app keeps the width of a large phone, centered:
// full-width cards and a full-width tab bar look stretched
const MAX_CONTENT_WIDTH = 640;

function RootLayoutNav() {
  const router = useRouter();
  const { user } = useAuth();
  const { notification } = usePushNotifications(!!user);

  useEffect(() => {
    if (!hasShownDebug) {
      hasShownDebug = true;
      console.log('[APP] Backend URL:', BACKEND_URL);
    }
  }, []);

  // Signed in: no longer "just looking around"
  useEffect(() => {
    if (user) setBrowsing(false);
  }, [user]);

  // Sync iOS app icon badge with server's unread count whenever user logs in
  // or when the app comes to foreground (catches stale badges after kills/relogin).
  useEffect(() => {
    if (!user) return;
    syncBadgeWithUnreadCount();
    let sub: any;
    try {
      sub = require('react-native').AppState.addEventListener('change', (state: string) => {
        if (state === 'active') {
          syncBadgeWithUnreadCount();
        }
      });
    } catch (e) {
      console.warn('[layout] AppState listener add failed:', e);
    }
    return () => {
      try { sub?.remove?.(); } catch (e) { console.warn('[layout] AppState cleanup failed:', e); }
    };
  }, [user]);

  // A notification tapped while the app is open or in the background
  useEffect(() => {
    const subscription = Notifications.addNotificationResponseReceivedListener((response) => {
      openFromNotification(router, response);
    });
    return () => subscription.remove();
  }, []);

  // A notification tapped while the app was closed: the OS keeps that tap for us to read,
  // because this screen didn't exist yet when it happened
  useEffect(() => {
    try {
      const last = Notifications.getLastNotificationResponse();
      if (last) {
        openFromNotification(router, last);
        Notifications.clearLastNotificationResponse?.();
      }
    } catch (e) {
      console.warn('[layout] could not read the launch notification:', e);
    }
  }, []);

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <View style={{ flex: 1, width: '100%', maxWidth: MAX_CONTENT_WIDTH, alignSelf: 'center' }}>
        <StatusBar style="auto" />
        <Stack screenOptions={{ headerShown: false }}>
          <Stack.Screen name="index" />
          <Stack.Screen name="(auth)" />
          <Stack.Screen name="(tabs)" />
          <Stack.Screen name="problem/[id]" options={{ presentation: 'card' }} />
          <Stack.Screen name="notifications" options={{ presentation: 'card' }} />
          <Stack.Screen name="notification-settings" options={{ presentation: 'card' }} />
          <Stack.Screen name="saved" options={{ presentation: 'card' }} />
          <Stack.Screen name="my-posts" options={{ presentation: 'card' }} />
          <Stack.Screen name="category/[id]" options={{ presentation: 'card' }} />
          <Stack.Screen name="edit-profile" options={{ presentation: 'card' }} />
          <Stack.Screen name="language" options={{ presentation: 'card' }} />
          <Stack.Screen name="edit-problem" options={{ presentation: 'card' }} />
          <Stack.Screen name="onboarding" options={{ presentation: 'card', gestureEnabled: false }} />
          <Stack.Screen name="new-frikt" options={{ presentation: 'modal' }} />
        </Stack>
      </View>
      {user ? <PushPrompt /> : null}
      <ActionSheetHost />
    </View>
  );
}

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts({
    // The UI uses the system font; Plus Jakarta Sans 800 is only for the "frikt." wordmark
    // and community initials
    'PlusJakartaSans_800ExtraBold': require('../assets/fonts/PlusJakartaSans_800ExtraBold.ttf'),
  });

  // The language this device chose before is applied before the first screen is drawn
  const [languageReady, setLanguageReady] = useState(false);
  useEffect(() => {
    loadSavedLanguage().finally(() => setLanguageReady(true));
  }, []);

  useEffect(() => {
    if ((fontsLoaded || fontError) && languageReady) {
      // Log font status for debugging
      const loadedList = Font.getLoadedFonts();
      console.log('[FONTS] Loaded:', fontsLoaded, 'Error:', fontError);
      console.log('[FONTS] Available fonts:', loadedList.filter(f => f.includes('Jakarta')));
      SplashScreen.hideAsync().catch(() => {});
    }
  }, [fontsLoaded, fontError, languageReady]);

  if ((!fontsLoaded && !fontError) || !languageReady) return null;

  return (
    <RootSiblingParent>
      <SafeAreaProvider>
        <AuthProvider>
          <NotificationProvider>
            <BadgeProvider>
              <RootLayoutNav />
            </BadgeProvider>
          </NotificationProvider>
        </AuthProvider>
      </SafeAreaProvider>
    </RootSiblingParent>
  );
}
