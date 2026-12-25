import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, ActivityIndicator, Alert, Easing, Image, Linking, Modal, Pressable, Share, useWindowDimensions, ScrollView, Text, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import { useFocusEffect, useRouter } from 'expo-router';
import { MaterialIcons } from '@expo/vector-icons';
import { Card, Screen, Action, ErrorNotice, MenuRow, Badge, MetricCard, ui, colors, Avatar, Loading } from '../../src/components/ui';
import { detectDeviceCountryAndTimezone, getGreetingForLocalTime } from '../../src/lib/country-codes';
import { extractCityOrLocality, formatDisplayAddress } from '../../src/lib/address';
import { BGOS_PUBLIC_WEB_URL } from '../../src/lib/constants';
import { useResource, seedResourceEntry, prefetchResourceEntry } from '../../src/hooks/use-resource';
import { markGoogleSyncNow } from '../../src/lib/resource-cache';
import { apiRequest } from '../../src/lib/api';
import { useStartupOverlaySettled } from '../../src/lib/startup-gate';
import { useAuthStore } from '../../src/stores/auth-store';
import { Speedometer, WeekScoreBars, scoreBandColor } from '../../src/components/gbp/speedometer';
import { WeeklyScoreLineChart } from '../../src/components/gbp/growth-charts';
import { MarketingTrackerSlide, type TrackerItem } from '../../src/components/gbp/marketing-tracker';
import { GooglePerformanceCard } from '../../src/components/gbp/google-performance';
import { SidebarDrawer } from '../../src/components/navigation/sidebar-drawer';
import { PushPromptModal } from '../../src/components/notifications/push-prompt';
import { ReviewRequestSheet } from '../../src/components/gbp/review-request';
import { UrgentReviewCard } from '../../src/components/gbp/urgent-review-card';
import { GbpAiAgentHomeCard, HomeStoryBubblesStrip } from '../../src/components/gbp/ai-agent-home-card';
import { AiAgentUpdatesSheet } from '../../src/components/gbp/ai-agent-updates-sheet';
import { QuickAddCustomerModal } from '../../src/components/gbp/quick-add-customer-modal';
import { TutorialVideoModal, type TutorialVideoId } from '../../src/components/gbp/tutorial-video-modal';
import { GrowthActionSheet, type AutopilotGrowthActionItem, type RoadmapPhase } from '../../src/components/gbp/growth-action-sheet';
import { PendingUpdateBanner } from '../../src/components/gbp/pending-update-banner';
import { isFoodBusinessCategory } from '../../src/lib/business-type';
import type { AnalyticsResult, GbpPlaceResult } from '../../src/components/gbp/types';
import type { BgosConversation, BgosWorkspace } from '../../src/types/bgos-contracts';

type Booking = { id: string; title?: string; customerName?: string; scheduledAt?: string; status: string };

type MarketingScoreResponse = {
  isConnected: boolean;
  score: number | null;
  label: string | null; // "Poor" | "Average" | "Good" | "Great"
  components: Record<string, number>;
  reviewRating: number | null;
  reviewCount: number;
  history: { date: string; score: number | null }[];
  weekHistory: { date: string; score: number | null }[];
};

type Competitor = {
  id: string;
  name: string;
  rating: number | null;
  reviewCount: number | null;
  distanceKm: number | null;
  address: string | null;
  category: string | null;
  primaryCategoryLabel?: string | null;
  secondaryCategories?: string[];
  attributesList?: string[];
  photoCount?: number;
  recentReviews?: Array<{ author?: string; rating: number | null; text: string; relativeTime?: string }>;
  mapsRank?: number | null;
  rank?: number | null;
  ordinalRank?: number;
  selfRankOutOfTop20?: boolean;
  rankSource?: 'places_live' | 'geo_grid_avg' | 'outside_top_20' | 'pending';
  liveMapsRank?: number | null;
  geoGridAvgRank?: number | null;
  isSelf?: boolean;
  mapsUrl: string | null;
  websiteUrl?: string | null;
  lastSeoScore?: number | null;
  source: string;
};

type CompetitorsResponse = {
  competitors: Competitor[];
  selfBusiness?: Competitor;
  rankMeta?: {
    searchQuery?: string;
    locationUsed?: string;
    radiusKm?: number;
    selfRankSource?: 'places_live' | 'geo_grid_avg' | 'outside_top_20' | 'pending';
    selfLiveMapsRank?: number | null;
    selfGeoGridAvgRank?: number | null;
  };
  migrationRequired?: boolean;
  placesUnavailable?: boolean;
};

type GrowthAction = {
  id: string;
  title: string;
  doneCount: number;
  totalCount: number;
  weeklyTarget: number | null;
  doneThisWeek: number;
  cta: string;
  dismissed: boolean;
  completed: boolean;
};

type GrowthActionsResponse = {
  actions: GrowthAction[];
  totalDone: number;
  totalTarget: number;
  leftCount: number;
  pendingApprovalCount: number;
  readinessScore?: number;
  readinessGrade?: string;
  autopilotActions?: AutopilotGrowthActionItem[];
  roadmap?: RoadmapPhase[];
  seoPendingCount?: number;
  targets?: {
    weeklyPosts: number;
    weeklyPhotos: number;
    weeklyReviews: number;
  };
  segments?: {
    reviews: { count: number; items: any[] };
    posts: { count: number; items: any[] };
    audit: { count: number; items: any[] };
    seo?: {
      pendingCount: number;
      pendingFixCount: number;
      score: number;
      grade: string;
      connectedToGoogle: boolean;
      landingUrl: string | null;
      hasRollback: boolean;
      searchTermsUsed: string[];
      items: any[];
      uncoveredSearchTerms: any[];
    };
  };
};

interface DiscoverResponse {
  email: string;
  phone: string;
  version: string;
  activeProfile?: {
    id: string;
    name: string;
    shortId: string;
    initial: string;
    isBoundToCurrentWorkspace?: boolean;
    isBoundToOtherWorkspace?: boolean;
    boundWorkspaceId?: string | null;
  };
}

interface HomeBootstrapResponse {
  workspace: BgosWorkspace;
  marketingScore: MarketingScoreResponse;
  growthActions: GrowthActionsResponse;
  gbpPlace: GbpPlaceResult;
  discover: DiscoverResponse;
  stats: {
    unreadMessages: number;
    totalLeads: number;
    submissionsCount: number;
    publishedSocialPosts: number;
    scheduledSocialPosts: number;
    reviewInvitesPending: number;
    reviewInvitesSent: number;
  };
  reviews: {
    reviews: Array<{ id?: string; rating?: number; createdAt?: string; createTime?: string; publishedAt?: string }>;
    pagination?: { total: number };
    averageRating: number;
  };
  todayBookings: Booking[];
  cachedAt?: string;
}

/**
 * Secondary operations & billing destinations — primary daily tools live in the
 * 4x2 Quick Actions grid near the top of Home and Profile Utilities in the GBP Card.
 */
const MORE_TOOLS: {
  label: string;
  route: string;
  icon: React.ComponentProps<typeof MaterialIcons>['name'];
}[] = [
  { label: 'Inbox', route: '/(tabs)/customers?tab=inbox', icon: 'chat-bubble-outline' },
  { label: 'WhatsApp Broadcasts', route: '/whatsapp-campaigns', icon: 'campaign' },
  { label: 'Leads Pipeline', route: '/(tabs)/customers?tab=leads', icon: 'people-outline' },
  { label: 'Submissions', route: '/submissions', icon: 'assignment' },
  { label: 'Growth Reports', route: '/growth-report', icon: 'insights' },
  { label: 'My Website', route: '/booking-page', icon: 'language' },
  { label: 'AI Chatbot', route: '/agents', icon: 'smart-toy' },
  { label: 'Integrations', route: '/integrations', icon: 'extension' },
  { label: 'My Plan', route: '/my-plan', icon: 'credit-card' },
  { label: 'Help & FAQ', route: '/help', icon: 'help-outline' },
];

function MoreToolsGrid() {
  const router = useRouter();
  return (
    <Card style={{ gap: 12 }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="More Operations and Billing, See All"
        onPress={() => router.push('/(tabs)/tools')}
        style={({ pressed }) => [
          ui.row,
          {
            justifyContent: 'space-between',
            alignItems: 'center',
            paddingVertical: 4,
            opacity: pressed ? 0.7 : 1,
          },
        ]}
      >
        <Text style={ui.heading}>More Operations &amp; Billing</Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 2 }}>
          <Text style={{ fontSize: 12, fontWeight: '700', color: colors.brand }}>See All</Text>
          <MaterialIcons name="chevron-right" size={18} color={colors.brand} />
        </View>
      </Pressable>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
        {MORE_TOOLS.map((tool) => (
          <Pressable
            key={tool.label}
            accessibilityRole="button"
            accessibilityLabel={`Open ${tool.label}`}
            onPress={() => router.push(tool.route as any)}
            style={({ pressed }) => ({
              width: '30.3%',
              flexGrow: 1,
              alignItems: 'center',
              gap: 6,
              paddingVertical: 14,
              paddingHorizontal: 4,
              borderRadius: 12,
              backgroundColor: colors.surface,
              borderWidth: 1,
              borderColor: colors.line,
              opacity: pressed ? 0.7 : 1,
            })}
          >
            <View style={[ui.iconTile, { width: 38, height: 38, borderRadius: 11 }]}>
              <MaterialIcons name={tool.icon} size={20} color={colors.brand} />
            </View>
            <Text style={{ fontSize: 11, fontWeight: '700', color: colors.ink }} numberOfLines={1}>
              {tool.label}
            </Text>
          </Pressable>
        ))}
      </View>
    </Card>
  );
}

