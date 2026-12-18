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
import { showToast } from '@/src/services/toast';
import { WORDMARK_FONT } from '@/src/theme/tokens';
import { api } from '@/src/services/api';
import ScreenHeader from '@/src/components/ui/ScreenHeader';
import { useTranslation } from 'react-i18next';
import { normalizeLanguage } from '@/src/i18n';

const THEMES = [
  { id: 'coral', bg: '#C94A30', fg: '#FFFFFF', sub: '#FFFFFF' },
  { id: 'black', bg: '#1E1E1E', fg: '#FFFFFF', sub: 'rgba(255,255,255,0.8)' },
  // Fixed colors: the card is an image people share, it must look the same in light and dark mode
  { id: 'cream', bg: '#FBEDE8', fg: '#2D2D2D', sub: '#6B4A3F' },
];


/** A shareable image (Instagram story, WhatsApp...) with the community's question and QR. */
export default function CommunityInvite() {
  const { t } = useTranslation();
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
    }).catch(() => showToast(t('community.invite.couldNotLoadTheCommunity'), true));
  }, [id]);

  if (!community) {
    return (
      <SafeAreaView style={styles.center}>
        <ActivityIndicator color={colors.coral} />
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
        showToast(t('community.invite.oldLinksWithTheCode'));
      }
    } catch (e: any) {
      showToast(e?.response?.data?.detail || t('community.invite.couldNotChangeTheLink'), true);
    } finally {
      setKeyBusy(false);
    }
  };
  // What people receive (the card, the message) is written in the community's language
  const inviteLng = normalizeLanguage(community.language) || undefined;
  const question = community.prompt || t('community.invite.defaultQuestion', { name: community.name, lng: inviteLng });
  const subline = community.read_mode === 'owner'
    ? t('community.invite.onlyOwnerReads', { name: community.name, lng: inviteLng })
    : t('community.invite.tellUsAnonymously', { lng: inviteLng });
  const shareText = t('community.invite.shareText', { question, url, lng: inviteLng });

  const captureCard = async (): Promise<string | null> => {
    try {
      return await captureRef(cardRef, { format: 'png', quality: 1, result: 'tmpfile' });
    } catch {
      showToast(t('community.invite.couldNotCreateTheImage'), true);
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
        await Sharing.shareAsync(uri, { mimeType: 'image/png', dialogTitle: t('community.invite.shareInvite') });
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
    showToast(t('community.invite.linkCopied'));
  };

  const saveQuestion = async () => {
    setSaving(true);
    try {
      const updated = await api.updateCommunity(community.id, { prompt: draft.trim() });
      setCommunity({ ...community, ...updated });
      setEditing(false);
      showToast(draft.trim() ? t('community.invite.questionSavedItAlsoShows') : t('community.invite.backToTheDefaultQuestion'));
    } catch (err: any) {
      const detail = err?.response?.data?.detail;
      showToast(typeof detail === 'string' ? detail : t('community.invite.couldNotSaveTheQuestion'), true);
    } finally {
      setSaving(false);
    }
  };

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <ScreenHeader title={t('community.invite.invitePeople')} close />

      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
          {/* The image that gets shared */}
          <View ref={cardRef} collapsable={false} style={[styles.card, { backgroundColor: theme.bg }]} data-testid="invite-card">
            <Text style={[styles.brand, { color: theme.fg }]}>{t('community.invite.frikt')}</Text>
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
                  placeholder={t('community.invite.defaultQuestion', { name: community.name, lng: inviteLng })}
                  placeholderTextColor={colors.textMuted}
                  maxLength={90}
                  autoFocus
                  multiline
                  data-testid="invite-question-input"
                />
                <View style={styles.editActions}>
                  <TouchableOpacity onPress={() => { setEditing(false); setDraft(community.prompt || ''); }}>
                    <Text style={styles.editCancel}>{t('common.cancel')}</Text>
                  </TouchableOpacity>
                  <TouchableOpacity style={styles.editSave} onPress={saveQuestion} disabled={saving}>
                    {saving ? <ActivityIndicator color={colors.onButton} size="small" /> : <Text style={styles.editSaveText}>{t('common.save')}</Text>}
                  </TouchableOpacity>
                </View>
              </View>
            ) : (
              <TouchableOpacity style={styles.editLink} onPress={() => setEditing(true)} data-testid="invite-edit-question">
                <Ionicons name="create-outline" size={18} color={colors.text} />
                <Text style={styles.editLinkText}>{t('community.invite.editTheQuestion')}</Text>
              </TouchableOpacity>
            )
          ) : null}

          {isPrivateOwner ? (
            <View style={styles.codeRow} data-testid="invite-code-in-link">
              <View style={{ flex: 1 }}>
                <Text style={styles.codeRowTitle}>{t('community.invite.includeTheCodeInThe')}</Text>
                <Text style={styles.codeRowText}>
                  {inviteUrl
                    ? t('community.invite.anyoneWithThisQrOr')
                    : t('community.invite.needsCode', { code: community.access_code || t('community.invite.seeManage') })}
                </Text>
              </View>
              {keyBusy ? <ActivityIndicator color={colors.coral} /> : (
                <Switch value={!!inviteUrl} onValueChange={toggleCodeInLink} trackColor={{ false: colors.border, true: colors.button }} thumbColor="#fff" />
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
                accessibilityRole="button"
                accessibilityLabel={`${t.id.charAt(0).toUpperCase() + t.id.slice(1)} card`}
                accessibilityState={{ selected: theme.id === t.id }}
                data-testid={`invite-theme-${t.id}`}
              />
            ))}
          </View>

          {/* Share */}
          <View style={styles.actions}>
            {[
              { key: 'image', icon: 'share-social-outline', label: t('community.invite.shareImage'), onPress: shareImage },
              { key: 'wa', icon: 'logo-whatsapp', label: t('community.invite.whatsapp'), onPress: shareWhatsApp },
              { key: 'copy', icon: 'link-outline', label: t('community.invite.copyLink'), onPress: copyLink },
            ].map((a) => (
              <TouchableOpacity key={a.key} style={styles.action} onPress={a.onPress} disabled={busy} data-testid={`invite-${a.key}`}>
                <View style={styles.actionCircle}>
                  {busy && a.key === 'image' ? <ActivityIndicator color={colors.text} /> : <Ionicons name={a.icon as any} size={24} color={colors.text} />}
                </View>
                <Text style={styles.actionLabel}>{a.label}</Text>
              </TouchableOpacity>
            ))}
          </View>
          <Text style={styles.tip}>{t('community.invite.tipShareImageLetsYou')}</Text>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  codeRow: { flexDirection: 'row', alignItems: 'center', gap: 12, alignSelf: 'stretch', backgroundColor: colors.surface, borderRadius: 16, padding: 14, marginTop: 16 },
  codeRowTitle: { fontSize: 15, fontWeight: '700', color: colors.text },
  codeRowText: { fontSize: 13, color: colors.textSecondary, marginTop: 3, lineHeight: 18 },
  container: { flex: 1, backgroundColor: colors.background },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.background },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 12, paddingVertical: 8 },
  iconBtn: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { fontSize: 17, fontWeight: '700', color: colors.text },
  scroll: { padding: 20, alignItems: 'center', paddingBottom: 60 },
  card: { width: 280, height: 420, borderRadius: 28, padding: 24 },
  brand: { fontFamily: WORDMARK_FONT, fontSize: 28, letterSpacing: -0.8 },
  cardCommunity: { fontSize: 13, fontWeight: '700', letterSpacing: 1.2 },
  cardQuestion: { fontSize: 28, lineHeight: 34, fontWeight: '700', marginTop: 8, letterSpacing: -0.5 },
  cardSub: { fontSize: 15, marginTop: 12, fontWeight: '600', lineHeight: 20 },
  cardFooter: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  qrBox: { backgroundColor: colors.card, padding: 8, borderRadius: 14 },
  cardUrl: { flex: 1, fontSize: 15, fontWeight: '700', lineHeight: 19 },
  editLink: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 18, padding: 6 },
  editLinkText: { fontSize: 15, fontWeight: '600', color: colors.text },
  editBox: { alignSelf: 'stretch', marginTop: 18, backgroundColor: colors.surface, borderRadius: 16, padding: 12 },
  editInput: { fontSize: 17, color: colors.text, minHeight: 50, textAlignVertical: 'top' },
  editActions: { flexDirection: 'row', justifyContent: 'flex-end', alignItems: 'center', gap: 16, marginTop: 8 },
  editCancel: { fontSize: 15, color: colors.textSecondary, fontWeight: '600' },
  editSave: { backgroundColor: colors.button, borderRadius: 16, paddingHorizontal: 18, paddingVertical: 8 },
  editSaveText: { color: colors.onButton, fontWeight: '700', fontSize: 15 },
  themes: { flexDirection: 'row', gap: 16, marginTop: 16 },
  themeDot: { width: 40, height: 40, borderRadius: 20, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.separator },
  themeDotActive: { borderWidth: 3, borderColor: colors.label },
  actions: { flexDirection: 'row', justifyContent: 'space-around', alignSelf: 'stretch', marginTop: 24 },
  action: { alignItems: 'center', gap: 8, width: 96 },
  actionCircle: { width: 60, height: 60, borderRadius: 30, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  actionLabel: { fontSize: 13, fontWeight: '600', color: colors.text },
  tip: { marginTop: 18, fontSize: 13, color: colors.secondary, textAlign: 'center' },
});
