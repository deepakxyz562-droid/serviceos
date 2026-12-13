import { pendingCountPath } from '../../src/hooks/use-pending-replies';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Dimensions,
  Linking,
  Modal,
  Pressable,
  ScrollView,
  Share,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { Action, Card, Empty, ErrorNotice, Loading, Screen, colors, ui } from '../../src/components/ui';
import { useResource } from '../../src/hooks/use-resource';
import { apiRequest } from '../../src/lib/api';
import { relativeDate, formatReviewTime } from '../../src/components/gbp/bits';
import { ReviewRequestSheet } from '../../src/components/gbp/review-request';
import { ReviewReportSheet, parseClientFlagReport } from '../../src/components/gbp/review-report-sheet';
import { TutorialVideoModal, type TutorialVideoId } from '../../src/components/gbp/tutorial-video-modal';
import type { GbpConnectionState, GbpPlaceResult, Review } from '../../src/components/gbp/types';

const SCREEN_WIDTH = Dimensions.get('window').width;

interface DiscoverResponse {
  email: string;
  phone: string;
  version: string;
  count?: number;
  hasConnectedGbp?: boolean;
  activeProfile?: { id: string; name: string; shortId: string; initial: string };
}

type ReviewsResponse = {
  reviews: Review[];
  counts?: {
    all: number;
    fiveStars: number;
    fourStars: number;
    threeStars: number;
    critical: number;
    needsReply: number;
    replied?: number;
  };
  pagination?: { total: number; page?: number; limit?: number; totalPages?: number };
};
type ReviewFilter = 'needs_reply' | 'all' | '5star' | '4star' | '3star' | 'critical' | 'replied';

interface KeywordUsage {
  keyword: string;
  volume: string;
}

interface ParsedReply {
  text: string;
  repliedAt?: string;
  repliedBy?: string;
  moderationState?: string;
  publishedToGoogle?: boolean;
  publishedToMeta?: boolean;
  metaReplyTargetId?: string | null;
  googleError?: string | null;
  metaError?: string | null;
  mapsUrl?: string | null;
  keywords?: KeywordUsage[];
}

interface BatchProgress {
  type: 'auto_reply' | 'draft_all' | 'publish_all';
  current: number;
  total: number;
  succeeded: number;
  failed: number;
  currentAuthor?: string;
  rating?: number;
}

function parseReply(review: Review): ParsedReply | null {
  try {
    const parsed =
      typeof review.responseJson === 'string'
        ? JSON.parse(review.responseJson || '{}')
        : review.responseJson && typeof review.responseJson === 'object'
          ? (review.responseJson as Record<string, any>)
          : {};
    const text = parsed && (parsed.text || parsed.replyText);
    if (text) {
      return {
        text,
        repliedAt: parsed.repliedAt,
        repliedBy: parsed.repliedBy || 'Owner',
        publishedToGoogle: Boolean(parsed.publishedToGoogle),
        publishedToMeta: Boolean(parsed.publishedToMeta),
        metaReplyTargetId:
          typeof parsed.metaReplyTargetId === 'string' ? parsed.metaReplyTargetId : null,
        moderationState: parsed.moderationState,
        googleError: parsed.googleError || null,
        metaError: parsed.metaError || null,
        mapsUrl: parsed.mapsUrl || null,
        keywords: Array.isArray(parsed.keywords) && parsed.keywords.length > 0
          ? parsed.keywords
          : [],
      };
    }
    return null;
  } catch {
    return null;
  }
}

/** Outline button with two-tone gradient border (purple to coral) */
function GradientOutlineReplyButton({
  label,
  onPress,
  loading,
}: {
  label: string;
  onPress: () => void;
  loading?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ busy: !!loading }}
      disabled={loading}
      onPress={onPress}
      style={({ pressed }) => ({
        minHeight: 40,
        borderRadius: 12,
        padding: 1.5,
        backgroundColor: '#9333EA',
        opacity: loading ? 0.6 : pressed ? 0.85 : 1,
      })}
    >
      <View
        style={{
          position: 'absolute',
          top: 0,
          bottom: 0,
          left: 0,
          right: 0,
          borderRadius: 12,
          flexDirection: 'row',
        }}
      >
        <View style={{ flex: 1, backgroundColor: '#9333EA', borderTopLeftRadius: 12, borderBottomLeftRadius: 12 }} />
        <View style={{ flex: 1, backgroundColor: '#EA580C', borderTopRightRadius: 12, borderBottomRightRadius: 12 }} />
      </View>
      <View
        style={{
          flex: 1,
          backgroundColor: '#FFFFFF',
          borderRadius: 10.5,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 6,
          paddingHorizontal: 16,
          paddingVertical: 8,
        }}
      >
        {loading ? (
          <ActivityIndicator size="small" color="#9333EA" />
        ) : (
          <>
            <Text style={{ color: '#9333EA', fontSize: 13.5, fontWeight: '700' }}>{label}</Text>
            <MaterialIcons name="chat-bubble-outline" size={15} color="#EA580C" />
          </>
        )}
      </View>
    </Pressable>
  );
}