/** Marketing Score card — 3-slide carousel: Gauge + Weekly Growth + Marketing Tracker (Screenshot 08.55.29 (1)) */
function MarketingScoreCard({
  res,
  trackerItems,
  onImproveScore,
}: {
  res: {
    data: MarketingScoreResponse | null;
    loading: boolean;
    error: string | null;
    refresh: () => Promise<unknown>;
  };
  trackerItems?: TrackerItem[];
  onImproveScore?: () => void;
}) {
  const router = useRouter();
  const [slide, setSlide] = useState(0);
  const [slideW, setSlideW] = useState(300);
  const score = res.data;
  const connected = Boolean(score?.isConnected) && score?.score != null;

  return (
    <Card style={{ gap: 14 }}>
      {/* Dynamic Header according to active slide */}
      {slide === 0 ? (
        <View style={[ui.row, { justifyContent: 'space-between' }]}>
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              if (!connected) return;
              Alert.alert(
                'Marketing Score (0–100%)',
                `Your composite score is ${Math.round(score!.score ?? 0)}%.\n\nIt measures 4 weighted pillars:\n• Profile Setup (40% weight)\n• Review Reply Rate (20% weight)\n• 30-Day Posts & Photos (20% weight)\n• Google Customer Engagement (20% weight)\n\nTip: Profile setup may be 88% complete, but regular posts and review replies are needed to boost your overall Marketing Score to 80%+.`
              );
            }}
            style={[ui.row, { gap: 6 }]}
          >
            <Text style={ui.heading}>Marketing Score</Text>
            {connected ? (
              <View style={{ backgroundColor: `${scoreBandColor(score!.score)}22`, paddingHorizontal: 7, paddingVertical: 2, borderRadius: 6 }}>
                <Text style={{ color: scoreBandColor(score!.score), fontSize: 10, fontWeight: '800' }}>
                  {score!.label ?? 'Score'} ⓘ
                </Text>
              </View>
            ) : null}
          </Pressable>
          {connected ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Improve Marketing Score with Growth Actions"
              onPress={() => (onImproveScore ? onImproveScore() : router.push('/seo-growth'))}
            >
              <Text style={{ fontSize: 12, fontWeight: '700', color: colors.brand }}>Improve Score →</Text>
            </Pressable>
          ) : null}
        </View>
      ) : slide === 1 ? (
        <View style={[ui.row, { justifyContent: 'space-between' }]}>
          <Text style={ui.heading}>Growth in Marketing Score</Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
            <MaterialIcons name="filter-list" size={15} color="#E11D48" />
            <Text style={{ fontSize: 12, fontWeight: '700', color: '#E11D48' }}>This Week</Text>
          </View>
        </View>
      ) : (
        <View style={[ui.row, { justifyContent: 'space-between' }]}>
          <Text style={ui.heading}>Marketing Tracker</Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
            <MaterialIcons name="filter-list" size={15} color="#E11D48" />
            <Text style={{ fontSize: 12, fontWeight: '700', color: '#E11D48' }}>This Week</Text>
          </View>
        </View>
      )}

      {res.loading && !score ? (
        <Loading />
      ) : res.error && !score ? (
        <View style={{ gap: 8 }}>
          <Text style={ui.body}>Failed to load your Marketing Score.</Text>
          <Action label="Tap to retry" secondary onPress={() => void res.refresh()} />
        </View>
      ) : !connected ? (
        /* Honest not-connected state — no fabricated number. */
        <View style={{ alignItems: 'center', gap: 10, paddingVertical: 8 }}>
          <Text style={{ fontSize: 44, fontWeight: '900', color: colors.muted, letterSpacing: -1 }}>—</Text>
          <View style={{ backgroundColor: '#F1F5F9', paddingHorizontal: 12, paddingVertical: 5, borderRadius: 999 }}>
            <Text style={{ fontSize: 11, fontWeight: '700', color: colors.muted }}>Not available</Text>
          </View>
          <Pressable
            accessibilityRole="button"
            onPress={() => router.push('/select-profile')}
            style={[ui.row, { gap: 4, marginTop: 2 }]}
          >
            <Text style={{ fontSize: 12, fontWeight: '700', color: colors.muted }}>NOT_CONNECTED</Text>
            <Text style={{ fontSize: 12, fontWeight: '700', color: colors.brand }}>· How to fix →</Text>
          </Pressable>
        </View>
      ) : (
        <>
          {/* 3-Slide Carousel: Slide 0 Speedometer · Slide 1 Weekly Growth · Slide 2 Marketing Tracker */}
          <ScrollView
            horizontal
            pagingEnabled
            showsHorizontalScrollIndicator={false}
            onLayout={(e) => setSlideW(e.nativeEvent.layout.width || 300)}
            onScroll={(e) =>
              setSlide(Math.round(e.nativeEvent.contentOffset.x / Math.max(1, e.nativeEvent.layoutMeasurement.width)))
            }
            scrollEventThrottle={16}
          >
            {/* Slide 0: Speedometer & Goal Reach Slider */}
            <View style={{ width: slideW, minHeight: 220, justifyContent: 'center', alignItems: 'center', gap: 12, paddingVertical: 8 }}>
              <View style={{ position: 'relative', alignItems: 'center' }}>
                <Speedometer score={score!.score ?? 0} size={210} />
                <View style={{ position: 'absolute', bottom: 0, alignItems: 'center' }} pointerEvents="none">
                  <Text style={{ fontSize: 32, fontWeight: '900', color: scoreBandColor(score!.score), letterSpacing: -0.8 }}>
                    {Math.round(score!.score ?? 0)}%
                  </Text>
                </View>
              </View>

              {/* Goal Reach Milestone Slider */}
              <View
                style={{
                  width: '92%',
                  backgroundColor: '#F8FAFC',
                  borderRadius: 12,
                  paddingVertical: 9,
                  paddingHorizontal: 12,
                  gap: 6,
                  borderWidth: 1,
                  borderColor: '#E2E8F0',
                }}
              >
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                    <MaterialIcons name="flag" size={15} color={colors.brand} />
                    <Text style={{ fontSize: 11.5, fontWeight: '800', color: colors.ink }}>
                      Goal: 80% Local 3-Pack Target
                    </Text>
                  </View>
                  <Text
                    style={{
                      fontSize: 11,
                      fontWeight: '800',
                      color: (score?.score ?? 0) >= 80 ? colors.brand : '#D97706',
                    }}
                  >
                    {(score?.score ?? 0) >= 80
                      ? 'Goal Reached! 🏆'
                      : `${Math.max(0, 80 - Math.round(score?.score ?? 0))}% to reach`}
                  </Text>
                </View>

                {/* Progress Track */}
                <View style={{ height: 6, backgroundColor: '#E2E8F0', borderRadius: 3, overflow: 'hidden' }}>
                  <View
                    style={{
                      width: `${Math.min(100, Math.max(5, score?.score ?? 0))}%`,
                      height: '100%',
                      backgroundColor: scoreBandColor(score!.score),
                      borderRadius: 3,
                    }}
                  />
                </View>
              </View>
            </View>

            {/* Slide 1: Growth Line Chart (hideHeader prevents duplicate title) */}
            <View style={{ width: slideW, minHeight: 220, justifyContent: 'center', paddingVertical: 8, paddingHorizontal: 4 }}>
              <WeeklyScoreLineChart history={score!.weekHistory || []} filterLabel="This Week" hideHeader />
            </View>

            {/* Slide 2: Marketing Tracker Table */}
            <View style={{ width: slideW, minHeight: 220, justifyContent: 'center', paddingVertical: 8, paddingHorizontal: 4 }}>
              <MarketingTrackerSlide width={slideW - 8} items={trackerItems} />
            </View>
          </ScrollView>

          {/* Page dots matching 3 slides */}
          <View style={[ui.row, { justifyContent: 'center', gap: 6, marginTop: -4 }]}>
            {[0, 1, 2].map((i) => (
              <View
                key={i}
                style={{
                  width: 6,
                  height: 6,
                  borderRadius: 3,
                  backgroundColor: slide === i ? '#EF4444' : colors.line,
                }}
              />
            ))}
          </View>

          <Action
            label={slide === 2 ? 'View All Growth Tasks →' : 'Improve Marketing Score →'}
            icon="trending-up"
            onPress={() => router.push('/seo-growth')}
          />
        </>
      )}
    </Card>
  );
}

