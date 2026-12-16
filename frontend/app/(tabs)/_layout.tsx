import React from 'react';
import { Tabs, useRouter } from 'expo-router';
import { useAuth } from '@/src/context/AuthContext';
import { requireAccount } from '@/src/services/browse';
import FloatingTabBar from '@/src/components/ui/FloatingTabBar';

export default function TabsLayout() {
  const { user } = useAuth();
  const router = useRouter();
  // Looking around without an account: posting, search and the profile need one
  const gate = (action: string) => ({
    tabPress: (e: any) => {
      if (!user) {
        e.preventDefault();
        requireAccount(user, router, action);
      }
    },
  });
  return (
    <Tabs
      tabBar={(props) => <FloatingTabBar {...props} />}
      screenOptions={{ headerShown: false }}
    >
      <Tabs.Screen name="home" options={{ title: 'Home' }} />
      <Tabs.Screen name="categories" options={{ title: 'Categories' }} />
      <Tabs.Screen name="post" listeners={gate('post a frikt')} options={{ title: 'Post' }} />
      <Tabs.Screen name="search" listeners={gate('search')} options={{ title: 'Search' }} />
      <Tabs.Screen name="profile" listeners={gate('have a profile')} options={{ title: 'Profile' }} />
    </Tabs>
  );
}
