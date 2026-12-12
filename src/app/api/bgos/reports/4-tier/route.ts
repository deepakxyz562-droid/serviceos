import { NextRequest, NextResponse } from 'next/server';
import { getAuthUser } from '@/lib/auth';
import { db } from '@/lib/db';
import { callAI } from '@/lib/ai-client';
import { getOrGenerateAiBusinessProfile } from '@/lib/gbp/ai-business-profiler';
import { prepareGoogleAccount } from '@/lib/social/google-account-helper';
import { cache } from '@/lib/cache';
import { rankingSummary, type RankScan } from '@/lib/social/ranking-data';
import {
  fetchGoogleBusinessPerformanceMetrics,
  listGoogleBusinessMedia,
} from '@/lib/social/adapters/googlebusiness';

export const dynamic = 'force-dynamic';

function parseMediaUrls(raw: unknown): string[] {
  if (Array.isArray(raw)) return raw.filter((x): x is string => typeof x === 'string' && x.length > 0);
  if (typeof raw !== 'string' || !raw.trim()) return [];
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) return parsed.filter((x): x is string => typeof x === 'string' && x.length > 0);
    if (typeof parsed === 'string' && parsed.length > 0) return [parsed];
  } catch {
    if (raw.startsWith('http://') || raw.startsWith('https://')) return [raw.trim()];
  }
  return [];
}

interface MetricDelta {
  value: number;
  prevValue: number;
  deltaPct: number;
  hasBaseline?: boolean;
}

interface MonthlyData {
  month: string;
  interactions: number;
  enquiries: number;
  qualified: number;
  won: number;
  revenue: number;
}

function computeDelta(cur: number, prev: number): MetricDelta {
  if (prev <= 0) {
    return {
      value: cur,
      prevValue: 0,
      deltaPct: 0,
      hasBaseline: false,
    };
  }
  const pct = Number((((cur - prev) / prev) * 100).toFixed(1));
  return { value: cur, prevValue: prev, deltaPct: pct, hasBaseline: true };
}

function getMonthBoundaries(periodParam: string) {
  const now = new Date();
  const currentYear = now.getUTCFullYear();
  const currentMonthIdx = now.getUTCMonth(); // 0-indexed

  let curYear: number;
  let curMonthIdx: number;
  let prevYear: number;
  let prevMonthIdx: number;

  if (periodParam === 'this_month') {
    curYear = currentYear;
    curMonthIdx = currentMonthIdx;

    prevMonthIdx = curMonthIdx - 1;
    prevYear = curYear;
    if (prevMonthIdx < 0) {
      prevMonthIdx = 11;
      prevYear -= 1;
    }
  } else {
    // Default to 'last_month' (matching benchmark report)
    curMonthIdx = currentMonthIdx - 1;
    curYear = currentYear;
    if (curMonthIdx < 0) {
      curMonthIdx = 11;
      curYear -= 1;
    }

    prevMonthIdx = curMonthIdx - 1;
    prevYear = curYear;
    if (prevMonthIdx < 0) {
      prevMonthIdx = 11;
      prevYear -= 1;
    }
  }

  const curStart = new Date(Date.UTC(curYear, curMonthIdx, 1, 0, 0, 0, 0));
  const curEnd = new Date(Date.UTC(curYear, curMonthIdx + 1, 0, 23, 59, 59, 999));

  const prevStart = new Date(Date.UTC(prevYear, prevMonthIdx, 1, 0, 0, 0, 0));
  const prevEnd = new Date(Date.UTC(prevYear, prevMonthIdx + 1, 0, 23, 59, 59, 999));

  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const curLabel = `${months[curMonthIdx]} ${String(curYear).slice(-2)}`;
  const prevLabel = `${months[prevMonthIdx]} ${String(prevYear).slice(-2)}`;

  return {
    curStart,
    curEnd,
    prevStart,
    prevEnd,
    curLabel,
    prevLabel,
    curYear,
    curMonthIdx,
  };
}

function readMarketingWeeklyTarget(settingsJson: string | null, industry?: string): number {
  const isIndustrial = (industry || '').toLowerCase().includes('fabrication') ||
                       (industry || '').toLowerCase().includes('engineering') ||
                       (industry || '').toLowerCase().includes('manufacturing');
  const defaultPosts = isIndustrial ? 3 : 5;

  try {
    const parsed = JSON.parse(settingsJson || '{}');
    const targets = parsed?.brandBrain?.marketingTargets || {};
    return typeof targets.weeklyPostTarget === 'number' ? targets.weeklyPostTarget : defaultPosts;
  } catch {
    return defaultPosts;
  }
}

