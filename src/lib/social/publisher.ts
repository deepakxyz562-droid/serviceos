/**
 * Social Publishing — Publisher Orchestrator
 * ------------------------------------------
 *
 * `publishPost(postId)` is the single entry point for publishing a
 * SocialPost to all its target platforms. It's called by:
 *
 *   - `POST /api/social/publish` (immediate publish of a draft)
 *   - `GET  /api/social/publish-due` (cron — picks up scheduled posts)
 *
 * The orchestrator is platform-agnostic — it doesn't know how to publish
 * to Facebook or Instagram. It loads the post, finds each target's
 * adapter via the registry, decrypts the account token, refreshes it if
 * needed, calls `adapter.publish()`, and records the result back into
 * the `publishTargets` JSON column.
 *
 * FAULT ISOLATION:
 *   Each target is published in its own try/catch. A failure on one
 *   platform (e.g. Instagram returns 401) does NOT block the others
 *   (Facebook + LinkedIn still publish). The post's final status is:
 *     - 'published' if ALL targets succeed
 *     - 'partial'   if SOME targets succeed
 *     - 'failed'    if ALL targets fail
 *
 * NON-THROWING:
 *   The orchestrator logs errors but never throws — even if the entire
 *   publish pipeline crashes, the cron endpoint should return a 200 with
 *   a summary, not a 500. Individual target failures are recorded in the
 *   `publishTargets` JSON for the UI to surface.
 *
 * This module is server-only (imports db + crypto + registry + token-refresh).
 */
import { db } from '@/lib/db';
import { createNotification, shouldDeliverNotification } from '@/lib/notifications';
import { sendWebPushToUser } from '@/lib/web-push-send';
import { decryptToken } from '@/lib/social/crypto';
import { ensureAdaptersLoaded, getAdapter } from '@/lib/social/registry';
import { normalizeDate, refreshExpiredToken } from '@/lib/social/token-refresh';
import type {
  PublishTarget,
  PublishParams,
  SocialAccountData,
  SocialPlatform,
} from '@/lib/social/types';

// ─── Helpers ───────────────────────────────────────────────────────────────

/**
 * Safely parse the publishTargets JSON column.
 *
 * Defensive: the column is `String @default("[]")` but a corrupt row
 * could contain malformed JSON. We always return an array.
 */
function parsePublishTargets(raw: string | null | undefined): PublishTarget[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) return parsed as PublishTarget[];
    return [];
  } catch {
    return [];
  }
}

/**
 * Convert a DB SocialAccount row into a decrypted SocialAccountData object
 * suitable for passing to an adapter.
 *
 * Throws if the access token can't be decrypted (rotated key / tampered).
 * The caller (publisher) catches per-target so one bad token doesn't
 * block other targets.
 */
function toAccountData(account: {
  id: string;
  platform: string;
  accountId: string;
  accountName: string;
  accessToken: string;
  refreshToken: string | null;
  tokenExpiry: Date | string | null;
  metadata: string | null;
}): SocialAccountData {
  let metadata: Record<string, unknown> | undefined;
  if (account.metadata) {
    try {
      const parsed = JSON.parse(account.metadata);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        metadata = parsed as Record<string, unknown>;
      }
    } catch {
      // Stale/corrupt metadata — ignore, adapter will work without it.
    }
  }

  return {
    id: account.id,
    platform: account.platform as SocialPlatform,
    accountId: account.accountId,
    accountName: account.accountName,
    accessToken: decryptToken(account.accessToken),
    refreshToken: account.refreshToken ? decryptToken(account.refreshToken) : undefined,
    tokenExpiry: normalizeDate(account.tokenExpiry),
    metadata,
  };
}

/**
 * Build the PublishParams object for the adapter from the SocialPost row.
 */
