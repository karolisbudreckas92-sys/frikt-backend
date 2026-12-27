import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  ScrollView,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Alert,
  Share,
  Switch,
  Linking,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useLocalSearchParams, useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { colors, fonts, radius } from '@/src/theme/colors';
import { showToast } from '@/src/services/toast';
import { api } from '@/src/services/api';
import Toast from 'react-native-root-toast';
import QRCode from 'react-native-qrcode-svg';
import * as Clipboard from 'expo-clipboard';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import ScreenHeader from '@/src/components/ui/ScreenHeader';
import { Group, Row } from '@/src/components/ui/GroupedList';
import { iconColors } from '@/src/theme/tokens';
import { Trans, useTranslation } from 'react-i18next';
import SegmentedControl from '@/src/components/ui/SegmentedControl';
import { LANGUAGE_NAMES, SUPPORTED_LANGUAGES, normalizeLanguage, type Language } from '@/src/i18n';

const CORAL = colors.coral;

type Visibility = 'public' | 'unlisted' | 'private';
type ReadMode = 'everyone' | 'owner';


// The server returns {detail: "..."} or, for validation errors, {detail: [{msg, ...}]}
const errorText = (err: any, fallback: string): string => {
  const detail = err?.response?.data?.detail;
  if (typeof detail === 'string') return detail;
  if (Array.isArray(detail) && detail[0]?.msg) return String(detail[0].msg);
  return fallback;
};

// Same rules as the server: a-z, 0-9 and single hyphens, max 40 characters
const normalizeSlug = (s: string) =>
  s.toLowerCase().trim().replace(/[^a-z0-9-]+/g, '-').replace(/-+/g, '-').replace(/^-+|-+$/g, '')
    .slice(0, 40).replace(/-+$/g, '');

