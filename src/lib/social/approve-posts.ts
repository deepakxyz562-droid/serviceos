import { db } from '@/lib/db';
import { resolvePostApprovalStatus } from '@/lib/social/publisher';

export interface BatchApproveResult {
  approvedCount: number;
  approvedIds: string[];
}

/**
 * Shared helper for 1-click "Approve All" (used by /api/social/posts/batch-approve
 * and /api/gbp/growth-actions approve_segment=posts).
 *
 * Ensures every approved post transitions to `status: 'scheduled'` with both
 * `approvalStatus: 'approved'` and `gbpOfferData.approvalStatus = 'approved'`,
 * and assigns a valid `scheduledAt` if none was set yet so it appears in
 * Scheduled lists and is eligible for due publishing.
 */
export async function approvePendingSocialPosts(options: {
  tenantId: string;
  explicitIds?: string[] | null;
  limit?: number;
}): Promise<BatchApproveResult> {
  const { tenantId, explicitIds, limit = 250 } = options;

  const candidates = await db.socialPost.findMany({
    where: {
      tenantId,
      status: { in: ['draft', 'scheduled', 'pending', 'pending_approval'] },
      ...(explicitIds && explicitIds.length > 0 ? { id: { in: explicitIds } } : {}),
    },
    select: {
      id: true,
      status: true,
      approvalStatus: true,
      gbpOfferData: true,
      scheduledAt: true,
    },
    orderBy: { createdAt: 'asc' },
    take: limit,
  });

  const toApprove = candidates.filter((post) => {
    const resolved = resolvePostApprovalStatus(post);
    if (explicitIds && explicitIds.length > 0) {
      return resolved !== 'rejected' && resolved !== 'approved';
    }
    // Approve any post that is pending approval OR still sitting in draft/pending status
    return resolved === 'pending' || post.status === 'draft' || post.status === 'pending';
  });

  if (toApprove.length === 0) {
    return { approvedCount: 0, approvedIds: [] };
  }

  const baseTimeMs = Date.now();
  const approvedIds: string[] = [];

  for (let i = 0; i < toApprove.length; i++) {
    const post = toApprove[i];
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

    // Never leave approved posts with a past scheduledAt (prevents immediate burst publishing).
    // If scheduledAt is missing or <= now, stagger into future daily slots (+1 day each).
    const existingDate = post.scheduledAt ? new Date(post.scheduledAt) : null;
    const isFuture = existingDate !== null && existingDate.getTime() > baseTimeMs + 60_000;
    const resolvedScheduledAt = isFuture
      ? existingDate
      : new Date(baseTimeMs + (i + 1) * 24 * 60 * 60 * 1000);

    const res = await db.socialPost.updateMany({
      where: {
        id: post.id,
        tenantId,
        status: { in: ['draft', 'scheduled', 'pending', 'pending_approval'] },
      },
      data: {
        approvalStatus: 'approved',
        status: 'scheduled',
        scheduledAt: resolvedScheduledAt,
        gbpOfferData: JSON.stringify(offerObj),
      },
    });

    if (res.count > 0) {
      approvedIds.push(post.id);
    }
  }

  return {
    approvedCount: approvedIds.length,
    approvedIds,
  };
}
