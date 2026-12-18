import React, { useEffect, useState } from 'react';
import { View, Text, ActivityIndicator, StyleSheet, TouchableOpacity } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { colors, fonts } from '@/src/theme/colors';
import { api } from '@/src/services/api';
import { useAuth } from '@/src/context/AuthContext';
import { useTranslation } from 'react-i18next';

/**
 * frikt.com/claim/<token>: someone who posted on the web as a guest keeps those frikts
 * (and the communities they posted in) in their app account.
 */
export default function ClaimGuest() {
  const { t } = useTranslation();
  const router = useRouter();
  const { isLoading } = useAuth();
  const { token } = useLocalSearchParams<{ token: string }>();
  const [state, setState] = useState<{ status: 'working' | 'done' | 'error'; text?: string }>({ status: 'working' });

  useEffect(() => {
    if (isLoading || !token) return;
    // Without a session the claim itself starts a guest one (they can save the account later)
    api.claimGuest(String(token))
      .then((r) => {
        const n = r.claimed_frikts;
        setState({
          status: 'done',
          text: r.already
            ? t('claim.yourFriktsAreAlreadyIn')
            : n > 0
              ? t('claim.nowInYourAccount', { count: n })
              : t('claim.doneAnythingYouPostFrom'),
        });
      })
      .catch((e) => setState({ status: 'error', text: e?.response?.data?.detail || t('claim.thisLinkHasExpired') }));
  }, [token, isLoading]);

  return (
    <View style={styles.center}>
      {state.status === 'working' ? (
        <ActivityIndicator color={colors.coral} />
      ) : (
        <>
          <Ionicons name={state.status === 'done' ? 'checkmark-circle' : 'alert-circle'} size={48} color={state.status === 'done' ? colors.green : colors.destructive} />
          <Text style={styles.title}>{state.status === 'done' ? t('claim.welcomeToFrikt') : t('claim.couldntMoveYourFrikts')}</Text>
          <Text style={styles.text}>{state.text}</Text>
          <TouchableOpacity
            onPress={() => router.replace(state.status === 'done' ? '/my-posts' : '/(tabs)/home')}
            style={styles.btn}
            data-testid="claim-continue"
          >
            <Text style={styles.btnText}>{state.status === 'done' ? t('claim.seeMyFrikts') : t('claim.goHome')}</Text>
          </TouchableOpacity>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.bg, padding: 28 },
  title: { fontSize: 22, lineHeight: 28, fontWeight: '700', color: colors.label, textAlign: 'center', marginTop: 14 },
  text: { fontSize: 17, lineHeight: 24, color: colors.secondary, textAlign: 'center', marginTop: 8 },
  btn: { marginTop: 22, backgroundColor: colors.button, borderRadius: 26, height: 52, paddingHorizontal: 28, alignItems: 'center', justifyContent: 'center' },
  btnText: { color: colors.onButton, fontWeight: '600', fontSize: 17 },
});
