import React, { useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  KeyboardAvoidingView,
  Platform,
  ActivityIndicator,
  ScrollView,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { colors, radius, fonts} from '@/src/theme/colors';
import { api } from '@/src/services/api';
import { useAuth } from '@/src/context/AuthContext';
import Toast from 'react-native-root-toast';
import ScreenHeader from '@/src/components/ui/ScreenHeader';
import { showToast } from '@/src/services/toast';
import { useTranslation } from 'react-i18next';

const CORAL = colors.coral;

export default function RequestCommunity() {
  const { t } = useTranslation();
  const router = useRouter();
  const { user } = useAuth();
  const [email, setEmail] = useState(user && !user.is_guest ? user.email : '');
  const [communityName, setCommunityName] = useState('');
  const [description, setDescription] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);

  const handleSubmit = async () => {
    if (!email.trim() || !communityName.trim()) return;
    setIsSubmitting(true);
    try {
      await api.requestCommunity(email.trim(), communityName.trim(), description.trim() || undefined);
      setSubmitted(true);
    } catch (error: any) {
      showToast(error.response?.data?.detail || t('community.request.couldntSendTheRequestCheck'), true);
    } finally {
      setIsSubmitting(false);
    }
  };

  if (submitted) {
    return (
      <SafeAreaView style={styles.container} edges={['top']}>
        <View style={styles.successContainer} data-testid="request-success">
          <Text style={styles.successTitle}>{t('community.request.requestSent')}</Text>
          <Text style={styles.successText}>
            {t('community.request.wellReviewYourRequestAnd')}
          </Text>
          <TouchableOpacity style={styles.doneButton} onPress={() => router.back()}>
            <Text style={styles.doneButtonText}>{t('common.done')}</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <ScreenHeader title={t('community.request.requestACommunity')} />

        <ScrollView contentContainerStyle={styles.content}>
          <Text style={styles.title}>{t('community.request.wantALocalCommunity')}</Text>
          <Text style={styles.subtitle}>
            {t('community.request.tellUsAboutTheCommunity')}
          </Text>

          <Text style={styles.label}>{t('community.request.yourEmail')}</Text>
          <TextInput
            style={styles.input}
            placeholder="you@example.com"
            placeholderTextColor={colors.secondary}
            value={email}
            onChangeText={setEmail}
            keyboardType="email-address"
            autoCapitalize="none"
            autoComplete="email"
            textContentType="emailAddress"
            data-testid="request-email-input"
          />

          <Text style={styles.label}>{t('community.request.communityName')}</Text>
          <TextInput
            style={styles.input}
            placeholder={t('community.request.eGMelbourneCbdSydney')}
            placeholderTextColor={colors.secondary}
            value={communityName}
            onChangeText={setCommunityName}
            data-testid="request-name-input"
          />

          <Text style={styles.label}>{t('community.request.whyThisCommunityOptional')}</Text>
          <TextInput
            style={[styles.input, styles.textArea]}
            placeholder={t('community.request.tellUsABitAbout')}
            placeholderTextColor={colors.secondary}
            value={description}
            onChangeText={setDescription}
            multiline
            numberOfLines={4}
            data-testid="request-description-input"
          />

          <TouchableOpacity
            style={[styles.submitButton, (!email.trim() || !communityName.trim()) && styles.buttonDisabled]}
            onPress={handleSubmit}
            disabled={!email.trim() || !communityName.trim() || isSubmitting}
            data-testid="submit-request-btn"
          >
            {isSubmitting ? (
              <ActivityIndicator color={colors.onButton} size="small" />
            ) : (
              <Text style={[styles.submitButtonText, (!email.trim() || !communityName.trim()) && styles.submitButtonTextDisabled]}>{t('community.request.submitRequest')}</Text>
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
    flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 12,
    backgroundColor: colors.surface, borderBottomWidth: 1, borderBottomColor: colors.border,
  },
  backButton: { padding: 4 },
  headerTitle: { flex: 1, fontSize: 17, color: colors.text, textAlign: 'center', fontWeight: '600' },
  content: { paddingHorizontal: 16, paddingTop: 8, paddingBottom: 40 },
  title: { fontSize: 28, lineHeight: 34, fontWeight: '700', color: colors.label, textAlign: 'center', marginTop: 8 },
  subtitle: { fontSize: 15, lineHeight: 20, color: colors.secondary, textAlign: 'center', marginTop: 6, marginBottom: 8, paddingHorizontal: 12 },
  label: { fontSize: 15, lineHeight: 20, fontWeight: '600', color: colors.label, marginBottom: 8, marginTop: 22, marginLeft: 4 },
  input: { backgroundColor: colors.card, borderRadius: 22, paddingHorizontal: 18, paddingVertical: 14, minHeight: 52, fontSize: 17, color: colors.label },
  textArea: { minHeight: 110, textAlignVertical: 'top' },
  submitButton: { backgroundColor: colors.button, borderRadius: 26, height: 52, alignItems: 'center', justifyContent: 'center', marginTop: 26 },
  buttonDisabled: { opacity: 0.4 },
  submitButtonTextDisabled: { },
  submitButtonText: { color: colors.onButton, fontSize: 17, fontWeight: '600' },
  successContainer: { flex: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 32 },
  successTitle: { fontSize: 28, lineHeight: 34, fontWeight: '700', color: colors.label, textAlign: 'center' },
  successText: { fontSize: 17, lineHeight: 24, color: colors.secondary, textAlign: 'center', marginTop: 10 },
  doneButton: { backgroundColor: colors.button, borderRadius: 26, height: 52, paddingHorizontal: 40, marginTop: 28, alignItems: 'center', justifyContent: 'center' },
  doneButtonText: { color: colors.onButton, fontSize: 17, fontWeight: '600' },
});
