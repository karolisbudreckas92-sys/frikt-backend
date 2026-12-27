import axios, { AxiosInstance } from 'axios';
import { currentLanguage, type Language } from '@/src/i18n';

// Production backend URL - HARDCODED for reliability
const BASE_URL = 'https://frikt-backend-production.up.railway.app';

// Things a person does (not things the app does for them) that start a guest session when
// there is no session yet: the first relate, comment, post, save... The server gives them
// a nickname and they can save their account later. Looking around never starts one.
const GUEST_ACTIONS: RegExp[] = [
  /^\/problems$/,
  /^\/problems\/[^/]+\/(relate|save|follow|report)$/,
  /^\/categories\/[^/]+\/follow$/,
  /^\/comments$/,
  /^\/comments\/[^/]+\/helpful$/,
  /^\/report\/(problem|comment|user)\/[^/]+$/,
  /^\/communities\/(join|[^/]+\/access)$/,
  /^\/auth\/claim-guest$/,
  /^\/users\/[^/]+\/(follow|block)$/,
];

// Feed reads give up after 15 s (and are retried once), so a stuck server never leaves a blank screen
const FEED_TIMEOUT_MS = 15000;

// Log the URL being used (for debugging)
console.log('[API] Using backend URL:', BASE_URL);

class ApiService {
  private client: AxiosInstance;
  private token: string | null = null;
  // Set by AuthContext: creates the guest session and stores it (and sets our token)
  private guestStarter: (() => Promise<void>) | null = null;
  private startingGuest: Promise<void> | null = null;

  constructor() {
    console.log('[API] Initializing with baseURL:', `${BASE_URL}/api`);
    
    this.client = axios.create({
      baseURL: `${BASE_URL}/api`,
      timeout: 30000, // 30 second timeout
      headers: {
        'Content-Type': 'application/json',
      },
    });

    this.client.interceptors.request.use(async (config) => {
      console.log('[API] Request:', config.method?.toUpperCase(), config.url);
      // The language the app is showing: the server answers errors, badges, categories and the
      // daily theme in it
      config.headers['Accept-Language'] = currentLanguage();
      const method = (config.method || 'get').toLowerCase();
      if (!this.token && method !== 'get' && this.guestStarter && GUEST_ACTIONS.some((re) => re.test(config.url || ''))) {
        // First action without a session: become a guest, then send the request as them.
        // Simultaneous actions (a double tap) share one guest.
        if (!this.startingGuest) {
          this.startingGuest = this.guestStarter().finally(() => {
            this.startingGuest = null;
          });
        }
        await this.startingGuest;
      }
      if (this.token) {
        config.headers.Authorization = `Bearer ${this.token}`;
      }
      return config;
    });

    this.client.interceptors.response.use(
      (response) => {
        console.log('[API] Response OK:', response.status);
        return response;
      },
      async (error) => {
        console.log('[API] Error:', error.message);
        // A cold-starting server or a network blip: give plain reads one more try before
        // the screen shows an error. Writes are never repeated.
        const cfg: any = error?.config;
        if (cfg && !error.response && (cfg.method || 'get').toLowerCase() === 'get' && !cfg.__retried) {
          cfg.__retried = true;
          return this.client.request(cfg);
        }
        if (error.response) {
          console.log('[API] Error status:', error.response.status);
          console.log('[API] Error data:', JSON.stringify(error.response.data));
        } else if (error.request) {
          console.log('[API] No response received - network error');
        }
        throw error;
      }
    );
  }

  setToken(token: string | null) {
    this.token = token;
  }

  setGuestStarter(starter: (() => Promise<void>) | null) {
    this.guestStarter = starter;
  }

  // Someone using the app without an account: a nickname and a session, nothing else
  async createGuest() {
    const response = await this.client.post('/auth/guest', { language: currentLanguage() });
    return response.data;
  }

  // Auth
  async login(email: string, password: string) {
    const response = await this.client.post('/auth/login', { email, password });
    return response.data;
  }

  async register(email: string, password: string) {
    const response = await this.client.post('/auth/register', { email, password, language: currentLanguage() });
    return response.data;
  }

  async appleAuth(identityToken: string) {
    const response = await this.client.post('/auth/apple', { identity_token: identityToken, language: currentLanguage() });
    return response.data;
  }

  async googleAuth(idToken: string) {
    const response = await this.client.post('/auth/google', { id_token: idToken, language: currentLanguage() });
    return response.data;
  }