export function toPublishParams(
  post: {
    content: string;
    mediaUrls: string;
    linkUrl: string | null;
    gbpPostType: string | null;
    gbpOfferData: string | null;
    pinterestBoard: string | null;
  },
  targets: PublishTarget[] = [],
): PublishParams {
  let mediaUrls: string[] = [];
  try {
    const parsed = JSON.parse(post.mediaUrls);
    if (Array.isArray(parsed)) {
      mediaUrls = parsed.filter((u): u is string => typeof u === 'string');
    }
  } catch {
    // corrupt mediaUrls JSON — publish with no media
  }

  let gbpOfferData: PublishParams['gbpOfferData'] | undefined;
  let gbpActionType: PublishParams['gbpActionType'] | undefined;
  let gbpMediaCategory: PublishParams['gbpMediaCategory'] | undefined;
  let mediaFormat: PublishParams['mediaFormat'] | undefined;
  if (post.gbpOfferData) {
    try {
      const parsed = JSON.parse(post.gbpOfferData);
      if (parsed && typeof parsed === 'object') {
        if (parsed.title || parsed.startDate || parsed.endDate || parsed.couponCode || parsed.redeemUrl) {
          gbpOfferData = {
            title: String(parsed.title ?? ''),
            startDate: String(parsed.startDate ?? ''),
            endDate: String(parsed.endDate ?? ''),
            couponCode: parsed.couponCode ? String(parsed.couponCode) : undefined,
            redeemUrl: parsed.redeemUrl ? String(parsed.redeemUrl) : undefined,
          };
        }
        const validActions = new Set(['BOOK', 'ORDER', 'SHOP', 'LEARN_MORE', 'SIGN_UP', 'CALL']);
        if (typeof parsed.actionType === 'string' && validActions.has(parsed.actionType)) {
          gbpActionType = parsed.actionType as PublishParams['gbpActionType'];
        }
        if (typeof parsed.category === 'string') {
          gbpMediaCategory = parsed.category as PublishParams['gbpMediaCategory'];
        } else if (typeof parsed.gbpMediaCategory === 'string') {
          gbpMediaCategory = parsed.gbpMediaCategory as PublishParams['gbpMediaCategory'];
        }
        if (parsed.mediaFormat === 'VIDEO' || parsed.mediaFormat === 'PHOTO') {
          mediaFormat = parsed.mediaFormat;
        }
      }
    } catch {
      // ignore — adapter will publish as a standard GBP post
    }
  }

  // Schema-drift fallback: recover media metadata stored on publishTargets when gbpPostType/gbpOfferData are null
  let targetMediaMeta: Record<string, unknown> | null = null;
  for (const t of targets) {
    const rawTarget = t as unknown as Record<string, unknown>;
    if (rawTarget?.mediaMeta && typeof rawTarget.mediaMeta === 'object') {
      targetMediaMeta = rawTarget.mediaMeta as Record<string, unknown>;
      break;
    }
  }
  if (targetMediaMeta) {
    if (!gbpMediaCategory && typeof targetMediaMeta.category === 'string') {
      gbpMediaCategory = targetMediaMeta.category as PublishParams['gbpMediaCategory'];
    }
    if (!mediaFormat && (targetMediaMeta.mediaFormat === 'VIDEO' || targetMediaMeta.mediaFormat === 'PHOTO')) {
      mediaFormat = targetMediaMeta.mediaFormat;
    }
  }

  const isVideoMedia = mediaFormat === 'VIDEO' || targetMediaMeta?.mediaFormat === 'VIDEO';
  const resolvedGbpPostType =
    post.gbpPostType ??
    (isVideoMedia || targetMediaMeta?.gbpPostType === 'photo_media'
      ? 'photo_media'
      : post.content
      ? 'whats_new'
      : undefined);

  return {
    content: post.content,
    mediaUrls,
    linkUrl: post.linkUrl ?? undefined,
    gbpPostType: resolvedGbpPostType,
    gbpActionType,
    gbpMediaCategory,
    mediaFormat,
    gbpOfferData,
    pinterestBoard: post.pinterestBoard ?? undefined,
  };
}

// ─── Main orchestrator ─────────────────────────────────────────────────────

/**
 * Publish a SocialPost to all its target platforms.
 *
 * Flow:
 *   1. Load the post by ID (must be status='draft' or 'scheduled').
 *   2. Atomically set status='publishing' (so the cron doesn't double-publish).
 *   3. Parse publishTargets JSON.
 *   4. Ensure adapters are loaded (lazy bootstrap).
 *   5. For each target:
 *        a. Load the SocialAccount (skip if inactive).
 *        b. Decrypt + refresh the token.
 *        c. Look up the adapter (skip if no adapter registered).
 *        d. Call adapter.publish().
 *        e. Record externalPostId + 'published' OR error + 'failed'.
 *   6. Compute final status (published / partial / failed).
 *   7. Persist the updated publishTargets JSON + status + publishedAt.
 *
 * NEVER throws — all errors are caught and logged. Returns silently on
 * not-found / already-publishing / no-targets so the caller (cron or
 * manual publish button) doesn't crash.
 */
export type ResolvedPostApprovalStatus = 'pending' | 'approved' | 'rejected' | null;

