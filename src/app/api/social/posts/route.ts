import { NextRequest, NextResponse, after } from 'next/server';
import { createHash } from 'node:crypto';
import { getAuthUser } from '@/lib/auth';
import { requireBgosEntitled } from '@/lib/bgos-entitlement';
import { db } from '@/lib/db';
import { publishPost } from '@/lib/social/publisher';
import { logActivity } from '@/lib/activity-log';
import { validateBrandSafety } from '@/lib/brand-safety-gate';
import type { PublishTarget, SocialPlatform } from '@/lib/social/types';

/**
 * Social Posts API — list + create
 * --------------------------------
 *   GET  /api/social/posts              — list tenant's posts (filters + pagination)
 *   POST /api/social/posts              — create a draft OR schedule OR publish immediately
 *
 * POST behaviour:
 *   - status='draft'      → save as draft (no publish)
 *   - status='scheduled' + scheduledAt in future → save as scheduled (cron picks it up)
 *   - status='scheduled' + scheduledAt in past OR null → save + immediately publish
 *   - status='published'  → save + immediately publish (treated as "publish now")
 *
 * Filters (GET):
 *   ?status=draft|scheduled|publishing|published|partial|failed
 *   ?platform=facebook|instagram|...
 *   ?search=<text>
 *   ?dateFrom=ISO&dateTo=ISO
 *   ?page=1&limit=20
 */

const VALID_PLATFORMS: SocialPlatform[] = [
  'facebook',
  'instagram',
  'googlebusiness',
  'linkedin',
  'pinterest',
  'twitter',
  'threads',
];

function isValidPlatform(p: string): p is SocialPlatform {
  return (VALID_PLATFORMS as string[]).includes(p);
}

function toIsoUtc(val: unknown): string | null {
  if (!val) return null;
  if (val instanceof Date) return val.toISOString();
  if (typeof val === 'string') {
    const s = val.trim();
    if (!s) return null;
    if (/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/.test(s) && !s.endsWith('Z') && !/[+-]\d{2}(:\d{2})?$/.test(s)) {
      return s.replace(' ', 'T') + 'Z';
    }
    return s;
  }
  return null;
}

// ─── GET — list ────────────────────────────────────────────────────────────