  // Password reset
  async forgotPassword(email: string) {
    const response = await this.client.post('/auth/forgot-password', { email });
    return response.data;
  }

  async verifyResetCode(code: string, email: string) {
    const response = await this.client.post('/auth/verify-reset-code', null, {
      params: { token: code, email },
    });
    return response.data;
  }

  async resetPassword(code: string, newPassword: string, email: string) {
    const response = await this.client.post('/auth/reset-password', {
      token: code,
      new_password: newPassword,
      email,
    });
    return response.data;
  }

  async getMe(timeoutMs?: number) {
    const response = await this.client.get('/auth/me', timeoutMs ? { timeout: timeoutMs } : undefined);
    return response.data;
  }

  // ---- Community owner moderation ----
  async ownerRemoveFrikt(communityId: string, problemId: string, blockAuthor = false) {
    const response = await this.client.post(`/communities/${communityId}/frikts/${problemId}/remove`, { block_author: blockAuthor });
    return response.data;
  }

  async getCommunityMembers(communityId: string) {
    const response = await this.client.get(`/communities/${communityId}/members`);
    return response.data as { members: any[]; removed: any[] };
  }

  async removeCommunityMember(communityId: string, userId: string) {
    const response = await this.client.delete(`/communities/${communityId}/members/${userId}`);
    return response.data;
  }

  async restoreCommunityMember(communityId: string, userId: string) {
    const response = await this.client.post(`/communities/${communityId}/members/${userId}/restore`);
    return response.data;
  }

  /** Move what this person posted on the web as a guest into their account. */
  async claimGuest(token: string) {
    const response = await this.client.post('/auth/claim-guest', { token });
    return response.data as { claimed_frikts: number; communities: string[]; already?: boolean };
  }

  /** Owner: link that opens a private community without typing the code. */
  async getInviteKey(communityId: string, rotate = false) {
    const response = await this.client.post(`/communities/${communityId}/invite-key${rotate ? '?rotate=true' : ''}`);
    return response.data as { key: string; url: string };
  }

  async deleteInviteKey(communityId: string) {
    const response = await this.client.delete(`/communities/${communityId}/invite-key`);
    return response.data;
  }

  async refreshToken(): Promise<string | null> {
    const response = await this.client.post('/auth/refresh');
    return response.data?.access_token || null;
  }

  // Profile
  async updateProfile(data: {
    displayName: string;
    bio?: string;
    city?: string;
    showCity?: boolean;
    avatarUrl?: string | null;
  }) {
    const response = await this.client.put('/users/me/profile', data);
    return response.data;
  }

  // The language of this account: the app, push notifications and emails follow it
  async updateLanguage(language: Language) {
    const response = await this.client.put('/users/me/profile', { language });
    return response.data;
  }

  async uploadAvatar(uri: string) {
    const formData = new FormData();
    const filename = uri.split('/').pop() || 'avatar.jpg';
    const match = /\.(\w+)$/.exec(filename);
    const type = match ? `image/${match[1]}` : 'image/jpeg';
    
    // Check if running on web
    if (typeof window !== 'undefined' && uri.startsWith('blob:')) {
      // Web: fetch the blob and append as File
      const response = await fetch(uri);
      const blob = await response.blob();
      formData.append('file', blob, filename);
    } else if (typeof window !== 'undefined' && uri.startsWith('data:')) {
      // Web: handle data URI
      const response = await fetch(uri);
      const blob = await response.blob();
      formData.append('file', blob, filename);
    } else {
      // Native: use the React Native format
      formData.append('file', {
        uri,
        name: filename,
        type,
      } as any);
    }

    const response = await this.client.post('/users/me/avatar', formData, {
      headers: {
        'Content-Type': 'multipart/form-data',
      },
    });
    return response.data;
  }

  async uploadAvatarBase64(base64: string, mimeType: string = 'image/jpeg') {
    const response = await this.client.post('/users/me/avatar-base64', {
      image: base64,
      mimeType,
    });
    // Convert relative URL to full URL
    const data = response.data;
    if (data.url && data.url.startsWith('/')) {
      data.url = BASE_URL + data.url;
    }
    return data;
  }

  // Categories
  async getCategories(withCounts = false) {
    const response = await this.client.get('/categories', withCounts ? { params: { counts: 1 } } : undefined);
    return response.data;
  }