export default function CommunityEdit() {
  const { t } = useTranslation();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [community, setCommunity] = useState<any>(null);
  const [isLoading, setIsLoading] = useState(true);

  // Form state (initialized once community is loaded)
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [slug, setSlug] = useState('');
  const [originalSlug, setOriginalSlug] = useState('');
  const [slugStatus, setSlugStatus] = useState<{ checking: boolean; available: boolean | null; reason?: string }>({ checking: false, available: null });
  const [visibility, setVisibility] = useState<Visibility>('public');
  const [readMode, setReadMode] = useState<ReadMode>('everyone');
  const [communityLanguage, setCommunityLanguage] = useState<Language>('en');
  const [prompt, setPrompt] = useState('');
  const [deleteConfirm, setDeleteConfirm] = useState('');
  const [isDeleting, setIsDeleting] = useState(false);
  const [accessCode, setAccessCode] = useState('');
  const [listed, setListed] = useState(false);
  const [showOwner, setShowOwner] = useState(false);
  const [creatorLabel, setCreatorLabel] = useState('');
  const [ownerEmail, setOwnerEmail] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [showQR, setShowQR] = useState(false);
  const qrRef = useRef<any>(null);

  const load = useCallback(async () => {
    try {
      const data = await api.getCommunity(id!);
      setCommunity(data);
      setName(data.name || '');
      setDescription(data.description || '');
      setSlug(data.slug || '');
      setOriginalSlug(data.slug || '');
      setVisibility((data.visibility as Visibility) || 'public');
      setReadMode((data.read_mode as ReadMode) || 'everyone');
      setCommunityLanguage(normalizeLanguage(data.language) || 'en');
      setPrompt(data.prompt || '');
      setAccessCode(data.access_code || '');
      setListed(data.visibility === 'private' && !!data.listed);
      setShowOwner(!!data.show_owner);
      setCreatorLabel(data.creator_label || '');
      setOwnerEmail(data.owner_email || '');
    } catch (e: any) {
      showToast(t('community.edit.couldntLoadCommunityTryAgain'), true);
      router.back();
    } finally {
      setIsLoading(false);
    }
  }, [id, router]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  // Check slug availability if slug changes
  useEffect(() => {
    const s = normalizeSlug(slug);
    if (!s || s.length < 3) { setSlugStatus({ checking: false, available: null }); return; }
    if (s === originalSlug) { setSlugStatus({ checking: false, available: true }); return; }
    setSlugStatus((cur) => ({ ...cur, checking: true }));
    const t = setTimeout(async () => {
      try {
        const res = await api.checkCommunitySlugAvailable(s);
        setSlugStatus({ checking: false, available: !!res.available, reason: res.reason });
      } catch {
        setSlugStatus({ checking: false, available: null });
      }
    }, 400);
    return () => clearTimeout(t);
  }, [slug, originalSlug]);

  const publicUrl = community?.slug ? `https://frikt.com/${community.slug}` : '';

  const handleCopyLink = async () => {
    if (!publicUrl) return;
    await Clipboard.setStringAsync(publicUrl);
    showToast(t('community.edit.linkCopied'));
  };

  const handleShareLink = async () => {
    if (!publicUrl) return;
    try {
      await Share.share({ message: publicUrl, url: publicUrl });
    } catch {}
  };

  const openPoster = async () => {
    try {
      const url = await api.getPosterLink(community.id);
      await Linking.openURL(url);
    } catch (err) {
      showToast(errorText(err, t('community.edit.couldNotOpenPoster')), true);
    }
  };

  const handleShareQR = async () => {
    if (!qrRef.current || !publicUrl) return;
    qrRef.current.toDataURL(async (base64: string) => {
      try {
        const file = new File(Paths.cache, `frikt-qr-${community?.slug || 'community'}.png`);
        try { file.delete(); } catch {}
        file.create();
        file.write(base64, { encoding: 'base64' });
        const ok = await Sharing.isAvailableAsync();
        if (ok) {
          await Sharing.shareAsync(file.uri, { dialogTitle: t('common.shareQr'), mimeType: 'image/png' });
        } else {
          showToast(t('community.edit.sharingNotAvailable'), true);
        }
      } catch (e) {
        showToast(t('community.edit.couldNotShareQr'), true);
      }
    });
  };

  const handleSave = async () => {
    if (!community) return;
    const payload: any = {};
    if (name.trim() !== community.name) payload.name = name.trim();
    if ((description || '') !== (community.description || '')) payload.description = description.trim();
    const slugNorm = normalizeSlug(slug);
    if (slugNorm !== community.slug) {
      if (slugStatus.available !== true) {
        showToast(slugStatus.reason || t('community.edit.linkNotAvailable'), true);
        return;
      }
      payload.slug = slugNorm;
    }
    if (visibility !== community.visibility) payload.visibility = visibility;
    if (visibility === 'private' && listed !== (community.visibility === 'private' && !!community.listed)) payload.listed = listed;
    if (showOwner && creatorLabel.trim().length < 2) {
      showToast(t('community.privacy.creatorNameNeeded'), true);
      return;
    }
    if (showOwner !== !!community.show_owner) payload.show_owner = showOwner;
    if (showOwner && creatorLabel.trim() !== (community.creator_label || '')) payload.creator_label = creatorLabel.trim();
    if (readMode !== (community.read_mode || 'everyone')) payload.read_mode = readMode;
    if (communityLanguage !== (normalizeLanguage(community.language) || 'en')) payload.language = communityLanguage;
    if (prompt.trim() !== (community.prompt || '')) payload.prompt = prompt.trim();
    if ((accessCode || '') !== (community.access_code || '') && visibility === 'private' && accessCode.trim()) {
      payload.access_code = accessCode.trim();
    }
    if ((ownerEmail || '') !== (community.owner_email || '')) payload.owner_email = ownerEmail.trim();

    if (Object.keys(payload).length === 0) {
      showToast(t('community.edit.nothingToSave'));
      return;
    }
    setIsSaving(true);
    try {
      const updated = await api.updateCommunity(community.id, payload);
      setCommunity(updated);
      setOriginalSlug(updated.slug);
      showToast(t('community.edit.changesSaved'));
    } catch (err: any) {
      showToast(errorText(err, t('community.edit.couldntSave')), true);
    } finally {
      setIsSaving(false);
    }
  };

  const handleDelete = () => {
    if (!community || deleteConfirm.trim() !== community.name) return;
    Alert.alert(
      t('community.edit.deleteCommunity'),
      t('community.edit.deleteWarning', { slug: community.slug }),
      [
        { text: t('common.cancel'), style: 'cancel' },
        {
          text: t('common.delete'),
          style: 'destructive',
          onPress: async () => {
            setIsDeleting(true);
            try {
              await api.deleteCommunity(community.id);
              showToast(t('community.edit.communityDeleted'));
              router.replace('/my-communities');
            } catch (err: any) {
              showToast(errorText(err, t('community.edit.couldNotDelete')), true);
            } finally {
              setIsDeleting(false);
            }
          },
        },
      ]
    );
  };

  const renderReadModeOption = (m: ReadMode, title: string, desc: string) => {
    const active = readMode === m;
    return (
      <TouchableOpacity
        key={m}
        style={[styles.visOption, active && styles.visOptionActive]}
        onPress={() => setReadMode(m)}
        activeOpacity={0.7}
        data-testid={`read-mode-${m}`}
      >
        <View style={[styles.radioOuter, active && styles.radioOuterActive]}>
          {active ? <View style={styles.radioInner} /> : null}
        </View>
        <View style={{ flex: 1 }}>
          <Text style={[styles.visTitle, active && styles.visTitleActive]}>{title}</Text>
          <Text style={[styles.visDesc, null]}>{desc}</Text>
        </View>
      </TouchableOpacity>
    );
  };

  const renderVisibilityOption = (v: Visibility, title: string, desc: string) => {
    const active = visibility === v;
    return (
      <TouchableOpacity
        key={v}
        style={[styles.visOption, active && styles.visOptionActive]}
        onPress={() => setVisibility(v)}
        activeOpacity={0.7}
        data-testid={`visibility-${v}`}
      >
        <View style={[styles.radioOuter, active && styles.radioOuterActive]}>
          {active ? <View style={styles.radioInner} /> : null}
        </View>
        <View style={{ flex: 1 }}>
          <Text style={[styles.visTitle, active && styles.visTitleActive]}>{title}</Text>
          <Text style={[styles.visDesc, null]}>{desc}</Text>
        </View>
      </TouchableOpacity>
    );
  };

  if (isLoading) {
    return (
      <SafeAreaView style={styles.container} edges={['top']}>
        <View style={styles.center}><ActivityIndicator color={CORAL} /></View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <ScreenHeader title={t('community.edit.manageCommunity')} />

      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">

          {/* Invite people */}
          <View style={styles.inviteCard}>
            <Text style={styles.inviteLabel}>{t('community.edit.invitePeople')}</Text>
            <Text style={styles.inviteUrl} numberOfLines={1} selectable>{publicUrl.replace('https://', '')}</Text>
            {community?.requires_code && community?.access_code ? (
              <View style={styles.codeRow}>
                <Ionicons name="lock-closed-outline" size={18} color={colors.secondary} />
                <Text style={styles.codeLabel}>{t('community.edit.accessCode')}</Text>
                <Text style={styles.codeValue} selectable>{community.access_code}</Text>
              </View>
            ) : null}
            <View style={styles.tiles}>
              {[
                { key: 'copy', icon: 'copy-outline', label: t('community.edit.copy'), onPress: handleCopyLink },
                { key: 'share', icon: 'share-outline', label: t('common.share'), onPress: handleShareLink },
                { key: 'card', icon: 'qr-code-outline', label: t('community.edit.inviteCard'), onPress: () => router.push(`/community-invite/${community.id}`) },
              ].map((t) => (
                <TouchableOpacity key={t.key} style={styles.tile} onPress={t.onPress} data-testid={`manage-${t.key}`}>
                  <Ionicons name={t.icon as any} size={22} color={CORAL} />
                  <Text style={styles.tileText}>{t.label}</Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>

          <Group style={{ marginHorizontal: 0 }}>
            <Row
              title={t('community.edit.insights')}
              subtitle={`${t('counts.friktsLower', { count: community?.frikt_count || 0 })} · ${t('counts.members', { count: community?.member_count || 0 })}`}
              icon="stats-chart"
              iconBg={iconColors.blue}
              onPress={() => router.push(`/community-dashboard/${community.id}`)}
              testID="dashboard-btn"
            />
            <Row
              title={t('community.edit.members')}
              subtitle={t('community.edit.seeWhosInRemovePeople')}
              icon="people"
              iconBg={iconColors.green}
              onPress={() => router.push(`/community-members/${community.id}`)}
              testID="members-btn"
            />
            <Row
              title={t('community.edit.poster')}
              subtitle={t('community.edit.posterHint')}
              icon="print"
              iconBg={iconColors.amber}
              onPress={openPoster}
              testID="poster-btn"
            />
          </Group>

          {/* Edit form */}
          <Text style={styles.label}>{t('community.edit.name')}</Text>
          <TextInput
            style={styles.input}
            value={name}
            onChangeText={setName}
            maxLength={60}
            data-testid="name-input"
          />
          <Text style={styles.hint}>{name.length}/60</Text>

          <Text style={styles.label}>{t('community.edit.description')}</Text>
          <TextInput
            style={[styles.input, styles.textarea]}
            value={description}
            onChangeText={setDescription}
            maxLength={280}
            multiline
            data-testid="description-input"
          />
          <Text style={styles.hint}>{description.length}/280</Text>

          <Text style={styles.label}>{t('community.edit.link')}</Text>
          <View style={styles.slugRow}>
            <Text style={styles.slugPrefix}>{t('community.edit.friktCom')}</Text>
            <TextInput
              style={styles.slugInput}
              value={slug}
              onChangeText={(t) => setSlug(normalizeSlug(t))}
              autoCapitalize="none"
              autoCorrect={false}
              maxLength={40}
              data-testid="slug-input"
            />
            {slugStatus.checking ? (
              <ActivityIndicator size="small" color={CORAL} />
            ) : slugStatus.available === true ? (
              <Ionicons name="checkmark-circle" size={20} color={colors.green} accessibilityLabel={t('community.edit.available')} />
            ) : slugStatus.available === false ? (
              <Ionicons name="close-circle" size={20} color={colors.destructive} accessibilityLabel={t('community.edit.notAvailable')} />
            ) : null}
          </View>
          {slugStatus.available === false && slugStatus.reason ? (
            <Text style={[styles.hint, { color: colors.destructive }]}>{slugStatus.reason}</Text>
          ) : null}

          <Text style={styles.label}>{t('community.edit.questionOptional')}</Text>
          <TextInput
            style={styles.input}
            value={prompt}
            onChangeText={setPrompt}
            placeholder={t('community.edit.promptPlaceholder', { name: community?.name || t('community.edit.itFallback') })}
            placeholderTextColor={colors.secondary}
            maxLength={90}
            data-testid="prompt-input"
          />
          <Text style={styles.hint}>{t('community.edit.shownOnYourWebPage')}</Text>

          <Text style={styles.label}>{t('community.languageField.label')}</Text>
            <SegmentedControl
              options={SUPPORTED_LANGUAGES.map((code) => ({ value: code, label: LANGUAGE_NAMES[code] }))}
              value={communityLanguage}
              onChange={(v) => v && setCommunityLanguage(v)}
              testIDPrefix="community-language"
            />
            <Text style={styles.hint}>{t('community.languageField.hint')}</Text>

            <Text style={styles.label}>{t('community.edit.whoCanReadTheFrikts')}</Text>
          {renderReadModeOption('everyone', t('community.readMode.everyone'), t('community.readMode.everyoneDesc'))}
          {renderReadModeOption('owner', t('community.readMode.owner'), t('community.readMode.ownerDesc'))}

          <Text style={styles.label}>{t('community.edit.whoCanOpenIt')}</Text>
          {renderVisibilityOption('public', t('community.edit.visPublic'), t('community.edit.visPublicDesc'))}
          {renderVisibilityOption('unlisted', t('community.edit.visUnlisted'), t('community.edit.visUnlistedDesc'))}
          {renderVisibilityOption('private', t('community.edit.visPrivate'), t('community.edit.visPrivateDesc'))}

          {visibility === 'private' && (
            <>
              <Text style={styles.label}>{t('community.edit.accessCode2')}</Text>
              <TextInput
                style={styles.input}
                value={accessCode}
                onChangeText={(t) => setAccessCode(t.toUpperCase().replace(/[^A-Z0-9_]/g, ''))}
                autoCapitalize="characters"
                autoCorrect={false}
                maxLength={32}
                placeholder="A–Z, 0–9, _"
                placeholderTextColor={colors.secondary}
                data-testid="access-code-input"
              />
              <Text style={styles.hint}>{t('community.edit.atLeast6CharactersShare')}</Text>
                  <View style={styles.switchRow}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.switchTitle}>{t('community.privacy.listInExplore')}</Text>
                      <Text style={styles.hint}>{t('community.privacy.listInExploreHint')}</Text>
                    </View>
                    <Switch value={listed} onValueChange={setListed} data-testid="listed-switch" />
                  </View>
            </>
          )}

          <View style={styles.switchRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.switchTitle}>{t('community.privacy.showCreator')}</Text>
                  <Text style={styles.hint}>{t('community.privacy.showCreatorHint')}</Text>
                </View>
                <Switch value={showOwner} onValueChange={setShowOwner} data-testid="show-owner-switch" />
              </View>

          {showOwner ? (
                <>
                  <Text style={styles.label}>{t('community.privacy.creatorName')}</Text>
                  <TextInput
                    style={styles.input}
                    value={creatorLabel}
                    onChangeText={setCreatorLabel}
                    placeholder={t('community.privacy.creatorNamePlaceholder')}
                    placeholderTextColor={colors.secondary}
                    maxLength={40}
                    autoCorrect={false}
                    data-testid="creator-label-input"
                  />
                </>
              ) : null}

          <Text style={styles.label}>{t('community.edit.contactEmail')}</Text>
          <TextInput
            style={styles.input}
            value={ownerEmail}
            onChangeText={setOwnerEmail}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="email-address"
            data-testid="owner-email-input"
          />

          <TouchableOpacity
            style={[styles.submitBtn, isSaving && styles.submitBtnDisabled]}
            onPress={handleSave}
            disabled={isSaving}
            data-testid="save-btn"
          >
            {isSaving ? <ActivityIndicator color={colors.onButton} /> : <Text style={styles.submitBtnText}>{t('community.edit.saveChanges')}</Text>}
          </TouchableOpacity>

          {/* Danger zone: typing the name avoids deleting by mistake */}
          <View style={styles.dangerZone}>
            <Text style={styles.dangerTitle}>{t('community.edit.deleteCommunity2')}</Text>
            <Text style={styles.dangerText}>
              <Trans i18nKey="community.edit.typeNameToConfirm" values={{ name: community?.name }} components={{ b: <Text style={{ fontWeight: '700' }} /> }} />
            </Text>
            <TextInput
              style={styles.input}
              value={deleteConfirm}
              onChangeText={setDeleteConfirm}
              placeholder={community?.name}
              placeholderTextColor={colors.secondary}
              autoCapitalize="none"
              autoCorrect={false}
              data-testid="delete-confirm-input"
            />
            <TouchableOpacity
              style={[styles.deleteBtn, (deleteConfirm.trim() !== community?.name || isDeleting) && styles.deleteBtnDisabled]}
              onPress={handleDelete}
              disabled={deleteConfirm.trim() !== community?.name || isDeleting}
              data-testid="delete-community-btn"
            >
              {isDeleting ? <ActivityIndicator color={colors.onButton} /> : <Text style={styles.deleteBtnText}>{t('community.edit.deleteCommunity2')}</Text>}
            </TouchableOpacity>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  dangerZone: { marginTop: 36, padding: 18, borderRadius: 28, backgroundColor: colors.card },
  dangerTitle: { fontSize: 17, fontWeight: '600', color: colors.destructive, marginBottom: 6 },
  dangerText: { fontSize: 15, color: colors.secondary, marginBottom: 12, lineHeight: 20 },
  deleteBtn: { marginTop: 12, backgroundColor: colors.destructive, borderRadius: 26, height: 52, alignItems: 'center', justifyContent: 'center' },
  deleteBtnDisabled: { opacity: 0.35 },
  deleteBtnText: { color: colors.onButton, fontSize: 17, fontWeight: '600' },
  container: { flex: 1, backgroundColor: colors.bg },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  header: {
    flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 12,
    backgroundColor: colors.surface, borderBottomWidth: 1, borderBottomColor: colors.border,
  },
  backButton: { padding: 4 },
  headerTitle: { flex: 1, fontSize: 17, color: colors.text, textAlign: 'center', fontWeight: '600' },
  scroll: { paddingHorizontal: 16, paddingTop: 4, paddingBottom: 120 },

  inviteCard: { backgroundColor: colors.card, borderRadius: 28, padding: 18, marginBottom: 12 },
  inviteLabel: { fontSize: 15, lineHeight: 20, color: colors.secondary, fontWeight: '600' },
  inviteUrl: { fontSize: 20, lineHeight: 25, color: colors.label, marginTop: 4, fontWeight: '700' },
  codeRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 12, paddingHorizontal: 14, minHeight: 48, backgroundColor: colors.fill, borderRadius: 24 },
  codeLabel: { flex: 1, fontSize: 15, color: colors.secondary, fontWeight: '600' },
  codeValue: { fontSize: 17, color: colors.label, fontWeight: '700', letterSpacing: 3 },
  tiles: { flexDirection: 'row', gap: 10, marginTop: 14 },
  tile: { flex: 1, alignItems: 'center', gap: 6, paddingVertical: 14, borderRadius: 22, backgroundColor: colors.tint },
  tileText: { fontSize: 13, color: colors.accentText, fontWeight: '600' },
  insightsRow: {
    flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 22,
    backgroundColor: colors.surface, marginBottom: 8,
  },
  insightsIcon: { width: 44, height: 44, borderRadius: 14, backgroundColor: colors.label, alignItems: 'center', justifyContent: 'center' },
  insightsTitle: { fontSize: 17, color: colors.text, fontWeight: '700' },
  insightsMeta: { fontSize: 13, color: colors.textSecondary, marginTop: 2 },
  linkCard: {
    backgroundColor: colors.surface, borderRadius: radius.lg, padding: 14, marginBottom: 12,
  },
  linkLabel: { fontSize: 13, color: colors.secondary, fontWeight: '600', letterSpacing: 0.4 },
  linkValue: { fontSize: 15, color: colors.text, marginTop: 4, fontWeight: '600' },
  actionsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12 },
  actionBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 6,
    borderWidth: 1.5, borderColor: colors.coral, borderRadius: radius.md, paddingVertical: 8, paddingHorizontal: 12,
  },
  actionBtnText: { color: colors.accentText, fontSize: 13, fontWeight: '600' },
  qrWrap: { alignItems: 'center', marginTop: 16, gap: 10, padding: 10, backgroundColor: colors.card, borderRadius: radius.md },
  qrShareBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: colors.button, paddingVertical: 10, paddingHorizontal: 16, borderRadius: radius.md },
  qrShareBtnText: { color: colors.onButton, fontSize: 13, fontWeight: '600' },

  label: { fontSize: 15, lineHeight: 20, color: colors.label, fontWeight: '600', marginTop: 22, marginBottom: 8, marginLeft: 4 },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 16, backgroundColor: colors.card, borderRadius: 22, paddingHorizontal: 18, paddingVertical: 12 },
  switchTitle: { fontSize: 16, fontWeight: '600', color: colors.label },
  hint: { fontSize: 13, lineHeight: 18, color: colors.secondary, marginTop: 6, marginLeft: 4 },
  input: { backgroundColor: colors.card, borderRadius: 22, paddingHorizontal: 18, paddingVertical: 14, minHeight: 52, fontSize: 17, color: colors.label },
  textarea: { minHeight: 96, textAlignVertical: 'top', borderRadius: 22 },
  slugRow: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: colors.card, borderRadius: 22, paddingHorizontal: 18, minHeight: 52 },
  slugPrefix: { fontSize: 17, color: colors.secondary },
  slugInput: { flex: 1, fontSize: 17, color: colors.label, paddingVertical: 14 },
  visOption: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 18, paddingVertical: 14, marginTop: 8, borderRadius: 22, backgroundColor: colors.card, minHeight: 52 },
  visOptionActive: { backgroundColor: colors.tint },
  visTitle: { fontSize: 17, lineHeight: 22, color: colors.label, fontWeight: '600' },
  visTitleActive: { color: colors.accentText },
  visDesc: { fontSize: 13, lineHeight: 18, color: colors.secondary, marginTop: 2 },
  radioOuter: { width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: colors.secondary, alignItems: 'center', justifyContent: 'center' },
  radioOuterActive: { borderColor: colors.coral },
  radioInner: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.coral },
  submitBtn: { marginTop: 26, backgroundColor: colors.button, borderRadius: 26, height: 52, alignItems: 'center', justifyContent: 'center' },
  submitBtnDisabled: { opacity: 0.4 },
  submitBtnText: { color: colors.onButton, fontSize: 17, fontWeight: '600' },
});