/**
 * Resolve post approvalStatus from both top-level `approvalStatus` column and
 * `gbpOfferData.approvalStatus` JSON fallback.
 */
export function resolvePostApprovalStatus(post: {
  approvalStatus?: unknown;
  gbpOfferData?: unknown;
}): ResolvedPostApprovalStatus {
  const top =
    typeof post.approvalStatus === 'string' ? post.approvalStatus.trim().toLowerCase() : '';
  if (top === 'pending' || top === 'approved' || top === 'rejected') {
    return top;
  }
  if (post.gbpOfferData) {
    try {
      const parsed =
        typeof post.gbpOfferData === 'string'
          ? JSON.parse(post.gbpOfferData)
          : post.gbpOfferData;
      if (parsed && typeof parsed === 'object') {
        const nested = String((parsed as Record<string, unknown>).approvalStatus || '')
          .trim()
          .toLowerCase();
        if (nested === 'pending' || nested === 'approved' || nested === 'rejected') {
          return nested;
        }
      }
    } catch {
      // ignore malformed gbpOfferData
    }
  }
  return null;
}

export function isEligibleForDuePublish(post: {
  status?: unknown;
  approvalStatus?: unknown;
  gbpOfferData?: unknown;
}): boolean {
  if (post.status !== 'scheduled') return false;
  return resolvePostApprovalStatus(post) === 'approved';
}

