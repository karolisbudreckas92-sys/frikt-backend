import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  RefreshControl,
  ActivityIndicator,
  Alert,
  TextInput,
  Platform,
  Linking,
  Share,
  Image,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { colors, radius, fonts} from '@/src/theme/colors';
import { showToast } from '@/src/services/toast';
import { api } from '@/src/services/api';
import { useAuth } from '@/src/context/AuthContext';
import { formatDistanceToNow } from 'date-fns';
import { parseUTCDate } from '@/src/utils/formatTimeAgo';
import Toast from 'react-native-root-toast';
import * as ImagePicker from 'expo-image-picker';
import ScreenHeader from '@/src/components/ui/ScreenHeader';
import { ErrorState } from '@/src/components/ui/States';
import GrowthSection from '@/src/components/admin/GrowthSection';
import EmailHealthCard from '@/src/components/admin/EmailHealthCard';

type Tab = 'overview' | 'feedback' | 'reports' | 'broadcast' | 'users' | 'audit' | 'communities' | 'activity';

// What a community is, for the admin list. Public and link-only communities get an internal
// code that nobody ever types, so only private ones show a code.
const communityKind = (c: any) =>
  c.read_mode === 'owner' ? 'Suggestion box' : ({ public: 'Public', unlisted: 'Link only', private: 'Private' } as any)[c.visibility] || 'Private';
const communityCodes = (c: any) => {
  if (c.visibility === 'public' || c.visibility === 'unlisted') return '';
  const codes: string[] = c.access_codes && c.access_codes.length > 0 ? c.access_codes : c.active_code ? [c.active_code] : [];
  return codes.filter((x) => !String(x).startsWith('INT_')).join(', ');
};

