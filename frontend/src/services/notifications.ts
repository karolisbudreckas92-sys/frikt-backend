import { useEffect, useRef, useState } from 'react';
import { Platform, AppState, AppStateStatus } from 'react-native';
import * as Notifications from 'expo-notifications';
import * as Device from 'expo-device';
import Constants from 'expo-constants';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { api } from './api';

const LAST_TOKEN_REGISTRATION_KEY = 'last_push_token_registration';
const PUSH_TOKEN_KEY = 'push_token';
const TOKEN_REFRESH_INTERVAL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

// Configure notification behavior
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: true,
    shouldPlaySound: true,
    shouldSetBadge: true,
    // SDK 53+ keys (kept alongside legacy ones for compatibility)
    shouldShowBanner: true,
    shouldShowList: true,
  }),
});

/**
 * Force-set the iOS app icon badge to a specific value.
 * Uses the canonical `setBadgeCountAsync` (the legacy `setBadgeCount` named
 * export does not exist in expo-notifications 0.32+).
 */
async function setBadgeCountSafe(count: number): Promise<void> {
  try {
    await Notifications.setBadgeCountAsync(Math.max(0, count));
  } catch (e) {
    console.warn('[badge] setBadgeCountAsync failed:', e);
  }
}

/**
 * Sync iOS app icon badge with the server's authoritative unread count.
 * Called on login, on app foreground, and after marking notifications as read.
 */
export async function syncBadgeWithUnreadCount(): Promise<number> {
  try {
    const data = await api.getNotifications();
    const count = data?.unread_count ?? 0;
    await setBadgeCountSafe(count);
    return count;
  } catch (e) {
    console.warn('[badge] syncBadgeWithUnreadCount failed:', e);
    return -1;
  }
}

/**
 * Clear the iOS app icon badge AND dismiss any banners in Notification Center.
 * Always sets the badge to 0 explicitly.
 */
export async function clearNotificationBadge(): Promise<void> {
  try {
    await Notifications.dismissAllNotificationsAsync();
  } catch (e) {
    console.warn('[badge] dismissAllNotificationsAsync failed:', e);
  }
  await setBadgeCountSafe(0);
}

async function rememberPushToken(token: string): Promise<void> {
  try {
    await AsyncStorage.setItem(PUSH_TOKEN_KEY, token);
  } catch (e) {
    console.warn('[notifications] could not store push token:', e);
  }
}

/**
 * Stop push notifications for the current account on THIS device.
 * Call on logout while the auth token is still set. Never throws.
 */
export async function unregisterDevicePushToken(): Promise<void> {
  try {
    const token = await AsyncStorage.getItem(PUSH_TOKEN_KEY);
    if (!token) return;
    await api.unregisterPushToken(token);
    await AsyncStorage.multiRemove([PUSH_TOKEN_KEY, LAST_TOKEN_REGISTRATION_KEY]);
  } catch (e) {
    console.warn('[notifications] unregister on logout failed:', e);
  }
}

/** Whether the OS has granted notification permission to the app. */
export async function hasPushPermission(): Promise<boolean> {
  try {
    const { status } = await Notifications.getPermissionsAsync();
    return status === 'granted';
  } catch (e) {
    return false;
  }
}

/**
 * Register this device's push token, but only if the OS already granted permission.
 * Never shows the system prompt: that is only asked from a moment where it makes sense
 * (after the first frikt, or after joining a community). iOS only lets us ask once.
 */
async function registerPushTokenIfGranted(): Promise<string | undefined> {
  if (!Device.isDevice) return undefined;
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('default', {
      name: 'default',
      importance: Notifications.AndroidImportance.MAX,
      vibrationPattern: [0, 250, 250, 250],
    });
  }
  const { status } = await Notifications.getPermissionsAsync();
  if (status !== 'granted') return undefined;
  try {
    const projectId = Constants.expoConfig?.extra?.eas?.projectId;
    const token = (await Notifications.getExpoPushTokenAsync({ projectId })).data;
    await api.registerPushToken(token, Platform.OS);
    await rememberPushToken(token);
    await AsyncStorage.setItem(LAST_TOKEN_REGISTRATION_KEY, Date.now().toString());
    await syncBadgeWithUnreadCount();
    return token;
  } catch (error) {
    console.error('Error getting push token:', error);
    return undefined;
  }
}

/** Show the system permission prompt now (after our own explanation) and register. */
export async function enablePushNotifications(): Promise<boolean> {
  if (!Device.isDevice) return false;
  try {
    const { status } = await Notifications.requestPermissionsAsync();
    if (status !== 'granted') return false;
    await registerPushTokenIfGranted();
    return true;
  } catch (e) {
    console.warn('[notifications] enable failed:', e);
    return false;
  }
}