export async function publishPost(
  postId: string,
  options?: { requireApproved?: boolean },
): Promise<void> {
  let post;
  try {
    post = await db.socialPost.findUnique({
      where: { id: postId },
      select: {
        id: true,
        tenantId: true,
        status: true,
        approvalStatus: true,
        scheduledAt: true,
        content: true,
        mediaUrls: true,
        designJson: true,
        linkUrl: true,
        gbpPostType: true,
        gbpOfferData: true,
        pinterestBoard: true,
        publishTargets: true,
      },
    });
  } catch (err) {
    console.error(`[social/publisher] Failed to load post ${postId}:`, err);
    return;
  }

  if (!post) {
    console.warn(`[social/publisher] Post ${postId} not found — skipping.`);
    return;
  }

  // Guard: never publish cancelled/deleted, already-published, or non-publishable statuses
  if (!['draft', 'scheduled', 'failed', 'partial'].includes(post.status)) {
    console.warn(
      `[social/publisher] Post ${postId} has status '${post.status}' — skipping.`,
    );
    return;
  }

  const resolvedApproval = resolvePostApprovalStatus(post);
  if (resolvedApproval === 'pending' || resolvedApproval === 'rejected') {
    console.warn(
      `[social/publisher] Post ${postId} has approvalStatus '${resolvedApproval}' — refusing to publish without owner approval.`,
    );
    return;
  }
  if (options?.requireApproved && resolvedApproval !== 'approved') {
    console.warn(
      `[social/publisher] Post ${postId} is not explicitly approved (approvalStatus=${String(resolvedApproval)}) — skipping due publish.`,
    );
    return;
  }

  // Atomically claim the post (status → 'publishing'). If another worker
  // already flipped it or user deleted/cancelled it, count is 0.
  try {
    const updated = await db.socialPost.updateMany({
      where: { id: postId, status: post.status },
      data: { status: 'publishing' },
    });
    if (updated.count === 0) {
      console.warn(
        `[social/publisher] Post ${postId} was claimed, cancelled, or deleted — skipping.`,
      );
      return;
    }
  } catch (err) {
    console.error(`[social/publisher] Failed to claim post ${postId}:`, err);
    return;
  }

  // Parse targets.
  const targets = parsePublishTargets(post.publishTargets);
  const publishParams = toPublishParams(post, targets);
  const isMediaPost =
    publishParams.gbpPostType === 'photo_media' ||
    publishParams.gbpPostType === 'media' ||
    (!post.gbpPostType && !post.designJson && !post.linkUrl && publishParams.mediaUrls.length > 0);

  if (targets.length === 0) {
    if (isMediaPost) {
      try {
        const { prepareGoogleAccount } = await import('@/lib/social/google-account-helper');
        const googleAccount = await prepareGoogleAccount(post.tenantId);
        if (googleAccount?.id) {
          targets.push({
            platform: 'googlebusiness',
            socialAccountId: googleAccount.id,
            status: 'pending',
          });
          publishParams.gbpPostType =
            publishParams.gbpPostType ||
            (post.content && publishParams.mediaFormat !== 'VIDEO' ? 'whats_new' : 'photo_media');
        }
      } catch (lookupErr) {
        console.warn('[social/publisher] Pre-connection Google lookup warning:', lookupErr);
      }
    }

    if (targets.length === 0) {
      const noTargetReason = isMediaPost
        ? 'Google Business Profile not connected yet — connect Google to publish this media.'
        : 'No publish targets defined for this post.';
      await finalizePost(postId, [], noTargetReason);
      await notifyScheduledPostCompleted({
        postId,
        tenantId: post.tenantId,
        content: post.content,
        results: [],
        finalStatus: 'failed',
        failureReason: noTargetReason,
        isScheduled: post.status === 'scheduled',
      });
      return;
    }
  } else {
    // Also backfill socialAccountId on pre-connection placeholder googlebusiness targets
    for (const target of targets) {
      if (target.platform === 'googlebusiness' && !target.socialAccountId) {
        try {
          const { prepareGoogleAccount } = await import('@/lib/social/google-account-helper');
          const googleAccount = await prepareGoogleAccount(post.tenantId);
          if (googleAccount?.id) {
            target.socialAccountId = googleAccount.id;
          }
        } catch {}
      }
    }
  }

  // Lazy-load adapters (skips platforms whose adapter modules haven't
  // been built yet without crashing).
  await ensureAdaptersLoaded();

  // Safety net: If post has a structured design that has not yet been exported to a composite PNG,
  // render it now before dispatching to external networks (so overlays/text are never stripped).
  if (post.designJson) {
    try {
      let currentMedia: string[] = [];
      try {
        const parsed = JSON.parse(post.mediaUrls);
        if (Array.isArray(parsed)) currentMedia = parsed;
      } catch {}

      const isAlreadyRendered = currentMedia.length > 0 && typeof currentMedia[0] === 'string' && (
        currentMedia[0].includes('bgos-design-export') ||
        currentMedia[0].includes('/designs/')
      );

      if (!isAlreadyRendered) {
        const parsedDesign = JSON.parse(post.designJson);
        const { renderDesign } = await import('@/lib/designs/render');
        const rendered = await renderDesign(parsedDesign, post.tenantId);
        if (rendered?.imageUrl) {
          post.mediaUrls = JSON.stringify([rendered.imageUrl]);
          publishParams.mediaUrls = [rendered.imageUrl];
          await db.socialPost.update({
            where: { id: postId },
            data: { mediaUrls: post.mediaUrls },
          }).catch((e) => console.warn('[social/publisher] Failed to persist rendered mediaUrls:', e));
        }
      }
    } catch (renderErr) {
      console.warn(`[social/publisher] Auto-render fallback warning for post ${postId}:`, renderErr instanceof Error ? renderErr.message : renderErr);
    }
  }

  // Checkpoint each result before another external delivery. If persistence fails,
  // leave the post publishing so recovery cannot blindly duplicate a delivery.
  const results = [...targets];
  for (let i = 0; i < results.length; i++) {
    if (results[i].status === 'published') continue;
    // Abort immediately if the post was deleted or cancelled mid-flight
    const latestCheck = await db.socialPost
      .findUnique({
        where: { id: postId },
        select: { id: true, status: true, approvalStatus: true, gbpOfferData: true },
      })
      .catch(() => null);
    if (!latestCheck || latestCheck.status !== 'publishing') {
      console.warn(
        `[social/publisher] Aborting delivery for post ${postId} — post was deleted or status changed (${latestCheck?.status ?? 'missing'}).`,
      );
      return;
    }
    const latestApproval = resolvePostApprovalStatus(latestCheck);
    if (latestApproval === 'pending' || latestApproval === 'rejected') {
      console.warn(
        `[social/publisher] Aborting delivery for post ${postId} — approval revoked (${latestApproval}).`,
      );
      return;
    }

    results[i] = await publishSingleTarget(postId, post.tenantId, results[i], publishParams);
    try {
      await db.socialPost.updateMany({
        where: { id: postId, status: 'publishing' },
        data: { publishTargets: JSON.stringify(results) },
      });
    } catch (error) {
      console.error('[social/publisher] Delivery checkpoint failed; reconciliation required', error);
      return;
    }
  }

  // Compute final status.
  const successCount = results.filter((r) => r.status === 'published').length;
  const failCount = results.filter((r) => r.status === 'failed').length;

  let finalStatus: 'published' | 'partial' | 'failed';
  let failureReason: string | null = null;

  if (failCount === 0) {
    finalStatus = 'published';
  } else if (successCount === 0) {
    finalStatus = 'failed';
    failureReason = results
      .filter((r) => r.status === 'failed' && r.error)
      .map((r) => `${r.platform}: ${r.error}`)
      .join('; ');
  } else {
    finalStatus = 'partial';
    failureReason = `${failCount} of ${results.length} target(s) failed: ` +
      results
        .filter((r) => r.status === 'failed' && r.error)
        .map((r) => `${r.platform}: ${r.error}`)
        .join('; ');
  }

  await finalizePost(postId, results, failureReason, finalStatus);

  // Notify tenant team when post finishes publishing (both immediate and scheduled) so the user can view/verify it on Google.
  await notifyScheduledPostCompleted({
    postId,
    tenantId: post.tenantId,
    content: post.content,
    results,
    finalStatus,
    failureReason,
    isScheduled: post.status === 'scheduled',
    gbpPostType: post.gbpPostType ?? publishParams.gbpPostType,
  });
}

