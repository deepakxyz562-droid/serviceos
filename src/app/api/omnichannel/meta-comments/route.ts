import { NextResponse } from 'next/server';
import { getAuthUser } from '@/lib/auth';
import { db } from '@/lib/db';
import { toISOString } from '@/lib/utils';

export const dynamic = 'force-dynamic';

/**
 * GET /api/omnichannel/meta-comments
 * Lists Instagram & Facebook comments with connected account attribution,
 * post/reel permalink, reply text, and auto-reply status.
 */
export async function GET() {
  try {
    const authUser = await getAuthUser();
    if (!authUser?.tenantId) {
      return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
    }

    const [rows, accounts, tenant] = await Promise.all([
      db.review
        .findMany({
          where: {
            tenantId: authUser.tenantId,
            source: { in: ['facebook', 'instagram'] },
          },
          orderBy: { createdAt: 'desc' },
          take: 100,
          select: {
            id: true,
            source: true,
            authorName: true,
            rating: true,
            comment: true,
            status: true,
            externalUrl: true,
            responseJson: true,
            createdAt: true,
          },
        })
        .catch(() => []),
      db.socialAccount
        .findMany({
          where: {
            tenantId: authUser.tenantId,
            platform: { in: ['facebook', 'instagram'] },
            isActive: true,
          },
          select: {
            id: true,
            platform: true,
            accountId: true,
            accountName: true,
          },
        })
        .catch(() => []),
      db.tenant
        .findUnique({
          where: { id: authUser.tenantId },
          select: { settingsJson: true },
        })
        .catch(() => null),
    ]);

    const accountNameById = new Map<string, string>();
    for (const acc of accounts) {
      if (acc.accountId) {
        accountNameById.set(acc.accountId, acc.accountName || acc.platform);
      }
    }

    let autoReplyEnabled = false;
    try {
      const settings = JSON.parse(tenant?.settingsJson || '{}') || {};
      autoReplyEnabled = Boolean(settings.metaCommentAutoReply);
    } catch {}

    const comments = rows.map((r) => {
      let meta: Record<string, unknown> = {};
      try {
        meta = r.responseJson ? JSON.parse(r.responseJson) : {};
      } catch {}

      const accountId =
        typeof meta.metaAccountId === 'string'
          ? meta.metaAccountId
          : typeof meta.accountId === 'string'
            ? meta.accountId
            : null;
      const accountName = accountId ? accountNameById.get(accountId) || null : null;
      const replyText = typeof meta.text === 'string' && meta.text.trim() ? meta.text : null;

      return {
        id: r.id,
        source: r.source,
        metaKind: String(
          meta.metaKind || (r.source === 'instagram' ? 'instagram_comment' : 'facebook_comment'),
        ),
        accountId,
        accountName,
        authorName: r.authorName || 'Customer',
        rating: r.rating,
        comment: r.comment || '',
        status: r.status,
        responseText: replyText,
        respondedAt: typeof meta.repliedAt === 'string' ? meta.repliedAt : null,
        publishedToMeta: Boolean(meta.publishedToMeta),
        metaError: typeof meta.metaError === 'string' ? meta.metaError : null,
        permalink:
          typeof meta.metaPermalink === 'string'
            ? meta.metaPermalink
            : typeof meta.permalink === 'string'
              ? meta.permalink
              : r.externalUrl || null,
        createdAt: toISOString(r.createdAt),
      };
    });

    return NextResponse.json({
      comments,
      accounts,
      autoReplyEnabled,
    });
  } catch (err) {
    console.error('[omnichannel/meta-comments] GET failed:', err);
    return NextResponse.json({ error: 'Failed to load Meta comments' }, { status: 500 });
  }
}
