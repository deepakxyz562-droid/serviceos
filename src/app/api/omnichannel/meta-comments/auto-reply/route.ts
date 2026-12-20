import { NextRequest, NextResponse } from 'next/server';
import { getAuthUser } from '@/lib/auth';
import { db } from '@/lib/db';
import { generateReviewReplyDraft } from '@/lib/reviews/generate-reply';
import { publishMetaReply } from '@/lib/reviews/sync-meta-service';

export const dynamic = 'force-dynamic';

/**
 * POST /api/omnichannel/meta-comments/auto-reply
 * Actions:
 *  - { action: 'toggle', enabled: boolean } -> toggle automatic replies on new IG/FB comments
 *  - { action: 'reply_one', commentId: string } -> AI-generate & publish reply to 1 comment
 *  - { action: 'reply_all' } -> AI-generate & publish replies to all unreplied IG/FB comments
 */
export async function POST(request: NextRequest) {
  try {
    const authUser = await getAuthUser();
    if (!authUser?.tenantId) {
      return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
    }

    const body = (await request.json().catch(() => ({}))) as {
      action?: 'toggle' | 'reply_one' | 'reply_all';
      enabled?: boolean;
      commentId?: string;
    };

    if (body.action === 'toggle') {
      const tenant = await db.tenant.findUnique({
        where: { id: authUser.tenantId },
        select: { settingsJson: true },
      });
      let settings: Record<string, any> = {};
      try {
        settings = JSON.parse(tenant?.settingsJson || '{}') || {};
      } catch {}
      settings.metaCommentAutoReply = Boolean(body.enabled);
      if (settings.metaReplyFlows?.comment) {
        settings.metaReplyFlows.comment.mode = body.enabled ? 'ai_and_dm' : 'manual';
      }
      await db.tenant.update({
        where: { id: authUser.tenantId },
        data: { settingsJson: JSON.stringify(settings) },
      });
      return NextResponse.json({ ok: true, autoReplyEnabled: settings.metaCommentAutoReply });
    }

    const brand = await db.brandProfile
      .findUnique({
        where: { tenantId: authUser.tenantId },
        select: { businessName: true, industry: true },
      })
      .catch(() => null);
    const businessName = brand?.businessName || 'Our Business';

    const targets = await db.review.findMany({
      where: {
        tenantId: authUser.tenantId,
        source: { in: ['facebook', 'instagram'] },
        ...(body.action === 'reply_one' && body.commentId ? { id: body.commentId } : {}),
      },
      orderBy: { createdAt: 'desc' },
      take: body.action === 'reply_one' ? 1 : 30,
    });

    let repliedCount = 0;
    let publishedCount = 0;
    const errors: string[] = [];

    for (const review of targets) {
      let meta: Record<string, unknown> = {};
      try {
        meta = review.responseJson ? JSON.parse(review.responseJson) : {};
      } catch {}

      if (body.action !== 'reply_one' && typeof meta.text === 'string' && meta.text.trim()) {
        continue;
      }

      const replyTargetId = String(meta.metaReplyTargetId || meta.replyTargetId || '').trim();
      const accountId =
        typeof meta.metaAccountId === 'string'
          ? meta.metaAccountId
          : typeof meta.accountId === 'string'
            ? meta.accountId
            : null;
      const source = review.source === 'instagram' ? 'instagram' : 'facebook';

      const replyText = await generateReviewReplyDraft({
        businessName,
        industry: brand?.industry,
        authorName: review.authorName || 'Customer',
        rating: review.rating || 5,
        comment: review.comment || '',
        source,
      });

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

      if (metaError) errors.push(metaError);
      if (publishedToMeta) publishedCount += 1;

      await db.review.update({
        where: { id: review.id },
        data: {
          status: publishedToMeta ? 'published' : 'replied',
          responseJson: JSON.stringify({
            ...meta,
            text: replyText,
            repliedAt: new Date().toISOString(),
            repliedBy: 'AI Auto-Reply',
            publishedToMeta,
            metaError,
            repliedFrom: 'omnichannel_inbox_ai',
          }),
        },
      });
      repliedCount += 1;
    }

    return NextResponse.json({
      ok: true,
      repliedCount,
      publishedCount,
      errors,
    });
  } catch (err) {
    console.error('[omnichannel/meta-comments/auto-reply] failed:', err);
    return NextResponse.json({ error: 'Auto-reply failed' }, { status: 500 });
  }
}
