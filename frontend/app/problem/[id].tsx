import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  TextInput,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  ActivityIndicator,
  Share,
  Alert,
  Image,
  Modal,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { formatTimeAgo } from '@/src/utils/formatTimeAgo';
import { colors, radius, fonts} from '@/src/theme/colors';
import { showToast } from '@/src/services/toast';
import { api } from '@/src/services/api';
import { useAuth } from '@/src/context/AuthContext';
import ScreenHeader from '@/src/components/ui/ScreenHeader';
import { GlassIconGroup, GlassSurface } from '@/src/components/ui/Glass';
import Button from '@/src/components/ui/Button';
import CategoryChip from '@/src/components/ui/CategoryChip';
import { EmptyState, SkeletonCards } from '@/src/components/ui/States';
import { showActionSheet, SheetOption } from '@/src/components/ui/ActionSheet';
import { tapHaptic } from '@/src/services/haptics';
import { useBadges } from '@/src/contexts/BadgeContext';
import Toast from 'react-native-root-toast';
import { Trans, useTranslation } from 'react-i18next';
import { REPORT_REASONS, frequencyKey } from '@/src/i18n/labels';

const COMMENT_CHIPS = [
  'frikt.detail.chipIRelate',
  'frikt.detail.chipOneThingITried',
  'frikt.detail.chipHaveYouTried',
] as const;


// Must match the server's minimum (CommentCreate.content min_length)
const MIN_COMMENT_LENGTH = 2; // short replies like "Same!" are welcome

