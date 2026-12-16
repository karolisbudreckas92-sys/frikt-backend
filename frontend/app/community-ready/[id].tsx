import React, { useEffect, useRef, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, ScrollView, ActivityIndicator, Share } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import QRCode from 'react-native-qrcode-svg';
import * as Clipboard from 'expo-clipboard';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import Toast from 'react-native-root-toast';
import { colors, fonts, radius } from '@/src/theme/colors';
import { showToast } from '@/src/services/toast';
import { api } from '@/src/services/api';
import { maybeAskForPush } from '@/src/services/notifications';

const CORAL = colors.coral;


/** Shown right after creating a community: the link and QR, ready to share. */
export default function CommunityReady() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [community, setCommunity] = useState<any>(null);
  const qrRef = useRef<any>(null);

  useEffect(() => {
    api.getCommunity(id!).then(setCommunity).catch(() => showToast('Could not load the community', true));
    // A new owner wants to know when people post: good moment to offer notifications
    const t = setTimeout(() => maybeAskForPush('create'), 1500);
    return () => clearTimeout(t);
  }, [id]);

  const url = community?.slug ? `https://frikt.com/${community.slug}` : '';

  const copyLink = async () => {
    await Clipboard.setStringAsync(url);
    showToast('Link copied');
  };

  const shareLink = async () => {
    try {
      await Share.share({ message: `Tell us what's bothering you, anonymously: ${url}`, url });
    } catch {}
  };

  const shareQR = () => {
    if (!qrRef.current) return;
    qrRef.current.toDataURL(async (base64: string) => {
      try {
        const file = new File(Paths.cache, `frikt-qr-${community?.slug || 'community'}.png`);
        try { file.delete(); } catch {}
        file.create();
        file.write(base64, { encoding: 'base64' });
        if (await Sharing.isAvailableAsync()) {
          await Sharing.shareAsync(file.uri, { dialogTitle: 'Share QR', mimeType: 'image/png' });
        }
      } catch {
        showToast('Could not share the QR', true);
      }
    });
  };

  if (!community) {
    return (
      <SafeAreaView style={styles.center}>
        <ActivityIndicator color={CORAL} />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <ScrollView contentContainerStyle={styles.scroll}>
        <View style={styles.check}>
          <Ionicons name="checkmark" size={28} color={colors.onButton} />
        </View>
        <Text style={styles.title}>Your community is ready!</Text>
        <Text style={styles.subtitle}>
          Share the link or the QR. People can post{community.read_mode === 'owner' ? ' — only you will read it' : ''}, no app or account needed.
        </Text>

        <View style={styles.qrCard}>
          <QRCode value={url} size={200} backgroundColor="#fff" color="#111" getRef={(c: any) => (qrRef.current = c)} />
          <Text style={styles.url} selectable>{url.replace('https://', '')}</Text>
          {community.requires_code && community.access_code ? (
            <Text style={styles.code}>Access code: <Text style={styles.codeValue}>{community.access_code}</Text></Text>
          ) : null}
        </View>

        <View style={styles.actions}>
          <TouchableOpacity style={styles.primaryBtn} onPress={shareLink} data-testid="ready-share-link">
            <Ionicons name="share-outline" size={18} color={colors.onButton} />
            <Text style={styles.primaryBtnText}>Share Link</Text>
          </TouchableOpacity>
          <View style={styles.row}>
            <TouchableOpacity style={styles.secondaryBtn} onPress={copyLink} data-testid="ready-copy-link">
              <Ionicons name="copy-outline" size={18} color={colors.label} />
              <Text style={styles.secondaryBtnText}>Copy Link</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.secondaryBtn} onPress={shareQR} data-testid="ready-share-qr">
              <Ionicons name="qr-code-outline" size={18} color={colors.label} />
              <Text style={styles.secondaryBtnText}>Save QR</Text>
            </TouchableOpacity>
          </View>
        </View>

        <TouchableOpacity onPress={() => router.push(`/community-invite/${community.id}`)} style={styles.linkBtn} data-testid="ready-invite-card">
          <Text style={styles.linkBtnText}>Make an Invite Card</Text>
        </TouchableOpacity>
        <TouchableOpacity onPress={() => router.replace(`/community/${community.id}`)} style={styles.linkBtn} data-testid="ready-open">
          <Text style={styles.linkBtnText}>Open Community</Text>
        </TouchableOpacity>
        <TouchableOpacity onPress={() => router.replace(`/community-edit/${community.id}`)} style={styles.linkBtn} data-testid="ready-manage">
          <Text style={[styles.linkBtnText, { color: colors.secondary }]}>Settings</Text>
        </TouchableOpacity>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.bg },
  scroll: { paddingHorizontal: 16, paddingTop: 24, alignItems: 'center', paddingBottom: 60 },
  check: { width: 56, height: 56, borderRadius: 28, backgroundColor: colors.green, alignItems: 'center', justifyContent: 'center', marginTop: 12 },
  title: { fontSize: 28, lineHeight: 34, fontWeight: '700', color: colors.label, marginTop: 16, textAlign: 'center' },
  subtitle: { fontSize: 15, lineHeight: 20, color: colors.secondary, marginTop: 8, textAlign: 'center', paddingHorizontal: 8 },
  qrCard: { marginTop: 24, padding: 22, borderRadius: 28, backgroundColor: colors.card, alignItems: 'center', alignSelf: 'stretch' },
  url: { marginTop: 14, fontSize: 17, fontWeight: '600', color: colors.label },
  code: { marginTop: 6, fontSize: 15, color: colors.secondary },
  codeValue: { fontWeight: '700', color: colors.label, letterSpacing: 1 },
  actions: { alignSelf: 'stretch', marginTop: 20, gap: 10 },
  primaryBtn: { flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.button, borderRadius: 26, height: 52 },
  primaryBtnText: { color: colors.onButton, fontSize: 17, fontWeight: '600' },
  row: { flexDirection: 'row', gap: 10 },
  secondaryBtn: { flex: 1, flexDirection: 'row', gap: 6, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.fill, borderRadius: 22, minHeight: 44 },
  secondaryBtnText: { color: colors.label, fontSize: 15, fontWeight: '600' },
  linkBtn: { marginTop: 10, minHeight: 44, justifyContent: 'center', paddingHorizontal: 12 },
  linkBtnText: { color: colors.accentText, fontSize: 17, fontWeight: '600' },
});
