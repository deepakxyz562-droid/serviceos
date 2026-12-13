/**
 * BGOS Daily Post & Promotional Push Notification Engine
 * ======================================================
 * Sends at most 1 contextual daily post / promotional push notification per day
 * during the tenant's local morning window (09:30–11:30 local time) to entitled
 * BGOS tenants (active 7-day trial or active paid Razorpay/Creem plan) that have
 * not yet created or scheduled a post today and haven't opted out.
 */

import { db } from '@/lib/db';
import { evaluateBgosEntitlement } from '@/lib/bgos-entitlement';
import {
  computeLocalScheduledDate,
  getLocalDateParts,
  resolveTenantLocale,
} from '@/lib/locale-timezone';
import { createNotification, shouldDeliverNotification } from '@/lib/notifications';
import { sendWebPushToUser } from '@/lib/web-push-send';

export interface DailyPromoCopy {
  title: string;
  body: string;
  themeKey: string;
  actionUrl?: string;
  actionLabel?: string;
}

/**
 * Safely resolves the display business name for BGOS push/email campaigns,
 * ensuring internal/support placeholder names (e.g. "Fieseros Support", "Support Workspace")
 * are cleaned and GBP active business titles are prioritized.
 */
export function resolveEffectiveBusinessName(
  tenant?: { name?: string | null; settingsJson?: string | null } | null,
  brand?: { businessName?: string | null } | null,
): string {
  if (tenant?.settingsJson) {
    try {
      const parsed = JSON.parse(tenant.settingsJson);
      if (typeof parsed?.activeGbpTitle === 'string' && parsed.activeGbpTitle.trim()) {
        const title = parsed.activeGbpTitle.trim();
        if (!/^(support|test|demo|placeholder)/i.test(title)) {
          return title;
        }
      }
    } catch {}
  }

  const rawCandidate = (brand?.businessName || tenant?.name || '').trim();
  if (!rawCandidate) return 'Your Business';

  // Strip trailing internal artifacts like " Support", " Support Workspace", " Workspace"
  const cleaned = rawCandidate
    .replace(/\s+(support\s+workspace|support|workspace|team)$/i, '')
    .trim();

  // Normalize casing for known platforms like "fieseros" -> "FieserOS"
  if (/^fieseros$/i.test(cleaned)) {
    return 'FieserOS';
  }

  return cleaned || rawCandidate || 'Your Business';
}

export interface DailyPushRunOptions {
  now?: Date;
  dryRun?: boolean;
  ignoreTimeWindow?: boolean;
  tenantIdFilter?: string;
  limit?: number;
}

export interface DailyPushTenantResult {
  tenantId: string;
  businessName: string;
  timeZone: string;
  action: 'sent' | 'would_send' | 'skipped';
  reason?: string;
  recipientsNotified: number;
  pushSentCount: number;
}

export interface DailyPushBatchReport {
  evaluatedAt: string;
  dryRun: boolean;
  ignoreTimeWindow: boolean;
  tenantsEvaluated: number;
  sentTenants: number;
  wouldSendTenants: number;
  skippedTenants: number;
  notificationsCreated: number;
  pushesDelivered: number;
  results: DailyPushTenantResult[];
}

const DAILY_ACTION_URL = '/app?product=bgos&view=socialMedia&socialTab=ai-content';

