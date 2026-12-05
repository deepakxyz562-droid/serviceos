import { NextRequest, NextResponse } from 'next/server';
import { getAuthUser } from '@/lib/auth';
import { requireBgosEntitled } from '@/lib/bgos-entitlement';
import { db } from '@/lib/db';
import {
  generateReviewReplyDraft,
  ReviewReplyGenerationError,
} from '@/lib/reviews/generate-reply';
import { InvalidReviewRatingError } from '@/lib/reviews/reply-prompt';

export const dynamic = 'force-dynamic';

/**
 * POST /api/reviews/draft
 * Generate a business-grounded AI reply draft for a single customer review
 * using verified GBP/Brand/Services context (without publishing).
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
    const reviewId = typeof body.reviewId === 'string' ? body.reviewId.trim() : '';

    let authorName = typeof body.authorName === 'string' ? body.authorName.trim() : '';
    let comment = typeof body.comment === 'string' ? body.comment.trim() : '';
    let rating: number | undefined;

    if (body.rating !== undefined && body.rating !== null) {
      if (
        typeof body.rating !== 'number' ||
        !Number.isFinite(body.rating) ||
        body.rating < 1 ||
        body.rating > 5
      ) {
        return NextResponse.json(
          { error: 'A valid star rating between 1 and 5 is required.' },
          { status: 400 },
        );
      }
      rating = body.rating;
    }

    if (reviewId && (!authorName || rating === undefined || !comment)) {
      const reviewRow = await db.review
        .findFirst({
          where: { id: reviewId, tenantId: user.tenantId },
          select: { authorName: true, rating: true, comment: true },
        })
        .catch(() => null);
      if (reviewRow) {
        if (!authorName && reviewRow.authorName) authorName = reviewRow.authorName;
        if (rating === undefined && typeof reviewRow.rating === 'number') rating = reviewRow.rating;
        if (!comment && reviewRow.comment) comment = reviewRow.comment;
      }
    }

    if (rating === undefined || !Number.isFinite(rating) || rating < 1 || rating > 5) {
      return NextResponse.json(
        { error: 'A valid star rating between 1 and 5 is required to draft a review reply.' },
        { status: 400 },
      );
    }

    const variationSeed = body.regenerate
      ? Date.now()
      : typeof body.variationSeed === 'string' || typeof body.variationSeed === 'number'
        ? body.variationSeed
        : reviewId || undefined;

    const result = await generateReviewReplyDraft({
      tenantId: user.tenantId,
      author: authorName || 'Valued Customer',
      rating,
      comment,
      language: typeof body.language === 'string' ? body.language : undefined,
      salutation: typeof body.salutation === 'string' ? body.salutation : undefined,
      replyLength: typeof body.replyLength === 'string' ? (body.replyLength as any) : undefined,
      variationSeed,
    });

    return NextResponse.json({
      success: true,
      replyText: result.replyText,
      draft: result.replyText,
      caption: result.replyText,
      sentiment: result.sentiment,
      deliveryModel: result.deliveryModel,
      resolvedCity: result.resolvedCity || null,
      category: result.category,
      businessName: result.businessName,
      keywords: result.keywords,
    });
  } catch (error: unknown) {
    if (error instanceof InvalidReviewRatingError) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    if (error instanceof ReviewReplyGenerationError) {
      return NextResponse.json(
        { error: error.message, reasons: error.reasons },
        { status: 502 },
      );
    }
    console.error('[reviews/draft] POST error:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to generate AI review draft' },
      { status: 500 },
    );
  }
}