// ─── Single-target publish ─────────────────────────────────────────────────

export async function transcodeWebpUrlToJpeg(tenantId: string, webpUrl: string): Promise<string> {
  const { getAppUrl } = await import('@/lib/auth');
  const baseUrl = getAppUrl().replace(/\/+$/, '');
  const transcodeProxyUrl = `${baseUrl}/api/media/transcode?url=${encodeURIComponent(webpUrl)}&format=jpeg`;

  try {
    const { isS3Configured, isSupabaseStorageConfigured, uploadFile } = await import('@/lib/supabase-storage');
    if (!isS3Configured() && !isSupabaseStorageConfigured()) {
      return transcodeProxyUrl;
    }

    const res = await fetch(webpUrl, { signal: AbortSignal.timeout(15_000) });
    if (!res.ok) return transcodeProxyUrl;
    const rawBytes = Buffer.from(await res.arrayBuffer());
    if (!rawBytes.length) return transcodeProxyUrl;

    const sharpModule = await import('sharp');
    const sharp = sharpModule.default || sharpModule;
    const jpegBytes = await sharp(rawBytes, { limitInputPixels: 24_000_000 })
      .rotate()
      .resize({ width: 1080, height: 1350, fit: 'inside', withoutEnlargement: true })
      .flatten({ background: '#ffffff' })
      .jpeg({ quality: 92 })
      .toBuffer();

    const { randomUUID } = await import('crypto');
    const uploaded = await uploadFile({
      bucket: 'campaign-assets',
      companyId: tenantId,
      folder: 'social-normalized',
      fileName: `${randomUUID()}.jpg`,
      file: jpegBytes,
      contentType: 'image/jpeg',
    });
    return uploaded?.url || transcodeProxyUrl;
  } catch (err) {
    console.warn('[social/publisher] WebP-to-JPEG conversion fallback to transcode proxy:', err instanceof Error ? err.message : err);
    return transcodeProxyUrl;
  }
}

export async function persistDataUriToStorage(tenantId: string, dataUri: string): Promise<string> {
  try {
    const match = dataUri.match(/^data:([^;]+);base64,(.+)$/);
    if (!match) return dataUri;
    const mimeType = match[1] || 'image/jpeg';
    const buffer = Buffer.from(match[2], 'base64');
    const ext = mimeType.includes('png') ? 'png' : mimeType.includes('webp') ? 'webp' : 'jpg';

    const { isS3Configured, isSupabaseStorageConfigured, uploadFile } = await import('@/lib/supabase-storage');
    if (!isS3Configured() && !isSupabaseStorageConfigured()) {
      return dataUri;
    }

    const { randomUUID } = await import('crypto');
    const uploaded = await uploadFile({
      bucket: 'campaign-assets',
      companyId: tenantId,
      folder: 'social-uploads',
      fileName: `${randomUUID()}.${ext}`,
      file: buffer,
      contentType: mimeType,
    });
    return uploaded?.url || dataUri;
  } catch (err) {
    console.warn('[social/publisher] Data URI persistence fallback:', err instanceof Error ? err.message : err);
    return dataUri;
  }
}

/**
 * Publish to ONE target platform. Isolated — never throws.
 *
 * Returns the updated PublishTarget with status/externalPostId/error set.
 */
