import React, { useState, useEffect, useCallback } from 'react';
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
  Switch,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { colors, fonts, radius } from '@/src/theme/colors';
import { showToast } from '@/src/services/toast';
import { api } from '@/src/services/api';
import Toast from 'react-native-root-toast';
import ScreenHeader from '@/src/components/ui/ScreenHeader';
import { useTranslation } from 'react-i18next';
import SegmentedControl from '@/src/components/ui/SegmentedControl';
import { LANGUAGE_NAMES, SUPPORTED_LANGUAGES, useLanguage, type Language } from '@/src/i18n';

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

export default function CommunityCreate() {
  const { t } = useTranslation();
  const router = useRouter();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [slug, setSlug] = useState('');
  const [slugTouched, setSlugTouched] = useState(false);
  const [slugStatus, setSlugStatus] = useState<{ checking: boolean; available: boolean | null; reason?: string }>({ checking: false, available: null });
  // Only people with the link can open it, until the owner chooses to list it in Explore
  const [visibility, setVisibility] = useState<Visibility>('unlisted');
  const [readMode, setReadMode] = useState<ReadMode>('everyone');
  const [showAdvanced, setShowAdvanced] = useState(false);
  const { language: appLanguage } = useLanguage();
  const [communityLanguage, setCommunityLanguage] = useState<Language>(appLanguage);
  const [accessCode, setAccessCode] = useState('');
  const [listed, setListed] = useState(true);
  const [showOwner, setShowOwner] = useState(false);
  const [creatorLabel, setCreatorLabel] = useState('');
  const [ownerEmail, setOwnerEmail] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Auto-derive slug from name until user edits slug
  useEffect(() => {
    if (!slugTouched) setSlug(normalizeSlug(name));
  }, [name, slugTouched]);

  // Debounced slug availability check
  useEffect(() => {
    const s = normalizeSlug(slug);
    // Only check a link the user typed; the generated one is made unique by the server
    if (!slugTouched || !s || s.length < 3) {
      setSlugStatus({ checking: false, available: null });
      return;
    }
    setSlugStatus((cur) => ({ ...cur, checking: true }));
    const timer = setTimeout(async () => {
      try {
        const res = await api.checkCommunitySlugAvailable(s);
        setSlugStatus({ checking: false, available: !!res.available, reason: res.reason });
      } catch (e) {
        setSlugStatus({ checking: false, available: null });
      }
    }, 400);
    return () => clearTimeout(timer);
  }, [slug, slugTouched]);

  // The link is optional: if the user didn't edit it, the server generates a unique one
  const canSubmit =
    name.trim().length >= 3 &&
    name.trim().length <= 60 &&
    (!showOwner || creatorLabel.trim().length >= 2) &&
    (!slugTouched || (slug.length >= 3 && slugStatus.available === true)) &&
    !isSubmitting;

  const handleSubmit = async () => {
    if (!canSubmit) return;
    setIsSubmitting(true);
    try {
      const payload: any = {
        name: name.trim(),
        description: description.trim() || undefined,
        visibility,
        read_mode: readMode,
        language: communityLanguage,
        listed: visibility === 'private' ? listed : false,
        show_owner: showOwner,
        creator_label: showOwner ? creatorLabel.trim() : undefined,
      };
      if (slugTouched) payload.slug = normalizeSlug(slug);
      if (visibility === 'private' && accessCode.trim()) {
        payload.access_code = accessCode.trim();
      }
      if (ownerEmail.trim()) payload.owner_email = ownerEmail.trim();

      const result = await api.createCommunityV2(payload);
      // Straight to the "ready to share" screen (link + QR)
      router.replace(`/community-ready/${result.id}`);
    } catch (err: any) {
      showToast(errorText(err, t('community.create.couldntCreate')), true);
    } finally {
      setIsSubmitting(false);
    }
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

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <ScreenHeader title={t('community.create.createCommunity')} close />

      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
          <Text style={styles.bigLabel}>{t('community.create.whatsYourCommunityCalled')}</Text>
          <TextInput
            style={[styles.input, styles.bigInput]}
            value={name}
            onChangeText={setName}
            placeholder={t('community.create.eGBondiGymMembers')}
            placeholderTextColor={colors.secondary}
            maxLength={60}
            autoFocus
            returnKeyType="done"
            onSubmitEditing={handleSubmit}
            data-testid="name-input"
          />
          {name.trim().length > 0 && (
            <Text style={styles.linkPreview} numberOfLines={1}>
              frikt.com/<Text style={styles.linkPreviewSlug}>{(slugTouched ? slug : normalizeSlug(name)) || t('community.create.slugExample')}</Text>
            </Text>
          )}

          {/* Defaults in one line; tap to change them */}
          <TouchableOpacity style={styles.summaryRow} onPress={() => setShowAdvanced(!showAdvanced)} activeOpacity={0.7} data-testid="advanced-toggle">
            <Ionicons name={visibility === 'private' ? 'lock-closed-outline' : visibility === 'unlisted' ? 'link-outline' : 'globe-outline'} size={16} color={colors.textMuted} />
            <Text style={styles.summaryText} numberOfLines={1}>
              {visibility === 'public' ? t('community.create.public') : visibility === 'unlisted' ? t('community.create.onlyWithTheLink') : t('community.create.private')}
              {' · '}
              {readMode === 'owner' ? t('community.create.onlyYouReadTheFrikts') : t('community.create.everyoneReadsTheFrikts')}
            </Text>
            <Text style={styles.summaryAction}>{showAdvanced ? t('community.create.hideOptions') : t('community.create.advancedOptions')}</Text>
            <Ionicons name={showAdvanced ? 'chevron-up' : 'chevron-down'} size={16} color={CORAL} />
          </TouchableOpacity>

          {showAdvanced && (
            <View style={styles.advanced}>
              <Text style={styles.label}>{t('community.create.whoCanReadTheFrikts')}</Text>
              {renderReadModeOption('everyone', t('community.readMode.everyone'), t('community.readMode.everyoneDesc'))}
              {renderReadModeOption('owner', t('community.readMode.owner'), t('community.readMode.ownerDesc'))}

              <Text style={styles.label}>{t('community.create.whoCanOpenIt')}</Text>
              {renderVisibilityOption('unlisted', t('community.create.visUnlisted'), t('community.create.visUnlistedDesc'))}
              {renderVisibilityOption('public', t('community.create.public'), t('community.create.visPublicDesc'))}
              {renderVisibilityOption('private', t('community.create.private'), t('community.create.visPrivateDesc'))}

              {visibility === 'private' && (
                <>
                  <Text style={styles.label}>{t('community.create.accessCode')}</Text>
                  <TextInput
                    style={styles.input}
                    value={accessCode}
                    onChangeText={(t) => setAccessCode(t.toUpperCase().replace(/[^A-Z0-9_]/g, ''))}
                    placeholder={t('community.create.leaveEmptyToGenerateOne')}
                    placeholderTextColor={colors.secondary}
                    autoCapitalize="characters"
                    autoCorrect={false}
                    maxLength={32}
                    data-testid="access-code-input"
                  />
                  <Text style={styles.hint}>{t('community.create.632CharactersAZ')}</Text>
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

              <Text style={styles.label}>{t('community.languageField.label')}</Text>
              <SegmentedControl
                options={SUPPORTED_LANGUAGES.map((code) => ({ value: code, label: LANGUAGE_NAMES[code] }))}
                value={communityLanguage}
                onChange={(v) => v && setCommunityLanguage(v)}
                testIDPrefix="community-language"
              />
              <Text style={styles.hint}>{t('community.languageField.hint')}</Text>

              <Text style={styles.label}>{t('community.create.descriptionOptional')}</Text>
              <TextInput
                style={[styles.input, styles.textarea]}
                value={description}
                onChangeText={setDescription}
                placeholder={t('community.create.whatIsThisCommunityAbout')}
                placeholderTextColor={colors.secondary}
                maxLength={280}
                multiline
                data-testid="description-input"
              />
              <Text style={styles.hint}>{description.length}/280</Text>

              <Text style={styles.label}>{t('community.create.link')}</Text>
              <View style={styles.slugRow}>
                <Text style={styles.slugPrefix}>{t('community.create.friktCom')}</Text>
                <TextInput
                  style={styles.slugInput}
                  value={slugTouched ? slug : normalizeSlug(name)}
                  onChangeText={(t) => { setSlug(normalizeSlug(t)); setSlugTouched(true); }}
                  placeholder={t('community.create.slugExample')}
                  placeholderTextColor={colors.secondary}
                  autoCapitalize="none"
                  autoCorrect={false}
                  maxLength={40}
                  data-testid="slug-input"
                />
                {slugTouched && (slugStatus.checking ? (
                  <ActivityIndicator size="small" color={CORAL} />
                ) : slugStatus.available === true ? (
                  <Ionicons name="checkmark-circle" size={20} color={colors.green} accessibilityLabel={t('community.create.available')} />
                ) : slugStatus.available === false ? (
                  <Ionicons name="close-circle" size={20} color={colors.destructive} accessibilityLabel={t('community.create.notAvailable')} />
                ) : null)}
              </View>
              {slugTouched && slugStatus.available === false && slugStatus.reason ? (
                <Text style={[styles.hint, { color: colors.destructive }]}>{slugStatus.reason}</Text>
              ) : (
                <Text style={styles.hint}>
                  {slugTouched ? t('community.create.340CharactersLettersNumbers') : t('community.create.madeFromTheNameIf')}
                </Text>
              )}

              <Text style={styles.label}>{t('community.create.contactEmailOptional')}</Text>
              <TextInput
                style={styles.input}
                value={ownerEmail}
                onChangeText={setOwnerEmail}
                placeholder={t('community.create.defaultsToYourAccountEmail')}
                placeholderTextColor={colors.secondary}
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="email-address"
                data-testid="owner-email-input"
              />
            </View>
          )}

          <TouchableOpacity
            style={[styles.submitBtn, !canSubmit && styles.submitBtnDisabled]}
            onPress={handleSubmit}
            disabled={!canSubmit}
            data-testid="create-submit-btn"
          >
            {isSubmitting ? (
              <ActivityIndicator color={colors.onButton} />
            ) : (
              <Text style={styles.submitBtnText}>{t('community.create.createCommunity')}</Text>
            )}
          </TouchableOpacity>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg },
  header: {
    flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 12,
    backgroundColor: colors.surface, borderBottomWidth: 1, borderBottomColor: colors.border,
  },
  backButton: { padding: 4 },
  headerTitle: { flex: 1, fontSize: 17, color: colors.text, textAlign: 'center', fontWeight: '600' },
  scroll: { paddingHorizontal: 16, paddingTop: 8, paddingBottom: 120 },
  bigLabel: { fontSize: 28, lineHeight: 34, color: colors.label, fontWeight: '700', marginTop: 8, marginBottom: 14, marginLeft: 4 },
  bigInput: { fontSize: 17 },
  linkPreview: { fontSize: 13, lineHeight: 18, color: colors.secondary, marginTop: 8, marginLeft: 4 },
  linkPreviewSlug: { color: colors.label, fontWeight: '600' },
  summaryRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 18, minHeight: 44, paddingHorizontal: 4 },
  summaryText: { flex: 1, fontSize: 13, lineHeight: 18, color: colors.secondary },
  summaryAction: { fontSize: 15, color: colors.accentText, fontWeight: '600' },
  advanced: { marginTop: 4 },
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
