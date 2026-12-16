import { useEffect } from 'react';
import { View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { colors } from '@/src/theme/colors';

/**
 * Old links to the Post tab: posting now happens in the New Frikt sheet.
 * (The tab bar's Post button opens the sheet directly.)
 */
export default function PostTab() {
  const router = useRouter();
  const params = useLocalSearchParams<{ community_id?: string; community_name?: string }>();
  useEffect(() => {
    router.replace('/(tabs)/home');
    setTimeout(() => router.push({ pathname: '/new-frikt', params: params as any }), 50);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return <View style={{ flex: 1, backgroundColor: colors.bg }} />;
}
