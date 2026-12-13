import { googleReplyState } from '@/lib/social/review-state';
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getAuthUser } from '@/lib/auth';
import { requireBgosEntitled } from '@/lib/bgos-entitlement';
import { replyToGoogleBusinessReview } from '@/lib/social/adapters/googlebusiness';
import {
  generateReviewReplyDraft,
  resolveReviewBusinessContext,
} from '@/lib/reviews/generate-reply';
import { mergeReplyIntoResponseJson } from '@/lib/reviews/report-review-shared';
import { publishMetaReply } from '@/lib/reviews/sync-meta-service';

export const dynamic = 'force-dynamic';

/**
 * GET /api/reviews/auto-reply
 * Returns current review auto-reply configuration & count of unreplied reviews.
 */
export async function GET(request: NextRequest) {
  try {
    const user = await getAuthUser(request);
    if (!user || !user.tenantId) {
      return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
    }

    const tenant = await db.tenant.findUnique({
      where: { id: user.tenantId },
      select: { settingsJson: true, name: true },
    });

    let settings: Record<string, any> = {};
    try {
      settings = JSON.parse(tenant?.settingsJson || '{}');
    } catch {}

    const autoReplyReviews = settings.autoReplyReviews || {};
    const enabled = autoReplyReviews.enabled ?? false;
    const autoPublish = autoReplyReviews.autoPublish ?? true;
    const minRating = typeof autoReplyReviews.minRating === 'number' ? autoReplyReviews.minRating : 4;

    const unrepliedReviews = await db.review.findMany({
      where: {
        tenantId: user.tenantId,
        AND: [
          { NOT: { responseJson: { contains: '"text":' } } },
          { NOT: { responseJson: { contains: '"replyText":' } } },
        ],
      },
      select: { id: true, rating: true, responseJson: true },
    });

    const pendingCount = unrepliedReviews.filter((r) => {
      try {
        const parsed = typeof r.responseJson === 'string' ? JSON.parse(r.responseJson || '{}') : (r.responseJson || {});
        if (parsed.text || parsed.replyText) return false;
        if (parsed.moderationState === 'PENDING') return false;
        return true;
      } catch {
        return true;
      }
    }).length;

    return NextResponse.json({
      enabled,
      autoPublish,
      minRating,
      pendingCount,
      language: settings.replySettings?.replyLanguage || 'English',
      tone: settings.replySettings?.tone || 'Warm, professional, SEO-optimized',
    });
  } catch (err: unknown) {
    console.error('[reviews/auto-reply] GET error:', err);
    return NextResponse.json({ error: 'Failed to fetch auto-reply status' }, { status: 500 });
  }
}

/**
 * PATCH /api/reviews/auto-reply
 * Updates review auto-reply and auto-publish settings for the tenant.
 */
export async function PATCH(request: NextRequest) {
  try {
    const user = await getAuthUser(request);
    if (!user || !user.tenantId) {
      return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
    }

    const body = await request.json().catch(() => ({}));
    const tenant = await db.tenant.findUnique({
      where: { id: user.tenantId },
      select: { settingsJson: true },
    });

    let settings: Record<string, any> = {};
    try {
      settings = JSON.parse(tenant?.settingsJson || '{}');
    } catch {}

    const currentAutoReply = settings.autoReplyReviews || {};
    const updatedAutoReply = {
      ...currentAutoReply,
      ...(typeof body.enabled === 'boolean' ? { enabled: body.enabled } : {}),
      ...(typeof body.autoPublish === 'boolean' ? { autoPublish: body.autoPublish } : {}),
      ...(typeof body.minRating === 'number' ? { minRating: body.minRating } : {}),
      updatedAt: new Date().toISOString(),
    };

    settings.autoReplyReviews = updatedAutoReply;

    await db.tenant.update({
      where: { id: user.tenantId },
      data: { settingsJson: JSON.stringify(settings) },
    });

    return NextResponse.json({
      success: true,
      settings: updatedAutoReply,
      message: updatedAutoReply.enabled
        ? updatedAutoReply.autoPublish
          ? 'AI Auto-Reply & Publish enabled'
          : 'AI Auto-Reply enabled (drafts only)'
        : 'AI Auto-Reply disabled',
    });
  } catch (err: unknown) {
    console.error('[reviews/auto-reply] PATCH error:', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to update auto-reply settings' },
      { status: 500 }
    );
  }
}

