import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';

/**
 * The heart on a Frikt looks like a "like". The first times someone sees the feed, a short
 * tip under the first heart they can tap says what it means ("Tap if this bugs you too").
 * It goes away for good once they relate to anything (or tap the tip), and is never shown
 * on more than 3 visits.
 */
const KEY = 'hint_relate_v1';
const MAX_VISITS = 3;

type Stored = { shows: number; done: boolean };

async function read(): Promise<Stored> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    if (raw) {
      const v = JSON.parse(raw);
      return { shows: Number(v.shows) || 0, done: !!v.done };
    }
  } catch {}
  return { shows: 0, done: false };
}

async function write(s: Stored): Promise<void> {
  try {
    await AsyncStorage.setItem(KEY, JSON.stringify(s));
  } catch {}
}

export function useRelateHint(problems: any[], userId?: string) {
  const [state, setState] = useState<Stored | null>(null);
  const counted = useRef(false);

  useEffect(() => {
    let alive = true;
    read().then((s) => alive && setState(s));
    return () => {
      alive = false;
    };
  }, []);

  // The first frikt in the list the person can actually relate to (not their own)
  const hintProblemId = useMemo(() => {
    if (!state || state.done || state.shows >= MAX_VISITS) return null;
    const p = problems.find((x) => !x.user_has_related && !(userId && x.user_id === userId));
    return p ? (p.id as string) : null;
  }, [state, problems, userId]);

  // Count one visit the first time the tip is on screen in this session
  useEffect(() => {
    if (hintProblemId && state && !counted.current) {
      counted.current = true;
      write({ ...state, shows: state.shows + 1 });
    }
  }, [hintProblemId, state]);

  const dismissRelateHint = useCallback(() => {
    setState((s) => {
      if (s?.done) return s;
      const next = { shows: s?.shows ?? MAX_VISITS, done: true };
      write(next);
      return next;
    });
  }, []);

  return { hintProblemId, dismissRelateHint };
}
