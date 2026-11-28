import { NextRequest, NextResponse } from 'next/server';
import { getAuthUser } from '@/lib/auth';
import { requireBgosEntitled } from '@/lib/bgos-entitlement';
import { db } from '@/lib/db';
import { generateReviewReplyDraft } from '@/lib/reviews/generate-reply';

export const dynamic = 'force-dynamic';

/**
 * POST /api/reviews/draft
 * Generate an industry-grounded AI reply draft for a single customer review
 * using the tenant's verified GBP/Brand/Services context (without publishing).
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
    let rating = typeof body.rating === 'number' && Number.isFinite(body.rating) ? body.rating : undefined;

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

    const result = await generateReviewReplyDraft({
      tenantId: user.tenantId,
      author: authorName || 'Valued Customer',
      rating: rating ?? 5,
      comment,
      language: typeof body.language === 'string' ? body.language : undefined,
      salutation: typeof body.salutation === 'string' ? body.salutation : undefined,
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
    console.error('[reviews/draft] POST error:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to generate AI review draft' },
      { status: 500 },
    );
  }
}