  // Problems
  async getProblems(feed: string = 'new', categoryId?: string, search?: string, skip: number = 0, communityId?: string, sortBy?: string) {
    const params: any = { feed, skip, limit: 50 };
    if (categoryId) params.category_id = categoryId;
    if (search) params.search = search;
    if (communityId) params.community_id = communityId;
    if (sortBy) params.sort_by = sortBy;
    const response = await this.client.get('/problems', { params, timeout: FEED_TIMEOUT_MS });
    return response.data;
  }

  // Home feed: the server decides between a single "top" list (quiet feed) and "new".
  async getHomeFeed(limit: number = 50, skip: number = 0) {
    const response = await this.client.get('/feed/home', { params: { limit, skip }, timeout: FEED_TIMEOUT_MS });
    return response.data as { mode: 'top' | 'new'; problems: any[] };
  }

  async getProblem(id: string) {
    const response = await this.client.get(`/problems/${id}`);
    return response.data;
  }

  async createProblem(data: any) {
    const response = await this.client.post('/problems', data);
    return response.data;
  }

  async updateProblem(id: string, data: any) {
    const response = await this.client.patch(`/problems/${id}`, data);
    return response.data;
  }

  async deleteProblem(id: string) {
    const response = await this.client.delete(`/problems/${id}`);
    return response.data;
  }

  async getSimilarProblems(title: string, isLocal?: boolean, communityId?: string) {
    const params: any = { title };
    if (isLocal) params.is_local = true;
    if (communityId) params.community_id = communityId;
    const response = await this.client.get('/problems/similar', { params });
    return response.data;
  }

  async getRelatedProblems(problemId: string) {
    const response = await this.client.get(`/problems/${problemId}/related`);
    return response.data;
  }

  // Relates
  async relateToProblem(problemId: string) {
    const response = await this.client.post(`/problems/${problemId}/relate`);
    return response.data;
  }

  async unrelateToProblem(problemId: string) {
    const response = await this.client.delete(`/problems/${problemId}/relate`);
    return response.data;
  }

  // Save/Follow
  async saveProblem(problemId: string) {
    const response = await this.client.post(`/problems/${problemId}/save`);
    return response.data;
  }

  async unsaveProblem(problemId: string) {
    const response = await this.client.delete(`/problems/${problemId}/save`);
    return response.data;
  }

  async followProblem(problemId: string) {
    const response = await this.client.post(`/problems/${problemId}/follow`);
    return response.data;
  }

  async unfollowProblem(problemId: string) {
    const response = await this.client.delete(`/problems/${problemId}/follow`);
    return response.data;
  }

  async followCategory(categoryId: string) {
    const response = await this.client.post(`/categories/${categoryId}/follow`);
    return response.data;
  }

  async unfollowCategory(categoryId: string) {
    const response = await this.client.delete(`/categories/${categoryId}/follow`);
    return response.data;
  }

  // Comments
  async getComments(problemId: string) {
    const response = await this.client.get(`/problems/${problemId}/comments`);
    return response.data;
  }

  async createComment(
    problemId: string, 
    content: string,
    parentCommentId?: string,
    replyToUserId?: string
  ) {
    const response = await this.client.post('/comments', { 
      problem_id: problemId, 
      content,
      parent_comment_id: parentCommentId || null,
      reply_to_user_id: replyToUserId || null
    });
    return response.data;
  }

  async markHelpful(commentId: string) {
    const response = await this.client.post(`/comments/${commentId}/helpful`);
    return response.data;
  }

  async unmarkHelpful(commentId: string) {
    const response = await this.client.delete(`/comments/${commentId}/helpful`);
    return response.data;
  }

  // Notifications
  async getNotifications() {
    const response = await this.client.get('/notifications');
    return response.data;
  }

  async markNotificationsRead() {
    const response = await this.client.post('/notifications/read');
    return response.data;
  }

  // Mission
  /** Today's theme for the person's own day (it changes at their midnight). */
  async getMission() {
    const d = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    const date = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    const response = await this.client.get('/mission', { params: { date } });
    return response.data as { id: string; theme: string; prompt: string; category_id?: string; date: string; posted_today: number };
  }

  // User
  async getUserStats(userId: string) {
    const response = await this.client.get(`/users/${userId}/stats`);
    return response.data;
  }

  async getUserProfile(userId: string) {
    const response = await this.client.get(`/users/${userId}/profile`);
    return response.data;
  }

