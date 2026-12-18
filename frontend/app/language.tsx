import React, { useState } from 'react';
import { ScrollView, StyleSheet, Text } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { colors } from '@/src/theme/colors';
import { useAuth } from '@/src/context/AuthContext';
import { api } from '@/src/services/api';
import { showToast } from '@/src/services/toast';
import ScreenHeader from '@/src/components/ui/ScreenHeader';
import { Group, Row } from '@/src/components/ui/GroupedList';
import { LANGUAGE_NAMES, SUPPORTED_LANGUAGES, setAppLanguage, useLanguage, type Language } from '@/src/i18n';

/**
 * Language (Settings, or Profile when not signed in): each language in its own name, a check on
 * the current one. The app changes at once; with a session the account remembers it too, so
 * push notifications and emails come in the same language.
 */
export default function LanguageScreen() {
  const { t } = useTranslation();
  const { language } = useLanguage();
  const { token, refreshUser } = useAuth();
  const [busy, setBusy] = useState(false);

  const choose = async (next: Language) => {
    if (busy || next === language) return;
    const previous = language;
    setBusy(true);
    await setAppLanguage(next); // the whole app changes now
    if (token) {
      try {
        await api.updateLanguage(next);
        await refreshUser();
      } catch {
        // The account still has the old language: don't leave the app saying otherwise
        await setAppLanguage(previous);
        showToast(t('language.saveFailed'), true);
      }
    }
    setBusy(false);
  };

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <ScreenHeader title={t('language.title')} />
      <ScrollView contentContainerStyle={styles.scroll}>
        <Group style={styles.group}>
          {SUPPORTED_LANGUAGES.map((code) => (
            <Row
              key={code}
              title={LANGUAGE_NAMES[code]}
              chevron={false}
              onPress={() => choose(code)}
              right={code === language ? <Ionicons name="checkmark" size={22} color={colors.accent} /> : undefined}
              testID={`language-${code}`}
            />
          ))}
        </Group>
        <Text style={styles.footer}>{t('language.footer')}</Text>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg },
  scroll: { paddingBottom: 48 },
  group: { marginTop: 8 },
  footer: { fontSize: 13, lineHeight: 18, color: colors.secondary, marginHorizontal: 32, marginTop: 10 },
});
