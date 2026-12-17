import React, { useCallback, useEffect, useState } from 'react';
import { Alert } from 'react-native';
import { Stack, useLocalSearchParams, useNavigation, useRouter } from 'expo-router';
import PostWizard from '@/src/components/PostWizard';
import { ErrorBoundary } from '@/src/components/ErrorBoundary';
import { useBadges } from '@/src/contexts/BadgeContext';
import { maybeAskForPush } from '@/src/services/notifications';
import { showToast } from '@/src/services/toast';

/** The New Frikt sheet (opened by the Post tab, "Post in This Theme" and community composers). */
export default function NewFrikt() {
  const router = useRouter();
  const navigation = useNavigation();
  const params = useLocalSearchParams<{ community_id?: string; community_name?: string; theme?: string; text?: string; stay?: string }>();
  const { showCelebration } = useBadges();
  const [dirty, setDirty] = useState(false);
  const onDirtyChange = useCallback((d: boolean) => setDirty(d), []);

  // Once something is typed, the sheet can't be swiped away and closing it asks first.
  // Uses expo-router's navigation only: with yarn, expo-router gets its own copy of the
  // @react-navigation packages, and hooks imported from the project's copy (like
  // usePreventRemove) can't see expo-router's navigators and crash.
  useEffect(() => {
    if (!dirty) return;
    return navigation.addListener('beforeRemove', (e: any) => {
      e.preventDefault();
      Alert.alert('Discard this frikt?', "What you wrote won't be saved.", [
        { text: 'Keep Writing', style: 'cancel' },
        // Re-dispatching the blocked action doesn't ask again (react-navigation marks it)
        { text: 'Discard', style: 'destructive', onPress: () => navigation.dispatch(e.data.action) },
      ]);
    });
  }, [navigation, dirty]);

  const handleComplete = (problemId?: string, newlyAwardedBadges?: any[]) => {
    setDirty(false);
    // Let the "discard?" guard switch off before closing the sheet
    setTimeout(() => {
      router.back();
      if (params.stay === '1') {
        // Opened from "add your first Frikts": stay on that screen, it shows the progress
        showToast('Added. People will see it when they open your link.');
      } else if (problemId) {
        // The new frikt opens with a "Posted · Share" card
        setTimeout(() => router.push(`/problem/${problemId}?justPosted=1`), 350);
      }
    }, 60);
    if (newlyAwardedBadges && newlyAwardedBadges.length > 0) {
      // The first frikt always earns a badge: ask about notifications once it is closed,
      // otherwise the person would never be asked at the best moment
      setTimeout(() => showCelebration(newlyAwardedBadges, () => setTimeout(() => maybeAskForPush('post'), 500)), 900);
    } else {
      setTimeout(() => maybeAskForPush('post'), 1500);
    }
  };

  return (
    <ErrorBoundary screenName="NewFrikt">
      {/* A native sheet can't be stopped mid-swipe: while there's text, swiping is off and X asks */}
      <Stack.Screen options={{ gestureEnabled: !dirty }} />
      <PostWizard
        initialCommunityId={params.community_id}
        initialCommunityName={params.community_name}
        initialText={params.text}
        fromTheme={params.theme === '1'}
        onComplete={handleComplete}
        onCancel={() => router.back()}
        onDirtyChange={onDirtyChange}
      />
    </ErrorBoundary>
  );
}