/**
 * POST /api/reviews/auto-reply
 * Auto-replies to pending customer reviews using AI.
 * Attempts direct Google Business Profile publishing; if direct sync is pending/quota-blocked,
 * safely saves the generated reply locally and marks it ready for 1-tap Google Maps posting.
 */
export async function POST(request: NextRequest) {
  try {
    const user = await getAuthUser(request);
    if (!user || !user.tenantId) {
      return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
    }
    const gate = await requireBgosEntitled(user);
    if (!gate.ok) return gate.response;

    const body = await request.json().catch(() => ({}));
    const targetReviewIds: string[] | undefined = Array.isArray(body.reviewIds)
      ? (body.reviewIds as unknown[]).filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
      : typeof body.reviewId === 'string' && body.reviewId.trim().length > 0
      ? [body.reviewId.trim()]
      : undefined;

    const hasExplicitTargets = Boolean(targetReviewIds && targetReviewIds.length > 0);

    const tenant = await db.tenant.findUnique({
      where: { id: user.tenantId },
      select: {
        settingsJson: true,
      },
    });

    let settings: Record<string, any> = {};
    try {
      settings = JSON.parse(tenant?.settingsJson || '{}');
    } catch {}

    const autoReplyReviews = settings.autoReplyReviews || {};
    const minRating =
      typeof body.minRating === 'number'
        ? body.minRating
        : typeof autoReplyReviews.minRating === 'number'
        ? autoReplyReviews.minRating
        : 4;

    const replyLanguage = body.language || settings.replySettings?.replyLanguage || 'English';

    const whereClause: Record<string, any> = {
      tenantId: user.tenantId,
    };
    if (hasExplicitTargets) {
      whereClause.id = targetReviewIds!.length === 1 ? targetReviewIds![0] : { in: targetReviewIds };
    } else {
      whereClause.AND = [
        { NOT: { responseJson: { contains: '"text":' } } },
        { NOT: { responseJson: { contains: '"replyText":' } } },
      ];
    }

    const reviews = await db.review.findMany({
      where: whereClause,
      orderBy: { createdAt: 'desc' },
      take: hasExplicitTargets ? targetReviewIds!.length : 50,
    });

    // Filter to unreplied reviews matching the criteria
    const toReply = reviews.filter((r) => {
      let hasReply = false;
      let isModerationPending = false;
      try {
        const parsed = typeof r.responseJson === 'string' ? JSON.parse(r.responseJson || '{}') : (r.responseJson || {});
        hasReply = Boolean(parsed.text || parsed.replyText);
        isModerationPending = parsed.moderationState === 'PENDING';
      } catch {
        hasReply = false;
      }
      if (hasReply || isModerationPending) return false;
      if (hasExplicitTargets) return true; // Explicitly selected by user
      return (r.rating || 5) >= minRating;
    });

    if (toReply.length === 0) {
      return NextResponse.json({
        success: true,
        processedCount: 0,
        publishedCount: 0,
        localCount: 0,
        reviews: [],
        message: 'No pending reviews met the auto-reply criteria.',
      });
    }

    const reviewCtx = await resolveReviewBusinessContext(user.tenantId, {
      languageOverride: replyLanguage,
    });
    const googleAccount = reviewCtx.googleAccount;
    const reviewSeoKeywords = reviewCtx.seoKeywords;

    let processedCount = 0;
    const processedReviews: Array<{
      id: string;
      replyText: string;
      publishedToGoogle: boolean;
      publishedToMeta?: boolean;
    }> = [];

    const processReview = async (review: (typeof toReply)[0]) => {
      try {
        if (
          typeof review.rating !== 'number' ||
          !Number.isFinite(review.rating) ||
          review.rating < 1 ||
          review.rating > 5
        ) {
          console.warn(`[reviews/auto-reply] Skipping review ${review.id} due to invalid rating:`, review.rating);
          return null;
        }
        const author = review.authorName || 'Valued Customer';
        const rating = review.rating;
        const comment = review.comment || '';

        const generated = await generateReviewReplyDraft({
          tenantId: user.tenantId!,
          author,
          rating,
          comment,
          language: replyLanguage,
          timeoutMs: 7000,
          context: reviewCtx,
          variationSeed: review.id,
        });
        const replyText = generated.replyText;

        let parsedMeta: Record<string, any> = {};
        try {
          parsedMeta =
            typeof review.responseJson === 'string'
              ? JSON.parse(review.responseJson || '{}')
              : (review.responseJson || {});
        } catch {}

        let publishedToGoogle = false;
        let publishedToMeta = false;
        let metaReplyId: string | undefined;
        let metaError: string | null = null;
        let moderationState: string | undefined;
        let googleError: string | null = null;
        let mapsUrl = review.reviewUrl || (review as any).externalUrl || parsedMeta?.metaPermalink || null;
        if (googleAccount?.metadata) {
          const meta = googleAccount.metadata as Record<string, any>;
          if (meta?.mapsUri && !mapsUrl) {
            mapsUrl = meta.mapsUri;
          }
        }

        if (
          (review.source === 'facebook' || review.source === 'instagram') &&
          typeof parsedMeta?.metaReplyTargetId === 'string' &&
          parsedMeta.metaReplyTargetId.trim()
        ) {
          const metaRes = await publishMetaReply({
            tenantId: user.tenantId!,
            source: review.source,
            replyTargetId: parsedMeta.metaReplyTargetId.trim(),
            accountId: typeof parsedMeta.metaAccountId === 'string' ? parsedMeta.metaAccountId : undefined,
            message: replyText,
          });
          publishedToMeta = metaRes.publishedToMeta;
          metaReplyId = metaRes.metaReplyId;
          metaError = metaRes.metaError;
        } else if (googleAccount && review.googleReviewId) {
          try {
            const result = await replyToGoogleBusinessReview(googleAccount, review.googleReviewId, replyText);
            moderationState = result.reviewReplyState;
            publishedToGoogle = googleReplyState(moderationState).publishedToGoogle;
          } catch (syncErr: unknown) {
            const msg = syncErr instanceof Error ? syncErr.message : String(syncErr);
            console.warn(`[reviews/auto-reply] Direct Google sync failed for review ${review.id}:`, msg);
            googleError = msg;
          }
        } else if (!googleAccount && review.source === 'google') {
          googleError = 'Google Business Profile account not linked';
        }

        const replyPayload = {
          text: replyText,
          repliedAt: new Date().toISOString(),
          repliedBy: 'BGOS AI Reputation Agent',
          publishedToGoogle,
          ...(review.source === 'facebook' || review.source === 'instagram'
            ? {
                publishedToMeta,
                metaReplyId,
                metaError,
              }
            : {}),
          moderationState,
          googleError,
          mapsUrl,
          keywords: generated.keywords,
        };

        await db.review.update({
          where: { id: review.id },
          data: {
            responseJson: mergeReplyIntoResponseJson(review.responseJson, replyPayload),
            status: review.googleReviewId ? googleReplyState(moderationState).status : 'published',
          },
        });

        return {
          id: review.id,
          replyText,
          publishedToGoogle,
          publishedToMeta,
        };
      } catch (itemErr) {
        console.error(`[reviews/auto-reply] Error processing review ${review.id}:`, itemErr);
        return null;
      }
    };

    // Process reviews concurrently to prevent serial waterfall timeouts
    const results = await Promise.all(toReply.map(processReview));
    for (const res of results) {
      if (res) {
        processedCount++;
        processedReviews.push(res);
      }
    }

    // Also persist autoReplyReviews: { enabled: true } in tenant settings
    if (body.enabled !== undefined) {
      settings.autoReplyReviews = {
        ...autoReplyReviews,
        enabled: Boolean(body.enabled),
        minRating,
        updatedAt: new Date().toISOString(),
      };
      await db.tenant.update({
        where: { id: user.tenantId },
        data: { settingsJson: JSON.stringify(settings) },
      });
    }

    const publishedCount = processedReviews.filter(
      (r) => r.publishedToGoogle || r.publishedToMeta,
    ).length;
    const localCount = processedReviews.length - publishedCount;

    let responseMessage: string;
    if (processedCount === 0) {
      responseMessage = 'No pending reviews met the auto-reply criteria.';
    } else if (publishedCount > 0 && localCount === 0) {
      responseMessage = `Successfully published ${publishedCount} AI review ${publishedCount === 1 ? 'reply' : 'replies'} to Google Maps.`;
    } else if (publishedCount > 0 && localCount > 0) {
      responseMessage = `Processed ${processedCount} AI replies: ${publishedCount} published to Google Maps, ${localCount} saved in BGOS.`;
    } else {
      responseMessage = `Generated and saved ${localCount} AI ${localCount === 1 ? 'reply' : 'replies'} in BGOS.`;
    }

    return NextResponse.json({
      success: true,
      processedCount,
      publishedCount,
      localCount,
      reviews: processedReviews,
      message: responseMessage,
    });
  } catch (error: unknown) {
    console.error('[reviews/auto-reply] POST error:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to process AI auto-replies' },
      { status: 500 },
    );
  }
}
