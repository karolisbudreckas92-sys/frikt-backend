import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  Alert,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Stack, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { colors, radius, fonts} from '@/src/theme/colors';
import { api } from '@/src/services/api';
import ScreenHeader from '@/src/components/ui/ScreenHeader';
import { showToast } from '@/src/services/toast';

export default function ChangePassword() {
  const router = useRouter();
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showCurrentPassword, setShowCurrentPassword] = useState(false);
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');

  const handleChangePassword = async () => {
    setError('');

    if (!currentPassword || !newPassword || !confirmPassword) {
      setError('Please fill in all fields');
      return;
    }

    if (newPassword !== confirmPassword) {
      setError('New passwords do not match');
      return;
    }

    if (newPassword.length < 6) {
      setError('New password must be at least 6 characters');
      return;
    }

    setIsLoading(true);
    try {
      await api.changePassword(currentPassword, newPassword);
      
      showToast('Password updated');
      router.back();
    } catch (err: any) {
      const status = err.response?.status;
      const detail = err.response?.data?.detail;
      let message = detail || 'Failed to change password';
      // Social-login accounts have no password. Backend returns 400 with a message
      // containing "Apple or Google sign-in" per docs/SOCIAL_LOGIN.md.
      const isSocialOnly =
        status === 400 && typeof detail === 'string' &&
        /apple or google sign-in|sign\s*in with apple|sign\s*in with google/i.test(detail);
      if (isSocialOnly) {
        message =
          "This account uses Apple or Google sign-in, so it doesn't have a password. " +
          'Sign in with the same provider you used to create the account.';
      }
      setError(message);
    } finally {
      setIsLoading(false);
    }
  };

  const isFormValid = currentPassword && newPassword && confirmPassword && newPassword === confirmPassword;

  return (
    <SafeAreaView style={styles.container} edges={['top', 'bottom']}>
      <ScreenHeader title="Change Password" />
      <KeyboardAvoidingView 
        style={styles.keyboardView}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <ScrollView contentContainerStyle={styles.scrollContent}>
          <Text style={styles.description}>
            Enter your current password, then choose a new one with at least 6 characters.
          </Text>

          {error ? (
            <View style={styles.errorContainer}>
              <Ionicons name="alert-circle" size={18} color={colors.destructive} />
              <Text style={styles.errorText}>{error}</Text>
            </View>
          ) : null}

          <View style={styles.group}>
            <View style={styles.inputRow}>
              <TextInput
                style={styles.input}
                placeholder="Current Password"
                placeholderTextColor={colors.secondary}
                secureTextEntry={!showCurrentPassword}
                value={currentPassword}
                onChangeText={setCurrentPassword}
                autoCapitalize="none"
                autoCorrect={false}
                textContentType="password"
                autoComplete="current-password"
                accessibilityLabel="Current Password"
              />
              <TouchableOpacity
                onPress={() => setShowCurrentPassword(!showCurrentPassword)}
                style={styles.eyeButton}
                accessibilityRole="button"
                accessibilityLabel={showCurrentPassword ? 'Hide password' : 'Show password'}
              >
                <Ionicons name={showCurrentPassword ? 'eye-off-outline' : 'eye-outline'} size={20} color={colors.secondary} />
              </TouchableOpacity>
            </View>
            <View style={styles.separator} />
            <View style={styles.inputRow}>
              <TextInput
                style={styles.input}
                placeholder="New Password"
                placeholderTextColor={colors.secondary}
                secureTextEntry={!showNewPassword}
                value={newPassword}
                onChangeText={setNewPassword}
                autoCapitalize="none"
                autoCorrect={false}
                textContentType="newPassword"
                autoComplete="new-password"
                accessibilityLabel="New Password"
              />
              <TouchableOpacity
                onPress={() => setShowNewPassword(!showNewPassword)}
                style={styles.eyeButton}
                accessibilityRole="button"
                accessibilityLabel={showNewPassword ? 'Hide password' : 'Show password'}
              >
                <Ionicons name={showNewPassword ? 'eye-off-outline' : 'eye-outline'} size={20} color={colors.secondary} />
              </TouchableOpacity>
            </View>
            <View style={styles.separator} />
            <View style={styles.inputRow}>
              <TextInput
                style={styles.input}
                placeholder="Confirm New Password"
                placeholderTextColor={colors.secondary}
                secureTextEntry={!showConfirmPassword}
                value={confirmPassword}
                onChangeText={setConfirmPassword}
                autoCapitalize="none"
                autoCorrect={false}
                textContentType="newPassword"
                autoComplete="new-password"
                accessibilityLabel="Confirm New Password"
              />
              <TouchableOpacity
                onPress={() => setShowConfirmPassword(!showConfirmPassword)}
                style={styles.eyeButton}
                accessibilityRole="button"
                accessibilityLabel={showConfirmPassword ? 'Hide password' : 'Show password'}
              >
                <Ionicons name={showConfirmPassword ? 'eye-off-outline' : 'eye-outline'} size={20} color={colors.secondary} />
              </TouchableOpacity>
            </View>
          </View>

          {newPassword && confirmPassword && newPassword !== confirmPassword && (
            <Text style={styles.mismatchText}>Passwords do not match</Text>
          )}

          <TouchableOpacity
            style={[styles.button, (!isFormValid || isLoading) && styles.buttonDisabled]}
            onPress={handleChangePassword}
            disabled={!isFormValid || isLoading}
          >
            {isLoading ? (
              <ActivityIndicator color={colors.onButton} />
            ) : (
              <Text style={[styles.buttonText, (!isFormValid || isLoading) && styles.buttonTextDisabled]}>Update Password</Text>
            )}
          </TouchableOpacity>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  backButton: {
    padding: 4,
  },
  headerTitle: {
    fontSize: 17,
    fontWeight: '600',
    color: colors.text,
  },
  keyboardView: {
    flex: 1,
  },
  scrollContent: { paddingHorizontal: 16, paddingBottom: 40 },
  description: { fontSize: 15, lineHeight: 20, color: colors.secondary, marginTop: 4, marginBottom: 16, marginHorizontal: 4 },
  errorContainer: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: colors.card, borderRadius: 22, paddingHorizontal: 16, paddingVertical: 12, marginBottom: 12 },
  errorText: { flex: 1, fontSize: 15, lineHeight: 20, color: colors.destructive },
  inputContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: colors.border,
  },
  inputIcon: {
    paddingLeft: 16,
  },
  input: { flex: 1, fontSize: 17, color: colors.label, paddingVertical: 14 },
  eyeButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  mismatchText: { fontSize: 13, lineHeight: 18, color: colors.destructive, marginTop: 8, marginLeft: 4 },
  button: { height: 52, borderRadius: 26, backgroundColor: colors.button, alignItems: 'center', justifyContent: 'center', marginTop: 22 },
  buttonDisabled: { opacity: 0.4 },
  buttonTextDisabled: { },
  buttonText: { fontSize: 17, fontWeight: '600', color: colors.onButton },
  group: { backgroundColor: colors.card, borderRadius: 28, overflow: 'hidden' },
  inputRow: { flexDirection: 'row', alignItems: 'center', minHeight: 52, paddingLeft: 18, paddingRight: 6 },
  separator: { height: StyleSheet.hairlineWidth, backgroundColor: colors.separator, marginLeft: 18 },
});
