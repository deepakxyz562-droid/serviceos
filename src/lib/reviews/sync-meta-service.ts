import { db } from '@/lib/db';
import { decryptToken } from '@/lib/social/crypto';
import type { SocialAccountData, SocialPlatform } from '@/lib/social/types';
import {
  fetchFacebookPageComments,
  fetchFacebookPageRatings,
  replyToFacebookComment,
} from '@/lib/social/adapters/facebook';
import {
  fetchInstagramComments,
  replyToInstagramComment,
} from '@/lib/social/adapters/instagram';
import {
  generateReviewReplyDraft,
  resolveReviewBusinessContext,
} from '@/lib/reviews/generate-reply';
import { mergeReplyIntoResponseJson } from '@/lib/reviews/report-review-shared';
import { invalidateBootstrapCache } from '@/lib/bgos/bootstrap-cache';

export class MetaAccountsNotConnectedError extends Error {
  statusCode = 400;
  constructor(message = 'No active Facebook Page or Instagram Business account connected for this workspace') {
    super(message);
    this.name = 'MetaAccountsNotConnectedError';
  }
}

export interface MetaReviewSyncCandidate {
  externalId: string;
  source: 'facebook' | 'instagram';
  metaKind: 'facebook_rating' | 'facebook_comment' | 'instagram_comment';
  authorName: string;
  rating: number;
  comment: string;
  createdTime?: string;
  replyTargetId: string | null;
  accountId: string;
  permalink?: string | null;
  existingReplyText?: string | null;
  existingReplyTime?: string | null;
}

export interface SyncMetaReviewsResult {
  totalFetched: number;
  newReviewsCount: number;
  updatedReviewsCount: number;
  autoRepliesCount: number;
  facebookCount: number;
  instagramCount: number;
  missingScopes: string[];
  errors: string[];
}

function safeParseJson(raw: unknown): Record<string, any> {
  if (!raw) return {};
  if (typeof raw === 'object' && !Array.isArray(raw)) return raw as Record<string, any>;
  if (typeof raw !== 'string') return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, any>)
      : {};
  } catch {
    return {};
  }
}

export function inferCommentRating(text: string): number {
  const lower = (text || '').toLowerCase();
  if (
    /\b(scam|fraud|terrible|worst|pathetic|horrible|awful|disgusting|cheater|rude|never again|refund)\b/.test(
      lower,
    )
  ) {
    return 1;
  }
  if (/\b(bad|poor|slow|disappointed|issue|problem|not good|overpriced|broken|delay)\b/.test(lower)) {
    return 2;
  }
  if (/\?|\b(price|cost|how much|details|location|address|timing|open|book|available|dm)\b/.test(lower)) {
    return 4;
  }
  return 5;
}

export function buildSocialAccountData(row: {
  id: string;
  platform: string;
  accountId: string;
  accountName: string;
  accessToken: string;
  refreshToken?: string | null;
  tokenExpiry?: Date | null;
  metadata?: string | null;
}): SocialAccountData | null {
  let token = row.accessToken || '';
  try {
    if (token) token = decryptToken(token);
  } catch {
    // Allow unencrypted fallback in tests
  }
  if (!token) return null;

  let refreshToken: string | undefined;
  if (row.refreshToken) {
    try {
      refreshToken = decryptToken(row.refreshToken);
    } catch {
      refreshToken = row.refreshToken;
    }
  }

  return {
    id: row.id,
    platform: row.platform as SocialPlatform,
    accountId: row.accountId,
    accountName: row.accountName,
    accessToken: token,
    refreshToken,
    tokenExpiry: row.tokenExpiry ?? undefined,
    metadata: safeParseJson(row.metadata),
  };
}

/**
 * Resolve an active SocialAccount (facebook or instagram) for a tenant,
 * matching a preferred external accountId when provided.
 */
export async function prepareMetaSocialAccount(
  tenantId: string,
  platform: 'facebook' | 'instagram',
  preferredAccountId?: string | null,
): Promise<SocialAccountData | null> {
  const rows = await db.socialAccount.findMany({
    where: { tenantId, platform, isActive: true },
    orderBy: { updatedAt: 'desc' },
  });
  if (!rows.length) return null;

  const picked =
    (preferredAccountId ? rows.find((r) => r.accountId === preferredAccountId) : undefined) ||
    rows[0];
  return buildSocialAccountData(picked);
}