  async searchUsers(query: string, limit: number = 20) {
    const response = await this.client.get('/users/search', { params: { q: query, limit } });
    return response.data;
  }

  async getUserPosts(userId: string, sort: 'newest' | 'top' = 'newest') {
    const response = await this.client.get(`/users/${userId}/posts`, { params: { sort } });
    return response.data;
  }

  async getSavedProblems() {
    const response = await this.client.get('/users/me/saved');
    return response.data;
  }

  async getMyPosts() {
    const response = await this.client.get('/users/me/posts');
    return response.data;
  }

  // Report
  async reportProblem(problemId: string) {
    const response = await this.client.post(`/problems/${problemId}/report`);
    return response.data;
  }

  // Push Notifications
  async registerPushToken(token: string, platform?: string) {
    const response = await this.client.post('/push/register', { token, platform });
    return response.data;
  }

  // Pass this device's token to only unregister this device (not the user's other devices).
  async unregisterPushToken(token?: string) {
    const response = await this.client.delete('/push/unregister', {
      params: token ? { token } : undefined,
      timeout: 5000, // used during logout: don't block it on a slow network
    });
    return response.data;
  }

  async updateNotificationSettings(settings: any) {
    const response = await this.client.put('/push/settings', settings);
    return response.data;
  }

  async getNotificationSettings() {
    const response = await this.client.get('/push/settings');
    return response.data;
  }

  // Enhanced Reports
  async reportProblemWithReason(problemId: string, reason: string, details?: string) {
    const response = await this.client.post(`/report/problem/${problemId}`, { reason, details });
    return response.data;
  }

  async reportCommentWithReason(commentId: string, reason: string, details?: string) {
    const response = await this.client.post(`/report/comment/${commentId}`, { reason, details });
    return response.data;
  }

  // ===================== CHANGE PASSWORD =====================

  async changePassword(currentPassword: string, newPassword: string) {
    const response = await this.client.post('/users/me/change-password', {
      current_password: currentPassword,
      new_password: newPassword
    });
    return response.data;
  }

  // ===================== DELETE ACCOUNT =====================

  async deleteAccount() {
    const response = await this.client.delete('/users/me');
    return response.data;
  }

  // ===================== BLOCKED USERS =====================

  async getBlockedUsers() {
    const response = await this.client.get('/users/me/blocked');
    return response.data;
  }

  async blockUser(userId: string) {
    const response = await this.client.post(`/users/${userId}/block`);
    return response.data;
  }

  async unblockUser(userId: string) {
    const response = await this.client.delete(`/users/${userId}/block`);
    return response.data;
  }

  // ===================== REPORT USER =====================

  async reportUser(userId: string, reason: string, details?: string) {
    const response = await this.client.post(`/report/user/${userId}`, { reason, details });
    return response.data;
  }

  // ===================== FEEDBACK =====================

  async submitFeedback(data: { message: string; appVersion?: string }) {
    const response = await this.client.post('/feedback', data);
    return response.data;
  }

  // ===================== ADMIN API =====================

  // Admin: Reports
  async getAdminReports(status: string = 'pending', targetType?: string) {
    const params: any = { status };
    if (targetType) params.target_type = targetType;
    const response = await this.client.get('/admin/reports', { params });
    return response.data;
  }

  async getPendingReportsCount() {
    const response = await this.client.get('/admin/reports/pending-count');
    return response.data as { count: number };
  }

  async getAdminActivity() {
    const response = await this.client.get('/admin/activity');
    return response.data as { activities: any[] };
  }

  async dismissReport(reportId: string) {
    const response = await this.client.post(`/admin/reports/${reportId}/dismiss`);
    return response.data;
  }

  async markReportReviewed(reportId: string) {
    const response = await this.client.post(`/admin/reports/${reportId}/reviewed`);
    return response.data;
  }

  // Admin: Problems
  async getReportedProblems() {
    const response = await this.client.get('/admin/reported-problems');
    return response.data;
  }

  async hideProblem(problemId: string) {
    const response = await this.client.post(`/admin/problems/${problemId}/hide`);
    return response.data;
  }

  async unhideProblem(problemId: string) {
    const response = await this.client.post(`/admin/problems/${problemId}/unhide`);
    return response.data;
  }

  async deleteProblemAdmin(problemId: string) {
    const response = await this.client.delete(`/admin/problems/${problemId}`);
    return response.data;
  }

