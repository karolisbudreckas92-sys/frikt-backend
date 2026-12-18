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
import { colors, radius, fonts } from '@/src/theme/colors';
import SocialSignInButtons from '@/src/components/SocialSignInButtons';
import WordMark from '@/src/components/ui/WordMark';
import { routeAfterSignIn } from '@/src/services/browse';
import { friendlyError, isValidEmail } from '@/src/services/errors';
import { useGoHome } from '@/src/hooks/useGoHome';
import SegmentedControl from '@/src/components/ui/SegmentedControl';
import { LANGUAGE_NAMES, SUPPORTED_LANGUAGES, useLanguage } from '@/src/i18n';
import { useTranslation } from 'react-i18next';

export default function Register() {
  const { t } = useTranslation();
  const router = useRouter();
  const { register, isGuest, user } = useAuth();
  const goHome = useGoHome();
  const { language, setLanguage } = useLanguage();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [error, setError] = useState('');

  const handleRegister = async () => {
    if (!email.trim() || !password.trim()) {
      setError(t('auth.register.enterYourEmailAndA'));
      return;
    }
    if (!isValidEmail(email)) {
      setError(t('auth.register.checkYourEmailAddress'));
      return;
    }
    if (password.length < 6) {
      setError(t('auth.register.useAtLeast6Characters'));
      return;
    }
    if (!acceptedTerms) {
      setError(t('auth.register.acceptTheTermsConditionsTo'));
      return;
    }
    setError('');

    setIsLoading(true);
    try {
      await register(email.trim(), password);
      const next = await routeAfterSignIn();
      if (next === '/onboarding') router.replace('/onboarding');
      else goHome();
    } catch (error: any) {
      setError(friendlyError(error, t('auth.register.couldntCreateAccount')));
    } finally {
      setIsLoading(false);
    }
  };

  const isFormValid = email.trim() && password.trim() && acceptedTerms;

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
            <Text style={styles.tagline}>{t('auth.register.shareFrictionsFindPatterns')}</Text>
          </View>

          <View style={styles.form}>
            <Text style={styles.title}>{isGuest ? t('auth.register.saveYourAccount') : t('auth.register.createAccount')}</Text>
            <Text style={styles.subtitle}>
              {isGuest ? t('auth.register.keepYourNicknameAndEverything') : t('auth.register.anonymousByDefaultNoName')}
            </Text>

            {/* Chosen before anything else: the screen changes language as soon as it is tapped, and
                the account (and its notifications and emails) are created in it */}
            <View style={styles.languageRow} testID="register-language">
              {/* i18n-ignore: both languages on purpose */}
              <Text style={styles.languageLabel}>Language / Idioma</Text>
              <SegmentedControl
                options={SUPPORTED_LANGUAGES.map((code) => ({ value: code, label: LANGUAGE_NAMES[code] }))}
                value={language}
                onChange={(v) => v && setLanguage(v)}
                testIDPrefix="register-language"
              />
            </View>

            <SocialSignInButtons
              mode="register"
              onSuccess={async (signedInUser) => {
                // Apple/Google may sign in an account that already exists: skip the intro then
                const next = await routeAfterSignIn(!!signedInUser?.onboarding_completed);
                if (next === '/onboarding') router.replace('/onboarding');
                else goHome();
              }}
            />

            <View style={styles.group}>
              <TextInput
                style={styles.input}
                placeholder={t('auth.register.email')}
                placeholderTextColor={colors.secondary}
                value={email}
                onChangeText={(t) => { setEmail(t); if (error) setError(''); }}
                keyboardType="email-address"
                autoCapitalize="none"
                autoCorrect={false}
                autoComplete="email"
                textContentType="emailAddress"
                accessibilityLabel={t('auth.register.email')}
                data-testid="register-email"
              />
              <View style={styles.separator} />
              <View style={styles.passwordRow}>
                <TextInput
                  style={[styles.input, { flex: 1 }]}
                  placeholder={t('auth.register.password')}
                  placeholderTextColor={colors.secondary}
                  value={password}
                  onChangeText={(t) => { setPassword(t); if (error) setError(''); }}
                  secureTextEntry={!showPassword}
                  autoCapitalize="none"
                  autoCorrect={false}
                  autoComplete="new-password"
                  textContentType="newPassword"
                  returnKeyType="go"
                  onSubmitEditing={handleRegister}
                  accessibilityLabel={t('auth.register.password')}
                  data-testid="register-password"
                />
                <TouchableOpacity
                  onPress={() => setShowPassword(!showPassword)}
                  style={styles.eyeButton}
                  accessibilityRole="button"
                  accessibilityLabel={showPassword ? t('auth.register.hidePassword') : t('auth.register.showPassword')}
                >
                  <Ionicons name={showPassword ? 'eye-off-outline' : 'eye-outline'} size={20} color={colors.secondary} />
                </TouchableOpacity>
              </View>
            </View>

            <View style={styles.termsRow}>
              <TouchableOpacity
                style={styles.termsToggle}
                onPress={() => setAcceptedTerms(!acceptedTerms)}
                activeOpacity={0.7}
                accessibilityRole="checkbox"
                accessibilityLabel={t('auth.register.iAcceptTheTermsConditions')}
                accessibilityState={{ checked: acceptedTerms }}
                data-testid="terms-checkbox"
              >
                <View style={[styles.checkbox, acceptedTerms && styles.checkboxChecked]}>
                  {acceptedTerms && <Ionicons name="checkmark" size={14} color={colors.onButton} />}
                </View>
                <Text style={styles.termsText}>{t('auth.register.iAcceptTheTermsConditions')}</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => router.push('/terms')}
                style={styles.termsRead}
                accessibilityRole="link"
                accessibilityLabel={t('auth.register.readTheTermsConditions')}
                data-testid="terms-read"
              >
                <Text style={styles.termsLink}>{t('auth.register.read')}</Text>
              </TouchableOpacity>
            </View>

            {error ? (
              <Text style={styles.errorText} accessibilityLiveRegion="polite">
                {error}
              </Text>
            ) : null}

            <TouchableOpacity
              style={[styles.button, (!isFormValid || isLoading) && styles.buttonDisabled]}
              onPress={handleRegister}
              disabled={!isFormValid || isLoading}
              data-testid="register-submit"
            >
              {isLoading ? (
                <ActivityIndicator color={colors.onButton} />
              ) : (
                <Text style={[styles.buttonText, (!isFormValid || isLoading) && styles.buttonTextDisabled]}>
                  {t('common.createAccount')}
                </Text>
              )}
            </TouchableOpacity>

            <Text style={styles.nicknameHint}>
              {isGuest
                ? (user?.displayName ? t('auth.register.youStayNickname', { name: user.displayName }) : t('auth.register.youKeepNickname'))
                : t('auth.register.youllGetANicknameLike')}
            </Text>

            <View style={styles.footer}>
              <Text style={styles.footerText}>{t('auth.register.alreadyHaveAnAccount')} </Text>
              <Link href="/(auth)/login" asChild>
                <TouchableOpacity accessibilityRole="button" hitSlop={{ top: 12, bottom: 12 }}>
                  <Text style={styles.footerLink}>{t('common.signIn')}</Text>
                </TouchableOpacity>
              </Link>
            </View>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  languageRow: { marginBottom: 16 },
  languageLabel: { fontSize: 13, lineHeight: 18, fontWeight: '600', color: colors.secondary, marginBottom: 6 },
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
  termsRow: { flexDirection: 'row', alignItems: 'center', marginTop: 14, paddingLeft: 4 },
  termsToggle: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 44 },
  termsRead: { minWidth: 56, minHeight: 44, paddingHorizontal: 12, alignItems: 'center', justifyContent: 'center' },
  checkbox: { width: 24, height: 24, borderRadius: 12, borderWidth: 2, borderColor: colors.secondary, alignItems: 'center', justifyContent: 'center' },
  checkboxChecked: { backgroundColor: colors.button, borderColor: colors.button },
  termsText: { flex: 1, fontSize: 15, lineHeight: 20, color: colors.label },
  termsLink: { color: colors.accentText, fontWeight: '600' },
  errorText: { fontSize: 15, lineHeight: 20, color: colors.destructive, marginTop: 10, marginHorizontal: 4 },
  button: { height: 52, borderRadius: 26, backgroundColor: colors.button, alignItems: 'center', justifyContent: 'center', marginTop: 14 },
  buttonDisabled: { opacity: 0.4 },
  buttonText: { fontSize: 17, fontWeight: '600', color: colors.onButton },
  buttonTextDisabled: {},
  nicknameHint: { fontSize: 13, lineHeight: 18, color: colors.secondary, textAlign: 'center', marginTop: 12, marginHorizontal: 8 },
  footer: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', marginTop: 16, flexWrap: 'wrap' },
  footerText: { fontSize: 15, color: colors.secondary },
  footerLink: { fontSize: 15, fontWeight: '600', color: colors.accentText },
});
