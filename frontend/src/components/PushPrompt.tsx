import React, { useEffect, useState } from 'react';
import { Modal, View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors, fonts } from '@/src/theme/colors';
import { enablePushNotifications, setPushPromptListener, PushPromptReason } from '@/src/services/notifications';
import { useTranslation } from 'react-i18next';

const COPY: Record<PushPromptReason, { title: 'notifications.prompt.postTitle' | 'notifications.prompt.joinTitle' | 'notifications.prompt.createTitle'; body: 'notifications.prompt.postBody' | 'notifications.prompt.joinBody' | 'notifications.prompt.createBody' }> = {
  post: { title: 'notifications.prompt.postTitle', body: 'notifications.prompt.postBody' },
  join: { title: 'notifications.prompt.joinTitle', body: 'notifications.prompt.joinBody' },
  create: { title: 'notifications.prompt.createTitle', body: 'notifications.prompt.createBody' },
};

/** Our own explanation before the one-time system permission prompt. Mounted once in the root layout. */
export default function PushPrompt() {
  const { t } = useTranslation();
  const [reason, setReason] = useState<PushPromptReason | null>(null);

  useEffect(() => {
    setPushPromptListener((r) => setReason(r));
    return () => setPushPromptListener(null);
  }, []);

  if (!reason) return null;
  const copy = COPY[reason];
  return (
    <Modal transparent animationType="fade" visible onRequestClose={() => setReason(null)}>
      <View style={styles.backdrop}>
        <View style={styles.card}>
          <View style={styles.icon}>
            <Ionicons name="notifications" size={28} color={colors.onButton} />
          </View>
          <Text style={styles.title}>{t(copy.title)}</Text>
          <Text style={styles.body}>{t(copy.body)}</Text>
          <TouchableOpacity
            style={styles.primary}
            onPress={async () => {
              setReason(null);
              await enablePushNotifications();
            }}
            data-testid="push-prompt-yes"
          >
            <Text style={styles.primaryText}>{t('notifications.prompt.turnOnNotifications')}</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.secondary} onPress={() => setReason(null)} data-testid="push-prompt-no">
            <Text style={styles.secondaryText}>{t('notifications.prompt.notNow')}</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'flex-end' },
  card: { backgroundColor: colors.surface, borderTopLeftRadius: 28, borderTopRightRadius: 28, padding: 24, paddingBottom: 40, alignItems: 'center' },
  icon: { width: 56, height: 56, borderRadius: 28, backgroundColor: colors.button, alignItems: 'center', justifyContent: 'center', marginBottom: 16 },
  title: { fontSize: 22, fontWeight: '700', color: colors.text, textAlign: 'center' },
  body: { fontSize: 15, color: colors.textSecondary, textAlign: 'center', marginTop: 8, lineHeight: 21 },
  primary: { backgroundColor: colors.button, borderRadius: 24, paddingVertical: 15, alignSelf: 'stretch', alignItems: 'center', marginTop: 22 },
  primaryText: { color: colors.onButton, fontSize: 17, fontWeight: '700' },
  secondary: { paddingVertical: 14, alignSelf: 'stretch', alignItems: 'center' },
  secondaryText: { color: colors.textSecondary, fontSize: 15, fontWeight: '700' },
});
