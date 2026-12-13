import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
  Switch,
  ActivityIndicator,
  Alert,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { colors, shadows, radius, fonts} from '../theme/colors';
import { api } from '../services/api';
import { useAuth } from '../context/AuthContext';
import Toast from 'react-native-root-toast';

interface PostWizardProps {
  onComplete: (problemId?: string, newlyAwardedBadges?: any[]) => void;
  onCancel: () => void;
  initialCommunityId?: string;
  initialCommunityName?: string;
}

const showToast = (message: string, isError: boolean = false) => {
  Toast.show(message, {
    duration: Toast.durations.SHORT,
    position: Toast.positions.BOTTOM,
    shadow: true,
    animation: true,
    hideOnPress: true,
    backgroundColor: isError ? colors.error : colors.accent,
    textColor: colors.white,
    containerStyle: {
      borderRadius: 8,
      paddingHorizontal: 20,
      paddingVertical: 12,
      marginBottom: 80,
    },
  });
};

const CATEGORIES = [
  { id: 'money', name: 'Money' },
  { id: 'work', name: 'Work' },
  { id: 'health', name: 'Health' },
  { id: 'home', name: 'Home' },
  { id: 'tech', name: 'Tech' },
  { id: 'school', name: 'School' },
  { id: 'relationships', name: 'Relationships' },
  { id: 'travel', name: 'Travel' },
  { id: 'services', name: 'Services' },
  { id: 'other', name: 'Other' },
];

const FREQUENCY_OPTIONS = [
  { value: 'daily', label: 'Daily' },
  { value: 'weekly', label: 'Weekly' },
  { value: 'monthly', label: 'Monthly' },
  { value: 'rare', label: 'Rare' },
];

const SEVERITY_LEVELS = [1, 2, 3, 4, 5];

