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
import { colors, fonts} from '@/src/theme/colors';
import WordMark from '@/src/components/ui/WordMark';
import { GlassButton } from '@/src/components/ui/Glass';
import { showToast } from '@/src/services/toast';
import { api } from '@/src/services/api';
import { friendlyError, isValidEmail } from '@/src/services/errors';

type Step = 'email' | 'code' | 'newPassword';

export default function ForgotPassword() {
  const router = useRouter();
  const [step, setStep] = useState<Step>('email');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');

  const handleRequestReset = async () => {
    if (!email.trim()) {
      setError('Enter the email you signed up with.');
      return;
    }
    if (!isValidEmail(email)) {
      setError('Check your email address.');
      return;
    }
    setError('');

    setIsLoading(true);
    try {
      const reply = await api.forgotPassword(email.trim().toLowerCase());
      if (reply?.email_available === false) {
        // The server can't send email at all right now: don't promise a code that won't come
        setError("We can't send emails right now. Please try again later.");
        return;
      }
      if (step === 'code') showToast('We sent a new code');
      setStep('code');
    } catch (error: any) {
      setError(friendlyError(error, "Couldn't send the code. Try again."));
    } finally {
      setIsLoading(false);
    }
  };

  const handleVerifyCode = async () => {
    if (code.length !== 6) {
      setError('Enter the 6-digit code from the email.');
      return;
    }
    setError('');

    setIsLoading(true);
    try {
      const result = await api.verifyResetCode(code, email.trim().toLowerCase());
      if (result.valid) {
        setStep('newPassword');
      } else {
        setError(result.message || "That code didn't work. Check it and try again.");
      }
    } catch (error: any) {
      setError(friendlyError(error, "Couldn't check the code. Try again."));
    } finally {
      setIsLoading(false);
    }
  };

  const handleResetPassword = async () => {
    if (!newPassword.trim()) {
      setError('Enter a new password.');
      return;
    }

    if (newPassword.length < 6) {
      setError('Use at least 6 characters for your password.');
      return;
    }

    if (newPassword !== confirmPassword) {
      setError("The passwords don't match. Type the same password twice.");
      return;
    }
    setError('');

    setIsLoading(true);
    try {
      await api.resetPassword(code, newPassword, email.trim().toLowerCase());
      showToast('Password reset. Sign in with your new password.');
      router.replace('/(auth)/login');
    } catch (error: any) {
      setError(friendlyError(error, "Couldn't reset your password. Try again."));
    } finally {
      setIsLoading(false);
    }
  };

  const renderEmailStep = () => (
    <>
      <View style={styles.header}>
        <Text style={styles.title}>Forgot Password?</Text>
        <Text style={styles.subtitle}>
          Enter your email and we'll send you a code to reset your password.
        </Text>
      </View>

      <View style={styles.form}>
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
            onSubmitEditing={handleRequestReset}
            returnKeyType="send"
            autoFocus
          />
        </View>
        {error ? (
          <Text style={styles.errorText} accessibilityLiveRegion="polite">
            {error}
          </Text>
        ) : null}


        <TouchableOpacity
          style={[styles.button, isLoading && styles.buttonDisabled]}
          onPress={handleRequestReset}
          disabled={isLoading}
        >
          {isLoading ? (
            <ActivityIndicator color={colors.onButton} />
          ) : (
            <Text style={styles.buttonText}>Send Reset Code</Text>
          )}
        </TouchableOpacity>
      </View>
    </>
  );

  const renderCodeStep = () => (
    <>
      <View style={styles.header}>
        <Text style={styles.title}>Enter Code</Text>
        <Text style={styles.subtitle}>
          If an account exists for {email.trim()}, we sent it a 6-digit code. Enter it below.
        </Text>
      </View>

      <View style={styles.form}>
        <View style={styles.group}>
          <TextInput
            style={[styles.input, styles.codeInput]}
            placeholder="000000"
            placeholderTextColor={colors.secondary}
            value={code}
            onChangeText={(text) => { setCode(text.replace(/[^0-9]/g, '').slice(0, 6)); if (error) setError(''); }}
            keyboardType="number-pad"
            textContentType="oneTimeCode"
            autoComplete="one-time-code"
            accessibilityLabel="6-digit code"
            maxLength={6}
            autoFocus
          />
        </View>
        {error ? (
          <Text style={styles.errorText} accessibilityLiveRegion="polite">
            {error}
          </Text>
        ) : null}


        <TouchableOpacity
          style={[styles.button, isLoading && styles.buttonDisabled]}
          onPress={handleVerifyCode}
          disabled={isLoading}
        >
          {isLoading ? (
            <ActivityIndicator color={colors.onButton} />
          ) : (
            <Text style={styles.buttonText}>Verify Code</Text>
          )}
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.resendButton}
          accessibilityRole="button"
          onPress={() => {
            setCode('');
            handleRequestReset();
          }}
        >
          <Text style={styles.resendText}>Didn't receive the code? Resend</Text>
        </TouchableOpacity>
      </View>
    </>
  );

  const renderNewPasswordStep = () => (
    <>
      <View style={styles.header}>
        <Text style={styles.title}>New Password</Text>
        <Text style={styles.subtitle}>
          Enter your new password. Make it at least 6 characters.
        </Text>
      </View>

      <View style={styles.form}>
        <View style={styles.group}>
          <View style={styles.passwordRow}>
            <TextInput
              style={[styles.input, { flex: 1 }]}
              placeholder="New Password"
              placeholderTextColor={colors.secondary}
              value={newPassword}
              onChangeText={(t) => { setNewPassword(t); if (error) setError(''); }}
              secureTextEntry={!showPassword}
              autoCapitalize="none"
              autoCorrect={false}
              autoComplete="new-password"
              textContentType="newPassword"
              accessibilityLabel="New password"
              autoFocus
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
          />
        </View>
        {error ? (
          <Text style={styles.errorText} accessibilityLiveRegion="polite">
            {error}
          </Text>
        ) : null}

        <TouchableOpacity
          style={[styles.button, isLoading && styles.buttonDisabled]}
          onPress={handleResetPassword}
          disabled={isLoading}
        >
          {isLoading ? (
            <ActivityIndicator color={colors.onButton} />
          ) : (
            <Text style={styles.buttonText}>Reset Password</Text>
          )}
        </TouchableOpacity>
      </View>
    </>
  );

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
          <GlassButton
            icon="chevron-back"
            label="Back"
            style={styles.backButton}
            onPress={() => {
              setError('');
              if (step === 'email') {
                router.back();
              } else if (step === 'code') {
                setStep('email');
                setCode('');
              } else {
                setStep('code');
                setNewPassword('');
                setConfirmPassword('');
              }
            }}
          />

          <View style={styles.brand}>
            <WordMark size={34} />
          </View>

          {step === 'email' && renderEmailStep()}
          {step === 'code' && renderCodeStep()}
          {step === 'newPassword' && renderNewPasswordStep()}

          <View style={styles.footer}>
            <Text style={styles.footerText}>Remember your password? </Text>
            <Link href="/(auth)/login" asChild>
              <TouchableOpacity accessibilityRole="button" hitSlop={{ top: 12, bottom: 12 }}>
                <Text style={styles.footerLink}>Sign In</Text>
              </TouchableOpacity>
            </Link>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg },
  keyboardView: { flex: 1 },
  scrollContent: { flexGrow: 1, paddingHorizontal: 16, paddingTop: 8, paddingBottom: 24 },
  backButton: { alignSelf: 'flex-start' },
  brand: { alignItems: 'center', marginTop: 12, marginBottom: 18 },
  header: { alignItems: 'center', marginBottom: 22, maxWidth: 440, alignSelf: 'center' },
  title: { fontSize: 28, lineHeight: 34, fontWeight: '700', color: colors.label, textAlign: 'center' },
  subtitle: { fontSize: 15, lineHeight: 20, color: colors.secondary, textAlign: 'center', marginTop: 6, paddingHorizontal: 12 },
  form: { width: '100%', maxWidth: 440, alignSelf: 'center' },
  group: { backgroundColor: colors.card, borderRadius: 28, overflow: 'hidden' },
  separator: { height: StyleSheet.hairlineWidth, backgroundColor: colors.separator, marginLeft: 18 },
  input: { minHeight: 52, paddingHorizontal: 18, paddingVertical: 14, fontSize: 17, color: colors.label },
  codeInput: { fontSize: 24, fontWeight: '600', letterSpacing: 8, textAlign: 'center' },
  passwordRow: { flexDirection: 'row', alignItems: 'center', paddingRight: 6 },
  eyeButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  errorText: { fontSize: 15, lineHeight: 20, color: colors.destructive, marginTop: 10, marginHorizontal: 4 },
  button: { height: 52, borderRadius: 26, backgroundColor: colors.button, alignItems: 'center', justifyContent: 'center', marginTop: 16 },
  buttonDisabled: { opacity: 0.6 },
  buttonText: { fontSize: 17, fontWeight: '600', color: colors.onButton },
  resendButton: { alignSelf: 'center', paddingVertical: 12, marginTop: 6 },
  resendText: { fontSize: 15, fontWeight: '600', color: colors.accentText },
  footer: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', marginTop: 22, flexWrap: 'wrap' },
  footerText: { fontSize: 15, color: colors.secondary },
  footerLink: { fontSize: 15, fontWeight: '600', color: colors.accentText },
});
