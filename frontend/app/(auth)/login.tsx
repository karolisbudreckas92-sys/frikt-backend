import React, { useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  ActivityIndicator,
  Alert,
} from 'react-native';
import { useRouter, Link } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '@/src/context/AuthContext';
import { colors, fonts} from '@/src/theme/colors';
import SocialSignInButtons from '@/src/components/SocialSignInButtons';
import { setBrowsing, markIntroSeen } from '@/src/services/browse';
import { friendlyError, isValidEmail } from '@/src/services/errors';
import { useGoHome } from '@/src/hooks/useGoHome';
import WordMark from '@/src/components/ui/WordMark';
import { useTranslation } from 'react-i18next';

// Custom Logo Mark Component - exact brand specs from SVG
// SVG proportions: top=358, middle=336 (94%), bottom=214 (60%), dot r=50

export default function Login() {
  const { t } = useTranslation();
  const router = useRouter();
  const { login, isGuest, user } = useAuth();
  const goHome = useGoHome();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');

  const handleLogin = async () => {
    if (!email.trim() || !password.trim()) {
      setError(t('auth.login.enterYourEmailAndPassword'));
      return;
    }
    if (!isValidEmail(email)) {
      setError(t('auth.login.checkYourEmailAddress'));
      return;
    }
    setError('');

    setIsLoading(true);
    try {
      await login(email.trim(), password);
      await markIntroSeen();
      goHome();
    } catch (error: any) {
      setError(friendlyError(error, t('auth.login.couldntSignIn')));
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <SafeAreaView style={styles.container}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={styles.keyboardView}
      >
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.header}>
            <WordMark size={44} />
            <Text style={styles.tagline}>{t('auth.login.shareFrictionsFindPatterns')}</Text>
          </View>

          <View style={styles.form}>
            <Text style={styles.title}>{t('auth.login.welcomeBack')}</Text>
            <Text style={styles.subtitle}>
              {isGuest
                ? t('auth.guestSignInKeeps', { name: user?.displayName || t('auth.aGuest') })
                : t('auth.login.signInToKeepSharing')}
            </Text>

            <SocialSignInButtons
              mode="login"
              onSuccess={async (signedInUser) => {
                // Apple/Google on the login screen can also create a new account
                if (signedInUser && signedInUser.onboarding_completed === false) {
                  router.replace('/onboarding');
                  return;
                }
                await markIntroSeen();
                goHome();
              }}
            />

            <View style={styles.group}>
              <TextInput
                style={styles.input}
                placeholder={t('auth.login.email')}
                placeholderTextColor={colors.secondary}
                value={email}
                onChangeText={(t) => { setEmail(t); if (error) setError(''); }}
                keyboardType="email-address"
                autoCapitalize="none"
                autoCorrect={false}
                autoComplete="email"
                textContentType="emailAddress"
                accessibilityLabel={t('auth.login.email')}
              />
              <View style={styles.separator} />
              <View style={styles.passwordRow}>
                <TextInput
                  style={[styles.input, { flex: 1 }]}
                  placeholder={t('auth.login.password')}
                  placeholderTextColor={colors.secondary}
                  value={password}
                  onChangeText={(t) => { setPassword(t); if (error) setError(''); }}
                  secureTextEntry={!showPassword}
                  autoCapitalize="none"
                  autoCorrect={false}
                  autoComplete="current-password"
                  textContentType="password"
                  onSubmitEditing={handleLogin}
                  returnKeyType="go"
                  accessibilityLabel={t('auth.login.password')}
                />
                <TouchableOpacity
                  onPress={() => setShowPassword(!showPassword)}
                  style={styles.eyeButton}
                  accessibilityRole="button"
                  accessibilityLabel={showPassword ? t('auth.login.hidePassword') : t('auth.login.showPassword')}
                >
                  <Ionicons name={showPassword ? 'eye-off-outline' : 'eye-outline'} size={20} color={colors.secondary} />
                </TouchableOpacity>
              </View>
            </View>

            {error ? (
              <Text style={styles.errorText} accessibilityLiveRegion="polite">
                {error}
              </Text>
            ) : null}

            <TouchableOpacity
              style={[styles.button, isLoading && styles.buttonDisabled]}
              onPress={handleLogin}
              disabled={isLoading}
              accessibilityRole="button"
            >
              {isLoading ? (
                <ActivityIndicator color={colors.onButton} />
              ) : (
                <Text style={styles.buttonText}>{t('common.signIn')}</Text>
              )}
            </TouchableOpacity>

            <Link href="/(auth)/forgot-password" asChild>
              <TouchableOpacity style={styles.forgotPassword} accessibilityRole="button">
                <Text style={styles.forgotPasswordText}>{t('auth.login.forgotPassword')}</Text>
              </TouchableOpacity>
            </Link>

            <View style={styles.footer}>
              <Text style={styles.footerText}>{t('auth.login.dontHaveAnAccount')} </Text>
              <Link href="/(auth)/register" asChild>
                <TouchableOpacity accessibilityRole="button" hitSlop={{ top: 12, bottom: 12 }}>
                  <Text style={styles.footerLink}>{t('auth.login.signUp')}</Text>
                </TouchableOpacity>
              </Link>
            </View>

            <TouchableOpacity
              onPress={async () => {
                await setBrowsing(true);
                goHome();
              }}
              style={styles.browseButton}
              accessibilityRole="button"
              data-testid="browse-first-btn"
            >
              <Text style={styles.browseText}>{t('auth.login.lookAroundFirst')}</Text>
            </TouchableOpacity>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg },
  keyboardView: { flex: 1 },
  scrollContent: { flexGrow: 1, justifyContent: 'center', paddingHorizontal: 16, paddingVertical: 24 },
  header: { alignItems: 'center', marginBottom: 28 },
  tagline: { fontSize: 15, lineHeight: 20, color: colors.secondary, marginTop: 4 },
  form: { width: '100%', maxWidth: 440, alignSelf: 'center' },
  title: { fontSize: 28, lineHeight: 34, fontWeight: '700', color: colors.label, textAlign: 'center' },
  subtitle: { fontSize: 15, lineHeight: 20, color: colors.secondary, textAlign: 'center', marginTop: 4, marginBottom: 22 },
  group: { backgroundColor: colors.card, borderRadius: 28, overflow: 'hidden' },
  separator: { height: StyleSheet.hairlineWidth, backgroundColor: colors.separator, marginLeft: 18 },
  input: { minHeight: 52, paddingHorizontal: 18, paddingVertical: 14, fontSize: 17, color: colors.label },
  passwordRow: { flexDirection: 'row', alignItems: 'center', paddingRight: 6 },
  eyeButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  errorText: { fontSize: 15, lineHeight: 20, color: colors.destructive, marginTop: 10, marginHorizontal: 4 },
  button: { height: 52, borderRadius: 26, backgroundColor: colors.button, alignItems: 'center', justifyContent: 'center', marginTop: 16 },
  buttonDisabled: { opacity: 0.6 },
  buttonText: { fontSize: 17, fontWeight: '600', color: colors.onButton },
  forgotPassword: { alignSelf: 'center', paddingVertical: 12, marginTop: 6 },
  forgotPasswordText: { fontSize: 15, fontWeight: '600', color: colors.accentText },
  footer: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', marginTop: 4, flexWrap: 'wrap' },
  footerText: { fontSize: 15, color: colors.secondary },
  footerLink: { fontSize: 15, fontWeight: '600', color: colors.accentText },
  browseButton: { alignSelf: 'center', marginTop: 14, minHeight: 44, paddingHorizontal: 20, borderRadius: 22, backgroundColor: colors.fill, alignItems: 'center', justifyContent: 'center' },
  browseText: { fontSize: 15, fontWeight: '600', color: colors.label },
});