export default function PostWizard({ onComplete, onCancel, initialCommunityId, initialCommunityName }: PostWizardProps) {
  const { user } = useAuth();
  // The name other people see on this frikt (the profile nickname)
  const publicName = user?.displayName || user?.name || 'your profile name';
  // "Anonymous" only while the public name is still the generated nickname
  const nameIsGenerated = !!user?.generated_name && user?.displayName === user?.generated_name;
  const [mission, setMission] = useState<{ theme?: string; prompt?: string } | null>(null);
  const [showPostingTo, setShowPostingTo] = useState(false);
  const [step, setStep] = useState(1);
  const [isSubmitting, setIsSubmitting] = useState(false);
  
  // Step 1 - Quick post
  const [problemText, setProblemText] = useState('');
  const [similarProblems, setSimilarProblems] = useState<any[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  
  // Step 2 - Optional tags
  const [categoryId, setCategoryId] = useState('other');
  const [frequency, setFrequency] = useState<string | null>(null);
  const [severity, setSeverity] = useState<number | null>(null);
  
  // Step 2 - Optional detail fields (collapsible)
  const [showDetails, setShowDetails] = useState(false);
  const [whenHappens, setWhenHappens] = useState('');
  const [whoAffected, setWhoAffected] = useState('');
  const [whatTried, setWhatTried] = useState('');
  
  // Local community toggle (now supports multiple communities)
  const [isLocal, setIsLocal] = useState<boolean>(!!initialCommunityId);
  const [myCommunities, setMyCommunities] = useState<any[]>([]);
  const [selectedCommunityId, setSelectedCommunityId] = useState<string | null>(initialCommunityId || null);
  const [showCommPicker, setShowCommPicker] = useState(false);

  useEffect(() => {
    api.getMission().then(setMission).catch(() => {});
  }, []);

  // Starters only fill an empty box; they never replace what the user wrote
  const useStarter = (text: string) => {
    if (!problemText.trim()) setProblemText(text);
  };

  useEffect(() => {
    api.getCommunitiesMine()
      .then((list: any[]) => {
        const arr = Array.isArray(list) ? list : [];
        setMyCommunities(arr);
        // If we were passed an initial id but have none yet, keep it. Otherwise, auto-select first.
        if (!selectedCommunityId && arr.length > 0 && isLocal) {
          setSelectedCommunityId(arr[0].id);
        }
      })
      .catch(() => setMyCommunities([]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const selectedCommunity = myCommunities.find((c: any) => c.id === selectedCommunityId) || (initialCommunityId ? { id: initialCommunityId, name: initialCommunityName || 'Community' } : null);

  // Duplicate detection (disabled — Similar Frikts UI removed)
  const searchSimilar = useCallback(async (_text: string) => {
    return;
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      if (problemText.length >= 10) {
        searchSimilar(problemText);
      }
    }, 500);
    return () => clearTimeout(timer);
  }, [problemText, searchSimilar]);

  const isStep1Valid = problemText.trim().length >= 10;

  const handleContinue = () => {
    if (isStep1Valid) {
      setStep(2);
    }
  };

  const handleSubmit = async () => {
    if (isSubmitting) return; // Prevent double submission

    // Validate community selection when posting local
    if (isLocal && !selectedCommunityId) {
      showToast('Pick a community first', true);
      return;
    }

    setIsSubmitting(true);
    try {
      const payload: any = {
        title: problemText.trim(),
        // Community frikts keep their category too (it feeds the owner's insights)
        category_id: categoryId,
        frequency: frequency || null,
        pain_level: severity || null,
        is_local: isLocal,
        when_happens: whenHappens.trim() || null,
        who_affected: whoAffected.trim() || null,
        what_tried: whatTried.trim() || null,
      };
      if (isLocal && selectedCommunityId) {
        payload.community_id = selectedCommunityId;
      }
      const result = await api.createProblem(payload);
      
      // Reset state before calling onComplete
      setIsSubmitting(false);
      setProblemText('');
      setCategoryId('other');
      setFrequency(null);
      setSeverity(null);
      setShowDetails(false);
      setWhenHappens('');
      setWhoAffected('');
      setWhatTried('');
      setStep(1);
      setSimilarProblems([]);
      
      // Show success toast
      showToast('Posted ✓');
      
      onComplete(result.id, result.newly_awarded_badges);
    } catch (error: any) {
      console.error('Post error:', error);
      setIsSubmitting(false);
      
      const message = error.response?.data?.detail || 'Something went wrong. Try again.';
      if (error.response?.status === 429) {
        showToast('Too many Frikts today. Try again tomorrow!', true);
      } else {
        showToast(message, true);
      }
    }
  };

  const handleBack = () => {
    if (step > 1) {
      setStep(step - 1);
    } else {
      onCancel();
    }
  };

  // Step 1: Quick Post
  const renderStep1 = () => (
    <ScrollView 
      style={styles.stepContent} 
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={styles.stepContentContainer}
    >
      {/* Where it goes: everywhere, or one of my communities */}
      <TouchableOpacity
        style={styles.postingTo}
        onPress={() => setShowPostingTo((v) => !v)}
        activeOpacity={0.7}
        data-testid="posting-to"
      >
        <Text style={styles.postingToLabel}>Posting to</Text>
        <Text style={styles.postingToValue} numberOfLines={1}>
          {isLocal && selectedCommunity ? selectedCommunity.name : 'Everywhere'}
        </Text>
        <Ionicons name={showPostingTo ? 'chevron-up' : 'chevron-down'} size={16} color={colors.text} />
      </TouchableOpacity>
      {showPostingTo && (
        <View style={styles.commPickerList} data-testid="posting-to-list">
          {[{ id: null, name: 'Everywhere' }, ...myCommunities].map((c: any) => {
            const active = c.id ? isLocal && c.id === selectedCommunityId : !isLocal;
            return (
              <TouchableOpacity
                key={c.id || 'everywhere'}
                style={[styles.commPickerItem, active && styles.commPickerItemActive]}
                onPress={() => {
                  if (c.id) {
                    setIsLocal(true);
                    setSelectedCommunityId(c.id);
                  } else {
                    setIsLocal(false);
                  }
                  setShowPostingTo(false);
                }}
                data-testid={`posting-to-${c.id || 'everywhere'}`}
              >
                <Ionicons name={c.id ? 'people-outline' : 'globe-outline'} size={16} color={active ? '#fff' : colors.textSecondary} />
                <Text style={[styles.commPickerItemText, active && styles.commPickerItemTextActive]} numberOfLines={1}>
                  {c.name}
                </Text>
                {active && <Ionicons name="checkmark" size={16} color="#fff" />}
              </TouchableOpacity>
            );
          })}
        </View>
      )}

      <Text style={styles.stepTitle}>What's bothering you?</Text>
      <TextInput
        style={styles.problemInput}
        placeholder="One sentence is enough. Write it messy."
        placeholderTextColor={colors.textMuted}
        value={problemText}
        onChangeText={setProblemText}
        multiline
        maxLength={500}
        autoFocus
      />
      <Text style={styles.charCount}>
        {problemText.length > 0 && problemText.length < 10
          ? `${10 - problemText.length} more characters needed`
          : `${problemText.length}/500`}
      </Text>

      <Text style={styles.startersLabel}>Category (optional)</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" style={{ marginBottom: 12 }} data-testid="step1-categories">
        {CATEGORIES.filter((c) => c.id !== 'other').map((cat) => {
          const active = categoryId === cat.id;
          return (
            <TouchableOpacity
              key={cat.id}
              style={[styles.chip, { marginRight: 8 }, active && styles.chipActive]}
              onPress={() => setCategoryId(active ? 'other' : cat.id)}
              data-testid={`step1-category-${cat.id}`}
            >
              <Text style={[styles.chipText, active && styles.chipTextActive]}>{cat.name}</Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>

      {!problemText.trim() && (
        <View data-testid="starters">
          <Text style={styles.startersLabel}>Need a start?</Text>
          <View style={styles.startersWrap}>
            {mission?.theme ? (
              <TouchableOpacity
                style={[styles.starter, styles.starterTheme]}
                onPress={() => useStarter(mission.prompt ? `${mission.prompt} ` : '')}
              >
                <Ionicons name="sunny-outline" size={15} color="#2E7D4F" />
                <Text style={[styles.starterText, { color: '#2E7D4F' }]}>Today's theme: {mission.theme.toLowerCase()}</Text>
              </TouchableOpacity>
            ) : null}
            {['I hate when ', 'Why is it so hard to ', 'Every time I '].map((t) => (
              <TouchableOpacity key={t} style={styles.starter} onPress={() => useStarter(t)}>
                <Text style={styles.starterText}>{t.trim()}…</Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>
      )}

      <Text style={styles.anonymousHint} data-testid="anonymous-hint-text">
        {nameIsGenerated
          ? `Anonymous as ${publicName}. You can change your name in your profile.`
          : `You'll appear as ${publicName}. You can change your name in your profile.`}
      </Text>

      {isSearching && (
        <View style={styles.searchingContainer} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" />
      )}

      {/* Similar Frikts UI removed for cleaner write experience */}
    </ScrollView>
  );

  // Step 2: Quick Tags (Optional)
  const renderStep2 = () => (
    <ScrollView style={styles.stepContent} contentContainerStyle={styles.stepContentContainer}>
      <Text style={styles.stepTitle}>Add quick details</Text>
      <Text style={styles.stepHint}>Optional. Helps people who feel the same find it.</Text>

      {/* Frequency */}
      <Text style={styles.fieldLabel}>Frequency</Text>
      <View style={styles.chipRow}>
        {FREQUENCY_OPTIONS.map((opt) => (
          <TouchableOpacity
            key={opt.value}
            style={[
              styles.chip,
              frequency === opt.value && styles.chipActive
            ]}
            onPress={() => setFrequency(frequency === opt.value ? null : opt.value)}
          >
            <Text style={[
              styles.chipText,
              frequency === opt.value && styles.chipTextActive
            ]}>
              {opt.label}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      {/* Severity */}
      <Text style={styles.fieldLabel}>Severity (1-5)</Text>
      <View style={styles.chipRow}>
        {SEVERITY_LEVELS.map((level) => (
          <TouchableOpacity
            key={level}
            style={[
              styles.chip,
              severity === level && styles.chipActive
            ]}
            onPress={() => setSeverity(severity === level ? null : level)}
          >
            <Text style={[
              styles.chipText,
              severity === level && styles.chipTextActive
            ]}>
              {level}
            </Text>
          </TouchableOpacity>
        ))}
      </View>
      <View style={styles.severityLabels}>
        <Text style={styles.severityLabel}>Mild</Text>
        <Text style={styles.severityLabel}>Severe</Text>
      </View>

      {/* Collapsible Details Section */}
      <TouchableOpacity 
        style={styles.detailsToggle}
        onPress={() => setShowDetails(!showDetails)}
        data-testid="details-toggle"
      >
        <View style={styles.detailsToggleLeft}>
          <Ionicons 
            name={showDetails ? "chevron-down" : "chevron-forward"} 
            size={20} 
            color={colors.textSecondary} 
          />
          <View>
            <Text style={styles.detailsToggleTitle}>Add details (optional)</Text>
            <Text style={styles.detailsToggleSubtitle}>Helps others relate faster</Text>
          </View>
        </View>
      </TouchableOpacity>

      {showDetails && (
        <View style={styles.detailsSection}>
          <View style={styles.detailField}>
            <Text style={styles.detailLabel}>When does this happen?</Text>
            <TextInput
              style={styles.detailInput}
              value={whenHappens}
              onChangeText={setWhenHappens}
              placeholder="Describe the situation..."
              placeholderTextColor={colors.textMuted}
              multiline
              maxLength={500}
            />
          </View>

          <View style={styles.detailField}>
            <Text style={styles.detailLabel}>Who does it affect?</Text>
            <TextInput
              style={styles.detailInput}
              value={whoAffected}
              onChangeText={setWhoAffected}
              placeholder="Who else experiences this?"
              placeholderTextColor={colors.textMuted}
              multiline
              maxLength={500}
            />
          </View>

          <View style={styles.detailField}>
            <Text style={styles.detailLabel}>What have you tried?</Text>
            <TextInput
              style={styles.detailInput}
              value={whatTried}
              onChangeText={setWhatTried}
              placeholder="Any solutions you've attempted?"
              placeholderTextColor={colors.textMuted}
              multiline
              maxLength={500}
            />
          </View>
        </View>
      )}
    </ScrollView>
  );

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <KeyboardAvoidingView 
        style={styles.keyboardView}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        {/* Header */}
        <View style={styles.header}>
          <TouchableOpacity onPress={handleBack} style={styles.backButton}>
            <Ionicons name="arrow-back" size={24} color={colors.text} />
          </TouchableOpacity>
          <Text style={styles.headerTitle}>Drop a Frikt</Text>
          <View style={styles.stepIndicator}>
            <Text style={styles.stepIndicatorText}>{step}/2</Text>
          </View>
        </View>

        {/* Progress Bar */}
        <View style={styles.progressBar}>
          <View style={[styles.progressFill, { width: `${(step / 2) * 100}%` }]} />
        </View>

        {/* Content */}
        {step === 1 && renderStep1()}
        {step === 2 && renderStep2()}

        {/* Footer */}
        <View style={styles.footer}>
          {step === 1 ? (
            <View style={styles.footerRow}>
              <TouchableOpacity
                style={[styles.skipButton, !isStep1Valid && styles.buttonDisabled]}
                onPress={handleContinue}
                disabled={!isStep1Valid || isSubmitting}
                data-testid="add-details-btn"
              >
                <Text style={styles.skipButtonText}>Add details</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.doneButton, (!isStep1Valid || isSubmitting) && styles.buttonDisabled]}
                onPress={handleSubmit}
                disabled={!isStep1Valid || isSubmitting}
                data-testid="post-now-btn"
              >
                {isSubmitting ? (
                  <ActivityIndicator color={colors.white} size="small" />
                ) : (
                  <>
                    <Ionicons name="checkmark" size={20} color={colors.white} />
                    <Text style={styles.doneButtonText}>Post</Text>
                  </>
                )}
              </TouchableOpacity>
            </View>
          ) : (
            <View style={styles.footerRow}>
              
              <TouchableOpacity 
                style={[styles.doneButton, isSubmitting && styles.buttonDisabled]} 
                onPress={handleSubmit}
                disabled={isSubmitting}
              >
                {isSubmitting ? (
                  <ActivityIndicator color={colors.white} size="small" />
                ) : (
                  <>
                    <Ionicons name="checkmark" size={20} color={colors.white} />
                    <Text style={styles.doneButtonText}>Post Frikt</Text>
                  </>
                )}
              </TouchableOpacity>
            </View>
          )}
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  keyboardView: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  backButton: {
    padding: 4,
  },
  headerTitle: {
    flex: 1,
    fontSize: 18,
    fontFamily: fonts.semibold,
    color: colors.text,
    textAlign: 'center',
  },
  stepIndicator: {
    backgroundColor: colors.softRed,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: radius.md,
  },
  stepIndicatorText: {
    fontSize: 13,
    fontFamily: fonts.semibold,
    color: colors.primary,
  },
  progressBar: {
    height: 3,
    backgroundColor: colors.divider,
  },
  progressFill: {
    height: '100%',
    backgroundColor: colors.primary,
  },
  stepContent: {
    flex: 1,
  },
  stepContentContainer: {
    padding: 20,
    paddingBottom: 40,
  },
  stepTitle: {
    fontSize: 24,
    fontFamily: fonts.bold,
    color: colors.text,
    marginBottom: 8,
  },
  stepHint: {
    fontSize: 15,
    color: colors.textSecondary,
    marginBottom: 24,
    lineHeight: 22,
  },
  problemInput: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: 16,
    fontSize: 17,
    color: colors.text,
    minHeight: 140,
    textAlignVertical: 'top',
    borderWidth: 1,
    borderColor: colors.cardBorder,
    lineHeight: 24,
  },
  charCount: {
    fontSize: 13,
    color: colors.textMuted,
    textAlign: 'right',
    marginTop: 8,
  },
  anonymousHint: {
    fontSize: 12,
    color: '#999',
    textAlign: 'center',
    marginTop: 10,
  },
  searchingContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 16,
    gap: 8,
  },
  searchingText: {
    fontSize: 14,
    color: colors.textSecondary,
  },
  similarSection: {
    marginTop: 24,
  },
  similarTitle: {
    fontSize: 16,
    fontFamily: fonts.semibold,
    color: colors.text,
    marginBottom: 4,
  },
  similarHint: {
    fontSize: 13,
    color: colors.textSecondary,
    marginBottom: 12,
  },
  similarCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    padding: 14,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: colors.primary + '40',
  },
  similarCardTitle: {
    fontSize: 14,
    fontFamily: fonts.medium,
    color: colors.text,
    marginBottom: 8,
    lineHeight: 20,
  },
  similarStats: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  similarStatText: {
    fontSize: 12,
    color: colors.textSecondary,
    marginLeft: 4,
  },
  fieldLabel: {
    fontSize: 14,
    fontFamily: fonts.semibold,
    color: colors.text,
    marginBottom: 12,
    marginTop: 20,
  },
  chipGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  chip: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    height: 36,
    justifyContent: 'center',
  },
  chipActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  chipText: {
    fontSize: 14,
    fontFamily: fonts.medium,
    color: colors.textSecondary,
  },
  chipTextActive: {
    color: colors.white,
  },
  severityRow: {
    flexDirection: 'row',
    gap: 10,
  },
  severityChip: {
    flex: 1,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
    height: 36,
  },
  severityChipActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  severityText: {
    fontSize: 14,
    fontFamily: fonts.medium,
    color: colors.textSecondary,
  },
  severityTextActive: {
    color: colors.white,
  },
  severityLabels: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 8,
  },
  severityLabel: {
    fontSize: 12,
    color: colors.textMuted,
  },
  footer: {
    padding: 16,
    backgroundColor: colors.surface,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  footerRow: {
    flexDirection: 'row',
    gap: 12,
  },
  primaryButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primary,
    borderRadius: radius.md,
    paddingVertical: 16,
    gap: 8,
  },
  primaryButtonText: {
    fontSize: 16,
    fontFamily: fonts.semibold,
    color: colors.white,
  },
  skipButton: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 16,
  },
  skipButtonText: {
    fontSize: 16,
    fontFamily: fonts.medium,
    color: colors.textSecondary,
  },
  doneButton: {
    flex: 2,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primary,
    borderRadius: radius.md,
    paddingVertical: 16,
    gap: 8,
  },
  doneButtonText: {
    fontSize: 16,
    fontFamily: fonts.semibold,
    color: colors.white,
  },
  buttonDisabled: {
    backgroundColor: '#E7E3DC',
  },
  buttonDisabledText: {
    color: '#A19A90',
  },
  localToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginTop: 16,
    padding: 14,
    borderRadius: radius.lg,
    borderWidth: 1.5,
    borderColor: '#E85D3A40',
    backgroundColor: colors.surface,
  },
  localToggleActive: {
    backgroundColor: '#E85D3A',
    borderColor: '#E85D3A',
  },
  localToggleText: {
    fontSize: 14,
    fontFamily: fonts.semibold,
    color: colors.text,
  },
  localToggleTextActive: {
    color: '#fff',
  },
  localToggleHint: {
    fontSize: 12,
    color: colors.textMuted,
    marginTop: 2,
  },
  commPickerRow: {
    flexDirection: 'row', alignItems: 'center', gap: 8,
    borderWidth: 1, borderColor: '#E85D3A', borderRadius: 10,
    paddingVertical: 10, paddingHorizontal: 12, marginTop: 8, marginHorizontal: 16,
  },
  commPickerText: { flex: 1, fontSize: 14, color: '#E85D3A', fontFamily: fonts.semibold },
  postingTo: {
    flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', marginBottom: 14,
    paddingHorizontal: 14, paddingVertical: 9, borderRadius: 20, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface,
    maxWidth: '100%',
  },
  postingToLabel: { fontSize: 14, color: colors.textSecondary },
  postingToValue: { fontSize: 14, color: colors.text, fontFamily: fonts.bold, flexShrink: 1 },
  startersLabel: { fontSize: 14, color: colors.textSecondary, fontFamily: fonts.semibold, marginTop: 18, marginBottom: 8 },
  startersWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  starter: {
    flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 14, paddingVertical: 9,
    borderRadius: 18, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface,
  },
  starterTheme: { backgroundColor: '#E2F1E7', borderColor: '#E2F1E7' },
  starterText: { fontSize: 14, color: colors.text, fontFamily: fonts.semibold },
  commPickerList: {
    marginTop: -6, marginBottom: 14, borderRadius: 14,
    borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface,
    overflow: 'hidden',
  },
  commPickerItem: {
    flexDirection: 'row', alignItems: 'center', gap: 8,
    paddingVertical: 12, paddingHorizontal: 14,
    borderBottomWidth: 1, borderBottomColor: colors.border,
  },
  commPickerItemActive: { backgroundColor: '#E85D3A' },
  commPickerItemText: { flex: 1, fontSize: 15, color: colors.text, paddingRight: 8 },
  commPickerItemTextActive: { color: '#fff', fontFamily: fonts.semibold },
  localCheckbox: {
    width: 24,
    height: 24,
    borderRadius: 6,
    borderWidth: 2,
    borderColor: '#E85D3A',
    justifyContent: 'center',
    alignItems: 'center',
  },
  localCheckboxActive: {
    backgroundColor: 'rgba(255,255,255,0.3)',
    borderColor: '#fff',
  },
  detailsToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 24,
    padding: 12,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 0.5,
    borderColor: colors.borderLight,
  },
  detailsToggleLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  detailsToggleTitle: {
    fontSize: 14,
    fontFamily: fonts.medium,
    color: colors.textSecondary,
  },
  detailsToggleSubtitle: {
    fontSize: 12,
    color: colors.textMuted,
    marginTop: 2,
  },
  detailsSection: {
    paddingTop: 8,
  },
  detailField: {
    marginBottom: 16,
  },
  detailLabel: {
    fontSize: 14,
    fontFamily: fonts.medium,
    color: colors.textSecondary,
    marginBottom: 8,
  },
  detailInput: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    padding: 14,
    fontSize: 15,
    color: colors.text,
    minHeight: 80,
    textAlignVertical: 'top',
    borderWidth: 1,
    borderColor: colors.border,
  },
});
