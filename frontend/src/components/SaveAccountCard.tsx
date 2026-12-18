import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { colors } from '@/src/theme/colors';
import Button from '@/src/components/ui/Button';

/**
 * Shown to someone using Frikt as a guest (nickname only): save the account with Apple,
 * Google or email, and nothing they posted is lost. Or sign in to an account they already
 * have, which brings what they did as a guest along.
 */
export default function SaveAccountCard({
  name,
  onSave,
  onSignIn,
  style,
}: {
  name?: string;
  onSave: () => void;
  onSignIn: () => void;
  style?: any;
}) {
  return (
    <View style={[styles.card, style]} testID="save-account-card">
      <Text style={styles.title}>Save your account</Text>
      <Text style={styles.body}>
        You're using Frikt as {name || 'a guest'}. Save your account with Apple, Google or email so you never lose your frikts.
      </Text>
      <Button title="Save Account" onPress={onSave} size="medium" style={styles.button} testID="save-account-btn" />
      <TouchableOpacity onPress={onSignIn} style={styles.link} accessibilityRole="button" testID="save-account-signin">
        <Text style={styles.linkText}>I already have an account · <Text style={styles.linkBold}>Sign In</Text></Text>
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: colors.card, borderRadius: 28, padding: 20, marginHorizontal: 16, marginTop: 16 },
  title: { fontSize: 20, lineHeight: 25, fontWeight: '700', color: colors.label },
  body: { fontSize: 15, lineHeight: 20, color: colors.secondary, marginTop: 6 },
  button: { marginTop: 14, alignSelf: 'flex-start' },
  link: { minHeight: 44, justifyContent: 'center', marginTop: 4 },
  linkText: { fontSize: 15, color: colors.secondary },
  linkBold: { fontWeight: '600', color: colors.accentText },
});
