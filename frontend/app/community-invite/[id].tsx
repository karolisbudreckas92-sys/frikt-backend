import React, { useEffect, useRef, useState } from 'react';
import {
  View, Text, StyleSheet, TouchableOpacity, ScrollView, ActivityIndicator, TextInput, Linking, Share, Alert,
  KeyboardAvoidingView, Platform, Switch,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import QRCode from 'react-native-qrcode-svg';
import { captureRef } from 'react-native-view-shot';
import * as Clipboard from 'expo-clipboard';
import * as Sharing from 'expo-sharing';
import Toast from 'react-native-root-toast';
import { colors, fonts } from '@/src/theme/colors';
import { api } from '@/src/services/api';

const THEMES = [
  { id: 'coral', bg: '#D24E2B', fg: '#FFFFFF', sub: 'rgba(255,255,255,0.88)' },
  { id: 'black', bg: '#1E1E1E', fg: '#FFFFFF', sub: 'rgba(255,255,255,0.8)' },
  { id: 'cream', bg: '#FBE3DA', fg: '#2D2D2D', sub: '#6B4A3F' },
];

const showToast = (msg: string, isError = false) => {
  Toast.show(msg, {
    duration: Toast.durations.SHORT,
    position: Toast.positions.BOTTOM,
    backgroundColor: isError ? colors.error : '#E85D3A',
    textColor: '#fff',
    containerStyle: { borderRadius: 8, paddingHorizontal: 20, paddingVertical: 12, marginBottom: 80 },
  });
};

/** A shareable image (Instagram story, WhatsApp...) with the community's question and QR. */
export default function CommunityInvite() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [community, setCommunity] = useState<any>(null);
  const [theme, setTheme] = useState(THEMES[0]);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const [saving, setSaving] = useState(false);
  const [busy, setBusy] = useState(false);
  const cardRef = useRef<View>(null);
  // Private communities: optionally put the code in the link/QR so people get straight in
  const [inviteUrl, setInviteUrl] = useState<string | null>(null);
  const [keyBusy, setKeyBusy] = useState(false);

  useEffect(() => {
    api.getCommunity(id!).then((c) => {
      setCommunity(c);
      setDraft(c.prompt || '');
    }).catch(() => showToast('Could not load the community', true));
  }, [id]);

  if (!community) {
    return (
      <SafeAreaView style={styles.center}>
        <ActivityIndicator color="#E85D3A" />
      </SafeAreaView>
    );
  }

  const url = inviteUrl || `https://frikt.com/${community.slug}`;
  const isPrivateOwner = community.requires_code && community.is_owner;
  const toggleCodeInLink = async (on: boolean) => {
    setKeyBusy(true);
    try {
      if (on) {
        const r = await api.getInviteKey(community.id);
        setInviteUrl(r.url);
      } else {
        await api.deleteInviteKey(community.id);
        setInviteUrl(null);
        showToast('Old links with the code stopped working');
      }
    } catch (e: any) {
      showToast(e?.response?.data?.detail || 'Could not change the link', true);
    } finally {
      setKeyBusy(false);
    }
  };
  const question = community.prompt || `What's bugging you about ${community.name}?`;
  const subline = community.read_mode === 'owner'
    ? `Only ${community.name} reads it. No app needed.`
    : 'Tell us anonymously. No app needed.';
  const shareText = `${question} Tell us anonymously: ${url}`;

  const captureCard = async (): Promise<string | null> => {
    try {
      return await captureRef(cardRef, { format: 'png', quality: 1, result: 'tmpfile' });
    } catch {
      showToast('Could not create the image', true);
      return null;
    }
  };

  const shareImage = async () => {
    setBusy(true);
    try {
      const uri = await captureCard();
      if (!uri) return;
      if (await Sharing.isAvailableAsync()) {
        // The share sheet offers Instagram, WhatsApp, "Save Image", etc.
        await Sharing.shareAsync(uri, { mimeType: 'image/png', dialogTitle: 'Share invite' });
      }
    } finally {
      setBusy(false);
    }
  };

  const shareWhatsApp = async () => {
    const wa = `whatsapp://send?text=${encodeURIComponent(shareText)}`;
    try {
      await Linking.openURL(wa);
    } catch {
      await Share.share({ message: shareText });
    }
  };

  const copyLink = async () => {
    await Clipboard.setStringAsync(url);
    showToast('Link copied');
  };

  const saveQuestion = async () => {
    setSaving(true);
    try {
      const updated = await api.updateCommunity(community.id, { prompt: draft.trim() });
      setCommunity({ ...community, ...updated });
      setEditing(false);
      showToast(draft.trim() ? 'Question saved — it also shows on your web page' : 'Back to the default question');
    } catch (err: any) {
      const detail = err?.response?.data?.detail;
      Alert.alert('Error', typeof detail === 'string' ? detail : 'Could not save the question');
    } finally {
      setSaving(false);
    }
  };

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()} style={styles.iconBtn}>
          <Ionicons name="close" size={26} color={colors.text} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Invite people</Text>
        <View style={{ width: 40 }} />
      </View>

      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
          {/* The image that gets shared */}
          <View ref={cardRef} collapsable={false} style={[styles.card, { backgroundColor: theme.bg }]} data-testid="invite-card">
            <Text style={[styles.brand, { color: theme.fg }]}>frikt</Text>
            <View style={{ flex: 1, justifyContent: 'center' }}>
              <Text style={[styles.cardCommunity, { color: theme.fg }]} numberOfLines={1}>{community.name.toUpperCase()}</Text>
              <Text style={[styles.cardQuestion, { color: theme.fg }]}>{question}</Text>
              <Text style={[styles.cardSub, { color: theme.sub }]}>{subline}</Text>
            </View>
            <View style={styles.cardFooter}>
              <View style={styles.qrBox}>
                <QRCode value={url} size={84} backgroundColor="#fff" color="#111" />
              </View>
              <Text style={[styles.cardUrl, { color: theme.fg }]}>{url.replace('https://', '').replace('/', '/\n')}</Text>
            </View>
          </View>

          {/* Edit the question (owner only) */}
          {community.is_owner ? (
            editing ? (
              <View style={styles.editBox}>
                <TextInput
                  style={styles.editInput}
                  value={draft}
                  onChangeText={setDraft}
                  placeholder={`What's bugging you about ${community.name}?`}
                  placeholderTextColor={colors.textMuted}
                  maxLength={90}
                  autoFocus
                  multiline
                  data-testid="invite-question-input"
                />
                <View style={styles.editActions}>
                  <TouchableOpacity onPress={() => { setEditing(false); setDraft(community.prompt || ''); }}>
                    <Text style={styles.editCancel}>Cancel</Text>
                  </TouchableOpacity>
                  <TouchableOpacity style={styles.editSave} onPress={saveQuestion} disabled={saving}>
                    {saving ? <ActivityIndicator color="#fff" size="small" /> : <Text style={styles.editSaveText}>Save</Text>}
                  </TouchableOpacity>
                </View>
              </View>
            ) : (
              <TouchableOpacity style={styles.editLink} onPress={() => setEditing(true)} data-testid="invite-edit-question">
                <Ionicons name="create-outline" size={18} color={colors.text} />
                <Text style={styles.editLinkText}>Edit the question</Text>
              </TouchableOpacity>
            )
          ) : null}

          {isPrivateOwner ? (
            <View style={styles.codeRow} data-testid="invite-code-in-link">
              <View style={{ flex: 1 }}>
                <Text style={styles.codeRowTitle}>Include the code in the QR and link</Text>
                <Text style={styles.codeRowText}>
                  {inviteUrl
                    ? 'Anyone with this QR or link gets in without typing the code. Turn it off to stop old ones working.'
                    : `People will need the code (${community.access_code || 'see Manage'}) after scanning.`}
                </Text>
              </View>
              {keyBusy ? <ActivityIndicator color="#E85D3A" /> : (
                <Switch value={!!inviteUrl} onValueChange={toggleCodeInLink} trackColor={{ false: colors.border, true: '#E85D3A' }} thumbColor="#fff" />
              )}
            </View>
          ) : null}

          {/* Colors */}
          <View style={styles.themes}>
            {THEMES.map((t) => (
              <TouchableOpacity
                key={t.id}
                onPress={() => setTheme(t)}
                style={[styles.themeDot, { backgroundColor: t.bg }, theme.id === t.id && styles.themeDotActive]}
                data-testid={`invite-theme-${t.id}`}
              />
            ))}
          </View>

          {/* Share */}
          <View style={styles.actions}>
            {[
              { key: 'image', icon: 'share-social-outline', label: 'Share image', onPress: shareImage },
              { key: 'wa', icon: 'logo-whatsapp', label: 'WhatsApp', onPress: shareWhatsApp },
              { key: 'copy', icon: 'link-outline', label: 'Copy link', onPress: copyLink },
            ].map((a) => (
              <TouchableOpacity key={a.key} style={styles.action} onPress={a.onPress} disabled={busy} data-testid={`invite-${a.key}`}>
                <View style={styles.actionCircle}>
                  {busy && a.key === 'image' ? <ActivityIndicator color={colors.text} /> : <Ionicons name={a.icon as any} size={24} color={colors.text} />}
                </View>
                <Text style={styles.actionLabel}>{a.label}</Text>
              </TouchableOpacity>
            ))}
          </View>
          <Text style={styles.tip}>Tip: "Share image" lets you post it to your Instagram story or save it.</Text>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  codeRow: { flexDirection: 'row', alignItems: 'center', gap: 12, alignSelf: 'stretch', backgroundColor: colors.surface, borderRadius: 16, padding: 14, marginTop: 16 },
  codeRowTitle: { fontSize: 15, fontFamily: fonts.bold, color: colors.text },
  codeRowText: { fontSize: 13, color: colors.textSecondary, marginTop: 3, lineHeight: 18 },
  container: { flex: 1, backgroundColor: colors.background },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.background },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 12, paddingVertical: 8 },
  iconBtn: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { fontSize: 18, fontFamily: fonts.bold, color: colors.text },
  scroll: { padding: 20, alignItems: 'center', paddingBottom: 60 },
  card: { width: 280, height: 420, borderRadius: 28, padding: 24 },
  brand: { fontSize: 26, fontFamily: fonts.bold, letterSpacing: -0.5 },
  cardCommunity: { fontSize: 13, fontFamily: fonts.bold, letterSpacing: 1.2, opacity: 0.9 },
  cardQuestion: { fontSize: 30, lineHeight: 34, fontFamily: fonts.bold, marginTop: 8, letterSpacing: -0.5 },
  cardSub: { fontSize: 15, marginTop: 12, fontFamily: fonts.semibold, lineHeight: 20 },
  cardFooter: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  qrBox: { backgroundColor: '#fff', padding: 8, borderRadius: 14 },
  cardUrl: { flex: 1, fontSize: 14, fontFamily: fonts.bold, lineHeight: 19 },
  editLink: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 18, padding: 6 },
  editLinkText: { fontSize: 15, fontFamily: fonts.semibold, color: colors.text },
  editBox: { alignSelf: 'stretch', marginTop: 18, backgroundColor: colors.surface, borderRadius: 16, borderWidth: 1, borderColor: colors.border, padding: 12 },
  editInput: { fontSize: 16, color: colors.text, minHeight: 50, textAlignVertical: 'top' },
  editActions: { flexDirection: 'row', justifyContent: 'flex-end', alignItems: 'center', gap: 16, marginTop: 8 },
  editCancel: { fontSize: 14, color: colors.textSecondary, fontFamily: fonts.semibold },
  editSave: { backgroundColor: '#E85D3A', borderRadius: 16, paddingHorizontal: 18, paddingVertical: 8 },
  editSaveText: { color: '#fff', fontFamily: fonts.bold, fontSize: 14 },
  themes: { flexDirection: 'row', gap: 16, marginTop: 16 },
  themeDot: { width: 40, height: 40, borderRadius: 20, borderWidth: 1, borderColor: colors.border },
  themeDotActive: { borderWidth: 3, borderColor: colors.text },
  actions: { flexDirection: 'row', justifyContent: 'space-around', alignSelf: 'stretch', marginTop: 24 },
  action: { alignItems: 'center', gap: 8, width: 96 },
  actionCircle: { width: 60, height: 60, borderRadius: 30, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: colors.border },
  actionLabel: { fontSize: 13, fontFamily: fonts.semibold, color: colors.text },
  tip: { marginTop: 18, fontSize: 12, color: colors.textMuted, textAlign: 'center' },
});
