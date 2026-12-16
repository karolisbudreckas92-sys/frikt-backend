import React, { useCallback, useState } from 'react';
import { Alert } from 'react-native';
import { useLocalSearchParams, useNavigation, useRouter } from 'expo-router';
import { usePreventRemove } from '@react-navigation/native';
import PostWizard from '@/src/components/PostWizard';
import { ErrorBoundary } from '@/src/components/ErrorBoundary';
import { useBadges } from '@/src/contexts/BadgeContext';
import { maybeAskForPush } from '@/src/services/notifications';

/** The New Frikt sheet (opened by the Post tab, "Post in This Theme" and community composers). */
export default function NewFrikt() {
  const router = useRouter();
  const navigation = useNavigation();
  const params = useLocalSearchParams<{ community_id?: string; community_name?: string; theme?: string }>();
  const { showCelebration } = useBadges();
  const [dirty, setDirty] = useState(false);
  const onDirtyChange = useCallback((d: boolean) => setDirty(d), []);

  // Swiping the sheet away asks first, but only if something was typed
  usePreventRemove(dirty, ({ data }) => {
    Alert.alert('Discard this frikt?', "What you wrote won't be saved.", [
      { text: 'Keep Writing', style: 'cancel' },
      { text: 'Discard', style: 'destructive', onPress: () => navigation.dispatch(data.action) },
    ]);
  });

  const handleComplete = (problemId?: string, newlyAwardedBadges?: any[]) => {
    setDirty(false);
    // Let the "discard?" guard switch off before closing the sheet
    setTimeout(() => {
      router.back();
      if (problemId) {
        // The new frikt opens with a "Posted · Share" card
        setTimeout(() => router.push(`/problem/${problemId}?justPosted=1`), 350);
      }
    }, 60);
    if (newlyAwardedBadges && newlyAwardedBadges.length > 0) {
      setTimeout(() => showCelebration(newlyAwardedBadges), 900);
    } else {
      setTimeout(() => maybeAskForPush('post'), 1500);
    }
  };

  return (
    <ErrorBoundary screenName="NewFrikt">
      <PostWizard
        initialCommunityId={params.community_id}
        initialCommunityName={params.community_name}
        fromTheme={params.theme === '1'}
        onComplete={handleComplete}
        onCancel={() => router.back()}
        onDirtyChange={onDirtyChange}
      />
    </ErrorBoundary>
  );
}
