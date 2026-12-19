import { NextRequest, NextResponse } from 'next/server';
import { getAuthUser } from '@/lib/auth';
import { db } from '@/lib/db';
import { publishMetaReply } from '@/lib/reviews/sync-meta-service';

export const dynamic = 'force-dynamic';

/**
 * POST /api/omnichannel/meta-comments/[id]/reply
 * Replies publicly to an Instagram or Facebook comment directly from Inbox.
 */
export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const authUser = await getAuthUser();
    if (!authUser?.tenantId) {
      return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
    }

    const { id } = await context.params;
    const body = (await request.json().catch(() => ({}))) as { message?: string };
    const replyText = (body.message || '').trim();
    if (!replyText) {
      return NextResponse.json({ error: 'Reply message is required' }, { status: 400 });
    }

    const review = await db.review.findFirst({
      where: {
        id,
        tenantId: authUser.tenantId,
        source: { in: ['facebook', 'instagram'] },
      },
    });
    if (!review) {
      return NextResponse.json({ error: 'Comment not found' }, { status: 404 });
    }

    let meta: Record<string, unknown> = {};
    try {
      meta = review.responseJson ? JSON.parse(review.responseJson) : {};
    } catch {}
    const replyTargetId = String(meta.metaReplyTargetId || meta.replyTargetId || '').trim();
    const accountId =
      typeof meta.metaAccountId === 'string'
        ? meta.metaAccountId
        : typeof meta.accountId === 'string'
          ? meta.accountId
          : null;
    const source = review.source === 'instagram' ? 'instagram' : 'facebook';

    let publishedToMeta = false;
    let metaError: string | null = null;
    if (replyTargetId) {
      const pubRes = await publishMetaReply({
        tenantId: authUser.tenantId,
        source,
        replyTargetId,
        accountId,
        message: replyText,
      });
      publishedToMeta = pubRes.publishedToMeta;
      metaError = pubRes.metaError;
    } else {
      metaError = 'Missing Meta comment target ID';
    }

    const repliedAtIso = new Date().toISOString();
    const updated = await db.review.update({
      where: { id: review.id },
      data: {
        status: publishedToMeta ? 'published' : 'replied',
        responseJson: JSON.stringify({
          ...meta,
          text: replyText,
          repliedAt: repliedAtIso,
          repliedBy: authUser.email || authUser.id,
          publishedToMeta,
          metaError,
          repliedFrom: 'omnichannel_inbox',
        }),
      },
      select: { id: true, status: true, responseJson: true },
    });

    return NextResponse.json({
      ok: true,
      publishedToMeta,
      metaError,
      comment: {
        id: updated.id,
        status: updated.status,
        responseText: replyText,
        respondedAt: repliedAtIso,
      },
    });
  } catch (err) {
    console.error('[omnichannel/meta-comments/reply] failed:', err);
    return NextResponse.json({ error: 'Failed to reply to comment' }, { status: 500 });
  }
}