  async pinProblem(problemId: string) {
    const response = await this.client.post(`/admin/problems/${problemId}/pin`);
    return response.data;
  }

  async unpinProblem(problemId: string) {
    const response = await this.client.post(`/admin/problems/${problemId}/unpin`);
    return response.data;
  }

  async markNeedsContext(problemId: string) {
    const response = await this.client.post(`/admin/problems/${problemId}/needs-context`);
    return response.data;
  }

  async clearNeedsContext(problemId: string) {
    const response = await this.client.post(`/admin/problems/${problemId}/clear-needs-context`);
    return response.data;
  }

  async mergeDuplicates(primaryId: string, duplicateIds: string[]) {
    const response = await this.client.post(`/admin/problems/${primaryId}/merge`, { duplicate_ids: duplicateIds });
    return response.data;
  }

  // Admin: Comments
  async getReportedComments() {
    const response = await this.client.get('/admin/reported-comments');
    return response.data;
  }

  async hideComment(commentId: string) {
    const response = await this.client.post(`/admin/comments/${commentId}/hide`);
    return response.data;
  }

  async unhideComment(commentId: string) {
    const response = await this.client.post(`/admin/comments/${commentId}/unhide`);
    return response.data;
  }

  async deleteCommentAdmin(commentId: string) {
    const response = await this.client.delete(`/admin/comments/${commentId}`);
    return response.data;
  }

  // Admin: Users
  async getAdminUsers(status?: string, role?: string, kind: 'accounts' | 'guests' | 'all' = 'accounts') {
    const params: any = { kind, limit: 100 };
    if (status) params.status = status;
    if (role) params.role = role;
    const response = await this.client.get('/admin/users', { params });
    return response.data as { users: any[]; total: number };
  }

  async getAdminUsersCount() {
    // People (not devices) a broadcast reaches: those with at least one active push token
    const response = await this.client.get('/admin/broadcast-stats');
    return { total_users: response.data.people_with_push ?? response.data.total_push_tokens ?? 0 };
  }

  // Admin: growth funnel and email health
  async getAdminFunnel(days: number = 14) {
    const response = await this.client.get('/admin/funnel', { params: { days } });
    return response.data;
  }

  async getAdminEmailStatus() {
    const response = await this.client.get('/admin/email/status');
    return response.data;
  }

  async sendAdminTestEmail() {
    const response = await this.client.post('/admin/email/test');
    return response.data as { sent: boolean; to: string; sender: string; error: string | null };
  }

  async getAdminUserDetail(userId: string) {
    const response = await this.client.get(`/admin/users/${userId}`);
    return response.data;
  }

  async banUser(userId: string) {
    const response = await this.client.post(`/admin/users/${userId}/ban`);
    return response.data;
  }

  async shadowbanUser(userId: string) {
    const response = await this.client.post(`/admin/users/${userId}/shadowban`);
    return response.data;
  }

  async unbanUser(userId: string) {
    const response = await this.client.post(`/admin/users/${userId}/unban`);
    return response.data;
  }

  // Admin: Analytics
  async getAdminAnalytics() {
    const response = await this.client.get('/admin/analytics');
    return response.data;
  }

  // Admin: Audit Log
  async getAuditLog(adminId?: string, action?: string) {
    const params: any = {};
    if (adminId) params.admin_id = adminId;
    if (action) params.action = action;
    const response = await this.client.get('/admin/audit-log', { params });
    return response.data;
  }

  // Admin: Feedback
  async getAdminFeedback(isRead?: string) {
    const params: any = {};
    if (isRead !== undefined) params.is_read = isRead;
    const response = await this.client.get('/admin/feedback', { params });
    return response.data;
  }

  async markFeedbackRead(feedbackId: string) {
    const response = await this.client.post(`/admin/feedback/${feedbackId}/read`);
    return response.data;
  }

  async markFeedbackUnread(feedbackId: string) {
    const response = await this.client.post(`/admin/feedback/${feedbackId}/unread`);
    return response.data;
  }

  async deleteFeedback(feedbackId: string) {
    const response = await this.client.delete(`/admin/feedback/${feedbackId}`);
    return response.data;
  }

  // ===================== GAMIFICATION =====================

  async getMyBadges() {
    const response = await this.client.get('/users/me/badges');
    return response.data;
  }

  async getUserBadges(userId: string) {
    const response = await this.client.get(`/users/${userId}/badges`);
    return response.data;
  }