export default function AdminPanel() {
  const router = useRouter();
  const { isAdmin } = useAuth();
  const [activeTab, setActiveTab] = useState<Tab>('overview');
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  
  // A tab that couldn't load says so (with a retry) instead of showing an empty screen
  const [loadError, setLoadError] = useState(false);

  // Analytics data
  const [analytics, setAnalytics] = useState<any>(null);
  const [funnel, setFunnel] = useState<any>(null);
  const [funnelDays, setFunnelDays] = useState(7);
  const [funnelFailed, setFunnelFailed] = useState(false);
  const [funnelLoading, setFunnelLoading] = useState(false);
  const [emailStatus, setEmailStatus] = useState<any>(null);
  
  // Feedback data
  const [feedbacks, setFeedbacks] = useState<any[]>([]);
  const [feedbackFilter, setFeedbackFilter] = useState('all');
  const [unreadFeedbackCount, setUnreadFeedbackCount] = useState(0);
  
  // Reports data
  const [reports, setReports] = useState<any[]>([]);
  const [reportFilter, setReportFilter] = useState('pending');
  
  // Users data
  const [users, setUsers] = useState<any[]>([]);
  const [usersTotal, setUsersTotal] = useState(0);
  const [userFilter, setUserFilter] = useState('all');
  const [userKind, setUserKind] = useState<'accounts' | 'guests'>('accounts');
  
  // Audit data
  const [auditLogs, setAuditLogs] = useState<any[]>([]);
  
  // Broadcast data
  const [broadcastTitle, setBroadcastTitle] = useState('');
  const [broadcastBody, setBroadcastBody] = useState('');
  const [broadcastLanguage, setBroadcastLanguage] = useState<'' | 'en' | 'es'>('');
  const [broadcastHistory, setBroadcastHistory] = useState<any[]>([]);
  const [broadcastStats, setBroadcastStats] = useState<any>(null);
  const [isSendingBroadcast, setIsSendingBroadcast] = useState(false);
  const [totalUsers, setTotalUsers] = useState(0);

  // Communities data
  const [commRequests, setCommRequests] = useState<any[]>([]);
  const [commList, setCommList] = useState<any[]>([]);
  const [commTotal, setCommTotal] = useState(0);
  const [flyerComms, setFlyerComms] = useState<any[]>([]);
  const [commSearch, setCommSearch] = useState('');
  const [expandedComm, setExpandedComm] = useState<string | null>(null);
  const [commJoinReqs, setCommJoinReqs] = useState<Record<string, any[]>>({});
  const [newCommName, setNewCommName] = useState('');
  const [newCommCode, setNewCommCode] = useState('');
  const [newCommEmail, setNewCommEmail] = useState('');
  const [isCreatingComm, setIsCreatingComm] = useState(false);
  const [changeCodeId, setChangeCodeId] = useState<string | null>(null);
  const [newCode, setNewCode] = useState('');
  const [exportPeriod, setExportPeriod] = useState<Record<string, string>>({});
  const [selectedRequest, setSelectedRequest] = useState<any>(null);
  const [commMembers, setCommMembers] = useState<Record<string, { members: any[]; total: number }>>({});
  const [commMemberSearch, setCommMemberSearch] = useState<Record<string, string>>({});

  // Activity feed data
  const [activities, setActivities] = useState<any[]>([]);

  useEffect(() => {
    if (!isAdmin) {
      router.replace('/(tabs)/home');
      return;
    }
    loadData();
  }, [isAdmin, activeTab]);

  const loadFunnel = async (days: number) => {
    setFunnelLoading(true);
    setFunnelFailed(false);
    try {
      setFunnel(await api.getAdminFunnel(days));
    } catch (e) {
      setFunnelFailed(true);
    } finally {
      setFunnelLoading(false);
    }
  };

  const loadData = async (refresh = false) => {
    if (refresh) setIsRefreshing(true);
    else setIsLoading(true);
    setLoadError(false);
    
    try {
      switch (activeTab) {
        case 'overview': {
          // The headline numbers are required; growth and email can fail on their own
          const [analyticsRes, funnelRes, emailRes] = await Promise.allSettled([
            api.getAdminAnalytics(),
            api.getAdminFunnel(funnelDays),
            api.getAdminEmailStatus(),
          ]);
          if (analyticsRes.status === 'rejected') throw analyticsRes.reason;
          setAnalytics(analyticsRes.value);
          if (funnelRes.status === 'fulfilled') { setFunnel(funnelRes.value); setFunnelFailed(false); } else setFunnelFailed(true);
          if (emailRes.status === 'fulfilled') setEmailStatus(emailRes.value);
          // Also load unread feedback count for the badge
          try {
            const feedbackData = await api.getAdminFeedback('false');
            setUnreadFeedbackCount(feedbackData.unread_count || 0);
          } catch (e) {}
          break;
        }
        case 'feedback':
          const isReadParam = feedbackFilter === 'all' ? undefined : feedbackFilter === 'unread' ? 'false' : 'true';
          const feedbackResult = await api.getAdminFeedback(isReadParam);
          setFeedbacks(feedbackResult.feedbacks || []);
          setUnreadFeedbackCount(feedbackResult.unread_count || 0);
          break;
        case 'reports':
          const reportsData = await api.getAdminReports(reportFilter);
          setReports(reportsData.reports || []);
          break;
        case 'broadcast':
          const [historyData, statsData, usersCountData] = await Promise.all([
            api.getBroadcastHistory(),
            api.getBroadcastStats(),
            api.getAdminUsersCount()
          ]);
          setBroadcastHistory(historyData.broadcasts || []);
          setBroadcastStats(statsData);
          setTotalUsers(usersCountData.total_users || 0);
          break;
        case 'users':
          const status = userFilter === 'all' ? undefined : userFilter;
          const usersData = await api.getAdminUsers(status, undefined, userKind);
          setUsers(usersData.users || []);
          setUsersTotal(usersData.total ?? (usersData.users || []).length);
          break;
        case 'audit':
          const auditData = await api.getAuditLog();
          setAuditLogs(auditData.logs || []);
          break;
        case 'communities':
          const [commReqs, commListData, flyerData] = await Promise.all([
            api.adminGetCommunityRequests(),
            api.adminGetCommunities(commSearch || undefined),
            api.adminGetFlyerCommunities().catch(() => ({ communities: [] })),
          ]);
          setFlyerComms(flyerData.communities || []);
          setCommRequests(commReqs || []);
          setCommList(commListData.communities || []);
          setCommTotal(commListData.total || 0);
          break;
        case 'activity':
          const activityData = await api.getAdminActivity();
          setActivities(activityData.activities || []);
          break;
      }
    } catch (error) {
      if (refresh) showToast("Couldn't refresh. Check your connection and try again.", true);
      else setLoadError(true);
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  };

  useEffect(() => {
    if (activeTab === 'feedback') loadData();
  }, [feedbackFilter]);

  useEffect(() => {
    if (activeTab === 'reports') loadData();
  }, [reportFilter]);

  useEffect(() => {
    if (activeTab === 'users') loadData();
  }, [userFilter, userKind]);

  useEffect(() => {
    if (activeTab === 'overview' && analytics) loadFunnel(funnelDays);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [funnelDays]);

  const handleDismissReport = async (reportId: string) => {
    try {
      await api.dismissReport(reportId);
      setReports(reports.filter(r => r.id !== reportId));
      showToast('Report dismissed');
    } catch (error: any) {
      const status = error?.response?.status;
      if (status === 404) {
        // Stale state — report no longer exists; just remove from list and refresh
        setReports(reports.filter(r => r.id !== reportId));
        showToast('This report was already handled. Refreshing the list.');
        loadData(true);
      } else {
        showToast("Couldn't dismiss report. Try again.", true);
      }
    }
  };

  const handleHideContent = async (report: any) => {
    try {
      if (report.target_type === 'problem') {
        await api.hideProblem(report.target_id);
      } else {
        await api.hideComment(report.target_id);
      }
      await api.markReportReviewed(report.id);
      setReports(reports.filter(r => r.id !== report.id));
      showToast('Content hidden');
    } catch (error: any) {
      const status = error?.response?.status;
      if (status === 404) {
        // Content or report already gone — clean up stale UI
        setReports(reports.filter(r => r.id !== report.id));
        showToast('This content was already removed or the report was handled. Refreshing the list.');
        loadData(true);
      } else {
        showToast("Couldn't hide content. Try again.", true);
      }
    }
  };

  const handleDeleteContent = (report: any) => {
    Alert.alert(
      'Delete Frikt',
      'Are you sure you want to delete this frikt? This cannot be undone.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            try {
              await api.deleteProblemAdmin(report.target_id);
              try { await api.markReportReviewed(report.id); } catch (_) {}
              setReports(reports.filter(r => r.id !== report.id));
              showToast('Frikt deleted permanently');
            } catch (error: any) {
              const status = error?.response?.status;
              if (status === 404) {
                // Frikt no longer exists — remove report from list and refresh
                try { await api.markReportReviewed(report.id); } catch (_) {}
                setReports(reports.filter(r => r.id !== report.id));
                Alert.alert('Already deleted', 'This frikt was already removed. Refreshing the list.');
                loadData(true);
              } else {
                showToast("Couldn't delete frikt. Try again.", true);
              }
            }
          },
        },
      ]
    );
  };

  const handleBanUser = async (userId: string, userName: string) => {
    Alert.alert(
      'Ban User',
      `Are you sure you want to ban ${userName}?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Ban',
          style: 'destructive',
          onPress: async () => {
            try {
              await api.banUser(userId);
              loadData();
              showToast('User banned');
            } catch (error: any) {
              showToast(error.response?.data?.detail || "Couldn't ban user. Try again.", true);
            }
          }
        }
      ]
    );
  };

  const handleUnbanUser = async (userId: string) => {
    try {
      await api.unbanUser(userId);
      loadData();
      showToast('User unbanned');
    } catch (error) {
      showToast("Couldn't unban user. Try again.", true);
    }
  };

  const renderOverview = () => {
    // Handle case where analytics is loading or empty
    if (!analytics) {
      return (
        <ScrollView style={styles.tabContent}>
          <View style={styles.emptyState}>
            <Ionicons name="stats-chart-outline" size={48} color={colors.textMuted} />
            <Text style={styles.emptyTitle}>No analytics data</Text>
            <Text style={styles.emptySubtitle}>Pull down to refresh</Text>
          </View>
        </ScrollView>
      );
    }

    return (
      <ScrollView 
        style={styles.tabContent}
        refreshControl={
          <RefreshControl
            refreshing={isRefreshing}
            onRefresh={() => loadData(true)}
            tintColor={colors.coral}
          />
        }
      >
        {/* Growth: is the launch working? */}
        <GrowthSection
          funnel={funnel}
          days={funnelDays}
          onChangeDays={setFunnelDays}
          loading={funnelLoading}
          failed={funnelFailed}
          onRetry={() => loadFunnel(funnelDays)}
        />

        {/* Email: does it work? */}
        <EmailHealthCard status={emailStatus} onRefresh={() => api.getAdminEmailStatus().then(setEmailStatus).catch(() => {})} />

        {/* Key Metrics */}
        <Text style={styles.sectionTitle}>Today</Text>
        <View style={styles.metricsGrid}>
          <View style={styles.metricCard}>
            <Text style={styles.metricValue}>{analytics.users?.dau || 0}</Text>
            <Text style={styles.metricLabel}>DAU</Text>
          </View>
          <View style={styles.metricCard}>
            <Text style={styles.metricValue}>{analytics.users?.wau || 0}</Text>
            <Text style={styles.metricLabel}>WAU</Text>
          </View>
          <View style={styles.metricCard}>
            <Text style={styles.metricValue}>{analytics.problems?.today || 0}</Text>
            <Text style={styles.metricLabel}>Frikts Today</Text>
          </View>
          <View style={styles.metricCard}>
            <Text style={styles.metricValue}>{analytics.comments?.today || 0}</Text>
            <Text style={styles.metricLabel}>Comments Today</Text>
          </View>
        </View>
        
        {/* DAU/WAU Definition */}
        <View style={styles.definitionCard}>
          <Ionicons name="information-circle-outline" size={16} color={colors.textMuted} />
          <Text style={styles.definitionText}>
            DAU / WAU = people who posted, related or commented, with or without an account (not just opened the app)
          </Text>
        </View>

        {/* Totals */}
        <Text style={styles.sectionTitle}>Totals</Text>
        <View style={styles.statsRow}>
          <View style={styles.statItem}>
            <Ionicons name="people" size={20} color={colors.coral} />
            <Text style={styles.statValue}>{analytics.users?.total || 0}</Text>
            <Text style={styles.statLabel}>Accounts</Text>
          </View>
          <View style={styles.statItem}>
            <Ionicons name="person-outline" size={20} color={colors.textMuted} />
            <Text style={styles.statValue}>{analytics.users?.guests || 0}</Text>
            <Text style={styles.statLabel}>Guests</Text>
          </View>
          <View style={styles.statItem}>
            <Ionicons name="document-text" size={20} color={colors.accent} />
            <Text style={styles.statValue}>{analytics.problems?.total || 0}</Text>
            <Text style={styles.statLabel}>Frikts</Text>
          </View>
          <View style={styles.statItem}>
            <Ionicons name="chatbubbles" size={20} color={colors.amber} />
            <Text style={styles.statValue}>{analytics.comments?.total || 0}</Text>
            <Text style={styles.statLabel}>Comments</Text>
          </View>
        </View>

        {/* Alerts */}
        {(analytics.pending_reports || 0) > 0 && (
          <TouchableOpacity 
            style={styles.alertCard}
            onPress={() => setActiveTab('reports')}
            activeOpacity={0.7}
          >
            <Ionicons name="warning" size={24} color={colors.coral} />
            <View style={styles.alertContent}>
              <Text style={styles.alertTitle}>{analytics.pending_reports} Pending Reports</Text>
              <Text style={styles.alertText}>Tap to review</Text>
            </View>
            <Ionicons name="chevron-forward" size={20} color={colors.textMuted} />
          </TouchableOpacity>
        )}

        {(analytics.users?.banned || 0) > 0 && (
          <View style={styles.infoCard}>
            <Ionicons name="ban" size={20} color={colors.error} />
            <Text style={styles.infoText}>{analytics.users.banned} banned users</Text>
          </View>
        )}

        {/* Top Frikts */}
        <Text style={styles.sectionTitle}>Top Frikts by Signal</Text>
        <Text style={styles.formulaLine}>
          Signal = relates × 3 + comments × 2 + unique commenters + pain + a recency boost that fades over 72 hours.
        </Text>

        {analytics.top_problems && analytics.top_problems.length > 0 ? (
          analytics.top_problems.map((problem: any, index: number) => (
            <TouchableOpacity 
              key={problem.id}
              style={styles.topProblemCard}
              onPress={() => router.push(`/problem/${problem.id}`)}
              activeOpacity={0.7}
            >
              <Text style={styles.rankNumber}>#{index + 1}</Text>
              <View style={styles.topProblemContent}>
                <Text style={styles.topProblemTitle} numberOfLines={1}>{problem.title}</Text>
                <View style={styles.topProblemStats}>
                  <Text style={styles.signalScore}>Signal: {(problem.signal_score || 0).toFixed(1)}</Text>
                  <Text style={styles.topProblemStat}>{problem.relates_count || 0} relates</Text>
                  <Text style={styles.topProblemStat}>{problem.comments_count || 0} comments</Text>
                </View>
                {/* Signal Breakdown */}
                {problem.signal_breakdown && (
                  <View style={styles.breakdownRow}>
                    <Text style={styles.breakdownItem}>
                      R:{problem.signal_breakdown.relates?.score || 0}
                    </Text>
                    <Text style={styles.breakdownItem}>
                      C:{problem.signal_breakdown.comments?.score || 0}
                    </Text>
                    <Text style={styles.breakdownItem}>
                      U:{problem.signal_breakdown.unique_commenters?.score || 0}
                    </Text>
                    <Text style={styles.breakdownItem}>
                      +{problem.signal_breakdown.recency?.boost?.toFixed(1) || 0} recency
                    </Text>
                  </View>
                )}
              </View>
            </TouchableOpacity>
          ))
        ) : (
          <View style={styles.noDataCard}>
            <Ionicons name="trophy-outline" size={24} color={colors.textMuted} />
            <Text style={styles.noDataText}>No top Frikts yet</Text>
          </View>
        )}

        {/* Communities: the details live in the Communities tab */}
        {analytics?.local && (
          <TouchableOpacity style={styles.localLine} onPress={() => setActiveTab('communities')} accessibilityRole="button" testID="overview-communities">
            <Ionicons name="location" size={18} color={colors.coral} />
            <Text style={styles.localLineText}>
              {analytics.local.total_communities} communities · {analytics.local.total_members} members · {analytics.local.local_frikts_week} frikts this week
              {analytics.local.pending_join_requests ? ` · ${analytics.local.pending_join_requests} join requests` : ''}
            </Text>
            <Ionicons name="chevron-forward" size={16} color={colors.textMuted} />
          </TouchableOpacity>
        )}
      </ScrollView>
    );
  };

  // ============ FEEDBACK HANDLERS ============

  const handleMarkFeedbackRead = async (feedbackId: string) => {
    try {
      await api.markFeedbackRead(feedbackId);
      setFeedbacks(feedbacks.map(f => 
        f.id === feedbackId ? { ...f, is_read: true } : f
      ));
      setUnreadFeedbackCount(prev => Math.max(0, prev - 1));
    } catch (error) {
      showToast("Couldn't mark as read. Try again.", true);
    }
  };

  const handleMarkFeedbackUnread = async (feedbackId: string) => {
    try {
      await api.markFeedbackUnread(feedbackId);
      setFeedbacks(feedbacks.map(f => 
        f.id === feedbackId ? { ...f, is_read: false } : f
      ));
      setUnreadFeedbackCount(prev => prev + 1);
    } catch (error) {
      showToast("Couldn't mark as unread. Try again.", true);
    }
  };

  const handleDeleteFeedback = async (feedbackId: string) => {
    Alert.alert(
      'Delete Feedback',
      'Are you sure you want to delete this feedback?',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            try {
              await api.deleteFeedback(feedbackId);
              const deleted = feedbacks.find(f => f.id === feedbackId);
              setFeedbacks(feedbacks.filter(f => f.id !== feedbackId));
              if (deleted && !deleted.is_read) {
                setUnreadFeedbackCount(prev => Math.max(0, prev - 1));
              }
              showToast('Feedback deleted');
            } catch (error) {
              showToast("Couldn't delete feedback. Try again.", true);
            }
          }
        }
      ]
    );
  };

  const renderFeedback = () => (
    <View style={styles.tabContent}>
      <View style={styles.filterRow}>
        {['all', 'unread', 'read'].map((filter) => (
          <TouchableOpacity
            key={filter}
            style={[styles.filterChip, feedbackFilter === filter && styles.filterChipActive]}
            onPress={() => setFeedbackFilter(filter)}
          >
            <Text style={[styles.filterChipText, feedbackFilter === filter && styles.filterChipTextActive]}>
              {filter.charAt(0).toUpperCase() + filter.slice(1)}
              {filter === 'unread' && unreadFeedbackCount > 0 && ` (${unreadFeedbackCount})`}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      <ScrollView 
        style={styles.listContainer}
        refreshControl={
          <RefreshControl
            refreshing={isRefreshing}
            onRefresh={() => loadData(true)}
            tintColor={colors.coral}
          />
        }
      >
        {feedbacks.length === 0 ? (
          <View style={styles.emptyState}>
            <Ionicons name="chatbox-ellipses-outline" size={48} color={colors.textMuted} />
            <Text style={styles.emptyTitle}>No feedback yet</Text>
            <Text style={styles.emptySubtitle}>User feedback will appear here</Text>
          </View>
        ) : (
          feedbacks.map((feedback) => (
            <View 
              key={feedback.id} 
              style={[
                styles.feedbackCard,
                !feedback.is_read && styles.feedbackCardUnread
              ]}
            >
              <View style={styles.feedbackHeader}>
                <View style={styles.feedbackUser}>
                  <View style={styles.feedbackAvatar}>
                    <Text style={styles.feedbackAvatarText}>
                      {(feedback.user_name || 'U').charAt(0).toUpperCase()}
                    </Text>
                  </View>
                  <View>
                    <Text style={styles.feedbackUserName}>{feedback.user_name}</Text>
                    <Text style={styles.feedbackEmail}>{feedback.user_email}</Text>
                  </View>
                </View>
                <View style={styles.feedbackMeta}>
                  {!feedback.is_read && (
                    <View style={styles.unreadDot} />
                  )}
                  <Text style={styles.feedbackTime}>
                    {formatDistanceToNow(parseUTCDate(feedback.created_at), { addSuffix: true })}
                  </Text>
                </View>
              </View>
              
              <Text style={styles.feedbackMessage}>{feedback.message}</Text>
              
              <View style={styles.feedbackFooter}>
                <Text style={styles.feedbackVersion}>v{feedback.app_version}</Text>
                <View style={styles.feedbackActions}>
                  {feedback.is_read ? (
                    <TouchableOpacity 
                      style={styles.feedbackActionBtn}
                      onPress={() => handleMarkFeedbackUnread(feedback.id)}
                    >
                      <Ionicons name="mail-outline" size={16} color={colors.textSecondary} />
                      <Text style={styles.feedbackActionText}>Mark Unread</Text>
                    </TouchableOpacity>
                  ) : (
                    <TouchableOpacity 
                      style={styles.feedbackActionBtn}
                      onPress={() => handleMarkFeedbackRead(feedback.id)}
                    >
                      <Ionicons name="checkmark-circle-outline" size={16} color={colors.accent} />
                      <Text style={[styles.feedbackActionText, { color: colors.accent }]}>Mark Read</Text>
                    </TouchableOpacity>
                  )}
                  <TouchableOpacity 
                    style={styles.feedbackActionBtn}
                    onPress={() => handleDeleteFeedback(feedback.id)}
                  >
                    <Ionicons name="trash-outline" size={16} color={colors.error} />
                    <Text style={[styles.feedbackActionText, { color: colors.error }]}>Delete</Text>
                  </TouchableOpacity>
                </View>
              </View>
            </View>
          ))
        )}
      </ScrollView>
    </View>
  );

  const renderReports = () => (
    <View style={styles.tabContent}>
      <View style={styles.filterRow}>
        {['pending', 'reviewed', 'dismissed'].map((filter) => (
          <TouchableOpacity
            key={filter}
            style={[styles.filterChip, reportFilter === filter && styles.filterChipActive]}
            onPress={() => setReportFilter(filter)}
          >
            <Text style={[styles.filterChipText, reportFilter === filter && styles.filterChipTextActive]}>
              {filter.charAt(0).toUpperCase() + filter.slice(1)}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      <ScrollView style={styles.listContainer}>
        {reports.length === 0 ? (
          <View style={styles.emptyState}>
            <Ionicons name="checkmark-circle" size={48} color={colors.accent} />
            <Text style={styles.emptyTitle}>No {reportFilter} reports</Text>
          </View>
        ) : (
          reports.map((report) => (
            <View key={report.id} style={styles.reportCard}>
              <View style={styles.reportHeader}>
                <View style={[styles.reportTypeBadge, { backgroundColor: report.target_type === 'problem' ? colors.softRed : colors.softGreen }]}>
                  <Text style={[styles.reportTypeText, { color: report.target_type === 'problem' ? colors.primary : colors.accent }]}>
                    {report.target_type}
                  </Text>
                </View>
                <View style={styles.reasonBadge}>
                  <Text style={styles.reasonText}>{report.reason}</Text>
                </View>
                <Text style={styles.reportTime}>
                  {formatDistanceToNow(parseUTCDate(report.created_at), { addSuffix: true })}
                </Text>
              </View>
              
              <Text style={styles.reporterInfo}>Reported by: {report.reporter_name}</Text>
              
              {report.target_data && (
                <View style={styles.targetPreview}>
                  <Text style={styles.targetText} numberOfLines={2}>
                    {report.target_data.title || report.target_data.content}
                  </Text>
                  <Text style={styles.targetAuthor}>by {report.target_data.user_name}</Text>
                </View>
              )}

              {report.details && (
                <Text style={styles.reportDetails}>"{report.details}"</Text>
              )}

              {reportFilter === 'pending' && (
                <View style={styles.reportActions}>
                  <TouchableOpacity 
                    style={styles.actionBtn}
                    onPress={() => handleDismissReport(report.id)}
                  >
                    <Ionicons name="close-circle-outline" size={18} color={colors.textSecondary} />
                    <Text style={styles.actionBtnText}>Dismiss</Text>
                  </TouchableOpacity>
                  <TouchableOpacity 
                    style={[styles.actionBtn, styles.actionBtnDanger]}
                    onPress={() => handleHideContent(report)}
                  >
                    <Ionicons name="eye-off-outline" size={18} color={colors.coral} />
                    <Text style={[styles.actionBtnText, { color: colors.accentText }]}>Hide</Text>
                  </TouchableOpacity>
                  {report.target_type === 'problem' && (
                    <TouchableOpacity 
                      style={[styles.actionBtn, { borderColor: colors.error + '40' }]}
                      onPress={() => handleDeleteContent(report)}
                    >
                      <Ionicons name="trash-outline" size={18} color={colors.error} />
                      <Text style={[styles.actionBtnText, { color: colors.error }]}>Delete</Text>
                    </TouchableOpacity>
                  )}
                </View>
              )}
            </View>
          ))
        )}
      </ScrollView>
    </View>
  );

  const renderUsers = () => (
    <View style={styles.tabContent}>
      <View style={styles.totalCountBanner}>
        <Ionicons name="people" size={20} color={colors.coral} />
        <Text style={styles.totalCountText}>
          {userKind === 'guests' ? 'Guests' : 'Accounts'}: {usersTotal}
          {users.length < usersTotal ? ` (showing ${users.length})` : ''}
        </Text>
      </View>

      <View style={styles.filterRow}>
        {([['accounts', 'Accounts'], ['guests', 'Guests']] as const).map(([k, label]) => (
          <TouchableOpacity
            key={k}
            style={[styles.filterChip, userKind === k && styles.filterChipActive]}
            onPress={() => setUserKind(k)}
            accessibilityRole="button"
            accessibilityState={{ selected: userKind === k }}
            testID={`users-kind-${k}`}
          >
            <Text style={[styles.filterChipText, userKind === k && styles.filterChipTextActive]}>{label}</Text>
          </TouchableOpacity>
        ))}
      </View>
      
      <View style={styles.filterRow}>
        {['all', 'active', 'banned', 'shadowbanned'].map((filter) => (
          <TouchableOpacity
            key={filter}
            style={[styles.filterChip, userFilter === filter && styles.filterChipActive]}
            onPress={() => setUserFilter(filter)}
          >
            <Text style={[styles.filterChipText, userFilter === filter && styles.filterChipTextActive]}>
              {filter.charAt(0).toUpperCase() + filter.slice(1)}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      <ScrollView style={styles.listContainer}>
        {users.map((user) => (
          <View key={user.id} style={styles.userCard}>
            <View style={styles.userHeader}>
              <View style={styles.userAvatar}>
                <Text style={styles.userAvatarText}>{user.name?.charAt(0).toUpperCase()}</Text>
              </View>
              <View style={styles.userInfo}>
                <Text style={styles.userName}>{user.name}</Text>
                <Text style={styles.userEmail}>{user.is_guest ? 'Guest · no email' : user.email}</Text>
              </View>
              <View style={[
                styles.statusBadge,
                { backgroundColor: user.status === 'active' ? colors.softGreen : colors.softRed }
              ]}>
                <Text style={[
                  styles.statusText,
                  { color: user.status === 'active' ? colors.accent : colors.primary }
                ]}>
                  {user.status}
                </Text>
              </View>
            </View>
            
            {user.role === 'admin' && (
              <View style={styles.adminBadge}>
                <Ionicons name="shield-checkmark" size={14} color={colors.coral} />
                <Text style={styles.adminBadgeText}>Admin</Text>
              </View>
            )}

            <Text style={styles.userJoined}>
              Joined {formatDistanceToNow(parseUTCDate(user.created_at), { addSuffix: true })}
            </Text>

            {user.role !== 'admin' && (
              <View style={styles.userActions}>
                {user.status === 'active' ? (
                  <>
                    <TouchableOpacity 
                      style={styles.userActionBtn}
                      onPress={() => handleBanUser(user.id, user.name)}
                    >
                      <Ionicons name="ban-outline" size={16} color={colors.error} />
                      <Text style={[styles.userActionText, { color: colors.error }]}>Ban</Text>
                    </TouchableOpacity>
                  </>
                ) : (
                  <TouchableOpacity 
                    style={styles.userActionBtn}
                    onPress={() => handleUnbanUser(user.id)}
                  >
                    <Ionicons name="checkmark-circle-outline" size={16} color={colors.accent} />
                    <Text style={[styles.userActionText, { color: colors.accent }]}>Unban</Text>
                  </TouchableOpacity>
                )}
              </View>
            )}
          </View>
        ))}
      </ScrollView>
    </View>
  );

  // Broadcast notification handlers
  const broadcastAudience = () =>
    broadcastLanguage === 'en' ? 'people using the app in English'
    : broadcastLanguage === 'es' ? 'people using the app in Spanish'
    : `${totalUsers} people`;

  const handleSendBroadcast = () => {
    if (!broadcastTitle.trim() || !broadcastBody.trim()) {
      showToast('Please enter both title and body', true);
      return;
    }
    
    if (Platform.OS === 'web') {
      const confirmed = window.confirm(`Send this notification to ${broadcastAudience()}?`);
      if (confirmed) {
        performSendBroadcast();
      }
    } else {
      Alert.alert(
        'Send Notification',
        `Send this notification to ${broadcastAudience()}?`,
        [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Send', onPress: performSendBroadcast },
        ]
      );
    }
  };

  const performSendBroadcast = async () => {
    setIsSendingBroadcast(true);
    try {
      const result = await api.broadcastNotification(broadcastTitle.trim(), broadcastBody.trim(), broadcastLanguage);
      Toast.show(`Notification sent to ${result.recipient_count} ${result.recipient_count === 1 ? 'person' : 'people'}`, {
        duration: Toast.durations.LONG,
        position: Toast.positions.TOP,
      });
      setBroadcastTitle('');
      setBroadcastBody('');
      loadData(); // Refresh history
    } catch (error: any) {
      showToast(error.response?.data?.detail || "Couldn't send notification. Try again.", true);
    } finally {
      setIsSendingBroadcast(false);
    }
  };

  const renderBroadcast = () => (
    <ScrollView 
      style={styles.tabContent}
      refreshControl={
        <RefreshControl refreshing={isRefreshing} onRefresh={() => loadData(true)} />
      }
    >
      {/* Rate limit info */}
      {broadcastStats && (
        <View style={styles.broadcastStatsCard}>
          <View style={styles.broadcastStatItem}>
            <Text style={styles.broadcastStatValue}>{broadcastStats.remaining_broadcasts}</Text>
            <Text style={styles.broadcastStatLabel}>Remaining today</Text>
          </View>
          <View style={styles.broadcastStatItem}>
            <Text style={styles.broadcastStatValue}>{broadcastStats.people_with_push ?? broadcastStats.total_push_tokens}</Text>
            <Text style={styles.broadcastStatLabel}>People with push ({broadcastStats.total_push_tokens} devices)</Text>
          </View>
        </View>
      )}

      {/* Compose Form */}
      <View style={styles.broadcastCard}>
        <Text style={styles.broadcastSectionTitle}>Compose Notification</Text>

        <View style={styles.inputGroup}>
          <Text style={styles.inputLabel}>Send to</Text>
          <View style={{ flexDirection: 'row', gap: 8, marginTop: 6 }}>
            {([['', 'Everyone'], ['en', 'English'], ['es', 'Español']] as const).map(([value, label]) => (
              <TouchableOpacity
                key={value || 'all'}
                style={[styles.filterChip, broadcastLanguage === value && styles.filterChipActive]}
                onPress={() => setBroadcastLanguage(value)}
                accessibilityRole="button"
                data-testid={`broadcast-language-${value || 'all'}`}
              >
                <Text style={[styles.filterChipText, broadcastLanguage === value && styles.filterChipTextActive]}>{label}</Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>
        
        <View style={styles.inputGroup}>
          <View style={styles.inputHeader}>
            <Text style={styles.inputLabel}>Title</Text>
            <Text style={[
              styles.charCount,
              broadcastTitle.length > 50 && styles.charCountOver
            ]}>
              {broadcastTitle.length}/50
            </Text>
          </View>
          <TextInput
            style={styles.broadcastInput}
            value={broadcastTitle}
            onChangeText={(text) => setBroadcastTitle(text.slice(0, 50))}
            placeholder="Notification title"
            placeholderTextColor={colors.textMuted}
            maxLength={50}
            data-testid="broadcast-title-input"
          />
        </View>

        <View style={styles.inputGroup}>
          <View style={styles.inputHeader}>
            <Text style={styles.inputLabel}>Body</Text>
            <Text style={[
              styles.charCount,
              broadcastBody.length > 150 && styles.charCountOver
            ]}>
              {broadcastBody.length}/150
            </Text>
          </View>
          <TextInput
            style={[styles.broadcastInput, styles.broadcastInputMultiline]}
            value={broadcastBody}
            onChangeText={(text) => setBroadcastBody(text.slice(0, 150))}
            placeholder="Notification message"
            placeholderTextColor={colors.textMuted}
            maxLength={150}
            multiline
            numberOfLines={3}
            data-testid="broadcast-body-input"
          />
        </View>

        {/* Preview */}
        <View style={styles.previewCard}>
          <Text style={styles.previewTitle}>Preview</Text>
          <View style={styles.previewNotification}>
            <View style={styles.previewIcon}>
              <Ionicons name="notifications" size={20} color={colors.onButton} />
            </View>
            <View style={styles.previewContent}>
              <Text style={styles.previewAppName}>FRIKT</Text>
              <Text style={styles.previewNotifTitle} numberOfLines={1}>
                {broadcastTitle || 'Notification Title'}
              </Text>
              <Text style={styles.previewNotifBody} numberOfLines={2}>
                {broadcastBody || 'Notification message will appear here...'}
              </Text>
            </View>
          </View>
        </View>

        {/* Send Button */}
        <TouchableOpacity
          style={[
            styles.sendButton,
            (!broadcastTitle.trim() || !broadcastBody.trim() || isSendingBroadcast) && styles.sendButtonDisabled
          ]}
          onPress={handleSendBroadcast}
          disabled={!broadcastTitle.trim() || !broadcastBody.trim() || isSendingBroadcast}
          data-testid="broadcast-send-button"
        >
          {isSendingBroadcast ? (
            <ActivityIndicator color={colors.onButton} size="small" />
          ) : (
            <>
              <Ionicons name="send" size={18} color={colors.onButton} />
              <Text style={styles.sendButtonText}>Send to {broadcastAudience()}</Text>
            </>
          )}
        </TouchableOpacity>
      </View>

      {/* History */}
      <View style={styles.broadcastCard}>
        <Text style={styles.broadcastSectionTitle}>Recent Broadcasts</Text>
        
        {broadcastHistory.length === 0 ? (
          <View style={styles.emptyState}>
            <Ionicons name="megaphone-outline" size={32} color={colors.textMuted} />
            <Text style={styles.emptyTitle}>No broadcasts yet</Text>
          </View>
        ) : (
          broadcastHistory.map((broadcast) => (
            <View key={broadcast.id} style={styles.historyItem}>
              <View style={styles.historyHeader}>
                <Text style={styles.historyTitle} numberOfLines={1}>{broadcast.title}</Text>
                <Text style={styles.historyRecipients}>{broadcast.recipient_count} {broadcast.recipient_count === 1 ? 'person' : 'people'}</Text>
              </View>
              <Text style={styles.historyBody} numberOfLines={2}>{broadcast.body}</Text>
              <Text style={styles.historyTime}>
                {formatDistanceToNow(parseUTCDate(broadcast.sent_at), { addSuffix: true })}
              </Text>
            </View>
          ))
        )}
      </View>
    </ScrollView>
  );

  const renderAudit = () => (
    <ScrollView style={styles.tabContent}>
      {auditLogs.length === 0 ? (
        <View style={styles.emptyState}>
          <Ionicons name="document-text-outline" size={48} color={colors.textMuted} />
          <Text style={styles.emptyTitle}>No audit logs yet</Text>
        </View>
      ) : (
        auditLogs.map((log) => (
          <View key={log.id} style={styles.auditCard}>
            <View style={styles.auditHeader}>
              <View style={styles.auditIcon}>
                <Ionicons 
                  name={getAuditIcon(log.action)} 
                  size={16} 
                  color={colors.coral} 
                />
              </View>
              <Text style={styles.auditAction}>{formatAction(log.action)}</Text>
              <Text style={styles.auditTime}>
                {formatDistanceToNow(parseUTCDate(log.created_at), { addSuffix: true })}
              </Text>
            </View>
            <Text style={styles.auditAdmin}>by {log.admin_email}</Text>
            <Text style={styles.auditTarget}>Target: {log.target_type}/{log.target_id.slice(0, 8)}...</Text>
          </View>
        ))
      )}
    </ScrollView>
  );

  const getAuditIcon = (action: string) => {
    if (action.includes('ban')) return 'ban';
    if (action.includes('hide')) return 'eye-off';
    if (action.includes('delete')) return 'trash';
    if (action.includes('pin')) return 'pin';
    return 'create';
  };

  const formatAction = (action: string) => {
    return action.split('_').map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
  };

  const loadJoinRequests = async (communityId: string) => {
    try {
      const data = await api.adminGetJoinRequests(communityId);
      setCommJoinReqs(prev => ({ ...prev, [communityId]: data }));
    } catch (e) {}
  };

  const loadMembers = async (communityId: string, search: string = '') => {
    try {
      const data = await api.adminGetCommunityMembers(communityId, search);
      setCommMembers(prev => ({ ...prev, [communityId]: data }));
    } catch (e) {}
  };

  const handleCreateCommunity = async () => {
    if (!newCommName.trim() || !newCommCode.trim() || !newCommEmail.trim()) return;
    setIsCreatingComm(true);
    try {
      await api.adminCreateCommunity(newCommName.trim(), newCommCode.trim(), newCommEmail.trim());
      setNewCommName(''); setNewCommCode(''); setNewCommEmail('');
      showToast('Community created');
      loadData();
    } catch (error: any) {
      showToast(error.response?.data?.detail || "Couldn't create community. Try again.", true);
    } finally {
      setIsCreatingComm(false);
    }
  };

  const handleChangeCode = async (communityId: string) => {
    if (!newCode.trim()) return;
    try {
      await api.adminUpdateCommunityCode(communityId, newCode.trim());
      setChangeCodeId(null); setNewCode('');
      showToast('Code updated');
      loadData();
    } catch (error: any) {
      showToast(error.response?.data?.detail || "Couldn't update code. Try again.", true);
    }
  };

  const handleSendCode = (email: string, code: string, commName: string) => {
    const subject = encodeURIComponent(`Your invite code for ${commName}`);
    const body = encodeURIComponent(`Hi!\n\nHere's your invite code to join ${commName} on Frikt:\n\n${code}\n\nOpen the app, go to Home, tap Communities and enter this code under Join with a Link or Code.\n\nSee you there!`);
    Linking.openURL(`mailto:${email}?subject=${subject}&body=${body}`);
  };

  const handleExport = async (communityId: string) => {
    const period = exportPeriod[communityId] || 'all';
    try {
      const data = await api.adminExportCommunityData(communityId, period);
      await Share.share({ message: data.content, title: data.filename });
    } catch (error) {
      showToast("Couldn't export. Try again.", true);
    }
  };

  const handlePickCommunityAvatar = async (communityId: string) => {
    const permissionResult = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permissionResult.granted) {
      Alert.alert('Permission needed', 'Please allow access to your photo library.');
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.7,
      base64: true,
    });
    if (!result.canceled && result.assets[0]) {
      try {
        await api.adminUploadCommunityAvatar(
          communityId,
          result.assets[0].base64!,
          result.assets[0].mimeType || 'image/jpeg'
        );
        loadData();
        Toast.show('Avatar updated', { duration: Toast.durations.SHORT, position: Toast.positions.BOTTOM, backgroundColor: colors.button, textColor: '#fff' });
      } catch (error) {
        showToast("Couldn't upload avatar. Try again.", true);
      }
    }
  };

  const toggleExpandComm = (communityId: string) => {
    if (expandedComm === communityId) {
      setExpandedComm(null);
    } else {
      setExpandedComm(communityId);
      loadJoinRequests(communityId);
      loadMembers(communityId);
    }
  };

  const CORAL = colors.coral;

  const renderCommunities = () => (
    <ScrollView
      style={styles.tabContent}
      refreshControl={<RefreshControl refreshing={isRefreshing} onRefresh={() => loadData(true)} tintColor={CORAL} />}
    >
      {/* Community Requests */}
      <Text style={styles.sectionTitle}>Community Requests ({commRequests.length})</Text>
      {commRequests.length === 0 ? (
        <Text style={{ color: colors.textMuted, paddingHorizontal: 16, marginBottom: 16 }}>No pending requests</Text>
      ) : (
        commRequests.map((req) => (
          <View key={req.id} style={[styles.card, { borderLeftWidth: 3, borderLeftColor: CORAL }]}>
            <Text style={{ fontSize: 15, color: colors.text }}>{req.community_name}</Text>
            <Text style={{ fontSize: 13, color: colors.textMuted, marginTop: 2 }}>{req.email}</Text>
            {req.description && <Text style={{ fontSize: 13, color: colors.textSecondary, marginTop: 4 }}>{req.description}</Text>}
            <View style={{ flexDirection: 'row', gap: 8, marginTop: 10 }}>
              <TouchableOpacity
                style={{ flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: colors.button, paddingVertical: 6, paddingHorizontal: 12, borderRadius: 8 }}
                onPress={() => {
                  const subject = encodeURIComponent(`Re: Community request - ${req.community_name}`);
                  const body = encodeURIComponent(`Hi!\n\nRegarding your request to create the community "${req.community_name}" on Frikt:\n\n`);
                  Linking.openURL(`mailto:${req.email}?subject=${subject}&body=${body}`);
                }}
                data-testid={`contact-request-${req.id}`}
              >
                <Ionicons name="mail" size={14} color={colors.onButton} />
                <Text style={{ color: colors.onButton, fontSize: 13 }}>Contact</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={{ flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: colors.border, paddingVertical: 6, paddingHorizontal: 12, borderRadius: 8 }}
                onPress={async () => {
                  try {
                    await api.adminDismissCommunityRequest(req.id);
                    loadData();
                  } catch (error) {
                    showToast("Couldn't dismiss request. Try again.", true);
                  }
                }}
                data-testid={`dismiss-request-${req.id}`}
              >
                <Ionicons name="close-circle" size={14} color={colors.textMuted} />
                <Text style={{ color: colors.textMuted, fontSize: 13 }}>Dismiss</Text>
              </TouchableOpacity>
            </View>
          </View>
        ))
      )}

      {/* Boxes made from the flyer page (frikt.com/start-here) */}
      <Text style={styles.sectionTitle}>Flyer communities ({flyerComms.length})</Text>
      {flyerComms.length === 0 ? (
        <Text style={{ color: colors.textMuted, paddingHorizontal: 16, marginBottom: 16 }}>None yet</Text>
      ) : (
        flyerComms.map((f) => (
          <View key={f.id} style={[styles.card, { marginBottom: 8 }]}>
            <TouchableOpacity onPress={() => router.push(`/community/${f.id}`)} accessibilityRole="button">
              <Text style={{ fontSize: 15, color: colors.text }}>{f.name}</Text>
              <Text style={{ fontSize: 13, color: colors.textMuted, marginTop: 2 }}>
                {f.email} · {f.business_type} · {f.kind === 'suggestion_box' ? 'suggestion box' : 'open'}
              </Text>
              <Text style={{ fontSize: 13, color: colors.textMuted, marginTop: 2 }}>
                {f.confirmed ? 'Email confirmed' : 'Email NOT confirmed'} · {f.frikt_count} frikts
                {f.campaign ? ` · ${f.campaign}` : ''}
                {f.placements && (f.placements.table || f.placements.counter || f.placements.bathroom)
                  ? ` · table ${f.placements.table}, counter ${f.placements.counter}, bathroom ${f.placements.bathroom}` : ''}
              </Text>
            </TouchableOpacity>
            {f.print && f.print.choice === 'print' ? (
              <View style={{ marginTop: 8, paddingTop: 8, borderTopWidth: 1, borderTopColor: colors.border }}>
                <Text style={{ fontSize: 13, color: colors.text }}>
                  Print request ({f.print.status}): {f.print.name}, {f.print.line1}{f.print.line2 ? `, ${f.print.line2}` : ''}, {f.print.city} {f.print.postcode}, {f.print.country}{f.print.phone ? ` · ${f.print.phone}` : ''}
                </Text>
                {f.print.status !== 'sent' ? (
                  <TouchableOpacity
                    style={{ marginTop: 6 }}
                    onPress={async () => { try { await api.adminMarkFlyerPrinted(f.id); showToast('Marked as sent'); loadData(true); } catch (e) { showToast("Couldn't update", true); } }}
                    accessibilityRole="button"
                  >
                    <Text style={{ fontSize: 14, color: CORAL, fontWeight: '600' }}>Mark as sent</Text>
                  </TouchableOpacity>
                ) : null}
              </View>
            ) : null}
          </View>
        ))
      )}

      {/* Create Community */}
      <Text style={styles.sectionTitle}>Create Community</Text>
      <View style={[styles.card, { gap: 10 }]}>
        <TextInput
          style={styles.input}
          placeholder="Community name"
          placeholderTextColor={colors.textMuted}
          value={newCommName}
          onChangeText={setNewCommName}
          data-testid="admin-comm-name"
        />
        <TextInput
          style={styles.input}
          placeholder="Invite code (e.g. MELB-CBD)"
          placeholderTextColor={colors.textMuted}
          value={newCommCode}
          onChangeText={setNewCommCode}
          autoCapitalize="characters"
          data-testid="admin-comm-code"
        />
        <TextInput
          style={styles.input}
          placeholder="Moderator email"
          placeholderTextColor={colors.textMuted}
          value={newCommEmail}
          onChangeText={setNewCommEmail}
          keyboardType="email-address"
          autoCapitalize="none"
          data-testid="admin-comm-email"
        />
        <TouchableOpacity
          style={[styles.primaryButton, { backgroundColor: colors.button }, (!newCommName.trim() || !newCommCode.trim() || !newCommEmail.trim()) && { opacity: 0.5 }]}
          onPress={handleCreateCommunity}
          disabled={!newCommName.trim() || !newCommCode.trim() || !newCommEmail.trim() || isCreatingComm}
          data-testid="admin-create-comm-btn"
        >
          {isCreatingComm ? (
            <ActivityIndicator size="small" color={colors.onButton} />
          ) : (
            <Text style={styles.primaryButtonText}>Create Community</Text>
          )}
        </TouchableOpacity>
      </View>

      {/* Active Communities */}
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 8 }}>
        <Text style={styles.sectionTitle}>Active Communities ({commTotal})</Text>
      </View>
      <View style={{ paddingHorizontal: 16, marginBottom: 12 }}>
        <TextInput
          style={styles.input}
          placeholder="Search communities..."
          placeholderTextColor={colors.textMuted}
          value={commSearch}
          onChangeText={(text) => { setCommSearch(text); }}
          onSubmitEditing={() => loadData()}
          returnKeyType="search"
          data-testid="admin-comm-search"
        />
      </View>

      {commList.map((comm) => {
        const isExpanded = expandedComm === comm.id;
        const joinReqs = commJoinReqs[comm.id] || [];
        const period = exportPeriod[comm.id] || 'all';

        return (
          <View key={comm.id} style={[styles.card, { marginBottom: 8 }]}>
            {/* Collapsible header */}
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            {/* Tap the community: the same screen its owner sees (insights, members, edit, delete) */}
            <TouchableOpacity
              style={{ flex: 1 }}
              onPress={() => router.push(`/community/${comm.id}`)}
              accessibilityRole="button"
              data-testid={`comm-row-${comm.id}`}
            >
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 15, color: colors.text }}>{comm.name}</Text>
                <Text style={{ fontSize: 13, color: colors.textMuted, marginTop: 2 }}>
                  {communityKind(comm)}{communityCodes(comm) ? ` | Code${communityCodes(comm).includes(',') ? 's' : ''}: ${communityCodes(comm)}` : ''} | {comm.member_count} members | {comm.frikt_count} frikts
                  {comm.pending_join_requests > 0 && ` | ${comm.pending_join_requests} pending`}
                </Text>
              </View>
            </TouchableOpacity>
            {/* Admin tools (codes, export, requests, avatar) */}
            <TouchableOpacity
              onPress={() => toggleExpandComm(comm.id)}
              hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              style={{ paddingLeft: 12 }}
              accessibilityRole="button"
              data-testid={`comm-tools-${comm.id}`}
            >
              <Ionicons name={isExpanded ? 'chevron-up' : 'chevron-down'} size={20} color={colors.textMuted} />
            </TouchableOpacity>
            </View>

            {/* Expanded content */}
            {isExpanded && (
              <View style={{ marginTop: 12, borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 12 }}>
                {/* Community Avatar */}
                <View style={{ alignItems: 'center', marginBottom: 16 }}>
                  <TouchableOpacity
                    onPress={() => handlePickCommunityAvatar(comm.id)}
                    activeOpacity={0.7}
                    data-testid={`comm-avatar-picker-${comm.id}`}
                  >
                    <View style={{ width: 64, height: 64, borderRadius: 32, backgroundColor: colors.button, justifyContent: 'center', alignItems: 'center', overflow: 'hidden' }}>
                      {comm.avatar_url ? (
                        <Image source={{ uri: comm.avatar_url }} style={{ width: 64, height: 64, borderRadius: 32 }} />
                      ) : (
                        <Ionicons name="location" size={28} color={colors.onButton} />
                      )}
                    </View>
                    <View style={{ position: 'absolute', bottom: 0, right: 0, backgroundColor: colors.button, borderRadius: 10, width: 20, height: 20, justifyContent: 'center', alignItems: 'center', borderWidth: 2, borderColor: colors.surface }}>
                      <Ionicons name="camera" size={10} color={colors.onButton} />
                    </View>
                  </TouchableOpacity>
                  <Text style={{ fontSize: 13, color: colors.textMuted, marginTop: 4 }}>Tap to change avatar</Text>
                </View>

                {/* Change Code */}
                <View style={{ marginBottom: 12 }}>
                  <Text style={{ fontSize: 13, color: colors.text, marginBottom: 6 }}>Invite Codes</Text>
                  <Text style={{ fontSize: 13, color: colors.textMuted, marginBottom: 6 }}>
                    Separate multiple codes with commas. Each works independently.
                  </Text>
                  {changeCodeId === comm.id ? (
                    <View style={{ flexDirection: 'row', gap: 8 }}>
                      <TextInput
                        style={[styles.input, { flex: 1 }]}
                        placeholder="CODE1, CODE2, CODE3"
                        value={newCode}
                        onChangeText={setNewCode}
                        autoCapitalize="characters"
                        data-testid={`comm-code-input-${comm.id}`}
                      />
                      <TouchableOpacity
                        style={[styles.primaryButton, { backgroundColor: colors.button, paddingHorizontal: 16 }]}
                        onPress={() => handleChangeCode(comm.id)}
                        data-testid={`comm-code-save-${comm.id}`}
                      >
                        <Text style={styles.primaryButtonText}>Save</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={{ justifyContent: 'center' }}
                        onPress={() => { setChangeCodeId(null); setNewCode(''); }}
                      >
                        <Ionicons name="close" size={20} color={colors.textMuted} />
                      </TouchableOpacity>
                    </View>
                  ) : (
                    <TouchableOpacity
                      style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}
                      onPress={() => {
                        setChangeCodeId(comm.id);
                        // Pre-fill with all current codes joined by ", "
                        const all = (comm.access_codes && comm.access_codes.length > 0)
                          ? comm.access_codes.join(', ')
                          : comm.active_code;
                        setNewCode(all);
                      }}
                      data-testid={`comm-code-edit-${comm.id}`}
                    >
                      <Text style={{ fontSize: 15, color: colors.accentText }}>
                        {(comm.access_codes && comm.access_codes.length > 0)
                          ? comm.access_codes.join(', ')
                          : comm.active_code}
                      </Text>
                      <Ionicons name="pencil" size={14} color={CORAL} />
                    </TouchableOpacity>
                  )}
                </View>

                {/* Join Requests */}
                <Text style={{ fontSize: 13, color: colors.text, marginBottom: 6 }}>
                  Join Requests ({joinReqs.length})
                </Text>
                {joinReqs.length === 0 ? (
                  <Text style={{ fontSize: 13, color: colors.textMuted, marginBottom: 12 }}>No pending join requests</Text>
                ) : (
                  joinReqs.map((jr) => (
                    <View key={jr.id} style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: colors.border, opacity: jr.status === 'sent' ? 0.5 : 1 }}>
                      <View style={{ flex: 1 }}>
                        <Text style={{ fontSize: 13, color: colors.text }}>{jr.user_email}</Text>
                        {jr.message && <Text style={{ fontSize: 13, color: colors.textMuted }}>{jr.message}</Text>}
                      </View>
                      {jr.status === 'sent' ? (
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: colors.border, paddingVertical: 6, paddingHorizontal: 12, borderRadius: 8 }}>
                          <Ionicons name="checkmark-circle" size={14} color={colors.textMuted} />
                          <Text style={{ color: colors.textMuted, fontSize: 13 }}>Sent</Text>
                        </View>
                      ) : (
                        <TouchableOpacity
                          style={{
                            flexDirection: 'row', alignItems: 'center', gap: 4,
                            backgroundColor: colors.button, paddingVertical: 6, paddingHorizontal: 12, borderRadius: 8,
                          }}
                          onPress={() => {
                            handleSendCode(jr.user_email, comm.active_code, comm.name);
                            api.adminUpdateJoinRequest(comm.id, jr.id, 'sent').then(() => loadJoinRequests(comm.id));
                          }}
                          data-testid={`send-code-${jr.id}`}
                        >
                          <Ionicons name="mail" size={14} color={colors.onButton} />
                          <Text style={{ color: colors.onButton, fontSize: 13 }}>Send Code</Text>
                        </TouchableOpacity>
                      )}
                    </View>
                  ))
                )}

                {/* Members */}
                <View style={{ marginTop: 12 }}>
                  <Text style={{ fontSize: 13, color: colors.text, marginBottom: 6 }}>
                    Members ({commMembers[comm.id]?.total || 0})
                  </Text>
                  <TextInput
                    style={[styles.input, { marginBottom: 8 }]}
                    placeholder="Search by name or email..."
                    placeholderTextColor={colors.textMuted}
                    value={commMemberSearch[comm.id] || ''}
                    onChangeText={(text) => {
                      setCommMemberSearch(prev => ({ ...prev, [comm.id]: text }));
                      loadMembers(comm.id, text);
                    }}
                    autoCapitalize="none"
                    data-testid={`member-search-${comm.id}`}
                  />
                  {(commMembers[comm.id]?.members || []).length === 0 ? (
                    <Text style={{ fontSize: 13, color: colors.textMuted, marginBottom: 12 }}>No members found</Text>
                  ) : (
                    (commMembers[comm.id]?.members || []).map((member: any) => (
                      <View key={member.user_id} style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: colors.border }}>
                        <View style={{ flex: 1 }}>
                          <Text style={{ fontSize: 13, color: colors.text }}>{member.username}</Text>
                          <Text style={{ fontSize: 13, color: colors.textMuted }}>{member.email}</Text>
                        </View>
                        <Text style={{ fontSize: 13, color: colors.textMuted }}>
                          {member.joined_at ? new Date(member.joined_at).toLocaleDateString() : ''}
                        </Text>
                      </View>
                    ))
                  )}
                </View>

                {/* Export */}
                <View style={{ marginTop: 12 }}>
                  <Text style={{ fontSize: 13, color: colors.text, marginBottom: 6 }}>Export Data</Text>
                  <View style={{ flexDirection: 'row', gap: 6, marginBottom: 8, flexWrap: 'wrap' }}>
                    {['all', '7d', '30d', '90d'].map((p) => (
                      <TouchableOpacity
                        key={p}
                        style={{
                          paddingVertical: 6, paddingHorizontal: 12, borderRadius: 16,
                          backgroundColor: period === p ? CORAL : colors.background,
                          borderWidth: 1, borderColor: period === p ? CORAL : colors.border,
                        }}
                        onPress={() => setExportPeriod(prev => ({ ...prev, [comm.id]: p }))}
                      >
                        <Text style={{ fontSize: 13, color: period === p ? '#fff' : colors.textSecondary }}>
                          {p === 'all' ? 'All time' : p === '7d' ? '7 days' : p === '30d' ? '30 days' : '90 days'}
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                  <TouchableOpacity
                    style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}
                    onPress={() => handleExport(comm.id)}
                    data-testid={`export-${comm.id}`}
                  >
                    <Ionicons name="download-outline" size={16} color={CORAL} />
                    <Text style={{ fontSize: 13, color: colors.accentText }}>Export {period === 'all' ? 'All' : period}</Text>
                  </TouchableOpacity>
                </View>
              </View>
            )}
          </View>
        );
      })}

      <View style={{ height: 40 }} />
    </ScrollView>
  );

  const renderActivity = () => {
    const iconFor = (type: string) => {
      switch (type) {
        case 'user_joined': return { name: 'person-add', color: '#4ECDC4' };
        case 'problem_posted': return { name: 'create', color: colors.accentText };
        case 'comment_posted': return { name: 'chatbubble', color: '#FFB347' };
        case 'relate_added': return { name: 'heart', color: '#FF6B6B' };
        default: return { name: 'ellipse', color: colors.textMuted };
      }
    };
    const verbFor = (type: string, title: string) => {
      const truncated = title && title.length > 50 ? title.slice(0, 50) + '…' : title;
      switch (type) {
        case 'user_joined': return 'joined';
        case 'problem_posted': return `posted: '${truncated}'`;
        case 'comment_posted': return `commented on: '${truncated}'`;
        case 'relate_added': return `related to: '${truncated}'`;
        default: return '';
      }
    };

    return (
      <ScrollView
        style={styles.tabContent}
        refreshControl={<RefreshControl refreshing={isRefreshing} onRefresh={() => loadData(true)} />}
      >
        <View style={styles.activityHeader}>
          <Text style={styles.activityHeaderTitle}>Live activity</Text>
          <Text style={styles.activityHeaderSubtitle}>Last {activities.length} actions across the app</Text>
        </View>

        {activities.length === 0 ? (
          <View style={styles.emptyState}>
            <Ionicons name="pulse" size={48} color={colors.textMuted} />
            <Text style={styles.emptyStateText}>No activity yet</Text>
          </View>
        ) : (
          activities.map((a, idx) => {
            const ic = iconFor(a.type);
            let timeAgo = '';
            try { timeAgo = formatDistanceToNow(parseUTCDate(a.created_at), { addSuffix: true }); } catch (_) { timeAgo = ''; }
            return (
              <View key={`${a.type}-${a.user_id || ''}-${a.created_at}-${idx}`} style={styles.activityItem} data-testid={`activity-item-${idx}`}>
                <View style={[styles.activityIcon, { backgroundColor: ic.color + '20' }]}>
                  <Ionicons name={ic.name as any} size={18} color={ic.color} />
                </View>
                <View style={styles.activityBody}>
                  <Text style={styles.activityText} numberOfLines={2}>
                    <Text style={styles.activityUsername}>{a.username || 'Unknown'}</Text>
                    {' '}{verbFor(a.type, a.target_title || '')}
                  </Text>
                  <Text style={styles.activityTime}>{timeAgo}</Text>
                </View>
              </View>
            );
          })
        )}

        <View style={{ height: 40 }} />
      </ScrollView>
    );
  };


  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <ScreenHeader title="Admin Panel" />

      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.tabs} contentContainerStyle={styles.tabsContent}>
        {[
          { key: 'overview', label: 'Overview', icon: 'stats-chart' },
          { key: 'feedback', label: 'Feedback', icon: 'chatbox-ellipses' },
          { key: 'reports', label: 'Reports', icon: 'flag' },
          { key: 'broadcast', label: 'Broadcast', icon: 'megaphone' },
          { key: 'users', label: 'Users', icon: 'people' },
          { key: 'audit', label: 'Audit', icon: 'list' },
          { key: 'communities', label: 'Communities', icon: 'location' },
          { key: 'activity', label: 'Activity', icon: 'pulse' },
        ].map((tab) => (
          <TouchableOpacity
            key={tab.key}
            style={[styles.tab, activeTab === tab.key && styles.tabActive]}
            onPress={() => setActiveTab(tab.key as Tab)}
            accessibilityRole="tab"
            accessibilityState={{ selected: activeTab === tab.key }}
            hitSlop={{ top: 4, bottom: 4 }}
          >
            <View style={styles.tabInner}>
              <Ionicons 
                name={tab.icon as any} 
                size={16} 
                color={activeTab === tab.key ? colors.coral : colors.secondary} 
              />
              {tab.key === 'feedback' && unreadFeedbackCount > 0 && (
                <View style={styles.tabBadge}>
                  <Text style={styles.tabBadgeText}>
                    {unreadFeedbackCount > 9 ? '9+' : unreadFeedbackCount}
                  </Text>
                </View>
              )}
            </View>
            <Text style={[styles.tabText, activeTab === tab.key && styles.tabTextActive]}>
              {tab.label}
            </Text>
          </TouchableOpacity>
        ))}
      </ScrollView>

      {isLoading ? (
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color={colors.coral} />
        </View>
      ) : loadError ? (
        <View style={styles.content}>
          <ErrorState title="Couldn't load this tab" onRetry={() => loadData()} />
        </View>
      ) : (
        <View style={styles.content}>
          {activeTab === 'overview' && renderOverview()}
          {activeTab === 'feedback' && renderFeedback()}
          {activeTab === 'reports' && renderReports()}
          {activeTab === 'broadcast' && renderBroadcast()}
          {activeTab === 'users' && renderUsers()}
          {activeTab === 'audit' && renderAudit()}
          {activeTab === 'communities' && renderCommunities()}
          {activeTab === 'activity' && renderActivity()}
        </View>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  backButton: {
    padding: 4,
  },
  title: {
    fontSize: 17,
    fontWeight: '600',
    color: colors.text,
  },
  adminBadgeHeader: {
    backgroundColor: colors.softRed,
    padding: 6,
    borderRadius: radius.sm,
  },
  tabs: { flexGrow: 0, flexShrink: 0 },
  tabsContent: { paddingHorizontal: 16, paddingBottom: 12, gap: 8 },
  tab: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 40, paddingHorizontal: 14, borderRadius: 20, backgroundColor: colors.fill },
  tabInner: {
    position: 'relative',
  },
  tabBadge: { position: 'absolute', top: -8, right: -10, backgroundColor: colors.button, borderRadius: 9, minWidth: 18, height: 18, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 4 },
  tabBadgeText: {
    color: colors.onButton,
    fontSize: 11,
    fontWeight: '700',
  },
  tabActive: { backgroundColor: colors.tint },
  tabText: { fontSize: 15, fontWeight: '600', color: colors.label },
  tabTextActive: {
    color: colors.accentText,
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  content: {
    flex: 1,
  },
  tabContent: {
    flex: 1,
    padding: 16,
  },
  sectionTitle: {
    fontSize: 15,
    fontWeight: '600',
    color: colors.textSecondary,
    marginBottom: 12,
    marginTop: 16,
    letterSpacing: 0.5,
  },
  metricsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
  },
  metricCard: {
    flex: 1,
    minWidth: '45%',
    backgroundColor: colors.surface,
    padding: 16,
    borderRadius: radius.md,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.border,
  },
  metricValue: {
    fontSize: 28,
    fontWeight: '700',
    color: colors.text,
  },
  metricLabel: {
    fontSize: 13,
    color: colors.secondary,
    marginTop: 4,
  },
  statsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  statCard: {
    flexBasis: '48%',
    flexGrow: 1,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    borderLeftWidth: 4,
    paddingVertical: 12,
    paddingHorizontal: 14,
  },
  noDataCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 16,
  },
  noDataText: {
    fontSize: 15,
    color: colors.secondary,
  },
  statsRow: {
    flexDirection: 'row',
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    padding: 16,
    borderWidth: 1,
    borderColor: colors.border,
  },
  statItem: {
    flex: 1,
    alignItems: 'center',
  },
  statValue: {
    fontSize: 20,
    fontWeight: '600',
    color: colors.text,
    marginTop: 8,
  },
  statLabel: {
    fontSize: 13,
    color: colors.secondary,
    marginTop: 2,
  },
  alertCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.softRed,
    padding: 14,
    borderRadius: radius.md,
    marginTop: 16,
    gap: 12,
  },
  alertContent: {
    flex: 1,
  },
  alertTitle: {
    fontSize: 15,
    fontWeight: '600',
    color: colors.accentText,
  },
  alertText: {
    fontSize: 13,
    color: colors.textSecondary,
  },
  infoCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    padding: 12,
    borderRadius: radius.md,
    marginTop: 8,
    gap: 8,
    borderWidth: 1,
    borderColor: colors.border,
  },
  infoText: {
    fontSize: 13,
    color: colors.textSecondary,
  },
  topProblemCard: {
    flexDirection: 'row',
    backgroundColor: colors.surface,
    padding: 12,
    borderRadius: radius.md,
    marginBottom: 8,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.border,
  },
  rankNumber: {
    fontSize: 17,
    fontWeight: '700',
    color: colors.accentText,
    minWidth: 40,
  },
  topProblemContent: {
    flex: 1,
  },
  topProblemTitle: {
    fontSize: 15,
    fontWeight: '500',
    color: colors.text,
  },
  topProblemStats: {
    flexDirection: 'row',
    gap: 12,
    marginTop: 4,
  },
  signalScore: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.accentText,
  },
  topProblemStat: {
    fontSize: 13,
    color: colors.secondary,
  },
  filterRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 16,
  },
  totalCountBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    padding: 12,
    borderRadius: radius.md,
    marginBottom: 16,
    gap: 8,
    borderWidth: 1,
    borderColor: colors.border,
  },
  totalCountText: {
    fontSize: 15,
    fontWeight: '600',
    color: colors.text,
  },
  filterChip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: radius.xl,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  filterChipActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  filterChipText: {
    fontSize: 13,
    fontWeight: '500',
    color: colors.textSecondary,
  },
  filterChipTextActive: {
    color: colors.onButton,
  },
  listContainer: {
    flex: 1,
  },
  emptyState: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 60,
  },
  emptyStateText: {
    fontSize: 17,
    color: colors.textSecondary,
    marginTop: 12,
    fontWeight: '500',
  },
  emptyTitle: {
    fontSize: 17,
    color: colors.textSecondary,
    marginTop: 12,
  },
  reportCard: {
    backgroundColor: colors.surface,
    padding: 14,
    borderRadius: radius.md,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: colors.border,
  },
  reportHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 8,
  },
  reportTypeBadge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: radius.sm,
  },
  reportTypeText: {
    fontSize: 11,
    fontWeight: '600',
  },
  reasonBadge: {
    backgroundColor: colors.softAmber,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: radius.sm,
  },
  reasonText: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.amber,
  },
  reportTime: {
    fontSize: 13,
    color: colors.secondary,
    marginLeft: 'auto',
  },
  reporterInfo: {
    fontSize: 13,
    color: colors.textSecondary,
    marginBottom: 8,
  },
  targetPreview: {
    backgroundColor: colors.background,
    padding: 10,
    borderRadius: radius.sm,
    marginBottom: 8,
  },
  targetText: {
    fontSize: 13,
    color: colors.text,
  },
  targetAuthor: {
    fontSize: 13,
    color: colors.secondary,
    marginTop: 4,
  },
  reportDetails: {
    fontSize: 13,
    color: colors.textSecondary,
    fontStyle: 'italic',
    marginBottom: 8,
  },
  reportActions: {
    flexDirection: 'row',
    gap: 12,
    marginTop: 8,
  },
  actionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: radius.sm,
    backgroundColor: colors.background,
  },
  actionBtnDanger: {
    backgroundColor: colors.softRed,
  },
  actionBtnText: {
    fontSize: 13,
    fontWeight: '500',
    color: colors.textSecondary,
  },
  userCard: {
    backgroundColor: colors.surface,
    padding: 14,
    borderRadius: radius.md,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: colors.border,
  },
  userHeader: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  userAvatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.primary,
    justifyContent: 'center',
    alignItems: 'center',
  },
  userAvatarText: {
    fontSize: 17,
    fontWeight: '600',
    color: colors.onButton,
  },
  userInfo: {
    flex: 1,
    marginLeft: 12,
  },
  userName: {
    fontSize: 15,
    fontWeight: '600',
    color: colors.text,
  },
  userEmail: {
    fontSize: 13,
    color: colors.secondary,
  },
  statusBadge: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: radius.sm,
  },
  statusText: {
    fontSize: 11,
    fontWeight: '600',
  },
  adminBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 8,
    backgroundColor: colors.softRed,
    alignSelf: 'flex-start',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: radius.sm,
  },
  adminBadgeText: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.accentText,
  },
  userJoined: {
    fontSize: 13,
    color: colors.secondary,
    marginTop: 8,
  },
  userActions: {
    flexDirection: 'row',
    gap: 12,
    marginTop: 12,
  },
  userActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: radius.sm,
    backgroundColor: colors.background,
  },
  userActionText: {
    fontSize: 13,
    fontWeight: '500',
  },
  auditCard: {
    backgroundColor: colors.surface,
    padding: 12,
    borderRadius: radius.md,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: colors.border,
  },
  auditHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  auditIcon: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: colors.softRed,
    justifyContent: 'center',
    alignItems: 'center',
  },
  auditAction: {
    flex: 1,
    fontSize: 13,
    fontWeight: '500',
    color: colors.text,
  },
  auditTime: {
    fontSize: 13,
    color: colors.secondary,
  },
  auditAdmin: {
    fontSize: 13,
    color: colors.textSecondary,
    marginTop: 6,
    marginLeft: 36,
  },
  auditTarget: {
    fontSize: 13,
    color: colors.secondary,
    marginLeft: 36,
  },
  definitionCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.softGreen,
    padding: 10,
    borderRadius: radius.sm,
    marginTop: 8,
    gap: 6,
  },
  definitionText: {
    fontSize: 13,
    color: colors.textSecondary,
    flex: 1,
  },
  formulaLine: {
    fontSize: 13,
    lineHeight: 18,
    color: colors.secondary,
    marginBottom: 12,
  },
  localLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    padding: 14,
    marginTop: 16,
    borderWidth: 1,
    borderColor: colors.border,
  },
  localLineText: {
    flex: 1,
    fontSize: 14,
    lineHeight: 19,
    color: colors.text,
  },
  formulaCard: {
    backgroundColor: colors.surface,
    padding: 12,
    borderRadius: radius.md,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: colors.border,
  },
  formulaTitle: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.text,
    marginBottom: 4,
  },
  formulaText: {
    fontSize: 13,
    color: colors.accentText,
    fontFamily: 'monospace',
  },
  formulaNotes: {
    fontSize: 11,
    color: colors.secondary,
    marginTop: 4,
    fontStyle: 'italic',
  },
  breakdownRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 6,
    paddingTop: 6,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  breakdownItem: {
    fontSize: 11,
    color: colors.secondary,
    backgroundColor: colors.background,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  // ========== FEEDBACK STYLES ==========
  feedbackCard: {
    backgroundColor: colors.surface,
    padding: 14,
    borderRadius: radius.md,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: colors.border,
  },
  feedbackCardUnread: {
    borderLeftWidth: 3,
    borderLeftColor: colors.primary,
    backgroundColor: colors.softRed,
  },
  feedbackHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 10,
  },
  feedbackUser: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
  },
  feedbackAvatar: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.primary,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 10,
  },
  feedbackAvatarText: {
    fontSize: 15,
    fontWeight: '600',
    color: colors.onButton,
  },
  feedbackUserName: {
    fontSize: 15,
    fontWeight: '600',
    color: colors.text,
  },
  feedbackEmail: {
    fontSize: 13,
    color: colors.secondary,
  },
  feedbackMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  unreadDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.primary,
  },
  feedbackTime: {
    fontSize: 13,
    color: colors.secondary,
  },
  feedbackMessage: {
    fontSize: 15,
    color: colors.text,
    lineHeight: 20,
    marginBottom: 12,
  },
  feedbackFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  feedbackVersion: {
    fontSize: 13,
    color: colors.secondary,
    backgroundColor: colors.background,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 4,
  },
  feedbackActions: {
    flexDirection: 'row',
    gap: 12,
  },
  feedbackActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  feedbackActionText: {
    fontSize: 13,
    fontWeight: '500',
    color: colors.textSecondary,
  },
  emptySubtitle: {
    fontSize: 13,
    color: colors.secondary,
    marginTop: 4,
  },
  // Broadcast styles
  broadcastStatsCard: {
    flexDirection: 'row',
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    padding: 16,
    marginBottom: 16,
    gap: 16,
  },
  broadcastStatItem: {
    flex: 1,
    alignItems: 'center',
  },
  broadcastStatValue: {
    fontSize: 24,
    fontWeight: '700',
    color: colors.accentText,
  },
  broadcastStatLabel: {
    fontSize: 13,
    color: colors.secondary,
    marginTop: 4,
  },
  broadcastCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    padding: 16,
    marginBottom: 16,
  },
  broadcastSectionTitle: {
    fontSize: 17,
    fontWeight: '600',
    color: colors.text,
    marginBottom: 16,
  },
  inputGroup: {
    marginBottom: 16,
  },
  inputHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  inputLabel: {
    fontSize: 15,
    fontWeight: '500',
    color: colors.text,
  },
  charCount: {
    fontSize: 13,
    color: colors.secondary,
  },
  charCountOver: {
    color: colors.error,
  },
  broadcastInput: {
    backgroundColor: colors.background,
    borderRadius: radius.sm,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 15,
    color: colors.text,
    borderWidth: 1,
    borderColor: colors.border,
  },
  broadcastInputMultiline: {
    minHeight: 80,
    textAlignVertical: 'top',
  },
  previewCard: {
    backgroundColor: colors.background,
    borderRadius: radius.md,
    padding: 12,
    marginBottom: 16,
  },
  previewTitle: {
    fontSize: 13,
    fontWeight: '500',
    color: colors.secondary,
    marginBottom: 10,
    letterSpacing: 1,
  },
  previewNotification: {
    flexDirection: 'row',
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    padding: 12,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 3,
  },
  previewIcon: {
    width: 40,
    height: 40,
    borderRadius: 10,
    backgroundColor: colors.primary,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12,
  },
  previewContent: {
    flex: 1,
  },
  previewAppName: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.secondary,
    marginBottom: 2,
  },
  previewNotifTitle: {
    fontSize: 15,
    fontWeight: '600',
    color: colors.text,
    marginBottom: 2,
  },
  previewNotifBody: {
    fontSize: 13,
    color: colors.textSecondary,
    lineHeight: 18,
  },
  sendButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primary,
    borderRadius: radius.md,
    paddingVertical: 14,
    gap: 8,
  },
  sendButtonDisabled: {
    opacity: 0.5,
  },
  sendButtonText: {
    fontSize: 17,
    fontWeight: '600',
    color: colors.onButton,
  },
  historyItem: {
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  historyHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 4,
  },
  historyTitle: {
    fontSize: 15,
    fontWeight: '600',
    color: colors.text,
    flex: 1,
  },
  historyRecipients: {
    fontSize: 13,
    fontWeight: '500',
    color: colors.accent,
    marginLeft: 8,
  },
  historyBody: {
    fontSize: 13,
    color: colors.textSecondary,
    lineHeight: 18,
    marginBottom: 4,
  },
  historyTime: {
    fontSize: 13,
    color: colors.secondary,
  },
  card: {
    marginHorizontal: 16,
    marginBottom: 8,
    padding: 14,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
  },
  input: {
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    padding: 12,
    fontSize: 15,
    color: colors.text,
  },
  primaryButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
    borderRadius: radius.md,
  },
  primaryButtonText: {
    color: colors.onButton,
    fontSize: 15,
    fontWeight: '600',
  },
  // Activity feed
  activityHeader: {
    paddingHorizontal: 4,
    paddingBottom: 12,
    marginBottom: 4,
  },
  activityHeaderTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: colors.text,
  },
  activityHeaderSubtitle: {
    fontSize: 13,
    fontWeight: '400',
    color: colors.secondary,
    marginTop: 2,
  },
  activityItem: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    backgroundColor: colors.surface,
    padding: 12,
    borderRadius: radius.md,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: colors.border,
    gap: 12,
  },
  activityIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  activityBody: {
    flex: 1,
    minWidth: 0,
  },
  activityText: {
    fontSize: 15,
    color: colors.text,
    lineHeight: 20,
  },
  activityUsername: {
    fontWeight: '600',
    color: colors.text,
  },
  activityTime: {
    fontSize: 13,
    color: colors.secondary,
    marginTop: 4,
  },
});
