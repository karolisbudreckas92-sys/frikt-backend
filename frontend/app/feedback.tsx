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
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { colors, shadows, radius, fonts} from '@/src/theme/colors';
import { api } from '@/src/services/api';
import Toast from 'react-native-root-toast';
import Constants from 'expo-constants';
import ScreenHeader from '@/src/components/ui/ScreenHeader';
import { GlassTextButton } from '@/src/components/ui/Glass';
import { showToast } from '@/src/services/toast';
import { useTranslation } from 'react-i18next';

export default function FeedbackScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const [message, setMessage] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const appVersion = Constants.expoConfig?.version || '1.0.0';

  const handleSubmit = async () => {
    if (!message.trim() || isSubmitting) return;

    setIsSubmitting(true);
    try {
      await api.submitFeedback({
        message: message.trim(),
        appVersion,
      });
      
      showToast(t('settings.feedback.thanksFeedbackSent'));
      router.back();
    } catch (error) {
      console.error('Feedback error:', error);
      showToast(t('settings.feedback.couldntSendItCheckYour'), true);
      setIsSubmitting(false);
    }
  };

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <KeyboardAvoidingView 
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={styles.keyboardView}
      >
        {/* Header */}
        <ScreenHeader
          title={t('settings.feedback.sendFeedback')}
          close
          right={
            <GlassTextButton
              title={isSubmitting ? t('settings.feedback.sending') : t('common.send')}
              primary
              onPress={handleSubmit}
              disabled={!message.trim() || isSubmitting}
              testID="feedback-send"
            />
          }
        />

        {/* Content */}
        <View style={styles.content}>
          <TextInput
            style={styles.input}
            placeholder={t('settings.feedback.whatsAnnoyingConfusingOrMissing')}
            placeholderTextColor={colors.secondary}
            accessibilityLabel={t('settings.feedback.yourFeedback')}
            value={message}
            onChangeText={setMessage}
            multiline
            numberOfLines={6}
            textAlignVertical="top"
            autoFocus
          />
          
          <Text style={styles.helperText}>{t('settings.feedback.shortIsFineWeRead')}</Text>

        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg },
  keyboardView: {
    flex: 1,
  },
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
  title: {
    fontSize: 17,
    fontWeight: '600',
    color: colors.text,
  },
  placeholder: {
    width: 32,
  },
  content: { paddingHorizontal: 16, paddingTop: 4 },
  input: { backgroundColor: colors.card, borderRadius: 28, paddingHorizontal: 18, paddingTop: 16, paddingBottom: 16, minHeight: 180, fontSize: 17, lineHeight: 22, color: colors.label },
  helperText: { fontSize: 13, lineHeight: 18, color: colors.secondary, marginTop: 8, marginLeft: 4 },
  submitButton: {
    backgroundColor: colors.primary,
    borderRadius: radius.md,
    paddingVertical: 14,
    alignItems: 'center',
    marginTop: 24,
  },
  submitButtonDisabled: {
    backgroundColor: colors.disabledBg,
  },
  submitButtonTextDisabled: {
    color: colors.disabledText,
  },
  submitButtonText: {
    color: colors.onButton,
    fontSize: 17,
    fontWeight: '600',
  },
  successContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  successText: {
    fontSize: 24,
    fontWeight: '600',
    color: colors.accent,
    marginTop: 16,
  },
});
