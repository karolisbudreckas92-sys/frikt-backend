import React, { useEffect, useState } from 'react';
import { View, Text, ActivityIndicator, StyleSheet, TouchableOpacity } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { colors, fonts } from '@/src/theme/colors';
import { api } from '@/src/services/api';
import { useAuth } from '@/src/context/AuthContext';
import { savePendingLink } from '@/src/services/pendingLink';

/**
 * frikt.com/claim/<token>: someone who posted on the web as a guest keeps those frikts
 * (and the communities they posted in) in their app account.
 */
export default function ClaimGuest() {
  const router = useRouter();
  const { user, isLoading } = useAuth();
  const { token } = useLocalSearchParams<{ token: string }>();
  const [state, setState] = useState<{ status: 'working' | 'done' | 'error'; text?: string }>({ status: 'working' });

  useEffect(() => {
    if (isLoading || !token) return;
    if (!user) {
      // After they sign up or log in, Home brings them back here
      savePendingLink(`/claim/${token}`).then(() => router.replace('/(auth)/login'));
      return;
    }
    api.claimGuest(String(token))
      .then((r) => {
        const n = r.claimed_frikts;
        setState({
          status: 'done',
          text: r.already
            ? 'Your frikts are already in your account.'
            : n > 0
              ? `${n} ${n === 1 ? 'frikt is' : 'frikts are'} now in your account. You'll be told when people relate.`
              : 'Done. Anything you post from now on is in your account.',
        });
      })
      .catch((e) => setState({ status: 'error', text: e?.response?.data?.detail || 'This link has expired' }));
  }, [token, user, isLoading]);

  return (
    <View style={styles.center}>
      {state.status === 'working' ? (
        <ActivityIndicator color={colors.coral} />
      ) : (
        <>
          <Ionicons name={state.status === 'done' ? 'checkmark-circle' : 'alert-circle'} size={48} color={state.status === 'done' ? colors.green : colors.destructive} />
          <Text style={styles.title}>{state.status === 'done' ? 'Welcome to Frikt' : "Couldn't move your frikts"}</Text>
          <Text style={styles.text}>{state.text}</Text>
          <TouchableOpacity
            onPress={() => router.replace(state.status === 'done' ? '/my-posts' : '/(tabs)/home')}
            style={styles.btn}
            data-testid="claim-continue"
          >
            <Text style={styles.btnText}>{state.status === 'done' ? 'See My Frikts' : 'Go Home'}</Text>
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
