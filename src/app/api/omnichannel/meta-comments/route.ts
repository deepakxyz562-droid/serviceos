import { NextResponse } from 'next/server';
import { getAuthUser } from '@/lib/auth';
import { db } from '@/lib/db';
import { toISOString } from '@/lib/utils';

export const dynamic = 'force-dynamic';

/**
 * GET /api/omnichannel/meta-comments
 * Lists Instagram & Facebook comments directly for the Omnichannel Inbox
 * (no redirect to Reviews required).
 */
export async function GET() {
  try {
    const authUser = await getAuthUser();
    if (!authUser?.tenantId) {
      return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
    }

    const rows = await db.review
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
          responseText: true,
          respondedAt: true,
          responseJson: true,
          createdAt: true,
        },
      })
      .catch(() => []);

    const comments = rows.map((r) => {
      let meta: Record<string, unknown> = {};
      try {
        meta = r.responseJson ? JSON.parse(r.responseJson) : {};
      } catch {}
      return {
        id: r.id,
        source: r.source,
        metaKind: String(meta.metaKind || (r.source === 'instagram' ? 'instagram_comment' : 'facebook_comment')),
        authorName: r.authorName || 'Customer',
        rating: r.rating,
        comment: r.comment || '',
        status: r.status,
        responseText: r.responseText || null,
        respondedAt: r.respondedAt ? toISOString(r.respondedAt) : null,
        permalink: typeof meta.permalink === 'string' ? meta.permalink : null,
        createdAt: toISOString(r.createdAt),
      };
    });

    return NextResponse.json({ comments });
  } catch (err) {
    console.error('[omnichannel/meta-comments] GET failed:', err);
    return NextResponse.json({ error: 'Failed to load Meta comments' }, { status: 500 });
  }
}
