import React, { useState, useEffect } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Platform, ActivityIndicator, Alert } from 'react-native';
import { Link } from 'expo-router';
import * as AppleAuthentication from 'expo-apple-authentication';
import { GoogleSignin, statusCodes } from '@react-native-google-signin/google-signin';
import Constants from 'expo-constants';
import { Ionicons } from '@expo/vector-icons';
import { api } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { isDark } from '@/src/theme/tokens';
import { colors, fonts, radius } from '../theme/colors';
import { Trans, useTranslation } from 'react-i18next';

// NOTE: Replace at integration time (or inject via EAS env vars). These are placeholders
// matching the SOCIAL_LOGIN.md "Google client ids" step; they must match what the backend
// trusts in GOOGLE_CLIENT_IDS.
const WEB_CLIENT_ID =
  (Constants.expoConfig?.extra as any)?.googleWebClientId ||
  (process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID as string | undefined) ||
  '';
const IOS_CLIENT_ID =
  (Constants.expoConfig?.extra as any)?.googleIosClientId ||
  (process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID as string | undefined) ||
  '';

// Google needs the web client id, and on iOS also the iOS client id (plus the matching
// iosUrlScheme in app.json). Until then the button is hidden instead of failing.
const GOOGLE_CONFIGURED = !!WEB_CLIENT_ID && (Platform.OS !== 'ios' || !!IOS_CLIENT_ID);

// The server returns {detail: "..."} or, for validation errors, {detail: [{msg}]}
const errorText = (err: any, fallback: string): string => {
  const detail = err?.response?.data?.detail;
  if (typeof detail === 'string') return detail;
  if (Array.isArray(detail) && detail[0]?.msg) return String(detail[0].msg);
  return fallback;
};

interface Props {
  // Receives the signed-in user so the caller can decide where to go (e.g. onboarding)
  onSuccess?: (user: any) => void;
  mode?: 'login' | 'register';
}

export default function SocialSignInButtons({ onSuccess, mode = 'login' }: Props) {
  const { t } = useTranslation();
  const { applyAuthResponse } = useAuth();
  const [appleAvailable, setAppleAvailable] = useState(false);
  const [busy, setBusy] = useState<null | 'apple' | 'google'>(null);

  useEffect(() => {
    if (Platform.OS !== 'ios') return;
    AppleAuthentication.isAvailableAsync().then(setAppleAvailable).catch(() => setAppleAvailable(false));
  }, []);

  useEffect(() => {
    if (!GOOGLE_CONFIGURED) return;
    try {
      GoogleSignin.configure({
        webClientId: WEB_CLIENT_ID,
        iosClientId: IOS_CLIENT_ID || undefined,
      });
    } catch (e) {
      // noop
    }
  }, []);

  const handleApple = async () => {
    if (busy) return;
    setBusy('apple');
    try {
      const credential = await AppleAuthentication.signInAsync({
        requestedScopes: [AppleAuthentication.AppleAuthenticationScope.EMAIL],
      });
      if (!credential.identityToken) {
        Alert.alert(t('auth.social.appleSignIn'), t('auth.social.couldntReadTheAppleToken'));
        return;
      }
      const response = await api.appleAuth(credential.identityToken);
      await applyAuthResponse(response);
      onSuccess?.(response.user);
    } catch (err: any) {
      if (err?.code === 'ERR_REQUEST_CANCELED') return; // user cancelled → silent
      Alert.alert(t('auth.social.signIn'), errorText(err, t('auth.social.appleFailed')));
    } finally {
      setBusy(null);
    }
  };

  const handleGoogle = async () => {
    if (busy) return;
    if (!GOOGLE_CONFIGURED) return;
    setBusy('google');
    try {
      await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true }).catch(() => {});
      const result: any = await GoogleSignin.signIn();
      // v13+ doesn't throw when the user closes the Google window: it returns {type: 'cancelled'}
      if (result?.type === 'cancelled') return;
      // Both legacy and new return shapes
      const idToken: string | undefined = result?.idToken || result?.data?.idToken;
      if (!idToken) {
        Alert.alert(t('auth.social.googleSignIn'), t('auth.social.couldntReadTheGoogleToken'));
        return;
      }
      const response = await api.googleAuth(idToken);
      await applyAuthResponse(response);
      onSuccess?.(response.user);
    } catch (err: any) {
      const code = err?.code;
      if (code === statusCodes.SIGN_IN_CANCELLED || code === statusCodes.IN_PROGRESS) return; // silent
      Alert.alert(t('auth.social.signIn'), errorText(err, t('auth.social.googleFailed')));
    } finally {
      setBusy(null);
    }
  };

  const showApple = Platform.OS === 'ios' && appleAvailable;
  const showGoogle = GOOGLE_CONFIGURED;

  if (!showApple && !showGoogle) return null;

  return (
    <View style={styles.wrap}>
      {showApple && (
        <AppleAuthentication.AppleAuthenticationButton
          buttonType={
            mode === 'register'
              ? AppleAuthentication.AppleAuthenticationButtonType.SIGN_UP
              : AppleAuthentication.AppleAuthenticationButtonType.SIGN_IN
          }
          buttonStyle={isDark ? AppleAuthentication.AppleAuthenticationButtonStyle.WHITE : AppleAuthentication.AppleAuthenticationButtonStyle.BLACK}
          cornerRadius={26}
          style={styles.appleButton}
          onPress={handleApple}
        />
      )}

      {showGoogle && (
        <TouchableOpacity
          style={styles.googleButton}
          onPress={handleGoogle}
          activeOpacity={0.8}
          disabled={busy === 'google'}
          data-testid="google-signin-btn"
        >
          {busy === 'google' ? (
            <ActivityIndicator color={colors.label} />
          ) : (
            <>
              <Ionicons name="logo-google" size={18} color={colors.label} />
              <Text style={styles.googleText}>
                {mode === 'register' ? t('auth.social.signUpWithGoogle') : t('auth.social.continueWithGoogle')}
              </Text>
            </>
          )}
        </TouchableOpacity>
      )}

      <Text style={styles.consent}>
        <Trans
          i18nKey="auth.social.consent"
          components={{
            terms: <Link href="/terms" style={styles.consentLink} />,
            privacy: <Link href="/privacy-policy" style={styles.consentLink} />,
          }}
        />
      </Text>

      <View style={styles.divider} data-testid="or-divider">
        <View style={styles.dividerLine} />
        <Text style={styles.dividerText}>{t('auth.social.orUseEmail')}</Text>
        <View style={styles.dividerLine} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { width: '100%', marginBottom: 18 },
  appleButton: { width: '100%', height: 52, marginBottom: 10 },
  googleButton: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10,
    width: '100%', height: 52, backgroundColor: colors.card,
    borderWidth: StyleSheet.hairlineWidth, borderColor: colors.separator, borderRadius: 26,
  },
  googleText: { fontSize: 17, color: colors.label, fontWeight: '600' },
  consent: { marginTop: 12, fontSize: 13, lineHeight: 18, color: colors.secondary, textAlign: 'center' },
  consentLink: { color: colors.label, textDecorationLine: 'underline' },
  divider: { flexDirection: 'row', alignItems: 'center', marginTop: 18 },
  dividerLine: { flex: 1, height: StyleSheet.hairlineWidth, backgroundColor: colors.separator },
  dividerText: { marginHorizontal: 10, fontSize: 13, color: colors.secondary },
});