export async function GET(request: NextRequest) {
  try {
    const user = await getAuthUser(request);
    if (!user) {
      return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
    }
    const tenantId = user.tenantId;
    if (!tenantId) {
      return NextResponse.json({ error: 'Could not resolve tenant.' }, { status: 400 });
    }

    const { searchParams } = new URL(request.url);
    const status = searchParams.get('status');
    const approval = searchParams.get('approval');
    const platform = searchParams.get('platform');
    const search = searchParams.get('search');
    const dateFrom = searchParams.get('dateFrom');
    const dateTo = searchParams.get('dateTo');
    const page = Math.max(1, parseInt(searchParams.get('page') || '1', 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(searchParams.get('limit') || '20', 10) || 20));

    const where: {
      tenantId: string;
      status?: string | { not: string } | { in: string[] };
      NOT?: any;
      approvalStatus?: string;
      OR?: Array<Record<string, unknown>>;
      createdAt?: { gte?: Date; lte?: Date };
    } = { tenantId };

    const posterDrafts = status === 'draft' && searchParams.get('kind') === 'poster';
    if (posterDrafts) where.NOT = {designJson:{equals:null}};
    if (status === 'published') {
      where.status = { in: ['published', 'partial'] };
    } else if (status) {
      where.status = status;
    } else if (approval === 'pending') {
      // Narrow to un-published candidate statuses so published/failed rows never crowd out pending 30-day plans
      where.status = { in: ['draft', 'scheduled', 'pending', 'pending_approval'] };
    } else {
      // Exclude soft-deleted / cancelled posts by default
      where.status = { not: 'cancelled' };
    }

    // AI-post review workflow (Pending / Approved / Rejected pills).
    // approvalStatus is handled gracefully in-memory and via gbpOfferData fallback
    // to prevent schema mismatch crashes when the column is absent in PostgREST.

    // Platform filter — search the publishTargets JSON for an entry with that platform.
    // If googlebusiness is requested, scope to the active Google Business Profile account
    const profileIdParam = searchParams.get('profileId');
    if (platform === 'googlebusiness') {
      const { prepareGoogleAccount } = await import('@/lib/social/google-account-helper');
      const activeAccount = await prepareGoogleAccount(
        tenantId,
        profileIdParam && profileIdParam !== 'all' ? profileIdParam : undefined,
      );
      if (activeAccount) {
        const conditions: Array<Record<string, unknown>> = [
          { publishTargets: { contains: `"socialAccountId":"${activeAccount.id}"` } },
        ];
        if (activeAccount.accountId) {
          conditions.push({ publishTargets: { contains: `"socialAccountId":"${activeAccount.accountId}"` } });
          conditions.push({ publishTargets: { contains: `"accountId":"${activeAccount.accountId}"` } });
        }
        let gbpCount = 1;
        try {
          gbpCount = await db.socialAccount.count({
            where: { tenantId, platform: 'googlebusiness', isActive: true },
          });
        } catch {}
        // If there's only 1 account connected in the workspace and no specific profile was requested,
        // include generic googlebusiness target posts
        if (gbpCount <= 1 && !profileIdParam) {
          conditions.push({ publishTargets: { contains: '"platform":"googlebusiness"' } });
        }
        where.OR = conditions;
      } else {
        where.OR = [{ publishTargets: { contains: '"platform":"googlebusiness"' } }];
      }
    } else if (platform && isValidPlatform(platform)) {
      where.OR = [{ publishTargets: { contains: `"platform":"${platform}"` } }];
    }

    if (search) {
      where.OR = [
        ...(where.OR || []),
        { content: { contains: search } },
      ];
    }

    if (dateFrom || dateTo) {
      where.createdAt = {};
      if (dateFrom) where.createdAt.gte = new Date(dateFrom);
      if (dateTo) where.createdAt.lte = new Date(dateTo);
    }

    const includeDesign = posterDrafts || searchParams.get('includeDesign') === 'true';
    const includeMetrics = searchParams.get('includeMetrics') === 'true';
    const approvalWindowTake = Math.min(100, Math.max(limit * 2, limit));

    const [posts, totalCount] = await Promise.all([
      db.socialPost.findMany({
        where,
        orderBy: posterDrafts
          ? { updatedAt: 'desc' }
          : status === 'scheduled'
            ? { scheduledAt: 'asc' }
            : status === 'published'
              ? { publishedAt: 'desc' }
              : { createdAt: 'desc' },
        skip: approval && approval !== 'any' ? 0 : (page - 1) * limit,
        take: approval && approval !== 'any' ? approvalWindowTake : limit,
        select: {
          id: true,
          status: true,
          approvalStatus: true,
          content: true,
          mediaUrls: true,
          ...(includeDesign ? { designJson: true } : {}),
          linkUrl: true,
          publishTargets: true,
          scheduledAt: true,
          publishedAt: true,
          failureReason: true,
          gbpPostType: true,
          gbpOfferData: true,
          pinterestBoard: true,
          createdById: true,
          createdAt: true,
          updatedAt: true,
          ...(includeMetrics ? { _count: { select: { metrics: true } } } : {}),
        },
      }),
      db.socialPost.count({ where }),
    ]);

    // Resolve optional fallback GBP profile URL for published posts missing target permalink
    let fallbackGbpUrl: string | null = null;
    try {
      const needsFallback = posts.some((p) => p.status === 'published' || p.status === 'partial');
      if (needsFallback) {
        if (typeof (db as any).socialAccount?.findFirst === 'function') {
          const gbpAcc = await db.socialAccount.findFirst({
            where: { tenantId, platform: 'googlebusiness', isActive: true },
            select: { metadata: true },
          });
          const gbpMeta = safeJsonObject(gbpAcc?.metadata ?? null);
          if (typeof gbpMeta?.mapsUri === 'string' && gbpMeta.mapsUri.trim()) {
            fallbackGbpUrl = gbpMeta.mapsUri.trim();
          } else if (typeof gbpMeta?.placeId === 'string' && gbpMeta.placeId.trim()) {
            fallbackGbpUrl = `https://www.google.com/maps/place/?q=place_id:${encodeURIComponent(gbpMeta.placeId.trim())}`;
          }
        }
        if (!fallbackGbpUrl && typeof (db as any).tenant?.findUnique === 'function') {
          const tRow = await db.tenant.findUnique({
            where: { id: tenantId },
            select: { googleBusinessProfileUrl: true, googlePlaceId: true },
          });
          if (tRow?.googleBusinessProfileUrl) fallbackGbpUrl = tRow.googleBusinessProfileUrl;
          else if (tRow?.googlePlaceId) {
            fallbackGbpUrl = `https://www.google.com/maps/place/?q=place_id:${encodeURIComponent(tRow.googlePlaceId)}`;
          }
        }
      }
    } catch {}

    // Parse JSON fields and resolve approvalStatus for client convenience.
    let data = posts.map((p) => {
      const offerData = safeJsonObject(p.gbpOfferData);
      let resolvedApproval =
        (p as Record<string, unknown>).approvalStatus ||
        (offerData?.approvalStatus as string | null) ||
        null;
      if (!resolvedApproval && p.status === 'draft') {
        resolvedApproval = 'pending';
      }
      const parsedTargets = safeJsonArray(p.publishTargets);
      const { permalink, googleUrl } = resolvePostLinks(parsedTargets, p.status, fallbackGbpUrl);
      return {
        ...p,
        scheduledAt: toIsoUtc(p.scheduledAt),
        publishedAt: toIsoUtc(p.publishedAt),
        createdAt: toIsoUtc(p.createdAt),
        updatedAt: toIsoUtc(p.updatedAt),
        approvalStatus: resolvedApproval,
        mediaUrls: safeJsonArray(p.mediaUrls),
        publishTargets: parsedTargets,
        permalink,
        googleUrl,
      };
    });

    let total = totalCount;
    if (approval && approval !== 'any') {
      data = data.filter((p) => p.approvalStatus === approval);
      total = data.length;
      data = data.slice((page - 1) * limit, page * limit);
    }

    return NextResponse.json({
      data,
      posts: data,
      pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
    });
  } catch (error) {
    console.error('[api/social/posts] GET error:', error);
    return NextResponse.json({ error: 'Failed to load posts' }, { status: 500 });
  }
}

