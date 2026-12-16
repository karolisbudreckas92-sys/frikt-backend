import Toast from 'react-native-root-toast';
import { colors } from '@/src/theme/colors';

/**
 * Short confirmation or error banner (instead of "Success" alerts). Errors should say what
 * happened and how to fix it.
 */
export function showToast(message: string, isError = false) {
  Toast.show(message, {
    duration: Toast.durations.SHORT,
    position: -120, // above the floating tab bar
    shadow: true,
    animation: true,
    hideOnPress: true,
    backgroundColor: isError ? colors.destructive : colors.label,
    textColor: isError ? colors.onButton : colors.bg,
    opacity: 1,
    containerStyle: { borderRadius: 22, paddingHorizontal: 18, paddingVertical: 12, marginHorizontal: 16 },
    textStyle: { fontSize: 15, fontWeight: '600' },
  });
}
