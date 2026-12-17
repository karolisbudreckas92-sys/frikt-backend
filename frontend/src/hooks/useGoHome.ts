import { useCallback } from 'react';
import { useRouter } from 'expo-router';

/**
 * Opens the feed after signing in or finishing the intro.
 *
 * People can reach sign-in from the feed itself ("Sign In", or the prompt shown when they
 * try to relate or post), so the feed may still be in the stack. `dismissTo` goes back to
 * it when it is there, and otherwise replaces the current screen with it. A plain
 * `replace` would stack a second copy of the feed on top of the first.
 */
export function useGoHome() {
  const router = useRouter();
  return useCallback(() => router.dismissTo('/(tabs)/home'), [router]);
}