export default function HomeScreen() {
  const router = useRouter();
  const user = useAuthStore((s) => s.user);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [growthModalOpen, setGrowthModalOpen] = useState(false);
  const [reviewModalOpen, setReviewModalOpen] = useState(false);
  const [reviewModalTab, setReviewModalTab] = useState<'single' | 'bulk'>('single');
  const [quickAddCustomerOpen, setQuickAddCustomerOpen] = useState(false);
  const [seoUpdatesSheetOpen, setSeoUpdatesSheetOpen] = useState(false);
  const [tutorialVideoOpen, setTutorialVideoOpen] = useState(false);
  const [activeTutorialVideoId, setActiveTutorialVideoId] = useState<TutorialVideoId>('boost_ranking');
  const [dismissingId, setDismissingId] = useState<string | null>(null);
  const [expandedCompetitor, setExpandedCompetitor] = useState<string | null>(null);
  const [showAllCompetitors, setShowAllCompetitors] = useState(false);
  const [showRankInfo, setShowRankInfo] = useState(false);
  const [actionsExpanded, setActionsExpanded] = useState(false);
  const [logoLoadError, setLogoLoadError] = useState(false);
  const [launchOfferPopupOpen, setLaunchOfferPopupOpen] = useState(false);
  const [pushPromptOpen, setPushPromptOpen] = useState(false);
  const [offerAutoResolved, setOfferAutoResolved] = useState(false);
  const [navigatingFromOffer, setNavigatingFromOffer] = useState(false);
  const offerPopupAutoShownRef = useRef(false);
  const startupSettled = useStartupOverlaySettled();
  const anySheetOrDrawerOpen =
    drawerOpen ||
    growthModalOpen ||
    reviewModalOpen ||
    quickAddCustomerOpen ||
    seoUpdatesSheetOpen ||
    tutorialVideoOpen;
  // ── Consolidated Dashboard Bootstrap (1 single network call replacing 14 waterfalls) ──
  const bootstrap = useResource<HomeBootstrapResponse>('/api/bgos/dashboard/bootstrap');
  const detailedGrowthActions = useResource<GrowthActionsResponse>('/api/gbp/growth-actions', 0, growthModalOpen);
  const competitors = useResource<CompetitorsResponse>('/api/gbp/competitors');

  useEffect(() => {
    if (bootstrap.data?.workspace) {
      seedResourceEntry(user, '/api/bgos/workspace', bootstrap.data.workspace);
    }
    if (!bootstrap.data || !user) return;
    const timer = setTimeout(() => {
      prefetchResourceEntry(user, '/api/reviews?source=google&needsReply=true&limit=40&page=1');
      prefetchResourceEntry(user, '/api/gbp/place');
      prefetchResourceEntry(user, '/api/social/accounts?includeInactive=true');
      prefetchResourceEntry(user, '/api/social/posts?limit=50&approval=pending');
      prefetchResourceEntry(user, '/api/omnichannel/conversations');
      prefetchResourceEntry(user, '/api/brand-profile');
    }, 600);
    return () => clearTimeout(timer);
  }, [bootstrap.data, user]);

  const billingRegion = bootstrap.data?.workspace?.billing?.region;
  const isIndiaOfferRegion = useMemo(() => {
    if (billingRegion) return billingRegion === 'india';
    try {
      return detectDeviceCountryAndTimezone().country.code === 'IN';
    } catch {
      return true;
    }
  }, [billingRegion]);
  const launchOffer = bootstrap.data?.workspace?.launchOffer ?? null;
  const planStatusLower = String(bootstrap.data?.workspace?.plan?.status || '').toLowerCase();
  const planCodeLower = String(bootstrap.data?.workspace?.plan?.code || '').toLowerCase();
  const isPaidActivePlan = planStatusLower === 'active' && planCodeLower !== 'free';

  const closeLaunchOfferPopup = useCallback(() => {
    setLaunchOfferPopupOpen(false);
    setOfferAutoResolved(true);
  }, []);

  useEffect(() => {
    if (!startupSettled) return;
    if (bootstrap.loading && !bootstrap.data && !bootstrap.error) return;

    if (
      !offerPopupAutoShownRef.current &&
      !isPaidActivePlan &&
      launchOffer?.isActiveNow &&
      launchOffer?.showPopupOnHome
    ) {
      if (pushPromptOpen || anySheetOrDrawerOpen) return;
      const timer = setTimeout(() => {
        if (offerPopupAutoShownRef.current) return;
        offerPopupAutoShownRef.current = true;
        setLaunchOfferPopupOpen(true);
      }, 140);
      return () => clearTimeout(timer);
    }

    setOfferAutoResolved(true);
  }, [
    startupSettled,
    bootstrap.loading,
    bootstrap.data,
    bootstrap.error,
    isPaidActivePlan,
    launchOffer?.isActiveNow,
    launchOffer?.showPopupOnHome,
    pushPromptOpen,
    anySheetOrDrawerOpen,
  ]);

  const workspace = {
    data: bootstrap.data?.workspace ?? null,
    loading: bootstrap.loading,
    error: bootstrap.error,
    refresh: bootstrap.refresh,
  };
  const marketingScore = {
    data: bootstrap.data?.marketingScore ?? null,
    loading: bootstrap.loading,
    error: bootstrap.error,
    refresh: bootstrap.refresh,
  };
  const growthActions = {
    data: bootstrap.data?.growthActions ?? null,
    loading: bootstrap.loading,
    error: bootstrap.error,
    refresh: bootstrap.refresh,
  };
  const gbpPlace = {
    data: (bootstrap.data?.gbpPlace ?? null) as GbpPlaceResult | null,
    loading: bootstrap.loading,
    error: bootstrap.error,
    refresh: bootstrap.refresh,
  };
  const discover = {
    data: bootstrap.data?.discover ?? null,
    loading: bootstrap.loading,
    error: bootstrap.error,
    refresh: bootstrap.refresh,
  };
  const reviews = {
    data: bootstrap.data?.reviews ?? null,
    loading: bootstrap.loading,
    error: bootstrap.error,
    refresh: bootstrap.refresh,
  };
  const bookings = {
    data: { bookings: bootstrap.data?.todayBookings || [] },
    loading: bootstrap.loading,
    error: bootstrap.error,
    refresh: bootstrap.refresh,
  };
  const leads = {
    data: { pagination: { total: bootstrap.data?.stats?.totalLeads ?? 0 } },
    refresh: bootstrap.refresh,
  };
  const submissions = {
    data: { responses: new Array(bootstrap.data?.stats?.submissionsCount || 0) },
    refresh: bootstrap.refresh,
  };
  const publishedPostsCount = bootstrap.data?.stats?.publishedSocialPosts || 0;
  const scheduledPostsCount = bootstrap.data?.stats?.scheduledSocialPosts || 0;
  const socialPostsData = useMemo(
    () => [
      ...Array.from({ length: publishedPostsCount }, (_, i) => ({ id: `pub_${i}`, status: 'published' })),
      ...Array.from({ length: scheduledPostsCount }, (_, i) => ({ id: `sch_${i}`, status: 'scheduled' })),
    ],
    [publishedPostsCount, scheduledPostsCount],
  );
  const socialPosts = {
    data: { data: socialPostsData },
    refresh: bootstrap.refresh,
  };
  const reviewQueue = {
    data: {
      queue: {
        pending: bootstrap.data?.stats?.reviewInvitesPending || 0,
        sent: bootstrap.data?.stats?.reviewInvitesSent || 0,
        failed: 0,
      },
    },
    refresh: bootstrap.refresh,
  };
  const gbpAnalytics = {
    data: undefined as AnalyticsResult | undefined,
    refresh: bootstrap.refresh,
  };

  const today = new Date().toDateString();
  const appointments = bookings.data?.bookings.filter(
    (b) => b.scheduledAt && new Date(b.scheduledAt).toDateString() === today && !['cancelled', 'completed'].includes(b.status)
  );
  const agency = workspace.data?.mode === 'agency';

  const refresh = async () => {
    markGoogleSyncNow('default');
    await Promise.all([
      apiRequest('/api/reviews/sync-google', { method: 'POST', timeoutMs: 90_000 }).catch(() => null),
      apiRequest('/api/gbp/place?refresh=true').catch(() => null),
    ]);
    await Promise.all([
      bootstrap.refresh(),
      competitors.refresh(),
    ].map((p) => Promise.resolve(p).catch(() => {})));
  };



  // ── Google's Performance (Last 30 Days) — REAL metrics from /api/gbp/place ──
  const perf = gbpPlace.data?.metrics;
  const perfConnected = Boolean(gbpPlace.data?.isConnected);

  // ── Real Weekly Reviews & Urgency Telemetry (Video 1 & 3 Benchmark) ──
  const reviewItems = reviews.data?.reviews || [];
  const thisWeekReviewsCount = useMemo(() => {
    const sevenDaysAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
    return reviewItems.filter((r) => {
      const dt = r.createTime || r.createdAt || r.publishedAt;
      return dt && new Date(dt).getTime() >= sevenDaysAgo;
    }).length;
  }, [reviewItems]);

  const lastReviewDate = useMemo(() => {
    if (reviewItems.length === 0) return null;
    const sorted = [...reviewItems].sort((a, b) => {
      const ta = new Date(a.createTime || a.createdAt || a.publishedAt || 0).getTime();
      const tb = new Date(b.createTime || b.createdAt || b.publishedAt || 0).getTime();
      return tb - ta;
    });
    return sorted[0]?.createTime || sorted[0]?.createdAt || sorted[0]?.publishedAt || null;
  }, [reviewItems]);

  const unreadCount = bootstrap.data?.stats?.unreadMessages ? String(bootstrap.data.stats.unreadMessages) : '0';
  const leadTotal = bootstrap.data?.stats?.totalLeads !== undefined ? String(bootstrap.data.stats.totalLeads) : '0';
  const submissionCount = bootstrap.data?.stats?.submissionsCount !== undefined ? String(bootstrap.data.stats.submissionsCount) : '0';
  const rawCompetitorList = competitors.data?.competitors || [];
  const competitorList = useMemo(() => {
    const hasSelf = rawCompetitorList.some((c) => c.isSelf);
    if (hasSelf || !competitors.data?.selfBusiness) return rawCompetitorList;
    const merged = [...rawCompetitorList, { ...competitors.data.selfBusiness, isSelf: true }];
    merged.sort((a, b) => (a.mapsRank ?? a.rank ?? 999) - (b.mapsRank ?? b.rank ?? 999));
    return merged;
  }, [rawCompetitorList, competitors.data?.selfBusiness]);
  const selfCompetitor = useMemo(
    () => competitorList.find((c) => c.isSelf) || competitors.data?.selfBusiness || null,
    [competitorList, competitors.data?.selfBusiness],
  );
  const displayedHomeCompetitors = useMemo(() => {
    if (showAllCompetitors) return competitorList;
    const top5 = competitorList.slice(0, 5);
    if (!selfCompetitor) return top5;
    if (top5.some((c) => c.isSelf || c.id === selfCompetitor.id)) return top5;
    return [...competitorList.slice(0, 4), { ...selfCompetitor, isSelf: true }];
  }, [competitorList, selfCompetitor, showAllCompetitors]);
  const actions = (growthActions.data?.actions || []).filter((a) => !a.dismissed);
  const totalDone = growthActions.data?.totalDone ?? 0;
  const totalTarget = growthActions.data?.totalTarget ?? 10;
  const leftCount = growthActions.data?.leftCount ?? Math.max(0, totalTarget - totalDone);

  const [growthButtonWidth, setGrowthButtonWidth] = useState(320);
  const nudge = useRef(new Animated.Value(0)).current;
  const pressScale = useRef(new Animated.Value(1)).current;
  const hasGrowthActions = Boolean(growthActions.data && leftCount > 0);
  useFocusEffect(useCallback(() => {
    let active = true;
    const loopAnim = Animated.loop(
      Animated.sequence([
        Animated.delay(2200),
        Animated.timing(nudge, {
          toValue: 1,
          duration: 1100,
          easing: Easing.bezier(0.4, 0, 0.2, 1),
          useNativeDriver: true,
        }),
        Animated.timing(nudge, {
          toValue: 0,
          duration: 0,
          useNativeDriver: true,
        }),
      ])
    );

    const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', (reduced) => {
      if (reduced) {
        loopAnim.stop();
        nudge.setValue(0);
      }
    });

    void AccessibilityInfo.isReduceMotionEnabled().then((reduced) => {
      if (!active || reduced) return;
      loopAnim.start();
    }).catch(() => {});

    return () => {
      active = false;
      subscription.remove();
      loopAnim.stop();
      nudge.setValue(0);
    };
  }, [nudge]));

  async function dismissGrowthAction(id: string) {
    if (dismissingId) return;
    setDismissingId(id);
    try {
      await apiRequest('/api/gbp/growth-actions', { method: 'POST', body: { id, action: 'dismiss' } });
      await growthActions.refresh();
    } catch (e) {
      Alert.alert('Could not dismiss action', (e as Error).message || 'Please try again.');
    } finally {
      setDismissingId(null);
    }
  }

  const activeProfile = discover.data?.activeProfile;
  const isBoundToActive = Boolean(activeProfile?.isBoundToCurrentWorkspace);
  const workspaceName =
    workspace.data?.name && workspace.data.name !== 'My Business' ? workspace.data.name : null;
  const profileName =
    (isBoundToActive ? activeProfile?.name : null) ||
    workspaceName ||
    gbpPlace.data?.place?.title ||
    gbpPlace.data?.tenantFallback?.name ||
    activeProfile?.name ||
    'BGOS';

  const resolvedReviewUrl = useMemo(() => {
    return (
      gbpPlace.data?.place?.reviewUrl ||
      (gbpPlace.data?.place?.placeId
        ? `https://search.google.com/local/writereview?placeid=${gbpPlace.data.place.placeId}`
        : gbpPlace.data?.place?.mapsUrl ||
          `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
            profileName || workspace.data?.name || 'Google Business',
          )}`)
    );
  }, [gbpPlace.data?.place, profileName, workspace.data?.name]);
  const greetingText = getGreetingForLocalTime(workspace.data?.locale?.timeZone);
  const rawGreetingCandidate = (user?.name || '').trim();
  const validGreetingName =
    rawGreetingCandidate && !/^(satya|admin|support|test(\s+user)?)$/i.test(rawGreetingCandidate)
      ? rawGreetingCandidate
      : profileName && profileName !== 'Google Business'
        ? profileName
        : 'there';
  const firstGreetingName = validGreetingName.trim().split(/\s+/)[0];

  const place = gbpPlace.data?.place || gbpPlace.data?.tenantFallback;
  const rawAddress = place?.address || '';
  const address = formatDisplayAddress(rawAddress);
  const city = extractCityOrLocality(address, (place as any)?.city || (workspace.data as any)?.tenant?.city);
  const category = place?.category || 'Local Business';
  const isFoodBusiness = isFoodBusinessCategory({
    isFoodBusiness: (place as any)?.isFoodBusiness,
    category,
    additionalCategories: (place as any)?.additionalCategories,
    industry: (workspace.data as any)?.tenant?.industry,
  });
  const completionScore = place?.completionScore ?? growthActions.data?.readinessScore ?? 0;

  const businessLogoUrl = workspace.data?.bookingPageConfig?.logoUrl || null;
  useEffect(() => {
    setLogoLoadError(false);
  }, [businessLogoUrl]);
  const businessAccent = workspace.data?.bookingPageConfig?.accentColor || '#0B9042';
  const publicProfilePath = workspace.data?.links?.profile || '';
  const publicProfileUrl = publicProfilePath
    ? publicProfilePath.startsWith('http')
      ? publicProfilePath
      : `${BGOS_PUBLIC_WEB_URL}${publicProfilePath}`
    : '';

  // Circular Google Business action dock (Performance first + highlighted, 7 visible + More/Less toggle)
  const actionIcons = useMemo(
    () => [
      { id: 'performance', label: 'Performance', icon: 'insights' as const, onPress: () => router.push('/growth-report') },
      { id: 'reviews', label: 'Reviews', icon: 'star-outline' as const, onPress: () => router.push('/(tabs)/reviews') },
      { id: 'add_photo', label: 'Add photo', icon: 'add-a-photo' as const, onPress: () => router.push('/(tabs)/marketing?mode=media') },
      { id: 'page_settings', label: 'My Website', icon: 'language' as const, onPress: () => router.push('/booking-page') },
      { id: 'edit_profile', label: 'Edit profile', icon: 'edit' as const, onPress: () => router.push('/manage-profile') },
      ...(isFoodBusiness
        ? [
            {
              id: 'food_menu',
              label: 'Food Menu',
              icon: 'restaurant-menu' as const,
              onPress: () => router.push('/food-menu-management'),
            },
          ]
        : [
            {
              id: 'edit_services',
              label: 'Services',
              icon: 'miscellaneous-services' as const,
              onPress: () => router.push('/services-management'),
            },
          ]),
      { id: 'products', label: 'Products', icon: 'shopping-bag' as const, onPress: () => router.push('/products-management') },
      { id: 'ai_chatbot', label: 'AI Chatbot', icon: 'smart-toy' as const, onPress: () => router.push('/agents') },
      { id: 'virtual_cmo', label: 'Growth Coach', icon: 'psychology' as const, onPress: () => router.push('/virtual-cmo') },
      { id: 'ai_marketing', label: '30D Plan', icon: 'auto-awesome' as const, onPress: () => router.push('/campaign-planner') },
      { id: 'wa_campaigns', label: 'WA Broadcasts', icon: 'campaign' as const, onPress: () => router.push('/whatsapp-campaigns') },
      { id: 'qr_standee', label: 'QR Standee', icon: 'qr-code-2' as const, onPress: () => router.push('/qr-standee') },
      { id: 'bookings', label: 'Bookings', icon: 'event-available' as const, onPress: () => router.push('/(tabs)/customers?tab=appointments') },
    ],
    [router, isFoodBusiness],
  );
  const visibleActionIcons = actionsExpanded ? actionIcons : actionIcons.slice(0, 7);

  const homeTopBar = (
    <View
      style={{
        backgroundColor: '#FFFFFF',
        paddingHorizontal: 14,
        paddingVertical: 10,
        minHeight: 54,
        borderBottomWidth: 1,
        borderBottomColor: '#EEF2F6',
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 8,
      }}
    >
      {/* Left: Menu + Brand + Compact Profile Switcher */}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1, minWidth: 0 }}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Operations Menu"
          onPress={() => setDrawerOpen(true)}
          hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
          style={({ pressed }) => ({
            width: 42,
            height: 42,
            borderRadius: 21,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: pressed ? '#F1F5F9' : 'transparent',
          })}
        >
          <MaterialIcons name="menu" size={24} color="#0F172A" />
        </Pressable>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Switch business profile"
          onPress={() => router.push('/select-profile')}
          style={({ pressed }) => ({
            flexDirection: 'row',
            alignItems: 'center',
            gap: 6,
            backgroundColor: '#F8FAFC',
            borderWidth: 1,
            borderColor: '#E2E8F0',
            borderRadius: 12,
            paddingLeft: 8,
            paddingRight: 8,
            paddingVertical: 5,
            flex: 1,
            maxWidth: 220,
            opacity: pressed ? 0.75 : 1,
          })}
        >
          <View
            style={{
              width: 22,
              height: 22,
              borderRadius: 11,
              backgroundColor: '#E0F2FE',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Text style={{ fontSize: 11, fontWeight: '800', color: '#0369A1' }}>
              {(profileName || 'B').charAt(0).toUpperCase()}
            </Text>
          </View>
          <Text
            numberOfLines={1}
            style={{ color: '#0F172A', fontSize: 13.5, fontWeight: '800', flexShrink: 1 }}
          >
            {profileName}
          </Text>
          <MaterialIcons name="expand-more" size={17} color="#64748B" />
        </Pressable>
      </View>

      {/* Right: Clean Help + Notifications + Settings */}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7, flexShrink: 0 }}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Help and Support"
          onPress={() => router.push('/help')}
          style={({ pressed }) => ({
            flexDirection: 'row',
            alignItems: 'center',
            gap: 4,
            backgroundColor: '#F0FDF4',
            borderWidth: 1,
            borderColor: '#BBF7D0',
            paddingHorizontal: 9,
            paddingVertical: 5,
            borderRadius: 16,
            opacity: pressed ? 0.75 : 1,
          })}
        >
          <MaterialIcons name="help-outline" size={14} color="#0B9042" />
          <Text style={{ color: '#0B9042', fontSize: 11.5, fontWeight: '700' }}>Help</Text>
        </Pressable>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Notifications"
          onPress={() => router.push('/inbox')}
          hitSlop={8}
          style={({ pressed }) => ({
            width: 34,
            height: 34,
            borderRadius: 17,
            backgroundColor: '#F8FAFC',
            alignItems: 'center',
            justifyContent: 'center',
            opacity: pressed ? 0.65 : 1,
          })}
        >
          <MaterialIcons name="notifications-none" size={20} color="#0F172A" />
        </Pressable>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Settings"
          onPress={() => router.push('/settings')}
          hitSlop={8}
          style={({ pressed }) => ({
            width: 34,
            height: 34,
            borderRadius: 17,
            backgroundColor: '#F8FAFC',
            alignItems: 'center',
            justifyContent: 'center',
            opacity: pressed ? 0.65 : 1,
          })}
        >
          <MaterialIcons name="settings" size={19} color="#0F172A" />
        </Pressable>
      </View>
    </View>
  );

  // Floating Growth Action Dock (Always visible sticky full-width bar above bottom tabs)
  const growthActionFloatingDock = (
    <View style={{ width: '100%' }}>
      <Animated.View style={{ transform: [{ scale: pressScale }] }}>
        <Pressable
          onLayout={(event) => setGrowthButtonWidth(event.nativeEvent.layout.width)}
          accessibilityRole="button"
          accessibilityLabel={`Growth Action: ${totalDone} of ${totalTarget} done, ${leftCount} left`}
          onPress={() => setGrowthModalOpen(true)}
          onPressIn={() => Animated.spring(pressScale, { toValue: 0.96, useNativeDriver: true }).start()}
          onPressOut={() => Animated.spring(pressScale, { toValue: 1, friction: 4, tension: 50, useNativeDriver: true }).start()}
          style={({ pressed }) => ({
            width: '100%',
            minHeight: 52,
            borderRadius: 26,
            overflow: 'hidden',
            shadowColor: '#9333EA',
            shadowOffset: { width: 0, height: 4 },
            shadowOpacity: 0.35,
            shadowRadius: 10,
            elevation: 8,
          })}
        >
          {/* Vibrant dual-gradient background */}
          <View style={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, flexDirection: 'row' }}>
            <View style={{ flex: 1, backgroundColor: '#9333EA' }} />
            <View style={{ flex: 1, backgroundColor: '#EA580C' }} />
          </View>

          {/* Sweeping Shimmer Beam 1: Wide ambient glow */}
          <Animated.View
            pointerEvents="none"
            style={{
              position: 'absolute',
              top: 0,
              bottom: 0,
              width: 100,
              backgroundColor: 'rgba(255,255,255,0.18)',
              transform: [
                { translateX: nudge.interpolate({ inputRange: [0, 1], outputRange: [-120, growthButtonWidth + 120] }) },
                { skewX: '-20deg' },
              ],
            }}
          />

          {/* Sweeping Shimmer Beam 2: Bright center streak */}
          <Animated.View
            pointerEvents="none"
            style={{
              position: 'absolute',
              top: 0,
              bottom: 0,
              width: 45,
              backgroundColor: 'rgba(255,255,255,0.38)',
              transform: [
                { translateX: nudge.interpolate({ inputRange: [0, 1], outputRange: [-90, growthButtonWidth + 150] }) },
                { skewX: '-20deg' },
              ],
            }}
          />

          <View
            style={{
              minHeight: 52,
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              paddingHorizontal: 16,
              paddingVertical: 10,
            }}
          >
            <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <Animated.View
                style={{
                  width: 32,
                  height: 32,
                  borderRadius: 16,
                  backgroundColor: 'rgba(255,255,255,0.22)',
                  alignItems: 'center',
                  justifyContent: 'center',
                  borderWidth: 1,
                  borderColor: 'rgba(255,255,255,0.4)',
                  transform: [{ scale: nudge.interpolate({ inputRange: [0, 0.35, 0.7, 1], outputRange: [1, 1.28, 1.05, 1] }) }],
                }}
              >
                <Text style={{ fontSize: 16 }}>⚡</Text>
              </Animated.View>
              <View style={{ flex: 1 }}>
                <Text style={{ color: '#FFFFFF', fontSize: 13.5, fontWeight: '900', letterSpacing: -0.2 }}>
                  Google Growth Autopilot
                </Text>
                <Text style={{ color: 'rgba(255,255,255,0.85)', fontSize: 11, fontWeight: '700' }}>
                  {growthActions.loading && !growthActions.data
                    ? 'Loading next steps…'
                    : `${growthActions.data?.readinessScore ?? 78}% Ready • ${growthActions.data?.pendingApprovalCount ?? leftCount} pending approvals`}
                </Text>
              </View>
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Watch AI Guide"
                onPress={(e) => {
                  e.stopPropagation();
                  void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                  setActiveTutorialVideoId('boost_ranking');
                  setTutorialVideoOpen(true);
                }}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 3,
                  backgroundColor: 'rgba(255,255,255,0.22)',
                  paddingHorizontal: 8,
                  paddingVertical: 5,
                  borderRadius: 12,
                }}
              >
                <MaterialIcons name="play-arrow" size={14} color="#FFFFFF" />
                <Text style={{ color: '#FFFFFF', fontSize: 11, fontWeight: '800' }}>Guide</Text>
              </Pressable>
              <View style={{ width: 28, height: 28, borderRadius: 14, backgroundColor: 'rgba(255,255,255,0.2)', alignItems: 'center', justifyContent: 'center' }}>
                <MaterialIcons name="chevron-right" size={20} color="#FFFFFF" />
              </View>
            </View>
          </View>
        </Pressable>
      </Animated.View>
    </View>
  );

  return (
    <>
      <Screen
        stickyHeader={homeTopBar}
        onRefresh={refresh}
        floatingAction={growthActionFloatingDock}
      >
      {/* Sleek Anchored Launch Offer & Trial Promotional Banner */}
      {!isPaidActivePlan &&
      ((launchOffer?.isActiveNow && launchOffer?.showBanner) ||
        workspace.data?.plan?.status === 'trial') ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={
            launchOffer?.isActiveNow
              ? `${launchOffer.headline}. Tap to view special offer.`
              : '7 Days Free Trial Active. Tap to upgrade.'
          }
          onPress={() => {
            if (launchOffer?.isActiveNow) {
              setLaunchOfferPopupOpen(true);
            } else {
              router.push('/my-plan');
            }
          }}
          style={({ pressed }) => ({
            backgroundColor: '#FFFBEB',
            borderColor: '#FDE68A',
            borderWidth: 1,
            borderRadius: 14,
            paddingHorizontal: 14,
            paddingVertical: 11,
            marginBottom: 10,
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 10,
            opacity: pressed ? 0.85 : 1,
          })}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 }}>
            <View
              style={{
                width: 34,
                height: 34,
                borderRadius: 17,
                backgroundColor: '#FEF3C7',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <MaterialIcons name="local-offer" size={18} color="#D97706" />
            </View>
            <View style={{ flex: 1 }}>
              {launchOffer?.isActiveNow ? (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                  <View
                    style={{
                      backgroundColor: '#D97706',
                      paddingHorizontal: 6,
                      paddingVertical: 1.5,
                      borderRadius: 6,
                    }}
                  >
                    <Text style={{ color: '#FFFFFF', fontSize: 9, fontWeight: '900' }}>
                      {launchOffer.badgeText}
                    </Text>
                  </View>
                  <Text
                    style={{
                      color: '#94A3B8',
                      fontSize: 11,
                      fontWeight: '700',
                      textDecorationLine: 'line-through',
                    }}
                  >
                    {isIndiaOfferRegion
                      ? `₹${launchOffer.regularPriceInr}/mo`
                      : `$${launchOffer.regularPriceUsd}/mo`}
                  </Text>
                </View>
              ) : null}
              <Text style={{ color: '#92400E', fontSize: 13, fontWeight: '800', marginTop: launchOffer?.isActiveNow ? 2 : 0 }}>
                {launchOffer?.isActiveNow
                  ? isIndiaOfferRegion
                    ? launchOffer.headline
                    : launchOffer.usdHeadline || `${launchOffer.trialDays} Days Free + $${launchOffer.ongoingPriceUsd}/mo Launch Price`
                  : '7 Days Free Trial Active'}
              </Text>
              <Text style={{ color: '#B45309', fontSize: 11, fontWeight: '600', marginTop: 1 }}>
                {launchOffer?.isActiveNow
                  ? isIndiaOfferRegion
                    ? launchOffer.subheadline
                    : launchOffer.usdSubheadline || `Regular $${launchOffer.regularPriceUsd}/mo · Lock in $${launchOffer.ongoingPriceUsd}/mo after trial`
                  : 'Full access to Google Growth & AI · Upgrade anytime'}
              </Text>
            </View>
          </View>
          <View
            style={{
              backgroundColor: '#009F50',
              paddingHorizontal: 11,
              paddingVertical: 7,
              borderRadius: 9,
            }}
          >
            <Text style={{ color: '#FFFFFF', fontSize: 11.5, fontWeight: '800' }}>
              {launchOffer?.isActiveNow ? 'Offer →' : 'Upgrade →'}
            </Text>
          </View>
        </Pressable>
      ) : null}

      {/* Dynamic local time greeting hero matching UI kit */}
      <View style={{ paddingTop: 2, paddingBottom: 2 }}>
        <Text style={{ fontSize: 21, fontWeight: '800', color: colors.ink, letterSpacing: -0.45 }}>
          {greetingText}, {firstGreetingName} 👋
        </Text>
        <Text style={{ fontSize: 13, color: colors.muted, marginTop: 2 }}>
          Here&apos;s what&apos;s happening with {profileName}.
        </Text>
      </View>

      {/* ── Google Business Profile Verified Card & Circular Action Dock ── */}
      <Card
        style={{
          padding: 15,
          gap: 14,
          borderRadius: 18,
          borderColor: '#E2E8F0',
          shadowColor: '#0F172A',
          shadowOffset: { width: 0, height: 2 },
          shadowOpacity: 0.04,
          shadowRadius: 8,
          elevation: 2,
        }}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Manage ${profileName}`}
            onPress={() => router.push('/manage-profile')}
            style={({ pressed }) => ({
              flexDirection: 'row',
              alignItems: 'center',
              gap: 11,
              flex: 1,
              minWidth: 0,
              opacity: pressed ? 0.85 : 1,
            })}
          >
            <View
              style={{
                width: 46,
                height: 46,
                borderRadius: 14,
                backgroundColor: businessLogoUrl && !logoLoadError ? '#F8FAFC' : businessAccent,
                borderWidth: businessLogoUrl && !logoLoadError ? 1 : 0,
                borderColor: '#E2E8F0',
                alignItems: 'center',
                justifyContent: 'center',
                overflow: 'hidden',
              }}
            >
              {businessLogoUrl && !logoLoadError ? (
                <Image
                  source={{ uri: businessLogoUrl }}
                  style={{ width: 42, height: 42 }}
                  resizeMode="contain"
                  onError={() => setLogoLoadError(true)}
                />
              ) : (
                <Text style={{ fontSize: 18, fontWeight: '800', color: '#FFFFFF' }}>
                  {profileName.charAt(0).toUpperCase()}
                </Text>
              )}
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, minWidth: 0 }}>
                <Text
                  numberOfLines={1}
                  style={{ fontSize: 16, fontWeight: '800', color: '#0F172A', flexShrink: 1 }}
                >
                  {profileName}
                </Text>
                <MaterialIcons name="verified" size={16} color="#2563EB" />
              </View>
              <Text numberOfLines={1} style={{ fontSize: 12, color: '#64748B', marginTop: 2 }}>
                {address || (city && city !== 'your area' ? `${category} • ${city}` : category)}
              </Text>
            </View>
          </Pressable>

          {/* Profile Strength Badge */}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Profile strength: ${completionScore}%. Complete info.`}
            onPress={() => router.push('/manage-profile')}
            style={({ pressed }) => ({
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: '#F0FDF4',
              borderRadius: 12,
              paddingHorizontal: 10,
              paddingVertical: 6,
              borderWidth: 1,
              borderColor: '#BBF7D0',
              opacity: pressed ? 0.75 : 1,
            })}
          >
            <Text style={{ fontSize: 13, fontWeight: '900', color: '#0B9042' }}>
              {completionScore}%
            </Text>
            <Text style={{ fontSize: 9.5, fontWeight: '700', color: '#15803D' }}>
              Complete
            </Text>
          </Pressable>
        </View>

        {/* ── Circular Action Icons Grid with More/Less Toggle ── */}
        <View
          style={{
            flexDirection: 'row',
            flexWrap: 'wrap',
            rowGap: 12,
            columnGap: 4,
            justifyContent: 'space-between',
            paddingTop: 10,
            borderTopWidth: 1,
            borderTopColor: '#F1F5F9',
          }}
        >
          {visibleActionIcons.map((act) => {
            const isPerformance = act.id === 'performance';
            return (
              <Pressable
                key={act.id}
                accessibilityRole="button"
                accessibilityLabel={act.label}
                onPress={act.onPress}
                style={({ pressed }) => ({
                  width: '23%',
                  alignItems: 'center',
                  gap: 5,
                  opacity: pressed ? 0.75 : 1,
                })}
              >
                <View
                  style={{
                    width: 48,
                    height: 48,
                    borderRadius: 24,
                    backgroundColor: isPerformance ? '#EFF6FF' : '#F8FAFC',
                    borderWidth: isPerformance ? 1.5 : 1,
                    borderColor: isPerformance ? '#3B82F6' : '#E2E8F0',
                    alignItems: 'center',
                    justifyContent: 'center',
                    shadowColor: isPerformance ? '#2563EB' : '#0F172A',
                    shadowOffset: { width: 0, height: 1 },
                    shadowOpacity: isPerformance ? 0.18 : 0.05,
                    shadowRadius: isPerformance ? 3 : 2,
                    elevation: isPerformance ? 3 : 1,
                    position: 'relative',
                  }}
                >
                  <MaterialIcons
                    name={act.icon}
                    size={22}
                    color={isPerformance ? '#2563EB' : '#1E293B'}
                  />
                  {isPerformance ? (
                    <View
                      style={{
                        position: 'absolute',
                        top: -2,
                        right: -2,
                        width: 9,
                        height: 9,
                        borderRadius: 4.5,
                        backgroundColor: '#2563EB',
                        borderWidth: 1.5,
                        borderColor: '#FFFFFF',
                      }}
                    />
                  ) : null}
                </View>
                <Text
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.78}
                  style={{
                    fontSize: 10,
                    fontWeight: isPerformance ? '800' : '600',
                    color: isPerformance ? '#1D4ED8' : '#334155',
                    textAlign: 'center',
                    lineHeight: 13,
                    marginTop: 2,
                  }}
                >
                  {act.label}
                </Text>
              </Pressable>
            );
          })}

          {/* More / Less Toggle */}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={actionsExpanded ? 'Show fewer actions' : 'Show more actions'}
            onPress={() => setActionsExpanded((v) => !v)}
            style={({ pressed }) => ({
              width: '23%',
              alignItems: 'center',
              gap: 5,
              opacity: pressed ? 0.75 : 1,
            })}
          >
            <View
              style={{
                width: 48,
                height: 48,
                borderRadius: 24,
                backgroundColor: '#F1F5F9',
                borderWidth: 1,
                borderColor: '#CBD5E1',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <MaterialIcons
                name={actionsExpanded ? 'keyboard-arrow-up' : 'keyboard-arrow-down'}
                size={24}
                color="#475569"
              />
            </View>
            <Text
              numberOfLines={2}
              style={{
                fontSize: 10.5,
                fontWeight: '700',
                color: '#475569',
                textAlign: 'center',
                lineHeight: 13,
                minHeight: 26,
              }}
            >
              {actionsExpanded ? 'Less' : 'More'}
            </Text>
          </Pressable>
        </View>

        {/* Clean Public Business Page Bar */}
        {!!publicProfileUrl && (
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 8,
              backgroundColor: '#F8FAFC',
              borderWidth: 1,
              borderColor: '#E2E8F0',
              borderRadius: 12,
              paddingHorizontal: 10,
              paddingVertical: 8,
            }}
          >
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Open your business page"
              onPress={() => void Linking.openURL(publicProfileUrl)}
              style={{ flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 6 }}
            >
              <MaterialIcons name="language" size={16} color="#0B9042" />
              <Text numberOfLines={1} style={{ fontSize: 11.5, fontWeight: '700', color: '#0F172A', flexShrink: 1 }}>
                {publicProfileUrl.replace(/^https?:\/\//, '')}
              </Text>
            </Pressable>

            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Share business page on WhatsApp"
              onPress={() => {
                const msg = encodeURIComponent(
                  `${profileName} — View services, hours, directions & book online: ${publicProfileUrl}`,
                );
                void Linking.openURL(`https://wa.me/?text=${msg}`);
              }}
              style={({ pressed }) => ({
                flexDirection: 'row',
                alignItems: 'center',
                gap: 4,
                backgroundColor: '#16A34A',
                paddingHorizontal: 10,
                paddingVertical: 6,
                borderRadius: 8,
                opacity: pressed ? 0.85 : 1,
              })}
            >
              <MaterialIcons name="chat" size={13} color="#FFFFFF" />
              <Text style={{ fontSize: 11, fontWeight: '800', color: '#FFFFFF' }}>
                WhatsApp
              </Text>
            </Pressable>

            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Share business page"
              onPress={() => {
                void Share.share({
                  title: profileName,
                  message: `${profileName}: ${publicProfileUrl}`,
                  url: publicProfileUrl,
                });
              }}
              style={({ pressed }) => ({
                width: 30,
                height: 30,
                borderRadius: 8,
                backgroundColor: '#ECFDF5',
                borderWidth: 1,
                borderColor: '#BBF7D0',
                alignItems: 'center',
                justifyContent: 'center',
                opacity: pressed ? 0.8 : 1,
              })}
            >
              <MaterialIcons name="share" size={15} color="#059669" />
            </Pressable>
          </View>
        )}
      </Card>

      {/* Primary Action Buttons: Add Lead & Book Appt */}
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Add New Lead"
          onPress={() => router.push('/leads?create=1')}
          style={({ pressed }) => ({
            flex: 1,
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'flex-start',
            gap: 10,
            backgroundColor: '#FFFFFF',
            borderWidth: 1,
            borderColor: '#BBF7D0',
            borderRadius: 14,
            paddingVertical: 12,
            paddingHorizontal: 14,
            shadowColor: '#009F50',
            shadowOffset: { width: 0, height: 1.5 },
            shadowOpacity: 0.07,
            shadowRadius: 5,
            elevation: 2,
            opacity: pressed ? 0.8 : 1,
          })}
        >
          <View
            style={{
              width: 36,
              height: 36,
              borderRadius: 10,
              backgroundColor: '#DCFCE7',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <MaterialIcons name="person-add" size={19} color="#009F50" />
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text numberOfLines={1} style={{ fontSize: 13.5, fontWeight: '800', color: '#0F172A' }}>
              Add Lead
            </Text>
            <Text numberOfLines={1} style={{ fontSize: 10.5, fontWeight: '600', color: '#009F50' }}>
              New inquiry
            </Text>
          </View>
        </Pressable>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Book Appointment"
          onPress={() => router.push('/appointments')}
          style={({ pressed }) => ({
            flex: 1,
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'flex-start',
            gap: 10,
            backgroundColor: '#FFFFFF',
            borderWidth: 1,
            borderColor: '#BFDBFE',
            borderRadius: 14,
            paddingVertical: 12,
            paddingHorizontal: 14,
            shadowColor: '#2563EB',
            shadowOffset: { width: 0, height: 1.5 },
            shadowOpacity: 0.07,
            shadowRadius: 5,
            elevation: 2,
            opacity: pressed ? 0.8 : 1,
          })}
        >
          <View
            style={{
              width: 36,
              height: 36,
              borderRadius: 10,
              backgroundColor: '#DBEAFE',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <MaterialIcons name="event" size={19} color="#2563EB" />
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text numberOfLines={1} style={{ fontSize: 13.5, fontWeight: '800', color: '#0F172A' }}>
              Book Appt
            </Text>
            <Text numberOfLines={1} style={{ fontSize: 10.5, fontWeight: '600', color: '#2563EB' }}>
              Schedule slot
            </Text>
          </View>
        </Pressable>
      </View>

      <ErrorNotice
        message={bootstrap.error || competitors.error}
        retry={refresh}
      />

      <PendingUpdateBanner
        pending={gbpPlace.data?.place?.pendingGoogleUpdate}
        onRefresh={refresh}
      />

      {/* Marketing Score — unified 3-slide carousel (Gauge, Growth line chart, Marketing tracker) */}
      <MarketingScoreCard
        res={marketingScore}
        onImproveScore={() => setGrowthModalOpen(true)}
        trackerItems={[
          {
            id: '1',
            name: 'AI Post Approved',
            target: 5,
            achieved: growthActions.data?.actions?.find((a) => a.id === 'approve_post')?.doneCount || 0,
            route: '/(tabs)/marketing',
          },
          {
            id: '2',
            name: 'AI Post Published',
            target: 5,
            achieved: (socialPosts.data?.data || []).filter((p) => p.status === 'published').length,
            route: '/(tabs)/marketing?mode=posts',
          },
          {
            id: '3',
            name: 'Media Uploaded',
            target: 5,
            achieved: growthActions.data?.actions?.find((a) => a.id === 'upload_media')?.doneCount || 0,
            route: '/(tabs)/marketing?mode=media',
          },
        ]}
      />

      {/* Unified All-in-One Review Engine (Goal, Urgency, Phone Input, Add Customer & Bulk) */}
      <UrgentReviewCard
        businessName={profileName || workspace.data?.name || 'My Business'}
        reviewUrl={resolvedReviewUrl}
        totalReviews={perf?.totalReviews || gbpAnalytics.data?.metrics?.totalReviews || reviewItems.length}
        lastReviewDate={lastReviewDate}
        thisWeekCount={thisWeekReviewsCount}
        weeklyTarget={8}
        countryCode={workspace.data?.locale?.country}
        onAddCustomer={() => setQuickAddCustomerOpen(true)}
        onOpenBulk={() => {
          setReviewModalTab('bulk');
          setReviewModalOpen(true);
        }}
        onOpenQr={() => setReviewModalOpen(true)}
        onOpenSeoUpdates={() => setSeoUpdatesSheetOpen(true)}
        onWatchVideo={() => {
          setActiveTutorialVideoId('how_to_get_reviews');
          setTutorialVideoOpen(true);
        }}
      />

      {/* The 5 Autonomous AI Marketing Agents Story Bubbles */}
      <HomeStoryBubblesStrip
        onAddPhotos={() => router.push('/(tabs)/marketing?mode=media')}
        onOpenPosts={() => router.push('/(tabs)/marketing?mode=posts')}
        onOpenReviews={() => router.push('/(tabs)/reviews')}
        onOpenSeo={() => setSeoUpdatesSheetOpen(true)}
        onOpenPosters={() => router.push('/(tabs)/marketing?mode=studio')}
      />

      {/* Four Autonomous AI Marketing Agents Hub */}
      <GbpAiAgentHomeCard
        businessName={profileName || workspace.data?.name || 'My Business'}
        city={city && city !== 'your area' ? city : undefined}
        seoUpdatesCount={growthActions.data?.actions?.length || 11}
        publishedPhotosCount={growthActions.data?.actions?.find((a) => a.id === 'upload_media')?.doneCount || 2}
        scheduledPhotosCount={0}
        newReviewsCount={thisWeekReviewsCount}
        totalReviewsCount={perf?.totalReviews || gbpAnalytics.data?.metrics?.totalReviews || reviewItems.length}
        replyRate={marketingScore.data?.score != null ? Math.round(marketingScore.data.score) : 85}
        queuedInvitesCount={reviewQueue.data?.queue?.pending || 0}
        sentInvitesCount={reviewQueue.data?.queue?.sent || 0}
        scheduledPostsCount={(socialPosts.data?.data || []).filter((p) => p.status === 'scheduled').length}
        onOpenSeoUpdates={() => setSeoUpdatesSheetOpen(true)}
        onAddPhotos={() => router.push('/(tabs)/marketing?mode=media')}
        onOpenReviews={() => router.push('/(tabs)/reviews')}
        onOpenPosts={() => router.push('/(tabs)/marketing?mode=posts')}
        onOpenPosters={() => router.push('/(tabs)/marketing?mode=studio')}
      />

      {/* Google's Performance & Search Preview (100% Real GBP & Analytics Data) */}
      <GooglePerformanceCard
        metrics={{
          views:
            perf?.totalViews ??
            gbpAnalytics.data?.metrics?.totalViews ??
            ((perf?.searchImpressions || 0) + (perf?.mapsImpressions || (perf as any)?.mapsViews || 0)),
          searchImpressions: perf?.searchImpressions ?? gbpAnalytics.data?.metrics?.searchImpressions ?? 0,
          mapsImpressions:
            perf?.mapsImpressions ??
            (perf as any)?.mapsViews ??
            gbpAnalytics.data?.metrics?.mapsImpressions ??
            0,
          calls: perf?.callClicks ?? gbpAnalytics.data?.metrics?.callClicks ?? 0,
          directions: perf?.directionRequests ?? gbpAnalytics.data?.metrics?.directionRequests ?? 0,
          websiteClicks: perf?.websiteClicks ?? gbpAnalytics.data?.metrics?.websiteClicks ?? 0,
          bookings: perf?.bookings ?? gbpAnalytics.data?.metrics?.bookings ?? 0,
          interactions:
            (perf?.callClicks ?? gbpAnalytics.data?.metrics?.callClicks ?? 0) +
            (perf?.directionRequests ?? gbpAnalytics.data?.metrics?.directionRequests ?? 0) +
            (perf?.websiteClicks ?? gbpAnalytics.data?.metrics?.websiteClicks ?? 0) +
            (perf?.bookings ?? gbpAnalytics.data?.metrics?.bookings ?? 0),
          businessName: profileName,
          category,
          locality: city,
          address,
          phone: place?.phone || '',
          website: place?.website || '',
          mapsUrl: (place as any)?.mapsUrl || '',
          reviewUrl: (place as any)?.reviewUrl || '',
          rating: perf?.avgRating || gbpAnalytics.data?.metrics?.avgRating || 0,
          reviewCount: perf?.totalReviews || gbpAnalytics.data?.metrics?.totalReviews || 0,
          isConnected: Boolean(gbpPlace.data?.isConnected),
          isVerified: Boolean(
            gbpPlace.data?.isConnected &&
              !gbpPlace.data?.isPendingApproval &&
              gbpPlace.data?.place?.isVerified !== false,
          ),
          isPendingApproval: Boolean(
            gbpPlace.data?.isPendingApproval ?? gbpPlace.data?.place?.isPendingApproval,
          ),
          connectionState: gbpPlace.data?.connectionState,
          regularHours: place?.regularHours || null,
          specialHours: place?.specialHours || null,
          openNow: (place as any)?.openNow ?? null,
          timeZone: workspace.data?.locale?.timeZone || null,
          lastUpdated: gbpAnalytics.data?.lastUpdated,
          last30Days: perf?.last30Days
            ? {
                views: (perf.last30Days as any).views ?? perf.last30Days.totalViews ?? 0,
                searchImpressions: (perf.last30Days as any).searches ?? perf.last30Days.searchImpressions ?? 0,
                mapsImpressions: perf.last30Days.mapsImpressions ?? 0,
                calls: (perf.last30Days as any).calls ?? perf.last30Days.callClicks ?? 0,
                directions: (perf.last30Days as any).directions ?? perf.last30Days.directionRequests ?? 0,
                websiteClicks: (perf.last30Days as any).website ?? perf.last30Days.websiteClicks ?? 0,
                bookings: perf.last30Days.bookings ?? 0,
              }
            : null,
          monthlyTrends:
            perf?.monthlyTrends ||
            gbpAnalytics.data?.sixMonthTrends ||
            null,
        }}
        onBoostPost={() => router.push('/(tabs)/marketing?generate=1')}
        onEditProfile={() => router.push('/manage-profile')}
        onConnectGoogle={() =>
          router.push(
            gbpPlace.data?.connectionState === 'select_profile'
              ? '/select-profile'
              : '/integrations',
          )
        }
      />

      <Text style={ui.heading}>Business Activity &amp; Schedule</Text>
      {/* 2x2 Metric Tiles */}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
        <MetricCard
          value={leadTotal}
          label="Total Leads"
          trendPositive={true}
          icon="people-outline"
        />
        <MetricCard
          value={submissionCount}
          label="Inquiries"
          trendPositive={true}
          icon="assignment"
        />
        <MetricCard
          value={unreadCount}
          label="Unread Messages"
          trendPositive={true}
          icon="chat-bubble-outline"
        />
        <MetricCard
          value={appointments?.length ?? 0}
          label="Today's Schedule"
          trendPositive={true}
          icon="event"
        />
      </View>

      {/* Today's Appointments (Hidden when in agency mode where Next Conversations was shown) */}
      {!agency && (
        <Card>
          <View style={[ui.row, { justifyContent: 'space-between' }]}>
            <Text style={ui.heading}>{"Today's Appointments"}</Text>
            <Badge label={`${appointments?.length || 0} scheduled`} accent />
          </View>

          {bookings.error ? (
            <Text style={ui.body}>Appointments are currently unavailable. Retry above.</Text>
          ) : appointments?.length ? (
            appointments.slice(0, 4).map((b) => (
              <View
                key={b.id}
                style={[
                  ui.row,
                  {
                    justifyContent: 'space-between',
                    paddingVertical: 8,
                    borderBottomWidth: 1,
                    borderBottomColor: colors.line,
                  },
                ]}
              >
                <View style={{ flex: 1 }}>
                  <Text style={ui.heading}>{b.customerName || b.title || 'Client Appointment'}</Text>
                  <Text style={ui.caption}>
                    {b.title || 'Service'} · {new Date(b.scheduledAt!).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </Text>
                </View>
                <Badge label={b.status} success={b.status === 'confirmed'} />
              </View>
            ))
          ) : (
            <View style={{ gap: 8, paddingVertical: 4 }}>
              <Text style={ui.body}>
                {bookings.loading
                  ? 'Loading your schedule…'
                  : 'No appointments scheduled for today. Book clients or invite recent visitors for a Google review.'}
              </Text>
              <View style={{ flexDirection: 'row', gap: 8, marginTop: 4 }}>
                <View style={{ flex: 1 }}>
                  <Action
                    label="+ Add Booking"
                    icon="add"
                    onPress={() => router.push('/appointments')}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Action
                    secondary
                    label="Invite Reviews"
                    icon="star-outline"
                    onPress={() => {
                      setReviewModalTab('single');
                      setReviewModalOpen(true);
                    }}
                  />
                </View>
              </View>
            </View>
          )}

          <Action
            secondary
            label="View Full Calendar"
            icon="event"
            onPress={() => router.push('/appointments')}
          />
        </Card>
      )}

      {/* Competitor Analysis — real /api/gbp/competitors from Google Places (New) */}
      <Card style={{ gap: 10 }}>
        <View style={[ui.row, { justifyContent: 'space-between' }]}>
          <Text style={ui.heading}>🎯 Competitor Analysis</Text>
          <View style={[ui.row, { gap: 6, alignItems: 'center' }]}>
            <Badge label="Local Maps" />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Refresh competitors from Google Maps"
              onPress={async () => {
                try {
                  const updated = await apiRequest<CompetitorsResponse>('/api/gbp/competitors?refresh=1');
                  competitors.setData(updated);
                } catch {
                  await competitors.refresh();
                }
              }}
              style={({ pressed }) => ({
                padding: 4,
                borderRadius: 6,
                backgroundColor: pressed ? colors.line : 'transparent',
              })}
            >
              <MaterialIcons name="refresh" size={18} color={colors.muted} />
            </Pressable>
          </View>
        </View>
        <View style={{ gap: 4, marginTop: -4 }}>
          <View style={[ui.row, { justifyContent: 'space-between', alignItems: 'center', gap: 8 }]}>
            <Text style={[ui.caption, { fontWeight: '700', letterSpacing: 0.4, flex: 1 }]}>
              COMPETITORS AHEAD OF YOU • WITHIN 5 KM
            </Text>
            {(() => {
              const rankSource =
                selfCompetitor?.rankSource || competitors.data?.rankMeta?.selfRankSource;
              const liveRank =
                selfCompetitor?.liveMapsRank ?? competitors.data?.rankMeta?.selfLiveMapsRank ?? null;
              const gridAvg =
                selfCompetitor?.geoGridAvgRank ??
                competitors.data?.rankMeta?.selfGeoGridAvgRank ??
                (rankSource === 'geo_grid_avg' ? selfCompetitor?.mapsRank ?? selfCompetitor?.rank ?? null : null);
              const rawSelfRank = liveRank ?? selfCompetitor?.mapsRank ?? selfCompetitor?.rank;
              const hasSelfRank = typeof rawSelfRank === 'number' && rawSelfRank > 0;
              const isOutOfTop20 =
                Boolean(selfCompetitor?.selfRankOutOfTop20) ||
                (hasSelfRank && Number(rawSelfRank) > 20);
              let badgeText = 'Rank: Pending';
              if (rankSource === 'places_live' && liveRank != null && liveRank <= 20) {
                badgeText = `Your Rank: #${Math.round(liveRank)}`;
              } else if (rankSource === 'geo_grid_avg' && gridAvg != null) {
                badgeText =
                  gridAvg > 20 ? 'Your Rank: 20+' : `Your Rank: ~#${Math.round(gridAvg)}`;
              } else if (hasSelfRank && !isOutOfTop20) {
                badgeText = `Your Rank: #${Math.round(Number(rawSelfRank))}`;
              } else if (isOutOfTop20) {
                badgeText = 'Your Rank: 20+';
              }
              return (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="How competitor rank is calculated"
                  onPress={() => setShowRankInfo((prev) => !prev)}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 4,
                    backgroundColor: hasSelfRank || isOutOfTop20 ? '#FFF7ED' : '#F1F5F9',
                    borderWidth: 1,
                    borderColor: hasSelfRank || isOutOfTop20 ? '#FDBA74' : '#E2E8F0',
                    paddingHorizontal: 8,
                    paddingVertical: 3,
                    borderRadius: 10,
                    flexShrink: 0,
                  }}
                >
                  <Text style={{ fontSize: 10, fontWeight: '800', color: hasSelfRank || isOutOfTop20 ? '#C2410C' : '#64748B' }}>
                    {badgeText}
                  </Text>
                  <MaterialIcons name="help-outline" size={12} color={hasSelfRank || isOutOfTop20 ? '#C2410C' : '#64748B'} />
                </Pressable>
              );
            })()}
          </View>
          {competitors.data?.rankMeta?.searchQuery ? (
            <Text style={{ fontSize: 11.5, color: colors.muted }}>
              Searched: “{competitors.data.rankMeta.searchQuery}”
            </Text>
          ) : null}
        </View>

        {showRankInfo ? (
          <View style={{ backgroundColor: '#F8FAFC', borderWidth: 1, borderColor: '#E2E8F0', borderRadius: 10, padding: 10, gap: 3 }}>
            <Text style={{ fontSize: 11.5, fontWeight: '700', color: colors.ink }}>
              How Rank is measured
            </Text>
            <Text style={{ fontSize: 11, color: colors.muted, lineHeight: 16 }}>
              Competitor numbers (#1–#20) show live Google Maps order within 5 km for your category search. When your profile sits outside Top 20, BGOS displays 20+ alongside your multi-pin Geo-Grid average (e.g. Grid #58).
            </Text>
          </View>
        ) : null}

        {competitors.loading && !competitors.data ? (
          <Loading />
        ) : competitors.data?.migrationRequired ? (
          <Text style={ui.body}>
            Competitor tracking isn't set up on the server yet (migration pending) — this table will
            fill in automatically once it's applied.
          </Text>
        ) : competitorList.length === 0 ? (
          <Text style={ui.body}>
            {competitors.error
              ? 'Failed to load competitors — pull down to retry.'
              : competitors.data?.placesUnavailable
              ? 'Google Places is unavailable right now, so no competitors could be fetched. Pull down to retry.'
              : 'Nothing here yet — nearby competitors will appear once Google Places data is fetched for your area.'}
          </Text>
        ) : (
          <>
            <View style={[ui.row, { justifyContent: 'space-between', paddingHorizontal: 6, paddingBottom: 4, borderBottomWidth: 1, borderBottomColor: colors.line }]}>
              <Text style={{ fontSize: 11, fontWeight: '700', color: colors.muted, flex: 1 }}>
                Competitor
              </Text>
              <Text style={{ fontSize: 11, fontWeight: '700', color: colors.muted, width: 72, textAlign: 'center' }}>
                Overall Reviews
              </Text>
              <Text style={{ fontSize: 11, fontWeight: '700', color: colors.muted, width: 56, textAlign: 'right' }}>
                Rank
              </Text>
            </View>
            {displayedHomeCompetitors.map((comp, idx) => {
              const expanded = expandedCompetitor === comp.id;
              const isSelf = Boolean(comp.isSelf);
              const rawRank = comp.mapsRank ?? comp.rank ?? null;
              const rankVal = typeof rawRank === 'number' && rawRank > 0 ? Number(rawRank) : null;
              const hasRating = typeof comp.rating === 'number' && comp.rating > 0;
              return (
                <View
                  key={comp.id}
                  style={{
                    borderBottomWidth: idx < displayedHomeCompetitors.length - 1 ? 1 : 0,
                    borderBottomColor: isSelf ? '#FDE68A' : colors.line,
                    backgroundColor: isSelf ? '#FFF4E5' : 'transparent',
                    borderRadius: isSelf ? 10 : 0,
                    paddingHorizontal: 6,
                  }}
                >
                  <Pressable
                    accessibilityRole="button"
                    accessibilityState={{ expanded }}
                    accessibilityLabel={`${isSelf ? 'Your business' : 'Competitor'} ${comp.name}, rank ${rankVal != null ? rankVal.toFixed(1) : 'unranked'}${expanded ? ', hide details' : ', show details'}`}
                    onPress={() => setExpandedCompetitor(expanded ? null : comp.id)}
                    style={[ui.row, { justifyContent: 'space-between', paddingVertical: 11, alignItems: 'center' }]}
                  >
                    <View style={{ flex: 1, paddingRight: 8, gap: 2 }}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                        <Text style={{ fontSize: 13.5, fontWeight: '700', color: isSelf ? '#9A3412' : colors.ink, flexShrink: 1 }} numberOfLines={1}>
                          {comp.name}
                        </Text>
                        {isSelf ? (
                          <View style={{ backgroundColor: '#EA580C', paddingHorizontal: 5, paddingVertical: 1, borderRadius: 5 }}>
                            <Text style={{ fontSize: 9, fontWeight: '800', color: '#FFFFFF' }}>YOU</Text>
                          </View>
                        ) : null}
                      </View>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                        <MaterialIcons name="star" size={13} color="#F59E0B" />
                        <Text style={{ fontSize: 11.5, fontWeight: '600', color: colors.muted }}>
                          {hasRating ? comp.rating!.toFixed(1) : 'No rating'}
                        </Text>
                        {!isSelf && comp.distanceKm != null ? (
                          <Text style={{ fontSize: 10.5, color: colors.muted }}>
                            · {comp.distanceKm} km
                          </Text>
                        ) : null}
                      </View>
                    </View>
                    <View style={{ width: 72, alignItems: 'center' }}>
                      <Text style={{ fontSize: 13.5, fontWeight: '700', color: isSelf ? '#C2410C' : '#059669' }}>
                        {comp.reviewCount != null ? comp.reviewCount : 'N/A'}
                      </Text>
                    </View>
                    <View style={{ width: 64, flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 2 }}>
                      <View style={{ alignItems: 'flex-end' }}>
                        <Text style={{ fontSize: 14, fontWeight: '800', color: isSelf ? '#C2410C' : colors.ink }}>
                          {isSelf && comp.rankSource === 'geo_grid_avg' && rankVal != null && rankVal > 20
                            ? '20+'
                            : rankVal != null
                              ? `#${Math.round(rankVal)}`
                              : isSelf && comp.selfRankOutOfTop20
                                ? '20+'
                                : '—'}
                        </Text>
                        {isSelf && comp.rankSource === 'geo_grid_avg' && rankVal != null ? (
                          <Text style={{ fontSize: 9.5, fontWeight: '700', color: '#9A3412' }}>
                            ~#{Math.round(rankVal)} grid
                          </Text>
                        ) : null}
                      </View>
                      <MaterialIcons
                        name={expanded ? 'expand-less' : 'expand-more'}
                        size={16}
                        color={colors.muted}
                      />
                    </View>
                  </Pressable>
                  {expanded ? (
                    <View style={{ backgroundColor: colors.background, borderRadius: 10, padding: 10, marginBottom: 8, gap: 5 }}>
                      {isSelf ? (
                        <Text style={{ fontSize: 11.5, color: colors.ink, lineHeight: 16 }}>
                          {comp.rankSource === 'geo_grid_avg' && rankVal != null
                            ? `Outside live Top 20 for this search — multi-pin Geo-Grid average is ~#${Math.round(rankVal)}.`
                            : 'Live Google Maps position for your primary category search within 5 km.'}{' '}
                          {(() => {
                            const others = competitorList.filter((c) => !c.isSelf).slice(0, 4);
                            if (others.length === 0) return '';
                            const avgRev = Math.round(
                              others.reduce((sum, c) => sum + (c.reviewCount || 0), 0) / others.length,
                            );
                            return `Top ${others.length} competitors average ${avgRev} reviews vs your ${comp.reviewCount ?? 0}.`;
                          })()}
                        </Text>
                      ) : null}
                      {comp.category ? <Text style={ui.caption}>Category: {comp.category}</Text> : null}
                      {comp.address ? <Text style={ui.caption}>{comp.address}</Text> : null}
                      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12, marginTop: 2 }}>
                        {isSelf ? (
                          <Pressable accessibilityRole="button" onPress={() => router.push('/growth-report')}>
                            <Text style={{ fontSize: 12, fontWeight: '700', color: '#2563EB' }}>
                              Open Geo-Grid Map →
                            </Text>
                          </Pressable>
                        ) : null}
                        {isSelf ? (
                          <Pressable accessibilityRole="button" onPress={() => setReviewModalOpen(true)}>
                            <Text style={{ fontSize: 12, fontWeight: '700', color: '#059669' }}>
                              Request Reviews →
                            </Text>
                          </Pressable>
                        ) : null}
                        {comp.mapsUrl ? (
                          <Pressable accessibilityRole="link" onPress={() => void Linking.openURL(comp.mapsUrl!)}>
                            <Text style={{ fontSize: 12, fontWeight: '700', color: colors.brand }}>
                              View on Google Maps ↗
                            </Text>
                          </Pressable>
                        ) : null}
                      </View>
                    </View>
                  ) : null}
                </View>
              );
            })}
            {competitorList.length > 5 ? (
              <Pressable
                accessibilityRole="button"
                onPress={() => setShowAllCompetitors((prev) => !prev)}
                style={{
                  paddingTop: 8,
                  paddingBottom: 2,
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 4,
                }}
              >
                <Text style={{ fontSize: 13, fontWeight: '700', color: '#2563EB' }}>
                  {showAllCompetitors ? 'Show less' : 'Show more'}
                </Text>
                <MaterialIcons
                  name={showAllCompetitors ? 'keyboard-arrow-up' : 'keyboard-arrow-down'}
                  size={18}
                  color="#2563EB"
                />
              </Pressable>
            ) : null}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="View full rank and Geo-Grid report"
              onPress={() => router.push('/growth-report')}
              style={({ pressed }) => ({
                marginTop: 10,
                paddingVertical: 11,
                paddingHorizontal: 14,
                borderRadius: 12,
                backgroundColor: '#EEF2FF',
                borderWidth: 1,
                borderColor: '#C7D2FE',
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                opacity: pressed ? 0.85 : 1,
              })}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 }}>
                <MaterialIcons name="map" size={18} color="#4338CA" />
                <Text style={{ fontSize: 12.5, fontWeight: '800', color: '#312E81' }}>
                  Inspect Geo-Grid Map &amp; Keyword Ranks
                </Text>
              </View>
              <MaterialIcons name="chevron-right" size={18} color="#4338CA" />
            </Pressable>
          </>
        )}
      </Card>

      {/* More Tools — everything that left the bottom bar stays one tap away */}
      <MoreToolsGrid />
      </Screen>

      {/* Modals & Sheets rendered outside Screen/ScrollView so closed overlays never affect scroll or responders */}
      <GrowthActionSheet
        visible={growthModalOpen}
        onClose={() => setGrowthModalOpen(false)}
        growthData={detailedGrowthActions.data || growthActions.data}
        pendingUpdate={gbpPlace.data?.place?.pendingGoogleUpdate}
        onRefresh={async () => {
          await Promise.allSettled([
            detailedGrowthActions.refresh(),
            growthActions.refresh(),
            gbpPlace.refresh(),
            workspace.refresh(),
          ]);
        }}
      />

      {/* 1-Tap WhatsApp & Bulk 5/Day Google Review Request Sheet */}
      <ReviewRequestSheet
        visible={reviewModalOpen}
        onClose={() => setReviewModalOpen(false)}
        businessName={profileName || workspace.data?.name || user?.name || 'My Business'}
        initialTab={reviewModalTab}
        onQueueUpdated={() => reviewQueue.refresh()}
        reviewUrl={
          gbpPlace.data?.place?.reviewUrl ||
          (gbpPlace.data?.place?.placeId
            ? `https://search.google.com/local/writereview?placeid=${gbpPlace.data.place.placeId}`
            : gbpPlace.data?.place?.mapsUrl ||
              `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
                profileName || workspace.data?.name || 'Google Business'
              )}`)
        }
        apiRequest={apiRequest}
      />

      {/* Quick Add Customer & Instant Review Modal (Video 3 & 4 Benchmark) */}
      <QuickAddCustomerModal
        visible={quickAddCustomerOpen}
        onClose={() => setQuickAddCustomerOpen(false)}
        businessName={profileName || workspace.data?.name || 'My Business'}
        reviewUrl={resolvedReviewUrl}
        defaultCountryCode={workspace.data?.locale?.country}
        onSuccess={() => {
          reviews.refresh();
          reviewQueue.refresh();
          leads.refresh();
        }}
      />

      {/* Continuous SEO Updates Sheet (Video 1 & 2 Benchmark) */}
      <AiAgentUpdatesSheet
        visible={seoUpdatesSheetOpen}
        onClose={() => setSeoUpdatesSheetOpen(false)}
        businessName={profileName || workspace.data?.name || 'My Business'}
      />

      {/* Native Tutorial Video Player (All 4 Videos Benchmark) */}
      <TutorialVideoModal
        visible={tutorialVideoOpen}
        videoId={activeTutorialVideoId}
        onClose={() => setTutorialVideoOpen(false)}
        businessName={profileName || workspace.data?.name || 'My Business'}
        onAction={() => {
          if (activeTutorialVideoId === 'performance_analysis') {
            router.push('/growth-report');
          } else if (activeTutorialVideoId === 'boost_ranking') {
            setSeoUpdatesSheetOpen(true);
          } else if (activeTutorialVideoId === 'reviews_trust' || activeTutorialVideoId === 'how_to_get_reviews') {
            setQuickAddCustomerOpen(true);
          } else {
            router.push('/(tabs)/marketing?mode=media');
          }
        }}
      />

      {/* Lazy-Mounted Half-Screen Slide-Over Sidebar Drawer */}
      {drawerOpen ? <SidebarDrawer visible={drawerOpen} onClose={() => setDrawerOpen(false)} /> : null}

      {/* Push Notification First-Launch Prompt (coordinated to never collide with splash or offer popup) */}
      <PushPromptModal
        enabled={
          startupSettled &&
          offerAutoResolved &&
          !launchOfferPopupOpen &&
          !navigatingFromOffer &&
          !anySheetOrDrawerOpen
        }
        onVisibilityChange={setPushPromptOpen}
      />

      {/* Anchored Launch Offer Pop-up Modal — unmounted unless visibly open */}
      {launchOffer?.isActiveNow && launchOfferPopupOpen ? (
        <Modal
          visible={launchOfferPopupOpen}
          transparent
          animationType="fade"
          onRequestClose={closeLaunchOfferPopup}
        >
          <View
            style={{
              flex: 1,
              backgroundColor: 'rgba(15, 23, 42, 0.58)',
              justifyContent: 'center',
              alignItems: 'center',
              padding: 20,
            }}
          >
            <View
              style={{
                width: '100%',
                maxWidth: 400,
                backgroundColor: '#FFFFFF',
                borderRadius: 24,
                padding: 22,
                gap: 14,
              }}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                <View
                  style={{
                    backgroundColor: '#FEF3C7',
                    borderColor: '#FDE68A',
                    borderWidth: 1,
                    paddingHorizontal: 10,
                    paddingVertical: 4,
                    borderRadius: 999,
                  }}
                >
                  <Text style={{ color: '#92400E', fontSize: 10, fontWeight: '900', letterSpacing: 0.4 }}>
                    {launchOffer.badgeText}
                  </Text>
                </View>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Close offer popup"
                  onPress={closeLaunchOfferPopup}
                  hitSlop={10}
                >
                  <MaterialIcons name="close" size={22} color="#64748B" />
                </Pressable>
              </View>

              <View style={{ gap: 6 }}>
                <Text style={{ fontSize: 20, fontWeight: '900', color: '#0F172A', letterSpacing: -0.3 }}>
                  {isIndiaOfferRegion
                    ? launchOffer.popupTitle
                    : launchOffer.usdPopupTitle || 'Special International Launch Price'}
                </Text>
                <Text style={{ fontSize: 13, color: '#475569', lineHeight: 19 }}>
                  {isIndiaOfferRegion
                    ? launchOffer.popupSubtitle
                    : launchOffer.usdPopupSubtitle || `Start with ${launchOffer.trialDays} Days Free, then lock in BGOS Starter for $${launchOffer.ongoingPriceUsd}/mo (Regular $${launchOffer.regularPriceUsd}/mo).`}
                </Text>
              </View>

              <View
                style={{
                  backgroundColor: '#ECFDF5',
                  borderColor: '#A7F3D0',
                  borderWidth: 1,
                  borderRadius: 16,
                  padding: 15,
                  gap: 8,
                }}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                  <Text style={{ fontSize: 11, fontWeight: '800', color: '#065F46' }}>
                    STARTER GROWTH OFFER
                  </Text>
                  <Text
                    style={{
                      fontSize: 12,
                      fontWeight: '700',
                      color: '#64748B',
                      textDecorationLine: 'line-through',
                    }}
                  >
                    {isIndiaOfferRegion
                      ? `Reg. ₹${launchOffer.regularPriceInr}/mo`
                      : `Reg. $${launchOffer.regularPriceUsd}/mo`}
                  </Text>
                </View>

                <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 6 }}>
                  <Text style={{ fontSize: 30, fontWeight: '900', color: '#009F50' }}>
                    {isIndiaOfferRegion
                      ? `₹${launchOffer.introActiveNow ? launchOffer.introPriceInr : launchOffer.ongoingPriceInr}`
                      : `$${launchOffer.introUsdActiveNow ? launchOffer.introPriceUsd : launchOffer.ongoingPriceUsd}`}
                  </Text>
                  <Text style={{ fontSize: 12.5, fontWeight: '700', color: '#065F46' }}>
                    {isIndiaOfferRegion
                      ? launchOffer.introActiveNow
                        ? `for ${launchOffer.introMonths} ${launchOffer.introMonths === 1 ? 'month' : 'months'} · then ₹${launchOffer.ongoingPriceInr}/mo`
                        : '/month'
                      : launchOffer.introUsdActiveNow
                        ? `for ${launchOffer.introMonths} ${launchOffer.introMonths === 1 ? 'month' : 'months'} · then $${launchOffer.ongoingPriceUsd}/mo`
                        : '/month'}
                  </Text>
                </View>

                <View style={{ gap: 5, marginTop: 2 }}>
                  {launchOffer.trialDays > 0 ? (
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                      <MaterialIcons name="check-circle" size={15} color="#009F50" />
                      <Text style={{ fontSize: 12, color: '#064E3B', fontWeight: '600' }}>
                        {launchOffer.trialDays}-Day Free Trial included first
                      </Text>
                    </View>
                  ) : null}
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <MaterialIcons name="check-circle" size={15} color="#009F50" />
                    <Text style={{ fontSize: 12, color: '#064E3B', fontWeight: '600' }}>
                      Google Profile SEO, AI Reviews &amp; Customer Chatbot
                    </Text>
                  </View>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <MaterialIcons name="check-circle" size={15} color="#009F50" />
                    <Text style={{ fontSize: 12, color: '#064E3B', fontWeight: '600' }}>
                      {isIndiaOfferRegion
                        ? `Save ${launchOffer.savingsPercentInr}% vs. standard ₹${launchOffer.regularPriceInr}/mo plan`
                        : `Save ${launchOffer.savingsPercentUsd ?? 16}% vs. standard $${launchOffer.regularPriceUsd}/mo plan`}
                    </Text>
                  </View>
                </View>
              </View>

              <View style={{ flexDirection: 'row', gap: 10 }}>
                <Pressable
                  onPress={closeLaunchOfferPopup}
                  style={{
                    flex: 1,
                    borderRadius: 12,
                    borderWidth: 1,
                    borderColor: '#CBD5E1',
                    paddingVertical: 12,
                    alignItems: 'center',
                  }}
                >
                  <Text style={{ fontSize: 13.5, fontWeight: '700', color: '#475569' }}>Later</Text>
                </Pressable>
                <Pressable
                  onPress={() => {
                    setNavigatingFromOffer(true);
                    closeLaunchOfferPopup();
                    setTimeout(() => {
                      router.push('/my-plan');
                      setTimeout(() => setNavigatingFromOffer(false), 400);
                    }, 180);
                  }}
                  style={{
                    flex: 2,
                    borderRadius: 12,
                    backgroundColor: '#009F50',
                    paddingVertical: 12,
                    alignItems: 'center',
                  }}
                >
                  <Text style={{ fontSize: 13.5, fontWeight: '900', color: '#FFFFFF' }}>
                    Claim Offer Now →
                  </Text>
                </Pressable>
              </View>
            </View>
          </View>
        </Modal>
      ) : null}
    </>
  );
}