export default function ProblemDetail() {
  const { t } = useTranslation();
  const { id, justPosted } = useLocalSearchParams<{ id: string; justPosted?: string }>();
  const router = useRouter();
  // The comment box is pinned to the bottom (position: absolute), which KeyboardAvoidingView
  // does not move: lift it by the keyboard height ourselves.
  const insets = useSafeAreaInsets();
  const [keyboardHeight, setKeyboardHeight] = useState(0);
  useEffect(() => {
    const show = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow', (e) => setKeyboardHeight(e.endCoordinates.height));
    const hide = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide', () => setKeyboardHeight(0));
    return () => { show.remove(); hide.remove(); };
  }, []);
  const { user, isAdmin, isGuest } = useAuth();
  const { showCelebration } = useBadges();
  
  const [problem, setProblem] = useState<any>(null);
  const [comments, setComments] = useState<any[]>([]);
  const [relatedProblems, setRelatedProblems] = useState<any[]>([]); // kept for backwards compat; unused
  const [isLoading, setIsLoading] = useState(true);
  // true when the frikt couldn't be loaded because of the connection or the server (not "deleted")
  const [loadFailed, setLoadFailed] = useState(false);
  const [commentText, setCommentText] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [showReportModal, setShowReportModal] = useState(false);
  const [reportTarget, setReportTarget] = useState<{type: 'frikt' | 'comment', id: string} | null>(null);
  const [selectedReason, setSelectedReason] = useState('');
  const [isReporting, setIsReporting] = useState(false);
  
  // Comment edit/delete state
  const [editingCommentId, setEditingCommentId] = useState<string | null>(null);
  const [editedContent, setEditedContent] = useState('');
  const [commentMenuId, setCommentMenuId] = useState<string | null>(null);
  
  // Reply state
  const [replyingTo, setReplyingTo] = useState<{
    commentId: string;
    userId: string;
    userName: string;
  } | null>(null);
  const [expandedReplies, setExpandedReplies] = useState<Set<string>>(new Set());

  // Apply a change to a comment wherever it lives: top level or inside a parent's replies.
  const updateCommentById = (list: any[], commentId: string, updater: (c: any) => any) =>
    list.map(c => {
      if (c.id === commentId) return updater(c);
      if (c.replies?.some((r: any) => r.id === commentId)) {
        return { ...c, replies: c.replies.map((r: any) => (r.id === commentId ? updater(r) : r)) };
      }
      return c;
    });

  const loadData = async () => {
    if (!id) return;
    setLoadFailed(false);
    
    try {
      const [problemData, commentsData] = await Promise.all([
        api.getProblem(id),
        api.getComments(id),
      ]);
      setProblem(problemData);
      setComments(commentsData);
      
      // Show celebration modal if new badges were awarded
      if (problemData.newly_awarded_badges && problemData.newly_awarded_badges.length > 0) {
        showCelebration(problemData.newly_awarded_badges);
      }
    } catch (error: any) {
      console.error('Error loading problem:', error);
      const status = error?.response?.status;
      // 404 / 403: it's gone or not for this person. Anything else: try again.
      if (status !== 404 && status !== 403) setLoadFailed(true);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [id]);

  // Check if current user is the owner
  const isOwner = user && problem && user.id === problem.user_id;
  // The owner of the community this frikt was posted in can moderate it
  const isCommunityOwner = !!problem?.viewer_is_community_owner;

  const handleRelate = async () => {
    if (!problem) return;
    
    // Optimistic update
    const wasRelated = problem.user_has_related;
    setProblem({ 
      ...problem, 
      user_has_related: !wasRelated, 
      relates_count: wasRelated ? problem.relates_count - 1 : problem.relates_count + 1 
    });

    try {
      if (wasRelated) {
        await api.unrelateToProblem(problem.id);
      } else {
        const response = await api.relateToProblem(problem.id);
        
        // Show celebration if badges were awarded
        if (response.newly_awarded_badges && response.newly_awarded_badges.length > 0) {
          showCelebration(response.newly_awarded_badges);
        }
      }
    } catch (error) {
      // Rollback
      setProblem({ 
        ...problem, 
        user_has_related: wasRelated, 
        relates_count: problem.relates_count 
      });
      showToast(t('frikt.detail.failedToUpdate'), true);
    }
  };

  const handleSave = async () => {
    if (!problem) return;
    
    // Optimistic update
    const wasSaved = problem.user_has_saved;
    setProblem({ ...problem, user_has_saved: !wasSaved });

    try {
      if (wasSaved) {
        await api.unsaveProblem(problem.id);
        showToast(t('frikt.detail.removedFromSaved'));
      } else {
        await api.saveProblem(problem.id);
        showToast(t('frikt.detail.saved'));
      }
    } catch (error) {
      setProblem({ ...problem, user_has_saved: wasSaved });
      showToast(t('frikt.detail.failedToSave'), true);
    }
  };

  const handleFollow = async () => {
    if (!problem) return;
    
    // Optimistic update
    const wasFollowing = problem.user_is_following;
    setProblem({ ...problem, user_is_following: !wasFollowing });

    try {
      if (wasFollowing) {
        await api.unfollowProblem(problem.id);
        showToast(t('frikt.detail.unfollowed'));
      } else {
        await api.followProblem(problem.id);
        showToast(t('frikt.detail.followingWellTellYouAbout'));
      }
    } catch (error) {
      setProblem({ ...problem, user_is_following: wasFollowing });
      showToast(t('frikt.detail.failedToUpdate'), true);
    }
  };

  const handleShare = async () => {
    if (!problem) return;
    
    // Global frikts have their own page; community frikts link to the community
    const url = !problem.is_local
      ? `https://frikt.com/f/${problem.id}`
      : problem.community_slug
        ? `https://frikt.com/${problem.community_slug}`
        : '';
    try {
      await Share.share({
        message: url ? t('frikt.card.shareText', { title: problem.title, url }) : t('frikt.detail.shareTextNoLink', { title: problem.title }),
      });
    } catch (error) {
      console.error('Error sharing:', error);
    }
  };

  const handleReportFrikt = () => {
    if (!problem) return;
    setReportTarget({ type: 'frikt', id: problem.id });
    setSelectedReason('');
    setShowReportModal(true);
  };

  const handleReportComment = (commentId: string) => {
    setReportTarget({ type: 'comment', id: commentId });
    setSelectedReason('');
    setShowReportModal(true);
  };

  const submitReport = async () => {
    if (!reportTarget || !selectedReason) return;
    
    setIsReporting(true);
    try {
      if (reportTarget.type === 'frikt') {
        await api.reportProblemWithReason(reportTarget.id, selectedReason);
      } else {
        await api.reportCommentWithReason(reportTarget.id, selectedReason);
      }
      setShowReportModal(false);
      setReportTarget(null);
      setSelectedReason('');
      showToast(t('frikt.detail.reportSentThanks'));
    } catch (error: any) {
      const message = error.response?.data?.detail || t('frikt.detail.failedToReport');
      showToast(message, true);
    } finally {
      setIsReporting(false);
    }
  };

  const handleEdit = () => {
    router.push(`/edit-problem?id=${problem.id}`);
  };

  const handleCommunityRemove = () => {
    const remove = async (blockAuthor: boolean) => {
      try {
        await api.ownerRemoveFrikt(problem.community_id, problem.id, blockAuthor);
        showToast(blockAuthor ? t('frikt.detail.friktAndAuthorRemoved') : t('frikt.detail.friktRemoved'));
        router.back();
      } catch (error: any) {
        showToast(error?.response?.data?.detail || t('frikt.detail.couldNotRemoveIt'), true);
      }
    };
    Alert.alert(
      t('frikt.detail.removeFromYourCommunity'),
      t('frikt.detail.itWillBeHiddenFor'),
      [
        { text: t('common.cancel'), style: 'cancel' },
        { text: t('frikt.detail.removeFrikt'), style: 'destructive', onPress: () => remove(false) },
        { text: t('frikt.detail.removeFriktAndAuthor'), style: 'destructive', onPress: () => remove(true) },
      ]
    );
  };

  const handleDeleteProblem = () => {
    Alert.alert(
      t('frikt.detail.deleteFrikt'),
      t('frikt.detail.areYouSureYouWant'),
      [
        { text: t('common.cancel'), style: 'cancel' },
        {
          text: t('common.delete'),
          style: 'destructive',
          onPress: async () => {
            try {
              if (isAdmin) {
                await api.deleteProblemAdmin(problem.id);
              } else {
                await api.deleteProblem(problem.id);
              }
              showToast(t('frikt.detail.friktDeleted'));
              router.back();
            } catch (error) {
              showToast(t('frikt.detail.failedToDeleteFrikt'), true);
            }
          },
        },
      ]
    );
  };

  const handleAddComment = async () => {
    if (!commentText.trim() || commentText.trim().length < MIN_COMMENT_LENGTH) {
      showToast(t('frikt.detail.commentMinLength', { min: MIN_COMMENT_LENGTH }), true);
      return;
    }
    
    setIsSubmitting(true);
    try {
      const response = await api.createComment(
        id!, 
        commentText.trim(),
        replyingTo?.commentId,
        replyingTo?.userId
      );
      
      if (replyingTo) {
        // This is a reply - add to parent's replies array
        setComments(prevComments => prevComments.map(c => {
          if (c.id === replyingTo.commentId) {
            return {
              ...c,
              replies: [...(c.replies || []), response],
              reply_count: (c.reply_count || 0) + 1
            };
          }
          return c;
        }));
        // Auto-expand replies for the parent comment
        setExpandedReplies(prev => new Set(prev).add(replyingTo.commentId));
        setReplyingTo(null);
      } else {
        // This is a top-level comment
        setComments([response, ...comments]);
      }
      
      setCommentText('');
      setProblem({ ...problem, comments_count: problem.comments_count + 1 });
      showToast(replyingTo ? t('frikt.detail.replyAdded') : t('frikt.detail.commentAdded'));
      
      // Show celebration if badges were awarded
      if (response.newly_awarded_badges && response.newly_awarded_badges.length > 0) {
        showCelebration(response.newly_awarded_badges);
      }
    } catch (error: any) {
      const detail = error?.response?.data?.detail;
      if (error?.response?.status === 400 && detail) {
        showToast(detail, true);
      } else {
        showToast(t('frikt.detail.failedToAddComment'), true);
      }
    } finally {
      setIsSubmitting(false);
    }
  };
  
  const handleReply = (comment: any) => {
    setReplyingTo({
      commentId: comment.parent_comment_id || comment.id, // Flatten: always reply to top-level
      userId: comment.user_id,
      userName: comment.user_name
    });
    setCommentMenuId(null);
  };
  
  const cancelReply = () => {
    setReplyingTo(null);
  };
  
  const toggleReplies = (commentId: string) => {
    setExpandedReplies(prev => {
      const next = new Set(prev);
      if (next.has(commentId)) {
        next.delete(commentId);
      } else {
        next.add(commentId);
      }
      return next;
    });
  };

  const handleHelpful = async (commentId: string, isHelpful: boolean) => {
    try {
      if (isHelpful) {
        await api.unmarkHelpful(commentId);
      } else {
        await api.markHelpful(commentId);
      }
      setComments(prev => updateCommentById(prev, commentId, c => ({
        ...c,
        user_marked_helpful: !isHelpful,
        helpful_count: isHelpful ? c.helpful_count - 1 : c.helpful_count + 1,
      })));
    } catch (error) {
      console.error('Error toggling helpful:', error);
    }
  };

  const insertChip = (chip: string) => {
    setCommentText(commentText + chip + ' ');
  };

  // Comment edit/delete handlers
  const handleEditComment = (comment: any) => {
    setEditingCommentId(comment.id);
    setEditedContent(comment.content);
    setCommentMenuId(null);
  };

  const handleSaveEdit = async (commentId: string) => {
    if (editedContent.trim().length < MIN_COMMENT_LENGTH) {
      showToast(t('frikt.detail.commentMinLength', { min: MIN_COMMENT_LENGTH }), true);
      return;
    }

    try {
      await api.editComment(commentId, editedContent.trim());
      const newContent = editedContent.trim();
      setComments(prev => updateCommentById(prev, commentId, c => ({
        ...c, content: newContent, edited_at: new Date().toISOString(),
      })));
      setEditingCommentId(null);
      setEditedContent('');
      Toast.show(t('frikt.detail.commentUpdated'), { duration: Toast.durations.SHORT });
    } catch (error: any) {
      const detail = error?.response?.data?.detail;
      if (error?.response?.status === 400 && detail) {
        showToast(detail, true);
      } else {
        showToast(t('frikt.detail.couldntUpdateCommentTryAgain'), true);
      }
    }
  };

  const handleDeleteComment = (commentId: string) => {
    setCommentMenuId(null);
    
    if (Platform.OS === 'web') {
      const confirmed = window.confirm(t('frikt.detail.deleteThisComment'));
      if (confirmed) {
        performDeleteComment(commentId);
      }
    } else {
      Alert.alert(
        t('frikt.detail.deleteComment'),
        t('frikt.detail.areYouSureYouWant2'),
        [
          { text: t('common.cancel'), style: 'cancel' },
          {
            text: t('common.delete'),
            style: 'destructive',
            onPress: () => performDeleteComment(commentId),
          },
        ]
      );
    }
  };

  const performDeleteComment = async (commentId: string) => {
    try {
      const result = await api.deleteComment(commentId);
      if (result?.soft_deleted) {
        // Server kept the comment because it has replies: show it as deleted, keep the replies
        setComments(prev => updateCommentById(prev, commentId, c => ({
          ...c, content: '[deleted]', user_name: '[deleted]',
        })));
      } else {
        setComments(prev => prev
          .filter(c => c.id !== commentId)
          .map(c => c.replies?.some((r: any) => r.id === commentId)
            ? {
                ...c,
                replies: c.replies.filter((r: any) => r.id !== commentId),
                reply_count: Math.max(0, (c.reply_count || c.replies.length) - 1),
              }
            : c));
        if (problem) {
          setProblem({ ...problem, comments_count: Math.max(0, problem.comments_count - 1) });
        }
      }
      Toast.show(t('frikt.detail.commentDeleted'), { duration: Toast.durations.SHORT });
    } catch (error) {
      showToast(t('frikt.detail.couldntDeleteCommentTryAgain'), true);
    }
  };

  if (isLoading) {
    return (
      <SafeAreaView style={styles.container} edges={['top']}>
        <ScreenHeader />
        <SkeletonCards count={2} />
      </SafeAreaView>
    );
  }

  if (!problem && loadFailed) {
    return (
      <SafeAreaView style={styles.container} edges={['top']}>
        <ScreenHeader />
        <EmptyState
          title={t('frikt.detail.couldntLoadThisFrikt')}
          message={t('frikt.detail.checkYourConnectionAndTry')}
          actionTitle={t('common.tryAgain')}
          onAction={() => {
            setIsLoading(true);
            loadData();
          }}
        />
      </SafeAreaView>
    );
  }

  if (!problem) {
    return (
      <SafeAreaView style={styles.container} edges={['top']}>
        <ScreenHeader />
        <EmptyState
          title={t('frikt.detail.thisFriktIsntHereAnymore')}
          message={t('frikt.detail.itMayHaveBeenDeleted')}
          actionTitle={t('common.goBack')}
          onAction={() => router.back()}
        />
      </SafeAreaView>
    );
  }

  const timeAgo = formatTimeAgo(problem.created_at);
    // Zeros aren't shown: "0 Relates, 0 Comments" on a new frikt says nothing
  const stats = [
    ...(problem.relates_count > 0 ? [{ value: String(problem.relates_count), label: t('frikt.detail.statRelates', { count: problem.relates_count }) }] : []),
    ...(problem.comments_count > 0 ? [{ value: String(problem.comments_count), label: t('frikt.detail.statComments', { count: problem.comments_count }) }] : []),
    ...(problem.frequency ? [{ value: frequencyKey(problem.frequency) ? t(frequencyKey(problem.frequency)!) : problem.frequency, label: t('frikt.detail.howOften') }] : []),
    ...(problem.pain_level ? [{ value: `${problem.pain_level}/5`, label: t('frikt.detail.pain') }] : []),
  ];

  const openMore = () => {
    const options: SheetOption[] = [];
    if (user) {
      options.push({ label: problem.user_is_following ? t('frikt.detail.stopFollowing') : t('frikt.detail.followUpdates'), onPress: handleFollow });
    }
    if (isOwner || isAdmin) {
      options.push({ label: t('frikt.detail.editFrikt'), onPress: handleEdit });
      options.push({ label: t('frikt.detail.deleteFrikt'), destructive: true, onPress: handleDeleteProblem });
    }
    if (isCommunityOwner && !isOwner && !isAdmin) {
      options.push({ label: t('frikt.detail.removeFromCommunity'), destructive: true, onPress: handleCommunityRemove });
    }
    if (!isOwner && !isAdmin && !isCommunityOwner) {
      options.push({ label: t('common.report'), destructive: true, onPress: handleReportFrikt });
    }
    showActionSheet(options);
  };

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <KeyboardAvoidingView
        style={styles.keyboardView}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <ScreenHeader
          right={
            <GlassIconGroup
              items={[
                ...(problem.is_local && !problem.community_slug ? [] : [{ icon: 'share-outline' as const, label: t('common.share'), onPress: handleShare }]),
                { icon: 'ellipsis-horizontal' as const, label: t('frikt.detail.more'), onPress: openMore, testID: 'frikt-more' },
              ]}
            />
          }
        />

        <ScrollView style={styles.content} contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled">
          {justPosted && isOwner && !(problem.is_local && !problem.community_slug) ? (
            <View style={styles.postedCard} testID="just-posted-card">
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Ionicons name="checkmark-circle" size={22} color={colors.green} />
                <Text style={styles.postedTitle}>{t('frikt.detail.posted')}</Text>
              </View>
              <Text style={styles.postedText}>{t('frikt.detail.askYourFriendsIfIt')}</Text>
              <Button title={t('common.share')} icon="share-outline" onPress={handleShare} size="medium" style={{ marginTop: 12 }} testID="just-posted-share" />
              {isGuest ? (
                <View style={styles.postedSave} testID="just-posted-save-card">
                  <Text style={styles.postedText}>
                    {t('frikt.detail.postedAsSave', { name: user?.displayName })}
                  </Text>
                  <Button title={t('frikt.detail.saveAccount')} variant="secondary" size="medium" onPress={() => router.push('/(auth)/register')} style={{ marginTop: 10, alignSelf: 'flex-start' }} testID="just-posted-save" />
                </View>
              ) : null}
            </View>
          ) : null}

          {/* Category, author, time */}
          <View style={styles.metaRow}>
            <CategoryChip categoryId={problem.category_id} name={problem.category_name} />
            <Text style={styles.metaText} numberOfLines={2}>
              <Trans
                i18nKey="frikt.detail.postedBy"
                values={{ name: problem.user_name || t('frikt.detail.anonymous') }}
                components={{
                  author: (
                    <Text
                      style={styles.metaLink}
                      onPress={() => router.push(`/user/${problem.user_id}`)}
                      accessibilityRole="link"
                    />
                  ),
                }}
              />
              {' · '}{timeAgo}
            </Text>
          </View>
          {problem.is_local && problem.community_name ? (
            <Text style={styles.communityLine}>{t('frikt.detail.inCommunity', { name: problem.community_name })}</Text>
          ) : null}

          <Text style={styles.title} accessibilityRole="header">{problem.title}</Text>
          {problem.when_happens ? <Text style={styles.body}>{problem.when_happens}</Text> : null}
          {problem.who_affected ? (
            <Text style={styles.body}><Text style={styles.bodyLabel}>{t('frikt.detail.whoItAffects')} </Text>{problem.who_affected}</Text>
          ) : null}
          {problem.what_tried ? (
            <Text style={styles.body}><Text style={styles.bodyLabel}>{t('frikt.detail.whatTheyveTried')} </Text>{problem.what_tried}</Text>
          ) : null}

          {/* Signal summary: only what this frikt has */}
          {stats.length > 0 ? (
            <View style={styles.statsCard}>
              {stats.map((st, i) => (
                <View key={st.label} style={[styles.statItem, i > 0 && styles.statDivider]}>
                  <Text style={styles.statValue} numberOfLines={1}>{st.value}</Text>
                  <Text style={styles.statLabel} numberOfLines={1}>{st.label}</Text>
                </View>
              ))}
            </View>
          ) : null}

          {/* I Relate + Save. Nobody can relate to their own frikt (the server says no), so
              the owner just sees the counts above. */}
          {!isOwner ? (
          <View style={styles.primaryRow}>
            <Button
              title={problem.user_has_related ? t('frikt.detail.youRelate') : t('frikt.detail.iRelate')}
              icon={problem.user_has_related ? 'heart' : 'heart'}
              variant={problem.user_has_related ? 'tinted' : 'primary'}
              onPress={() => {
                tapHaptic();
                handleRelate();
              }}
              style={{ flex: 1 }}
              accessibilityLabel={problem.user_has_related ? t('frikt.detail.youRelateTapToUndo') : t('frikt.detail.iRelate2')}
              testID="relate-button"
            />
            <TouchableOpacity
              style={styles.saveCircle}
              onPress={() => {
                tapHaptic();
                handleSave();
              }}
              accessibilityRole="button"
              accessibilityLabel={problem.user_has_saved ? t('frikt.detail.savedTapToRemove') : t('common.save')}
              accessibilityState={{ selected: !!problem.user_has_saved }}
              testID="save-button"
            >
              <Ionicons name={problem.user_has_saved ? 'bookmark' : 'bookmark-outline'} size={22} color={colors.coral} />
            </TouchableOpacity>
          </View>
          ) : null}

          {/* Comments */}
          <View style={styles.commentsSection}>
            <Text style={styles.sectionTitle} accessibilityRole="header">{t('frikt.detail.comments')}</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -20 }} contentContainerStyle={styles.chipRow} keyboardShouldPersistTaps="handled">
              {COMMENT_CHIPS.map((chipKey) => (
                <TouchableOpacity key={chipKey} style={styles.chip} onPress={() => insertChip(t(chipKey))} accessibilityRole="button">
                  <Text style={styles.chipText}>{t(chipKey)}</Text>
                </TouchableOpacity>
              ))}
            </ScrollView>

            {/* Comments List */}
            {comments.length === 0 ? (
              <View style={styles.noComments}>
                <Text style={styles.noCommentsText}>{t('frikt.detail.noCommentsYet')}</Text>
                <Text style={styles.noCommentsHint}>{t('frikt.detail.beTheFirstToShare')}</Text>
              </View>
            ) : (
              <View style={styles.commentsCard}>
              {comments.map((comment, ci) => (
                <View key={comment.id} style={[styles.commentCard, ci > 0 && styles.commentDivider]}>
                  {/* Top-level comment */}
                  <View style={styles.commentHeader}>
                    <TouchableOpacity 
                      style={styles.commentAvatar}
                      onPress={() => router.push(`/user/${comment.user_id}`)}
                    >
                      <Text style={styles.commentAvatarText}>
                        {comment.user_name.charAt(0).toUpperCase()}
                      </Text>
                    </TouchableOpacity>
                    <View style={styles.commentMeta}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                        <Text style={styles.commentAuthor}>{comment.user_name}</Text>
                        {problem.is_local && comment.is_community_member === false && comment.content !== '[deleted]' && (
                          <View style={{ backgroundColor: colors.border, paddingHorizontal: 6, paddingVertical: 2, borderRadius: 4 }}>
                            <Text style={{ fontSize: 11, color: colors.textMuted }}>{t('frikt.detail.visitor')}</Text>
                          </View>
                        )}
                      </View>
                      <Text style={styles.commentTime}>
                        {formatTimeAgo(comment.created_at)}
                        {comment.edited_at && ' (edited)'}
                      </Text>
                    </View>
                    
                    {/* Menu for comment author */}
                    {user && (comment.user_id === user.id || isCommunityOwner) && comment.content !== '[deleted]' && (
                      <View style={styles.commentMenuContainer}>
                        <TouchableOpacity
                          style={styles.commentMenuButton}
                          onPress={() => setCommentMenuId(commentMenuId === comment.id ? null : comment.id)}
                          data-testid={`comment-menu-${comment.id}`}
                        >
                          <Ionicons name="ellipsis-horizontal" size={18} color={colors.textMuted} />
                        </TouchableOpacity>
                        
                        {commentMenuId === comment.id && (
                          <View style={styles.commentMenuDropdown}>
                            {comment.user_id === user.id && (
                            <TouchableOpacity
                              style={styles.commentMenuItem}
                              onPress={() => handleEditComment(comment)}
                              data-testid={`edit-comment-${comment.id}`}
                            >
                              <Ionicons name="pencil-outline" size={16} color={colors.textSecondary} />
                              <Text style={styles.commentMenuText}>{t('common.edit')}</Text>
                            </TouchableOpacity>
                            )}
                            <TouchableOpacity
                              style={[styles.commentMenuItem, styles.commentMenuItemDanger]}
                              onPress={() => handleDeleteComment(comment.id)}
                              data-testid={`delete-comment-${comment.id}`}
                            >
                              <Ionicons name="trash-outline" size={16} color={colors.error} />
                              <Text style={[styles.commentMenuText, styles.commentMenuTextDanger]}>{comment.user_id === user.id ? t('common.delete') : t('common.remove')}</Text>
                            </TouchableOpacity>
                          </View>
                        )}
                      </View>
                    )}
                  </View>
                  
                  {/* Edit mode or display content */}
                  {editingCommentId === comment.id ? (
                    <View style={styles.editCommentContainer}>
                      <TextInput
                        style={styles.editCommentInput}
                        value={editedContent}
                        onChangeText={setEditedContent}
                        multiline
                        autoFocus
                      />
                      <View style={styles.editCommentActions}>
                        <TouchableOpacity
                          style={styles.editCancelButton}
                          onPress={() => {
                            setEditingCommentId(null);
                            setEditedContent('');
                          }}
                        >
                          <Text style={styles.editCancelText}>{t('common.cancel')}</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          style={styles.editSaveButton}
                          onPress={() => handleSaveEdit(comment.id)}
                        >
                          <Text style={styles.editSaveText}>{t('common.save')}</Text>
                        </TouchableOpacity>
                      </View>
                    </View>
                  ) : (
                    <Text style={[
                      styles.commentContent,
                      comment.content === '[deleted]' && styles.deletedContent
                    ]}>
                      {comment.content}
                    </Text>
                  )}
                  
                  {/* Action row: Helpful + Reply */}
                  <View style={styles.commentActions}>
                    <TouchableOpacity 
                      style={styles.helpfulButton}
                      onPress={() => handleHelpful(comment.id, comment.user_marked_helpful)}
                    >
                      <Ionicons 
                        name={comment.user_marked_helpful ? 'thumbs-up' : 'thumbs-up-outline'} 
                        size={16} 
                        color={comment.user_marked_helpful ? colors.accent : colors.textMuted} 
                      />
                      <Text style={[
                        styles.helpfulText,
                        comment.user_marked_helpful && styles.helpfulTextActive
                      ]}>
                        {t('frikt.detail.helpful')}{comment.helpful_count ? ` · ${comment.helpful_count}` : ''}
                      </Text>
                    </TouchableOpacity>
                    
                    {/* Reply button */}
                    {comment.content !== '[deleted]' && (
                      <TouchableOpacity 
                        style={styles.replyButton}
                        onPress={() => handleReply(comment)}
                        data-testid={`reply-btn-${comment.id}`}
                      >
                        <Ionicons name="arrow-undo-outline" size={16} color={colors.textMuted} />
                        <Text style={styles.replyButtonText}>{t('frikt.detail.reply')}</Text>
                      </TouchableOpacity>
                    )}
                  </View>
                  
                  {/* Replies section */}
                  {comment.replies && comment.replies.length > 0 && (
                    <View style={styles.repliesContainer}>
                      {/* Show/Hide replies toggle */}
                      {comment.replies.length > 3 && !expandedReplies.has(comment.id) && (
                        <TouchableOpacity 
                          style={styles.viewRepliesButton}
                          onPress={() => toggleReplies(comment.id)}
                        >
                          <Text style={styles.viewRepliesText}>
                            {t('frikt.detail.viewReplies', { count: comment.replies.length })}
                          </Text>
                          <Ionicons name="chevron-down" size={16} color={colors.coral} />
                        </TouchableOpacity>
                      )}
                      
                      {/* Render replies (first 3 or all if expanded) */}
                      {(expandedReplies.has(comment.id) ? comment.replies : comment.replies.slice(0, 3)).map((reply: any) => (
                        <View key={reply.id} style={styles.replyCard}>
                          <View style={styles.replyHeader}>
                            <TouchableOpacity 
                              style={styles.replyAvatar}
                              onPress={() => router.push(`/user/${reply.user_id}`)}
                            >
                              <Text style={styles.replyAvatarText}>
                                {reply.user_name.charAt(0).toUpperCase()}
                              </Text>
                            </TouchableOpacity>
                            <View style={styles.replyMeta}>
                              <View style={styles.replyNameRow}>
                                <Text style={styles.replyAuthor}>{reply.user_name}</Text>
                                {problem.is_local && reply.is_community_member === false && reply.content !== '[deleted]' && (
                                  <View style={{ backgroundColor: colors.border, paddingHorizontal: 6, paddingVertical: 2, borderRadius: 4 }}>
                                    <Text style={{ fontSize: 11, color: colors.textMuted }}>{t('frikt.detail.visitor')}</Text>
                                  </View>
                                )}
                                {reply.reply_to_user_name && (
                                  <Text style={styles.replyToIndicator}>
                                    ↩ @{reply.reply_to_user_name}
                                  </Text>
                                )}
                              </View>
                              <Text style={styles.replyTime}>
                                {formatTimeAgo(reply.created_at)}
                              </Text>
                            </View>
                            
                            {/* Menu for reply author */}
                            {user && (reply.user_id === user.id || isCommunityOwner) && reply.content !== '[deleted]' && (
                              <View style={styles.commentMenuContainer}>
                                <TouchableOpacity
                                  style={styles.commentMenuButton}
                                  onPress={() => setCommentMenuId(commentMenuId === reply.id ? null : reply.id)}
                                >
                                  <Ionicons name="ellipsis-horizontal" size={16} color={colors.textMuted} />
                                </TouchableOpacity>
                                
                                {commentMenuId === reply.id && (
                                  <View style={styles.commentMenuDropdown}>
                                    {reply.user_id === user.id && (
                                    <TouchableOpacity
                                      style={styles.commentMenuItem}
                                      onPress={() => handleEditComment(reply)}
                                    >
                                      <Ionicons name="pencil-outline" size={14} color={colors.textSecondary} />
                                      <Text style={styles.commentMenuText}>{t('common.edit')}</Text>
                                    </TouchableOpacity>
                                    )}
                                    <TouchableOpacity
                                      style={[styles.commentMenuItem, styles.commentMenuItemDanger]}
                                      onPress={() => handleDeleteComment(reply.id)}
                                    >
                                      <Ionicons name="trash-outline" size={14} color={colors.error} />
                                      <Text style={[styles.commentMenuText, styles.commentMenuTextDanger]}>{reply.user_id === user.id ? t('common.delete') : t('common.remove')}</Text>
                                    </TouchableOpacity>
                                  </View>
                                )}
                              </View>
                            )}
                          </View>
                          
                          {/* Reply content */}
                          {editingCommentId === reply.id ? (
                            <View style={styles.editCommentContainer}>
                              <TextInput
                                style={styles.editCommentInput}
                                value={editedContent}
                                onChangeText={setEditedContent}
                                multiline
                                autoFocus
                              />
                              <View style={styles.editCommentActions}>
                                <TouchableOpacity
                                  style={styles.editCancelButton}
                                  onPress={() => {
                                    setEditingCommentId(null);
                                    setEditedContent('');
                                  }}
                                >
                                  <Text style={styles.editCancelText}>{t('common.cancel')}</Text>
                                </TouchableOpacity>
                                <TouchableOpacity
                                  style={styles.editSaveButton}
                                  onPress={() => handleSaveEdit(reply.id)}
                                >
                                  <Text style={styles.editSaveText}>{t('common.save')}</Text>
                                </TouchableOpacity>
                              </View>
                            </View>
                          ) : (
                            <Text style={[
                              styles.replyContent,
                              reply.content === '[deleted]' && styles.deletedContent
                            ]}>
                              {reply.content}
                            </Text>
                          )}
                          
                          {/* Reply actions */}
                          <View style={styles.replyActions}>
                            <TouchableOpacity 
                              style={styles.helpfulButton}
                              onPress={() => handleHelpful(reply.id, reply.user_marked_helpful)}
                            >
                              <Ionicons 
                                name={reply.user_marked_helpful ? 'thumbs-up' : 'thumbs-up-outline'} 
                                size={14} 
                                color={reply.user_marked_helpful ? colors.accent : colors.textMuted} 
                              />
                              <Text style={[
                                styles.helpfulText,
                                styles.helpfulTextSmall,
                                reply.user_marked_helpful && styles.helpfulTextActive
                              ]}>
                                ({reply.helpful_count})
                              </Text>
                            </TouchableOpacity>
                            
                            {reply.content !== '[deleted]' && (
                              <TouchableOpacity 
                                style={styles.replyButton}
                                onPress={() => handleReply(reply)}
                              >
                                <Ionicons name="arrow-undo-outline" size={14} color={colors.textMuted} />
                                <Text style={[styles.replyButtonText, styles.replyButtonTextSmall]}>{t('frikt.detail.reply')}</Text>
                              </TouchableOpacity>
                            )}
                          </View>
                        </View>
                      ))}
                      
                      {/* Collapse button when expanded */}
                      {expandedReplies.has(comment.id) && comment.replies.length > 3 && (
                        <TouchableOpacity 
                          style={styles.viewRepliesButton}
                          onPress={() => toggleReplies(comment.id)}
                        >
                          <Text style={styles.viewRepliesText}>{t('frikt.detail.hideReplies')}</Text>
                          <Ionicons name="chevron-up" size={16} color={colors.coral} />
                        </TouchableOpacity>
                      )}
                    </View>
                  )}
                </View>
              ))}
              </View>
            )}
          </View>
        </ScrollView>

        {/* Floating comment composer */}
        <View style={[styles.composerWrap, keyboardHeight > 0 && { bottom: Math.max(0, keyboardHeight - insets.bottom) }]}>
          {replyingTo && (
            <View style={styles.replyIndicator}>
              <Text style={styles.replyIndicatorText} numberOfLines={1}>{t('frikt.detail.replyingTo', { name: replyingTo.userName })}</Text>
              <TouchableOpacity onPress={cancelReply} accessibilityRole="button" accessibilityLabel={t('frikt.detail.cancelReply')} hitSlop={10}>
                <Ionicons name="close-circle" size={20} color={colors.secondary} />
              </TouchableOpacity>
            </View>
          )}
          <View style={styles.composerRow}>
            <GlassSurface radius={26} style={styles.composer}>
              <View style={{ flex: 1, justifyContent: 'center' }}>
              <TextInput
                style={styles.commentInput}
                placeholder={replyingTo ? t('frikt.detail.replyTo', { name: replyingTo.userName }) : t('frikt.detail.addAComment')}
                placeholderTextColor={colors.secondary}
                value={commentText}
                onChangeText={setCommentText}
                multiline
                maxLength={500}
                accessibilityLabel={replyingTo ? t('frikt.detail.replyTo', { name: replyingTo.userName }) : t('frikt.detail.addAComment')}
                testID="comment-input"
              />
              </View>
            </GlassSurface>
            <TouchableOpacity
              style={[styles.sendButton, (!commentText.trim() || isSubmitting) && styles.sendButtonDisabled]}
              onPress={handleAddComment}
              disabled={!commentText.trim() || isSubmitting}
              accessibilityRole="button"
              accessibilityLabel={t('frikt.detail.sendComment')}
              testID="comment-send"
            >
              {isSubmitting ? (
                <ActivityIndicator size="small" color={colors.onButton} />
              ) : (
                <Ionicons name="arrow-up" size={24} color={colors.onButton} />
              )}
            </TouchableOpacity>
          </View>
        </View>
      </KeyboardAvoidingView>

      {/* Report Modal */}
      <Modal
        visible={showReportModal}
        transparent
        animationType="slide"
        onRequestClose={() => setShowReportModal(false)}
      >
        <View style={styles.reportOverlay}>
          <View style={styles.reportContainer}>
            <View style={styles.reportHeader}>
              <Text style={styles.reportTitle}>{t('common.report')}</Text>
              <TouchableOpacity onPress={() => setShowReportModal(false)}>
                <Ionicons name="close" size={24} color={colors.text} />
              </TouchableOpacity>
            </View>
            <Text style={styles.reportSubtitle}>
              {reportTarget?.type === 'frikt' ? t('frikt.detail.whyReportingPost') : t('frikt.detail.whyReportingComment')}
            </Text>
            
            {REPORT_REASONS.map((reason) => (
              <TouchableOpacity
                key={reason.id}
                style={[
                  styles.reportReasonItem,
                  selectedReason === reason.id && styles.reportReasonSelected
                ]}
                onPress={() => setSelectedReason(reason.id)}
              >
                <Text style={[
                  styles.reportReasonText,
                  selectedReason === reason.id && styles.reportReasonTextSelected
                ]}>
                  {t(reason.labelKey)}
                </Text>
                {selectedReason === reason.id && (
                  <Ionicons name="checkmark" size={20} color={colors.coral} />
                )}
              </TouchableOpacity>
            ))}

            <TouchableOpacity
              style={[styles.reportSubmitButton, !selectedReason && styles.reportSubmitDisabled]}
              onPress={submitReport}
              disabled={!selectedReason || isReporting}
            >
              {isReporting ? (
                <ActivityIndicator color={colors.onButton} />
              ) : (
                <Text style={styles.reportSubmitText}>{t('frikt.detail.submit')}</Text>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  postedBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, backgroundColor: colors.button, borderRadius: 22, paddingVertical: 12, marginTop: 12 },
  postedBtnText: { color: colors.onButton, fontSize: 15, fontWeight: '700' },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  errorContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 32,
  },
  errorText: {
    fontSize: 17,
    color: colors.textSecondary,
    marginTop: 16,
  },
  retryButton: {
    backgroundColor: colors.primary,
    paddingVertical: 12,
    paddingHorizontal: 24,
    borderRadius: radius.md,
    marginTop: 20,
  },
  retryButtonText: {
    fontSize: 15,
    fontWeight: '600',
    color: colors.onButton,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  backButton: {
    padding: 4,
  },
  headerTitle: {
    fontSize: 17,
    fontWeight: '600',
    color: colors.text,
  },
  headerRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  headerIconButton: {
    padding: 4,
  },
  categoryPill: {
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: radius.md,
    backgroundColor: colors.softRed,
  },
  categoryText: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.accentText,
  },
  timeText: {
    fontSize: 13,
    color: colors.secondary,
  },
  authorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    paddingHorizontal: 12,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    marginBottom: 16,
  },
  authorAvatar: {
    width: 32,
    height: 32,
    borderRadius: 16,
    marginRight: 10,
  },
  authorAvatarPlaceholder: {
    backgroundColor: colors.primary,
    justifyContent: 'center',
    alignItems: 'center',
  },
  authorAvatarText: {
    fontSize: 15,
    fontWeight: '600',
    color: colors.onButton,
  },
  authorName: {
    flex: 1,
    fontSize: 15,
    fontWeight: '500',
    color: colors.text,
  },
  signalSummary: {
    flexDirection: 'row',
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    padding: 14,
    marginBottom: 16,
  },
  signalItem: {
    flex: 1,
    alignItems: 'center',
  },
  signalValue: {
    fontSize: 17,
    fontWeight: '700',
    color: colors.text,
  },
  signalLabel: {
    fontSize: 13,
    color: colors.textSecondary,
    marginTop: 2,
  },
  signalDivider: {
    width: 1,
    backgroundColor: colors.border,
  },
  actionsRow: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    marginBottom: 20,
  },
  actionButton: {
    alignItems: 'center',
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: radius.md,
  },
  actionButtonActive: {
    backgroundColor: colors.softRed,
  },
  actionText: {
    fontSize: 13,
    color: colors.textSecondary,
    marginTop: 4,
  },
  actionTextActive: {
    color: colors.accentText,
  },
  commentInputContainer: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    padding: 12,
    marginBottom: 16,
  },
  relatedSection: {
    marginTop: 16,
  },
  relatedCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    padding: 14,
    marginBottom: 8,
    flexDirection: 'row',
    alignItems: 'center',
  },
  relatedTitle: {
    flex: 1,
    fontSize: 15,
    color: colors.text,
    marginRight: 12,
  },
  relatedStats: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  relatedStatText: {
    fontSize: 13,
    color: colors.textSecondary,
  },
  cancelReplyButton: {
    padding: 4,
  },
  container: { flex: 1, backgroundColor: colors.bg },
  keyboardView: { flex: 1 },
  content: { flex: 1 },
  scrollContent: { paddingHorizontal: 20, paddingBottom: 140 },
  postedCard: { backgroundColor: colors.card, borderRadius: 28, padding: 18, marginTop: 4, marginBottom: 18 },
  postedTitle: { fontSize: 17, lineHeight: 22, fontWeight: '600', color: colors.label },
  postedText: { fontSize: 15, lineHeight: 20, color: colors.secondary, marginTop: 6 },
  postedSave: { marginTop: 16, paddingTop: 14, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.separator },
  metaRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginTop: 6 },
  metaText: { flex: 1, fontSize: 15, lineHeight: 20, color: colors.secondary },
  metaLink: { color: colors.secondary, fontWeight: '600' },
  communityLine: { fontSize: 13, lineHeight: 18, fontWeight: '600', color: colors.accentText, marginTop: 8 },
  title: { fontSize: 28, lineHeight: 34, fontWeight: '700', color: colors.label, marginTop: 12 },
  body: { fontSize: 17, lineHeight: 24, color: colors.body, marginTop: 10 },
  bodyLabel: { fontWeight: '600', color: colors.label },
  statsCard: { flexDirection: 'row', backgroundColor: colors.card, borderRadius: 28, paddingVertical: 16, paddingHorizontal: 8, marginTop: 20 },
  statItem: { flex: 1, alignItems: 'center', paddingHorizontal: 4 },
  statDivider: { borderLeftWidth: StyleSheet.hairlineWidth, borderLeftColor: colors.separator },
  statValue: { fontSize: 20, lineHeight: 25, fontWeight: '700', color: colors.label },
  statLabel: { fontSize: 13, lineHeight: 18, color: colors.secondary, marginTop: 2 },
  primaryRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 16 },
  saveCircle: { width: 52, height: 52, borderRadius: 26, backgroundColor: colors.card, alignItems: 'center', justifyContent: 'center' },
  commentsSection: { marginTop: 28 },
  sectionTitle: { fontSize: 20, lineHeight: 25, fontWeight: '700', color: colors.label },
  chipRow: { gap: 8, paddingVertical: 12, paddingHorizontal: 20 },
  chip: { minHeight: 36, paddingHorizontal: 14, borderRadius: 18, backgroundColor: colors.fill, justifyContent: 'center' },
  chipText: { fontSize: 15, color: colors.label },
  noComments: { backgroundColor: colors.card, borderRadius: 28, paddingVertical: 28, paddingHorizontal: 20, alignItems: 'center' },
  noCommentsText: { fontSize: 17, lineHeight: 22, fontWeight: '600', color: colors.label },
  noCommentsHint: { fontSize: 15, lineHeight: 20, color: colors.secondary, marginTop: 4 },
  commentsCard: { backgroundColor: colors.card, borderRadius: 28, overflow: 'hidden' },
  commentCard: { paddingHorizontal: 18, paddingVertical: 16 },
  commentDivider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.separator, marginLeft: 70 },
  composerWrap: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: 16, paddingBottom: 12, paddingTop: 6 },
  composerRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 10 },
  composer: { flex: 1, minHeight: 52, justifyContent: 'center', paddingHorizontal: 20 },
  commentInput: { fontSize: 17, color: colors.label, maxHeight: 120, paddingVertical: 14 },
  sendButton: { width: 52, height: 52, borderRadius: 26, backgroundColor: colors.button, alignItems: 'center', justifyContent: 'center' },
  sendButtonDisabled: { opacity: 0.5 },
  replyIndicator: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', alignSelf: 'flex-start', gap: 8, backgroundColor: colors.card, borderRadius: 16, paddingHorizontal: 12, paddingVertical: 6, marginBottom: 8 },
  replyIndicatorText: { fontSize: 13, lineHeight: 18, fontWeight: '600', color: colors.secondary },
  commentHeader: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  commentAvatar: { width: 40, height: 40, borderRadius: 20, backgroundColor: colors.tint, alignItems: 'center', justifyContent: 'center' },
  commentAvatarText: { fontSize: 17, fontWeight: '600', color: colors.accentText },
  commentMeta: { flex: 1 },
  commentAuthor: { fontSize: 15, lineHeight: 20, fontWeight: '600', color: colors.label },
  commentTime: { fontSize: 13, lineHeight: 18, color: colors.secondary },
  commentContent: { fontSize: 17, lineHeight: 22, color: colors.label, marginLeft: 52, marginTop: 4 },
  deletedContent: { color: colors.secondary, fontStyle: 'italic' },
  commentActions: { flexDirection: 'row', alignItems: 'center', gap: 18, marginLeft: 52, marginTop: 6 },
  helpfulButton: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 36 },
  helpfulText: { fontSize: 13, lineHeight: 18, color: colors.secondary },
  helpfulTextActive: { color: colors.green, fontWeight: '600' },
  helpfulTextSmall: { fontSize: 13, lineHeight: 18, color: colors.secondary },
  replyButton: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 36 },
  replyButtonText: { fontSize: 15, fontWeight: '600', color: colors.accentText },
  replyButtonTextSmall: { fontSize: 13, fontWeight: '600', color: colors.accentText },
  repliesContainer: { marginLeft: 52, marginTop: 6 },
  viewRepliesButton: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 36 },
  viewRepliesText: { fontSize: 15, fontWeight: '600', color: colors.accentText },
  replyCard: { paddingVertical: 10 },
  replyHeader: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  replyAvatar: { width: 32, height: 32, borderRadius: 16, backgroundColor: colors.tint, alignItems: 'center', justifyContent: 'center' },
  replyAvatarText: { fontSize: 15, fontWeight: '600', color: colors.accentText },
  replyMeta: { flex: 1 },
  replyNameRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 4 },
  replyAuthor: { fontSize: 15, lineHeight: 20, fontWeight: '600', color: colors.label },
  replyToIndicator: { fontSize: 13, lineHeight: 18, color: colors.secondary },
  replyTime: { fontSize: 13, lineHeight: 18, color: colors.secondary },
  replyContent: { fontSize: 17, lineHeight: 22, color: colors.label, marginLeft: 42, marginTop: 2 },
  replyActions: { flexDirection: 'row', alignItems: 'center', gap: 16, marginLeft: 42, marginTop: 4 },
  commentMenuContainer: { position: 'relative' },
  commentMenuButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  commentMenuDropdown: { position: 'absolute', top: 40, right: 0, backgroundColor: colors.card, borderRadius: 16, paddingVertical: 4, minWidth: 150, zIndex: 10, shadowColor: '#000000', shadowOffset: { width: 0, height: 8 }, shadowOpacity: 0.15, shadowRadius: 20, elevation: 8 },
  commentMenuItem: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 44, paddingHorizontal: 14 },
  commentMenuItemDanger: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.separator },
  commentMenuText: { fontSize: 17, color: colors.label },
  commentMenuTextDanger: { color: colors.destructive },
  editCommentContainer: { marginLeft: 52, marginTop: 6 },
  editCommentInput: { minHeight: 80, borderRadius: 16, backgroundColor: colors.fill, padding: 12, fontSize: 17, color: colors.label, textAlignVertical: 'top' },
  editCommentActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 10, marginTop: 8 },
  editCancelButton: { minHeight: 40, paddingHorizontal: 16, borderRadius: 20, backgroundColor: colors.fill, justifyContent: 'center' },
  editCancelText: { fontSize: 15, fontWeight: '600', color: colors.label },
  editSaveButton: { minHeight: 40, paddingHorizontal: 16, borderRadius: 20, backgroundColor: colors.button, justifyContent: 'center' },
  editSaveText: { fontSize: 15, fontWeight: '600', color: colors.onButton },
  reportOverlay: { flex: 1, backgroundColor: colors.overlay, justifyContent: 'flex-end' },
  reportContainer: { backgroundColor: colors.bg, borderTopLeftRadius: 42, borderTopRightRadius: 42, padding: 20, paddingBottom: 40 },
  reportHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 },
  reportTitle: { fontSize: 20, lineHeight: 25, fontWeight: '700', color: colors.label },
  reportSubtitle: { fontSize: 15, lineHeight: 20, color: colors.secondary, marginBottom: 14 },
  reportReasonItem: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 52, paddingHorizontal: 18, backgroundColor: colors.card, borderRadius: 16, marginBottom: 8 },
  reportReasonSelected: { backgroundColor: colors.tint },
  reportReasonText: { fontSize: 17, color: colors.label },
  reportReasonTextSelected: { color: colors.accentText, fontWeight: '600' },
  reportSubmitButton: { height: 52, borderRadius: 26, backgroundColor: colors.destructive, alignItems: 'center', justifyContent: 'center', marginTop: 12 },
  reportSubmitDisabled: { opacity: 0.4 },
  reportSubmitText: { fontSize: 17, fontWeight: '600', color: colors.onButton },
});