export function buildDailyPromoPushCopy(params: {
  businessName: string;
  industry?: string | null;
  now?: Date;
  localMonth?: number;
  localDay?: number;
  localHour?: number;
  localDayOfWeek?: number;
  unrepliedReviewsCount?: number;
  daysSinceLastPhoto?: number;
  daysSinceLastPost?: number;
}): DailyPromoCopy {
  const biz = (params.businessName || 'your business').trim();
  const ind = (params.industry || '').trim();
  const indSnippet = ind ? `${ind.toLowerCase()} ` : '';

  // 1. Critical Urgency: Unreplied Google Reviews
  if ((params.unrepliedReviewsCount ?? 0) > 0) {
    const count = params.unrepliedReviewsCount!;
    const reviewWord = count === 1 ? 'review' : 'reviews';
    return {
      themeKey: 'unreplied_review',
      title: `⭐ ${count} Google ${reviewWord} waiting for reply`,
      body: `Replying quickly signals high responsiveness to Google and boosts ${biz}'s Maps rank. Tap to 1-tap AI reply.`,
      actionUrl: '/app?product=bgos&view=reviews',
      actionLabel: 'Reply to Review',
    };
  }

  // 2. High Priority: Photo Freshness decay (> 5 days without photo upload)
  if ((params.daysSinceLastPhoto ?? 0) >= 5) {
    return {
      themeKey: 'fresh_photo',
      title: `📸 Keep ${biz} visible on Google Maps`,
      body: `Businesses with weekly photos receive 42% more direction requests. Upload a fresh photo for ${biz} today!`,
      actionUrl: '/app?product=bgos&view=photos',
      actionLabel: 'Upload Photo',
    };
  }

  // 3. High Priority: Expired Google Post (> 5 days without a post)
  if ((params.daysSinceLastPost ?? 0) >= 5) {
    return {
      themeKey: 'post_update',
      title: `✍️ Keep ${biz} on top of Google Search`,
      body: `Your Google update is expiring. Publish a fresh AI post with local keywords today to stay ahead of nearby competitors.`,
      actionUrl: '/app?product=bgos&view=socialMedia&socialTab=ai-content',
      actionLabel: 'Create Post',
    };
  }

  // 4. Afternoon Review Generation Window (4:00 PM – 7:30 PM local time)
  if (typeof params.localHour === 'number' && params.localHour >= 16 && params.localHour <= 19) {
    return {
      themeKey: 'afternoon_review_rush',
      title: `💬 Served customers today at ${biz}?`,
      body: `Send 2 quick 1-tap WhatsApp review invites before closing to hit your 5★ goal on Google this week.`,
      actionUrl: '/app?product=bgos&view=reviews',
      actionLabel: 'Ask Review',
    };
  }

  // 5. Weekend / Monday Morning Local Visibility Radar
  if (typeof params.localDayOfWeek === 'number' && (params.localDayOfWeek === 0 || params.localDayOfWeek === 1)) {
    return {
      themeKey: 'weekly_radar',
      title: `📈 Local visibility report for ${biz}`,
      body: `Check how many nearby customers searched and viewed your business on Google Maps this week.`,
      actionUrl: '/app?product=bgos&view=growthReport',
      actionLabel: 'View Radar',
    };
  }

  const refDate = params.now ?? new Date();
  const daySeed =
    typeof params.localDay === 'number' && typeof params.localMonth === 'number'
      ? params.localMonth * 31 + params.localDay
      : Math.floor(refDate.getTime() / (24 * 60 * 60 * 1000));

  const templates: DailyPromoCopy[] = [
    {
      themeKey: 'monday_boost',
      title: `Post today's update for ${biz}`,
      body: `Share a quick Google post or seasonal promo today to attract more nearby customers to ${biz}.`,
      actionUrl: '/app?product=bgos&view=socialMedia&socialTab=ai-content',
      actionLabel: 'Create Post',
    },
    {
      themeKey: 'fresh_photo',
      title: `Keep ${biz} visible on Google Maps`,
      body: `Uploading a fresh ${indSnippet}photo or short video today helps your Google profile win more calls & direction clicks.`,
      actionUrl: '/app?product=bgos&view=photos',
      actionLabel: 'Upload Photo',
    },
    {
      themeKey: 'midweek_offer',
      title: `Launch a quick mid-week offer`,
      body: `Turn a 10% deal or featured service for ${biz} into an AI poster in seconds and publish straight to Google.`,
      actionUrl: '/app?product=bgos&view=socialMedia&socialTab=ai-content',
      actionLabel: 'Create Post',
    },
    {
      themeKey: 'trust_story',
      title: `Share what sets ${biz} apart`,
      body: `Publish a helpful ${indSnippet}tip or customer highlight today so locals choose ${biz} first.`,
      actionUrl: '/app?product=bgos&view=socialMedia&socialTab=ai-content',
      actionLabel: 'Create Post',
    },
    {
      themeKey: 'weekend_special',
      title: `Promote your weekend availability`,
      body: `Post a crisp weekend promo or booking reminder for ${biz} before peak local searches kick in.`,
      actionUrl: '/app?product=bgos&view=socialMedia&socialTab=ai-content',
      actionLabel: 'Create Post',
    },
    {
      themeKey: 'ai_poster_idea',
      title: `Ready-to-post idea for ${biz}`,
      body: `Open AI Studio to generate a branded poster and caption for ${biz} in one tap.`,
      actionUrl: '/app?product=bgos&view=socialMedia&socialTab=ai-content',
      actionLabel: 'Create Post',
    },
    {
      themeKey: 'weekly_plan',
      title: `Stay active on Google this week`,
      body: `Schedule a couple of posts for ${biz} today so your profile stays active all week automatically.`,
      actionUrl: '/app?product=bgos&view=socialMedia&socialTab=ai-content',
      actionLabel: 'Create Post',
    },
  ];

  const idx = ((daySeed % templates.length) + templates.length) % templates.length;
  return templates[idx];
}

