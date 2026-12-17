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

export default function Register() {
  const router = useRouter();
  const { register } = useAuth();
  const goHome = useGoHome();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [error, setError] = useState('');

  const handleRegister = async () => {
    if (!email.trim() || !password.trim()) {
      setError('Enter your email and a password.');
      return;
    }
    if (!isValidEmail(email)) {
      setError('Check your email address.');
      return;
    }
    if (password !== confirmPassword) {
      setError("The passwords don't match. Type the same password twice.");
      return;
    }
    if (password.length < 6) {
      setError('Use at least 6 characters for your password.');
      return;
    }
    if (!acceptedTerms) {
      setError('Accept the Terms & Conditions to continue.');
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
      setError(friendlyError(error, "Couldn't create your account. Try again."));
    } finally {
      setIsLoading(false);
    }
  };

  const isFormValid =
    email.trim() && password.trim() && confirmPassword && password === confirmPassword && acceptedTerms;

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
            <Text style={styles.tagline}>Share frictions. Find patterns.</Text>
          </View>

          <View style={styles.form}>
            <Text style={styles.title}>Create account</Text>
            <Text style={styles.subtitle}>One tap. No name needed.</Text>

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
                placeholder="Email"
                placeholderTextColor={colors.secondary}
                value={email}
                onChangeText={(t) => { setEmail(t); if (error) setError(''); }}
                keyboardType="email-address"
                autoCapitalize="none"
                autoCorrect={false}
                autoComplete="email"
                textContentType="emailAddress"
                accessibilityLabel="Email"
                data-testid="register-email"
              />
              <View style={styles.separator} />
              <View style={styles.passwordRow}>
                <TextInput
                  style={[styles.input, { flex: 1 }]}
                  placeholder="Password"
                  placeholderTextColor={colors.secondary}
                  value={password}
                  onChangeText={(t) => { setPassword(t); if (error) setError(''); }}
                  secureTextEntry={!showPassword}
                  autoCapitalize="none"
                  autoCorrect={false}
                  autoComplete="new-password"
                  textContentType="newPassword"
                  accessibilityLabel="Password"
                  data-testid="register-password"
                />
                <TouchableOpacity
                  onPress={() => setShowPassword(!showPassword)}
                  style={styles.eyeButton}
                  accessibilityRole="button"
                  accessibilityLabel={showPassword ? 'Hide password' : 'Show password'}
                >
                  <Ionicons name={showPassword ? 'eye-off-outline' : 'eye-outline'} size={20} color={colors.secondary} />
                </TouchableOpacity>
              </View>
              <View style={styles.separator} />
              <TextInput
                style={styles.input}
                placeholder="Confirm Password"
                placeholderTextColor={colors.secondary}
                value={confirmPassword}
                onChangeText={(t) => { setConfirmPassword(t); if (error) setError(''); }}
                secureTextEntry={!showPassword}
                autoCapitalize="none"
                autoCorrect={false}
                autoComplete="new-password"
                textContentType="newPassword"
                accessibilityLabel="Confirm password"
                data-testid="register-confirm"
              />
            </View>

            <View style={styles.termsRow}>
              <TouchableOpacity
                style={styles.termsToggle}
                onPress={() => setAcceptedTerms(!acceptedTerms)}
                activeOpacity={0.7}
                accessibilityRole="checkbox"
                accessibilityLabel="I accept the Terms & Conditions"
                accessibilityState={{ checked: acceptedTerms }}
                data-testid="terms-checkbox"
              >
                <View style={[styles.checkbox, acceptedTerms && styles.checkboxChecked]}>
                  {acceptedTerms && <Ionicons name="checkmark" size={14} color={colors.onButton} />}
                </View>
                <Text style={styles.termsText}>I accept the Terms & Conditions</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => router.push('/terms')}
                style={styles.termsRead}
                accessibilityRole="link"
                accessibilityLabel="Read the Terms & Conditions"
                data-testid="terms-read"
              >
                <Text style={styles.termsLink}>Read</Text>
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
                  Create Account
                </Text>
              )}
            </TouchableOpacity>

            <Text style={styles.nicknameHint}>
              You'll get a nickname like "Willow482". You can change it anytime in your profile.
            </Text>

            <View style={styles.footer}>
              <Text style={styles.footerText}>Already have an account? </Text>
              <Link href="/(auth)/login" asChild>
                <TouchableOpacity accessibilityRole="button" hitSlop={{ top: 12, bottom: 12 }}>
                  <Text style={styles.footerLink}>Sign In</Text>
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