  async getGamificationStats() {
    const response = await this.client.get('/users/me/gamification-stats');
    return response.data;
  }

  async trackVisit() {
    const response = await this.client.post('/users/me/visit');
    return response.data;
  }

  async getBadgeDefinitions() {
    const response = await this.client.get('/badges/definitions');
    return response.data;
  }

  async followUser(userId: string) {
    const response = await this.client.post(`/users/${userId}/follow`);
    return response.data;
  }

  async unfollowUser(userId: string) {
    const response = await this.client.delete(`/users/${userId}/follow`);
    return response.data;
  }

  async isFollowingUser(userId: string) {
    const response = await this.client.get(`/users/${userId}/is-following`);
    return response.data;
  }

  // ===================== COMMENT EDIT/DELETE =====================

  async editComment(commentId: string, content: string) {
    const response = await this.client.put(`/comments/${commentId}`, { content });
    return response.data;
  }

  async deleteComment(commentId: string) {
    const response = await this.client.delete(`/comments/${commentId}`);
    return response.data;
  }

  // ===================== COMMUNITIES =====================

  async joinCommunity(code: string) {
    const response = await this.client.post('/communities/join', { code });
    return response.data;
  }

  async switchCommunity(code: string) {
    const response = await this.client.post('/communities/switch', { code });
    return response.data;
  }

  async leaveCommunity() {
    const response = await this.client.delete('/communities/leave');
    return response.data;
  }

  async getCommunities(search?: string) {
    const params: any = {};
    if (search) params.search = search;
    const response = await this.client.get('/communities', { params });
    return response.data;
  }

  async getMyCommunity() {
    const response = await this.client.get('/communities/me');
    return response.data;
  }

  async getPopularCommunities(limit: number = 20) {
    const response = await this.client.get('/communities/popular', { params: { limit } });
    return response.data;
  }

  // ---- Communities v2 ----

  async getCommunitiesMine() {
    const response = await this.client.get('/communities/mine');
    return response.data;
  }

  async getCommunitiesExplore(search?: string, limit: number = 30, skip: number = 0) {
    const params: any = { limit, skip };
    if (search) params.search = search;
    const response = await this.client.get('/communities/explore', { params });
    return response.data;
  }

  async getCommunityBySlug(slug: string) {
    const response = await this.client.get(`/communities/by-slug/${slug}`);
    return response.data;
  }

  async accessCommunity(communityId: string, code?: string, key?: string) {
    const body: any = {};
    if (code) body.code = code;
    if (key) body.key = key;
    const response = await this.client.post(`/communities/${communityId}/access`, body);
    return response.data;
  }

  async leaveAccessCommunity(communityId: string) {
    const response = await this.client.delete(`/communities/${communityId}/access`);
    return response.data;
  }

  async getCommunitiesOwned() {
    const response = await this.client.get('/communities/owned');
    return response.data;
  }

  async checkCommunitySlugAvailable(slug: string) {
    const response = await this.client.get('/communities/slug-available', { params: { slug } });
    return response.data;
  }

  async createCommunityV2(payload: {
    name: string;
    description?: string;
    slug?: string; // generated from the name when omitted
    visibility: 'public' | 'unlisted' | 'private';
    read_mode?: 'everyone' | 'owner';
    prompt?: string; // custom question for the invite card and web page
    access_code?: string;
    owner_email?: string;
  }) {
    const response = await this.client.post('/communities', payload);
    return response.data;
  }

  async updateCommunity(communityId: string, payload: {
    name?: string;
    description?: string;
    slug?: string;
    visibility?: 'public' | 'unlisted' | 'private';
    read_mode?: 'everyone' | 'owner';
    prompt?: string; // custom question for the invite card and web page
    access_code?: string;
    owner_email?: string;
  }) {
    const response = await this.client.patch(`/communities/${communityId}`, payload);
    return response.data;
  }

  async deleteCommunity(communityId: string) {
    const response = await this.client.delete(`/communities/${communityId}`);
    return response.data;
  }

  async getCommunityDashboard(communityId: string, days: number = 90, limit: number = 50, skip: number = 0, sort: 'new' | 'top' = 'new') {
    const response = await this.client.get(`/communities/${communityId}/dashboard`, {
      params: { days, limit, skip, sort },
    });
    return response.data;
  }


