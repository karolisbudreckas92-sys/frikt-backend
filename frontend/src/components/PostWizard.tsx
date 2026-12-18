import React, { useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { colors } from '../theme/colors';
import { api } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { showToast } from '../services/toast';
import { successHaptic, tapHaptic } from '../services/haptics';
import { GlassButton, GlassTextButton } from './ui/Glass';
import { Group, Row, SectionHeader } from './ui/GroupedList';
import SegmentedControl from './ui/SegmentedControl';
import CategoryChip, { categoryName } from './ui/CategoryChip';
import { useTranslation } from 'react-i18next';

/**
 * The New Frikt sheet: one screen. Write one sentence and Post; everything else
 * (category, where it goes, details, how often, how much) is optional.
 */
interface PostWizardProps {
  onComplete: (problemId?: string, newlyAwardedBadges?: any[]) => void;
  onCancel: () => void;
  initialCommunityId?: string;
  initialCommunityName?: string;
  /** Starts the sentence with this text (e.g. an example picked on the "first Frikts" step) */
  initialText?: string;
  /** Opened from "Post in This Theme" */
  fromTheme?: boolean;
  /** Lets the screen ask before discarding typed text */
  onDirtyChange?: (dirty: boolean) => void;
}

const MAX_LEN = 200; // the server's limit
const MIN_LEN = 10;

const CATEGORIES = ['money', 'work', 'health', 'home', 'tech', 'school', 'relationships', 'travel', 'services'];

const FREQUENCY_OPTIONS = [
  { value: 'daily', labelKey: 'frequency.daily' },
  { value: 'weekly', labelKey: 'frequency.weekly' },
  { value: 'monthly', labelKey: 'frequency.monthly' },
  { value: 'rare', labelKey: 'frequency.rare' },
] as const;

const PAIN_LABEL_KEYS = {
  1: 'post.wizard.pain1',
  2: 'post.wizard.pain2',
  3: 'post.wizard.pain3',
  4: 'post.wizard.pain4',
  5: 'post.wizard.pain5',
} as const;

const STARTER_KEYS = ['post.wizard.starterIHate', 'post.wizard.starterWhyIsItSoHard', 'post.wizard.starterEveryTime'] as const;

type Mission = { id: string; theme: string; prompt: string; category_id?: string; date: string; posted_today: number };

export default function PostWizard({
  onComplete,
  onCancel,
  initialCommunityId,
  initialCommunityName,
  initialText,
  fromTheme,
  onDirtyChange,
}: PostWizardProps) {
  const { t } = useTranslation();
  const { user } = useAuth();
  // The name other people see on this frikt (the profile nickname)
  const publicName = user?.displayName || user?.name || t('post.wizard.yourProfileName');
  // "Anonymous" only while the public name is still the generated nickname
  const nameIsGenerated = !!user?.generated_name && user?.displayName === user?.generated_name;

  const [mission, setMission] = useState<Mission | null>(null);
  const [text, setText] = useState((initialText || '').slice(0, MAX_LEN));
  const [categoryId, setCategoryId] = useState<string>('other');
  const [frequency, setFrequency] = useState<string>('');
  const [pain, setPain] = useState<number | null>(null);
  const [whenHappens, setWhenHappens] = useState('');
  const [whoAffected, setWhoAffected] = useState('');
  const [whatTried, setWhatTried] = useState('');
  const [open, setOpen] = useState<'category' | 'postTo' | 'details' | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [myCommunities, setMyCommunities] = useState<any[]>([]);
  const [communityId, setCommunityId] = useState<string | null>(initialCommunityId || null);
  const inputRef = useRef<TextInput>(null);

  useEffect(() => {
    api.getMission()
      .then((m) => {
        setMission(m);
        // "Post in This Theme": start in the theme's category
        if (fromTheme && m?.category_id) setCategoryId(m.category_id);
      })
      .catch(() => {});
    api.getCommunitiesMine()
      .then((list: any[]) => setMyCommunities(Array.isArray(list) ? list : []))
      .catch(() => setMyCommunities([]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const trimmed = text.trim();
  const valid = trimmed.length >= MIN_LEN;
  const dirty = trimmed.length > 0 || !!(whenHappens || whoAffected || whatTried);
  useEffect(() => {
    onDirtyChange?.(dirty && !isSubmitting);
  }, [dirty, isSubmitting, onDirtyChange]);

  const community = communityId
    ? myCommunities.find((c: any) => c.id === communityId) || { id: communityId, name: initialCommunityName || t('frikt.card.community') }
    : null;
  const themeMode = !!fromTheme && !!mission && !community;
  const detailsCount = [whenHappens, whoAffected, whatTried].filter((v) => v.trim()).length;

  const toggle = (section: 'category' | 'postTo' | 'details') => {
    tapHaptic();
    setOpen((cur) => (cur === section ? null : section));
  };

  const handleSubmit = async () => {
    if (isSubmitting || !valid) return;
    setIsSubmitting(true);
    try {
      const payload: any = {
        title: trimmed,
        // Community frikts keep their category too (it feeds the owner's insights)
        category_id: categoryId,
        frequency: frequency || null,
        pain_level: pain || null,
        is_local: !!community,
        when_happens: whenHappens.trim() || null,
        who_affected: whoAffected.trim() || null,
        what_tried: whatTried.trim() || null,
      };
      if (community) payload.community_id = community.id;
      if (themeMode && mission) {
        // Counts toward "N posted today" on the theme card
        payload.mission_id = mission.id;
        payload.mission_date = mission.date;
      }
      const result = await api.createProblem(payload);
      successHaptic();
      onDirtyChange?.(false);
      onComplete(result.id, result.newly_awarded_badges);
    } catch (error: any) {
      setIsSubmitting(false);
      if (error.response?.status === 429) {
        showToast(t('post.wizard.youvePostedALotToday'), true);
      } else if (!error.response) {
        showToast(t('post.wizard.couldntPostCheckYourConnection'), true);
      } else {
        showToast(error.response?.data?.detail || t('post.wizard.couldntPostTryAgain'), true);
      }
    }
  };

  const placeholder = themeMode && mission ? mission.prompt : t('post.wizard.whatsBotheringYou');

  return (
    <SafeAreaView style={styles.container} edges={['bottom']}>
      <View style={styles.grabber} />
      <View style={styles.header}>
        <GlassButton icon="close" label={t('common.close')} onPress={onCancel} testID="new-frikt-close" />
        <Text style={styles.headerTitle} accessibilityRole="header">{t('post.wizard.newFrikt')}</Text>
        <GlassTextButton title={t('post.wizard.post')} primary disabled={!valid || isSubmitting} onPress={handleSubmit} testID="post-now-btn" />
      </View>

      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
          {themeMode && mission ? (
            <Text style={styles.themeLabel}>{t('post.wizard.todaysTheme', { theme: mission.theme })}</Text>
          ) : null}

          <View style={styles.textCard}>
            <TextInput
              ref={inputRef}
              style={styles.textInput}
              placeholder={placeholder}
              placeholderTextColor={colors.secondary}
              value={text}
              onChangeText={(t) => setText(t.slice(0, MAX_LEN))}
              multiline
              maxLength={MAX_LEN}
              autoFocus
              accessibilityLabel={t('post.wizard.whatsBotheringYou')}
              testID="frikt-text-input"
            />
            <Text style={styles.counter}>
              {trimmed.length > 0 && !valid ? `${MIN_LEN - trimmed.length} more characters` : `${text.length}/${MAX_LEN}`}
            </Text>
          </View>
          <Text style={styles.helper}>
            {t('post.wizard.describeOneThing')}{' '}
            {!user
              ? t('post.wizard.youPostAnonymouslyWithAn')
              : nameIsGenerated
                ? t('post.wizard.youPostAnonymouslyAs', { name: publicName })
                : t('post.wizard.youllAppearAs', { name: publicName })}
          </Text>

          {!trimmed ? (
            <View style={styles.starters} testID="starters">
              {STARTER_KEYS.map((key) => (
                <TouchableOpacity
                  key={key}
                  style={styles.starter}
                  onPress={() => {
                    setText(t(key));
                    inputRef.current?.focus();
                  }}
                  accessibilityRole="button"
                  accessibilityLabel={t('post.wizard.startWith', { text: t(key).trim() })}
                >
                  <Text style={styles.starterText}>{t(key).trim()}…</Text>
                </TouchableOpacity>
              ))}
            </View>
          ) : null}

          <SectionHeader title={t('post.wizard.details')} style={styles.section} />
          <Group>
            <View>
              <Row
                title={t('post.wizard.category')}
                onPress={() => toggle('category')}
                right={categoryId !== 'other' ? <CategoryChip categoryId={categoryId} /> : <Text style={styles.optional}>{t('post.wizard.optional')}</Text>}
                testID="row-category"
              />
              {open === 'category' ? (
                <View style={styles.chips} testID="category-picker">
                  {CATEGORIES.map((id) => {
                    const on = categoryId === id;
                    return (
                      <TouchableOpacity
                        key={id}
                        onPress={() => {
                          tapHaptic();
                          setCategoryId(on ? 'other' : id);
                          setOpen(null);
                        }}
                        style={[styles.choice, on && styles.choiceOn]}
                        accessibilityRole="button"
                        accessibilityState={{ selected: on }}
                        hitSlop={4}
                        testID={`category-${id}`}
                      >
                        <Text style={[styles.choiceText, on && styles.choiceTextOn]}>{categoryName(id)}</Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              ) : null}
            </View>
            <View>
              <Row title={t('post.wizard.postTo')} value={community ? community.name : t('post.wizard.everyone')} onPress={() => toggle('postTo')} testID="posting-to" />
              {open === 'postTo' ? (
                <View style={styles.list} testID="posting-to-list">
                  {[{ id: null, name: t('post.wizard.everyone') }, ...myCommunities].map((c: any) => {
                    const on = (c.id || null) === (communityId || null);
                    return (
                      <TouchableOpacity
                        key={c.id || 'everyone'}
                        style={styles.listItem}
                        onPress={() => {
                          tapHaptic();
                          setCommunityId(c.id || null);
                          setOpen(null);
                        }}
                        accessibilityRole="button"
                        accessibilityState={{ selected: on }}
                        testID={`posting-to-${c.id || 'everywhere'}`}
                      >
                        <Ionicons name={c.id ? 'people-outline' : 'globe-outline'} size={20} color={colors.secondary} />
                        <Text style={styles.listText} numberOfLines={1}>{c.name}</Text>
                        {on ? <Ionicons name="checkmark" size={20} color={colors.coral} /> : null}
                      </TouchableOpacity>
                    );
                  })}
                </View>
              ) : null}
            </View>
            <View>
              <Row
                title={t('post.wizard.whenDoesItHappen')}
                value={detailsCount ? `${detailsCount} added` : t('post.wizard.optional')}
                onPress={() => toggle('details')}
                testID="row-details"
              />
              {open === 'details' ? (
                <View style={styles.details}>
                  {[
                    { label: t('post.wizard.whenDoesItHappen'), value: whenHappens, set: setWhenHappens, ph: t('post.wizard.phWhen') },
                    { label: t('post.wizard.whoElseDoesItAffect'), value: whoAffected, set: setWhoAffected, ph: t('post.wizard.phWho') },
                    { label: t('post.wizard.whatHaveYouTried'), value: whatTried, set: setWhatTried, ph: t('post.wizard.phTried') },
                  ].map((f) => (
                    <View key={f.label} style={{ marginBottom: 12 }}>
                      <Text style={styles.fieldLabel}>{f.label}</Text>
                      <TextInput
                        style={styles.field}
                        value={f.value}
                        onChangeText={f.set}
                        placeholder={f.ph}
                        placeholderTextColor={colors.secondary}
                        multiline
                        maxLength={2000}
                        accessibilityLabel={f.label}
                      />
                    </View>
                  ))}
                </View>
              ) : null}
            </View>
          </Group>

          <SectionHeader title={t('post.wizard.howOften')} style={styles.section} />
          <SegmentedControl
            options={FREQUENCY_OPTIONS.map((o) => ({ value: o.value, label: t(o.labelKey) }))}
            value={frequency}
            onChange={setFrequency}
            allowDeselect
            style={{ marginHorizontal: 16 }}
            testIDPrefix="frequency"
          />

          <SectionHeader title={t('post.wizard.howMuchDoesItBug')} style={styles.section} />
          <View style={styles.painCard}>
            <View style={styles.painRow}>
              {[1, 2, 3, 4, 5].map((n) => {
                const on = pain === n;
                return (
                  <TouchableOpacity
                    key={n}
                    style={[styles.painBtn, on && styles.painBtnOn]}
                    onPress={() => {
                      tapHaptic();
                      setPain(on ? null : n);
                    }}
                    accessibilityRole="button"
                    accessibilityLabel={`${n}, ${t(PAIN_LABEL_KEYS[n as 1 | 2 | 3 | 4 | 5])}`}
                    accessibilityState={{ selected: on }}
                    testID={`pain-${n}`}
                  >
                    <Text style={[styles.painNum, on && styles.painNumOn]}>{n}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
            <View style={styles.painLabels}>
              <Text style={styles.painEnd}>{t(PAIN_LABEL_KEYS[1])}</Text>
              <Text style={styles.painSelected}>{pain ? `${pain} · ${t(PAIN_LABEL_KEYS[pain as 1 | 2 | 3 | 4 | 5])}` : ''}</Text>
              <Text style={[styles.painEnd, { textAlign: 'right' }]}>{t(PAIN_LABEL_KEYS[5])}</Text>
            </View>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg },
  grabber: { alignSelf: 'center', width: 36, height: 5, borderRadius: 3, backgroundColor: colors.separator, marginTop: 8 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 10 },
  headerTitle: { fontSize: 17, lineHeight: 22, fontWeight: '600', color: colors.label },
  scroll: { paddingBottom: 48 },
  themeLabel: { fontSize: 13, lineHeight: 18, fontWeight: '600', color: colors.accentText, marginHorizontal: 20, marginBottom: 8 },
  textCard: { backgroundColor: colors.card, borderRadius: 28, marginHorizontal: 16, padding: 20, minHeight: 150 },
  textInput: { fontSize: 22, lineHeight: 28, fontWeight: '600', color: colors.label, minHeight: 84, textAlignVertical: 'top', padding: 0 },
  counter: { alignSelf: 'flex-end', fontSize: 13, lineHeight: 18, color: colors.secondary, marginTop: 8 },
  helper: { fontSize: 13, lineHeight: 18, color: colors.secondary, marginHorizontal: 20, marginTop: 10 },
  starters: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginHorizontal: 16, marginTop: 14 },
  starter: { minHeight: 44, paddingHorizontal: 16, borderRadius: 22, backgroundColor: colors.fill, justifyContent: 'center' },
  starterText: { fontSize: 15, color: colors.label },
  section: { marginTop: 24 },
  optional: { fontSize: 17, color: colors.secondary },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingHorizontal: 16, paddingBottom: 14 },
  choice: { minHeight: 36, paddingHorizontal: 14, borderRadius: 18, backgroundColor: colors.fill, justifyContent: 'center' },
  choiceOn: { backgroundColor: colors.button },
  choiceText: { fontSize: 15, color: colors.label },
  choiceTextOn: { color: colors.onButton, fontWeight: '600' },
  list: { paddingBottom: 6 },
  listItem: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 20 },
  listText: { flex: 1, fontSize: 17, color: colors.label },
  details: { paddingHorizontal: 16, paddingBottom: 6 },
  fieldLabel: { fontSize: 13, lineHeight: 18, fontWeight: '600', color: colors.secondary, marginBottom: 6, marginLeft: 4 },
  field: { minHeight: 48, borderRadius: 16, backgroundColor: colors.fill, paddingHorizontal: 14, paddingVertical: 12, fontSize: 17, color: colors.label },
  painCard: { backgroundColor: colors.card, borderRadius: 28, marginHorizontal: 16, padding: 18 },
  painRow: { flexDirection: 'row', gap: 8 },
  painBtn: { flex: 1, height: 44, borderRadius: 22, backgroundColor: colors.fill, alignItems: 'center', justifyContent: 'center' },
  painBtnOn: { backgroundColor: colors.button },
  painNum: { fontSize: 17, fontWeight: '600', color: colors.label },
  painNumOn: { color: colors.onButton },
  painLabels: { flexDirection: 'row', alignItems: 'center', marginTop: 12 },
  painEnd: { flex: 1, fontSize: 13, lineHeight: 18, color: colors.secondary },
  painSelected: { flex: 1, fontSize: 15, fontWeight: '700', color: colors.label, textAlign: 'center' },
});
