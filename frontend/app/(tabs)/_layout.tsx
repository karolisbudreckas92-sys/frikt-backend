import React from 'react';
import { Tabs } from 'expo-router';
import FloatingTabBar from '@/src/components/ui/FloatingTabBar';
import { useTranslation } from 'react-i18next';

export default function TabsLayout() {
  const { t } = useTranslation();
  // Nothing here needs an account: the first relate, comment or post starts a guest session
  return (
    <Tabs
      tabBar={(props) => <FloatingTabBar {...props} />}
      screenOptions={{ headerShown: false }}
    >
      <Tabs.Screen name="home" options={{ title: t('tabs.home') }} />
      <Tabs.Screen name="categories" options={{ title: t('tabs.categories') }} />
      <Tabs.Screen name="post" options={{ title: t('tabs.post') }} />
      <Tabs.Screen name="search" options={{ title: t('common.search') }} />
      <Tabs.Screen name="profile" options={{ title: t('tabs.profile') }} />
    </Tabs>
  );
}
