import * as Haptics from 'expo-haptics';
import { Platform } from 'react-native';

/** Light tap for Relate, Save, Join. Never throws (web, old devices). */
export function tapHaptic() {
  if (Platform.OS === 'web') return;
  Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
}

/** Success after posting. */
export function successHaptic() {
  if (Platform.OS === 'web') return;
  Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
}
