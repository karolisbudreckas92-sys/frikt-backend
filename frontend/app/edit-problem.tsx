import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
  ActivityIndicator,
  Alert,
  Switch,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { colors, radius, fonts} from '@/src/theme/colors';
import { showToast } from '@/src/services/toast';
import { api } from '@/src/services/api';
import { useAuth } from '@/src/context/AuthContext';
import Toast from 'react-native-root-toast';
import ScreenHeader from '@/src/components/ui/ScreenHeader';
import { GlassTextButton } from '@/src/components/ui/Glass';
import { useTranslation } from 'react-i18next';
import { categoryName } from '@/src/components/ui/CategoryChip';

const CATEGORIES = [
  { id: 'money' }, { id: 'work' }, { id: 'health' }, { id: 'home' }, { id: 'tech' },
  { id: 'school' }, { id: 'relationships' }, { id: 'travel' }, { id: 'services' }, { id: 'other' },
];

const FREQUENCY_OPTIONS = [
  { value: 'daily', labelKey: 'frequency.daily' },
  { value: 'weekly', labelKey: 'frequency.weekly' },
  { value: 'monthly', labelKey: 'frequency.monthly' },
  { value: 'rare', labelKey: 'frequency.rareShort' },
] as const;

const SEVERITY_LEVELS = [1, 2, 3, 4, 5];