function safeJsonArray(raw: string | null): unknown[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function safeJsonObject(raw: string | null | unknown): Record<string, unknown> | null {
  if (!raw) return null;
  if (typeof raw === 'object' && !Array.isArray(raw)) return raw as Record<string, unknown>;
  try {
    const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function resolvePostLinks(
  targets: unknown[],
  status: string,
  fallbackGbpUrl: string | null,
): { permalink: string | null; googleUrl: string | null } {
  let gbpPermalink: string | null = null;
  let anyPermalink: string | null = null;
  let targetsGbp = false;
  for (const item of targets) {
    if (!item || typeof item !== 'object') continue;
    const t = item as Record<string, unknown>;
    if (t.platform === 'googlebusiness') targetsGbp = true;
    const link = typeof t.permalink === 'string' && t.permalink.trim() ? t.permalink.trim() : null;
    if (!link) continue;
    if (t.platform === 'googlebusiness' && !gbpPermalink) gbpPermalink = link;
    else if (!anyPermalink) anyPermalink = link;
  }
  const permalink = gbpPermalink || anyPermalink;
  const isPublished = status === 'published' || status === 'partial';
  const googleUrl =
    gbpPermalink ||
    (isPublished && targetsGbp ? fallbackGbpUrl : null) ||
    (permalink && permalink.includes('google.') ? permalink : null);
  return { permalink, googleUrl };
}

// ─── POST — create ─────────────────────────────────────────────────────────

interface CreatePostBody {
  draftId?: string;
  expectedUpdatedAt?: string;
  design?: unknown;
  isPoster?: boolean;
  isPreRendered?: boolean;
  content: string;
  mediaUrls?: string[];
  linkUrl?: string;
  targets?: { platform: SocialPlatform; socialAccountId: string }[];
  platforms?: string[];
  scheduledAt?: string; // ISO
  status?: 'draft' | 'scheduled' | 'published';
  approvalStatus?: 'pending' | 'approved' | 'rejected';
  gbpPostType?: string;
  gbpActionType?: 'BOOK' | 'ORDER' | 'SHOP' | 'LEARN_MORE' | 'SIGN_UP' | 'CALL';
  gbpOfferData?: { title: string; startDate?: string; endDate?: string; couponCode?: string; redeemUrl?: string; actionType?: string; [key: string]: unknown };
  pinterestBoard?: string;
}

export async function POST(request: NextRequest) {
  try {
    const user = await getAuthUser(request);
    if (!user) {
      return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
    }
    const tenantId = user.tenantId;
    if (!tenantId) {
      return NextResponse.json({ error: 'Could not resolve tenant.' }, { status: 400 });
    }
    const gate = await requireBgosEntitled(user);
    if (!gate.ok) return gate.response;

    const body = (await request.json()) as CreatePostBody;
    const isDraft = (body?.status || 'draft') === 'draft';
    let design;
    if (body.design !== undefined) {
      try {
        const { persistDesignAssets } = await import('@/lib/designs/assets');
        design = await persistDesignAssets(body.design, tenantId, user.id);
      } catch (error) {
        return NextResponse.json({ error: error instanceof Error ? error.message : 'Invalid design' }, { status: 400 });
      }
    }

    let content = (body?.content || '').trim();

    if (!content) {
      if (body?.headline && typeof body.headline === 'string' && body.headline.trim()) {
        content = body.headline.trim();
      } else if (body?.design && typeof body.design === 'object') {
        const d = body.design as Record<string, any>;
        content = (d.headline || d.subtitle || '').trim();
      }

      if (!content) {
        try {
          const tenant = await db.tenant.findUnique({
            where: { id: tenantId },
            include: { brandProfile: true },
          });
          const bName = tenant?.brandProfile?.businessName || tenant?.name || 'Our Business';
          const city = tenant?.brandProfile?.location || tenant?.city || 'Local Area';
          const industry = tenant?.brandProfile?.industry || 'Professional Services';
          const { generateStructuredLocalSeoPost } = await import('@/lib/gbp/seo-copy-generator');
          const structured = generateStructuredLocalSeoPost({
            businessName: bName,
            city,
            categoryOrIndustry: industry,
            topic: body?.headline || industry,
            ctaType: 'CALL',
          });
          content = structured.fullContent;
        } catch (genErr) {
          console.warn('[social/posts] Auto-content fallback warning:', genErr);
        }
      }
    }

    if (!content) {
      return NextResponse.json(
        { error: 'Post content is required.' },
        { status: 400 },
      );
    }

    // Auto-resolve targets: from explicit targets, platforms array, or active accounts
    let targets: { platform: SocialPlatform; socialAccountId: string }[] = Array.isArray(body.targets)
      ? [...body.targets]
      : [];

    if (targets.length === 0 && Array.isArray(body.platforms) && body.platforms.length > 0) {
      const requestedPlatforms = body.platforms;
      const ownedAccounts = await db.socialAccount.findMany({
        where: { tenantId, platform: { in: requestedPlatforms }, isActive: true },
        select: { id: true, platform: true, accountId: true },
      });
      const { prepareGoogleAccount } = await import('@/lib/social/google-account-helper');
      const activeGbp = await prepareGoogleAccount(tenantId);

      for (const p of requestedPlatforms) {
        if (isValidPlatform(p)) {
          let match = ownedAccounts.find((a) => a.platform === p);
          // Prioritize the active Google Business Profile location
          if (p === 'googlebusiness' && activeGbp) {
            const activeMatch = ownedAccounts.find(
              (a) => a.id === activeGbp.id || (a.accountId && a.accountId === activeGbp.accountId),
            );
            if (activeMatch) match = activeMatch;
          }
          if (match) {
            targets.push({ platform: p as SocialPlatform, socialAccountId: match.id });
          }
        }
      }
    }

    // For non-drafts: if no specific targets were found, resolve one active account per platform
    // (using prepareGoogleAccount for GBP so we never fan out to other locations in the same tenant).
    if (!isDraft && targets.length === 0) {
      const anyActiveAccounts = await db.socialAccount.findMany({
        where: { tenantId, isActive: true },
        select: { id: true, platform: true, accountId: true },
      });
      if (anyActiveAccounts.length > 0) {
        const seenPlatforms = new Set<string>();
        const hasGbp = anyActiveAccounts.some((a) => a.platform === 'googlebusiness');
        if (hasGbp) {
          const { prepareGoogleAccount } = await import('@/lib/social/google-account-helper');
          const activeGbp = await prepareGoogleAccount(tenantId).catch(() => null);
          const gbpMatch = activeGbp
            ? anyActiveAccounts.find(
                (a) =>
                  a.platform === 'googlebusiness' &&
                  (a.id === activeGbp.id || (a.accountId && a.accountId === activeGbp.accountId)),
              )
            : null;
          if (gbpMatch) {
            targets.push({ platform: 'googlebusiness', socialAccountId: gbpMatch.id });
            seenPlatforms.add('googlebusiness');
          }
        }
        for (const a of anyActiveAccounts) {
          if (a.platform === 'googlebusiness' || seenPlatforms.has(a.platform)) continue;
          seenPlatforms.add(a.platform);
          targets.push({
            platform: a.platform as SocialPlatform,
            socialAccountId: a.id,
          });
        }
      }
      if (targets.length === 0) {
        return NextResponse.json({error:'Connect a social account before publishing. You can still save this design as a draft.'},{status:400});
      }
    }

    body.targets = targets;

    if (!isDraft && body.targets.length === 0) {
      return NextResponse.json(
        { error: 'Please connect at least one social media channel to publish.' },
        { status: 400 },
      );
    }

    if (!['draft', 'scheduled', 'published'].includes(body.status || 'draft')) return NextResponse.json({ error: 'Invalid post status.' }, { status: 400 });
    if (body.status === 'scheduled' && (!body.scheduledAt || !Number.isFinite(Date.parse(body.scheduledAt)) || Date.parse(body.scheduledAt) <= Date.now())) return NextResponse.json({ error: 'Choose a valid future schedule.' }, { status: 400 });
    const key = request.headers.get('idempotency-key');
    if (key && !/^[a-zA-Z0-9_-]{16,100}$/.test(key)) return NextResponse.json({ error: 'Invalid request key.' }, { status: 400 });
    const requestId = key ? `sp_${createHash('sha256').update(`${tenantId}:${user.id}:${key}`).digest('hex')}` : undefined;
    if (requestId) {
      const existing = await db.socialPost.findUnique({ where: { id: requestId } });
      if (existing) return NextResponse.json({ data: { ...existing, mediaUrls: safeJsonArray(existing.mediaUrls), publishTargets: safeJsonArray(existing.publishTargets) } });
    }

    // Validate platforms.
    for (const t of body.targets) {
      if (!isValidPlatform(t.platform)) {
        return NextResponse.json(
          { error: `Invalid platform '${t.platform}'.` },
          { status: 400 },
        );
      }
      if (!t.socialAccountId) {
        return NextResponse.json(
          { error: 'Each target must have a socialAccountId.' },
          { status: 400 },
        );
      }
    }

    // Verify the user owns all the target SocialAccounts (if targets specified).
    const accountIds = body.targets.map((t) => t.socialAccountId);
    if (accountIds.length > 0) {
      const ownedAccounts = await db.socialAccount.findMany({
        where: { id: { in: accountIds }, tenantId, isActive: true },
        select: { id: true, platform: true },
      });
      const ownedIds = new Set(ownedAccounts.map((a) => a.id));
      if (body.targets.some(t => ownedAccounts.find(a => a.id === t.socialAccountId)?.platform !== t.platform)) return NextResponse.json({ error: 'A publishing channel does not match its connected account.' }, { status: 400 });
      const missing = accountIds.filter((id) => !ownedIds.has(id));
      if (missing.length > 0) {
        return NextResponse.json(
          { error: `Some target accounts are not connected or inactive: ${missing.join(', ')}` },
          { status: 400 },
        );
      }
    }

    // Layer 2: Brand Safety Gate check before storing or publishing
    const tenantRecord = typeof db.tenant?.findUnique === 'function' ? await db.tenant.findUnique({
      where: { id: tenantId },
      include: { brandProfile: true },
    }) : null;
    const activeBusinessName = tenantRecord?.brandProfile?.businessName || tenantRecord?.name || 'Business';
    const forbiddenPhrases = safeJsonArray(tenantRecord?.brandProfile?.forbiddenPhrases ?? null) as string[];
    const competitors = safeJsonArray(tenantRecord?.brandProfile?.competitors ?? null) as string[];

    const safetyCheck = validateBrandSafety(content, {
      tenantId,
      activeBusinessName,
      forbiddenPhrases,
      competitors,
    });

    if (!safetyCheck.passed) {
      return NextResponse.json(
        {
          error: `Brand safety violation: ${safetyCheck.violations.map((v) => v.message).join(' ')}`,
          code: 'BRAND_SAFETY_VIOLATION',
          violations: safetyCheck.violations,
        },
        { status: 422 },
      );
    }

    // Resolve final status + scheduledAt.
    const requestedStatus = body.status || 'draft';
    const scheduledAt = body.scheduledAt ? new Date(body.scheduledAt) : null;
    const now = new Date();

    // Publish-now = scheduled in the past OR explicit status='published'.
    const publishNow =
      requestedStatus === 'published' ||
      (requestedStatus === 'scheduled' && (!scheduledAt || scheduledAt.getTime() <= now.getTime()));

    // In-flight concurrency lock: prevent concurrent instant publishes
    if (publishNow && typeof (db as any).socialPost?.findFirst === 'function') {
      const activePublishing = await db.socialPost.findFirst({
        where: { tenantId, status: 'publishing' },
        select: { id: true },
      });
      if (activePublishing) {
        return NextResponse.json(
          {
            error:
              'Another post or media item is currently being published to Google. Please wait a moment for it to complete.',
            code: 'PUBLISH_IN_PROGRESS',
          },
          { status: 409 },
        );
      }
    }

    // Rate-limiting / Safe throttling: If an update was published to GBP today,
    // auto-schedule subsequent updates for tomorrow 10:00 AM unless forced.
    const targetsGbp = body.targets.some((t) => t.platform === 'googlebusiness');
    let effectiveScheduledAt = publishNow ? now : scheduledAt;
    let autoScheduledMessage: string | undefined;

    if (
      publishNow &&
      targetsGbp &&
      (body as any).forcePublishNow !== true &&
      typeof (db as any).socialPost?.findFirst === 'function'
    ) {
      const recentGbpPost = await db.socialPost.findFirst({
        where: {
          tenantId,
          status: 'published',
          publishedAt: { gte: new Date(Date.now() - 18 * 60 * 60 * 1000) },
          gbpPostType: { not: 'photo_media' },
        },
        select: { id: true, publishedAt: true },
      });

      if (recentGbpPost) {
        const { resolveTenantLocale, computeLocalScheduledDate } = await import('@/lib/locale-timezone');
        const locale = resolveTenantLocale({
          tenantCountry: tenantRecord?.country,
          settingsJson: tenantRecord?.settingsJson,
        });
        effectiveScheduledAt = computeLocalScheduledDate({
          dayOffset: 1,
          hour: 10,
          minute: 0,
          timeZone: locale.timeZone,
          now,
        });
        autoScheduledMessage = `An update was already published to Google today. To protect search ranking and prevent spam penalties, this post has been scheduled for tomorrow at 10:00 AM (${locale.timeZone}).`;
      }
    }

    const isAutoScheduled = Boolean(autoScheduledMessage);
    const effectivePublishNow = publishNow && !isAutoScheduled;
    const initialStatus = effectivePublishNow ? 'scheduled' : (isAutoScheduled ? 'scheduled' : requestedStatus);

    // Enforce approval on scheduled queue posts:
    // - Explicit owner approval ('approved') allows cron publishing once due.
    // - Scheduled or rate-limited auto-scheduled posts without explicit approval default to 'pending'.
    const resolvedCreateApproval =
      initialStatus === 'scheduled' && !effectivePublishNow
        ? body.approvalStatus === 'approved'
          ? 'approved'
          : body.approvalStatus === 'rejected'
            ? 'rejected'
            : 'pending'
        : body.approvalStatus || null;

    // Build the initial publishTargets JSON (all targets 'pending').
    const publishTargets: PublishTarget[] = body.targets.map((t) => ({
      platform: t.platform,
      socialAccountId: t.socialAccountId,
      status: 'pending' as const,
    }));

    const offerData: Record<string, unknown> = body.gbpOfferData ? { ...body.gbpOfferData } : {};
    if (body.gbpActionType) {
      offerData.actionType = body.gbpActionType;
    }
    if (resolvedCreateApproval) {
      offerData.approvalStatus = resolvedCreateApproval;
    }

    // Ensure media URLs are absolute public URLs for external adapters (GBP, FB, IG)
    const serverOrigin = process.env.NEXT_PUBLIC_APP_URL || 'https://bgos.site';
    if (Array.isArray(body.mediaUrls)) {
      body.mediaUrls = body.mediaUrls.map((u) => {
        if (typeof u === 'string' && u.startsWith('/')) {
          return `${serverOrigin.replace(/\/+$/, '')}/${u.replace(/^\/+/, '')}`;
        }
        return u;
      });
    }

    // Render the exact source revision before queuing publication.
    // Only explicit composite exports can bypass rendering. Uploaded source photos may share their URL path.
    const hasPreRenderedMedia = Array.isArray(body.mediaUrls) && body.mediaUrls.length > 0 && typeof body.mediaUrls[0] === 'string' && body.mediaUrls[0].trim().length > 0;
    const isAlreadyRendered = hasPreRenderedMedia && body.isPreRendered === true;

    if (design && !isDraft && !isAlreadyRendered) {
      try {
        const { persistDesignAssets } = await import('@/lib/designs/assets');
        const { renderDesign } = await import('@/lib/designs/render');
        const persistedDesign = await persistDesignAssets(design, tenantId, user.id).catch(() => design);
        const rendered = await renderDesign(persistedDesign, tenantId);
        if (!rendered?.imageUrl) throw new Error('Missing rendered image');
        body.mediaUrls = [rendered.imageUrl];
      } catch (renderError) {
        console.warn('[api/social/posts] Design export failed', renderError instanceof Error ? renderError.message : renderError);
        return NextResponse.json({ error: 'Could not render your design. Please retry before publishing.' }, { status: 503 });
      }
    }

    // Persist the post.
    let created = true;
    const postData = {
        ...(requestId ? { id: requestId } : {}),
        tenantId,
        status: initialStatus,
        approvalStatus: resolvedCreateApproval,
        content: content,
        designJson: design ? JSON.stringify(design) : null,
        mediaUrls: JSON.stringify(body.mediaUrls || []),
        linkUrl: body.linkUrl || null,
        publishTargets: JSON.stringify(publishTargets),
        scheduledAt: effectiveScheduledAt,
        publishedAt: null,
        failureReason: null,
        gbpPostType: body.gbpPostType || (body.gbpOfferData ? 'offer' : null),
        gbpOfferData: Object.keys(offerData).length > 0 ? JSON.stringify(offerData) : null,
        pinterestBoard: body.pinterestBoard || null,
        createdById: user.id,
      };
    const postSelect = {
        id: true,
        status: true,
        content: true,
        mediaUrls: true,
        designJson: true,
        linkUrl: true,
        publishTargets: true,
        scheduledAt: true,
        publishedAt: true,
        createdAt: true,
        updatedAt: true,
      } as const;
    let post;
    if(body.draftId){
      if(!body.expectedUpdatedAt || !Number.isFinite(new Date(body.expectedUpdatedAt).getTime()))return NextResponse.json({error:'Reopen the latest draft before publishing'},{status:409});
      const {id: ignoredId,createdById: ignoredCreator,...updateData}=postData;
      const promoted=await db.socialPost.updateMany({where:{id:body.draftId,tenantId,status:'draft',updatedAt:new Date(body.expectedUpdatedAt)},data:{...updateData,updatedAt:new Date()}});
      if(promoted.count!==1)return NextResponse.json({error:'The draft changed or was already published. Reopen it before retrying.'},{status:409});
      post=await db.socialPost.findFirst({where:{id:body.draftId,tenantId},select:postSelect});
      if(!post)return NextResponse.json({error:'Draft not found'},{status:404});
    }else{
      post=await db.socialPost.create({data:postData,select:postSelect }).catch(async (error) => {
      if (!requestId) throw error;
      const existing = await db.socialPost.findUnique({ where: { id: requestId } });
      if (!existing) throw error;
      created = false;
      return existing;
    });
    }


    if (!created) return NextResponse.json({ data: { ...post, mediaUrls: safeJsonArray(post.mediaUrls), publishTargets: safeJsonArray(post.publishTargets) } });

    // Audit log (best-effort).
    await logActivity({
      tenantId,
      actorId: user.id,
      actorType: 'user',
      action: 'create',
      entityType: 'social_post',
      entityId: post.id,
      entityName: body.content.slice(0, 60),
      description: publishNow
        ? `Published social post to ${body.targets.length} platform(s).`
        : `Created social post (${initialStatus}) targeting ${body.targets.length} platform(s).`,
      severity: 'info',
    }).catch(() => {});

    // If publish-now, fire the orchestrator.
    // The orchestrator runs in background and the UI polls /api/social/posts/[id] for completion.
    if (effectivePublishNow) {
      if (typeof after === 'function') {
        try {
          after(() => publishPost(post.id));
        } catch {
          void publishPost(post.id);
        }
      } else {
        void publishPost(post.id);
      }
    }

    return NextResponse.json(
      {
        data: {
          ...post,
          scheduledAt: toIsoUtc(post.scheduledAt),
          publishedAt: toIsoUtc(post.publishedAt),
          createdAt: toIsoUtc(post.createdAt),
          updatedAt: toIsoUtc(post.updatedAt),
          mediaUrls: safeJsonArray(post.mediaUrls),
          publishTargets: safeJsonArray(post.publishTargets),
        },
        ...(autoScheduledMessage ? { message: autoScheduledMessage, autoScheduled: true } : {}),
      },
      { status: 201 },
    );
  } catch (error) {
    console.error('[api/social/posts] POST error:', error);
    return NextResponse.json({ error: 'Failed to create post' }, { status: 500 });
  }
}