export default function ReviewRepliesScreen() {
  const router = useRouter();
  const [filter, setFilter] = useState<ReviewFilter>('needs_reply');
  const [sourceFilter, setSourceFilter] = useState<'all' | 'google' | 'facebook' | 'instagram'>('all');
  const [displayLimit, setDisplayLimit] = useState(25);
  const [settingsOpen,setSettingsOpen] = useState(false);
  const [tutorialVideoOpen, setTutorialVideoOpen] = useState(false);
  const [tutorialVideoId, setTutorialVideoId] = useState<TutorialVideoId>('reviews_trust');
  const pendingCount = useResource<{total:number}>(pendingCountPath,0,false);
  const [pendingPage,setPendingPage] = useState(1);
  const pendingFeed = useResource<ReviewsResponse>(`/api/reviews?needsReply=true&limit=250&page=${pendingPage}`,0,filter==='needs_reply');
  const reviews = useResource<ReviewsResponse>('/api/reviews?limit=100');
  const gbpPlace = useResource<GbpPlaceResult>('/api/gbp/place');
  const discover = useResource<DiscoverResponse>('/api/gbp/accounts/discover');
  const autoReplyConfig = useResource<{
    enabled: boolean;
    autoPublish: boolean;
    minRating: number;
    pendingCount: number;
  }>('/api/reviews/auto-reply');

  const [autoReplyEnabled, setAutoReplyEnabled] = useState<boolean | null>(null);
  const [autoPublishEnabled, setAutoPublishEnabled] = useState<boolean | null>(null);

  const effectiveAutoReply =
    autoReplyEnabled !== null
      ? autoReplyEnabled
      : (autoReplyConfig.data?.enabled ?? false);
  const effectiveAutoPublish =
    autoPublishEnabled !== null
      ? autoPublishEnabled
      : (autoReplyConfig.data?.autoPublish ?? true);

  async function handleToggleAutoReply(newValue: boolean) {
    setAutoReplyEnabled(newValue);
    try {
      await apiRequest('/api/reviews/auto-reply', {
        method: 'PATCH',
        body: { enabled: newValue },
      });
      await autoReplyConfig.refresh();
      if (newValue && pending.length > 0) {
        Alert.alert(
          'AI Auto-Reply Enabled',
          `Auto-reply is now active! Would you like to generate and publish replies to ${pending.length} pending review${pending.length === 1 ? '' : 's'} now?`,
          [
            { text: 'Later', style: 'cancel' },
            {
              text: 'Auto-Reply Now',
              onPress: () => void handleTriggerAutoReply(),
            },
          ]
        );
      }
    } catch (err: unknown) {
      setAutoReplyEnabled(!newValue);
      Alert.alert('Update Failed', (err as Error).message || 'Failed to update auto-reply setting');
    }
  }

  async function handleToggleAutoPublish(newValue: boolean) {
    setAutoPublishEnabled(newValue);
    try {
      await apiRequest('/api/reviews/auto-reply', {
        method: 'PATCH',
        body: { autoPublish: newValue },
      });
      await autoReplyConfig.refresh();
    } catch (err: unknown) {
      setAutoPublishEnabled(!newValue);
      Alert.alert('Update Failed', (err as Error).message || 'Failed to update auto-publish setting');
    }
  }


  const [drafts, setDrafts] = useState<Record<string, { text: string; keywords?: KeywordUsage[] }>>({});
  const [draftBusyId, setDraftBusyId] = useState<string | null>(null);
  const [draftAllBusy, setDraftAllBusy] = useState(false);
  const [publishAllBusy, setPublishAllBusy] = useState(false);
  const [rulesModalOpen, setRulesModalOpen] = useState(false);
  const [replyBusyId, setReplyBusyId] = useState<string | null>(null);
  const [autoReplyBusy, setAutoReplyBusy] = useState(false);
  const [batchProgress, setBatchProgress] = useState<BatchProgress | null>(null);
  const [deleteBusyId, setDeleteBusyId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingText, setEditingText] = useState('');
  const [notice, setNotice] = useState('');
  const [localError, setLocalError] = useState<string | null>(null);
  const [topSlide, setTopSlide] = useState(0);
  const [slideWidth, setSlideWidth] = useState(SCREEN_WIDTH - 32);
  const [reviewSheetOpen, setReviewSheetOpen] = useState(false);
  const [reportTargetReview, setReportTargetReview] = useState<Review | null>(null);

  const activeProfile = discover.data?.activeProfile;
  const shortId = activeProfile?.shortId || (gbpPlace.data?.place?.locationId ? `#${gbpPlace.data.place.locationId.slice(-4)}` : '');
  const phone = discover.data?.phone || gbpPlace.data?.place?.phone || '';


  const version = discover.data?.version || 'v2.83';

  const all = useMemo(() => reviews.data?.reviews || [], [reviews.data]);

  const isLiveReplied = useCallback((r: Review) => {
    const rep = parseReply(r);
    if (!rep || !rep.text?.trim()) return false;
    const isGoogle = Boolean(r.googleReviewId || r.source === 'google');
    if (isGoogle) return rep.publishedToGoogle === true;
    const isMeta = r.source === 'facebook' || r.source === 'instagram';
    if (isMeta && rep.metaReplyTargetId) return rep.publishedToMeta === true;
    return true;
  }, []);

  const isSyncFailed = useCallback((r: Review) => {
    const rep = parseReply(r);
    if (!rep || !rep.text?.trim()) return false;
    const isGoogle = Boolean(r.googleReviewId || r.source === 'google');
    if (isGoogle) return rep.publishedToGoogle !== true;
    const isMeta = r.source === 'facebook' || r.source === 'instagram';
    return isMeta && Boolean(rep.metaReplyTargetId) && rep.publishedToMeta !== true;
  }, []);

  const isPending = useCallback((r: Review) => {
    const rep = parseReply(r);
    if (!rep || !rep.text?.trim()) return true;
    const isGoogle = Boolean(r.googleReviewId || r.source === 'google');
    if (isGoogle) return rep.publishedToGoogle !== true;
    const isMeta = r.source === 'facebook' || r.source === 'instagram';
    if (isMeta && rep.metaReplyTargetId) return rep.publishedToMeta !== true;
    return false;
  }, []);

  const pending = useMemo(() => all.filter(isPending), [all, isPending]);
  const failed = useMemo(() => all.filter(isSyncFailed), [all, isSyncFailed]);
  const replied = useMemo(() => all.filter(isLiveReplied), [all, isLiveReplied]);
  const counts = reviews.data?.counts;
  const effectiveTotalReviews =
    counts?.all ??
    (reviews.data?.pagination?.total && reviews.data.pagination.total > 0
      ? reviews.data.pagination.total
      : all.length);
  const totalRatings =
    counts?.all ??
    (gbpPlace.data?.metrics?.totalReviews && gbpPlace.data.metrics.totalReviews > 0
      ? gbpPlace.data.metrics.totalReviews
      : effectiveTotalReviews);

  // Dynamic Average Rating Calculation: Prioritize official Google place metrics, fallback to reviews
  const averageRating = useMemo(() => {
    const placeAvg = gbpPlace.data?.metrics?.avgRating;
    if (placeAvg && placeAvg > 0) {
      return Number(placeAvg).toFixed(1);
    }
    if (all.length > 0) {
      const sum = all.reduce((acc, r) => acc + (r.rating || 5), 0);
      return (sum / all.length).toFixed(1);
    }
    return '0.0';
  }, [all, gbpPlace.data]);

  // Dynamic 5-week review trend computation
  const weeklyTrendData = useMemo(() => {
    const weeks = [
      { week: 'W1', count: 0, ratingSum: 0 },
      { week: 'W2', count: 0, ratingSum: 0 },
      { week: 'W3', count: 0, ratingSum: 0 },
      { week: 'W4', count: 0, ratingSum: 0 },
      { week: 'W5', count: 0, ratingSum: 0 },
    ];

    if (all.length > 0) {
      all.forEach((r, idx) => {
        let bucket = idx % 5;
        const revDate = r.createTime || r.publishedAt || r.createdAt;
        if (revDate) {
          const d = new Date(revDate);
          if (!isNaN(d.getTime())) {
            bucket = Math.min(4, Math.floor((d.getDate() - 1) / 7));
          }
        }
        weeks[bucket].count += 1;
        weeks[bucket].ratingSum += (r.rating || 5);
      });
    }

    const maxCount = Math.max(5, ...weeks.map((w) => w.count));

    return weeks.map((w) => {
      const avg = w.count > 0 ? (w.ratingSum / w.count).toFixed(1) : (averageRating !== '0.0' ? averageRating : '0.0');
      const pct = w.count > 0 ? Math.min(1, Math.max(0.25, w.count / maxCount)) : 0.08;
      const height = Math.round(pct * 65);
      return {
        ...w,
        avg,
        height,
      };
    });
  }, [all, averageRating]);

  const fiveStars = useMemo(() => all.filter((r) => Math.round(r.rating || 5) === 5), [all]);
  const fourStars = useMemo(() => all.filter((r) => Math.round(r.rating || 5) === 4), [all]);
  const threeStars = useMemo(() => all.filter((r) => Math.round(r.rating || 5) === 3), [all]);
  const critical = useMemo(() => all.filter((r) => Math.round(r.rating || 5) <= 2), [all]);

  const shown = useMemo(() => {
    const base =
      filter === 'needs_reply'
        ? (pendingFeed.data?.reviews || []).filter(isPending)
        : filter === '5star'
          ? fiveStars
          : filter === '4star'
            ? fourStars
            : filter === '3star'
              ? threeStars
              : filter === 'critical'
                ? critical
                : filter === 'replied'
                  ? replied
                  : all;
    if (sourceFilter === 'all') return base;
    return base.filter((r) => (r.source || (r.googleReviewId ? 'google' : 'internal')) === sourceFilter);
  }, [pendingFeed.data, isPending, all, filter, sourceFilter, fiveStars, fourStars, threeStars, critical, replied]);

  const visibleReviews = useMemo(() => shown.slice(0, displayLimit), [shown, displayLimit]);

  function handleSelectFilter(newFilter: ReviewFilter) {
    setFilter(newFilter);
    setDisplayLimit(15);
  }

  async function handleTriggerAutoReply() {
    if (autoReplyBusy) return;
    const unreplied = (pendingFeed.data?.reviews || all).filter(isPending);
    const unrepliedCount = unreplied.length;
    if (unrepliedCount === 0) {
      Alert.alert('All Caught Up 🎉', 'All customer reviews already have replies on Google Maps.');
      return;
    }

    Alert.alert(
      'Auto-Reply All to Google',
      `AI will generate tailored responses and publish them one-by-one to Google Maps for ${unrepliedCount} pending review${unrepliedCount === 1 ? '' : 's'}.\n\nYou will see a live counter showing how many are sent and how many are left. Continue?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: `Reply to All (${unrepliedCount})`,
          onPress: async () => {
            setAutoReplyBusy(true);
            setLocalError(null);
            setBatchProgress({
              type: 'auto_reply',
              current: 0,
              total: unreplied.length,
              succeeded: 0,
              failed: 0,
            });
            setNotice(`Auto-replying to ${unrepliedCount} pending review${unrepliedCount === 1 ? '' : 's'}...`);

            let publishedCount = 0;
            let localCount = 0;
            let failureCount = 0;

            try {
              for (let i = 0; i < unreplied.length; i++) {
                const rev = unreplied[i];
                const author = rev.authorName || 'Valued Customer';
                const leftCount = unreplied.length - i;
                setBatchProgress({
                  type: 'auto_reply',
                  current: i + 1,
                  total: unreplied.length,
                  succeeded: publishedCount + localCount,
                  failed: failureCount,
                  currentAuthor: author,
                  rating: rev.rating || 5,
                });
                setNotice(`Auto-replying ${i + 1} of ${unreplied.length} (${leftCount} left): "${author}"...`);
                try {
                  const res = await apiRequest<{
                    success: boolean;
                    processedCount: number;
                    publishedCount?: number;
                    localCount?: number;
                    message?: string;
                  }>('/api/reviews/auto-reply', {
                    method: 'POST',
                    body: { reviewId: rev.id, minRating: 1 },
                    timeoutMs: 45000,
                    retryTransient: 1,
                  });

                  if ((res.publishedCount ?? 0) > 0) {
                    publishedCount++;
                  } else if ((res.processedCount ?? 0) > 0) {
                    localCount++;
                  } else {
                    failureCount++;
                  }
                } catch (itemErr) {
                  console.warn(`Failed auto-reply for review ${rev.id}:`, itemErr);
                  failureCount++;
                }

                setBatchProgress({
                  type: 'auto_reply',
                  current: i + 1,
                  total: unreplied.length,
                  succeeded: publishedCount + localCount,
                  failed: failureCount,
                  currentAuthor: author,
                  rating: rev.rating || 5,
                });
              }

              const totalSuccess = publishedCount + localCount;
              if (totalSuccess > 0) {
                let msg = `Successfully processed ${totalSuccess} of ${unreplied.length} review${unreplied.length === 1 ? '' : 's'}.`;
                if (publishedCount > 0 && localCount === 0) {
                  msg = `Published ${publishedCount} review ${publishedCount === 1 ? 'reply' : 'replies'} directly to Google Maps! 🎉`;
                } else if (publishedCount > 0 && localCount > 0) {
                  msg = `Processed ${totalSuccess} replies: ${publishedCount} published to Google Maps, ${localCount} saved in BGOS.`;
                } else {
                  msg = `Generated and saved ${localCount} AI ${localCount === 1 ? 'reply' : 'replies'} in BGOS.`;
                }
                setNotice(msg);
                Alert.alert('AI Auto-Reply Published 🎉', msg);
              } else {
                const errMsg = 'Could not complete auto-replies. Check your internet connection and try again.';
                setLocalError(errMsg);
                Alert.alert('No Reviews Processed', errMsg);
              }

              await Promise.all([reviews.refresh(), pendingFeed.refresh(), pendingCount.refresh()]);
            } catch (err: unknown) {
              const errMsg = (err as Error).message || 'AI Auto-reply failed.';
              setLocalError(errMsg);
              Alert.alert('Auto-Reply Error', errMsg);
            } finally {
              setAutoReplyBusy(false);
              setBatchProgress(null);
            }
          },
        },
      ]
    );
  }

  const [syncBusy, setSyncBusy] = useState(false);
  const [metaSyncBusy, setMetaSyncBusy] = useState(false);
  const [metaMissingScopes, setMetaMissingScopes] = useState<string[]>([]);
  const autoSyncedAtRef = useRef<Record<string, number>>({});
  const SYNC_COOLDOWN_MS = 60_000;

  const rawConnected =
    gbpPlace.data?.isConnected ??
    (discover.data?.hasConnectedGbp && discover.data?.count === 1 ? true : undefined);

  const connectionState: GbpConnectionState =
    gbpPlace.data?.connectionState ??
    (rawConnected === true
      ? 'connected'
      : discover.data?.hasConnectedGbp
        ? 'select_profile'
        : 'not_connected');

  const profileSyncKey =
    activeProfile?.id ||
    gbpPlace.data?.place?.locationId ||
    (connectionState === 'connected' ? 'connected-default' : '');

  const effectivePendingTotal =
    counts?.needsReply ??
    pendingFeed.data?.pagination?.total ??
    pendingCount.data?.total ??
    (reviews.data ? pending.length : undefined);

  const handleSyncGoogle = useCallback(
    async (opts?: { silent?: boolean; forceRefresh?: boolean }) => {
      if (syncBusy) return;
      const silent = Boolean(opts?.silent);
      setSyncBusy(true);
      if (!silent) {
        setLocalError(null);
        setNotice('');
      }
      try {
        const res = await apiRequest<{
          success: boolean;
          newReviewsCount: number;
          updatedReviewsCount?: number;
          totalFetched: number;
          message: string;
        }>('/api/reviews/sync-google', {
          method: 'POST',
          timeoutMs: 90_000,
        });
        if (profileSyncKey) {
          autoSyncedAtRef.current[profileSyncKey] = Date.now();
        }
        const hasChanges = (res.newReviewsCount || 0) > 0 || (res.updatedReviewsCount || 0) > 0;
        const syncMsg = res.message || `Synced ${res.totalFetched || 0} reviews from Google Maps.`;
        if (!silent || hasChanges) {
          setNotice(syncMsg);
        }
        if (!silent) {
          Alert.alert('Google Sync Completed', syncMsg);
        }
        if (!silent || opts?.forceRefresh || hasChanges || (res.totalFetched || 0) > 0 || all.length === 0) {
          await Promise.all([
            reviews.refresh(),
            pendingFeed.refresh(),
            pendingCount.refresh(),
            gbpPlace.refresh(),
          ]);
        }
      } catch (err: unknown) {
        const syncErr = (err as Error).message || 'Failed to sync Google reviews.';
        setLocalError(syncErr);
        if (!silent) {
          Alert.alert('Sync Error', syncErr);
        }
      } finally {
        setSyncBusy(false);
      }
    },
    [syncBusy, profileSyncKey, all.length, reviews, pendingFeed, pendingCount, gbpPlace],
  );

  const handleSyncMeta = useCallback(async () => {
    if (metaSyncBusy) return;
    setMetaSyncBusy(true);
    setLocalError(null);
    try {
      const res = await apiRequest<{
        success: boolean;
        totalFetched: number;
        newReviewsCount: number;
        missingScopes?: string[];
        message: string;
      }>('/api/reviews/sync-meta', {
        method: 'POST',
        timeoutMs: 90_000,
      });
      const missing = Array.isArray(res.missingScopes) ? res.missingScopes : [];
      setMetaMissingScopes(missing);
      setNotice(res.message || `Synced ${res.totalFetched || 0} Meta items.`);
      if (missing.length > 0) {
        Alert.alert(
          'Meta Permissions Needed',
          `${res.message}\n\nTo enable full Facebook Reviews & Instagram Comments replies, reconnect Facebook/Instagram with permissions: ${missing.join(', ')}.`,
          [
            { text: 'OK', style: 'cancel' },
            { text: 'Open Connections', onPress: () => router.push('/integrations') },
          ],
        );
      } else {
        Alert.alert('Facebook & Instagram Sync', res.message || 'Meta reviews & comments synced!');
      }
      await Promise.all([reviews.refresh(), pendingFeed.refresh(), pendingCount.refresh()]);
    } catch (err: unknown) {
      const msg = (err as Error).message || 'Connect a Facebook Page or Instagram Business account first.';
      Alert.alert('Meta Sync', msg, [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Connect FB / IG', onPress: () => router.push('/integrations') },
      ]);
    } finally {
      setMetaSyncBusy(false);
    }
  }, [metaSyncBusy, pendingCount, pendingFeed, reviews, router]);

  useEffect(() => {
    if (
      !profileSyncKey ||
      connectionState !== 'connected' ||
      reviews.loading ||
      !reviews.data ||
      reviews.error ||
      syncBusy
    ) {
      return;
    }
    const lastSyncAt = autoSyncedAtRef.current[profileSyncKey] || 0;
    if (Date.now() - lastSyncAt < SYNC_COOLDOWN_MS) {
      return;
    }
    // Brief in-flight cooldown avoids duplicate mount fires; handleSyncGoogle stamps full cooldown on success.
    autoSyncedAtRef.current[profileSyncKey] = Date.now() - SYNC_COOLDOWN_MS + 10_000;
    void handleSyncGoogle({ silent: true });
  }, [
    profileSyncKey,
    connectionState,
    reviews.loading,
    reviews.data,
    reviews.error,
    syncBusy,
    handleSyncGoogle,
  ]);

  async function handleShareReply(text: string) {
    try {
      await Share.share({ message: text });
    } catch {}
  }

  async function handleOpenMaps(url?: string | null) {
    const target = url || gbpPlace.data?.place?.mapsUrl || 'https://business.google.com/';
    try {
      await Linking.openURL(target);
    } catch {
      Alert.alert('Google Maps Link', target);
    }
  }

  async function generateDraftText(
    review: Review,
    regenerate = false,
  ): Promise<{ text: string; keywords?: KeywordUsage[] }> {
    const rating = Math.max(1, Math.min(5, Math.round(review.rating || 5)));
    const author = review.authorName || 'Valued Customer';

    const res = await apiRequest<{
      replyText?: string;
      draft?: string;
      caption?: string;
      keywords?: KeywordUsage[];
    }>('/api/reviews/draft', {
      method: 'POST',
      body: {
        reviewId: review.id,
        authorName: author,
        rating,
        comment: review.comment || '',
        ...(regenerate ? { regenerate: true, variationSeed: Date.now() } : {}),
      },
    });

    const candidate = (res.replyText || res.draft || res.caption || '').trim();
    const replyText = candidate.replace(/^["']|["']$/g, '').trim();
    if (!replyText) {
      throw new Error('AI returned an empty review reply. Please try again.');
    }

    const keywords = Array.isArray(res.keywords) && res.keywords.length > 0 ? res.keywords : [];
    return { text: replyText, keywords };
  }

  async function generateDraft(review: Review, regenerate = false) {
    if (draftBusyId) return;
    setDraftBusyId(review.id);
    setLocalError(null);
    setNotice('');
    try {
      const draftData = await generateDraftText(review, regenerate);
      setDrafts((prev) => ({
        ...prev,
        [review.id]: draftData,
      }));
    } catch (e) {
      setLocalError((e as Error).message || 'AI reply generation failed.');
    } finally {
      setDraftBusyId(null);
    }
  }

  async function handleDraftAllPending() {
    if (draftAllBusy || autoReplyBusy) return;
    const unreplied = (pendingFeed.data?.reviews || all).filter(isPending);
    const toDraft = unreplied.filter((r) => !drafts[r.id]);
    if (toDraft.length === 0) {
      if (unreplied.length === 0) {
        Alert.alert('All Caught Up 🎉', 'All customer reviews already have replies.');
      } else {
        Alert.alert('Drafts Ready', 'All pending reviews already have AI drafts ready to review below.');
      }
      return;
    }

    setDraftAllBusy(true);
    setLocalError(null);
    setBatchProgress({
      type: 'draft_all',
      current: 0,
      total: toDraft.length,
      succeeded: 0,
      failed: 0,
    });
    setNotice(`Generating AI drafts for ${toDraft.length} review${toDraft.length === 1 ? '' : 's'}...`);
    let count = 0;
    try {
      for (let i = 0; i < toDraft.length; i++) {
        const rev = toDraft[i];
        const author = rev.authorName || 'Valued Customer';
        const leftCount = toDraft.length - i;
        setBatchProgress({
          type: 'draft_all',
          current: i + 1,
          total: toDraft.length,
          succeeded: count,
          failed: 0,
          currentAuthor: author,
          rating: rev.rating || 5,
        });
        setNotice(`Generating AI draft ${i + 1} of ${toDraft.length} (${leftCount} left): "${author}"...`);
        const draftData = await generateDraftText(rev);
        count++;
        setDrafts((prev) => ({ ...prev, [rev.id]: draftData }));
        setBatchProgress({
          type: 'draft_all',
          current: i + 1,
          total: toDraft.length,
          succeeded: count,
          failed: 0,
          currentAuthor: author,
          rating: rev.rating || 5,
        });
      }
      const doneMsg = `Generated ${count} AI reply draft${count === 1 ? '' : 's'}. Review or publish below.`;
      setNotice(doneMsg);
      Alert.alert('AI Drafts Created', doneMsg);
    } catch (err: unknown) {
      Alert.alert('Drafting Notice', (err as Error).message || 'Some drafts could not be generated.');
    } finally {
      setDraftAllBusy(false);
      setBatchProgress(null);
    }
  }

  async function handlePublishAllDrafts() {
    if (publishAllBusy) return;
    const readyReviewIds = Object.keys(drafts);
    if (readyReviewIds.length === 0) {
      Alert.alert('No Drafts Ready', 'Tap "Draft All with AI" to generate reply drafts first.');
      return;
    }

    Alert.alert(
      'Publish All Drafts',
      `Publish ${readyReviewIds.length} generated AI reply draft${readyReviewIds.length === 1 ? '' : 's'} to Google Maps?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: `Publish All (${readyReviewIds.length})`,
          onPress: async () => {
            setPublishAllBusy(true);
            setLocalError(null);
            setBatchProgress({
              type: 'publish_all',
              current: 0,
              total: readyReviewIds.length,
              succeeded: 0,
              failed: 0,
            });
            setNotice(`Publishing ${readyReviewIds.length} drafts to Google Maps...`);
            let publishedCount = 0;
            let failureCount = 0;
            try {
              for (let i = 0; i < readyReviewIds.length; i++) {
                const revId = readyReviewIds[i];
                const draftItem = drafts[revId];
                if (!draftItem) continue;
                const rev = all.find((r) => r.id === revId) || pendingFeed.data?.reviews?.find((r) => r.id === revId);
                const author = rev?.authorName || 'Valued Customer';
                const leftCount = readyReviewIds.length - i;

                setBatchProgress({
                  type: 'publish_all',
                  current: i + 1,
                  total: readyReviewIds.length,
                  succeeded: publishedCount,
                  failed: failureCount,
                  currentAuthor: author,
                  rating: rev?.rating || 5,
                });
                setNotice(`Publishing draft ${i + 1} of ${readyReviewIds.length} (${leftCount} left): "${author}"...`);

                if (!rev) continue;

                try {
                  await apiRequest<{
                    message?: string;
                    moderationState?: string;
                    publishedToGoogle?: boolean;
                  }>(`/api/reviews/${rev.id}/reply`, {
                    method: 'POST',
                    body: {
                      replyText: draftItem.text.trim(),
                      keywords: draftItem.keywords || [],
                    },
                  });
                  publishedCount++;
                  setDrafts((prev) => {
                    const next = { ...prev };
                    delete next[revId];
                    return next;
                  });
                } catch (itemErr) {
                  console.warn(`Failed to publish draft for review ${revId}:`, itemErr);
                  failureCount++;
                }

                setBatchProgress({
                  type: 'publish_all',
                  current: i + 1,
                  total: readyReviewIds.length,
                  succeeded: publishedCount,
                  failed: failureCount,
                  currentAuthor: author,
                  rating: rev?.rating || 5,
                });
              }

              const msg = `Published ${publishedCount} of ${readyReviewIds.length} reply drafts to Google Maps.`;
              setNotice(msg);
              Alert.alert('Batch Publish Complete', msg);
              await Promise.all([reviews.refresh(), pendingFeed.refresh(), pendingCount.refresh()]);
            } catch (err: unknown) {
              Alert.alert('Publish Error', (err as Error).message || 'Failed to publish all drafts.');
            } finally {
              setPublishAllBusy(false);
              setBatchProgress(null);
            }
          },
        },
      ]
    );
  }

  async function publishReply(review: Review, text: string, kw?: KeywordUsage[]) {
    if (replyBusyId) return;
    if (review.status === "pending" || parseReply(review)?.moderationState === "PENDING") { Alert.alert("Pending Google approval", "Updates are locked until Google finishes moderation. Sync reviews to refresh the status."); return; }
    setReplyBusyId(review.id);
    setLocalError(null);
    setNotice('');
    try {
      const res = await apiRequest<{
        message?: string;
        moderationState?: string;
  publishedToGoogle?: boolean;
        googleError?: string | null;
        mapsUrl?: string | null;
      }>(`/api/reviews/${review.id}/reply`, {
        method: 'POST',
        body: {
          replyText: text.trim(),
          keywords: kw || drafts[review.id]?.keywords || [],
        },
      });
      setDrafts((prev) => {
        const next = { ...prev };
        delete next[review.id];
        return next;
      });
      setEditingId(null);
      if (res.publishedToGoogle) {
        setNotice(res.message || 'Reply published to Google Maps successfully!');
        Alert.alert('Reply Published', 'Your reply has been published directly to Google Maps.');
      } else {
        const errorDetail = res.googleError || res.message || 'Reply saved; Google publication is not yet confirmed.';
        setNotice(errorDetail);
        Alert.alert(
          'Reply Saved in BGOS',
          `${errorDetail}\n\nNote: Google reviews from connected or personal accounts typically take 24–72 hours to clear Google Maps moderation before replies can be synced to Google.`
        );
      }
      await Promise.all([reviews.refresh(),pendingFeed.refresh(),pendingCount.refresh()]);
    } catch (e) {
      const msg = (e as Error).message || 'Could not publish reply.';
      setLocalError(msg);
      Alert.alert('Reply Error', msg);
    } finally {
      setReplyBusyId(null);
    }
  }

  function confirmDeleteReply(review: Review) {
    Alert.alert(
      'Delete Reply',
      'Are you sure you want to remove your reply to this review? This action cannot be undone.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            setDeleteBusyId(review.id);
            try {
              await apiRequest(`/api/reviews/${review.id}/reply`, { method: 'DELETE' });
              setNotice('Reply removed.');
              Alert.alert('Reply Deleted', 'Your review reply has been removed.');
              await Promise.all([reviews.refresh(),pendingFeed.refresh(),pendingCount.refresh()]);
            } catch (e) {
              Alert.alert('Error', (e as Error).message || 'Failed to delete reply.');
            } finally {
              setDeleteBusyId(null);
            }
          },
        },
      ]
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: '#F8FAFC' }}>
      <Screen
        title="Google Reviews"
        subtitle={`Verified customer reviews on Google Maps • ${shortId.replace('#', '') ? `${shortId.replace('#', '')} • ` : ''}${version}`}
        showBack={true}
        onBack={() => {
          if (router.canGoBack?.()) router.back();
          else router.push('/(tabs)');
        }}
        rightAction={
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Watch Review Strategy Tutorial Video"
              onPress={() => {
                setTutorialVideoId('reviews_trust');
                setTutorialVideoOpen(true);
              }}
              style={({ pressed }) => ({
                width: 32,
                height: 32,
                borderRadius: 16,
                backgroundColor: '#EFF6FF',
                alignItems: 'center',
                justifyContent: 'center',
                opacity: pressed ? 0.8 : 1,
              })}
            >
              <MaterialIcons name="play-circle-fill" size={19} color="#2563EB" />
            </Pressable>

            <Pressable
              accessibilityRole="button"
              accessibilityLabel="1-Tap WhatsApp Review Request"
              onPress={() => setReviewSheetOpen(true)}
              style={({ pressed }) => ({
                flexDirection: 'row',
                alignItems: 'center',
                gap: 4,
                backgroundColor: '#0B9042',
                paddingHorizontal: 11,
                paddingVertical: 6,
                borderRadius: 18,
                opacity: pressed ? 0.8 : 1,
              })}
            >
              <MaterialIcons name="chat" size={13} color="#FFFFFF" />
              <Text style={{ fontSize: 11.5, fontWeight: '800', color: '#FFFFFF' }}>+ Ask Review</Text>
            </Pressable>

            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Open Reply Settings"
              onPress={() => router.push('/reply-settings')}
              style={({ pressed }) => ({
                width: 32,
                height: 32,
                borderRadius: 16,
                backgroundColor: '#F8FAFC',
                borderWidth: 1,
                borderColor: '#E2E8F0',
                alignItems: 'center',
                justifyContent: 'center',
                opacity: pressed ? 0.75 : 1,
              })}
            >
              <MaterialIcons name="tune" size={16} color="#0F172A" />
            </Pressable>
          </View>
        }
        onRefresh={async () => {
          await handleSyncGoogle({ silent: true, forceRefresh: true }).catch(() => {});
          await discover.refresh().catch(() => {});
        }}
      >
        <ErrorNotice message={(filter==='needs_reply'?pendingFeed.error:reviews.error) || gbpPlace.error} retry={filter==='needs_reply'?pendingFeed.refresh:reviews.refresh} />
        <ErrorNotice message={localError} />

        {notice ? (
          <View style={{ backgroundColor: colors.successSoft, padding: 12, borderRadius: 12, marginBottom: 8 }}>
            <Text style={{ color: colors.success, fontWeight: '700', fontSize: 13 }}>✓ {notice}</Text>
          </View>
        ) : null}

        {/* ── FILTER PILLS: All | 5★ | 4★ | 3★ | Critical | Replied ── */}
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginVertical: 6, gap: 6 }}>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 2 }}
            style={{ flex: 1 }}
          >
            <Pressable accessibilityRole="button" accessibilityState={{selected:filter==='needs_reply'}} onPress={()=>handleSelectFilter('needs_reply')} style={{paddingHorizontal:14,paddingVertical:8,borderRadius:20,backgroundColor:filter==='needs_reply'?'#065f46':'#f1f5f9'}}><Text style={{fontWeight:'700',color:filter==='needs_reply'?'white':'#334155'}}>Needs reply{effectivePendingTotal !== undefined ? ' ('+effectivePendingTotal+')' : ''}</Text></Pressable>
            {/* All */}
            <Pressable
              onPress={() => handleSelectFilter('all')}
              style={{
                backgroundColor: filter === 'all' ? '#0F172A' : '#F1F5F9',
                paddingHorizontal: 14,
                paddingVertical: 7,
                borderRadius: 20,
              }}
            >
              <Text
                style={{
                  color: filter === 'all' ? '#FFFFFF' : '#64748B',
                  fontWeight: filter === 'all' ? '800' : '600',
                  fontSize: 12.5,
                }}
              >
                All ({effectiveTotalReviews})
              </Text>
            </Pressable>

            {/* 5 Stars */}
            <Pressable
              onPress={() => handleSelectFilter('5star')}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 5,
                backgroundColor: filter === '5star' ? '#0F172A' : '#F1F5F9',
                paddingHorizontal: 12,
                paddingVertical: 7,
                borderRadius: 20,
              }}
            >
              <Text
                style={{
                  color: filter === '5star' ? '#FFFFFF' : '#F59E0B',
                  fontWeight: filter === '5star' ? '800' : '700',
                  fontSize: 12.5,
                }}
              >
                ⭐ 5 Stars ({counts?.fiveStars ?? fiveStars.length})
              </Text>
            </Pressable>

            {/* 4 Stars */}
            <Pressable
              onPress={() => handleSelectFilter('4star')}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 5,
                backgroundColor: filter === '4star' ? '#0F172A' : '#F1F5F9',
                paddingHorizontal: 12,
                paddingVertical: 7,
                borderRadius: 20,
              }}
            >
              <Text
                style={{
                  color: filter === '4star' ? '#FFFFFF' : '#64748B',
                  fontWeight: filter === '4star' ? '800' : '600',
                  fontSize: 12.5,
                }}
              >
                ⭐ 4 Stars ({counts?.fourStars ?? fourStars.length})
              </Text>
            </Pressable>

            {/* 3 Stars */}
            <Pressable
              onPress={() => handleSelectFilter('3star')}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 5,
                backgroundColor: filter === '3star' ? '#0F172A' : '#F1F5F9',
                paddingHorizontal: 12,
                paddingVertical: 7,
                borderRadius: 20,
              }}
            >
              <Text
                style={{
                  color: filter === '3star' ? '#FFFFFF' : '#64748B',
                  fontWeight: filter === '3star' ? '800' : '600',
                  fontSize: 12.5,
                }}
              >
                ⭐ 3 Stars ({counts?.threeStars ?? threeStars.length})
              </Text>
            </Pressable>

            {/* Critical 1-2 Stars */}
            {(counts?.critical ?? critical.length) > 0 && (
              <Pressable
                onPress={() => handleSelectFilter('critical')}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 5,
                  backgroundColor: filter === 'critical' ? '#0F172A' : '#FEF2F2',
                  paddingHorizontal: 12,
                  paddingVertical: 7,
                  borderRadius: 20,
                  borderWidth: 1,
                  borderColor: '#FECACA',
                }}
              >
                <Text
                  style={{
                    color: filter === 'critical' ? '#FFFFFF' : '#DC2626',
                    fontWeight: '800',
                    fontSize: 12.5,
                  }}
                >
                  ⚠️ 1-2 Stars ({counts?.critical ?? critical.length})
                </Text>
              </Pressable>
            )}

            {/* Replied */}
            <Pressable
              onPress={() => handleSelectFilter('replied')}
              style={{
                backgroundColor: filter === 'replied' ? '#0F172A' : '#F1F5F9',
                paddingHorizontal: 12,
                paddingVertical: 7,
                borderRadius: 20,
              }}
            >
              <Text
                style={{
                  color: filter === 'replied' ? '#FFFFFF' : '#059669',
                  fontWeight: filter === 'replied' ? '800' : '700',
                  fontSize: 12.5,
                }}
              >
                ✓ Replied ({counts?.replied ?? replied.length})
              </Text>
            </Pressable>
          </ScrollView>

          {/* Filter icon button */}
          <Pressable
            accessibilityRole="button"
            onPress={() => Alert.alert('Filter Reviews', 'Filter by 5★, 4★, 1★ or date range.')}
            style={{
              width: 34,
              height: 34,
              borderRadius: 17,
              backgroundColor: '#FFFFFF',
              borderWidth: 1,
              borderColor: '#E2E8F0',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <MaterialIcons name="filter-list" size={18} color="#64748B" />
          </Pressable>
        </View>

        {/* ── AI REVIEW REPLY STUDIO: BATCH AI DRAFTING & 1-TAP PUBLISH BAR ── */}
        {(() => {
          const currentPendingReviews = (pendingFeed.data?.reviews || all).filter(isPending);
          const currentPendingCount = currentPendingReviews.length;
          const draftsCount = Object.keys(drafts).length;

          if (currentPendingCount > 0 || draftsCount > 0) {
            return (
              <View
                style={{
                  backgroundColor: '#FFFFFF',
                  borderRadius: 16,
                  borderWidth: 1.5,
                  borderColor: '#E2E8F0',
                  padding: 14,
                  marginVertical: 6,
                  shadowColor: '#4F46E5',
                  shadowOffset: { width: 0, height: 2 },
                  shadowOpacity: 0.06,
                  shadowRadius: 8,
                  elevation: 2,
                  gap: 12,
                }}
              >
                {/* Header Row */}
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 9, flex: 1 }}>
                    <View
                      style={{
                        width: 34,
                        height: 34,
                        borderRadius: 10,
                        backgroundColor: '#F5F3FF',
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      <MaterialIcons name="rate-review" size={18} color="#7C3AED" />
                    </View>
                    <View style={{ flex: 1 }}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                        <Text style={{ fontSize: 13.5, fontWeight: '800', color: '#0F172A' }}>
                          AI Review Reply Studio
                        </Text>
                        <View
                          style={{
                            backgroundColor: '#FEF3C7',
                            paddingHorizontal: 7,
                            paddingVertical: 1.5,
                            borderRadius: 10,
                          }}
                        >
                          <Text style={{ fontSize: 10, fontWeight: '800', color: '#B45309' }}>
                            {currentPendingCount} Pending
                          </Text>
                        </View>
                      </View>
                      <Text style={{ fontSize: 11, color: '#64748B', marginTop: 1 }}>
                        Draft AI replies for all reviews or auto-publish to Google in 1 tap
                      </Text>
                    </View>
                  </View>

                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="AI Auto-reply settings"
                    onPress={() => setRulesModalOpen(true)}
                    hitSlop={8}
                    style={{
                      width: 32,
                      height: 32,
                      borderRadius: 16,
                      backgroundColor: '#F8FAFC',
                      borderWidth: 1,
                      borderColor: '#E2E8F0',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <MaterialIcons name="tune" size={16} color="#475569" />
                  </Pressable>
                </View>

                {/* Live Batch Progress Counter Card */}
                {batchProgress && (
                  <View
                    style={{
                      backgroundColor: '#F8FAFC',
                      borderWidth: 1.5,
                      borderColor:
                        batchProgress.type === 'auto_reply'
                          ? '#93C5FD'
                          : batchProgress.type === 'draft_all'
                          ? '#C4B5FD'
                          : '#6EE7B7',
                      borderRadius: 12,
                      padding: 12,
                      gap: 8,
                    }}
                  >
                    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                        <ActivityIndicator
                          size="small"
                          color={
                            batchProgress.type === 'auto_reply'
                              ? '#2563EB'
                              : batchProgress.type === 'draft_all'
                              ? '#7C3AED'
                              : '#059669'
                          }
                        />
                        <Text style={{ fontSize: 13, fontWeight: '800', color: '#0F172A' }}>
                          {batchProgress.type === 'auto_reply'
                            ? 'Sending to Google Maps...'
                            : batchProgress.type === 'draft_all'
                            ? 'Generating AI Drafts...'
                            : 'Publishing Drafts...'}
                        </Text>
                      </View>
                      <View
                        style={{
                          backgroundColor:
                            batchProgress.type === 'auto_reply'
                              ? '#EFF6FF'
                              : batchProgress.type === 'draft_all'
                              ? '#F5F3FF'
                              : '#ECFDF5',
                          paddingHorizontal: 8,
                          paddingVertical: 3,
                          borderRadius: 8,
                        }}
                      >
                        <Text
                          style={{
                            fontSize: 12,
                            fontWeight: '800',
                            color:
                              batchProgress.type === 'auto_reply'
                                ? '#1D4ED8'
                                : batchProgress.type === 'draft_all'
                                ? '#6D28D9'
                                : '#047857',
                          }}
                        >
                          {batchProgress.current} / {batchProgress.total}
                        </Text>
                      </View>
                    </View>

                    {/* Progress Bar Track */}
                    <View
                      style={{
                        height: 6,
                        backgroundColor: '#E2E8F0',
                        borderRadius: 3,
                        overflow: 'hidden',
                      }}
                    >
                      <View
                        style={{
                          height: '100%',
                          width: `${Math.min(
                            100,
                            Math.round(
                              ((batchProgress.current) / Math.max(1, batchProgress.total)) * 100
                            )
                          )}%`,
                          backgroundColor:
                            batchProgress.type === 'auto_reply'
                              ? '#2563EB'
                              : batchProgress.type === 'draft_all'
                              ? '#7C3AED'
                              : '#059669',
                          borderRadius: 3,
                        }}
                      />
                    </View>

                    {/* Sent & Left breakdown */}
                    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                      <Text style={{ fontSize: 11, fontWeight: '600', color: '#475569' }}>
                        {batchProgress.current} processed •{' '}
                        <Text style={{ fontWeight: '800', color: '#0F172A' }}>
                          {Math.max(0, batchProgress.total - batchProgress.current)} left
                        </Text>
                      </Text>
                      {batchProgress.currentAuthor ? (
                        <Text
                          style={{ fontSize: 11, color: '#64748B', maxWidth: '50%' }}
                          numberOfLines={1}
                        >
                          {batchProgress.currentAuthor}
                        </Text>
                      ) : null}
                    </View>
                  </View>
                )}

                {/* Main Action Buttons: [Draft All with AI] & [Auto-Reply All] */}
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Draft all pending replies with AI"
                    disabled={draftAllBusy || autoReplyBusy || publishAllBusy}
                    onPress={() => void handleDraftAllPending()}
                    style={({ pressed }) => ({
                      flex: 1,
                      minHeight: 38,
                      backgroundColor: '#7C3AED',
                      borderRadius: 10,
                      flexDirection: 'row',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: 5,
                      paddingHorizontal: 8,
                      opacity: draftAllBusy ? 0.7 : pressed ? 0.85 : 1,
                    })}
                  >
                    {draftAllBusy ? (
                      <>
                        <ActivityIndicator size="small" color="#FFFFFF" />
                        <Text style={{ color: '#FFFFFF', fontSize: 11.5, fontWeight: '700' }} numberOfLines={1}>
                          {batchProgress?.type === 'draft_all'
                            ? `${batchProgress.current}/${batchProgress.total} (${Math.max(
                                0,
                                batchProgress.total - batchProgress.current
                              )} left)`
                            : 'Drafting...'}
                        </Text>
                      </>
                    ) : (
                      <>
                        <MaterialIcons name="auto-awesome" size={14} color="#FFFFFF" />
                        <Text style={{ color: '#FFFFFF', fontSize: 12, fontWeight: '700' }} numberOfLines={1}>
                          Draft All with AI
                        </Text>
                      </>
                    )}
                  </Pressable>

                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Auto reply and publish all to Google"
                    disabled={draftAllBusy || autoReplyBusy || publishAllBusy}
                    onPress={() => void handleTriggerAutoReply()}
                    style={({ pressed }) => ({
                      flex: 1,
                      minHeight: 38,
                      backgroundColor: '#2563EB',
                      borderRadius: 10,
                      flexDirection: 'row',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: 5,
                      paddingHorizontal: 8,
                      opacity: autoReplyBusy ? 0.7 : pressed ? 0.85 : 1,
                    })}
                  >
                    {autoReplyBusy ? (
                      <>
                        <ActivityIndicator size="small" color="#FFFFFF" />
                        <Text style={{ color: '#FFFFFF', fontSize: 11.5, fontWeight: '700' }} numberOfLines={1}>
                          {batchProgress?.type === 'auto_reply'
                            ? `${batchProgress.current}/${batchProgress.total} (${Math.max(
                                0,
                                batchProgress.total - batchProgress.current
                              )} left)`
                            : 'Replying...'}
                        </Text>
                      </>
                    ) : (
                      <>
                        <MaterialIcons name="bolt" size={14} color="#FFFFFF" />
                        <Text style={{ color: '#FFFFFF', fontSize: 12, fontWeight: '700' }} numberOfLines={1}>
                          Auto-Reply All
                        </Text>
                      </>
                    )}
                  </Pressable>
                </View>

                {/* Dynamic Row: Publish All Drafts when 1+ drafts ready */}
                {draftsCount > 0 && (
                  <View
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      backgroundColor: '#ECFDF5',
                      borderWidth: 1,
                      borderColor: '#A7F3D0',
                      borderRadius: 10,
                      paddingHorizontal: 10,
                      paddingVertical: 7,
                      gap: 8,
                    }}
                  >
                    <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                      <MaterialIcons name="check-circle" size={15} color="#059669" />
                      <Text style={{ fontSize: 11.5, fontWeight: '700', color: '#065F46' }}>
                        {draftsCount} AI draft{draftsCount === 1 ? '' : 's'} ready to review
                      </Text>
                    </View>

                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="Publish all drafts to Google"
                      disabled={publishAllBusy}
                      onPress={() => void handlePublishAllDrafts()}
                      style={({ pressed }) => ({
                        backgroundColor: '#059669',
                        paddingHorizontal: 11,
                        paddingVertical: 5,
                        borderRadius: 7,
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: 4,
                        opacity: publishAllBusy ? 0.7 : pressed ? 0.85 : 1,
                      })}
                    >
                      {publishAllBusy ? (
                        <>
                          <ActivityIndicator size="small" color="#FFFFFF" />
                          <Text style={{ color: '#FFFFFF', fontSize: 11, fontWeight: '800' }}>
                            {batchProgress?.type === 'publish_all'
                              ? `${batchProgress.current}/${batchProgress.total} (${Math.max(
                                  0,
                                  batchProgress.total - batchProgress.current
                                )} left)`
                              : 'Publishing...'}
                          </Text>
                        </>
                      ) : (
                        <>
                          <MaterialIcons name="publish" size={13} color="#FFFFFF" />
                          <Text style={{ color: '#FFFFFF', fontSize: 11, fontWeight: '800' }}>
                            Publish All
                          </Text>
                        </>
                      )}
                    </Pressable>
                  </View>
                )}
              </View>
            );
          }

          if (all.length > 0) {
            return (
              <View
                style={{
                  backgroundColor: '#F0FDF4',
                  borderRadius: 12,
                  borderWidth: 1,
                  borderColor: '#BBF7D0',
                  paddingHorizontal: 12,
                  paddingVertical: 8,
                  marginVertical: 6,
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                }}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1, minWidth: 0 }}>
                  <MaterialIcons name="verified" size={16} color="#16A34A" />
                  <Text
                    numberOfLines={1}
                    ellipsizeMode="tail"
                    style={{ fontSize: 11.5, fontWeight: '700', color: '#166534', flex: 1 }}
                  >
                    All Google reviews answered!
                  </Text>
                </View>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => setRulesModalOpen(true)}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 3,
                    backgroundColor: '#DCFCE7',
                    paddingHorizontal: 8,
                    paddingVertical: 4,
                    borderRadius: 6,
                  }}
                >
                  <MaterialIcons name="tune" size={12} color="#15803D" />
                  <Text style={{ fontSize: 10.5, fontWeight: '800', color: '#15803D' }}>AI Rules</Text>
                </Pressable>
              </View>
            );
          }

          return null;
        })()}

        <Pressable accessibilityRole="button" accessibilityState={{expanded:settingsOpen}} onPress={()=>setSettingsOpen(!settingsOpen)} style={{paddingVertical:12}}><Text style={{color:'#007841',fontWeight:'700'}}>{settingsOpen?'Hide review tools':'Review insights & tools'}</Text></Pressable>
        {settingsOpen && <>
        {/* ── TOP CAROUSEL: SLIDE 1 (Google Ratings) | SLIDE 2 (Reviews Trend) ── */}
        <View
          onLayout={(e) => setSlideWidth(e.nativeEvent.layout.width)}
          style={{
            backgroundColor: '#FFFFFF',
            borderRadius: 16,
            borderWidth: 1,
            borderColor: '#E2E8F0',
            overflow: 'hidden',
            marginBottom: 8,
          }}
        >
          <ScrollView
            horizontal
            pagingEnabled
            showsHorizontalScrollIndicator={false}
            onScroll={(e) => {
              const x = e.nativeEvent.contentOffset.x;
              const idx = Math.round(x / Math.max(1, slideWidth));
              setTopSlide(idx);
            }}
            scrollEventThrottle={16}
          >
            {/* Slide 1: Google Ratings (Screenshot 08.55.28 (3)) */}
            <View
              style={{
                width: slideWidth,
                paddingVertical: 24,
                alignItems: 'center',
                justifyContent: 'center',
                gap: 8,
              }}
            >
              {/* Google colored logo header */}
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <Text style={{ fontSize: 18, fontWeight: '800' }}>
                  <Text style={{ color: '#4285F4' }}>G</Text>
                  <Text style={{ color: '#EA4335' }}>o</Text>
                  <Text style={{ color: '#FBBC05' }}>o</Text>
                  <Text style={{ color: '#4285F4' }}>g</Text>
                  <Text style={{ color: '#34A853' }}>l</Text>
                  <Text style={{ color: '#EA4335' }}>e</Text>
                </Text>
                <Text style={{ fontSize: 18, fontWeight: '800', color: '#0F172A' }}>Ratings</Text>
              </View>

              {/* Big bold rating number */}
              <Text
                style={{
                  fontSize: 52,
                  fontWeight: '900',
                  color: '#F59E0B',
                  letterSpacing: -1,
                  lineHeight: 56,
                }}
              >
                {averageRating}
              </Text>

              {/* 5 Stars */}
              <View style={{ flexDirection: 'row', gap: 4 }}>
                {[1, 2, 3, 4, 5].map((s) => {
                  const ratingNum = parseFloat(averageRating);
                  const filled = s <= Math.round(ratingNum);
                  return (
                    <MaterialIcons
                      key={s}
                      name="star"
                      size={22}
                      color={filled ? '#F59E0B' : '#CBD5E1'}
                    />
                  );
                })}
              </View>

              <Text style={{ fontSize: 13, color: '#64748B', fontWeight: '600' }}>
                Based on {totalRatings || all.length} ratings
              </Text>
            </View>

            {/* Slide 2: Reviews Trend Chart */}
            <View
              style={{
                width: slideWidth,
                padding: 16,
                gap: 12,
              }}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <Text style={{ fontSize: 16, fontWeight: '800', color: '#0F172A' }}>Reviews Trend</Text>
                  {all.length > 0 && (
                    <View style={{ backgroundColor: '#DCFCE7', paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6 }}>
                      <Text style={{ fontSize: 10, fontWeight: '800', color: '#047857' }}>
                        {all.length} {all.length === 1 ? 'Review' : 'Reviews'}
                      </Text>
                    </View>
                  )}
                </View>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                  <MaterialIcons name="filter-list" size={15} color="#009F50" />
                  <Text style={{ fontSize: 12, fontWeight: '700', color: '#009F50' }}>5 Weeks</Text>
                </View>
              </View>

              {/* Weekly trend chart area */}
              <View style={{ height: 120, justifyContent: 'space-between', paddingVertical: 4, position: 'relative' }}>
                {[10.0, 8.0, 6.0, 4.0, 2.0, 0.0].map((val) => (
                  <View key={val} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    <Text style={{ fontSize: 10, color: '#94A3B8', width: 24, textAlign: 'right' }}>
                      {val.toFixed(1)}
                    </Text>
                    <View style={{ flex: 1, height: 1, backgroundColor: '#F1F5F9' }} />
                  </View>
                ))}

                {/* Dynamic Trend Bars and Nodes */}
                <View
                  style={{
                    position: 'absolute',
                    left: 36,
                    right: 8,
                    top: 6,
                    bottom: 4,
                    flexDirection: 'row',
                    alignItems: 'flex-end',
                    justifyContent: 'space-between',
                  }}
                >
                  {weeklyTrendData.map((item) => (
                    <View key={item.week} style={{ alignItems: 'center', width: 36 }}>
                      {/* Rating / count badge above node */}
                      <Text style={{ fontSize: 9.5, fontWeight: '800', color: item.count > 0 ? '#009F50' : '#94A3B8', marginBottom: 2 }}>
                        {item.count > 0 ? `${item.count}★` : '—'}
                      </Text>

                      {/* Dynamic vertical bar stem */}
                      <View
                        style={{
                          width: 8,
                          height: item.height,
                          borderRadius: 4,
                          backgroundColor: item.count > 0 ? '#34D399' : '#E2E8F0',
                          opacity: item.count > 0 ? 0.9 : 0.4,
                          marginBottom: 4,
                        }}
                      />

                      {/* Circular node */}
                      <View
                        style={{
                          width: 14,
                          height: 14,
                          borderRadius: 7,
                          backgroundColor: item.count > 0 ? '#009F50' : '#CBD5E1',
                          borderWidth: 2,
                          borderColor: '#FFFFFF',
                          shadowColor: '#000',
                          shadowOffset: { width: 0, height: 1 },
                          shadowOpacity: 0.15,
                          shadowRadius: 2,
                          elevation: 2,
                        }}
                      />

                      {/* Week label */}
                      <Text style={{ fontSize: 10, fontWeight: '700', color: '#64748B', marginTop: 4 }}>
                        {item.week}
                      </Text>
                    </View>
                  ))}
                </View>
              </View>
            </View>

            {/* Slide 3: What Customers Say (Sentiment & Top Themes) */}
            <View style={{ width: SCREEN_WIDTH - 32, padding: 14, gap: 10 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                <Text style={{ fontSize: 16, fontWeight: '800', color: '#0F172A' }}>What Customers Say</Text>
                <View style={{ backgroundColor: '#EFF6FF', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 10 }}>
                  <Text style={{ fontSize: 11, fontWeight: '700', color: '#2563EB' }}>AI Summary</Text>
                </View>
              </View>
              {(() => {
                const total = all.length;
                if (total === 0) {
                  return (
                    <Text style={{ fontSize: 12.5, color: '#64748B', paddingVertical: 14 }}>
                      Sync your Google reviews to see customer sentiment and top mentioned themes.
                    </Text>
                  );
                }
                const positive = all.filter((r) => (r.rating || 0) >= 4).length;
                const neutral = all.filter((r) => (r.rating || 0) === 3).length;
                const critical = all.filter((r) => (r.rating || 0) > 0 && (r.rating || 0) <= 2).length;
                const posPct = Math.round((positive / total) * 100);
                const stopWords = new Set(['that','this','with','from','they','were','have','been','very','good','great','best','nice','their','there','about','would','which','really','always','service','services','company','business','place']);
                const freq = new Map<string, number>();
                for (const r of all) {
                  const words = String(r.comment || '').toLowerCase().replace(/[^a-z\s]/g, ' ').split(/\s+/);
                  for (const w of words) {
                    if (w.length < 4 || stopWords.has(w)) continue;
                    freq.set(w, (freq.get(w) || 0) + 1);
                  }
                }
                const topThemes = Array.from(freq.entries())
                  .sort((a, b) => b[1] - a[1])
                  .slice(0, 5);

                return (
                  <View style={{ gap: 10 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                      <Text style={{ fontSize: 12.5, fontWeight: '700', color: '#16A34A' }}>
                        {posPct}% Positive ({positive})
                      </Text>
                      <Text style={{ fontSize: 12, color: '#64748B', fontWeight: '600' }}>
                        {neutral} Neutral · {critical} Critical
                      </Text>
                    </View>
                    <View style={{ height: 8, borderRadius: 4, backgroundColor: '#F1F5F9', flexDirection: 'row', overflow: 'hidden' }}>
                      {positive > 0 && <View style={{ flex: positive, backgroundColor: '#22C55E' }} />}
                      {neutral > 0 && <View style={{ flex: neutral, backgroundColor: '#F59E0B' }} />}
                      {critical > 0 && <View style={{ flex: critical, backgroundColor: '#EF4444' }} />}
                    </View>
                    {topThemes.length > 0 ? (
                      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                        {topThemes.map(([word, count]) => (
                          <View
                            key={word}
                            style={{
                              backgroundColor: '#F8FAFC',
                              borderWidth: 1,
                              borderColor: '#E2E8F0',
                              paddingHorizontal: 9,
                              paddingVertical: 4,
                              borderRadius: 12,
                            }}
                          >
                            <Text style={{ fontSize: 11.5, fontWeight: '600', color: '#334155' }}>
                              {word} ({count})
                            </Text>
                          </View>
                        ))}
                      </View>
                    ) : (
                      <Text style={{ fontSize: 12, color: '#64748B' }}>
                        Most reviews are star-only ratings without written comments yet.
                      </Text>
                    )}
                  </View>
                );
              })()}
            </View>
          </ScrollView>

          {/* 3 Carousel dots indicator */}
          <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 6, paddingBottom: 10 }}>
            {[0, 1, 2].map((dotIdx) => (
              <View
                key={dotIdx}
                style={{
                  width: 6,
                  height: 6,
                  borderRadius: 3,
                  backgroundColor: topSlide === dotIdx ? '#2563EB' : '#E2E8F0',
                }}
              />
            ))}
          </View>
        </View>


        {/* ── AI AUTO-REPLY & PUBLISH TOGGLE CARD ── */}
        <View
          style={{
            backgroundColor: effectiveAutoReply ? '#F0FDF4' : '#F8FAFC',
            borderWidth: 1.5,
            borderColor: effectiveAutoReply ? '#BBF7D0' : '#E2E8F0',
            borderRadius: 14,
            padding: 13,
            marginBottom: 12,
            shadowColor: '#0F172A',
            shadowOpacity: 0.04,
            shadowOffset: { width: 0, height: 2 },
            shadowRadius: 4,
            elevation: 1,
          }}
        >
          {/* Main Auto-Reply & Publish Toggle Row */}
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <View style={{ flex: 1, marginRight: 10 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <MaterialIcons
                  name="bolt"
                  size={18}
                  color={effectiveAutoReply ? '#16A34A' : '#64748B'}
                />
                <Text
                  style={{
                    fontSize: 14,
                    fontWeight: '800',
                    color: effectiveAutoReply ? '#14532D' : '#0F172A',
                  }}
                >
                  AI Auto-Reply & Publish
                </Text>
                {effectiveAutoReply && (
                  <View
                    style={{
                      paddingHorizontal: 6,
                      paddingVertical: 1.5,
                      borderRadius: 4,
                      backgroundColor: '#DCFCE7',
                    }}
                  >
                    <Text style={{ fontSize: 9.5, fontWeight: '800', color: '#15803D' }}>
                      ON
                    </Text>
                  </View>
                )}
              </View>
              <Text
                style={{
                  fontSize: 11.5,
                  color: effectiveAutoReply ? '#166534' : '#64748B',
                  marginTop: 2,
                  lineHeight: 16,
                }}
              >
                {effectiveAutoReply
                  ? effectiveAutoPublish
                    ? 'Automatically generates & posts replies to Google Maps for 4★ & 5★ reviews.'
                    : 'Automatically generates AI drafts for reviews (requires 1-tap publish).'
                  : 'Manual review mode. Turn ON to automatically answer reviews.'}
              </Text>
            </View>

            <Switch
              value={effectiveAutoReply}
              onValueChange={(val) => void handleToggleAutoReply(val)}
              trackColor={{ false: '#CBD5E1', true: '#86EFAC' }}
              thumbColor={effectiveAutoReply ? '#16A34A' : '#F1F5F9'}
              ios_backgroundColor="#CBD5E1"
            />
          </View>

          {/* Sub-Option: Auto-Publish directly to Google Maps */}
          {effectiveAutoReply && (
            <View
              style={{
                marginTop: 10,
                paddingTop: 10,
                borderTopWidth: 1,
                borderTopColor: '#DCFCE7',
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
              }}
            >
              <View style={{ flex: 1, marginRight: 10 }}>
                <Text style={{ fontSize: 12, fontWeight: '700', color: '#166534' }}>
                  Publish directly to Google Maps
                </Text>
                <Text style={{ fontSize: 10.5, color: '#15803D' }}>
                  {effectiveAutoPublish
                    ? 'Replies post to Google automatically without manual approval'
                    : 'Saves as drafts for your quick 1-tap review'}
                </Text>
              </View>
              <Switch
                value={effectiveAutoPublish}
                onValueChange={(val) => void handleToggleAutoPublish(val)}
                trackColor={{ false: '#CBD5E1', true: '#86EFAC' }}
                thumbColor={effectiveAutoPublish ? '#16A34A' : '#F1F5F9'}
                ios_backgroundColor="#CBD5E1"
                style={{ transform: [{ scaleX: 0.85 }, { scaleY: 0.85 }] }}
              />
            </View>
          )}

          {/* Pending Reviews Batch Action & Sync Row */}
          <View
            style={{
              marginTop: 10,
              paddingTop: 10,
              borderTopWidth: 1,
              borderTopColor: effectiveAutoReply ? '#DCFCE7' : '#E2E8F0',
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
            }}
          >
            <View style={{ flex: 1, marginRight: 8 }}>
              {pending.length > 0 ? (
                <Text style={{ fontSize: 11.5, fontWeight: '700', color: '#1E40AF' }}>
                  ⚡ {pending.length} pending review{pending.length === 1 ? '' : 's'} waiting
                </Text>
              ) : (
                <Text style={{ fontSize: 11, color: '#64748B' }}>
                  All reviews answered. Sync with Maps below.
                </Text>
              )}
            </View>

            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              {pending.length > 0 && (
                <Pressable
                  disabled={autoReplyBusy}
                  onPress={() => void handleTriggerAutoReply()}
                  style={({ pressed }) => ({
                    backgroundColor: '#2563EB',
                    paddingHorizontal: 12,
                    paddingVertical: 6,
                    borderRadius: 8,
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 4,
                    opacity: autoReplyBusy ? 0.6 : pressed ? 0.85 : 1,
                  })}
                >
                  {autoReplyBusy ? (
                    <ActivityIndicator size="small" color="#FFFFFF" />
                  ) : (
                    <>
                      <MaterialIcons name="bolt" size={14} color="#FFFFFF" />
                      <Text style={{ fontSize: 11.5, fontWeight: '800', color: '#FFFFFF' }}>
                        Auto-Reply Now
                      </Text>
                    </>
                  )}
                </Pressable>
              )}

              <Pressable
                disabled={syncBusy}
                onPress={() => void handleSyncGoogle()}
                style={({ pressed }) => ({
                  backgroundColor: '#FFFFFF',
                  borderWidth: 1,
                  borderColor: '#CBD5E1',
                  paddingHorizontal: 10,
                  paddingVertical: 6,
                  borderRadius: 8,
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 4,
                  opacity: syncBusy ? 0.6 : pressed ? 0.85 : 1,
                })}
              >
                {syncBusy ? (
                  <ActivityIndicator size="small" color="#0F172A" />
                ) : (
                  <>
                    <MaterialIcons name="refresh" size={13} color="#0F172A" />
                    <Text style={{ fontSize: 11, fontWeight: '700', color: '#0F172A' }}>
                      Sync Maps
                    </Text>
                  </>
                )}
              </Pressable>

              <Pressable
                disabled={metaSyncBusy}
                onPress={() => void handleSyncMeta()}
                style={({ pressed }) => ({
                  backgroundColor: '#EFF6FF',
                  borderWidth: 1,
                  borderColor: '#BFDBFE',
                  paddingHorizontal: 10,
                  paddingVertical: 6,
                  borderRadius: 8,
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 4,
                  opacity: metaSyncBusy ? 0.6 : pressed ? 0.85 : 1,
                })}
              >
                {metaSyncBusy ? (
                  <ActivityIndicator size="small" color="#1D4ED8" />
                ) : (
                  <>
                    <MaterialIcons name="public" size={13} color="#1D4ED8" />
                    <Text style={{ fontSize: 11, fontWeight: '700', color: '#1D4ED8' }}>
                      Sync FB & IG
                    </Text>
                  </>
                )}
              </Pressable>
            </View>
          </View>
        </View>

        {/* 1-Tap WhatsApp Google Reviews Highlight Card */}
        <View
          style={{
            backgroundColor: '#F0FDF4',
            borderColor: '#BBF7D0',
            borderWidth: 1,
            borderRadius: 16,
            padding: 14,
            marginBottom: 12,
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
            shadowColor: '#16A34A',
            shadowOffset: { width: 0, height: 2 },
            shadowOpacity: 0.05,
            shadowRadius: 4,
            elevation: 2,
          }}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 }}>
            <View
              style={{
                width: 42,
                height: 42,
                borderRadius: 21,
                backgroundColor: '#25D366',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <MaterialIcons name="chat" size={22} color="#FFFFFF" />
            </View>
            <View style={{ flex: 1 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <Text style={{ fontSize: 13, fontWeight: '800', color: '#166534' }}>
                  1-Tap WhatsApp Reviews
                </Text>
                <View style={{ backgroundColor: '#DCFCE7', paddingHorizontal: 6, paddingVertical: 2, borderRadius: 8 }}>
                  <Text style={{ fontSize: 9, fontWeight: '800', color: '#15803D' }}>DIRECT</Text>
                </View>
              </View>
              <Text style={{ fontSize: 11, color: '#15803D', marginTop: 2, lineHeight: 15 }}>
                Send personalized 5-star Google review invites directly to customer chats.
              </Text>
            </View>
          </View>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Send Review Request on WhatsApp"
            onPress={() => setReviewSheetOpen(true)}
            style={({ pressed }) => ({
              backgroundColor: '#16A34A',
              paddingHorizontal: 12,
              paddingVertical: 8,
              borderRadius: 10,
              opacity: pressed ? 0.85 : 1,
            })}
          >
            <Text style={{ color: '#FFFFFF', fontSize: 11, fontWeight: '800' }}>
              Request →
            </Text>
          </Pressable>
        </View>

        </>}
        {/* ── GBP SYNC / CONNECTION STATUS BAR ── */}
        {!gbpPlace.loading && connectionState !== 'connected' ? (
          <View
            style={{
              backgroundColor: '#FFFBEB',
              borderWidth: 1,
              borderColor: '#FDE68A',
              borderRadius: 12,
              padding: 12,
              marginBottom: 10,
              flexDirection: 'row',
              alignItems: 'center',
              gap: 10,
            }}
          >
            <MaterialIcons name="info-outline" size={18} color="#92400E" />
            <Text style={{ flex: 1, fontSize: 12, fontWeight: '600', color: '#92400E', lineHeight: 17 }}>
              {connectionState === 'select_profile'
                ? 'Select your Google Business location to load and sync reviews.'
                : connectionState === 'reconnect_required'
                  ? 'Google Business Profile session expired. Reconnect to sync reviews.'
                  : connectionState === 'pending_approval'
                    ? 'Google Business API approval is pending — reviews will sync once approved.'
                    : 'Connect your Google Business Profile to sync Google Maps reviews.'}
            </Text>
            {connectionState !== 'pending_approval' ? (
              <Pressable
                accessibilityRole="button"
                onPress={() => router.push('/select-profile')}
                style={({ pressed }) => ({
                  backgroundColor: '#0F172A',
                  paddingHorizontal: 11,
                  paddingVertical: 6,
                  borderRadius: 8,
                  opacity: pressed ? 0.8 : 1,
                })}
              >
                <Text style={{ color: '#FFFFFF', fontSize: 11.5, fontWeight: '700' }}>
                  {connectionState === 'select_profile'
                    ? 'Select Profile'
                    : connectionState === 'reconnect_required'
                      ? 'Reconnect'
                      : 'Connect'}
                </Text>
              </Pressable>
            ) : null}
          </View>
        ) : (
          <View
            style={{
              backgroundColor: '#FFFFFF',
              borderWidth: 1,
              borderColor: '#E2E8F0',
              borderRadius: 12,
              paddingHorizontal: 12,
              paddingVertical: 9,
              marginBottom: 10,
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 8,
            }}
          >
            <Text style={{ flex: 1, fontSize: 12, fontWeight: '600', color: '#475569' }} numberOfLines={1}>
              {syncBusy
                ? 'Syncing reviews from Google Maps…'
                : effectiveTotalReviews > 0
                  ? `${effectiveTotalReviews} review${effectiveTotalReviews === 1 ? '' : 's'} synced from Google Maps`
                  : 'Sync latest reviews from Google Maps'}
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Sync Google Reviews"
              disabled={syncBusy}
              onPress={() => void handleSyncGoogle()}
              style={({ pressed }) => ({
                backgroundColor: '#F0FDF4',
                borderWidth: 1,
                borderColor: '#BBF7D0',
                paddingHorizontal: 11,
                paddingVertical: 6,
                borderRadius: 8,
                flexDirection: 'row',
                alignItems: 'center',
                gap: 5,
                opacity: syncBusy ? 0.6 : pressed ? 0.8 : 1,
              })}
            >
              {syncBusy ? (
                <ActivityIndicator size="small" color="#0B9042" />
              ) : (
                <MaterialIcons name="sync" size={14} color="#0B9042" />
              )}
              <Text style={{ fontSize: 11.5, fontWeight: '700', color: '#0B9042' }}>
                {syncBusy ? 'Syncing…' : 'Sync Reviews'}
              </Text>
            </Pressable>
          </View>
        )}

        {/* ── CHANNEL SOURCE FILTER PILLS: All | Google | Facebook | Instagram ── */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingBottom: 8 }}
        >
          {(
            [
              { id: 'all', label: 'All Channels' },
              { id: 'google', label: 'Google' },
              { id: 'facebook', label: 'Facebook' },
              { id: 'instagram', label: 'Instagram' },
            ] as const
          ).map((ch) => (
            <Pressable
              key={ch.id}
              onPress={() => setSourceFilter(ch.id)}
              style={{
                backgroundColor: sourceFilter === ch.id ? '#1E293B' : '#FFFFFF',
                borderWidth: 1,
                borderColor: sourceFilter === ch.id ? '#1E293B' : '#E2E8F0',
                paddingHorizontal: 11,
                paddingVertical: 5,
                borderRadius: 16,
              }}
            >
              <Text
                style={{
                  fontSize: 11,
                  fontWeight: '700',
                  color: sourceFilter === ch.id ? '#FFFFFF' : '#475569',
                }}
              >
                {ch.label}
              </Text>
            </Pressable>
          ))}
        </ScrollView>

        {metaMissingScopes.length > 0 ? (
          <View
            style={{
              backgroundColor: '#FFFBEB',
              borderWidth: 1,
              borderColor: '#FDE68A',
              borderRadius: 12,
              padding: 10,
              marginBottom: 8,
              gap: 6,
            }}
          >
            <Text style={{ fontSize: 11.5, fontWeight: '700', color: '#92400E' }}>
              Meta scopes needed: {metaMissingScopes.join(', ')}
            </Text>
            <Pressable
              onPress={() => router.push('/integrations')}
              style={{
                alignSelf: 'flex-start',
                backgroundColor: '#1D4ED8',
                paddingHorizontal: 10,
                paddingVertical: 5,
                borderRadius: 8,
              }}
            >
              <Text style={{ color: '#FFFFFF', fontSize: 11, fontWeight: '700' }}>
                Reconnect Facebook / Instagram
              </Text>
            </Pressable>
          </View>
        ) : null}

        {/* ── REVIEW LIST ── */}
        {(filter==='needs_reply'?pendingFeed.loading:reviews.loading) ? (
          <Loading />
        ) : shown.length === 0 ? (
          <View style={{ gap: 10 }}>
            <Empty
              title={
                filter === 'needs_reply' && effectiveTotalReviews > 0
                  ? 'No reviews waiting for a reply'
                  : filter === 'needs_reply'
                    ? 'No unreplied reviews found'
                    : filter === 'critical'
                      ? 'No critical reviews 🎉'
                      : 'No reviews synced yet'
              }
              detail={
                filter === 'needs_reply' && effectiveTotalReviews > 0
                  ? `All ${effectiveTotalReviews} synced review${effectiveTotalReviews === 1 ? '' : 's'} already have a reply. Switch to All to view them.`
                  : connectionState === 'connected'
                    ? 'Tap "Sync Google Reviews" below to fetch your latest customer reviews from Google Maps.'
                    : 'Connect or select your Google Business Profile to import reviews.'
              }
            />
            {filter === 'needs_reply' && effectiveTotalReviews > 0 ? (
              <Action
                label={`View All ${effectiveTotalReviews} Reviews`}
                icon="list"
                onPress={() => handleSelectFilter('all')}
              />
            ) : connectionState === 'connected' ? (
              <Action
                label={syncBusy ? 'Syncing Google Reviews…' : 'Sync Google Reviews'}
                icon="sync"
                disabled={syncBusy}
                onPress={() => void handleSyncGoogle()}
              />
            ) : connectionState !== 'pending_approval' ? (
              <Action
                label={connectionState === 'select_profile' ? 'Select Google Profile' : 'Connect Google Business'}
                icon="storefront"
                onPress={() => router.push('/select-profile')}
              />
            ) : null}
          </View>
        ) : (
          visibleReviews.map((review) => {
            const reply = parseReply(review);
            const author = review.authorName || 'Google User';
            const rating = Math.max(1, Math.min(5, Math.round(review.rating || 0)));
            const initial = author.trim().charAt(0).toUpperCase() || 'U';

            // Calculate relative time (e.g. Just now, 2h ago, or Updated just now)
            const timeLabel = formatReviewTime(review);

            const avatarColors = ['#2563EB', '#059669', '#7C3AED', '#D97706', '#DB2777', '#0891B2'];
            const avatarColor = avatarColors[initial.charCodeAt(0) % avatarColors.length];

            return (
              <Card key={review.id} style={{ gap: 12, borderRadius: 16, padding: 16, marginBottom: 10 }}>
                {/* Reviewer Header Row */}
                <View style={{ flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between' }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, flex: 1 }}>
                    <View
                      style={{
                        width: 44,
                        height: 44,
                        borderRadius: 22,
                        backgroundColor: avatarColor,
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      <Text style={{ color: '#FFFFFF', fontSize: 18, fontWeight: '800' }}>{initial}</Text>
                    </View>

                    <View style={{ flex: 1 }}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                        <Text
                          style={{
                            fontSize: 15,
                            fontWeight: '800',
                            color: '#0F172A',
                            textDecorationLine: 'underline',
                            flexShrink: 1,
                          }}
                          numberOfLines={1}
                        >
                          {author}
                        </Text>
                        {review.source === 'facebook' || review.source === 'instagram' ? (
                          <View
                            style={{
                              backgroundColor: review.source === 'facebook' ? '#EFF6FF' : '#FDF2F8',
                              paddingHorizontal: 6,
                              paddingVertical: 2,
                              borderRadius: 6,
                            }}
                          >
                            <Text
                              style={{
                                fontSize: 9.5,
                                fontWeight: '800',
                                color: review.source === 'facebook' ? '#1D4ED8' : '#BE185D',
                              }}
                            >
                              {review.source === 'facebook' ? 'FACEBOOK' : 'INSTAGRAM'}
                            </Text>
                          </View>
                        ) : null}
                      </View>
                      {/* Orange Stars row */}
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3, marginTop: 4 }}>
                        {[1, 2, 3, 4, 5].map((star) => (
                          <MaterialIcons
                            key={star}
                            name="star"
                            size={16}
                            color={star <= rating ? '#F59E0B' : '#E2E8F0'}
                          />
                        ))}
                      </View>
                    </View>
                  </View>

                  <View style={{ alignItems: 'flex-end', gap: 4 }}>
                    <Text style={{ fontSize: 12, color: '#94A3B8', fontWeight: '500' }}>{timeLabel}</Text>
                    {(() => {
                      const flag = parseClientFlagReport(review);
                      const isLow = rating <= 3;
                      if (flag) {
                        return (
                          <Pressable
                            onPress={() => setReportTargetReview(review)}
                            style={{
                              flexDirection: 'row',
                              alignItems: 'center',
                              gap: 4,
                              paddingHorizontal: 8,
                              paddingVertical: 3,
                              borderRadius: 999,
                              backgroundColor: '#FEF2F2',
                              borderWidth: 1,
                              borderColor: '#FECACA',
                            }}
                          >
                            <MaterialIcons
                              name="flag"
                              size={12}
                              color={flag.flagStatus === 'resolved' ? '#059669' : '#DC2626'}
                            />
                            <Text
                              style={{
                                fontSize: 10.5,
                                fontWeight: '800',
                                color: flag.flagStatus === 'resolved' ? '#047857' : '#B91C1C',
                              }}
                            >
                              {flag.flagStatus === 'resolved'
                                ? 'Resolved'
                                : flag.flagStatus === 'appealed_on_google'
                                  ? 'Appealed'
                                  : flag.hideOnPublicPage
                                    ? 'Flagged · Hidden'
                                    : 'Flagged'}
                            </Text>
                          </Pressable>
                        );
                      }
                      return (
                        <Pressable
                          onPress={() => setReportTargetReview(review)}
                          hitSlop={6}
                          style={{
                            flexDirection: 'row',
                            alignItems: 'center',
                            gap: 4,
                            paddingHorizontal: 8,
                            paddingVertical: 3,
                            borderRadius: 999,
                            backgroundColor: isLow ? '#FFF1F2' : '#F8FAFC',
                            borderWidth: 1,
                            borderColor: isLow ? '#FECDD3' : '#E2E8F0',
                          }}
                        >
                          <MaterialIcons
                            name="outlined-flag"
                            size={12}
                            color={isLow ? '#E11D48' : '#64748B'}
                          />
                          <Text
                            style={{
                              fontSize: 10.5,
                              fontWeight: '700',
                              color: isLow ? '#BE123C' : '#64748B',
                            }}
                          >
                            Report
                          </Text>
                        </Pressable>
                      );
                    })()}
                  </View>
                </View>

                {/* Review written comment if present */}
                {review.comment ? (
                  <Text style={{ fontSize: 13.5, lineHeight: 20, color: '#334155' }}>
                    {review.comment}
                  </Text>
                ) : null}

                {/* ── REPLIED STATE (Screenshots 08.55.28 & 08.55.29 (2)) ── */}
                {reply ? (
                  <View style={{ gap: 10, marginTop: 4 }}>
                    {/* Owner Sub-header: O Owner | You replied 22h ago | 🗑 ✏️ */}
                    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                        <View
                          style={{
                            width: 32,
                            height: 32,
                            borderRadius: 16,
                            backgroundColor: '#FB7185',
                            alignItems: 'center',
                            justifyContent: 'center',
                          }}
                        >
                          <Text style={{ color: '#FFFFFF', fontSize: 14, fontWeight: '800' }}>O</Text>
                        </View>
                        <View>
                          <Text style={{ fontSize: 13.5, fontWeight: '800', color: '#0F172A' }}>
                            {reply.repliedBy || 'Owner'}
                          </Text>
                          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 2 }}>
                            <Text style={{ fontSize: 11, color: '#64748B' }}>
                              {reply.repliedAt ? `Replied ${relativeDate(reply.repliedAt) || 'recently'}` : 'Replied'}
                            </Text>
                            <Text style={{ fontSize: 10, color: '#CBD5E1' }}>•</Text>
                            {review.source === 'facebook' || review.source === 'instagram' ? (
                              reply.publishedToMeta ? (
                                <Text style={{ fontSize: 11, fontWeight: '700', color: '#059669' }}>
                                  🟢 Live on {review.source === 'instagram' ? 'Instagram' : 'Facebook'}
                                </Text>
                              ) : (
                                <Text style={{ fontSize: 11, fontWeight: '700', color: '#D97706' }}>
                                  {reply.metaReplyTargetId ? 'Saved · Not synced to Meta' : 'Saved in BGOS'}
                                </Text>
                              )
                            ) : reply.publishedToGoogle ? (
                              <Text style={{ fontSize: 11, fontWeight: '700', color: '#059669' }}>
                                🟢 Live on Google
                              </Text>
                            ) : (
                              <Text style={{ fontSize: 11, fontWeight: '700', color: '#D97706' }}>
                                {reply.moderationState === "PENDING" ? "Pending Google approval · editing locked" : reply.moderationState === "REJECTED" ? "Rejected by Google" : "Draft · Not on Google Maps"}
                              </Text>
                            )}
                          </View>
                        </View>
                      </View>

                      {/* Action Icons: Delete 🗑 and Edit ✏️ */}
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel="Delete reply"
                          disabled={deleteBusyId === review.id || review.status === "pending" || reply.moderationState === "PENDING"}
                          onPress={() => confirmDeleteReply(review)}
                          hitSlop={8}
                        >
                          {deleteBusyId === review.id ? (
                            <ActivityIndicator size="small" color="#DC2626" />
                          ) : (
                            <MaterialIcons name="delete-outline" size={20} color="#64748B" />
                          )}
                        </Pressable>

                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel="Edit reply"
                          disabled={review.status === "pending" || reply.moderationState === "PENDING"}
                          onPress={() => {
                            setEditingId(review.id);
                            setEditingText(reply.text);
                          }}
                          hitSlop={8}
                        >
                          <MaterialIcons name="edit" size={19} color="#64748B" />
                        </Pressable>
                      </View>
                    </View>

                    {/* KEYWORD USED & SEARCH VOLUME TABLE */}
                    {reply.keywords && reply.keywords.length > 0 ? (
                      <View
                        style={{
                          borderRadius: 10,
                          borderWidth: 1,
                          borderColor: '#E2E8F0',
                          overflow: 'hidden',
                          backgroundColor: '#FFFFFF',
                        }}
                      >
                        {/* Table Header */}
                        <View
                          style={{
                            flexDirection: 'row',
                            backgroundColor: '#F8FAFC',
                            paddingVertical: 9,
                            paddingHorizontal: 12,
                            borderBottomWidth: 1,
                            borderBottomColor: '#E2E8F0',
                          }}
                        >
                          <Text style={{ flex: 1.5, fontSize: 12, fontWeight: '700', color: '#64748B' }}>
                            Keyword Used
                          </Text>
                          <Text style={{ flex: 1, fontSize: 12, fontWeight: '700', color: '#64748B', textAlign: 'right' }}>
                            Search Volume
                          </Text>
                        </View>

                        {/* Table Rows */}
                        {reply.keywords.map((kw, i) => (
                          <View
                            key={i}
                            style={{
                              flexDirection: 'row',
                              alignItems: 'center',
                              paddingVertical: 10,
                              paddingHorizontal: 12,
                              borderBottomWidth: i < (reply.keywords?.length || 0) - 1 ? 1 : 0,
                              borderBottomColor: '#F1F5F9',
                            }}
                          >
                            <View style={{ flex: 1.5, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                              <MaterialIcons name="search" size={15} color="#94A3B8" />
                              <Text style={{ fontSize: 12.5, fontWeight: '600', color: '#0F172A', flex: 1 }}>
                                {kw.keyword}
                              </Text>
                            </View>
                            <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 4 }}>
                              <Text style={{ fontSize: 12.5, fontWeight: '700', color: '#0F172A' }}>
                                {kw.volume.replace(' ↗', '')}
                              </Text>
                              <MaterialIcons name="trending-up" size={14} color="#2563EB" />
                            </View>
                          </View>
                        ))}
                      </View>
                    ) : null}

                    {/* Inline Edit Mode or Rendered Text with Read More */}
                    {editingId === review.id ? (
                      <View style={{ gap: 8, marginTop: 4 }}>
                        <TextInput
                          multiline
                          value={editingText}
                          onChangeText={setEditingText}
                          style={[ui.input, { minHeight: 90, textAlignVertical: 'top', fontSize: 13, backgroundColor: '#FFFFFF' }]}
                        />
                        <View style={{ flexDirection: 'row', gap: 8 }}>
                          <Pressable
                            disabled={replyBusyId === review.id}
                            onPress={() => void publishReply(review, editingText)}
                            style={{
                              backgroundColor: '#0F172A',
                              paddingHorizontal: 16,
                              paddingVertical: 8,
                              borderRadius: 10,
                              alignItems: 'center',
                            }}
                          >
                            <Text style={{ color: '#FFFFFF', fontWeight: '700', fontSize: 12.5 }}>Save & Publish</Text>
                          </Pressable>
                          <Pressable
                            onPress={() => setEditingId(null)}
                            style={{
                              paddingHorizontal: 14,
                              paddingVertical: 8,
                              borderRadius: 10,
                              borderWidth: 1,
                              borderColor: '#E2E8F0',
                            }}
                          >
                            <Text style={{ color: '#64748B', fontWeight: '700', fontSize: 12.5 }}>Cancel</Text>
                          </Pressable>
                        </View>
                      </View>
                    ) : (
                      <View style={{ gap: 8 }}>
                        <Text style={{ fontSize: 13.5, lineHeight: 21, color: '#1E293B' }}>
                          {reply.text}
                        </Text>
                        {!reply.publishedToGoogle ? (
                          <View style={{ flexDirection: 'row', gap: 8, marginTop: 4 }}>
                            <Pressable
                              accessibilityRole="button"
                              disabled={replyBusyId === review.id}
                              onPress={() => void publishReply(review, reply.text)}
                              style={{
                                flex: 1.2,
                                flexDirection: 'row',
                                alignItems: 'center',
                                justifyContent: 'center',
                                gap: 6,
                                paddingVertical: 8,
                                paddingHorizontal: 10,
                                borderRadius: 10,
                                backgroundColor: '#2563EB',
                              }}
                            >
                              {replyBusyId === review.id ? (
                                <ActivityIndicator size="small" color="#FFFFFF" />
                              ) : (
                                <>
                                  <MaterialIcons name="bolt" size={14} color="#FFFFFF" />
                                  <Text style={{ fontSize: 12, fontWeight: '700', color: '#FFFFFF' }}>Push to Google</Text>
                                </>
                              )}
                            </Pressable>
                            <Pressable
                              accessibilityRole="button"
                              onPress={() => void handleShareReply(reply.text)}
                              style={{
                                flex: 1,
                                flexDirection: 'row',
                                alignItems: 'center',
                                justifyContent: 'center',
                                gap: 6,
                                paddingVertical: 8,
                                paddingHorizontal: 10,
                                borderRadius: 10,
                                backgroundColor: '#F1F5F9',
                                borderWidth: 1,
                                borderColor: '#E2E8F0',
                              }}
                            >
                              <MaterialIcons name="content-copy" size={14} color="#0F172A" />
                              <Text style={{ fontSize: 12, fontWeight: '700', color: '#0F172A' }}>Copy</Text>
                            </Pressable>
                            <Pressable
                              accessibilityRole="button"
                              onPress={() => void handleOpenMaps(reply.mapsUrl)}
                              style={{
                                width: 36,
                                alignItems: 'center',
                                justifyContent: 'center',
                                borderRadius: 10,
                                backgroundColor: '#F1F5F9',
                                borderWidth: 1,
                                borderColor: '#E2E8F0',
                              }}
                            >
                              <MaterialIcons name="open-in-new" size={15} color="#0F172A" />
                            </Pressable>
                          </View>
                        ) : null}
                      </View>
                    )}
                  </View>
                ) : drafts[review.id] ? (
                  /* AI Draft Ready to Publish */
                  <View style={{ gap: 8, marginTop: 4 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                      <Text style={{ fontSize: 11, fontWeight: '800', color: '#E11D48', letterSpacing: 0.3 }}>
                        AI Reply Ready
                      </Text>
                      <Text style={{ fontSize: 11, color: '#64748B' }}>
                        Tap reply to edit
                      </Text>
                    </View>
                    <View style={{ backgroundColor: '#F8FAFC', borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10, borderWidth: 1, borderColor: '#E2E8F0' }}>
                      <TextInput
                        value={drafts[review.id].text}
                        onChangeText={(text) => {
                          setDrafts((prev) => {
                            const current = prev[review.id];
                            if (!current) return prev;
                            return { ...prev, [review.id]: { ...current, text } };
                          });
                        }}
                        multiline
                        placeholder="Write or refine your reply..."
                        placeholderTextColor="#94A3B8"
                        style={{
                          fontSize: 13,
                          lineHeight: 20,
                          color: '#1E293B',
                          minHeight: 54,
                          padding: 0,
                          textAlignVertical: 'top',
                        }}
                      />
                    </View>

                    <View style={{ flexDirection: 'row', gap: 8 }}>
                      <View style={{ flex: 1 }}>
                        <GradientOutlineReplyButton
                          label="Publish Reply"
                          loading={replyBusyId === review.id}
                          onPress={() => void publishReply(review, drafts[review.id].text, drafts[review.id].keywords)}
                        />
                      </View>
                      <Pressable
                        onPress={() => void generateDraft(review, true)}
                        disabled={draftBusyId !== null}
                        accessibilityLabel="Regenerate AI reply"
                        style={{
                          paddingHorizontal: 12,
                          alignItems: 'center',
                          justifyContent: 'center',
                          borderRadius: 10,
                          borderWidth: 1,
                          borderColor: '#E2E8F0',
                          backgroundColor: '#FFFFFF',
                        }}
                      >
                        {draftBusyId === review.id ? (
                          <ActivityIndicator size="small" color="#E11D48" />
                        ) : (
                          <MaterialIcons name="refresh" size={18} color="#475569" />
                        )}
                      </Pressable>
                      <Pressable
                        onPress={() => {
                          setDrafts((prev) => {
                            const n = { ...prev };
                            delete n[review.id];
                            return n;
                          });
                        }}
                        accessibilityLabel="Discard AI reply"
                        style={{
                          paddingHorizontal: 12,
                          alignItems: 'center',
                          justifyContent: 'center',
                          borderRadius: 10,
                          borderWidth: 1,
                          borderColor: '#E2E8F0',
                        }}
                      >
                        <MaterialIcons name="close" size={18} color="#64748B" />
                      </Pressable>
                    </View>
                  </View>
                ) : (
                  /* Reply with AI CTA */
                  <View style={{ alignItems: 'flex-end', marginTop: 4 }}>
                    <GradientOutlineReplyButton
                      label="Reply with AI"
                      loading={draftBusyId === review.id}
                      onPress={() => void generateDraft(review)}
                    />
                  </View>
                )}
              </Card>
            );
          })
        )}
        {shown.length > displayLimit && (
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, marginVertical: 12 }}>
            <Pressable
              accessibilityRole="button"
              onPress={() => setDisplayLimit((prev) => prev + 50)}
              style={({ pressed }) => ({
                paddingHorizontal: 16,
                paddingVertical: 10,
                borderRadius: 20,
                backgroundColor: '#F1F5F9',
                borderWidth: 1,
                borderColor: '#E2E8F0',
                opacity: pressed ? 0.8 : 1,
              })}
            >
              <Text style={{ fontSize: 13, fontWeight: '700', color: '#0F172A' }}>
                Show +50 More ({Math.max(0, shown.length - displayLimit)} left) ↓
              </Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              onPress={() => setDisplayLimit(shown.length)}
              style={({ pressed }) => ({
                paddingHorizontal: 16,
                paddingVertical: 10,
                borderRadius: 20,
                backgroundColor: '#0F172A',
                opacity: pressed ? 0.85 : 1,
              })}
            >
              <Text style={{ fontSize: 13, fontWeight: '700', color: '#FFFFFF' }}>
                Show All ({shown.length})
              </Text>
            </Pressable>
          </View>
        )}
        {filter==='needs_reply' && (pendingPage>1 || (pendingFeed.data?.pagination?.total||0)>50) && <View style={{flexDirection:'row',justifyContent:'space-between'}}>
          <Action label="Previous" secondary disabled={pendingPage===1} onPress={()=>setPendingPage(p=>p-1)}/>
          <Text>Page {pendingPage}</Text>
          <Action label="Next" secondary disabled={pendingPage*50 >= (pendingFeed.data?.pagination?.total||0)} onPress={()=>setPendingPage(p=>p+1)}/>
        </View>}
      </Screen>

      {/* 1-Tap WhatsApp Google Review Request Sheet */}
      <ReviewRequestSheet
        visible={reviewSheetOpen}
        onClose={() => setReviewSheetOpen(false)}
        businessName={activeProfile?.name || gbpPlace.data?.place?.title || 'Our Business'}
        reviewUrl={
          gbpPlace.data?.place?.reviewUrl ||
          (gbpPlace.data?.place?.placeId
            ? `https://search.google.com/local/writereview?placeid=${gbpPlace.data.place.placeId}`
            : gbpPlace.data?.place?.mapsUrl ||
              `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
                activeProfile?.name || gbpPlace.data?.place?.title || 'Our Business'
              )}`)
        }
        apiRequest={apiRequest}
      />

      {/* Fake / Jealous 1-Star Review Shield & Google Appeal Sheet */}
      <ReviewReportSheet
        visible={Boolean(reportTargetReview)}
        review={reportTargetReview}
        businessName={activeProfile?.name || gbpPlace.data?.place?.title || 'Our Business'}
        mapsUrl={
          gbpPlace.data?.place?.mapsUrl ||
          gbpPlace.data?.place?.reviewUrl ||
          null
        }
        averageRating={Number(averageRating) || null}
        totalReviews={totalRatings}
        onClose={() => setReportTargetReview(null)}
        onSaved={async () => {
          await Promise.all([reviews.refresh(), pendingFeed.refresh()]);
        }}
        onUseDisputeReply={(rev, text) => {
          const existingReply = parseReply(rev);
          if (existingReply) {
            setEditingId(rev.id);
            setEditingText(text);
          } else {
            setDrafts((prev) => ({
              ...prev,
              [rev.id]: { text },
            }));
          }
        }}
      />

      {/* Educational Video Tutorial Player */}
      <TutorialVideoModal
        visible={tutorialVideoOpen}
        videoId={tutorialVideoId}
        onClose={() => setTutorialVideoOpen(false)}
        businessName={activeProfile?.name || gbpPlace.data?.place?.title || 'Our Business'}
        onAction={() => {
          setTutorialVideoOpen(false);
          setReviewSheetOpen(true);
        }}
      />

      {/* AI Auto-Reply Rules Modal */}
      <Modal
        visible={rulesModalOpen}
        animationType="slide"
        transparent
        onRequestClose={() => setRulesModalOpen(false)}
      >
        <View
          style={{
            flex: 1,
            backgroundColor: 'rgba(0,0,0,0.5)',
            justifyContent: 'flex-end',
          }}
        >
          <View
            style={{
              backgroundColor: '#FFFFFF',
              borderTopLeftRadius: 20,
              borderTopRightRadius: 20,
              padding: 20,
              gap: 16,
              maxHeight: '80%',
            }}
          >
            {/* Modal Header */}
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                <View
                  style={{
                    width: 38,
                    height: 38,
                    borderRadius: 12,
                    backgroundColor: '#F5F3FF',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <MaterialIcons name="tune" size={20} color="#7C3AED" />
                </View>
                <View>
                  <Text style={{ fontSize: 16, fontWeight: '800', color: '#0F172A' }}>
                    AI Auto-Reply Rules
                  </Text>
                  <Text style={{ fontSize: 11.5, color: '#64748B' }}>
                    Configure automatic AI review responses
                  </Text>
                </View>
              </View>

              <Pressable
                accessibilityRole="button"
                onPress={() => setRulesModalOpen(false)}
                hitSlop={8}
                style={{
                  width: 32,
                  height: 32,
                  borderRadius: 16,
                  backgroundColor: '#F1F5F9',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <MaterialIcons name="close" size={18} color="#64748B" />
              </Pressable>
            </View>

            {/* Rule 1: Enable Auto-Reply */}
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: 14,
                borderRadius: 14,
                backgroundColor: effectiveAutoReply ? '#F0FDF4' : '#F8FAFC',
                borderWidth: 1,
                borderColor: effectiveAutoReply ? '#BBF7D0' : '#E2E8F0',
              }}
            >
              <View style={{ flex: 1, marginRight: 12 }}>
                <Text style={{ fontSize: 13.5, fontWeight: '800', color: '#0F172A' }}>
                  Enable AI Auto-Reply
                </Text>
                <Text style={{ fontSize: 11, color: '#64748B', marginTop: 2, lineHeight: 15 }}>
                  Automatically generate intelligent replies to customer reviews on Google
                </Text>
              </View>
              <Switch
                value={effectiveAutoReply}
                onValueChange={(val) => void handleToggleAutoReply(val)}
                trackColor={{ false: '#CBD5E1', true: '#86EFAC' }}
                thumbColor={effectiveAutoReply ? '#16A34A' : '#F1F5F9'}
              />
            </View>

            {/* Rule 2: Auto-Publish to Google Maps */}
            {effectiveAutoReply && (
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: 14,
                  borderRadius: 14,
                  backgroundColor: '#F8FAFC',
                  borderWidth: 1,
                  borderColor: '#E2E8F0',
                }}
              >
                <View style={{ flex: 1, marginRight: 12 }}>
                  <Text style={{ fontSize: 13.5, fontWeight: '800', color: '#0F172A' }}>
                    Publish Directly to Google
                  </Text>
                  <Text style={{ fontSize: 11, color: '#64748B', marginTop: 2, lineHeight: 15 }}>
                    {effectiveAutoPublish
                      ? 'Responses publish live to Google Maps automatically'
                      : 'Saves as drafts for your manual review before posting'}
                  </Text>
                </View>
                <Switch
                  value={effectiveAutoPublish}
                  onValueChange={(val) => void handleToggleAutoPublish(val)}
                  trackColor={{ false: '#CBD5E1', true: '#86EFAC' }}
                  thumbColor={effectiveAutoPublish ? '#16A34A' : '#F1F5F9'}
                />
              </View>
            )}

            {/* Action Button: Auto-Reply to Pending Now */}
            {pending.length > 0 && (
              <Pressable
                accessibilityRole="button"
                disabled={autoReplyBusy}
                onPress={() => {
                  setRulesModalOpen(false);
                  void handleTriggerAutoReply();
                }}
                style={{
                  minHeight: 46,
                  borderRadius: 12,
                  backgroundColor: '#2563EB',
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 6,
                }}
              >
                {autoReplyBusy ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <>
                    <MaterialIcons name="bolt" size={18} color="#FFFFFF" />
                    <Text style={{ color: '#FFFFFF', fontSize: 13.5, fontWeight: '800' }}>
                      Auto-Reply to {pending.length} Pending Now
                    </Text>
                  </>
                )}
              </Pressable>
            )}

            <Pressable
              accessibilityRole="button"
              onPress={() => setRulesModalOpen(false)}
              style={{
                minHeight: 44,
                borderRadius: 12,
                backgroundColor: '#F1F5F9',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Text style={{ fontSize: 13, fontWeight: '700', color: '#64748B' }}>Done</Text>
            </Pressable>
          </View>
        </View>
      </Modal>
    </View>
  );
}