async function publishSingleTarget(
  postId: string,
  tenantId: string,
  target: PublishTarget,
  params: PublishParams,
): Promise<PublishTarget> {
  const updated: PublishTarget = {
    ...target,
    status: 'publishing',
  };

  try {
    // 1. Load the SocialAccount (with automatic fallback to active account on reconnection)
    let account = target.socialAccountId
      ? await db.socialAccount.findFirst({
          where: {
            id: target.socialAccountId,
            tenantId,
            platform: target.platform,
          },
          select: {
            id: true,
            platform: true,
            accountId: true,
            accountName: true,
            accessToken: true,
            refreshToken: true,
            tokenExpiry: true,
            metadata: true,
            isActive: true,
          },
        })
      : null;

    // Fallback: If not found by specific id or inactive, recover with any active account for this platform
    if (!account || !account.isActive) {
      const activeAccount = await db.socialAccount.findFirst({
        where: {
          tenantId,
          platform: target.platform,
          isActive: true,
        },
        orderBy: { updatedAt: 'desc' },
        select: {
          id: true,
          platform: true,
          accountId: true,
          accountName: true,
          accessToken: true,
          refreshToken: true,
          tokenExpiry: true,
          metadata: true,
          isActive: true,
        },
      });

      if (activeAccount) {
        account = activeAccount;
        target.socialAccountId = activeAccount.id;
        updated.socialAccountId = activeAccount.id;
      }
    }

    if (!account) {
      const platformName = target.platform === 'googlebusiness' ? 'Google Business Profile' : target.platform;
      throw new Error(
        `${platformName} account is not connected. Please connect your account in Settings.`,
      );
    }
    if (!account.isActive) {
      throw new Error(
        `Social account '${account.accountName}' is inactive. Please reconnect it in Social Accounts.`,
      );
    }

    // 2. Decrypt + refresh the token.
    const accountData = toAccountData(account);
    const refreshedAccount = await refreshExpiredToken(accountData);

    // 3. Look up the adapter.
    const adapter = getAdapter(target.platform);
    if (!adapter) {
      throw new Error(
        `No adapter registered for platform '${target.platform}'. ` +
          `This platform's integration is still being built — try again later.`,
      );
    }

    // 4. Publish (transcode .webp images to JPEG for Google Business Profile, Instagram, and Facebook compatibility; persist data URIs).
    let effectiveParams = params;
    if (
      Array.isArray(params.mediaUrls) &&
      params.mediaUrls.length > 0
    ) {
      const normalizedMedia: string[] = [];
      for (const mUrl of params.mediaUrls) {
        if (typeof mUrl === 'string' && mUrl.startsWith('data:')) {
          const persisted = await persistDataUriToStorage(tenantId, mUrl);
          normalizedMedia.push(persisted);
        } else if (
          (target.platform === 'googlebusiness' || target.platform === 'instagram' || target.platform === 'facebook') &&
          typeof mUrl === 'string' &&
          /\.webp(\?|$)/i.test(mUrl)
        ) {
          const transcoded = await transcodeWebpUrlToJpeg(tenantId, mUrl);
          normalizedMedia.push(transcoded);
        } else if (typeof mUrl === 'string') {
          normalizedMedia.push(mUrl);
        }
      }
      if (normalizedMedia.length > 0) {
        effectiveParams = {
          ...params,
          mediaUrls: normalizedMedia,
        };
      }
    }

    // Pre-flight DB check right before external adapter call to prevent post-after-delete races
    const stillActive = await db.socialPost
      .findUnique({
        where: { id: postId },
        select: { id: true, status: true, approvalStatus: true, gbpOfferData: true },
      })
      .catch(() => null);
    if (!stillActive || stillActive.status !== 'publishing') {
      throw new Error('Post was cancelled or deleted before delivery.');
    }
    const checkApproval = resolvePostApprovalStatus(stillActive);
    if (checkApproval === 'pending' || checkApproval === 'rejected') {
      throw new Error('Post approval was revoked before delivery.');
    }

    const result = await adapter.publish(refreshedAccount, effectiveParams);

    updated.externalPostId = result.externalPostId;
    if (typeof (result as { permalink?: string }).permalink === 'string') {
      const trimmedPermalink = (result as { permalink?: string }).permalink!.trim();
      if (trimmedPermalink) {
        updated.permalink = trimmedPermalink;
      }
    }
    updated.status = 'published';
    updated.publishedAt = new Date().toISOString();
    updated.error = undefined;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error(
      `[social/publisher] Target ${target.platform} (account ${target.socialAccountId}) failed for post ${postId}:`,
      msg,
    );
    updated.status = 'failed';
    updated.error = msg;
  }

  return updated;
}

// ─── Finalize ──────────────────────────────────────────────────────────────