export async function GET(request: NextRequest) {
  try {
    const user = await getAuthUser(request);
    if (!user || !user.tenantId) {
      return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
    }
    const tenantId = user.tenantId;

    const { searchParams } = new URL(request.url);
    const periodParam = searchParams.get('period') || 'last_month';
    const formatParam = searchParams.get('format');
    const forceRefresh = searchParams.get('refresh') === '1' || searchParams.get('refresh') === 'true';
    const reportCacheKey = `report_4tier:${tenantId}:${periodParam}`;
    const isJsonRequest = formatParam !== 'html' && formatParam !== 'print';

    if (isJsonRequest && !forceRefresh) {
      const cachedReport = cache.get<Record<string, unknown>>(reportCacheKey);
      if (cachedReport) {
        return NextResponse.json(cachedReport, {
          headers: {
            'Cache-Control': 'private, max-age=600, stale-while-revalidate=3600',
            'X-Cache': 'HIT',
          },
        });
      }
    }

    const boundaries = getMonthBoundaries(periodParam);

    const [
      tenant,
      curLeads,
      prevLeads,
      curPosts,
      prevPosts,
      allReviews,
      gbpSyncedReviews,
      invoices,
      trackedKeywords,
      prevSnapshots,
      tenantServices,
      latestDbGridScanOrList,
    ] = await Promise.all([
      db.tenant.findUnique({
        where: { id: tenantId },
        include: { brandProfile: true },
      }),
      db.lead.findMany({
        where: { tenantId, createdAt: { gte: boundaries.curStart, lte: boundaries.curEnd } },
      }).catch(() => []),
      db.lead.findMany({
        where: { tenantId, createdAt: { gte: boundaries.prevStart, lte: boundaries.prevEnd } },
      }).catch(() => []),
      db.socialPost.findMany({
        where: { tenantId, createdAt: { gte: boundaries.curStart, lte: boundaries.curEnd } },
        select: { id: true, content: true, mediaUrls: true, status: true, createdAt: true },
      }).catch(() => []),
      db.socialPost.findMany({
        where: { tenantId, createdAt: { gte: boundaries.prevStart, lte: boundaries.prevEnd } },
        select: { id: true, mediaUrls: true, status: true, createdAt: true },
      }).catch(() => []),
      db.review.findMany({
        where: { tenantId },
        select: { rating: true, responseJson: true, createdAt: true, updatedAt: true, source: true },
        orderBy: { createdAt: 'desc' },
        take: 250,
      }).catch(() => []),
      (db as any).gBPReview
        ?.findMany?.({
          where: { tenantId },
          select: { starRating: true, reviewReply: true, createTime: true },
          orderBy: { createTime: 'desc' },
          take: 200,
        })
        .catch(() => []) ?? Promise.resolve([]),
      db.invoice.findMany({
        where: { tenantId },
        select: { status: true, total: true, currency: true, paidAt: true, createdAt: true },
      }).catch(() => []),
      db.trackedKeyword.findMany({
        where: { tenantId },
        orderBy: { score: 'desc' },
        take: 25,
      }).catch(() => []),
      db.gbpScoreSnapshot.findMany({
        where: { tenantId, snapshotDate: { gte: boundaries.prevStart, lte: boundaries.prevEnd } },
        take: 10,
      }).catch(() => []),
      (db as any).service?.findMany ? db.service.findMany({
        where: { tenantId, isActive: true },
        select: { name: true, category: true },
        take: 10,
      }).catch(() => []) : Promise.resolve([]),
      (db as any).rankGridScan?.findMany
        ? (db as any).rankGridScan
            .findMany({
              where: { tenantId, scanType: 'maps_grid' },
              orderBy: { createdAt: 'desc' },
              take: 25,
            })
            .catch(() => [])
        : (db as any).rankGridScan?.findFirst
          ? (db as any).rankGridScan
              .findFirst({
                where: { tenantId, scanType: 'maps_grid' },
                orderBy: { createdAt: 'desc' },
              })
              .then((row: any) => (row ? [row] : []))
              .catch(() => [])
          : Promise.resolve([]),
    ]);

    const dbGridScans: any[] = Array.isArray(latestDbGridScanOrList)
      ? latestDbGridScanOrList
      : latestDbGridScanOrList
        ? [latestDbGridScanOrList]
        : [];
    const latestDbGridScan = dbGridScans[0] ?? null;

    const rawPhone = (tenant as any)?.phone || (tenant?.brandProfile as any)?.contactPhone || user?.phone || null;
    const businessPhone = rawPhone ? String(rawPhone) : '';
    const storeId = tenant?.publicSlug || (tenantId ? `#${tenantId.slice(-4).toUpperCase()}` : '');
    const appVersion = 'BGOS v2.0';

    // ── GBP Real Performance & Ground Truth Metadata ──
    let searchImpressions = 0;
    let mapsImpressions = 0;
    let callClicks = 0;
    let directionRequests = 0;
    let websiteClicks = 0;
    let prevSearchImpressions = 0;
    let prevMapsImpressions = 0;
    let prevCalls = 0;
    let prevDirections = 0;
    let prevWebsiteVisits = 0;
    let perfSixMonthTrends: { months: string[]; views: number[]; calls: number[]; directions: number[] } | null = null;
    let googleCategory = '';
    let googleAddress = '';
    let googleTitle = '';
    let liveMediaCount = 0;
    let trendsAvailable = false;

    const googleAccount = await prepareGoogleAccount(tenantId).catch(() => null);
    if (googleAccount) {
      const fourDaysAgo = new Date(Date.now() - 4 * 24 * 60 * 60 * 1000);
      const curStartStr = boundaries.curStart.toISOString().slice(0, 10);
      const clampedCurEnd = new Date(Math.min(boundaries.curEnd.getTime(), fourDaysAgo.getTime()));
      const curEndStr = clampedCurEnd.toISOString().slice(0, 10);
      const prevStartStr = boundaries.prevStart.toISOString().slice(0, 10);
      const prevEndStr = new Date(Math.min(boundaries.prevEnd.getTime(), fourDaysAgo.getTime())).toISOString().slice(0, 10);

      const capTimeout = <T,>(promise: Promise<T>, fallback: T, ms = 3000): Promise<T> =>
        Promise.race([promise, new Promise<T>((resolve) => setTimeout(() => resolve(fallback), ms))]);

      const [rollingRes, curRes, prevRes, mediaRes] = await Promise.allSettled([
        capTimeout(fetchGoogleBusinessPerformanceMetrics(googleAccount), null),
        boundaries.curStart <= clampedCurEnd
          ? capTimeout(fetchGoogleBusinessPerformanceMetrics(googleAccount, curStartStr, curEndStr), null)
          : Promise.resolve(null),
        boundaries.prevStart <= new Date(prevEndStr)
          ? capTimeout(fetchGoogleBusinessPerformanceMetrics(googleAccount, prevStartStr, prevEndStr), null)
          : Promise.resolve(null),
        capTimeout(listGoogleBusinessMedia(googleAccount), { mediaItems: [] as any[] }),
      ]);

      if (rollingRes.status === 'fulfilled' && rollingRes.value) {
        trendsAvailable = true;
        if (rollingRes.value.monthlyTrends) {
          perfSixMonthTrends = {
            months: rollingRes.value.monthlyTrends.months,
            views: rollingRes.value.monthlyTrends.views,
            calls: rollingRes.value.monthlyTrends.calls,
            directions: rollingRes.value.monthlyTrends.directions,
          };
        }
      }
      if (curRes.status === 'fulfilled' && curRes.value) {
        trendsAvailable = true;
        searchImpressions = curRes.value.searchImpressions || 0;
        mapsImpressions = curRes.value.mapsImpressions || 0;
        callClicks = curRes.value.callClicks || 0;
        directionRequests = curRes.value.directionRequests || 0;
        websiteClicks = curRes.value.websiteClicks || 0;
      } else if (rollingRes.status === 'fulfilled' && rollingRes.value) {
        const l30 = rollingRes.value.last30Days;
        searchImpressions = l30.searchImpressions || 0;
        mapsImpressions = l30.mapsImpressions || 0;
        callClicks = l30.callClicks || 0;
        directionRequests = l30.directionRequests || 0;
        websiteClicks = l30.websiteClicks || 0;
      }
      if (prevRes.status === 'fulfilled' && prevRes.value) {
        prevSearchImpressions = prevRes.value.searchImpressions || 0;
        prevMapsImpressions = prevRes.value.mapsImpressions || 0;
        prevCalls = prevRes.value.callClicks || 0;
        prevDirections = prevRes.value.directionRequests || 0;
        prevWebsiteVisits = prevRes.value.websiteClicks || 0;
      }
      if (mediaRes.status === 'fulfilled' && mediaRes.value) {
        liveMediaCount = mediaRes.value.mediaItems?.length || 0;
      }

      const meta = (googleAccount.metadata || {}) as Record<string, any>;
      googleCategory = String(meta.category || meta.locationCategory || '').trim();
      googleAddress = String(meta.address || '').trim();
      googleTitle = String(meta.locationTitle || googleAccount.accountName || '').trim();
    }

    const businessName =
      googleTitle ||
      tenant?.brandProfile?.businessName ||
      tenant?.name ||
      'My Business';

    // Smart address parsing: Extract city, localities (e.g. Jagdeopath, Murlichak, Rukanpura) and skip state/pincodes
    const REGIONS_TO_SKIP = new Set([
      'bihar', 'maharashtra', 'karnataka', 'delhi', 'uttar pradesh', 'gujarat', 'tamil nadu',
      'west bengal', 'rajasthan', 'punjab', 'haryana', 'telangana', 'kerala', 'madhya pradesh',
      'india', 'usa', 'united states', 'texas', 'california', 'florida', 'new york'
    ]);

    let extractedGoogleCity = '';
    const extractedLocalities: string[] = [];

    if (googleAddress) {
      const rawParts = googleAddress
        .split(',')
        .map((p) => p.replace(/\b\d{5,6}\b/g, '').replace(/near\s+[^,]+/gi, '').replace(/behind\s+[^,]+/gi, '').replace(/opp\s+[^,]+/gi, '').trim())
        .filter((p) => p.length > 1 && !/^\d+$/.test(p));

      // Locate city: check from back (before state)
      for (let i = rawParts.length - 1; i >= 0; i--) {
        const part = rawParts[i];
        const lower = part.toLowerCase();
        if (REGIONS_TO_SKIP.has(lower)) continue;

        if (!extractedGoogleCity) {
          extractedGoogleCity = part;
        } else if (!extractedLocalities.includes(part) && part.toLowerCase() !== extractedGoogleCity.toLowerCase()) {
          extractedLocalities.push(part);
        }
      }
    }

    let parsedReportSettings: Record<string, any> = {};
    try {
      parsedReportSettings = JSON.parse(tenant?.settingsJson || '{}') || {};
    } catch {}

    const settingsCategory = String(parsedReportSettings.locationCategory || parsedReportSettings.activeGbpCategory || '').trim();
    const rawIndustry = (settingsCategory || tenant?.brandProfile?.industry || tenant?.industry || '').trim();
    const isSeedIndustry = rawIndustry.toLowerCase() === 'it company' && !googleCategory;
    const cleanGoogleCat = googleCategory && googleCategory.toLowerCase() !== 'services' ? googleCategory : '';
    const effectiveCategory = cleanGoogleCat || (!isSeedIndustry ? rawIndustry : '') || 'local services';

    const rawCity = (tenant?.city || parsedReportSettings.city || tenant?.brandProfile?.location || '').trim();
    const isSeedCity = rawCity.toLowerCase() === 'dallas' && !extractedGoogleCity;
    const effectiveCity = extractedGoogleCity || (!isSeedCity ? rawCity : '');
    const safeCategory = effectiveCategory.trim() || 'local business';
    const citySuffix = effectiveCity ? ` in ${effectiveCity}` : ' near me';

    const curProfileViews = searchImpressions + mapsImpressions;
    const prevProfileViews = prevSearchImpressions + prevMapsImpressions;

    // ── Metrics Calculation ──
    const curLeadsCount = curLeads.length;
    const prevLeadsCount = prevLeads.length;

    const curGooglePosts = curPosts.filter((p) => p.status === 'published').length;
    const prevGooglePosts = prevPosts.filter((p) => p.status === 'published').length;

    // Media uploaded: count media items in published/queued posts + live Google Business media
    const curMediaUploadedPosts = curPosts.reduce((acc, p) => {
      const urls = parseMediaUrls(p.mediaUrls);
      return acc + (urls.length > 0 ? urls.length : 0);
    }, 0);

    const prevMediaUploadedPosts = prevPosts.reduce((acc, p) => {
      const urls = parseMediaUrls(p.mediaUrls);
      return acc + (urls.length > 0 ? urls.length : 0);
    }, 0);

    const totalMediaAchieved = Math.max(curMediaUploadedPosts, liveMediaCount);

    // Review replies in current vs previous month (checking actual reply timestamp)
    const allRepliedReviews = allReviews.filter((r) => {
      try {
        const parsed = JSON.parse(r.responseJson || '{}');
        return Boolean(parsed.text || parsed.replyText);
      } catch {
        return false;
      }
    });

    const curReviews = allReviews.filter((r) => {
      const d = new Date(r.createdAt || 0);
      return d >= boundaries.curStart && d <= boundaries.curEnd;
    });

    const curReviewReplies = allReviews.filter((r) => {
      try {
        const parsed = JSON.parse(r.responseJson || '{}');
        const hasReply = Boolean(parsed.text || parsed.replyText);
        if (!hasReply) return false;

        const replyDate = parsed.repliedAt ? new Date(parsed.repliedAt) : new Date(r.updatedAt || r.createdAt);
        const reviewCreated = new Date(r.createdAt);
        return (
          (replyDate >= boundaries.curStart && replyDate <= boundaries.curEnd) ||
          (reviewCreated >= boundaries.curStart && reviewCreated <= boundaries.curEnd)
        );
      } catch {
        return false;
      }
    }).length;

    const prevReviewReplies = allReviews.filter((r) => {
      try {
        const parsed = JSON.parse(r.responseJson || '{}');
        const hasReply = Boolean(parsed.text || parsed.replyText);
        if (!hasReply) return false;

        const replyDate = parsed.repliedAt ? new Date(parsed.repliedAt) : new Date(r.updatedAt || r.createdAt);
        const reviewCreated = new Date(r.createdAt);
        return (
          (replyDate >= boundaries.prevStart && replyDate <= boundaries.prevEnd) ||
          (reviewCreated >= boundaries.prevStart && reviewCreated <= boundaries.prevEnd)
        );
      } catch {
        return false;
      }
    }).length;

    const totalRepliesAchieved = Math.max(curReviewReplies, allRepliedReviews.length);

    // Prior-period values come from the bounded Google Business Profile Performance API window above
    const curCalls = callClicks;
    const curDirections = directionRequests;
    const curWebsiteVisits = websiteClicks;

    // Engagement rate = (calls + directions + websiteVisits) / max(views, 1)
    const curEngagementNum = curCalls + curDirections + curWebsiteVisits;
    const curEngagementRate = curProfileViews > 0
      ? Number(((curEngagementNum / curProfileViews) * 100).toFixed(1))
      : 0;
    const prevEngagementNum = prevCalls + prevDirections + prevWebsiteVisits;
    const prevEngagementRate = prevProfileViews > 0
      ? Number(((prevEngagementNum / prevProfileViews) * 100).toFixed(1))
      : 0;

    // ── Build Performance Summary (Grid of 9 KPIs) ──
    const summary = {
      profileViews: computeDelta(curProfileViews, prevProfileViews),
      leads: computeDelta(curLeadsCount, prevLeadsCount),
      directionRequests: computeDelta(curDirections, prevDirections),
      mediaUploaded: computeDelta(totalMediaAchieved, prevMediaUploadedPosts),
      reviewReplies: computeDelta(totalRepliesAchieved, prevReviewReplies),
      googlePosts: computeDelta(curGooglePosts, prevGooglePosts),
      calls: computeDelta(curCalls, prevCalls),
      engagementRate: computeDelta(curEngagementRate, prevEngagementRate),
      websiteVisits: computeDelta(curWebsiteVisits, prevWebsiteVisits),
    };

    // ── Keywords Used Table (100% Dynamic from Real Services & Verified Category) ──
    const brandServices: string[] = [];
    try {
      const parsed = JSON.parse(tenant?.brandProfile?.services || '[]');
      if (Array.isArray(parsed)) {
        brandServices.push(...parsed.filter((s) => typeof s === 'string' && s.trim().length > 0));
      }
    } catch {}

    // Filter out generic contractor seed services (emergency service, inspection, repair) when not a trade contractor
    const CONTRACTOR_SEEDS = [
      'emergency service',
      'inspection & maintenance',
      'installation',
      'repair and replacement',
      'maintenance',
      '24/7 service',
    ];
    for (const s of tenantServices) {
      const sName = s?.name?.trim() || '';
      const isContractorSeed = CONTRACTOR_SEEDS.some((cs) => sName.toLowerCase().includes(cs));
      if (sName && !brandServices.includes(sName) && (!isContractorSeed || (effectiveCategory && /plumb|electr|hvac|roof|repair/i.test(effectiveCategory)))) {
        brandServices.push(sName);
      }
    }

    // Filter out legacy seed keywords like "IT company in Dallas" or contractor terms for tech companies
    let candidateKeywords: Array<{ keyword: string; volume: number; defaultUsed?: number }> = trackedKeywords
      .filter((k) => {
        const lower = k.keyword.toLowerCase();
        const isContractor = CONTRACTOR_SEEDS.some((cs) => lower.includes(cs));
        return !lower.includes('dallas') && !lower.includes('it company') && !isContractor;
      })
      .map((k) => ({
        keyword: k.keyword,
        volume: (k as any).searchVolume || k.score || 0,
        defaultUsed: 1,
      }));

    // If tenant has no tracked keywords yet, check Google Search Terms first, then AI Semantic Business Profile
    if (candidateKeywords.length === 0) {
      const discoveryKeywords = Array.isArray(parsedReportSettings?.googleDiscovery?.keywords)
        ? parsedReportSettings.googleDiscovery.keywords
        : [];
      for (const dk of discoveryKeywords.slice(0, 7)) {
        const kwText = typeof dk?.keyword === 'string' ? dk.keyword.trim() : '';
        if (!kwText) continue;
        candidateKeywords.push({
          keyword: kwText,
          volume: typeof dk?.impressions === 'number' ? dk.impressions : 0,
          defaultUsed: 0,
        });
      }
    }

    if (candidateKeywords.length === 0) {
      // Fast timeout (800ms) for AI semantic profiler to prevent blocking report response
      const aiProfile = await Promise.race([
        getOrGenerateAiBusinessProfile(tenant).catch(() => null),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 800)),
      ]);
      if (aiProfile && Array.isArray(aiProfile.highIntentKeywords) && aiProfile.highIntentKeywords.length > 0) {
        candidateKeywords = aiProfile.highIntentKeywords.map((k) => ({
          keyword: k.keyword,
          volume: k.volume || 300,
          defaultUsed: k.defaultUsed || 1,
        }));
      }
    }

    // Match Performance Report fallback when tracked, discovery, and AI profile keywords are all unavailable
    if (candidateKeywords.length === 0) {
      const rawCat = (
        parsedReportSettings?.activeGbpCategory ||
        tenant?.brandProfile?.industry ||
        tenant?.industry ||
        tenant?.name ||
        'Local Service'
      ).trim();
      const cat = /services|^other$/i.test(rawCat) ? (tenant?.name || rawCat) : rawCat;
      const citySuffix = tenant?.city ? ` in ${tenant.city}` : ' near me';
      candidateKeywords = [
        `${cat} near me`,
        `best ${cat}${citySuffix}`,
        `top rated ${cat} near me`,
        `${cat}${citySuffix}`,
        `${cat} booking${citySuffix}`,
        `affordable ${cat} near me`,
      ].map((kw) => ({ keyword: kw, volume: 0, defaultUsed: 0 }));
    }

    const keywordsUsed = candidateKeywords.map((kw) => {
      const lower = kw.keyword.toLowerCase();
      const actualMatchCount = curPosts.filter((p) => {
        const textMatch = (p.content || '').toLowerCase().includes(lower);
        const mediaMatch = (p.mediaUrls || '').toLowerCase().includes(lower);
        return textMatch || mediaMatch;
      }).length;
      return {
        keyword: kw.keyword,
        volume: kw.volume || 0,
        usedCount: actualMatchCount,
      };
    }).sort((a, b) => b.usedCount - a.usedCount || b.volume - a.volume);

    // ── SEO Post Published Target vs Achieved (Weekly breakdown) ──
    const weeklyTarget = readMarketingWeeklyTarget(tenant?.settingsJson || null, tenant?.industry || '');
    const monthlyTarget = weeklyTarget * 4;

    // Divide current month into 4 weeks
    const curStartMs = boundaries.curStart.getTime();
    const curEndMs = boundaries.curEnd.getTime();
    const weekSpanMs = (curEndMs - curStartMs) / 4;

    const postWeeks = [1, 2, 3, 4].map((w) => {
      const wStart = curStartMs + (w - 1) * weekSpanMs;
      const wEnd = curStartMs + w * weekSpanMs;
      const achieved = curPosts.filter((p) => {
        const t = new Date(p.createdAt).getTime();
        return t >= wStart && t < wEnd && p.status === 'published';
      }).length;
      return {
        label: `W${w}`,
        target: weeklyTarget,
        achieved,
      };
    });

    const actionReport = {
      keywordsUsed,
      seoPostPublished: {
        target: monthlyTarget,
        achieved: curGooglePosts,
        weeks: postWeeks,
      },
      mediaUploaded: {
        target: monthlyTarget,
        achieved: totalMediaAchieved,
      },
      reviewReplies: {
        target: Math.max(allReviews.length, 5),
        achieved: totalRepliesAchieved,
      },
    };

    // ── Reputation Summary (normalized across db.review + db.gBPReview) ──
    const normalizedReviews =
      allReviews.length > 0
        ? allReviews.map((r) => {
            let replied = false;
            try {
              const parsed = JSON.parse(r.responseJson || '{}');
              replied = Boolean(parsed.text || parsed.replyText);
            } catch {}
            return {
              rating: typeof r.rating === 'number' && r.rating > 0 ? r.rating : 0,
              createdAt: r.createdAt ? new Date(r.createdAt) : null,
              replied,
            };
          })
        : Array.isArray(gbpSyncedReviews)
          ? gbpSyncedReviews.map((r: any) => ({
              rating: typeof r.starRating === 'number' && r.starRating > 0 ? r.starRating : 0,
              createdAt: r.createTime ? new Date(r.createTime) : null,
              replied: Boolean(r.reviewReply),
            }))
          : [];

    const totalReviews = normalizedReviews.length;
    const avgRating =
      totalReviews > 0
        ? Number((normalizedReviews.reduce((acc, r) => acc + (r.rating || 5), 0) / totalReviews).toFixed(1))
        : 0;
    const repliedCount = normalizedReviews.filter((r) => r.replied).length;
    const responseRate = totalReviews > 0 ? Math.round((repliedCount / totalReviews) * 100) : 0;

    // ── AI Executive Summary (Cached & Non-blocking) ──
    const aiSummaryCacheKey = `report_ai_summary:${tenantId}:${periodParam}:${boundaries.curLabel}`;
    const cachedAiSummary = cache.get<string>(aiSummaryCacheKey);

    const leadWin = summary.leads.value > 0
      ? `${businessName} captured ${summary.leads.value} inbound customer leads${summary.leads.hasBaseline && summary.leads.deltaPct > 0 ? ` (+${summary.leads.deltaPct}%)` : ''} and generated ${summary.profileViews.value.toLocaleString()} Google profile views in ${boundaries.curLabel}.`
      : `${businessName} generated ${summary.profileViews.value.toLocaleString()} local Google profile views and ${summary.calls.value + summary.directionRequests.value} direct customer interactions in ${boundaries.curLabel}.`;

    const nextAction = totalReviews > 0 && responseRate < 80
      ? `To boost Google Maps ranking, increase review response rate from ${responseRate}% toward 100% and post ${monthlyTarget} keyword updates.`
      : `Consistent weekly photo updates and keyword posts will continue compounding your top local search ranking.`;

    let aiExecutiveSummary = cachedAiSummary || `${leadWin} ${nextAction}`;

    if (!cachedAiSummary) {
      const aiPrompt = `You are the AI Local Growth Officer for "${businessName}".
Summary metrics for ${boundaries.curLabel} (vs ${boundaries.prevLabel}):
- Profile Views: ${summary.profileViews.value} (${summary.profileViews.deltaPct}%)
- Inbound Leads: ${summary.leads.value} (${summary.leads.deltaPct}%)
- Google Posts: ${summary.googlePosts.value} (Target: ${monthlyTarget})
- Media Uploaded: ${summary.mediaUploaded.value}
- Review Replies: ${summary.reviewReplies.value} of ${curReviews.length} new reviews (${responseRate}% overall rate)
- Reputation: ${avgRating}★ (${totalReviews} total reviews)

Write exactly 2 concise, executive sentences for the owner. Highlight one growth win and one specific action for next month. No fluff.`;

      // Non-blocking capped fetch (max 1000ms): if AI responds fast, use it; otherwise fallback immediately and cache in background
      Promise.race([
        callAI([
          { role: 'system', content: 'You are an executive local SEO analyst. Respond with 2 clear sentences.' },
          { role: 'user', content: aiPrompt },
        ]),
        new Promise<null>((r) => setTimeout(() => r(null), 1000)),
      ])
        .then((aiRes) => {
          const content = typeof aiRes === 'string' ? aiRes : (aiRes as any)?.content || (aiRes as any)?.text || '';
          if (content.trim()) {
            aiExecutiveSummary = content.trim();
            cache.set(aiSummaryCacheKey, content.trim(), 24 * 60 * 60 * 1000);
          }
        })
        .catch(() => {});
    }

    // ── Backward-compatible Funnel and Compounding Curves ──
    const paidInvoices = invoices.filter((i) => i.status === 'paid');
    const curPaidInvoices = paidInvoices.filter((i) => {
      const dt = new Date(i.paidAt || i.createdAt);
      return dt >= boundaries.curStart && dt <= boundaries.curEnd;
    });
    const prevPaidInvoices = paidInvoices.filter((i) => {
      const dt = new Date(i.paidAt || i.createdAt);
      return dt >= boundaries.prevStart && dt <= boundaries.prevEnd;
    });
    const wonList = curLeads.filter((l) => l.status === 'won');
    const qualifiedList = curLeads.filter((l) =>
      ['qualified', 'quote_sent', 'contacted', 'won'].includes(l.status || ''),
    );
    const prevWonCount = prevLeads.filter((l) => l.status === 'won').length;
    const prevQualifiedCount = prevLeads.filter((l) =>
      ['qualified', 'quote_sent', 'contacted', 'won'].includes(l.status || ''),
    ).length;
    const tier1Total = curProfileViews + curCalls + curDirections + curWebsiteVisits;
    const tier2Total = curLeadsCount;
    const tier3Total = qualifiedList.length;
    const wonCount = wonList.length;
    const curPeriodRevenue = curPaidInvoices.reduce((acc, i) => acc + (i.total || 0), 0);
    const prevPeriodRevenue = prevPaidInvoices.reduce((acc, i) => acc + (i.total || 0), 0);
    const totalRevenue = paidInvoices.reduce((acc, i) => acc + (i.total || 0), 0);
    const currency = paidInvoices[0]?.currency || 'INR';

    const convTier1ToTier2 = tier1Total > 0 ? Number(((tier2Total / tier1Total) * 100).toFixed(1)) : 0;
    const convTier2ToTier3 = tier2Total > 0 ? Number(((tier3Total / tier2Total) * 100).toFixed(1)) : 0;
    const convTier3ToTier4 = tier3Total > 0 ? Number(((wonCount / tier3Total) * 100).toFixed(1)) : 0;

    const monthlyCurves: MonthlyData[] = [
      {
        month: boundaries.prevLabel,
        interactions: prevProfileViews + prevCalls + prevDirections + prevWebsiteVisits,
        enquiries: prevLeadsCount,
        qualified: prevQualifiedCount,
        won: prevWonCount,
        revenue: prevPeriodRevenue,
      },
      {
        month: boundaries.curLabel,
        interactions: tier1Total,
        enquiries: tier2Total,
        qualified: tier3Total,
        won: wonCount,
        revenue: curPeriodRevenue > 0 ? curPeriodRevenue : totalRevenue,
      },
    ];

    // ── 6-Month Trends, Review Velocity (8 true weekly buckets), Competitors, Keywords, Geo-Grid ──
    const nowMs = Date.now();
    const weekMs = 7 * 24 * 60 * 60 * 1000;
    const past8WksTime = nowMs - 8 * weekMs;
    const past16WksTime = nowMs - 16 * weekMs;
    const cur8WkReviews = normalizedReviews.filter(
      (r) => r.createdAt && r.createdAt.getTime() >= past8WksTime && r.createdAt.getTime() <= nowMs,
    );
    const prev8WkReviews = normalizedReviews.filter(
      (r) => r.createdAt && r.createdAt.getTime() >= past16WksTime && r.createdAt.getTime() < past8WksTime,
    );
    const avgReviewsPerWeek = Number((cur8WkReviews.length / 8).toFixed(1));
    const deltaPct8Weeks: number | null =
      prev8WkReviews.length > 0
        ? Math.round(((cur8WkReviews.length - prev8WkReviews.length) / prev8WkReviews.length) * 100)
        : cur8WkReviews.length > 0
          ? 100
          : null;

    const indLower = (effectiveCategory || '').toLowerCase();
    const industryAvg =
      indLower.includes('food') || indLower.includes('restaurant') || indLower.includes('cafe') ? 14 :
      indLower.includes('supermarket') || indLower.includes('grocery') || indLower.includes('retail') || indLower.includes('market') ? 12 :
      indLower.includes('salon') || indLower.includes('spa') || indLower.includes('clinic') ? 10 :
      indLower.includes('resort') || indLower.includes('farm') || indLower.includes('pool') ? 6 :
      indLower.includes('hardware') || indLower.includes('paint') ? 8 : 12;

    const reviewWeekBuckets = Array.from({ length: 8 }, (_, idx) => {
      const bucketStart = past8WksTime + idx * weekMs;
      const bucketEnd = idx === 7 ? nowMs + 1 : past8WksTime + (idx + 1) * weekMs;
      const count = cur8WkReviews.filter((r) => {
        const ts = r.createdAt!.getTime();
        return ts >= bucketStart && ts < bucketEnd;
      }).length;
      return {
        label: idx === 7 ? 'This Week' : `W${idx + 1}`,
        count,
      };
    });

    const reviewTrends = {
      avgReviewsPerWeek,
      industryAvg,
      weeks: reviewWeekBuckets,
      deltaPct8Weeks,
    };

    const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const nowD = new Date();
    const months6: string[] = [];
    for (let i = 5; i >= 0; i--) {
      const d = new Date(nowD.getFullYear(), nowD.getMonth() - i, 1);
      months6.push(monthNames[d.getMonth()]);
    }

    const sixMonthTrends = perfSixMonthTrends
      ? perfSixMonthTrends
      : {
          months: months6,
          views: [0, 0, 0, 0, 0, curProfileViews],
          calls: [0, 0, 0, 0, 0, curCalls],
          directions: [0, 0, 0, 0, 0, curDirections],
        };

    // Stored competitors from Google Places (no synthetic competitor rows)
    const dbCompetitors = await (db as any).competitor?.findMany?.({
      where: { tenantId: user.tenantId },
      orderBy: [{ distanceKm: 'asc' }, { rating: 'desc' }],
      take: 8,
    }).catch(() => []) ?? [];

    const trackedSelfRanks = trackedKeywords
      .map((k: any) => k?.mapsRank)
      .filter((v: unknown): v is number => typeof v === 'number' && v > 0 && v <= 60);
    const batchSelfRanks: number[] =
      Array.isArray(parsedReportSettings?.measuredRankScans) && parsedReportSettings.measuredRankScans.length > 0
        ? (
            parsedReportSettings.measuredRankScans[parsedReportSettings.measuredRankScans.length - 1]?.keywords || []
          )
            .map((k: any) => k?.rank)
            .filter((v: unknown): v is number => typeof v === 'number' && v > 0 && v <= 60)
        : [];
    const selfMeasuredRank: number | null =
      typeof latestDbGridScan?.avgRank === 'number' && latestDbGridScan.avgRank > 0 && latestDbGridScan.avgRank <= 60
        ? Number(latestDbGridScan.avgRank.toFixed(1))
        : typeof parsedReportSettings?.competitorSpyCache?.selfMapsRank === 'number' &&
            parsedReportSettings.competitorSpyCache.selfMapsRank > 0 &&
            parsedReportSettings.competitorSpyCache.selfMapsRank <= 60
          ? parsedReportSettings.competitorSpyCache.selfMapsRank
          : trackedSelfRanks.length > 0
            ? Number((trackedSelfRanks.reduce((a: number, b: number) => a + b, 0) / trackedSelfRanks.length).toFixed(1))
            : batchSelfRanks.length > 0
              ? Number((batchSelfRanks.reduce((a: number, b: number) => a + b, 0) / batchSelfRanks.length).toFixed(1))
              : null;

    const cachedByKey =
      parsedReportSettings?.competitorSpyCache?.byKey && typeof parsedReportSettings.competitorSpyCache.byKey === 'object'
        ? parsedReportSettings.competitorSpyCache.byKey
        : {};

    const selfCompetitor = {
      id: 'self',
      name: businessName,
      rating: totalReviews > 0 ? avgRating : null,
      reviewCount: totalReviews,
      distanceKm: 0,
      mapsRank: selfMeasuredRank,
      isSelf: true,
    };

    let competitorsList: Array<{
      id: string;
      name: string;
      rating: number | null;
      reviewCount: number;
      distanceKm: number;
      rank: number;
      mapsRank: number | null;
      isSelf: boolean;
    }> = [];

    if (dbCompetitors.length > 0) {
      const combinedComps = [
        selfCompetitor,
        ...dbCompetitors
          .filter((c) => !c.name.toLowerCase().includes(businessName.toLowerCase()))
          .map((c) => {
            const spy = cachedByKey[(c.placeId || c.name).toLowerCase()] || {};
            return {
              id: c.id,
              name: c.name,
              rating: c.rating ?? null,
              reviewCount: c.reviewCount || 0,
              distanceKm: c.distanceKm || 1.0,
              mapsRank: typeof spy?.mapsRank === 'number' && spy.mapsRank > 0 ? spy.mapsRank : null,
              isSelf: false,
            };
          }),
      ];
      combinedComps.sort((a, b) => {
        const ra = typeof a.mapsRank === 'number' && a.mapsRank > 0 ? a.mapsRank : Number.POSITIVE_INFINITY;
        const rb = typeof b.mapsRank === 'number' && b.mapsRank > 0 ? b.mapsRank : Number.POSITIVE_INFINITY;
        if (ra !== rb) return ra - rb;
        const scoreA = (a.rating || 0) * Math.log10(Math.max(1, (a.reviewCount || 0) + 1));
        const scoreB = (b.rating || 0) * Math.log10(Math.max(1, (b.reviewCount || 0) + 1));
        if (scoreB !== scoreA) return scoreB - scoreA;
        return (b.reviewCount || 0) - (a.reviewCount || 0);
      });
      competitorsList = combinedComps.map((item, idx) => ({
        ...item,
        rank:
          typeof item.mapsRank === 'number' && item.mapsRank > 0
            ? Number(item.mapsRank.toFixed(1))
            : idx + 1,
      }));
    }

    // Build unified ranked keywords (up to 10) prioritizing Geo-Grid scans first so Reports match Geo-Grid & Mobile
    const keywordMap = new Map<string, { keyword: string; rank: number | null; rankChange: number | null }>();

    for (const gs of dbGridScans) {
      const key = String(gs?.keyword || '').trim().toLowerCase();
      if (!key || keywordMap.has(key)) continue;
      const earlier = dbGridScans.find(
        (other: any) =>
          other.id !== gs.id &&
          String(other.keyword || '').trim().toLowerCase() === key &&
          typeof other.avgRank === 'number' &&
          other.avgRank > 0 &&
          other.avgRank <= 60,
      );
      const curr =
        typeof gs?.avgRank === 'number' && gs.avgRank > 0 && gs.avgRank <= 60
          ? Number(gs.avgRank.toFixed(1))
          : null;
      const delta =
        curr != null && typeof earlier?.avgRank === 'number' && earlier.avgRank > 0 && earlier.avgRank <= 60
          ? Number((earlier.avgRank - curr).toFixed(1))
          : null;
      keywordMap.set(key, {
        keyword: gs.keyword,
        rank: curr,
        rankChange: delta,
      });
    }

    const storedRankScans: RankScan[] = Array.isArray(parsedReportSettings?.measuredRankScans)
      ? parsedReportSettings.measuredRankScans
      : [];
    const scanSummary = rankingSummary(storedRankScans);
    const priorScans = storedRankScans.slice(0, -1).reverse();
    for (const k of scanSummary.keywords) {
      if (!k?.keyword) continue;
      const key = k.keyword.trim().toLowerCase();
      if (keywordMap.has(key)) continue;
      const curr =
        typeof k.currentRank === 'number' && k.currentRank > 0 && k.currentRank <= 60
          ? Number(k.currentRank.toFixed(1))
          : null;
      let prevRank: number | null = null;
      for (const ps of priorScans) {
        const match = ps?.keywords?.find((pk) => pk.keyword?.toLowerCase() === key);
        if (typeof match?.rank === 'number' && match.rank > 0 && match.rank <= 60) {
          prevRank = match.rank;
          break;
        }
      }
      const delta =
        curr != null && prevRank != null
          ? Number((prevRank - curr).toFixed(1))
          : null;
      keywordMap.set(key, {
        keyword: k.keyword,
        rank: curr,
        rankChange: delta,
      });
    }

    for (const k of trackedKeywords) {
      const key = String(k?.keyword || '').trim().toLowerCase();
      if (!key || keywordMap.has(key)) continue;
      const rawR = typeof k.mapsRank === 'number' && k.mapsRank > 0 && k.mapsRank <= 60 ? k.mapsRank : null;
      keywordMap.set(key, {
        keyword: k.keyword,
        rank: rawR != null ? Number(rawR.toFixed(1)) : null,
        rankChange: null,
      });
    }

    // Fill remaining targeted keyword slots up to 10 from candidateKeywords (unmeasured = null rank)
    if (keywordMap.size < 10 && Array.isArray(candidateKeywords) && candidateKeywords.length > 0) {
      candidateKeywords.forEach((ck) => {
        const key = ck.keyword.trim().toLowerCase();
        if (!keywordMap.has(key) && keywordMap.size < 10) {
          keywordMap.set(key, {
            keyword: ck.keyword,
            rank: typeof (ck as any).rank === 'number' ? Number((ck as any).rank.toFixed(1)) : null,
            rankChange: typeof (ck as any).rankChange === 'number' ? (ck as any).rankChange : null,
          });
        }
      });
    }

    const rankedKeywords = Array.from(keywordMap.values()).slice(0, 10);

    const scannedKeywordStatus: Record<
      string,
      { scanned: boolean; local1kmRank?: number | null; deepCenterRank?: number | null }
    > = {};
    const storedGridScansList: any[] = Array.isArray(parsedReportSettings?.measuredGridScans)
      ? [...parsedReportSettings.measuredGridScans].reverse()
      : [];
    for (const s of storedGridScansList) {
      const key = String(s?.keyword || '').trim().toLowerCase();
      if (!key) continue;
      const prev = scannedKeywordStatus[key];
      scannedKeywordStatus[key] = {
        scanned: true,
        local1kmRank: prev?.local1kmRank ?? s?.local1kmRank ?? null,
        deepCenterRank: prev?.deepCenterRank ?? s?.deepCenterRank ?? null,
      };
    }
    for (const gs of dbGridScans) {
      const key = String(gs?.keyword || '').trim().toLowerCase();
      if (!key) continue;
      if (!scannedKeywordStatus[key]) scannedKeywordStatus[key] = { scanned: true };
      else scannedKeywordStatus[key].scanned = true;
    }
    for (const rs of storedRankScans) {
      for (const item of rs?.keywords || []) {
        const key = String(item?.keyword || '').trim().toLowerCase();
        if (!key) continue;
        if (!scannedKeywordStatus[key]) scannedKeywordStatus[key] = { scanned: true };
        else scannedKeywordStatus[key].scanned = true;
      }
    }
    for (const k of trackedKeywords) {
      const key = String(k?.keyword || '').trim().toLowerCase();
      if (!key) continue;
      if ((k as any)?.lastCheckedAt != null || (typeof k?.mapsRank === 'number' && k.mapsRank > 0)) {
        if (!scannedKeywordStatus[key]) scannedKeywordStatus[key] = { scanned: true };
        else scannedKeywordStatus[key].scanned = true;
      }
    }

    // Enrich actionReport.keywordsUsed with rank & rankChange so Keywords Used and Rank for Targeted Keywords stay unified
    actionReport.keywordsUsed = actionReport.keywordsUsed.map((ku) => {
      const ranked = keywordMap.get(ku.keyword.trim().toLowerCase());
      return {
        ...ku,
        rank: ranked?.rank ?? null,
        rankChange: ranked?.rankChange ?? null,
      };
    });

    const normalizeGridPoints = (rawPoints: unknown, gSize: 3 | 5) => {
      if (!Array.isArray(rawPoints)) return [];
      const mid = Math.floor(gSize / 2);
      return rawPoints.map((p: any) => ({
        ...p,
        isCenter:
          typeof p?.isCenter === 'boolean'
            ? p.isCenter
            : Number(p?.row) === mid && Number(p?.col) === mid,
      }));
    };

    let parsedLatestDbPoints: Array<Record<string, any>> = [];
    if (latestDbGridScan?.pointsJson) {
      try {
        const parsed = JSON.parse(latestDbGridScan.pointsJson);
        if (Array.isArray(parsed)) parsedLatestDbPoints = parsed;
      } catch {}
    }

    const legacyGridScan = Array.isArray(parsedReportSettings?.seoGeoGridScans)
      ? parsedReportSettings.seoGeoGridScans[0]
      : null;

    const dbGridSize: 3 | 5 = latestDbGridScan?.gridSize === 5 ? 5 : 3;
    const legacyGridSize: 3 | 5 = legacyGridScan?.gridSize === 5 ? 5 : 3;

    const geoGrid = latestDbGridScan
      ? {
          keyword: String(latestDbGridScan.keyword || rankedKeywords[0]?.keyword || ''),
          lastUpdated: latestDbGridScan.createdAt
            ? new Date(latestDbGridScan.createdAt).toLocaleDateString('en-US', {
                month: 'short',
                day: 'numeric',
                year: 'numeric',
              })
            : '',
          avgRank: typeof latestDbGridScan.avgRank === 'number' ? Number(latestDbGridScan.avgRank.toFixed(1)) : null,
          top3Pct: typeof latestDbGridScan.top3Pct === 'number' ? Math.round(latestDbGridScan.top3Pct) : 0,
          gridSize: dbGridSize,
          radiusKm: latestDbGridScan.radiusKm ?? undefined,
          centerLat: latestDbGridScan.centerLat ?? undefined,
          centerLng: latestDbGridScan.centerLng ?? undefined,
          points: normalizeGridPoints(parsedLatestDbPoints, dbGridSize),
        }
      : legacyGridScan
        ? {
            keyword: String(legacyGridScan.keyword || rankedKeywords[0]?.keyword || ''),
            lastUpdated: legacyGridScan.date
              ? new Date(legacyGridScan.date).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
              : '',
            avgRank: typeof legacyGridScan.avgRank === 'number' ? legacyGridScan.avgRank : null,
            top3Pct: typeof legacyGridScan.top3Pct === 'number' ? legacyGridScan.top3Pct : 0,
            gridSize: legacyGridSize,
            radiusKm: legacyGridScan.radiusKm ?? undefined,
            centerLat: legacyGridScan.centerLat ?? undefined,
            centerLng: legacyGridScan.centerLng ?? undefined,
            points: normalizeGridPoints(legacyGridScan.points, legacyGridSize),
          }
        : {
            keyword: rankedKeywords[0]?.keyword || (effectiveCategory ? `best ${effectiveCategory.toLowerCase()} near me` : ''),
            lastUpdated: 'Not scanned yet',
            avgRank: null as number | null,
            top3Pct: 0,
            gridSize: 3,
            points: [] as Array<{ row: number; col: number; rank: number | null; isCenter?: boolean }>,
          };

    // ── Printable HTML Route ──
    const format = searchParams.get('format');
    if (format === 'html' || format === 'print') {
      const html = generatePrintableReportHtml({
        businessName,
        businessPhone,
        periodLabel: `${boundaries.curLabel} Performance Summary`,
        comparisonLabel: `(vs ${boundaries.prevLabel})`,
        summary,
        actionReport,
        reputationSummary: { avgRating, totalReviews, responseRate },
        aiExecutiveSummary,
        reviewTrends,
        sixMonthTrends,
        competitors: competitorsList,
        rankedKeywords,
        scannedKeywordStatus,
        geoGrid,
      });
      return new NextResponse(html, {
        headers: { 'Content-Type': 'text/html; charset=utf-8' },
      });
    }

    const reportJsonPayload = {
      businessName,
      businessPhone,
      businessSlug: tenant?.publicSlug || tenant?.slug || tenantId || '',
      storeId,
      appVersion,
      isConnected: Boolean(googleAccount),
      trendsAvailable,
      period: {
        key: periodParam,
        label: `${boundaries.curLabel} Performance Summary`,
        comparisonLabel: `(vs ${boundaries.prevLabel})`,
        currentLabel: boundaries.curLabel,
        previousLabel: boundaries.prevLabel,
      },
      summary,
      actionReport,
      performanceReport: {
        searchImpressions,
        mapsImpressions,
        directionRequests,
        callClicks,
        websiteClicks,
        totalViews: curProfileViews,
      },
      reputationSummary: {
        avgRating,
        totalReviews,
        responseRate,
      },
      reviewTrends,
      sixMonthTrends,
      competitors: competitorsList,
      rankedKeywords,
      scannedKeywordStatus,
      geoGrid,
      aiExecutiveSummary,
      // Legacy backwards-compatibility
      funnel: {
        tier1_interactions: { total: tier1Total },
        tier2_enquiries: { total: tier2Total, conversionFromTier1Percent: convTier1ToTier2 },
        tier3_qualified: { total: tier3Total, conversionFromTier2Percent: convTier2ToTier3 },
        tier4_revenue: {
          wonDeals: wonCount,
          totalRevenue,
          currency,
          conversionFromTier3Percent: convTier3ToTier4,
        },
      },
      monthlyCurves,
    };
    const cacheTtlMs = periodParam === 'last_month' ? 24 * 60 * 60 * 1000 : 2 * 60 * 60 * 1000;
    cache.set(reportCacheKey, reportJsonPayload, cacheTtlMs);
    return NextResponse.json(reportJsonPayload, {
      headers: {
        'Cache-Control': 'private, max-age=600, stale-while-revalidate=3600',
        'X-Cache': 'MISS',
      },
    });
  } catch (error: unknown) {
    console.error('[reports/4-tier] GET failed:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to generate report' },
      { status: 500 },
    );
  }
}

