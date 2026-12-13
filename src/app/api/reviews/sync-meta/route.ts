import { NextRequest, NextResponse } from 'next/server';
import { getAuthUser } from '@/lib/auth';
import { requireBgosEntitled } from '@/lib/bgos-entitlement';
import {
  MetaAccountsNotConnectedError,
  syncMetaReviewsForTenant,
} from '@/lib/reviews/sync-meta-service';

export const dynamic = 'force-dynamic';

/**
 * POST /api/reviews/sync-meta
 * Sync Facebook Page Reviews/Recommendations, Facebook Page comments,
 * and Instagram Business comments into BGOS Reviews, optionally running AI Auto-Reply.
 */
export async function POST(request: NextRequest) {
  try {
    const user = await getAuthUser(request);
    if (!user || !user.tenantId) {
      return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
    }

    const gate = await requireBgosEntitled(user);
    if (!gate.ok) return gate.response;

    const result = await syncMetaReviewsForTenant({
      tenantId: user.tenantId,
    });

    const parts = [
      `Synced ${result.totalFetched} items from Meta`,
      `FB: ${result.facebookCount}`,
      `IG: ${result.instagramCount}`,
      `${result.newReviewsCount} new`,
    ];
    if (result.autoRepliesCount > 0) {
      parts.push(`${result.autoRepliesCount} auto-replied`);
    }

    return NextResponse.json({
      success: true,
      ...result,
      message: `${parts.join(' • ')}.`,
    });
  } catch (error: unknown) {
    if (error instanceof MetaAccountsNotConnectedError) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    console.error('[reviews/sync-meta] POST error:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to sync Facebook & Instagram reviews' },
      { status: 500 },
    );
  }
}
