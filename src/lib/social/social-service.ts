import { db } from '@/lib/db';
import { callAI } from '@/lib/ai-client';
import { getBrandContext } from '@/lib/brand-context';
import { publishPost } from '@/lib/social/publisher';
import { validateBrandSafety } from '@/lib/brand-safety-gate';
import type { PublishTarget, SocialPlatform } from '@/lib/social/types';

export interface PlatformCatalogEntry {
  id: string;
  name: string;
  status: 'active' | 'coming_soon';
  supportsText: boolean;
  supportsImage: boolean;
  supportsVideo: boolean;
  note?: string;
}

export const SOCIAL_PLATFORM_CATALOG: PlatformCatalogEntry[] = [
  {
    id: 'googlebusiness',
    name: 'Google Business Profile',
    status: 'active',
    supportsText: true,
    supportsImage: true,
    supportsVideo: false,
    note: 'Supports Standard, Offer, and Event local posts',
  },
  {
    id: 'facebook',
    name: 'Facebook Pages',
    status: 'active',
    supportsText: true,
    supportsImage: true,
    supportsVideo: true,
  },
  {
    id: 'instagram',
    name: 'Instagram Business',
    status: 'active',
    supportsText: false,
    supportsImage: true,
    supportsVideo: true,
    note: 'Requires at least one image or video',
  },
  {
    id: 'threads',
    name: 'Threads',
    status: 'active',
    supportsText: true,
    supportsImage: true,
    supportsVideo: true,
    note: 'Up to 500 characters',
  },
  {
    id: 'linkedin',
    name: 'LinkedIn',
    status: 'active',
    supportsText: true,
    supportsImage: true,
    supportsVideo: false,
  },
  {
    id: 'tiktok',
    name: 'TikTok',
    status: 'coming_soon',
    supportsText: false,
    supportsImage: true,
    supportsVideo: true,
    note: 'Coming soon',
  },
  {
    id: 'twitter',
    name: 'X (Twitter)',
    status: 'coming_soon',
    supportsText: true,
    supportsImage: false,
    supportsVideo: false,
    note: 'Coming soon',
  },
  {
    id: 'pinterest',
    name: 'Pinterest',
    status: 'coming_soon',
    supportsText: false,
    supportsImage: true,
    supportsVideo: false,
    note: 'Coming soon',
  },
];

export const ACTIVE_PLATFORMS: SocialPlatform[] = [
  'googlebusiness',
  'facebook',
  'instagram',
  'threads',
  'linkedin',
];