const PUSH_PROMPT_KEY = 'push_prompt_last_shown';
const PUSH_PROMPT_COOLDOWN_MS = 3 * 24 * 60 * 60 * 1000;
export type PushPromptReason = 'post' | 'join' | 'create';
let pushPromptListener: ((reason: PushPromptReason) => void) | null = null;

/** The app's PushPrompt component registers itself here. */
export function setPushPromptListener(listener: ((reason: PushPromptReason) => void) | null) {
  pushPromptListener = listener;
}

/**
 * Ask "Want to know when people relate?" at a meaningful moment, only if the OS has not
 * been asked yet and we haven't asked in the last few days.
 */
export async function maybeAskForPush(reason: PushPromptReason): Promise<void> {
  try {
    if (!Device.isDevice || !pushPromptListener) return;
    const { status } = await Notifications.getPermissionsAsync();
    if (status !== 'undetermined') return;
    const last = await AsyncStorage.getItem(PUSH_PROMPT_KEY);
    if (last && Date.now() - parseInt(last, 10) < PUSH_PROMPT_COOLDOWN_MS) return;
    await AsyncStorage.setItem(PUSH_PROMPT_KEY, Date.now().toString());
    pushPromptListener(reason);
  } catch (e) {
    console.warn('[notifications] maybeAskForPush failed:', e);
  }
}

export function usePushNotifications(enabled: boolean = true) {
  const [expoPushToken, setExpoPushToken] = useState<string | undefined>();
  const [notification, setNotification] = useState<Notifications.Notification | undefined>();
  const notificationListener = useRef<any>(undefined);
  const responseListener = useRef<any>(undefined);
  const tokenListener = useRef<any>(undefined);

  useEffect(() => {
    if (!enabled) return;
    registerForPushNotifications();

    notificationListener.current = Notifications.addNotificationReceivedListener(n => {
      setNotification(n);
    });

    responseListener.current = Notifications.addNotificationResponseReceivedListener(_response => {
      // User tapped on notification — handled in _layout
    });

    // Listen for token rotation
    tokenListener.current = Notifications.addPushTokenListener(async (tokenData) => {
      const newToken = tokenData.data;
      if (newToken) {
        setExpoPushToken(newToken);
        try {
          await api.registerPushToken(newToken, Platform.OS);
          await rememberPushToken(newToken);
          await AsyncStorage.setItem(LAST_TOKEN_REGISTRATION_KEY, Date.now().toString());
        } catch (e) {
          console.error('Failed to re-register rotated push token:', e);
        }
      }
    });

    // Re-register token on app foreground if stale (>7 days) + always sync badge
    let appStateListener: any;
    try {
      appStateListener = AppState.addEventListener('change', handleAppStateChange);
    } catch (e) {
      console.warn('[notifications] AppState.addEventListener failed:', e);
    }

    return () => {
      // Cleanup must be bulletproof: a crash here on logout will hard-crash the app.
      try {
        notificationListener.current?.remove?.();
      } catch (e) {
        console.warn('[notifications] cleanup notificationListener failed:', e);
      }
      try {
        responseListener.current?.remove?.();
      } catch (e) {
        console.warn('[notifications] cleanup responseListener failed:', e);
      }
      try {
        tokenListener.current?.remove?.();
      } catch (e) {
        console.warn('[notifications] cleanup tokenListener failed:', e);
      }
      try {
        appStateListener?.remove?.();
      } catch (e) {
        console.warn('[notifications] cleanup appStateListener failed:', e);
      }
      notificationListener.current = undefined;
      responseListener.current = undefined;
      tokenListener.current = undefined;
    };
  }, [enabled]);

  const handleAppStateChange = async (state: AppStateStatus) => {
    if (state === 'active') {
      // Always sync badge when app becomes active — if server says 0, clear
      const serverCount = await syncBadgeWithUnreadCount();
      if (serverCount === 0) {
        await setBadgeCountSafe(0);
      }
      // Token freshness check
      const lastRegistered = await AsyncStorage.getItem(LAST_TOKEN_REGISTRATION_KEY);
      const now = Date.now();
      if (!lastRegistered || (now - parseInt(lastRegistered)) > TOKEN_REFRESH_INTERVAL_MS) {
        await registerForPushNotifications();
      }
    }
  };

  async function registerForPushNotifications() {
    const token = await registerPushTokenIfGranted();
    if (token) setExpoPushToken(token);
  }

  return { expoPushToken, notification };
}