  async getCommunity(communityId: string) {
    const response = await this.client.get(`/communities/${communityId}`);
    return response.data;
  }

  async requestCommunity(email: string, communityName: string, description?: string) {
    const response = await this.client.post('/community-requests', {
      email,
      community_name: communityName,
      description
    });
    return response.data;
  }

  async requestJoinCommunity(communityId: string, message?: string) {
    const response = await this.client.post(`/communities/${communityId}/request-join`, {
      message
    });
    return response.data;
  }

  // A read-only key for the iPhone widget (private communities)
  async getWidgetToken(communityId: string): Promise<string | null> {
    const response = await this.client.post(`/communities/${communityId}/widget-token`);
    return response.data?.token || null;
  }

  async getAccessRequests(communityId: string) {
    const response = await this.client.get(`/communities/${communityId}/access-requests`);
    return response.data;
  }

  async decideAccessRequest(communityId: string, requestId: string, decision: 'approve' | 'decline') {
    const response = await this.client.post(`/communities/${communityId}/access-requests/${requestId}/${decision}`);
    return response.data;
  }

  async getLocalFeed(communityId: string, sortBy: string = 'trending', skip: number = 0) {
    const params: any = { feed: 'local', community_id: communityId, sort_by: sortBy, skip, limit: 50 };
    const response = await this.client.get('/problems', { params });
    return response.data;
  }

  // Admin Communities
  async adminCreateCommunity(name: string, code: string, moderatorEmail: string) {
    const response = await this.client.post('/admin/communities', {
      name,
      code,
      moderator_email: moderatorEmail
    });
    return response.data;
  }

  async adminUpdateCommunityCode(communityId: string, newCode: string) {
    const response = await this.client.put(`/admin/communities/${communityId}/code`, {
      new_code: newCode
    });
    return response.data;
  }

  async adminGetCommunities(search?: string) {
    const params: any = {};
    if (search) params.search = search;
    const response = await this.client.get('/admin/communities', { params });
    return response.data;
  }

  async getPosterLink(communityId: string): Promise<string> {
    const response = await this.client.post(`/communities/${communityId}/poster-link`);
    return response.data.url;
  }

  async adminGetFlyerCommunities() {
    const response = await this.client.get('/admin/flyer-communities');
    return response.data;
  }

  async adminMarkFlyerPrinted(communityId: string) {
    const response = await this.client.post(`/admin/flyer-communities/${communityId}/printed`);
    return response.data;
  }

  async adminGetCommunityRequests() {
    const response = await this.client.get('/admin/community-requests');
    return response.data;
  }

  async adminGetJoinRequests(communityId: string) {
    const response = await this.client.get(`/admin/communities/${communityId}/join-requests`);
    return response.data;
  }

  async adminUpdateJoinRequest(communityId: string, requestId: string, status: string) {
    const response = await this.client.put(`/admin/communities/${communityId}/join-requests/${requestId}`, { status });
    return response.data;
  }

  async adminDismissCommunityRequest(requestId: string) {
    const response = await this.client.put(`/admin/community-requests/${requestId}`, { status: 'dismissed' });
    return response.data;
  }

  async adminGetCommunityMembers(communityId: string, search: string = '', skip: number = 0, limit: number = 50) {
    const response = await this.client.get(`/admin/communities/${communityId}/members`, { params: { search, skip, limit } });
    return response.data;
  }

  async adminExportCommunityData(communityId: string, period: string = 'all') {
    const response = await this.client.get(`/admin/communities/${communityId}/export`, {
      params: { period }
    });
    return response.data;
  }

  async adminUploadCommunityAvatar(communityId: string, base64Image: string, mimeType: string = 'image/jpeg') {
    const response = await this.client.post(`/admin/communities/${communityId}/avatar`, {
      image: base64Image,
      mimeType
    });
    return response.data;
  }

  // ===================== ADMIN BROADCAST =====================

  // `language`: only people using that language (the text is written in one language); empty: everyone
  async broadcastNotification(title: string, body: string, language?: Language | '') {
    const response = await this.client.post('/admin/broadcast-notification', { title, body, ...(language ? { language } : {}) });
    return response.data;
  }

  async getBroadcastHistory() {
    const response = await this.client.get('/admin/broadcast-history');
    return response.data;
  }

  async getBroadcastStats() {
    const response = await this.client.get('/admin/broadcast-stats');
    return response.data;
  }
}

export const api = new ApiService();