/**
 * Persist the final publish state to the DB.
 *
 * Sets:
 *   - publishTargets JSON (with per-target results)
 *   - status (published / partial / failed)
 *   - publishedAt (if at least one target succeeded)
 *   - failureReason (if any target failed)
 */
async function finalizePost(
  postId: string,
  results: PublishTarget[],
  failureReason: string | null,
  explicitStatus?: 'published' | 'partial' | 'failed',
): Promise<void> {
  const successCount = results.filter((r) => r.status === 'published').length;
  const status = explicitStatus ?? (successCount === 0 ? 'failed' : successCount === results.length ? 'published' : 'partial');

  try {
    await db.socialPost.updateMany({
      where: { id: postId, status: 'publishing' },
      data: {
        status,
        publishTargets: JSON.stringify(results),
        publishedAt: successCount > 0 ? new Date() : null,
        failureReason: failureReason ?? (status === 'failed' ? 'All publish targets failed.' : null),
      },
    });
  } catch (err) {
    console.error(
      `[social/publisher] Failed to finalize post ${postId} (status=${status}):`,
      err,
    );
    // Last resort: at least flip status so the post isn't stuck in 'publishing'.
    try {
      await db.socialPost.updateMany({
        where: { id: postId, status: 'publishing' },
        data: { status: 'failed', failureReason: `Finalize failed: ${err}` },
      });
    } catch {
      // give up — logged, not crashed
    }
  }
}

// ─── Scheduled post completion notifications ───────────────────────────────

async function resolveGooglePostUrlForNotification(
  tenantId: string,
  results: PublishTarget[],
  finalStatus: 'published' | 'partial' | 'failed',
): Promise<string | null> {
  const isImageFileUrl = (url: string) =>
    url.includes('lh3.googleusercontent.com') ||
    url.includes('.s3.') ||
    url.includes('amazonaws.com') ||
    /\.(jpe?g|png|webp|gif|bmp)(\?|$)/i.test(url);

  const gbpTarget = results.find(
    (r) =>
      r.platform === 'googlebusiness' &&
      r.status === 'published' &&
      typeof r.permalink === 'string' &&
      r.permalink.trim(),
  );
  if (gbpTarget?.permalink && !isImageFileUrl(gbpTarget.permalink)) {
    return gbpTarget.permalink.trim();
  }

  const anyTarget = results.find(
    (r) =>
      r.status === 'published' &&
      typeof r.permalink === 'string' &&
      r.permalink.trim() &&
      !isImageFileUrl(r.permalink),
  );
  if (anyTarget?.permalink) return anyTarget.permalink.trim();

  if (finalStatus === 'failed') return null;

  try {
    if (typeof (db as any).socialAccount?.findFirst === 'function') {
      const gbpAccount = await db.socialAccount.findFirst({
        where: { tenantId, platform: 'googlebusiness', isActive: true },
        select: { metadata: true },
      });
      if (gbpAccount?.metadata) {
        try {
          const meta = JSON.parse(gbpAccount.metadata) as Record<string, unknown>;
          if (typeof meta.mapsUri === 'string' && meta.mapsUri.trim()) {
            return meta.mapsUri.trim();
          }
          if (typeof meta.placeId === 'string' && meta.placeId.trim()) {
            return `https://www.google.com/maps/place/?q=place_id:${encodeURIComponent(meta.placeId.trim())}`;
          }
        } catch {}
      }
    }
    if (typeof (db as any).tenant?.findUnique === 'function') {
      const tenant = await db.tenant.findUnique({
        where: { id: tenantId },
        select: { googleBusinessProfileUrl: true, googlePlaceId: true },
      });
      if (tenant?.googleBusinessProfileUrl) return tenant.googleBusinessProfileUrl;
      if (tenant?.googlePlaceId) {
        return `https://www.google.com/maps/place/?q=place_id:${encodeURIComponent(tenant.googlePlaceId)}`;
      }
    }
  } catch {
    // non-fatal
  }

  return null;
}