/**
 * Publish a reply to a Facebook review/comment or Instagram comment via Graph API.
 */
export async function publishMetaReply(params: {
  tenantId: string;
  source: 'facebook' | 'instagram';
  replyTargetId: string;
  accountId?: string | null;
  message: string;
}): Promise<{
  publishedToMeta: boolean;
  metaReplyId?: string;
  metaError: string | null;
  missingPermission?: string;
}> {
  const account = await prepareMetaSocialAccount(
    params.tenantId,
    params.source,
    params.accountId,
  );
  if (!account) {
    return {
      publishedToMeta: false,
      metaError: `No active ${params.source === 'instagram' ? 'Instagram Business' : 'Facebook Page'} account connected`,
    };
  }

  try {
    const res =
      params.source === 'instagram'
        ? await replyToInstagramComment(account, params.replyTargetId, params.message)
        : await replyToFacebookComment(account, params.replyTargetId, params.message);
    return {
      publishedToMeta: true,
      metaReplyId: res.id,
      metaError: null,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    let missingPermission: string | undefined;
    if (params.source === 'instagram' && /\(code (10|200|190)\)|instagram_manage_comments|permission/i.test(msg)) {
      missingPermission = 'instagram_manage_comments';
    } else if (params.source === 'facebook' && /\(code (10|200|190)\)|pages_manage_engagement|permission/i.test(msg)) {
      missingPermission = 'pages_manage_engagement';
    }
    return {
      publishedToMeta: false,
      metaError: msg,
      missingPermission,
    };
  }
}

/**
 * Upsert a single Meta review/comment candidate into `Review`, deduped by
 * `reviewUrl` (`meta:<externalId>`) or `responseJson.metaExternalId`.
 */
export async function upsertMetaReviewCandidate(
  tenantId: string,
  candidate: MetaReviewSyncCandidate,
  existingMap?: Map<string, any>,
): Promise<{ review: any; isNew: boolean; updated: boolean; hasReply: boolean }> {
  const dedupKey = `meta:${candidate.externalId}`;
  let existing = existingMap?.get(dedupKey) || existingMap?.get(candidate.externalId);

  if (!existing) {
    const found = await db.review
      .findFirst({
        where: {
          tenantId,
          source: candidate.source,
          OR: [
            { reviewUrl: dedupKey },
            { responseJson: { contains: candidate.externalId } },
          ],
        },
      })
      .catch(() => null);
    existing = found;
  }

  const parsedCreatedAt = candidate.createdTime ? new Date(candidate.createdTime) : new Date();
  const safeCreatedAt = Number.isNaN(parsedCreatedAt.getTime()) ? new Date() : parsedCreatedAt;

  const metaFields: Record<string, unknown> = {
    metaExternalId: candidate.externalId,
    metaKind: candidate.metaKind,
    metaSource: candidate.source,
    metaReplyTargetId: candidate.replyTargetId,
    metaAccountId: candidate.accountId,
    metaPermalink: candidate.permalink || null,
    metaCreateTime: safeCreatedAt.toISOString(),
  };

  if (existing) {
    const prevJson = safeParseJson(existing.responseJson);
    const mergedJsonObj: Record<string, unknown> = {
      ...prevJson,
      ...metaFields,
    };
    const existingText = (prevJson.text || prevJson.replyText || '').trim();
    let changed = false;

    if (!existingText && candidate.existingReplyText) {
      mergedJsonObj.text = candidate.existingReplyText;
      mergedJsonObj.repliedAt = candidate.existingReplyTime || new Date().toISOString();
      mergedJsonObj.repliedBy =
        candidate.source === 'instagram' ? 'Instagram Business' : 'Facebook Page';
      mergedJsonObj.publishedToMeta = true;
      changed = true;
    }

    if (
      prevJson.metaReplyTargetId !== candidate.replyTargetId ||
      prevJson.metaPermalink !== (candidate.permalink || null)
    ) {
      changed = true;
    }

    if (changed || existing.comment !== candidate.comment) {
      const updatedRow = await db.review.update({
        where: { id: existing.id },
        data: {
          comment: candidate.comment || existing.comment,
          authorName: candidate.authorName || existing.authorName,
          rating: candidate.rating,
          externalUrl: candidate.permalink || existing.externalUrl,
          reviewUrl: existing.reviewUrl || dedupKey,
          responseJson: JSON.stringify(mergedJsonObj),
        },
      });
      return {
        review: updatedRow,
        isNew: false,
        updated: true,
        hasReply: Boolean(mergedJsonObj.text || mergedJsonObj.replyText),
      };
    }

    return {
      review: existing,
      isNew: false,
      updated: false,
      hasReply: Boolean(existingText),
    };
  }

  const initialRespObj: Record<string, unknown> = {
    ...metaFields,
    ...(candidate.existingReplyText
      ? {
          text: candidate.existingReplyText,
          repliedAt: candidate.existingReplyTime || safeCreatedAt.toISOString(),
          repliedBy: candidate.source === 'instagram' ? 'Instagram Business' : 'Facebook Page',
          publishedToMeta: true,
        }
      : {}),
  };

  const created = await db.review.create({
    data: {
      tenantId,
      authorName: candidate.authorName,
      rating: candidate.rating,
      comment: candidate.comment,
      source: candidate.source,
      status: 'published',
      externalUrl: candidate.permalink || null,
      reviewUrl: dedupKey,
      responseJson: JSON.stringify(initialRespObj),
      createdAt: safeCreatedAt,
    },
  });

  if (existingMap) {
    existingMap.set(dedupKey, created);
    existingMap.set(candidate.externalId, created);
  }

  return {
    review: created,
    isNew: true,
    updated: false,
    hasReply: Boolean(candidate.existingReplyText),
  };
}

/**
 * Sync Facebook Page Reviews/Recommendations, Facebook Page comments, and
 * Instagram Business comments into BGOS `Review`, optionally running AI Auto-Reply.
 */
export async function syncMetaReviewsForTenant(options: {
  tenantId: string;
}): Promise<SyncMetaReviewsResult> {
  const { tenantId } = options;

  const [socialRows, tenant, existingRows] = await Promise.all([
    db.socialAccount.findMany({
      where: {
        tenantId,
        platform: { in: ['facebook', 'instagram'] },
        isActive: true,
      },
      orderBy: { updatedAt: 'desc' },
    }),
    db.tenant.findUnique({
      where: { id: tenantId },
      select: { name: true, settingsJson: true },
    }),
    db.review
      .findMany({
        where: {
          tenantId,
          source: { in: ['facebook', 'instagram'] },
        },
        take: 500,
      })
      .catch(() => []),
  ]);

  if (!socialRows || socialRows.length === 0) {
    throw new MetaAccountsNotConnectedError();
  }

  const existingMap = new Map<string, any>();
  for (const row of existingRows) {
    if (row.reviewUrl) existingMap.set(row.reviewUrl, row);
    const parsed = safeParseJson(row.responseJson);
    if (typeof parsed.metaExternalId === 'string' && parsed.metaExternalId) {
      existingMap.set(parsed.metaExternalId, row);
      existingMap.set(`meta:${parsed.metaExternalId}`, row);
    }
  }

  const candidates: MetaReviewSyncCandidate[] = [];
  const missingScopesSet = new Set<string>();
  const errors: string[] = [];
  let facebookCount = 0;
  let instagramCount = 0;

  for (const row of socialRows) {
    const account = buildSocialAccountData(row);
    if (!account) continue;

    if (row.platform === 'facebook') {
      const [ratingsRes, commentsRes] = await Promise.all([
        fetchFacebookPageRatings(account),
        fetchFacebookPageComments(account),
      ]);

      if (ratingsRes.missingPermission) missingScopesSet.add(ratingsRes.missingPermission);
      if (ratingsRes.error && !ratingsRes.missingPermission) errors.push(ratingsRes.error);
      for (const r of ratingsRes.items) {
        facebookCount++;
        candidates.push({
          externalId: r.externalId,
          source: 'facebook',
          metaKind: 'facebook_rating',
          authorName: r.reviewerName,
          rating: r.rating,
          comment: r.comment,
          createdTime: r.createdTime,
          replyTargetId: r.replyTargetId,
          accountId: account.accountId,
          permalink: r.permalink,
          existingReplyText: r.existingReplyText,
          existingReplyTime: r.existingReplyTime,
        });
      }

      if (commentsRes.missingPermission) missingScopesSet.add(commentsRes.missingPermission);
      if (commentsRes.error && !commentsRes.missingPermission) errors.push(commentsRes.error);
      for (const c of commentsRes.items) {
        facebookCount++;
        candidates.push({
          externalId: c.externalId,
          source: 'facebook',
          metaKind: 'facebook_comment',
          authorName: c.authorName,
          rating: inferCommentRating(c.comment),
          comment: c.comment,
          createdTime: c.createdTime,
          replyTargetId: c.commentId,
          accountId: account.accountId,
          permalink: c.permalink,
          existingReplyText: c.existingReplyText,
          existingReplyTime: c.existingReplyTime,
        });
      }
    } else if (row.platform === 'instagram') {
      const igRes = await fetchInstagramComments(account);
      if (igRes.missingPermission) missingScopesSet.add(igRes.missingPermission);
      if (igRes.error && !igRes.missingPermission) errors.push(igRes.error);
      for (const c of igRes.items) {
        instagramCount++;
        candidates.push({
          externalId: c.externalId,
          source: 'instagram',
          metaKind: 'instagram_comment',
          authorName: c.authorUsername,
          rating: inferCommentRating(c.comment),
          comment: c.comment,
          createdTime: c.createdTime,
          replyTargetId: c.commentId,
          accountId: account.accountId,
          permalink: c.permalink,
          existingReplyText: c.existingReplyText,
          existingReplyTime: c.existingReplyTime,
        });
      }
    }
  }

  let newReviewsCount = 0;
  let updatedReviewsCount = 0;
  let autoRepliesCount = 0;

  const settings = safeParseJson(tenant?.settingsJson);
  const autoReplyReviews = settings.autoReplyReviews || {};
  const autoReplyEnabled = Boolean(autoReplyReviews.enabled);
  const autoPublish = autoReplyReviews.autoPublish !== false;
  const minRating =
    typeof autoReplyReviews.minRating === 'number' ? autoReplyReviews.minRating : 4;
  const replyLanguage = settings.replySettings?.replyLanguage || 'English';

  const unrepliedNew: Array<{ review: any; candidate: MetaReviewSyncCandidate }> = [];

  for (const candidate of candidates) {
    const res = await upsertMetaReviewCandidate(tenantId, candidate, existingMap);
    if (res.isNew) newReviewsCount++;
    else if (res.updated) updatedReviewsCount++;

    if (res.isNew && !res.hasReply && candidate.replyTargetId) {
      unrepliedNew.push({ review: res.review, candidate });
    }
  }

  if (autoReplyEnabled && autoPublish && unrepliedNew.length > 0) {
    const eligible = unrepliedNew.filter((item) => item.candidate.rating >= minRating).slice(0, 10);
    if (eligible.length > 0) {
      const reviewCtx = await resolveReviewBusinessContext(tenantId, {
        languageOverride: replyLanguage,
      }).catch(() => null);

      for (const item of eligible) {
        try {
          const generated = await generateReviewReplyDraft({
            tenantId,
            author: item.candidate.authorName,
            rating: item.candidate.rating,
            comment: item.candidate.comment,
            language: replyLanguage,
            timeoutMs: 7000,
            context: reviewCtx ?? undefined,
            variationSeed: item.review.id,
          });
          const pub = await publishMetaReply({
            tenantId,
            source: item.candidate.source,
            replyTargetId: item.candidate.replyTargetId!,
            accountId: item.candidate.accountId,
            message: generated.replyText,
          });
          if (pub.publishedToMeta) autoRepliesCount++;
          if (pub.missingPermission) missingScopesSet.add(pub.missingPermission);

          await db.review.update({
            where: { id: item.review.id },
            data: {
              responseJson: mergeReplyIntoResponseJson(item.review.responseJson, {
                text: generated.replyText,
                repliedAt: new Date().toISOString(),
                repliedBy: 'BGOS AI Reputation Agent',
                publishedToMeta: pub.publishedToMeta,
                metaReplyId: pub.metaReplyId,
                metaError: pub.metaError,
                keywords: generated.keywords,
              }),
            },
          });
        } catch (err) {
          console.warn('[sync-meta] auto-reply error:', err instanceof Error ? err.message : err);
        }
      }
    }
  }

  invalidateBootstrapCache(tenantId);

  return {
    totalFetched: candidates.length,
    newReviewsCount,
    updatedReviewsCount,
    autoRepliesCount,
    facebookCount,
    instagramCount,
    missingScopes: Array.from(missingScopesSet),
    errors,
  };
}
