import { syncWidgetCommunities } from '../services/widgetSync';
import React, { createContext, useContext, useState, useEffect, ReactNode } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import { api } from '../services/api';
import { unregisterDevicePushToken } from '../services/notifications';
import { showToast } from '../services/toast';
import i18n, { normalizeLanguage, setAppLanguage } from '../i18n';
import * as Sentry from '@sentry/react-native';

// Helper functions for secure token storage
// SecureStore works on iOS and Android, but not on web
const TOKEN_KEY = 'auth_token';

async function getSecureToken(): Promise<string | null> {
  if (Platform.OS === 'web') {
    return AsyncStorage.getItem(TOKEN_KEY);
  }
  try {
    return await SecureStore.getItemAsync(TOKEN_KEY);
  } catch (error) {
    console.error('Error reading secure token:', error);
    return null;
  }
}

async function setSecureToken(token: string): Promise<void> {
  if (Platform.OS === 'web') {
    await AsyncStorage.setItem(TOKEN_KEY, token);
    return;
  }
  try {
    await SecureStore.setItemAsync(TOKEN_KEY, token);
  } catch (error) {
    console.error('Error saving secure token:', error);
  }
}

async function removeSecureToken(): Promise<void> {
  if (Platform.OS === 'web') {
    await AsyncStorage.removeItem(TOKEN_KEY);
    return;
  }
  try {
    await SecureStore.deleteItemAsync(TOKEN_KEY);
  } catch (error) {
    console.error('Error removing secure token:', error);
  }
}

interface User {
  id: string;
  email: string;
  name: string;
  displayName?: string;
  generated_name?: string; // nickname generated at sign-up
  avatarUrl?: string;
  bio?: string;
  city?: string;
  showCity?: boolean;
  created_at: string;
  role: string;
  status: string;
  rocket10_completed: boolean;
  streak_days: number;
  followed_categories: string[];
  // Using the app without an account (nickname only): `email` is a placeholder then
  is_guest?: boolean;
  // Language of the account ("en" | "es"): the app follows it
  language?: string;
}

// The language of the account is the source of truth: when we learn it, the app shows it
function followAccountLanguage(account?: { language?: string } | null) {
  const language = normalizeLanguage(account?.language);
  if (language) setAppLanguage(language);
}

interface AuthContextType {
  user: User | null;
  token: string | null;
  isLoading: boolean;
  isAdmin: boolean;
  isGuest: boolean;
  login: (email: string, password: string) => Promise<void>;
  register: (email: string, password: string) => Promise<void>;
  applyAuthResponse: (response: { access_token: string; user: any; merged_from_guest?: any }) => Promise<void>;
  logout: () => Promise<void>;
  refreshUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const isAdmin = user?.role === 'admin';
  const isGuest = !!user?.is_guest;

  useEffect(() => {
    loadStoredAuth();
    // The first relate / comment / post / save without a session starts a guest session
    api.setGuestStarter(async () => {
      const response = await api.createGuest();
      await applyAuthResponse(response);
    });
    return () => api.setGuestStarter(null);
  }, []);

  const loadStoredAuth = async () => {
    try {
      // Use SecureStore for token (sensitive), AsyncStorage for user data (non-sensitive)
      const storedToken = await getSecureToken();
      const storedUser = await AsyncStorage.getItem('auth_user');

      if (storedToken && storedUser) {
        // Open the app right away with the cached session. The server check below runs in
        // the background so a slow or waking-up server never blocks the first screen.
        const cachedUser = JSON.parse(storedUser);
        setToken(storedToken);
        setUser(cachedUser);
        followAccountLanguage(cachedUser);
        api.setToken(storedToken);
        setIsLoading(false);
        verifyStoredSession();
        return;
      }
    } catch (error) {
      console.error('Error loading auth:', error);
    }
    setIsLoading(false);
  };

  const verifyStoredSession = async () => {
    try {
      const response = await api.getMe(8000);
      setUser(response);
      followAccountLanguage(response);
      await AsyncStorage.setItem('auth_user', JSON.stringify(response));
      // Renew the session so active users are never logged out after 30 days
      api.refreshToken()
        .then(async (fresh) => {
          if (fresh) {
            api.setToken(fresh);
            setToken(fresh);
            await setSecureToken(fresh);
          }
        })
        .catch(() => {});
    } catch (error: any) {
      // Only sign out if the server rejected the session. Network errors, timeouts
      // or a restarting server must not log the user out: keep the cached session.
      const status = error?.response?.status;
      if (status === 401 || status === 403) {
        await logout();
      }
    }
  };

  const applyAuthResponse = async (response: { access_token: string; user: any; merged_from_guest?: any }) => {
    const { access_token, user: userData } = response;
    await setSecureToken(access_token);
    await AsyncStorage.setItem('auth_user', JSON.stringify(userData));
    api.setToken(access_token);
    setToken(access_token);
    setUser(userData);
    followAccountLanguage(userData);
    Sentry.setUser({ id: userData.id, username: userData.displayName || userData.name });
    // Someone who used the app as a guest and then signed in: what they did came along
    const m = response.merged_from_guest;
    const n = (m?.frikts || 0) + (m?.comments || 0) + (m?.relates || 0);
    if (n > 0) showToast(i18n.t('auth.activityCameWithYou'));
  };

  const login = async (email: string, password: string) => {
    const response = await api.login(email, password);
    await applyAuthResponse(response);
  };

  const register = async (email: string, password: string) => {
    const response = await api.register(email, password);
    await applyAuthResponse(response);
  };

  const logout = async () => {
    // Stop this device receiving the account's push notifications (needs the auth token,
    // so it runs first; it never throws and gives up quickly when offline).
    await unregisterDevicePushToken();
    // Remove token from secure storage
    await removeSecureToken();
    await AsyncStorage.removeItem('auth_user');
    api.setToken(null);
    setToken(null);
    setUser(null);
    Sentry.setUser(null);
    syncWidgetCommunities(null); // the widget must not keep showing this account's communities
  };

  const refreshUser = async () => {
    if (token) {
      try {
        const response = await api.getMe();
        setUser(response);
        followAccountLanguage(response);
        // User data is non-sensitive, keep in AsyncStorage
        await AsyncStorage.setItem('auth_user', JSON.stringify(response));
      } catch (error) {
        console.error('Error refreshing user:', error);
      }
    }
  };

  return (
    <AuthContext.Provider value={{ user, token, isLoading, isAdmin, isGuest, login, register, applyAuthResponse, logout, refreshUser }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
