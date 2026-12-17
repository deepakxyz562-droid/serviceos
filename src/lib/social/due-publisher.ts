/**
 * Due Scheduled Social Post Dispatcher
 * -------------------------------------
 * Finds all SocialPost rows whose `status === 'scheduled'`, `scheduledAt <= now`,
 * AND whose approval status is explicitly `'approved'` (`isEligibleForDuePublish`)
 * and dispatches each via `publishPost(id, { requireApproved: true })`.
 * Also safely reconciles stale `'publishing'` rows (only when approved).
 */

import { db } from '@/lib/db';
import {
  isEligibleForDuePublish,
  publishPost,
  resolvePostApprovalStatus,
} from '@/lib/social/publisher';

export interface DuePublishSummary {
  processed: number;
  succeeded: number;
  failed: number;
  recoveredStale: number;
  skippedUnapproved: number;
  errors: Array<{ postId: string; error: string }>;
}

export async function publishDueSocialPosts(options?: {
  now?: Date;
  limit?: number;
  stalePublishingMinutes?: number;
  minIntervalMinutes?: number;
  maxPerTenantPerDay?: number;
}): Promise<DuePublishSummary> {
  if (process.env.SOCIAL_DUE_PUBLISHER_PAUSED === 'true') {
    return { processed: 0, succeeded: 0, failed: 0, recoveredStale: 0, skippedUnapproved: 0, errors: [] };
  }

  const now = options?.now ?? new Date();
  const limit = Math.max(1, Math.min(200, options?.limit ?? 50));
  const staleMinutes = Math.max(5, options?.stalePublishingMinutes ?? 15);
  const minIntervalMs = Math.max(1, options?.minIntervalMinutes ?? 240) * 60_000;
  const maxPerTenantPerDay = Math.max(1, options?.maxPerTenantPerDay ?? 2);

  if (typeof (db as any).socialPost?.findMany !== 'function') {
    return { processed: 0, succeeded: 0, failed: 0, recoveredStale: 0, skippedUnapproved: 0, errors: [] };
  }

  let recoveredStale = 0;

  // 1. Safely recover posts stuck in 'publishing' after a process crash/restart.
  try {
    const staleCutoff = new Date(now.getTime() - staleMinutes * 60_000);
    const stuckPosts = await db.socialPost.findMany({
      where: {
        status: 'publishing',
        updatedAt: { lte: staleCutoff },
      },
      select: { id: true, status: true, approvalStatus: true, gbpOfferData: true, publishTargets: true },
      take: 25,
    });

    for (const stuck of stuckPosts) {
      let targets: Array<{ status?: string }> = [];
      try {
        const parsed = JSON.parse(stuck.publishTargets || '[]');
        if (Array.isArray(parsed)) targets = parsed;
      } catch {}

      const hasInFlightOrDelivered = targets.some(
        (t) => t?.status === 'published' || t?.status === 'publishing',
      );
      const approval = resolvePostApprovalStatus(stuck);

      if (!hasInFlightOrDelivered && approval === 'approved') {
        const reset = await db.socialPost.updateMany({
          where: { id: stuck.id, status: 'publishing' },
          data: { status: 'scheduled' },
        });
        if (reset.count > 0) recoveredStale++;
      } else {
        await db.socialPost.updateMany({
          where: { id: stuck.id, status: 'publishing' },
          data: {
            status: 'failed',
            failureReason:
              approval !== 'approved'
                ? 'Blocked unapproved publishing attempt; awaiting owner approval.'
                : 'Delivery interrupted mid-flight; check connected channels before retrying.',
          },
        });
      }
    }
  } catch (reconcileErr) {
    console.warn(
      '[social/due-publisher] Stale publishing reconciliation warning:',
      reconcileErr instanceof Error ? reconcileErr.message : reconcileErr,
    );
  }

  // 2. Find due scheduled posts and enforce explicit approval in JS (safe even if DB skips approvalStatus filter).
  const candidateDuePosts = await db.socialPost.findMany({
    where: {
      status: 'scheduled',
      scheduledAt: { lte: now },
    },
    select: {
      id: true,
      tenantId: true,
      status: true,
      approvalStatus: true,
      gbpOfferData: true,
    },
    orderBy: { scheduledAt: 'asc' },
    take: Math.min(250, limit * 3),
  });

  const duePosts = candidateDuePosts
    .filter((p) => isEligibleForDuePublish(p))
    .slice(0, limit);
  const skippedUnapproved = candidateDuePosts.length - duePosts.length;

  if (duePosts.length === 0) {
    return {
      processed: 0,
      succeeded: 0,
      failed: 0,
      recoveredStale,
      skippedUnapproved,
      errors: [],
    };
  }

  // 3. Publish sequentially with strict per-tenant anti-burst protection:
  //    - Max 1 post per tenant per run
  //    - Minimum cooldown (default 4h) since last published post for that tenant
  //    - Daily cap (default 2/day); excess overdue posts are rescheduled forward (+24h)
  let succeeded = 0;
  let failed = 0;
  const errors: Array<{ postId: string; error: string }> = [];
  const publishedInThisRunByTenant = new Set<string>();
  const tenantCooldownBlocked = new Map<string, boolean>();
  const dayStart = new Date(now);
  dayStart.setUTCHours(0, 0, 0, 0);
  const cooldownCutoff = new Date(now.getTime() - minIntervalMs);

  let rescheduleOffsetIdx = 0;
  for (const post of duePosts) {
    const tId = post.tenantId;
    if (tId) {
      // Already published 1 post for this tenant in this run — defer remaining overdue posts
      if (publishedInThisRunByTenant.has(tId)) {
        rescheduleOffsetIdx++;
        const nextSlot = new Date(now.getTime() + minIntervalMs * rescheduleOffsetIdx);
        await db.socialPost
          .updateMany({
            where: { id: post.id, status: 'scheduled' },
            data: { scheduledAt: nextSlot },
          })
          .catch(() => {});
        continue;
      }

      if (!tenantCooldownBlocked.has(tId)) {
        let blocked = false;
        try {
          const [recentCount, todayCount] = await Promise.all([
            db.socialPost.count({
              where: {
                tenantId: tId,
                status: { in: ['published', 'partial', 'publishing'] },
                publishedAt: { gte: cooldownCutoff },
              },
            }),
            db.socialPost.count({
              where: {
                tenantId: tId,
                status: { in: ['published', 'partial'] },
                publishedAt: { gte: dayStart },
              },
            }),
          ]);
          blocked = recentCount > 0 || todayCount >= maxPerTenantPerDay;
        } catch {
          blocked = false;
        }
        tenantCooldownBlocked.set(tId, blocked);
      }

      if (tenantCooldownBlocked.get(tId)) {
        rescheduleOffsetIdx++;
        const nextSlot = new Date(now.getTime() + 24 * 60 * 60_000 + rescheduleOffsetIdx * minIntervalMs);
        await db.socialPost
          .updateMany({
            where: { id: post.id, status: 'scheduled' },
            data: { scheduledAt: nextSlot },
          })
          .catch(() => {});
        continue;
      }

      publishedInThisRunByTenant.add(tId);
    }

    try {
      await publishPost(post.id, { requireApproved: true });
      const updated = await db.socialPost.findUnique({
        where: { id: post.id },
        select: { status: true, failureReason: true },
      });
      if (!updated || updated.status === 'cancelled') {
        // Post was deleted/cancelled while queued in this batch
        continue;
      }
      if (updated.status === 'failed') {
        failed++;
        errors.push({
          postId: post.id,
          error: updated.failureReason || 'All targets failed.',
        });
      } else {
        succeeded++;
      }
    } catch (err) {
      failed++;
      errors.push({
        postId: post.id,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  return {
    processed: duePosts.length,
    succeeded,
    failed,
    recoveredStale,
    skippedUnapproved,
    errors: errors.slice(0, 10),
  };
}