function generatePrintableReportHtml(data: {
  businessName: string;
  businessPhone: string;
  periodLabel: string;
  comparisonLabel: string;
  summary: Record<string, MetricDelta>;
  actionReport: {
    keywordsUsed: Array<{
      keyword: string;
      volume: number;
      usedCount: number;
      rank?: number | null;
      rankChange?: number | null;
    }>;
    seoPostPublished: { target: number; achieved: number; weeks: Array<{ label: string; target: number; achieved: number }> };
    mediaUploaded: { target: number; achieved: number };
    reviewReplies: { target: number; achieved: number };
  };
  reputationSummary: { avgRating: number; totalReviews: number; responseRate: number };
  aiExecutiveSummary: string;
  reviewTrends?: {
    avgReviewsPerWeek: number;
    industryAvg: number;
    weeks: Array<{ label: string; count: number }>;
    deltaPct8Weeks: number | null;
  };
  sixMonthTrends?: {
    months: string[];
    views: number[];
    calls: number[];
    directions: number[];
  };
  competitors?: Array<{
    id: string;
    name: string;
    rating: number | null;
    reviewCount: number | null;
    rank: number;
    isSelf?: boolean;
  }>;
  rankedKeywords?: Array<{
    keyword: string;
    rank: number | null;
    rankChange: number | null;
  }>;
  scannedKeywordStatus?: Record<string, { scanned: boolean; local1kmRank?: number | null; deepCenterRank?: number | null }>;
  geoGrid?: {
    keyword: string;
    lastUpdated: string;
    avgRank: number | null;
    points: Array<{ row: number; col: number; rank: number | null; isCenter?: boolean }>;
  };
}): string {
  const cards = [
    { label: 'Profile Views', ...data.summary.profileViews },
    { label: 'Leads', ...data.summary.leads },
    { label: 'Direction Req.', ...data.summary.directionRequests },
    { label: 'Media Uploaded', ...data.summary.mediaUploaded },
    { label: 'Review Replies', ...data.summary.reviewReplies },
    { label: 'Google Posts', ...data.summary.googlePosts },
    { label: 'Calls', ...data.summary.calls },
    { label: 'Engagement Rate', value: `${data.summary.engagementRate.value}%`, deltaPct: data.summary.engagementRate.deltaPct },
    { label: 'Website Visits', ...data.summary.websiteVisits },
  ];

  const sixMonths = data.sixMonthTrends?.months || ['May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct'];
  const sixViews = data.sixMonthTrends?.views || [0, 0, 0, 0, 0, 0];
  const sixCalls = data.sixMonthTrends?.calls || [0, 0, 0, 0, 0, 0];
  const sixDirs = data.sixMonthTrends?.directions || [0, 0, 0, 0, 0, 0];

  const revTrends = data.reviewTrends || {
    avgReviewsPerWeek: 0.0,
    industryAvg: 12,
    weeks: [
      { label: 'W1', count: 0 },
      { label: 'W2', count: 0 },
      { label: 'W3', count: 0 },
      { label: 'W4', count: 0 },
      { label: 'W5', count: 0 },
      { label: 'W6', count: 0 },
      { label: 'W7', count: 0 },
      { label: 'This Week', count: 0 },
    ],
    deltaPct8Weeks: null,
  };

  const comps = data.competitors || [];
  const kwList = data.rankedKeywords || [];

  const grid = data.geoGrid || {
    keyword: kwList[0]?.keyword || '',
    lastUpdated: 'Not scanned yet',
    avgRank: null,
    points: [],
  };

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <title>${data.businessName} - Growth &amp; Performance Report</title>
  <style>
    @page { size: A4; margin: 12mm; }
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; color: #0F172A; margin: 0; padding: 24px; background: #FFFFFF; font-size: 13px; line-height: 1.5; }
    .header { display: flex; justify-content: space-between; align-items: center; border-bottom: 2px solid #E2E8F0; padding-bottom: 16px; margin-bottom: 20px; }
    .brand-title { font-size: 20px; font-weight: 800; color: #0F172A; }
    .brand-sub { font-size: 11px; color: #64748B; margin-top: 2px; }
    .section-title { font-size: 15px; font-weight: 800; color: #0F172A; margin: 24px 0 10px 0; display: flex; align-items: baseline; gap: 8px; }
    .section-sub { font-size: 12px; color: #64748B; font-weight: 400; }
    .grid-3 { display: grid; grid-template-columns: repeat(3, 1fr); gap: 12px; margin-bottom: 16px; }
    .grid-2 { display: grid; grid-template-columns: repeat(2, 1fr); gap: 12px; margin-bottom: 16px; }
    .card { background: #FFFFFF; border: 1px solid #E2E8F0; border-radius: 12px; padding: 12px 14px; box-shadow: 0 1px 2px rgba(0,0,0,0.04); }
    .card-title { font-size: 11px; font-weight: 600; color: #64748B; }
    .card-val-row { display: flex; align-items: baseline; gap: 8px; margin-top: 4px; }
    .card-val { font-size: 20px; font-weight: 900; color: #0F172A; }
    .delta-badge { font-size: 11px; font-weight: 800; padding: 2px 6px; border-radius: 6px; }
    .delta-up { color: #16A34A; background: #DCFCE7; }
    .delta-down { color: #DC2626; background: #FEE2E2; }
    .delta-zero { color: #64748B; background: #F1F5F9; }
    .summary-box { background: #F0FDF4; border: 1px solid #BBF7D0; border-radius: 12px; padding: 14px 16px; margin-bottom: 20px; }
    .table { width: 100%; border-collapse: collapse; margin-top: 8px; border: 1px solid #E2E8F0; border-radius: 10px; overflow: hidden; }
    .table th { background: #F8FAFC; text-align: left; padding: 10px 14px; font-size: 11px; font-weight: 700; color: #475569; border-bottom: 1px solid #E2E8F0; }
    .table td { padding: 10px 14px; border-bottom: 1px solid #F1F5F9; font-size: 12px; }
    .row-self { background: #FFFBEB !important; font-weight: 700; color: #78350F; }
    .vol-badge { background: #FCE7F3; color: #DB2777; font-weight: 800; font-size: 11px; padding: 2px 8px; border-radius: 6px; display: inline-block; }
    .used-badge { color: #2563EB; font-weight: 800; }
    .geo-matrix { display: grid; grid-template-columns: repeat(5, 48px); gap: 10px; justify-content: center; padding: 16px; background: #F8FAFC; border: 1px solid #CBD5E1; border-radius: 12px; }
    .geo-pin { width: 36px; height: 36px; border-radius: 18px; display: flex; align-items: center; justify-content: center; font-weight: 800; font-size: 13px; color: #FFFFFF; margin: 0 auto; }
    .pin-top { background: #22C55E; border: 2px solid #FFFFFF; }
    .pin-mid { background: #EAB308; border: 2px solid #FFFFFF; }
    .pin-center { background: #F59E0B; border: 3px solid #0F172A; }
    .page-break { page-break-before: always; margin-top: 24px; }
    .footer { margin-top: 36px; text-align: center; font-size: 11px; color: #94A3B8; border-top: 1px solid #E2E8F0; padding-top: 12px; }
    @media print {
      body { padding: 0; }
      .no-print { display: none; }
    }
  </style>
</head>
<body>
  <div class="header">
    <div>
      <div class="brand-title">${data.businessName}</div>
      <div class="brand-sub">${data.businessPhone ? `${data.businessPhone} • ` : ''}BGOS v2.0 Performance Intelligence</div>
    </div>
    <div style="text-align: right;">
      <div style="font-weight: 800; color: #0F172A; font-size: 14px;">Reputation: ${data.reputationSummary.avgRating} ★</div>
      <div style="font-size: 11px; color: #64748B;">${data.reputationSummary.totalReviews} Reviews • ${data.reputationSummary.responseRate}% Replied</div>
    </div>
  </div>

  <div class="summary-box">
    <div style="font-weight: 800; font-size: 12px; color: #166534; margin-bottom: 4px;">🤖 AI Growth Officer Executive Briefing</div>
    <div style="font-size: 12.5px; color: #14532D; line-height: 1.6;">${data.aiExecutiveSummary}</div>
  </div>

  <!-- SECTION 1: GBP PERFORMANCE & 6-MONTH TRENDS -->
  <div class="section-title">
    <span>GBP Performance</span>
    <span class="section-sub">Google Business Profile Telemetry</span>
  </div>

  <div class="grid-3">
    <div class="card">
      <div class="card-title">Views</div>
      <div class="card-val">${(data.summary.profileViews?.value || 0).toLocaleString()}</div>
    </div>
    <div class="card">
      <div class="card-title">Calls</div>
      <div class="card-val">${(data.summary.calls?.value || 0).toLocaleString()}</div>
    </div>
    <div class="card">
      <div class="card-title">Directions</div>
      <div class="card-val">${(data.summary.directionRequests?.value || 0).toLocaleString()}</div>
    </div>
  </div>

  <!-- 6-Month Trends Breakdown Table -->
  <div class="card" style="margin-bottom: 16px;">
    <div style="font-weight: 700; font-size: 12px; margin-bottom: 8px; color: #0F172A;">Last 6 Months Trends</div>
    <table class="table" style="margin: 0;">
      <thead>
        <tr>
          <th>Metric</th>
          ${sixMonths.map((m) => `<th style="text-align: center;">${m}</th>`).join('')}
        </tr>
      </thead>
      <tbody>
        <tr>
          <td style="font-weight: 600;">Views</td>
          ${sixViews.map((v) => `<td style="text-align: center;">${v.toLocaleString()}</td>`).join('')}
        </tr>
        <tr>
          <td style="font-weight: 600;">Calls</td>
          ${sixCalls.map((c) => `<td style="text-align: center;">${c.toLocaleString()}</td>`).join('')}
        </tr>
        <tr>
          <td style="font-weight: 600;">Directions</td>
          ${sixDirs.map((d) => `<td style="text-align: center;">${d.toLocaleString()}</td>`).join('')}
        </tr>
      </tbody>
    </table>
  </div>

  <div class="grid-2">
    <div class="card">
      <div class="card-title">Rating</div>
      <div class="card-val-row">
        <span class="card-val">${data.reputationSummary.avgRating > 0 ? `${data.reputationSummary.avgRating.toFixed(1)} ★` : '—'}</span>
        ${revTrends.deltaPct8Weeks == null
          ? `<span class="delta-badge" style="background:#F1F5F9;color:#64748B;">No prior 8-wk baseline</span>`
          : revTrends.deltaPct8Weeks > 0
            ? `<span class="delta-badge delta-up">▲ ${revTrends.deltaPct8Weeks}% last 8 wks</span>`
            : revTrends.deltaPct8Weeks < 0
              ? `<span class="delta-badge delta-down">▼ ${Math.abs(revTrends.deltaPct8Weeks)}% last 8 wks</span>`
              : `<span class="delta-badge" style="background:#F1F5F9;color:#64748B;">0% last 8 wks</span>`}
      </div>
    </div>
    <div class="card">
      <div class="card-title">Reviews</div>
      <div class="card-val-row">
        <span class="card-val">${(data.reputationSummary.totalReviews || 0).toLocaleString()}</span>
        ${revTrends.deltaPct8Weeks == null
          ? `<span class="delta-badge" style="background:#F1F5F9;color:#64748B;">No prior 8-wk baseline</span>`
          : revTrends.deltaPct8Weeks > 0
            ? `<span class="delta-badge delta-up">▲ ${revTrends.deltaPct8Weeks}% last 8 wks</span>`
            : revTrends.deltaPct8Weeks < 0
              ? `<span class="delta-badge delta-down">▼ ${Math.abs(revTrends.deltaPct8Weeks)}% last 8 wks</span>`
              : `<span class="delta-badge" style="background:#F1F5F9;color:#64748B;">0% last 8 wks</span>`}
      </div>
    </div>
  </div>

  <!-- SECTION 2: REVIEW TRENDS - LAST 8 WEEKS -->
  <div class="section-title">
    <span>Review Trends - last 8 weeks</span>
    <span class="section-sub">Velocity: ${revTrends.avgReviewsPerWeek.toFixed(1)} / Week • Industry Avg: ${revTrends.industryAvg}</span>
  </div>

  <table class="table" style="margin-bottom: 16px;">
    <thead>
      <tr>
        ${revTrends.weeks.map((w) => `<th style="text-align: center;">${w.label}</th>`).join('')}
        <th style="text-align: center; background: #FEF3C7; color: #92400E;">Industry Avg</th>
      </tr>
    </thead>
    <tbody>
      <tr>
        ${revTrends.weeks.map((w) => `<td style="text-align: center; font-weight: 700; color: #2563EB;">${w.count}</td>`).join('')}
        <td style="text-align: center; font-weight: 800; background: #FFFBEB; color: #B45309;">${revTrends.industryAvg}</td>
      </tr>
    </tbody>
  </table>

  <!-- SECTION 3: COMPETITORS AHEAD OF YOU -->
  <div class="section-title">
    <span>Competitors Ahead of You</span>
    <span class="section-sub">Local 5 KM Benchmark</span>
  </div>

  <table class="table" style="margin-bottom: 16px;">
    <thead>
      <tr>
        <th>Competitor</th>
        <th style="width: 140px; text-align: center;">Overall Reviews</th>
        <th style="width: 90px; text-align: right;">Rank</th>
      </tr>
    </thead>
    <tbody>
      ${comps.length === 0
        ? `<tr><td colspan="3" style="text-align: center; color: #64748B; padding: 14px;">No local competitor benchmark recorded yet.</td></tr>`
        : comps.map((c) => {
            const isSelf = c.isSelf;
            const ratingLabel = typeof c.rating === 'number' && c.rating > 0 ? `${c.rating.toFixed(1)} ★` : 'No rating';
            const rankLabel =
              typeof c.rank === 'number' && c.rank > 0 ? c.rank.toFixed(1) : '—';
            return `<tr class="${isSelf ? 'row-self' : ''}">
          <td>
            <div style="font-weight: 700;">${c.name} ${isSelf ? '(Your Business)' : ''}</div>
            <div style="font-size: 11px; color: #64748B;">${ratingLabel}</div>
          </td>
          <td style="text-align: center; font-weight: 800; color: ${isSelf ? '#B45309' : '#059669'};">${c.reviewCount != null ? c.reviewCount : 'N/A'}</td>
          <td style="text-align: right; font-weight: 800; color: ${isSelf ? '#B45309' : '#0F172A'};">${rankLabel}</td>
        </tr>`;
          }).join('')}
    </tbody>
  </table>

  <!-- SECTION 4: RANK FOR TARGETED KEYWORDS -->
  <div class="section-title">
    <span>Rank for Targeted Keywords</span>
    <span class="section-sub">High Intent Local Searches</span>
  </div>

  <table class="table" style="margin-bottom: 16px;">
    <thead>
      <tr>
        <th>Keywords</th>
        <th style="width: 100px; text-align: center;">Rank</th>
        <th style="width: 100px; text-align: right;">(Change)</th>
      </tr>
    </thead>
    <tbody>
      ${kwList.length === 0
        ? `<tr><td colspan="3" style="text-align: center; color: #64748B; padding: 14px;">No keyword rank checks recorded yet.</td></tr>`
        : kwList.map((k, idx) => {
            const deltaVal = typeof k.rankChange === 'number' ? k.rankChange : 0;
            const isNeutral = k.rankChange == null || deltaVal === 0;
            const isDown = deltaVal < 0;
            const changeHtml = isNeutral
              ? '<span style="background:#F1F5F9;padding:2px 8px;border-radius:4px;font-weight:700;color:#64748B;">~</span>'
              : `<span class="delta-badge ${isDown ? 'delta-down' : 'delta-up'}">${isDown ? '▼' : '▲'} ${Math.abs(deltaVal).toFixed(1)}</span>`;
            const statusMeta = data.scannedKeywordStatus?.[k.keyword.trim().toLowerCase()];
            const deepRank = statusMeta?.deepCenterRank ?? null;
            const rankStr =
              typeof k.rank === 'number' && k.rank > 0 && k.rank <= 60
                ? `#${k.rank.toFixed(1)}`
                : typeof deepRank === 'number' && deepRank > 0
                  ? `#${deepRank}`
                  : statusMeta?.scanned
                    ? '60+'
                    : '—';
            return `<tr>
          <td style="font-weight: 600;">${idx + 1} ${k.keyword}</td>
          <td style="text-align: center; font-weight: 800;">${rankStr}</td>
          <td style="text-align: right;">${changeHtml}</td>
        </tr>`;
          }).join('')}
    </tbody>
  </table>

  <!-- SECTION 5: RANK BY LOCATION (5X5 GEO-GRID) -->
  <div class="section-title">
    <span>Rank by Location</span>
    <span class="section-sub">Keyword: ${grid.keyword || 'Not scanned yet'} • Last updated on ${grid.lastUpdated || 'N/A'}</span>
  </div>

  <div class="card" style="padding: 16px; margin-bottom: 24px;">
    ${(!grid.points || grid.points.length === 0)
      ? `<div style="text-align: center; padding: 18px; color: #64748B; font-size: 12px;">No Geo-Grid scan recorded yet for this location.</div>`
      : (() => {
          const gSize =
            (grid as any).gridSize === 5 ||
            grid.points.length >= 25 ||
            grid.points.some((p: any) => Number(p?.row) >= 3 || Number(p?.col) >= 3)
              ? 5
              : 3;
          const centerRC = Math.floor(gSize / 2);
          const rowsArr = Array.from({ length: gSize }, (_, idx) => idx);
          return `<div style="font-size: 11px; font-weight: 700; color: #475569; margin-bottom: 10px;">${gSize}×${gSize} GPS Local Grid Scan (Center Node = Your Location)</div>
    <div class="geo-matrix" style="grid-template-columns: repeat(${gSize}, minmax(0, 1fr));">
      ${rowsArr.map((row) =>
        rowsArr.map((col) => {
          const pt = grid.points?.find((p) => p.row === row && p.col === col);
          const isCenter = pt?.isCenter || (row === centerRC && col === centerRC);
          const rankVal = typeof pt?.rank === 'number' && pt.rank > 0 ? pt.rank : null;
          if (isCenter) {
            return `<div class="geo-pin pin-center" title="Your Location">${rankVal ?? '—'}</div>`;
          }
          if (rankVal === null) {
            return `<div class="geo-pin pin-mid">—</div>`;
          }
          return `<div class="geo-pin ${rankVal <= 3 ? 'pin-top' : 'pin-mid'}">${rankVal}</div>`;
        }).join('')
      ).join('')}
    </div>`;
        })()}
  </div>

  <!-- SECTION 6: SEO POST PUBLISHED -->
  <div class="section-title" style="margin-top: 8px;">
    <span>SEO Post Published</span>
    <span class="section-sub">Target: ${data.actionReport.seoPostPublished.target} • Achieved: ${data.actionReport.seoPostPublished.achieved}</span>
  </div>
  <table class="table">
    <thead>
      <tr>
        <th>Week</th>
        <th>Target</th>
        <th>Achieved</th>
        <th>Status</th>
      </tr>
    </thead>
    <tbody>
      ${data.actionReport.seoPostPublished.weeks.map((w) => `<tr>
        <td style="font-weight: 700;">${w.label}</td>
        <td>${w.target}</td>
        <td style="font-weight: 800; color: #2563EB;">${w.achieved}</td>
        <td>${w.achieved >= w.target ? '<span style="color:#16A34A;font-weight:700;">✓ Reached</span>' : '<span style="color:#D97706;font-weight:600;">In Progress</span>'}</td>
      </tr>`).join('')}
    </tbody>
  </table>

  <div class="footer">
    Generated automatically by BGOS 2.0 Business Growth Operating System • Verified Multi-Tenant Isolation
  </div>
</body>
</html>`;
}
