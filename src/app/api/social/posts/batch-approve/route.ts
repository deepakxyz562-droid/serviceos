import { NextRequest, NextResponse } from 'next/server';
import { getAuthUser } from '@/lib/auth';
import { db } from '@/lib/db';
import { resolvePostApprovalStatus } from '@/lib/social/publisher';

export const dynamic = 'force-dynamic';

/**
 * POST /api/social/posts/batch-approve
 * Approves a batch of pending campaign/scheduled posts.
 * Filters strictly in JS because SupabaseDB strips `approvalStatus` from `where`.
 * Body: { postIds?: string[], approveAll?: boolean }
 */
export async function POST(request: NextRequest) {
  try {
    const user = await getAuthUser(request);
    if (!user || !user.tenantId) {
      return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
    }

    const tenantId = user.tenantId;
    const body = (await request.json().catch(() => ({}))) as {
      postIds?: string[];
      approveAll?: boolean;
    };

    const explicitIds =
      Array.isArray(body.postIds) && body.postIds.length > 0 && !body.approveAll
        ? body.postIds.filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
        : null;

    const candidates = await db.socialPost.findMany({
      where: {
        tenantId,
        status: { in: ['draft', 'scheduled'] },
        ...(explicitIds ? { id: { in: explicitIds } } : {}),
      },
      select: {
        id: true,
        status: true,
        approvalStatus: true,
        gbpOfferData: true,
        scheduledAt: true,
      },
      take: 250,
    });

    const toApprove = candidates.filter((post) => {
      const resolved = resolvePostApprovalStatus(post);
      if (explicitIds) {
        return resolved !== 'rejected' && resolved !== 'approved';
      }
      return resolved === 'pending';
    });

    if (toApprove.length === 0) {
      return NextResponse.json({
        success: true,
        approvedCount: 0,
        message: 'No pending posts matched for approval.',
      });
    }

    let approvedCount = 0;
    for (const post of toApprove) {
      let offerObj: Record<string, unknown> = {};
      try {
        if (typeof post.gbpOfferData === 'string') {
          offerObj = JSON.parse(post.gbpOfferData) || {};
        } else if (post.gbpOfferData && typeof post.gbpOfferData === 'object') {
          offerObj = { ...(post.gbpOfferData as Record<string, unknown>) };
        }
      } catch {
        offerObj = {};
      }
      offerObj.approvalStatus = 'approved';

      const res = await db.socialPost.updateMany({
        where: {
          id: post.id,
          tenantId,
          status: { in: ['draft', 'scheduled'] },
        },
        data: {
          approvalStatus: 'approved',
          status: post.scheduledAt ? 'scheduled' : post.status,
          gbpOfferData: JSON.stringify(offerObj),
        },
      });
      if (res.count > 0) approvedCount++;
    }

    return NextResponse.json({
      success: true,
      approvedCount,
      message: `Successfully approved ${approvedCount} post${approvedCount === 1 ? '' : 's'} for publishing.`,
    });
  } catch (error) {
    console.error('[POST /api/social/posts/batch-approve] Error:', error);
    return NextResponse.json({ error: 'Failed to approve posts' }, { status: 500 });
  }
}
