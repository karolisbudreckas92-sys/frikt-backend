import React, { useCallback, useEffect, useRef, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, ScrollView, ActivityIndicator, Share } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useLocalSearchParams, useFocusEffect } from 'expo-router';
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
import { exampleFrikts } from '@/src/services/communityExamples';
import { showActionSheet } from '@/src/components/ui/ActionSheet';
import { Trans, useTranslation } from 'react-i18next';
import { normalizeLanguage } from '@/src/i18n';

const CORAL = colors.coral;
// A community that opens with a couple of frikts in it feels alive; an empty one doesn't
const FIRST_FRIKTS = 2;


/** Shown right after creating a community: the link and QR, ready to share. */
export default function CommunityReady() {
  const { t } = useTranslation();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [community, setCommunity] = useState<any>(null);
  const qrRef = useRef<any>(null);
  const shareAnyway = useRef(false);

  // Re-read when coming back from writing a frikt, so the progress is up to date
  useFocusEffect(
    useCallback(() => {
      api.getCommunity(id!).then(setCommunity).catch(() => showToast(t('community.ready.couldNotLoadTheCommunity'), true));
    }, [id])
  );

  useEffect(() => {
    // A new owner wants to know when people post: good moment to offer notifications
    const t = setTimeout(() => maybeAskForPush('create'), 1500);
    return () => clearTimeout(t);
  }, [id]);

  // Suggestion boxes skip this step: only the owner reads them and nobody can relate
  const isBox = community?.read_mode === 'owner';
  const frikts: number = community?.frikt_count || 0;
  const needsFrikts = !isBox && frikts < FIRST_FRIKTS;

  const writeFrikt = (text?: string) => {
    if (!community) return;
    router.push({
      pathname: '/new-frikt',
      params: { community_id: community.id, community_name: community.name, stay: '1', ...(text ? { text } : {}) },
    });
  };

  // Sharing an empty community: ask once, so the first visitors don't find an empty room
  const guardShare = (action: () => void) => {
    if (!needsFrikts || shareAnyway.current) {
      action();
      return;
    }
    showActionSheet(
      [
        { label: t('community.ready.addFriktsFirst'), onPress: () => writeFrikt() },
        {
          label: t('community.ready.shareAnyway'),
          onPress: () => {
            shareAnyway.current = true;
            action();
          },
        },
      ],
      t('community.ready.nobodyHasPostedYetPeople')
    );
  };

  const url = community?.slug ? `https://frikt.com/${community.slug}` : '';

  const doCopyLink = async () => {
    await Clipboard.setStringAsync(url);
    showToast(t('community.ready.linkCopied'));
  };

  const doShareLink = async () => {
    try {
      await Share.share({ message: t('community.ready.shareMessage', { name: community?.name, url, lng: normalizeLanguage(community?.language) || undefined }), url });
    } catch {}
  };

  const copyLink = () => guardShare(doCopyLink);
  const shareLink = () => guardShare(doShareLink);
  const shareQR = () => guardShare(doShareQR);

  const doShareQR = () => {
    if (!qrRef.current) return;
    qrRef.current.toDataURL(async (base64: string) => {
      try {
        const file = new File(Paths.cache, `frikt-qr-${community?.slug || 'community'}.png`);
        try { file.delete(); } catch {}
        file.create();
        file.write(base64, { encoding: 'base64' });
        if (await Sharing.isAvailableAsync()) {
          await Sharing.shareAsync(file.uri, { dialogTitle: t('common.shareQr'), mimeType: 'image/png' });
        }
      } catch {
        showToast(t('community.ready.couldNotShareTheQr'), true);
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
        <Text style={styles.title}>{t('community.ready.yourCommunityIsReady')}</Text>
        <Text style={styles.subtitle}>
          {needsFrikts
            ? t('community.ready.addACoupleOfFrikts')
            : isBox ? t('community.ready.shareHelpBox') : t('community.ready.shareHelp')}
        </Text>

        {!isBox ? (
          <View style={styles.stepCard} testID="first-frikts-card">
            {needsFrikts ? (
              <>
                <View style={styles.stepHead}>
                  <Text style={styles.stepTitle}>{t('community.ready.firstAdd', { count: FIRST_FRIKTS })}</Text>
                  <View style={styles.dots} accessible accessibilityLabel={t('community.ready.addedOf', { done: Math.min(frikts, FIRST_FRIKTS), total: FIRST_FRIKTS })}>
                    {Array.from({ length: FIRST_FRIKTS }).map((_, i) => (
                      <View key={i} style={[styles.dot, i < frikts && styles.dotOn]} />
                    ))}
                  </View>
                </View>
                <Text style={styles.stepBody}>
                  {t('community.ready.nobodyWantsToBeFirst')}
                </Text>
                <Text style={styles.stepLabel}>{t('community.ready.tapOneToStart')}</Text>
                {exampleFrikts(community.name, community.description, normalizeLanguage(community.language)).map((ex) => (
                  <TouchableOpacity
                    key={ex}
                    style={styles.example}
                    onPress={() => writeFrikt(ex)}
                    accessibilityRole="button"
                    accessibilityLabel={t('post.wizard.startWith', { text: ex })}
                  >
                    <Text style={styles.exampleText} numberOfLines={2}>{ex}</Text>
                    <Ionicons name="chevron-forward" size={15} color={colors.secondary} />
                  </TouchableOpacity>
                ))}
                <TouchableOpacity style={styles.stepBtn} onPress={() => writeFrikt()} accessibilityRole="button" testID="ready-write-frikt">
                  <Ionicons name="create-outline" size={18} color={colors.onButton} />
                  <Text style={styles.primaryBtnText}>{t('community.ready.writeAFrikt')}</Text>
                </TouchableOpacity>
              </>
            ) : (
              <View style={styles.stepDone}>
                <Ionicons name="checkmark-circle" size={22} color={colors.green} />
                <Text style={styles.stepDoneText}>
                  {t('community.ready.friktsInCommunity', { count: frikts })}
                </Text>
              </View>
            )}
          </View>
        ) : null}

        <View style={styles.qrCard}>
          <QRCode value={url} size={200} backgroundColor="#fff" color="#111" getRef={(c: any) => (qrRef.current = c)} />
          <Text style={styles.url} selectable>{url.replace('https://', '')}</Text>
          {community.requires_code && community.access_code ? (
            <Text style={styles.code}><Trans i18nKey="community.ready.accessCode" values={{ code: community.access_code }} components={{ b: <Text style={styles.codeValue} /> }} /></Text>
          ) : null}
        </View>

        <View style={styles.actions}>
          <TouchableOpacity style={needsFrikts ? styles.quietBtn : styles.primaryBtn} onPress={shareLink} data-testid="ready-share-link">
            <Ionicons name="share-outline" size={18} color={needsFrikts ? colors.label : colors.onButton} />
            <Text style={needsFrikts ? styles.secondaryBtnText : styles.primaryBtnText}>{t('community.ready.shareLink')}</Text>
          </TouchableOpacity>
          <View style={styles.row}>
            <TouchableOpacity style={styles.secondaryBtn} onPress={copyLink} data-testid="ready-copy-link">
              <Ionicons name="copy-outline" size={18} color={colors.label} />
              <Text style={styles.secondaryBtnText}>{t('community.ready.copyLink')}</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.secondaryBtn} onPress={shareQR} data-testid="ready-share-qr">
              <Ionicons name="qr-code-outline" size={18} color={colors.label} />
              <Text style={styles.secondaryBtnText}>{t('community.ready.saveQr')}</Text>
            </TouchableOpacity>
          </View>
        </View>

        <TouchableOpacity onPress={() => router.push(`/community-invite/${community.id}`)} style={styles.linkBtn} data-testid="ready-invite-card">
          <Text style={styles.linkBtnText}>{t('community.ready.makeAnInviteCard')}</Text>
        </TouchableOpacity>
        <TouchableOpacity onPress={() => router.replace(`/community/${community.id}`)} style={styles.linkBtn} data-testid="ready-open">
          <Text style={styles.linkBtnText}>{t('community.ready.openCommunity')}</Text>
        </TouchableOpacity>
        <TouchableOpacity onPress={() => router.replace(`/community-edit/${community.id}`)} style={styles.linkBtn} data-testid="ready-manage">
          <Text style={[styles.linkBtnText, { color: colors.secondary }]}>{t('community.ready.settings')}</Text>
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
  stepCard: { marginTop: 20, padding: 20, borderRadius: 28, backgroundColor: colors.card, alignSelf: 'stretch' },
  stepHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  stepTitle: { fontSize: 20, lineHeight: 25, fontWeight: '700', color: colors.label },
  dots: { flexDirection: 'row', gap: 6 },
  dot: { width: 12, height: 12, borderRadius: 6, borderWidth: 2, borderColor: colors.secondary },
  dotOn: { backgroundColor: colors.green, borderColor: colors.green },
  stepBody: { fontSize: 15, lineHeight: 20, color: colors.secondary, marginTop: 8 },
  stepLabel: { fontSize: 13, lineHeight: 18, color: colors.secondary, marginTop: 16, marginBottom: 6 },
  example: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 48, paddingHorizontal: 14, paddingVertical: 8, borderRadius: 20, backgroundColor: colors.fill, marginTop: 8 },
  exampleText: { flex: 1, fontSize: 15, lineHeight: 20, color: colors.label },
  stepBtn: { flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.button, borderRadius: 26, height: 52, marginTop: 16 },
  stepDone: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  stepDoneText: { flex: 1, fontSize: 15, lineHeight: 20, color: colors.label },
  quietBtn: { flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.fill, borderRadius: 26, height: 52 },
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