export default function EditProblem() {
  const { t } = useTranslation();
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { user, isAdmin } = useAuth();
  
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [problem, setProblem] = useState<any>(null);
  
  // Form fields
  const [title, setTitle] = useState('');
  const [categoryId, setCategoryId] = useState('other');
  const [frequency, setFrequency] = useState<string | null>(null);
  const [painLevel, setPainLevel] = useState<number | null>(null);
  
  // Optional details (always shown in edit mode)
  const [whenHappens, setWhenHappens] = useState('');
  const [whoAffected, setWhoAffected] = useState('');
  const [whatTried, setWhatTried] = useState('');
  
  // Local toggle
  const [isLocal, setIsLocal] = useState(false);
  const [myCommunity, setMyCommunity] = useState<any>(null);

  useEffect(() => {
    loadProblem();
    loadMyCommunity();
  }, [id]);

  const loadMyCommunity = async () => {
    try {
      const data = await api.getMyCommunity();
      setMyCommunity(data);
    } catch (e) {}
  };

  const loadProblem = async () => {
    if (!id) return;
    
    try {
      const data = await api.getProblem(id);
      setProblem(data);
      setTitle(data.title || '');
      setCategoryId(data.category_id || 'other');
      setFrequency(data.frequency || null);
      setPainLevel(data.pain_level || null);
      setWhenHappens(data.when_happens || '');
      setWhoAffected(data.who_affected || '');
      setWhatTried(data.what_tried || '');
      setIsLocal(data.is_local || false);
      
      // Show details section if any context is filled
      // (no longer needed - always visible in edit mode)
    } catch (error) {
      console.error('Error loading problem:', error);
      showToast(t('post.edit.failedToLoadProblem'), true);
      router.back();
    } finally {
      setIsLoading(false);
    }
  };


  const isValid = title.trim().length >= 10;

  const handleSave = async () => {
    if (!isValid) return;
    
    if (isLocal && !myCommunity && !isAdmin) {
      showToast(t('post.edit.joinACommunityFirstTo'), true);
      return;
    }
    
    setIsSaving(true);
    try {
      await api.updateProblem(id!, {
        title: title.trim(),
        category_id: categoryId,
        frequency: frequency,
        pain_level: painLevel,
        when_happens: whenHappens.trim() || null,
        who_affected: whoAffected.trim() || null,
        what_tried: whatTried.trim() || null,
        is_local: isLocal,
        community_id: isLocal && myCommunity ? myCommunity.id : null,
      });
      
      showToast(t('post.edit.friktUpdated'));
      router.back();
    } catch (error: any) {
      console.error('Error updating:', error);
      showToast(t('post.edit.failedToUpdateTryAgain'), true);
    } finally {
      setIsSaving(false);
    }
  };

  // Check if user can delete (owner or admin)
  const canDelete = problem && user && (user.id === problem.user_id || isAdmin);

  const handleDelete = () => {
    Alert.alert(
      t('post.edit.deleteThisFrikt'),
      t('post.edit.thisCantBeUndone'),
      [
        { text: t('common.cancel'), style: 'cancel' },
        {
          text: t('common.delete'),
          style: 'destructive',
          onPress: async () => {
            setIsDeleting(true);
            try {
              await api.deleteProblem(id!);
              showToast(t('post.edit.friktDeleted'));
              router.replace('/(tabs)/home');
            } catch (error: any) {
              console.error('Error deleting:', error);
              showToast(t('post.edit.failedToDeleteTryAgain'), true);
            } finally {
              setIsDeleting(false);
            }
          },
        },
      ]
    );
  };

  if (isLoading) {
    return (
      <SafeAreaView style={styles.container} edges={['top']}>
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color={colors.coral} />
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <KeyboardAvoidingView 
        style={styles.keyboardView}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <ScreenHeader
          title={t('post.edit.editFrikt')}
          close
          right={
            <GlassTextButton
              title={isSaving ? t('post.edit.saving') : t('common.save')}
              primary
              onPress={handleSave}
              disabled={!isValid || isSaving}
              testID="edit-save"
            />
          }
        />

        <ScrollView style={styles.content} keyboardShouldPersistTaps="handled">
          {/* Main Text */}
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>{t('post.edit.frikt')}</Text>
            <TextInput
              style={styles.mainInput}
              value={title}
              onChangeText={setTitle}
              placeholder={t('post.edit.whatsTheProblem')}
              placeholderTextColor={colors.secondary}
              multiline
              maxLength={500}
            />
            <Text style={styles.charCount}>
              {title.length < 10 
                ? `${10 - title.length} more characters needed` 
                : `${title.length}/500`
              }
            </Text>
          </View>

          {/* Category */}
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>{t('post.edit.category')}</Text>
            <View style={styles.chipGrid}>
              {CATEGORIES.map((cat) => (
                <TouchableOpacity
                  key={cat.id}
                  style={[styles.chip, categoryId === cat.id && styles.chipActive]}
                  onPress={() => setCategoryId(cat.id)}
                >
                  <Text style={[styles.chipText, categoryId === cat.id && styles.chipTextActive]}>
                    {categoryName(cat.id)}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>

          {/* Frequency */}
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>{t('post.edit.howOftenOptional')}</Text>
            <View style={styles.chipRow}>
              {FREQUENCY_OPTIONS.map((opt) => (
                <TouchableOpacity
                  key={opt.value}
                  style={[styles.chip, frequency === opt.value && styles.chipActive]}
                  onPress={() => setFrequency(frequency === opt.value ? null : opt.value)}
                >
                  <Text style={[styles.chipText, frequency === opt.value && styles.chipTextActive]}>
                    {t(opt.labelKey)}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>

          {/* Severity */}
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>{t('post.edit.howMuchItBugsYou')}</Text>
            <View style={styles.severityRow}>
              {SEVERITY_LEVELS.map((level) => (
                <TouchableOpacity
                  key={level}
                  style={[styles.severityChip, painLevel === level && styles.severityChipActive]}
                  onPress={() => setPainLevel(painLevel === level ? null : level)}
                >
                  <Text style={[styles.severityText, painLevel === level && styles.severityTextActive]}>
                    {level}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
            <View style={styles.severityLabels}>
              <Text style={styles.severityLabel}>{t('post.edit.mild')}</Text>
              <Text style={styles.severityLabel}>{t('post.edit.severe')}</Text>
            </View>
          </View>

          {/* Local Toggle */}
          {(myCommunity || isAdmin) && (
            <View style={styles.section} data-testid="local-toggle-section">
              <Text style={styles.sectionTitle}>{t('post.edit.visibility')}</Text>
              <View style={styles.localToggleRow}>
                <View style={styles.localToggleInfo}>
                  <Ionicons name="location" size={20} color={isLocal ? colors.coral : colors.secondary} />
                  <View style={styles.localToggleText}>
                    <Text style={styles.localToggleLabel}>
                      {isLocal ? t('post.edit.local') : t('post.edit.global')}
                    </Text>
                    <Text style={styles.localToggleHint}>
                      {isLocal 
                        ? (isAdmin && problem?.user_id !== user?.id
                            ? t('post.edit.willAppearInTheCreators')
                            : t('post.edit.visibleIn', { name: myCommunity?.name || t('post.edit.yourCommunity') }))
                        : t('post.edit.visibleToEveryone')}
                    </Text>
                  </View>
                </View>
                <Switch
                  value={isLocal}
                  onValueChange={setIsLocal}
                  trackColor={{ false: colors.border, true: colors.button }}
                  thumbColor="#fff"
                  data-testid="local-toggle-switch"
                />
              </View>
            </View>
          )}

          {/* Details Section - Always visible in edit mode */}
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>{t('post.edit.detailsOptional')}</Text>
            <Text style={styles.detailHint}>{t('post.edit.helpsOthersRelateFaster')}</Text>

            <View style={styles.detailField}>
              <Text style={styles.detailLabel}>{t('post.edit.whenDoesThisHappen')}</Text>
              <TextInput
                style={styles.detailInput}
                value={whenHappens}
                onChangeText={setWhenHappens}
                placeholder={t('post.edit.describeTheSituation')}
                placeholderTextColor={colors.secondary}
                multiline
                maxLength={500}
              />
            </View>

            <View style={styles.detailField}>
              <Text style={styles.detailLabel}>{t('post.edit.whoDoesItAffect')}</Text>
              <TextInput
                style={styles.detailInput}
                value={whoAffected}
                onChangeText={setWhoAffected}
                placeholder={t('post.edit.whoElseExperiencesThis')}
                placeholderTextColor={colors.secondary}
                multiline
                maxLength={500}
              />
            </View>

            <View style={styles.detailField}>
              <Text style={styles.detailLabel}>{t('post.edit.whatHaveYouTried')}</Text>
              <TextInput
                style={styles.detailInput}
                value={whatTried}
                onChangeText={setWhatTried}
                placeholder={t('post.edit.anySolutionsYouveAttempted')}
                placeholderTextColor={colors.secondary}
                multiline
                maxLength={500}
              />
            </View>
          </View>

          {/* Delete Button - Only show if owner or admin */}
          {canDelete && (
            <TouchableOpacity 
              style={styles.deleteButton} 
              onPress={handleDelete}
              disabled={isDeleting}
            >
              {isDeleting ? (
                <ActivityIndicator size="small" color={colors.error} />
              ) : (
                <>
                  <Ionicons name="trash-outline" size={20} color={colors.error} />
                  <Text style={styles.deleteButtonText}>{t('post.edit.deleteThisFrikt2')}</Text>
                </>
              )}
            </TouchableOpacity>
          )}

          <View style={styles.bottomPadding} />
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg },
  keyboardView: {
    flex: 1,
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    backgroundColor: colors.surface,
  },
  headerButton: {
    minWidth: 60,
  },
  headerButtonDisabled: {
    opacity: 0.5,
  },
  headerTitle: {
    fontSize: 17,
    fontWeight: '600',
    color: colors.text,
  },
  cancelText: {
    fontSize: 17,
    color: colors.textSecondary,
  },
  saveText: {
    fontSize: 17,
    fontWeight: '600',
    color: colors.accentText,
    textAlign: 'right',
  },
  saveTextDisabled: {
    color: colors.secondary,
  },
  content: { flex: 1, paddingHorizontal: 16 },
  section: { marginTop: 22 },
  sectionTitle: { fontSize: 15, lineHeight: 20, fontWeight: '600', color: colors.label, marginBottom: 8, marginLeft: 4 },
  mainInput: { backgroundColor: colors.card, borderRadius: 28, paddingHorizontal: 18, paddingTop: 16, paddingBottom: 16, minHeight: 110, fontSize: 20, lineHeight: 26, fontWeight: '600', color: colors.label, textAlignVertical: 'top' },
  charCount: { fontSize: 13, color: colors.secondary, textAlign: 'right', marginTop: 6, marginRight: 4 },
  chipGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { minHeight: 40, paddingHorizontal: 16, borderRadius: 20, backgroundColor: colors.fill, justifyContent: 'center' },
  chipActive: { backgroundColor: colors.tint },
  chipText: { fontSize: 15, fontWeight: '600', color: colors.label },
  chipTextActive: { color: colors.accentText },
  severityRow: { flexDirection: 'row', gap: 8 },
  severityChip: { flex: 1, height: 44, borderRadius: 22, backgroundColor: colors.fill, alignItems: 'center', justifyContent: 'center' },
  severityChipActive: { backgroundColor: colors.button },
  severityText: { fontSize: 17, fontWeight: '600', color: colors.label },
  severityTextActive: { color: colors.onButton },
  severityLabels: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 8,
  },
  severityLabel: { fontSize: 13, color: colors.secondary },
  detailHint: { fontSize: 13, lineHeight: 18, color: colors.secondary, marginTop: -4, marginBottom: 10, marginLeft: 4 },
  localToggleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: colors.card, borderRadius: 28, paddingHorizontal: 18, paddingVertical: 14, gap: 12 },
  localToggleInfo: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    flex: 1,
  },
  localToggleText: {
    flex: 1,
  },
  localToggleLabel: {
    fontSize: 15,
    fontWeight: '600',
    color: colors.text,
  },
  localToggleHint: {
    fontSize: 13,
    color: colors.secondary,
    marginTop: 2,
  },
  detailField: { marginBottom: 14 },
  detailLabel: { fontSize: 15, lineHeight: 20, color: colors.label, marginBottom: 6, marginLeft: 4 },
  detailInput: { backgroundColor: colors.card, borderRadius: 22, paddingHorizontal: 18, paddingVertical: 14, minHeight: 52, fontSize: 17, color: colors.label },
  deleteButton: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, backgroundColor: colors.card, borderRadius: 26, height: 52, marginTop: 26 },
  deleteButtonText: { fontSize: 17, fontWeight: '600', color: colors.destructive },
  bottomPadding: {
    height: 40,
  },
});
