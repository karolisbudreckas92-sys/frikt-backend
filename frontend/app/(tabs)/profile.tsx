import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Alert,
  ActivityIndicator,
  Image,
  Platform,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { colors, radius, fonts} from '@/src/theme/colors';
import { api } from '@/src/services/api';
import { useAuth } from '@/src/context/AuthContext';
import { BadgeSection } from '@/src/components/BadgeSection';
import { ErrorBoundary } from '@/src/components/ErrorBoundary';
import CommunityAvatar from '@/src/components/CommunityAvatar';

export default function Profile() {
  const router = useRouter();
  const { user, logout, isAdmin, refreshUser } = useAuth();
  const [stats, setStats] = useState<any>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [pendingReports, setPendingReports] = useState<number>(0);

  const loadStats = async () => {
    if (!user) return;
    
    try {
      const data = await api.getUserStats(user.id);
      setStats(data);
    } catch (error) {
      console.error('Error loading stats:', error);
    } finally {
      setIsLoading(false);
    }
  };

  const loadPendingReports = async () => {
    if (!isAdmin) return;
    try {
      const data = await api.getPendingReportsCount();
      setPendingReports(data?.count || 0);
    } catch (e) {
      // Silent fail - badge just won't show
    }
  };

  useEffect(() => {
    loadStats();
    loadPendingReports();
  }, [user, isAdmin]);

  // Refresh user data when screen comes into focus
  useEffect(() => {
    refreshUser();
  }, []);

  const handleLogout = async () => {
    // Use window.confirm on web, Alert.alert on native
    if (Platform.OS === 'web') {
      const confirmed = window.confirm('Are you sure you want to sign out?');
      if (confirmed) {
        await logout();
        router.replace('/(auth)/login');
      }
    } else {
      Alert.alert(
        'Sign Out',
        'Are you sure you want to sign out?',
        [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Sign Out',
            style: 'destructive',
            onPress: async () => {
              await logout();
              router.replace('/(auth)/login');
            },
          },
        ]
      );
    }
  };

  const handleDeleteAccount = async () => {
    if (Platform.OS === 'web') {
      const confirmed = window.confirm(
        'Are you sure you want to delete your account? This action is permanent and cannot be undone. All your Frikts, comments, and data will be permanently deleted.'
      );
      if (confirmed) {
        const doubleConfirm = window.confirm(
          'This is your final warning. Your account and all data will be permanently deleted. Are you absolutely sure?'
        );
        if (doubleConfirm) {
          try {
            await api.deleteAccount();
            await logout();
            router.replace('/(auth)/login');
          } catch (error) {
            alert('Failed to delete account. Please try again.');
          }
        }
      }
    } else {
      Alert.alert(
        'Delete Account',
        'Are you sure you want to delete your account? This action is permanent and cannot be undone.\n\nAll your Frikts, comments, and data will be permanently deleted.',
        [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Delete Account',
            style: 'destructive',
            onPress: () => {
              // Second confirmation for safety
              Alert.alert(
                'Final Confirmation',
                'This is your final warning. Your account and all data will be permanently deleted. Are you absolutely sure?',
                [
                  { text: 'Cancel', style: 'cancel' },
                  {
                    text: 'Yes, Delete Forever',
                    style: 'destructive',
                    onPress: async () => {
                      try {
                        await api.deleteAccount();
                        await logout();
                        router.replace('/(auth)/login');
                      } catch (error) {
                        Alert.alert('Error', 'Failed to delete account. Please try again.');
                      }
                    },
                  },
                ]
              );
            },
          },
        ]
      );
    }
  };

  const [myCommunities, setMyCommunities] = useState<any[]>([]);
  useFocusEffect(
    useCallback(() => {
      api.getCommunitiesMine().then((l: any) => setMyCommunities(Array.isArray(l) ? l : [])).catch(() => {});
    }, [])
  );

  const getDisplayName = () => {
    return user?.displayName || user?.name || 'User';
  };

  const getInitial = () => {
    return getDisplayName().charAt(0).toUpperCase();
  };

  if (!user) {
    return (
      <SafeAreaView style={styles.container} edges={['top']}>
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color={colors.primary} />
        </View>
      </SafeAreaView>
    );
  }

  return (
    <ErrorBoundary screenName="Profile">
    <SafeAreaView style={styles.container} edges={['top']}>
      <ScrollView contentContainerStyle={styles.scrollContent}>
        <Text style={styles.screenTitle}>Profile</Text>

        {/* Profile card: avatar, name, city, edit + stats */}
        <View style={styles.profileCard}>
          <View style={styles.profileRow}>
            <TouchableOpacity onPress={() => router.push('/edit-profile')} activeOpacity={0.8}>
              {user.avatarUrl ? (
                <Image source={{ uri: user.avatarUrl }} style={styles.profileAvatar} />
              ) : (
                <View style={[styles.profileAvatar, styles.profileAvatarPlaceholder]}>
                  <Text style={styles.profileAvatarText}>{getInitial()}</Text>
                </View>
              )}
            </TouchableOpacity>
            <View style={{ flex: 1 }}>
              <Text style={styles.profileName} numberOfLines={1}>{getDisplayName()}</Text>
              {user.showCity && user.city ? (
                <View style={styles.locationRow}>
                  <Ionicons name="location-outline" size={14} color={colors.textMuted} />
                  <Text style={styles.location}>{user.city}</Text>
                </View>
              ) : null}
              {user.bio ? <Text style={styles.profileBio} numberOfLines={2}>{user.bio}</Text> : null}
            </View>
            <TouchableOpacity style={styles.profileEditBtn} onPress={() => router.push('/edit-profile')} data-testid="edit-profile-btn">
              <Text style={styles.profileEditText}>Edit</Text>
            </TouchableOpacity>
          </View>
          <View style={styles.statTiles}>
            {[
              { label: 'Frikts', value: stats?.posts_count || 0 },
              { label: 'Comments', value: stats?.comments_count || 0 },
              { label: 'Relates', value: stats?.relates_count || 0 },
            ].map((t) => (
              <View key={t.label} style={styles.statTile}>
                <Text style={styles.statTileValue}>{t.value}</Text>
                <Text style={styles.statTileLabel}>{t.label}</Text>
              </View>
            ))}
          </View>
        </View>

        {/* Streak */}
        {stats?.streak_days > 0 && (
          <View style={styles.streakCard}>
            <Ionicons name="flame" size={24} color="#E85D3A" />
            <View style={styles.streakInfo}>
              <Text style={styles.streakTitle}>{stats.streak_days} day streak</Text>
              <Text style={styles.streakText}>Post or comment today to keep it</Text>
            </View>
          </View>
        )}

        {/* Communities summary */}
        <TouchableOpacity
          style={styles.commCard}
          onPress={() => router.push({ pathname: '/(tabs)/home', params: { view: 'comm' } })}
          activeOpacity={0.8}
          data-testid="profile-communities-card"
        >
          {myCommunities.length > 0 ? (
            <View style={styles.commStack}>
              {myCommunities.slice(0, 3).map((c: any, i: number) => (
                <CommunityAvatar key={c.id} name={c.name} avatarUrl={c.avatar_url} size={40} style={{ marginLeft: i === 0 ? 0 : -10, borderWidth: 2, borderColor: colors.surface }} />
              ))}
            </View>
          ) : (
            <View style={styles.commEmptyIcon}>
              <Ionicons name="people-outline" size={22} color="#E85D3A" />
            </View>
          )}
          <View style={{ flex: 1 }}>
            <Text style={styles.commCardTitle}>
              {myCommunities.length === 0
                ? 'No communities yet'
                : `${myCommunities.length} ${myCommunities.length === 1 ? 'community' : 'communities'}`}
            </Text>
            <Text style={styles.commCardSub} numberOfLines={1}>
              {myCommunities.length === 0
                ? 'Create one or join with a link'
                : myCommunities.slice(0, 2).map((c: any) => c.name).join(', ') + (myCommunities.length > 2 ? ` +${myCommunities.length - 2}` : '')}
            </Text>
          </View>
          <Ionicons name="chevron-forward" size={20} color={colors.textMuted} />
        </TouchableOpacity>

        {/* Badges Section */}
        <BadgeSection />


        {/* Admin Section */}
        {isAdmin && (
          <View style={styles.menuSection}>
            <Text style={styles.menuTitle}>Administration</Text>
            
            <TouchableOpacity style={styles.adminMenuItem} onPress={() => router.push('/admin')} data-testid="admin-panel-link">
              <View style={styles.adminMenuIcon}>
                <Ionicons name="shield-checkmark" size={22} color={colors.white} />
              </View>
              <Text style={styles.menuText}>Admin Panel</Text>
              {pendingReports > 0 && (
                <View style={styles.pendingReportsBadge} data-testid="admin-pending-reports-badge">
                  <Text style={styles.pendingReportsBadgeText}>
                    {pendingReports > 99 ? '99+' : pendingReports}
                  </Text>
                </View>
              )}
              <View style={styles.adminBadge}>
                <Text style={styles.adminBadgeText}>ADMIN</Text>
              </View>
              <Ionicons name="chevron-forward" size={20} color={colors.textMuted} />
            </TouchableOpacity>
          </View>
        )}

        {/* Activity Menu */}
        <View style={styles.menuSection}>
          <Text style={styles.menuTitle}>Your Activity</Text>
          
          <TouchableOpacity style={styles.menuItem} onPress={() => router.push('/my-posts')}>
            <View style={styles.menuIcon}>
              <Ionicons name="document-text-outline" size={22} color={colors.primary} />
            </View>
            <Text style={styles.menuText}>My Frikts</Text>
            <Ionicons name="chevron-forward" size={20} color={colors.textMuted} />
          </TouchableOpacity>

          <TouchableOpacity style={styles.menuItem} onPress={() => router.push('/my-communities')} data-testid="my-communities-link">
            <View style={styles.menuIcon}>
              <Ionicons name="people-outline" size={22} color="#E85D3A" />
            </View>
            <Text style={styles.menuText}>Communities I manage</Text>
            <Ionicons name="chevron-forward" size={20} color={colors.textMuted} />
          </TouchableOpacity>

          <TouchableOpacity style={styles.menuItem} onPress={() => router.push('/saved')}>
            <View style={styles.menuIcon}>
              <Ionicons name="bookmark-outline" size={22} color={colors.accent} />
            </View>
            <Text style={styles.menuText}>Saved Frikts</Text>
            <Ionicons name="chevron-forward" size={20} color={colors.textMuted} />
          </TouchableOpacity>

          <TouchableOpacity style={styles.menuItem} onPress={() => router.push('/notifications')}>
            <View style={styles.menuIcon}>
              <Ionicons name="notifications-outline" size={22} color={colors.warning} />
            </View>
            <Text style={styles.menuText}>Notifications</Text>
            <Ionicons name="chevron-forward" size={20} color={colors.textMuted} />
          </TouchableOpacity>

          <TouchableOpacity style={styles.menuItem} onPress={() => router.push('/notification-settings')}>
            <View style={styles.menuIcon}>
              <Ionicons name="settings-outline" size={22} color={colors.info} />
            </View>
            <Text style={styles.menuText}>Notification Settings</Text>
            <Ionicons name="chevron-forward" size={20} color={colors.textMuted} />
          </TouchableOpacity>
        </View>

        {/* Settings Section */}
        <View style={styles.menuSection}>
          <Text style={styles.menuTitle}>Settings</Text>
          
          <TouchableOpacity style={styles.menuItem} onPress={() => router.push('/blocked-users')}>
            <View style={styles.menuIcon}>
              <Ionicons name="ban-outline" size={22} color={colors.error} />
            </View>
            <Text style={styles.menuText}>Blocked Users</Text>
            <Ionicons name="chevron-forward" size={20} color={colors.textMuted} />
          </TouchableOpacity>

          <TouchableOpacity style={styles.menuItem} onPress={() => router.push('/change-password')}>
            <View style={styles.menuIcon}>
              <Ionicons name="key-outline" size={22} color={colors.warning} />
            </View>
            <Text style={styles.menuText}>Change Password</Text>
            <Ionicons name="chevron-forward" size={20} color={colors.textMuted} />
          </TouchableOpacity>

          <TouchableOpacity style={styles.menuItem} onPress={() => router.push('/privacy-policy')}>
            <View style={styles.menuIcon}>
              <Ionicons name="shield-checkmark-outline" size={22} color={colors.info} />
            </View>
            <Text style={styles.menuText}>Privacy Policy</Text>
            <Ionicons name="chevron-forward" size={20} color={colors.textMuted} />
          </TouchableOpacity>

          <TouchableOpacity style={styles.menuItem} onPress={() => router.push('/terms')}>
            <View style={styles.menuIcon}>
              <Ionicons name="document-text-outline" size={22} color={colors.textSecondary} />
            </View>
            <Text style={styles.menuText}>Terms & Conditions</Text>
            <Ionicons name="chevron-forward" size={20} color={colors.textMuted} />
          </TouchableOpacity>

          <TouchableOpacity style={styles.deleteAccountItem} onPress={handleDeleteAccount}>
            <View style={[styles.menuIcon, { backgroundColor: colors.softRed }]}>
              <Ionicons name="trash-outline" size={22} color={colors.error} />
            </View>
            <Text style={styles.deleteAccountText}>Delete Account</Text>
            <Ionicons name="chevron-forward" size={20} color={colors.error} />
          </TouchableOpacity>
        </View>

        {/* Legal Footer */}
        <View style={styles.legalSection}>
          <Text style={styles.legalTitle}>Legal</Text>
          <View style={styles.legalLinks}>
            <TouchableOpacity onPress={() => router.push('/privacy-policy')}>
              <Text style={styles.legalLink}>Privacy Policy</Text>
            </TouchableOpacity>
            <Text style={styles.legalDot}>•</Text>
            <TouchableOpacity onPress={() => router.push('/terms')}>
              <Text style={styles.legalLink}>Terms & Conditions</Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* Logout */}
        <TouchableOpacity style={styles.logoutButton} onPress={handleLogout}>
          <Ionicons name="log-out-outline" size={20} color={colors.error} />
          <Text style={styles.logoutText}>Sign Out</Text>
        </TouchableOpacity>
      </ScrollView>
    </SafeAreaView>
    </ErrorBoundary>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  scrollContent: {
    paddingBottom: 100,
  },
  header: {
    alignItems: 'center',
    paddingVertical: 24,
    paddingHorizontal: 16,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  avatarContainer: {
    marginBottom: 16,
  },
  avatar: {
    width: 88,
    height: 88,
    borderRadius: 44,
  },
  avatarPlaceholder: {
    width: 88,
    height: 88,
    borderRadius: 44,
    backgroundColor: colors.primary,
    justifyContent: 'center',
    alignItems: 'center',
  },
  avatarText: {
    fontSize: 36,
    fontFamily: fonts.bold,
    color: colors.white,
  },
  name: {
    fontSize: 24,
    fontFamily: fonts.bold,
    color: colors.text,
  },
  bio: {
    fontSize: 14,
    color: colors.textSecondary,
    marginTop: 4,
    textAlign: 'center',
    paddingHorizontal: 32,
  },
  locationRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 6,
    gap: 4,
  },
  location: {
    fontSize: 13,
    color: colors.textMuted,
  },
  editProfileButton: {
    marginTop: 16,
    paddingHorizontal: 24,
    paddingVertical: 10,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  editProfileText: {
    fontSize: 14,
    fontFamily: fonts.semibold,
    color: colors.text,
  },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.accentLight,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
    marginTop: 12,
    gap: 6,
  },
  badgeText: {
    fontSize: 12,
    fontFamily: fonts.semibold,
    color: colors.accent,
  },
  statsContainer: {
    flexDirection: 'row',
    backgroundColor: colors.surface,
    marginHorizontal: 16,
    marginTop: 24,
    borderRadius: 16,
    padding: 20,
  },
  statItem: {
    flex: 1,
    alignItems: 'center',
  },
  statValue: {
    fontSize: 24,
    fontFamily: fonts.bold,
    color: colors.text,
  },
  statLabel: {
    fontSize: 12,
    color: colors.textSecondary,
    marginTop: 4,
  },
  statDivider: {
    width: 1,
    backgroundColor: colors.border,
  },
  screenTitle: { fontSize: 30, fontFamily: fonts.bold, color: colors.text, paddingHorizontal: 16, paddingTop: 12, paddingBottom: 12 },
  profileCard: {
    marginHorizontal: 16, padding: 16, borderRadius: 24, backgroundColor: colors.surface,
    borderWidth: 1, borderColor: colors.border,
  },
  profileRow: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  profileAvatar: { width: 64, height: 64, borderRadius: 32 },
  profileAvatarPlaceholder: { backgroundColor: '#E85D3A', alignItems: 'center', justifyContent: 'center' },
  profileAvatarText: { fontSize: 28, color: '#fff', fontFamily: fonts.bold },
  profileName: { fontSize: 22, color: colors.text, fontFamily: fonts.bold },
  profileBio: { fontSize: 13, color: colors.textSecondary, marginTop: 4 },
  profileEditBtn: { paddingHorizontal: 16, paddingVertical: 9, borderRadius: 20, borderWidth: 1, borderColor: colors.border },
  profileEditText: { fontSize: 14, color: colors.text, fontFamily: fonts.bold },
  statTiles: { flexDirection: 'row', gap: 10, marginTop: 16 },
  statTile: { flex: 1, padding: 12, borderRadius: 16, backgroundColor: colors.background },
  statTileValue: { fontSize: 24, color: colors.text, fontFamily: fonts.bold },
  statTileLabel: { fontSize: 13, color: colors.textSecondary, marginTop: 2 },
  commCard: {
    flexDirection: 'row', alignItems: 'center', gap: 12, marginHorizontal: 16, marginTop: 12, padding: 14,
    borderRadius: 22, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border,
  },
  commStack: { flexDirection: 'row' },
  commEmptyIcon: { width: 44, height: 44, borderRadius: 14, backgroundColor: '#E85D3A1F', alignItems: 'center', justifyContent: 'center' },
  commCardTitle: { fontSize: 16, color: colors.text, fontFamily: fonts.bold },
  commCardSub: { fontSize: 13, color: colors.textSecondary, marginTop: 2 },
  streakCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFF1EB',
    marginHorizontal: 16,
    marginTop: 12,
    borderRadius: 12,
    padding: 14,
    gap: 12,
  },
  streakInfo: {
    flex: 1,
  },
  streakTitle: {
    fontSize: 16,
    fontFamily: fonts.semibold,
    color: colors.text,
  },
  streakText: {
    fontSize: 13,
    color: colors.textSecondary,
    marginTop: 2,
  },
  menuSection: {
    marginTop: 24,
    paddingHorizontal: 16,
  },
  menuTitle: {
    fontSize: 14,
    fontFamily: fonts.semibold,
    color: colors.textSecondary,
    marginBottom: 12,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  menuItem: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    paddingVertical: 14,
    paddingHorizontal: 16,
    borderRadius: 12,
    marginBottom: 8,
  },
  adminMenuItem: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    paddingVertical: 14,
    paddingHorizontal: 16,
    borderRadius: 12,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: colors.primary + '30',
  },
  adminMenuIcon: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: colors.primary,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12,
  },
  adminBadge: {
    backgroundColor: colors.softRed,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
    marginRight: 8,
  },
  adminBadgeText: {
    fontSize: 10,
    fontFamily: fonts.bold,
    color: colors.primary,
    letterSpacing: 0.5,
  },
  pendingReportsBadge: {
    backgroundColor: colors.primary,
    minWidth: 22,
    height: 22,
    borderRadius: 11,
    paddingHorizontal: 6,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 8,
  },
  pendingReportsBadgeText: {
    fontSize: 11,
    fontFamily: fonts.bold,
    color: colors.white,
  },
  menuIcon: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: colors.surfaceLight,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12,
  },
  menuText: {
    flex: 1,
    fontSize: 16,
    color: colors.text,
  },
  logoutButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginHorizontal: 16,
    marginTop: 32,
    paddingVertical: 14,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.error + '40',
    gap: 8,
  },
  logoutText: {
    fontSize: 16,
    fontFamily: fonts.semibold,
    color: colors.error,
  },
  legalSection: {
    marginTop: 32,
    paddingHorizontal: 16,
    alignItems: 'center',
  },
  legalTitle: {
    fontSize: 12,
    fontFamily: fonts.semibold,
    color: colors.textMuted,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginBottom: 8,
  },
  legalLinks: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  legalLink: {
    fontSize: 13,
    color: colors.textSecondary,
  },
  legalDot: {
    fontSize: 13,
    color: colors.textMuted,
    marginHorizontal: 8,
  },
  deleteAccountItem: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.softRed,
    paddingVertical: 14,
    paddingHorizontal: 16,
    borderRadius: 12,
    marginBottom: 8,
    marginTop: 16,
    borderWidth: 1,
    borderColor: colors.error + '30',
  },
  deleteAccountText: {
    flex: 1,
    fontSize: 16,
    fontFamily: fonts.medium,
    color: colors.error,
  },
});
