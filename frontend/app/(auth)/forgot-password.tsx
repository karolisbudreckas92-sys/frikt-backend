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
import { useTranslation } from 'react-i18next';

type Step = 'email' | 'code' | 'newPassword';

export default function ForgotPassword() {
  const { t } = useTranslation();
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
      setError(t('auth.forgot.enterTheEmailYouSigned'));
      return;
    }
    if (!isValidEmail(email)) {
      setError(t('auth.forgot.checkYourEmailAddress'));
      return;
    }
    setError('');

    setIsLoading(true);
    try {
      const reply = await api.forgotPassword(email.trim().toLowerCase());
      if (reply?.email_available === false) {
        // The server can't send email at all right now: don't promise a code that won't come
        setError(t('auth.forgot.weCantSendEmailsRight'));
        return;
      }
      if (step === 'code') showToast(t('auth.forgot.weSentANewCode'));
      setStep('code');
    } catch (error: any) {
      setError(friendlyError(error, t('auth.forgot.couldntSendCode')));
    } finally {
      setIsLoading(false);
    }
  };

  const handleVerifyCode = async () => {
    if (code.length !== 6) {
      setError(t('auth.forgot.enterThe6DigitCode'));
      return;
    }
    setError('');

    setIsLoading(true);
    try {
      const result = await api.verifyResetCode(code, email.trim().toLowerCase());
      if (result.valid) {
        setStep('newPassword');
      } else {
        setError(result.message || t('auth.forgot.thatCodeDidntWorkCheck'));
      }
    } catch (error: any) {
      setError(friendlyError(error, t('auth.forgot.couldntCheckCode')));
    } finally {
      setIsLoading(false);
    }
  };

  const handleResetPassword = async () => {
    if (!newPassword.trim()) {
      setError(t('auth.forgot.enterANewPassword'));
      return;
    }

    if (newPassword.length < 6) {
      setError(t('auth.forgot.useAtLeast6Characters'));
      return;
    }

    if (newPassword !== confirmPassword) {
      setError(t('auth.forgot.thePasswordsDontMatchType'));
      return;
    }
    setError('');

    setIsLoading(true);
    try {
      await api.resetPassword(code, newPassword, email.trim().toLowerCase());
      showToast(t('auth.forgot.passwordResetSignInWith'));
      router.replace('/(auth)/login');
    } catch (error: any) {
      setError(friendlyError(error, t('auth.forgot.couldntResetPassword')));
    } finally {
      setIsLoading(false);
    }
  };

  const renderEmailStep = () => (
    <>
      <View style={styles.header}>
        <Text style={styles.title}>{t('auth.forgot.forgotPassword')}</Text>
        <Text style={styles.subtitle}>
          {t('auth.forgot.enterYourEmailAndWell')}
        </Text>
      </View>

      <View style={styles.form}>
        <View style={styles.group}>
          <TextInput
            style={styles.input}
            placeholder={t('auth.forgot.email')}
            placeholderTextColor={colors.secondary}
            value={email}
            onChangeText={(t) => { setEmail(t); if (error) setError(''); }}
            keyboardType="email-address"
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="email"
            textContentType="emailAddress"
            accessibilityLabel={t('auth.forgot.email')}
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
            <Text style={styles.buttonText}>{t('auth.forgot.sendResetCode')}</Text>
          )}
        </TouchableOpacity>
      </View>
    </>
  );

  const renderCodeStep = () => (
    <>
      <View style={styles.header}>
        <Text style={styles.title}>{t('auth.forgot.enterCode')}</Text>
        <Text style={styles.subtitle}>
          {t('auth.forgot.codeSentTo', { email: email.trim() })}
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
            accessibilityLabel={t('auth.forgot.6DigitCode')}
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
            <Text style={styles.buttonText}>{t('auth.forgot.verifyCode')}</Text>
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
          <Text style={styles.resendText}>{t('auth.forgot.didntReceiveTheCodeResend')}</Text>
        </TouchableOpacity>
      </View>
    </>
  );

  const renderNewPasswordStep = () => (
    <>
      <View style={styles.header}>
        <Text style={styles.title}>{t('auth.forgot.newPassword')}</Text>
        <Text style={styles.subtitle}>
          {t('auth.forgot.enterYourNewPasswordMake')}
        </Text>
      </View>

      <View style={styles.form}>
        <View style={styles.group}>
          <View style={styles.passwordRow}>
            <TextInput
              style={[styles.input, { flex: 1 }]}
              placeholder={t('auth.forgot.newPassword')}
              placeholderTextColor={colors.secondary}
              value={newPassword}
              onChangeText={(t) => { setNewPassword(t); if (error) setError(''); }}
              secureTextEntry={!showPassword}
              autoCapitalize="none"
              autoCorrect={false}
              autoComplete="new-password"
              textContentType="newPassword"
              accessibilityLabel={t('auth.forgot.newPassword2')}
              autoFocus
            />
            <TouchableOpacity
              onPress={() => setShowPassword(!showPassword)}
              style={styles.eyeButton}
              accessibilityRole="button"
              accessibilityLabel={showPassword ? t('auth.forgot.hidePassword') : t('auth.forgot.showPassword')}
            >
              <Ionicons name={showPassword ? 'eye-off-outline' : 'eye-outline'} size={20} color={colors.secondary} />
            </TouchableOpacity>
          </View>
          <View style={styles.separator} />
          <TextInput
            style={styles.input}
            placeholder={t('auth.forgot.confirmPassword')}
            placeholderTextColor={colors.secondary}
            value={confirmPassword}
            onChangeText={(t) => { setConfirmPassword(t); if (error) setError(''); }}
            secureTextEntry={!showPassword}
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="new-password"
            textContentType="newPassword"
            accessibilityLabel={t('auth.forgot.confirmPassword2')}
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
            <Text style={styles.buttonText}>{t('auth.forgot.resetPassword')}</Text>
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
            label={t('common.back')}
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
            <Text style={styles.footerText}>{t('auth.forgot.rememberYourPassword')} </Text>
            <Link href="/(auth)/login" asChild>
              <TouchableOpacity accessibilityRole="button" hitSlop={{ top: 12, bottom: 12 }}>
                <Text style={styles.footerLink}>{t('common.signIn')}</Text>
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
