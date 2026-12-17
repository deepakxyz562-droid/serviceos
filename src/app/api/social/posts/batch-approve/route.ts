import { NextRequest, NextResponse } from 'next/server';
import { getAuthUser } from '@/lib/auth';
import { approvePendingSocialPosts } from '@/lib/social/approve-posts';

export const dynamic = 'force-dynamic';

/**
 * POST /api/social/posts/batch-approve
 * Approves a batch of pending campaign/scheduled/draft posts in one click
 * and transitions them to `status: 'scheduled'` + `approvalStatus: 'approved'`.
 * Body: { postIds?: string[], approveAll?: boolean }
 */
export async function POST(request: NextRequest) {
  try {
    const user = await getAuthUser(request);
    if (!user || !user.tenantId) {
      return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
    }

    const body = (await request.json().catch(() => ({}))) as {
      postIds?: string[];
      approveAll?: boolean;
    };

    const explicitIds =
      Array.isArray(body.postIds) && body.postIds.length > 0 && !body.approveAll
        ? body.postIds.filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
        : null;

    const { approvedCount, approvedIds } = await approvePendingSocialPosts({
      tenantId: user.tenantId,
      explicitIds,
    });

    if (approvedCount === 0) {
      return NextResponse.json({
        success: true,
        approvedCount: 0,
        approvedIds: [],
        message: 'No pending posts matched for approval.',
      });
    }

    return NextResponse.json({
      success: true,
      approvedCount,
      approvedIds,
      message: `Successfully approved ${approvedCount} post${approvedCount === 1 ? '' : 's'} and moved to Scheduled.`,
    });
  } catch (error) {
    console.error('[POST /api/social/posts/batch-approve] Error:', error);
    return NextResponse.json({ error: 'Failed to approve posts' }, { status: 500 });
  }
}