async function notifyScheduledPostCompleted(params: {
  postId: string;
  tenantId: string;
  content: string;
  results: PublishTarget[];
  finalStatus: 'published' | 'partial' | 'failed';
  failureReason: string | null;
  isScheduled?: boolean;
  gbpPostType?: string | null;
}): Promise<void> {
  try {
    if (typeof (db as any).user?.findMany !== 'function') {
      return;
    }

    const recipients = await db.user.findMany({
      where: {
        tenantId: params.tenantId,
        isActive: true,
        role: { not: 'customer' },
      },
      select: { id: true },
      take: 10,
    });

    if (!Array.isArray(recipients) || recipients.length === 0) {
      return;
    }

    const googleUrl = await resolveGooglePostUrlForNotification(
      params.tenantId,
      params.results,
      params.finalStatus,
    );

    const gbpTarget = params.results.find((r) => r.platform === 'googlebusiness');
    const isPhotoMedia =
      params.gbpPostType === 'photo_media' ||
      Boolean(gbpTarget?.externalPostId && gbpTarget.externalPostId.includes('/media/'));

    const cleanSnippet = (params.content || (params.isScheduled ? 'Scheduled post' : 'Post'))
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 75);
    const prefix = params.isScheduled ? 'Scheduled post' : 'Post';

    let title: string;
    let message: string;
    let actionLabel: string;
    let actionUrl: string;
    let notificationMode: 'photos' | 'posts';
    let notificationPill: string;

    if (isPhotoMedia) {
      notificationMode = 'photos';
      actionUrl = `/app?product=bgos&view=socialMedia&socialTab=photos`;

      if (params.finalStatus === 'published') {
        title = 'Photo live on Google Maps';
        message = 'Your photo is live on your Google Business Profile photo gallery.';
        actionLabel = 'View Photos Gallery';
        notificationPill = 'uploaded';
      } else if (params.finalStatus === 'partial') {
        title = 'Photo partially published';
        message = 'Your photo was uploaded with errors on some channels.';
        actionLabel = 'View Photos';
        notificationPill = 'unposted';
      } else {
        title = 'Photo failed to upload';
        message = `Could not upload photo: ${(params.failureReason || 'Check connected channels').slice(0, 110)}`;
        actionLabel = 'View Photos';
        notificationPill = 'unposted';
      }
    } else {
      notificationMode = 'posts';
      actionUrl = `/app?product=bgos&view=socialMedia&socialTab=posts&postId=${encodeURIComponent(params.postId)}`;
      actionLabel = googleUrl ? 'View Post on Google' : 'View Post';
      notificationPill = params.finalStatus === 'failed' ? 'failed' : 'posted';

      title =
        params.finalStatus === 'published'
          ? `${prefix} published`
          : params.finalStatus === 'partial'
          ? `${prefix} partially published`
          : `${prefix} failed to publish`;

      message =
        params.finalStatus === 'published'
          ? googleUrl
            ? `"${cleanSnippet}" is now live on Google. Tap to view your post.`
            : `"${cleanSnippet}" has been published successfully.`
          : params.finalStatus === 'partial'
          ? `"${cleanSnippet}" published to some channels with errors.`
          : `Could not publish "${cleanSnippet}": ${(params.failureReason || 'Check connected channels').slice(0, 110)}`;
    }

    const isGbpReview =
      Boolean(
        gbpTarget &&
          (gbpTarget as { moderationState?: string }).moderationState === 'PENDING',
      );
    const metadataJson = JSON.stringify({
      postId: params.postId,
      status: params.finalStatus,
      googleUrl: googleUrl || null,
      url: actionUrl,
      reviewStatus: isGbpReview ? 'in_review' : 'approved',
    });

    const canCreateNotif = typeof (db as any).appNotification?.create === 'function';
    const canCheckPref = typeof (db as any).notificationPreference?.findFirst === 'function';
    const canPush = typeof (db as any).pushSubscription?.findMany === 'function';

    for (const recipient of recipients) {
      const allowed = canCheckPref
        ? await shouldDeliverNotification(recipient.id, 'social_post', 'normal').catch(() => true)
        : true;

      if (canCreateNotif) {
        await createNotification({
          tenantId: params.tenantId,
          recipientId: recipient.id,
          type: 'social_post',
          category: 'workflow',
          title,
          message,
          actionUrl,
          actionLabel,
          priority: params.finalStatus === 'failed' ? 'high' : 'normal',
          metadataJson,
        }).catch(() => {});
      }

      if (allowed && canPush) {
        await sendWebPushToUser(recipient.id, params.tenantId, {
          title,
          body: message,
          url: actionUrl,
          tag: `social-post-${params.postId}`,
          data: {
            route: '/(tabs)/marketing',
            mode: notificationMode,
            pill: notificationPill,
            postId: params.postId,
            ...(googleUrl ? { googleUrl } : {}),
          },
        }).catch(() => {});
      }
    }
  } catch (err) {
    console.warn('[social/publisher] Notification dispatch warning:', err);
  }
}