function safeJsonParse<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function normalizeIsoTimestamp(val?: string | null): Date | null {
  if (!val || typeof val !== 'string') return null;
  const trimmed = val.trim();
  if (!trimmed) return null;
  const parsed = new Date(trimmed);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export async function listTenantSocialAccounts(tenantId: string) {
  const accounts = await db.socialAccount.findMany({
    where: { tenantId, isActive: true },
    select: {
      id: true,
      platform: true,
      accountId: true,
      accountName: true,
      isActive: true,
      tokenExpiry: true,
      createdAt: true,
    },
    orderBy: [{ platform: 'asc' }, { createdAt: 'desc' }],
  });

  return {
    accounts,
    platforms: SOCIAL_PLATFORM_CATALOG,
  };
}

export async function listTenantSocialPosts(
  tenantId: string,
  options?: { status?: string; platform?: string; limit?: number; page?: number },
) {
  const limit = Math.max(1, Math.min(100, options?.limit ?? 20));
  const page = Math.max(1, options?.page ?? 1);
  const skip = (page - 1) * limit;

  const where: Record<string, unknown> = { tenantId };
  if (options?.status) {
    where.status = options.status;
  }
  if (options?.platform) {
    where.publishTargets = { contains: `"platform":"${options.platform}"` };
  }

  const [posts, total] = await Promise.all([
    db.socialPost.findMany({
      where,
      orderBy: [{ scheduledAt: 'desc' }, { createdAt: 'desc' }],
      take: limit,
      skip,
      select: {
        id: true,
        content: true,
        mediaUrls: true,
        linkUrl: true,
        status: true,
        approvalStatus: true,
        scheduledAt: true,
        publishedAt: true,
        publishTargets: true,
        failureReason: true,
        createdAt: true,
      },
    }),
    db.socialPost.count({ where }),
  ]);

  return {
    total,
    page,
    limit,
    posts: posts.map((p) => ({
      ...p,
      mediaUrls: safeJsonParse<string[]>(p.mediaUrls, []),
      publishTargets: safeJsonParse<PublishTarget[]>(p.publishTargets, []),
    })),
  };
}

export interface CreateSocialPostInput {
  content: string;
  platforms?: string[];
  accountIds?: string[];
  mediaUrls?: string[];
  linkUrl?: string;
  scheduledAt?: string;
  publishNow?: boolean;
  gbpPostType?: string;
}

export async function createOrScheduleSocialPost(
  tenantId: string,
  userId: string,
  input: CreateSocialPostInput,
) {
  const content = (input.content || '').trim();
  if (!content) {
    throw new Error('Post content is required.');
  }

  const safety = validateBrandSafety(content);
  if (!safety.safe) {
    throw new Error(safety.reason || 'Content failed brand safety check.');
  }

  const activeAccounts = await db.socialAccount.findMany({
    where: { tenantId, isActive: true },
    select: { id: true, platform: true, accountName: true },
  });

  if (activeAccounts.length === 0) {
    throw new Error('No connected social accounts found. Connect at least one account in BGOS first.');
  }

  let selectedAccounts = activeAccounts;
  if (input.accountIds && input.accountIds.length > 0) {
    const idSet = new Set(input.accountIds);
    selectedAccounts = activeAccounts.filter((a) => idSet.has(a.id));
  } else if (input.platforms && input.platforms.length > 0) {
    const requested = new Set(input.platforms.map((p) => p.toLowerCase().trim()));
    for (const p of requested) {
      const cat = SOCIAL_PLATFORM_CATALOG.find((c) => c.id === p);
      if (cat?.status === 'coming_soon') {
        throw new Error(`${cat.name} is coming soon and not yet enabled for publishing.`);
      }
    }
    selectedAccounts = activeAccounts.filter((a) => requested.has(a.platform.toLowerCase()));
  } else {
    selectedAccounts = activeAccounts.filter((a) =>
      (ACTIVE_PLATFORMS as string[]).includes(a.platform),
    );
  }

  if (selectedAccounts.length === 0) {
    throw new Error('No matching active social accounts found for the requested platforms/accountIds.');
  }

  const targets: PublishTarget[] = selectedAccounts.map((acc) => ({
    platform: acc.platform as SocialPlatform,
    socialAccountId: acc.id,
    status: 'pending',
  }));

  const scheduledDate = normalizeIsoTimestamp(input.scheduledAt);
  const now = new Date();
  const shouldPublishNow = Boolean(input.publishNow) || (scheduledDate !== null && scheduledDate <= now);
  const status = shouldPublishNow ? 'scheduled' : scheduledDate ? 'scheduled' : 'draft';

  const mediaUrls = Array.isArray(input.mediaUrls)
    ? input.mediaUrls.filter((u) => typeof u === 'string' && u.trim())
    : [];

  const post = await db.socialPost.create({
    data: {
      tenantId,
      createdById: userId,
      content,
      mediaUrls: JSON.stringify(mediaUrls),
      linkUrl: input.linkUrl?.trim() || null,
      status,
      approvalStatus: 'approved',
      scheduledAt: scheduledDate,
      publishTargets: JSON.stringify(targets),
      gbpPostType: input.gbpPostType || 'whats_new',
    },
  });

  if (shouldPublishNow) {
    const publishResult = await publishPost(post.id, { requireApproved: true });
    return {
      postId: post.id,
      status: publishResult.status,
      scheduledAt: scheduledDate?.toISOString() ?? null,
      results: publishResult.results,
    };
  }

  return {
    postId: post.id,
    status,
    scheduledAt: scheduledDate?.toISOString() ?? null,
    targets: targets.map((t) => ({ platform: t.platform, socialAccountId: t.socialAccountId })),
  };
}

export async function publishTenantSocialPost(tenantId: string, postId: string) {
  const post = await db.socialPost.findFirst({
    where: { id: postId, tenantId },
    select: { id: true, approvalStatus: true },
  });
  if (!post) {
    throw new Error(`Social post "${postId}" not found for this workspace.`);
  }
  if (post.approvalStatus !== 'approved') {
    await db.socialPost.update({
      where: { id: post.id },
      data: { approvalStatus: 'approved' },
    });
  }
  return publishPost(post.id, { requireApproved: true });
}

export async function bulkScheduleSocialPosts(
  tenantId: string,
  userId: string,
  items: CreateSocialPostInput[],
) {
  if (!Array.isArray(items) || items.length === 0) {
    throw new Error('Provide a non-empty array of posts to schedule.');
  }
  if (items.length > 50) {
    throw new Error('Maximum 50 posts per bulk schedule request.');
  }

  const results: Array<{
    index: number;
    success: boolean;
    postId?: string;
    status?: string;
    scheduledAt?: string | null;
    error?: string;
  }> = [];

  for (let i = 0; i < items.length; i++) {
    try {
      const created = await createOrScheduleSocialPost(tenantId, userId, items[i]);
      results.push({
        index: i,
        success: true,
        postId: created.postId,
        status: created.status,
        scheduledAt: created.scheduledAt,
      });
    } catch (err) {
      results.push({
        index: i,
        success: false,
        error: err instanceof Error ? err.message : 'Failed to schedule post',
      });
    }
  }

  const succeeded = results.filter((r) => r.success).length;
  return {
    total: items.length,
    succeeded,
    failed: items.length - succeeded,
    results,
  };
}

export async function getTenantSocialAnalytics(
  tenantId: string,
  options?: { dateRange?: '7d' | '30d' | '90d'; platform?: string },
) {
  const daysMap = { '7d': 7, '30d': 30, '90d': 90 } as const;
  const days = daysMap[options?.dateRange || '30d'] ?? 30;
  const since = new Date(Date.now() - days * 86_400_000);

  const posts = await db.socialPost.findMany({
    where: {
      tenantId,
      createdAt: { gte: since },
      status: { in: ['published', 'partial'] },
    },
    select: {
      id: true,
      content: true,
      publishedAt: true,
      publishTargets: true,
      metrics: {
        orderBy: { fetchedAt: 'desc' },
        select: {
          platform: true,
          impressions: true,
          reach: true,
          likes: true,
          comments: true,
          shares: true,
          clicks: true,
          fetchedAt: true,
        },
      },
    },
    orderBy: { publishedAt: 'desc' },
    take: 200,
  });

  const byPlatform: Record<
    string,
    { posts: number; impressions: number; engagements: number; clicks: number }
  > = {};

  let totalImpressions = 0;
  let totalEngagements = 0;
  let totalClicks = 0;

  for (const post of posts) {
    const latestByPlatform = new Map<string, (typeof post.metrics)[number]>();
    for (const m of post.metrics) {
      if (!latestByPlatform.has(m.platform)) {
        latestByPlatform.set(m.platform, m);
      }
    }

    for (const [plat, m] of latestByPlatform.entries()) {
      if (options?.platform && plat !== options.platform) continue;
      const eng = (m.likes || 0) + (m.comments || 0) + (m.shares || 0);
      totalImpressions += m.impressions || 0;
      totalEngagements += eng;
      totalClicks += m.clicks || 0;

      if (!byPlatform[plat]) {
        byPlatform[plat] = { posts: 0, impressions: 0, engagements: 0, clicks: 0 };
      }
      byPlatform[plat].posts += 1;
      byPlatform[plat].impressions += m.impressions || 0;
      byPlatform[plat].engagements += eng;
      byPlatform[plat].clicks += m.clicks || 0;
    }
  }

  return {
    dateRange: options?.dateRange || '30d',
    totals: {
      posts: posts.length,
      impressions: totalImpressions,
      engagements: totalEngagements,
      clicks: totalClicks,
      engagementRate:
        totalImpressions > 0
          ? Number(((totalEngagements / totalImpressions) * 100).toFixed(2))
          : 0,
    },
    byPlatform: Object.entries(byPlatform).map(([platform, stats]) => ({
      platform,
      ...stats,
    })),
  };
}

export async function generateAiSocialPost(
  tenantId: string,
  input: {
    topic?: string;
    tone?: string;
    theme?: string;
    platforms?: string[];
  },
) {
  const brand = await getBrandContext(tenantId).catch(() => null);
  const businessName = brand?.businessName || 'our business';
  const industry = brand?.industry || 'local services';
  const location = brand?.location || '';
  const targetPlatforms =
    input.platforms && input.platforms.length > 0
      ? input.platforms
      : ['instagram', 'facebook', 'linkedin', 'threads', 'googlebusiness'];

  const prompt = [
    `Write a high-converting social media post for "${businessName}" (${industry}${location ? ` in ${location}` : ''}).`,
    `Topic: ${input.topic || 'Customer value & seasonal offer'}.`,
    `Theme: ${input.theme || 'promo'}.`,
    `Tone: ${input.tone || 'engaging, authentic, clear CTA'}.`,
    `Target platforms: ${targetPlatforms.join(', ')}.`,
    `Return ONLY valid JSON with keys: "caption" (string, max 450 chars, ready to publish), "hashtags" (array of 3-5 hashtag strings), "cta" (short call to action).`,
  ].join('\n');

  const aiRes = await callAI({
    messages: [{ role: 'user', content: prompt }],
    tenantId,
    feature: 'social_mcp_generate_post',
    temperature: 0.7,
    maxTokens: 500,
  });

  const rawText = aiRes.content || '';
  try {
    const jsonMatch = rawText.match(/\{[\s\S]*\}/);
    if (jsonMatch) {
      const parsed = JSON.parse(jsonMatch[0]) as {
        caption?: string;
        hashtags?: string[];
        cta?: string;
      };
      return {
        caption: parsed.caption || rawText.trim(),
        hashtags: Array.isArray(parsed.hashtags) ? parsed.hashtags : [],
        cta: parsed.cta || '',
        platforms: targetPlatforms,
      };
    }
  } catch {
    // Fallback to raw text below
  }

  return {
    caption: rawText.trim(),
    hashtags: [],
    cta: '',
    platforms: targetPlatforms,
  };
}

export async function listTenantMediaLibrary(tenantId: string, limit = 30) {
  const assets = await db.imageLibrary.findMany({
    where: { tenantId },
    orderBy: { createdAt: 'desc' },
    take: Math.max(1, Math.min(100, limit)),
    select: {
      id: true,
      name: true,
      url: true,
      mediaType: true,
      folder: true,
      width: true,
      height: true,
      createdAt: true,
    },
  });

  return { assets };
}
