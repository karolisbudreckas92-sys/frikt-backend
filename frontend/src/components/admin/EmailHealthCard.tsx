import React, { useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors } from '@/src/theme/colors';
import { api } from '@/src/services/api';
import { formatDistanceToNow } from 'date-fns';
import { parseUTCDate } from '@/src/utils/formatTimeAgo';

/**
 * Admin > Overview: does email work? Shows what the server knows (key, sender, recent
 * results) in plain words and sends a test email to the admin's own address, reporting what
 * the email provider answered.
 */
export default function EmailHealthCard({ status, onRefresh }: { status: any | null; onRefresh: () => void }) {
  const [sending, setSending] = useState(false);
  const [result, setResult] = useState<{ sent: boolean; to: string; error: string | null } | null>(null);

  if (!status) return null;
  const ok = status.configured && (status.problems || []).length === 0;

  const sendTest = async () => {
    setSending(true);
    setResult(null);
    try {
      setResult(await api.sendAdminTestEmail());
    } catch (e: any) {
      setResult({ sent: false, to: '', error: e?.response?.data?.detail || "Couldn't reach the server" });
    } finally {
      setSending(false);
      onRefresh();
    }
  };

  return (
    <View testID="admin-email">
      <Text style={styles.title}>Email</Text>
      <View style={styles.card}>
        <View style={styles.statusRow}>
          <Ionicons name={ok ? 'checkmark-circle' : 'warning'} size={22} color={ok ? colors.green : colors.coral} />
          <Text style={styles.statusText}>{ok ? 'Email is set up' : 'Email needs attention'}</Text>
        </View>

        {(status.problems || []).map((p: string, i: number) => (
          <Text key={i} style={styles.problem} testID="email-problem">• {p}</Text>
        ))}

        <Text style={styles.fact}>Sent from: {status.sender}</Text>
        <Text style={styles.fact}>Last 24 hours: {status.sent_24h} sent · {status.failed_24h} failed</Text>
        {status.last_error ? (
          <Text style={styles.fact} testID="email-last-error">
            Last error ({formatDistanceToNow(parseUTCDate(status.last_error.at), { addSuffix: true })}): {status.last_error.error}
          </Text>
        ) : null}

        <TouchableOpacity style={[styles.button, sending && { opacity: 0.6 }]} onPress={sendTest} disabled={sending} accessibilityRole="button" testID="email-test-btn">
          {sending ? <ActivityIndicator size="small" color={colors.onButton} /> : <Text style={styles.buttonText}>Send a test email to me</Text>}
        </TouchableOpacity>

        {result ? (
          <Text style={[styles.result, { color: result.sent ? colors.green : colors.destructive }]} testID="email-test-result">
            {result.sent ? `Sent to ${result.to}. Check your inbox (and spam).` : `Not sent: ${result.error || 'unknown error'}`}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  title: { fontSize: 15, fontWeight: '600', color: colors.secondary, letterSpacing: 0.5, marginTop: 16, marginBottom: 12 },
  card: { backgroundColor: colors.card, borderRadius: 20, padding: 16 },
  statusRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  statusText: { fontSize: 17, fontWeight: '600', color: colors.label },
  problem: { fontSize: 14, lineHeight: 20, color: colors.label, marginTop: 8 },
  fact: { fontSize: 13, lineHeight: 18, color: colors.secondary, marginTop: 6 },
  button: { marginTop: 14, minHeight: 44, borderRadius: 22, backgroundColor: colors.button, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 18, alignSelf: 'flex-start' },
  buttonText: { fontSize: 15, fontWeight: '600', color: colors.onButton },
  result: { fontSize: 14, lineHeight: 20, marginTop: 10 },
});