export function computeLocalDayBoundsUtc(
  now: Date,
  timeZone: string,
): { dayStartUtc: Date; dayEndUtc: Date } {
  const dayStartUtc = computeLocalScheduledDate({
    dayOffset: 0,
    hour: 0,
    minute: 0,
    timeZone,
    now,
  });
  const dayEndUtc = computeLocalScheduledDate({
    dayOffset: 1,
    hour: 0,
    minute: 0,
    timeZone,
    now,
  });
  return { dayStartUtc, dayEndUtc };
}

function isWithinLocalWindow(dateVal: Date | string | null | undefined, startMs: number, endMs: number): boolean {
  if (!dateVal) return false;
  const ms = dateVal instanceof Date ? dateVal.getTime() : Date.parse(String(dateVal));
  return Number.isFinite(ms) && ms >= startMs && ms < endMs;
}

function parseTypePrefs(raw: string | null | undefined): Record<string, unknown> {
  if (!raw || typeof raw !== 'string') return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

async function discoverBgosTenantWorkspaces(
  tenantIdFilter?: string,
  limit = 200,
): Promise<{ tenantIds: string[]; workspaceIdsByTenant: Map<string, string[]> }> {
  const workspaceIdsByTenant = new Map<string, string[]>();

  if (tenantIdFilter) {
    if (typeof (db as any).productWorkspace?.findMany === 'function') {
      const pws = await (db as any).productWorkspace
        .findMany({
          where: { tenantId: tenantIdFilter, product: 'bgos' },
          select: { workspaceId: true },
        })
        .catch(() => []);
      workspaceIdsByTenant.set(
        tenantIdFilter,
        Array.isArray(pws) ? pws.map((p: any) => p.workspaceId).filter(Boolean) : [],
      );
    }
    return { tenantIds: [tenantIdFilter], workspaceIdsByTenant };
  }

  const hasWorkspace = typeof (db as any).workspace?.findMany === 'function';
  const hasProdWs = typeof (db as any).productWorkspace?.findMany === 'function';

  if (hasWorkspace || hasProdWs) {
    const tenantIdSet = new Set<string>();
    const [wss, pws, bgosTenants] = await Promise.all([
      hasWorkspace
        ? (db as any).workspace
            .findMany({ where: { productType: 'bgos' }, select: { id: true, tenantId: true } })
            .catch(() => [])
        : Promise.resolve([]),
      hasProdWs
        ? (db as any).productWorkspace
            .findMany({ where: { product: 'bgos' }, select: { workspaceId: true, tenantId: true } })
            .catch(() => [])
        : Promise.resolve([]),
      typeof (db as any).tenant?.findMany === 'function'
        ? (db as any).tenant
            .findMany({
              where: {
                suspendedAt: null,
                OR: [
                  { signupMode: 'bgos' },
                  { plan: { startsWith: 'bgos' } },
                  { socialAccounts: { some: { platform: 'googlebusiness', isActive: true } } },
                ],
              },
              select: { id: true },
              take: Math.max(1, limit),
            })
            .catch(() => [])
        : Promise.resolve([]),
    ]);

    for (const bt of Array.isArray(bgosTenants) ? bgosTenants : []) {
      if (bt?.id) tenantIdSet.add(bt.id);
    }

    for (const w of Array.isArray(wss) ? wss : []) {
      if (!w?.tenantId) continue;
      tenantIdSet.add(w.tenantId);
      const list = workspaceIdsByTenant.get(w.tenantId) || [];
      if (w.id && !list.includes(w.id)) list.push(w.id);
      workspaceIdsByTenant.set(w.tenantId, list);
    }

    const orphanWsIds: string[] = [];
    for (const pw of Array.isArray(pws) ? pws : []) {
      if (pw?.tenantId) {
        tenantIdSet.add(pw.tenantId);
        const list = workspaceIdsByTenant.get(pw.tenantId) || [];
        if (pw.workspaceId && !list.includes(pw.workspaceId)) list.push(pw.workspaceId);
        workspaceIdsByTenant.set(pw.tenantId, list);
      } else if (pw?.workspaceId) {
        orphanWsIds.push(pw.workspaceId);
      }
    }

    if (orphanWsIds.length > 0 && hasWorkspace) {
      const resolvedWs = await (db as any).workspace
        .findMany({ where: { id: { in: orphanWsIds } }, select: { id: true, tenantId: true } })
        .catch(() => []);
      for (const w of Array.isArray(resolvedWs) ? resolvedWs : []) {
        if (!w?.tenantId) continue;
        tenantIdSet.add(w.tenantId);
        const list = workspaceIdsByTenant.get(w.tenantId) || [];
        if (w.id && !list.includes(w.id)) list.push(w.id);
        workspaceIdsByTenant.set(w.tenantId, list);
      }
    }

    return {
      tenantIds: Array.from(tenantIdSet).slice(0, Math.max(1, limit)),
      workspaceIdsByTenant,
    };
  }

  // Fallback for minimal mock DB environments without workspace/productWorkspace tables
  if (typeof (db as any).tenant?.findMany === 'function') {
    const tenants = await (db as any).tenant
      .findMany({
        where: { suspendedAt: null },
        select: { id: true },
        take: Math.max(1, limit),
      })
      .catch(() => []);
    return {
      tenantIds: (Array.isArray(tenants) ? tenants : []).map((t: any) => t.id).filter(Boolean),
      workspaceIdsByTenant,
    };
  }

  return { tenantIds: [], workspaceIdsByTenant };
}

export async function runBgosDailyPushBatch(
  options: DailyPushRunOptions = {},
): Promise<DailyPushBatchReport> {
  const now = options.now ?? new Date();
  const dryRun = Boolean(options.dryRun);
  const ignoreTimeWindow = Boolean(options.ignoreTimeWindow);
  const limit = Math.max(1, Math.min(options.limit ?? 200, 1000));

  const { tenantIds, workspaceIdsByTenant } = await discoverBgosTenantWorkspaces(
    options.tenantIdFilter,
    limit,
  );

  const results: DailyPushTenantResult[] = [];
  let sentTenants = 0;
  let wouldSendTenants = 0;
  let skippedTenants = 0;
  let notificationsCreated = 0;
  let pushesDelivered = 0;

  const lookbackStart = new Date(now.getTime() - 48 * 60 * 60 * 1000);

  for (let idx = 0; idx < tenantIds.length; idx += 50) {
    const chunkIds = tenantIds.slice(idx, idx + 50);
    const chunkWsIds: string[] = [];
    for (const tid of chunkIds) {
      for (const wid of workspaceIdsByTenant.get(tid) || []) {
        chunkWsIds.push(wid);
      }
    }

    const [
      tenants,
      users,
      subscriptions,
      productSubscriptions,
      brandProfiles,
      recentPosts,
      recentReviews,
      recentDailyNotifs,
      prefsRows,
    ] = await Promise.all([
      typeof (db as any).tenant?.findMany === 'function'
        ? (db as any).tenant
            .findMany({
              where: { id: { in: chunkIds } },
              select: {
                id: true,
                name: true,
                country: true,
                settingsJson: true,
                plan: true,
                planStatus: true,
                trialEndsAt: true,
                planEndsAt: true,
                suspendedAt: true,
              },
            })
            .catch(() => [])
        : Promise.resolve([]),
      typeof (db as any).user?.findMany === 'function'
        ? (db as any).user
            .findMany({
              where: { tenantId: { in: chunkIds }, isActive: true, role: { not: 'customer' } },
              select: { id: true, tenantId: true, name: true, role: true, email: true },
            })
            .catch(() => [])
        : Promise.resolve([]),
      typeof (db as any).subscription?.findMany === 'function'
        ? (db as any).subscription
            .findMany({
              where: { tenantId: { in: chunkIds } },
              select: {
                tenantId: true,
                plan: true,
                status: true,
                trialEndsAt: true,
                endDate: true,
                createdAt: true,
              },
              orderBy: { createdAt: 'desc' },
            })
            .catch(() => [])
        : Promise.resolve([]),
      chunkWsIds.length > 0 && typeof (db as any).productSubscription?.findMany === 'function'
        ? (db as any).productSubscription
            .findMany({
              where: { workspaceId: { in: chunkWsIds } },
              select: {
                workspaceId: true,
                plan: true,
                status: true,
                trialEndsAt: true,
                currentPeriodEnd: true,
                billingSource: true,
              },
            })
            .catch(() => [])
        : Promise.resolve([]),
      typeof (db as any).brandProfile?.findMany === 'function'
        ? (db as any).brandProfile
            .findMany({
              where: { tenantId: { in: chunkIds } },
              select: { tenantId: true, businessName: true, industry: true },
            })
            .catch(() => [])
        : Promise.resolve([]),
      typeof (db as any).socialPost?.findMany === 'function'
        ? (db as any).socialPost
            .findMany({
              where: {
                tenantId: { in: chunkIds },
                status: { in: ['scheduled', 'publishing', 'published', 'partial'] },
                OR: [
                  { createdAt: { gte: lookbackStart } },
                  { scheduledAt: { gte: lookbackStart } },
                  { publishedAt: { gte: lookbackStart } },
                ],
              },
              select: {
                id: true,
                tenantId: true,
                status: true,
                createdAt: true,
                scheduledAt: true,
                publishedAt: true,
                mediaUrls: true,
              },
              orderBy: { createdAt: 'desc' },
              take: 500,
            })
            .catch(() => [])
        : Promise.resolve([]),
      typeof (db as any).review?.findMany === 'function'
        ? (db as any).review
            .findMany({
              where: {
                tenantId: { in: chunkIds },
                status: 'published',
              },
              select: {
                id: true,
                tenantId: true,
                rating: true,
                responseJson: true,
                createdAt: true,
              },
              orderBy: { createdAt: 'desc' },
              take: 500,
            })
            .catch(() => [])
        : Promise.resolve([]),
      typeof (db as any).appNotification?.findMany === 'function'
        ? (db as any).appNotification
            .findMany({
              where: {
                tenantId: { in: chunkIds },
                type: 'daily_growth_tips',
                createdAt: { gte: lookbackStart },
              },
              select: { tenantId: true, recipientId: true, createdAt: true },
            })
            .catch(() => [])
        : Promise.resolve([]),
      typeof (db as any).notificationPreference?.findMany === 'function'
        ? (db as any).notificationPreference
            .findMany({
              where: { tenantId: { in: chunkIds } },
              select: {
                tenantId: true,
                userId: true,
                inAppEnabled: true,
                pushEnabled: true,
                typePrefsJson: true,
              },
            })
            .catch(() => [])
        : Promise.resolve([]),
    ]);

    for (const tenant of Array.isArray(tenants) ? tenants : []) {
      const brand = (Array.isArray(brandProfiles) ? brandProfiles : []).find(
        (b: any) => b.tenantId === tenant.id,
      );
      const businessName = resolveEffectiveBusinessName(tenant, brand);
      const locale = resolveTenantLocale({
        tenantCountry: tenant.country,
        settingsJson: tenant.settingsJson,
      });

      if (tenant.suspendedAt) {
        skippedTenants++;
        results.push({
          tenantId: tenant.id,
          businessName,
          timeZone: locale.timeZone,
          action: 'skipped',
          reason: 'tenant_suspended',
          recipientsNotified: 0,
          pushSentCount: 0,
        });
        continue;
      }

      const tenantSub = (Array.isArray(subscriptions) ? subscriptions : []).find(
        (s: any) => s.tenantId === tenant.id,
      );
      const tWsIds = workspaceIdsByTenant.get(tenant.id) || [];
      const tenantProdSub = (Array.isArray(productSubscriptions) ? productSubscriptions : []).find(
        (ps: any) => tWsIds.includes(ps.workspaceId),
      );

      const entitlement = evaluateBgosEntitlement({
        tenant,
        subscription: tenantSub ?? null,
        productSubscription: tenantProdSub ?? null,
        now,
      });

      if (!entitlement.entitled) {
        skippedTenants++;
        results.push({
          tenantId: tenant.id,
          businessName,
          timeZone: locale.timeZone,
          action: 'skipped',
          reason: 'not_entitled',
          recipientsNotified: 0,
          pushSentCount: 0,
        });
        continue;
      }

      const localParts = getLocalDateParts(now, locale.timeZone);
      const localMinutes = localParts.hour * 60 + localParts.minute;
      // Local business morning window: 07:30 (450m) to 12:30 (750m)
      if (!ignoreTimeWindow && (localMinutes < 450 || localMinutes > 750)) {
        skippedTenants++;
        results.push({
          tenantId: tenant.id,
          businessName,
          timeZone: locale.timeZone,
          action: 'skipped',
          reason: 'outside_morning_window',
          recipientsNotified: 0,
          pushSentCount: 0,
        });
        continue;
      }

      const { dayStartUtc, dayEndUtc } = computeLocalDayBoundsUtc(now, locale.timeZone);
      const dayStartMs = dayStartUtc.getTime();
      const dayEndMs = dayEndUtc.getTime();

      const tenantReviews = (Array.isArray(recentReviews) ? recentReviews : []).filter(
        (r: any) => r.tenantId === tenant.id,
      );
      const unrepliedCount = tenantReviews.filter((r: any) => {
        if (!r.responseJson || r.responseJson === '{}') return true;
        try {
          const parsed = JSON.parse(r.responseJson);
          return !parsed.text;
        } catch {
          return true;
        }
      }).length;

      const tenantPosts = (Array.isArray(recentPosts) ? recentPosts : []).filter(
        (p: any) => p.tenantId === tenant.id,
      );
      const hasPublishedPostToday = tenantPosts.some(
        (p: any) =>
          p.status === 'published' &&
          (isWithinLocalWindow(p.publishedAt, dayStartMs, dayEndMs) ||
            isWithinLocalWindow(p.createdAt, dayStartMs, dayEndMs)),
      );

      // If tenant already published a live post today AND has no unreplied reviews, skip to avoid over-notifying
      if (hasPublishedPostToday && unrepliedCount === 0) {
        skippedTenants++;
        results.push({
          tenantId: tenant.id,
          businessName,
          timeZone: locale.timeZone,
          action: 'skipped',
          reason: 'already_posted_today',
          recipientsNotified: 0,
          pushSentCount: 0,
        });
        continue;
      }

      const recipients = (Array.isArray(users) ? users : [])
        .filter((u: any) => u.tenantId === tenant.id && u.role !== 'customer')
        .slice(0, 10);

      if (recipients.length === 0) {
        skippedTenants++;
        results.push({
          tenantId: tenant.id,
          businessName,
          timeZone: locale.timeZone,
          action: 'skipped',
          reason: 'no_active_users',
          recipientsNotified: 0,
          pushSentCount: 0,
        });
        continue;
      }

      const lastPost = tenantPosts[0];
      const lastPostDate = lastPost ? new Date(lastPost.publishedAt || lastPost.createdAt).getTime() : 0;
      const daysSinceLastPost = lastPostDate > 0 ? Math.floor((now.getTime() - lastPostDate) / (24 * 60 * 60 * 1000)) : 999;

      const postsWithPhotos = tenantPosts.filter((p: any) => p.mediaUrls && p.mediaUrls !== '[]' && p.mediaUrls !== '""');
      const lastPhoto = postsWithPhotos[0];
      const lastPhotoDate = lastPhoto ? new Date(lastPhoto.publishedAt || lastPhoto.createdAt).getTime() : 0;
      const daysSinceLastPhoto = lastPhotoDate > 0 ? Math.floor((now.getTime() - lastPhotoDate) / (24 * 60 * 60 * 1000)) : 999;

      const copy = buildDailyPromoPushCopy({
        businessName,
        industry: brand?.industry,
        now,
        localMonth: localParts.month,
        localDay: localParts.day,
        localHour: localParts.hour,
        localDayOfWeek: localParts.dayOfWeek,
        unrepliedReviewsCount: unrepliedCount,
        daysSinceLastPhoto,
        daysSinceLastPost,
      });

      const effectiveActionUrl = copy.actionUrl || DAILY_ACTION_URL;
      const effectiveActionLabel = copy.actionLabel || 'Create Post';
      const mobileDeepLink =
        copy.themeKey === 'unreplied_review' || copy.themeKey === 'afternoon_review_rush'
          ? '/(tabs)/reviews'
          : copy.themeKey === 'fresh_photo'
          ? '/(tabs)/photos'
          : copy.themeKey === 'weekly_radar'
          ? '/growth-report'
          : '/(tabs)/marketing';

      let tenantRecipientsNotified = 0;
      let tenantPushesSent = 0;
      let skipReasonForTenant: string | undefined;
      let emailSentForTenant = false;

      for (const user of recipients) {
        const alreadySentToday = (Array.isArray(recentDailyNotifs) ? recentDailyNotifs : []).some(
          (n: any) =>
            n.tenantId === tenant.id &&
            n.recipientId === user.id &&
            isWithinLocalWindow(n.createdAt, dayStartMs, dayEndMs),
        );
        if (alreadySentToday) {
          skipReasonForTenant = skipReasonForTenant || 'already_sent_today';
          continue;
        }

        const pref = (Array.isArray(prefsRows) ? prefsRows : []).find(
          (pr: any) => pr.userId === user.id && (!pr.tenantId || pr.tenantId === tenant.id),
        );
        if (pref) {
          const typePrefs = parseTypePrefs(pref.typePrefsJson);
          if (typePrefs.daily_growth_tips === false || pref.inAppEnabled === false) {
            skipReasonForTenant = skipReasonForTenant || 'opted_out';
            continue;
          }
        }

        const canDeliver =
          typeof (db as any).notificationPreference?.findFirst === 'function'
            ? await shouldDeliverNotification(user.id, 'daily_growth_tips', 'normal').catch(() => true)
            : true;

        if (!canDeliver) {
          skipReasonForTenant = skipReasonForTenant || 'opted_out';
          continue;
        }

        if (dryRun) {
          tenantRecipientsNotified++;
          continue;
        }

        const created = await createNotification({
          tenantId: tenant.id,
          recipientId: user.id,
          type: 'daily_growth_tips',
          category: 'workflow',
          title: copy.title,
          message: copy.body,
          actionUrl: effectiveActionUrl,
          actionLabel: effectiveActionLabel,
          metadataJson: JSON.stringify({
            themeKey: copy.themeKey,
            url: effectiveActionUrl,
            route: mobileDeepLink,
            actionLabel: effectiveActionLabel,
          }),
        }).catch(() => null);

        if (created) {
          notificationsCreated++;
          tenantRecipientsNotified++;

          // Dispatch the 3-Minute Growth Checklist Email (once per tenant per day)
          // Only pick deliverable, non-suppressed addresses so bounced mailboxes stop getting daily emails.
          if (!emailSentForTenant) {
            try {
              const { sendBgosDailyActionChecklistEmail, isEmailSuppressed } = await import('@/lib/emails/bgos/sender');
              const { isDeliverableEmail } = await import('@/lib/emails/bgos/templates');
              const candidates = [user.email, tenant.email]
                .map((e) => (typeof e === 'string' ? e.trim() : ''))
                .filter((e, idx, arr) => Boolean(e) && arr.indexOf(e) === idx);
              let recipientEmail = '';
              for (const candidate of candidates) {
                if (!isDeliverableEmail(candidate)) continue;
                if (await isEmailSuppressed(candidate, tenant.id)) continue;
                recipientEmail = candidate;
                break;
              }
              if (recipientEmail) {
                let posterImageUrl: string | undefined;
                try {
                  const mediaUrls = JSON.parse(lastPost?.mediaUrls || '[]');
                  if (Array.isArray(mediaUrls) && mediaUrls[0]) posterImageUrl = mediaUrls[0];
                } catch {}

                const emailRes = await sendBgosDailyActionChecklistEmail({
                  to: recipientEmail,
                  businessName,
                  tenantId: tenant.id,
                  unrepliedReviewsCount: unrepliedCount,
                  daysSinceLastPhoto,
                  posterHeadline: copy.title,
                  posterImageUrl,
                  todayTasksCount: 4,
                });
                if (emailRes.sent) {
                  emailSentForTenant = true;
                }
              }
            } catch (emailErr) {
              console.warn('[bgos-daily-push] Checklist email dispatch notice:', emailErr);
            }
          }
        }

        const pushEnabledForUser = pref ? pref.pushEnabled !== false : true;
        if (pushEnabledForUser && typeof (db as any).pushSubscription?.findMany === 'function') {
          const pushRes = await sendWebPushToUser(user.id, tenant.id, {
            title: copy.title,
            body: copy.body,
            url: effectiveActionUrl,
            tag: 'bgos-daily-push',
            data: {
              route: mobileDeepLink,
              mode: 'studio',
              themeKey: copy.themeKey,
            },
          }).catch(() => ({ sent: 0, failed: 0, deactivated: 0, notConfigured: false }));
          tenantPushesSent += pushRes.sent || 0;
          pushesDelivered += pushRes.sent || 0;
        }
      }

      if (tenantRecipientsNotified === 0) {
        skippedTenants++;
        results.push({
          tenantId: tenant.id,
          businessName,
          timeZone: locale.timeZone,
          action: 'skipped',
          reason: skipReasonForTenant || 'already_sent_or_opted_out',
          recipientsNotified: 0,
          pushSentCount: 0,
        });
      } else if (dryRun) {
        wouldSendTenants++;
        results.push({
          tenantId: tenant.id,
          businessName,
          timeZone: locale.timeZone,
          action: 'would_send',
          recipientsNotified: tenantRecipientsNotified,
          pushSentCount: 0,
        });
      } else {
        sentTenants++;
        results.push({
          tenantId: tenant.id,
          businessName,
          timeZone: locale.timeZone,
          action: 'sent',
          recipientsNotified: tenantRecipientsNotified,
          pushSentCount: tenantPushesSent,
        });
      }
    }
  }

  return {
    evaluatedAt: now.toISOString(),
    dryRun,
    ignoreTimeWindow,
    tenantsEvaluated: results.length,
    sentTenants,
    wouldSendTenants,
    skippedTenants,
    notificationsCreated,
    pushesDelivered,
    results,
  };
}

/**
 * Fast fail-safe to evaluate and synthesize today's daily checklist notification
 * on-the-fly when a user opens the mobile app or web notifications inbox.
 */
export async function ensureTodayBgosDailyPushEvaluated(
  tenantId: string,
  userId: string,
  now: Date = new Date(),
): Promise<boolean> {
  if (!tenantId || !userId) return false;
  try {
    const tenant = await (db as any).tenant.findUnique({
      where: { id: tenantId },
      select: {
        id: true,
        country: true,
        settingsJson: true,
        suspendedAt: true,
      },
    });

    if (!tenant || tenant.suspendedAt) return false;

    const locale = resolveTenantLocale({
      tenantCountry: tenant.country,
      settingsJson: tenant.settingsJson,
    });

    const { dayStartUtc } = computeLocalDayBoundsUtc(now, locale.timeZone);

    // Fast check: has this user received daily_growth_tips today?
    const existing = await (db as any).appNotification.findFirst({
      where: {
        tenantId,
        recipientId: userId,
        type: 'daily_growth_tips',
        createdAt: { gte: dayStartUtc },
      },
      select: { id: true },
    });

    if (existing) {
      return false;
    }

    const report = await runBgosDailyPushBatch({
      now,
      dryRun: false,
      ignoreTimeWindow: true,
      tenantIdFilter: tenantId,
      limit: 1,
    });

    return report.notificationsCreated > 0;
  } catch (err) {
    console.warn('[bgos-daily-push] Lazy evaluation error:', err instanceof Error ? err.message : err);
    return false;
  }
}

