/**
 * Instagram Platform Adapter
 * ---------------------------
 *
 * Implements the `PlatformAdapter` contract from `src/lib/social/types.ts`
 * for Instagram Business publishing via the Instagram Content Publishing API.
 *
 * WHAT THIS ADAPTER DOES:
 *   - `publish`       — two-step IG publishing (create media container,
 *                        then publish the container). Image required.
 *   - `refreshToken`  — no-op (IG uses FB Page tokens which are long-lived)
 *   - `fetchMetrics`  — pulls IG media insights (impressions, reach, likes,
 *                        comments, saves), normalizes into PlatformMetrics.
 *
 * TWO-STEP PUBLISH FLOW (Graph API v18.0):
 *   Step 1 — Create a media container:
 *     POST /{igBusinessId}/media?image_url={publicUrl}&caption={caption}
 *          &access_token=...
 *     Returns: { id: containerId }
 *
 *   Step 2 — Publish the container:
 *     POST /{igBusinessId}/media_publish?creation_id={containerId}
 *          &access_token=...
 *     Returns: { id: igMediaId }
 *
 * The two-step flow exists because IG needs to fetch the image from a
 * public URL before it can publish it. The container is a staging area
 * where IG downloads + validates the image; only then can media_publish
 * push it live.
 *
 * TOKEN NOTES:
 *   - IG uses the same long-lived FB Page token as FB publishing. The OAuth
 *     callback stores this in SocialAccount.accessToken (encrypted).
 *   - The IG Business Account ID is stored in `account.metadata.igBusinessId`
 *     by the OAuth callback. We fall back to `account.accountId` (which the
 *     callback also sets to the IG Business ID) for older rows.
 *
 * IMAGE URL REQUIREMENT:
 *   - IG Content Publishing API requires a PUBLICLY accessible image URL.
 *     Our /api/upload route returns public S3-style URLs that satisfy this.
 *   - If params.mediaUrls is empty, we throw — IG does NOT support
 *     text-only posts via the Content Publishing API.
 *
 * METRICS NOTES:
 *   - IG insights are only available for Business/Creator accounts.
 *   - The `saves` metric has no direct counterpart in our unified schema
 *     (likes/comments/shares/impressions/reach/clicks). We map it to
 *     `shares` (closest semantic — both indicate users taking an action
 *     to retain the post) AND surface the raw value in `extraMetrics.saves`
 *     so the analytics dashboard can display it accurately.
 */

import { registerAdapter } from '@/lib/social/registry';
import type {
  PlatformAdapter,
  PlatformMetrics,
  PublishParams,
  SocialAccountData,
} from '@/lib/social/types';

// ─── Constants ─────────────────────────────────────────────────────────────

const GRAPH_API_BASE = 'https://graph.facebook.com/v18.0';

// ─── Helpers ───────────────────────────────────────────────────────────────

/**
 * Extract the Instagram Business Account ID from the account metadata.
 *
 * Stored by the OAuth callback as `metadata.igBusinessId`. Falls back to
 * `account.accountId` (which the callback also sets to the IG Business ID
 * for IG-platform rows).
 */
function getIgBusinessId(account: SocialAccountData): string {
  const metaId = account.metadata?.igBusinessId;
  if (typeof metaId === 'string' && metaId.trim()) {
    return metaId.trim();
  }
  return (account.accountId || '').trim();
}

/**
 * Check if a media URL represents a video file.
 */
function isVideoUrl(url: string): boolean {
  if (!url) return false;
  const clean = url.split('?')[0].toLowerCase();
  return (
    clean.endsWith('.mp4') ||
    clean.endsWith('.mov') ||
    clean.endsWith('.webm') ||
    clean.endsWith('.m4v') ||
    clean.endsWith('.avi') ||
    clean.endsWith('.mkv')
  );
}

/**
 * Wrapper around fetch() that throws a typed Error on non-2xx responses,
 * including the Graph API error body in the message for easier debugging.
 */
async function graphFetch<T>(
  url: string,
  options: RequestInit = {},
): Promise<T> {
  const res = await fetch(url, {
    ...options,
    headers: {
      Accept: 'application/json',
      ...(options.body ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}),
      ...(options.headers || {}),
    },
  });

  if (!res.ok) {
    let detail = '';
    try {
      const errBody = await res.json();
      const graphErr = (errBody as { error?: { message?: string; type?: string; code?: number } }).error;
      detail = graphErr?.message
        ? `${graphErr.message}${graphErr.code ? ` (code ${graphErr.code})` : ''}`
        : JSON.stringify(errBody);
    } catch {
      try {
        detail = await res.text();
      } catch {
        detail = `<status ${res.status}>`;
      }
    }
    throw new Error(`[instagram adapter] Graph API ${res.status}: ${detail}`);
  }

  return (await res.json()) as T;
}

// ─── Adapter implementation ────────────────────────────────────────────────

const instagramAdapter: PlatformAdapter = {
  platform: 'instagram',

  /**
   * Publish a post to Instagram.
   *
   * Two-step flow:
   *   1. Create a media container with the image URL + caption.
   *   2. Publish the container — IG downloads the image, validates it,
   *      and pushes it to the user's feed.
   *
   * Image is REQUIRED. IG Content Publishing API does NOT support
   * text-only posts (unlike FB, where you can publish to /feed without
   * media). If params.mediaUrls is empty, we throw a clear error.
   *
   * Multi-image carousels are NOT supported in this v1 adapter — we
   * publish only the first image. Carousel support would require:
   *   - N x POST /media (one per image, with `is_carousel_item=true`)
   *   - 1 x POST /media?children={id1,id2,...}&media_type=CAROUSEL
   *   - 1 x POST /media_publish?creation_id={carouselContainerId}
   * Out of scope for v1.
   */
  async publish(account, params) {
    const igBusinessId = getIgBusinessId(account);
    if (!igBusinessId) {
      throw new Error('[instagram adapter] Cannot publish: missing IG Business Account ID');
    }
    if (!account.accessToken) {
      throw new Error('[instagram adapter] Cannot publish: missing access token');
    }

    if (!Array.isArray(params.mediaUrls) || params.mediaUrls.length === 0) {
      throw new Error(
        '[instagram adapter] Instagram requires at least one image or video — text-only posts are not supported',
      );
    }

    const mediaUrl = params.mediaUrls[0];
    if (!mediaUrl || typeof mediaUrl !== 'string') {
      throw new Error('[instagram adapter] mediaUrls[0] is empty or invalid');
    }

    const isVideo = isVideoUrl(mediaUrl);
    const caption = (params.content || '').trim();

    // ─── Step 1: create media container ───
    const createBody = new URLSearchParams();
    if (isVideo) {
      createBody.set('media_type', 'REELS');
      createBody.set('video_url', mediaUrl);
    } else {
      createBody.set('image_url', mediaUrl);
    }
    createBody.set('access_token', account.accessToken);
    if (caption) createBody.set('caption', caption);

    const createRes = await graphFetch<{ id: string }>(
      `${GRAPH_API_BASE}/${igBusinessId}/media`,
      {
        method: 'POST',
        body: createBody,
      },
    );

    if (!createRes.id) {
      throw new Error('[instagram adapter] Container creation returned no ID');
    }
    const containerId = createRes.id;

    // ─── Step 2: Poll container until FINISHED (required by Meta for both images and videos) ───
    let attempts = 0;
    const maxAttempts = isVideo ? 12 : 8;
    while (attempts < maxAttempts) {
      await new Promise((r) => setTimeout(r, attempts === 0 && !isVideo ? 1000 : 1500));
      try {
        const statusRes = await graphFetch<{ status_code?: string; status?: string }>(
          `${GRAPH_API_BASE}/${containerId}?fields=status_code,status&access_token=${account.accessToken}`,
        );
        if (statusRes.status_code === 'FINISHED') break;
        if (statusRes.status_code === 'ERROR') {
          throw new Error(
            `[instagram adapter] ${isVideo ? 'Video' : 'Image'} container processing failed: ${statusRes.status || 'unknown'}`
          );
        }
      } catch (pollErr) {
        if (pollErr instanceof Error && pollErr.message.includes('container processing failed')) {
          throw pollErr;
        }
        console.warn('[instagram adapter] status polling warning:', pollErr);
      }
      attempts++;
    }

    // ─── Step 3: publish the container with retry for transient code 9007 ───
    const publishBody = new URLSearchParams();
    publishBody.set('creation_id', containerId);
    publishBody.set('access_token', account.accessToken);

    let publishRes: { id: string } | null = null;
    let publishAttempts = 0;
    while (publishAttempts < 3) {
      try {
        publishRes = await graphFetch<{ id: string }>(
          `${GRAPH_API_BASE}/${igBusinessId}/media_publish`,
          {
            method: 'POST',
            body: publishBody,
          },
        );
        if (publishRes?.id) break;
      } catch (pubErr) {
        publishAttempts++;
        const errMsg = pubErr instanceof Error ? pubErr.message : String(pubErr);
        if (errMsg.includes('9007') && publishAttempts < 3) {
          // Media ID still becoming available — back off and retry
          await new Promise((r) => setTimeout(r, 2000));
          continue;
        }
        throw pubErr;
      }
    }

    if (!publishRes?.id) {
      throw new Error('[instagram adapter] media_publish returned no ID');
    }

    let permalink: string | undefined;
    try {
      const mediaInfo = await graphFetch<{ permalink?: string }>(
        `${GRAPH_API_BASE}/${publishRes.id}?fields=permalink&access_token=${account.accessToken}`,
      );
      if (mediaInfo?.permalink) {
        permalink = mediaInfo.permalink;
      }
    } catch {}

    return { externalPostId: publishRes.id, permalink };
  },

  /**
   * Refresh the access token.
   *
   * IG publishing uses the same long-lived FB Page token as FB. No refresh
   * token exists — the user reconnects via OAuth when the token expires.
   * Returning as-is signals to the publisher that the token is still valid.
   */
  async refreshToken(account) {
    return {
      accessToken: account.accessToken,
      refreshToken: account.refreshToken,
      tokenExpiry: account.tokenExpiry,
    };
  },

  /**
   * Fetch metrics for a published IG media post.
   *
   * Single Graph API call:
   *   GET /{igMediaId}/insights?metric=impressions,reach,likes,comments,saves
   *
   * IG insights metrics (for image media):
   *   - impressions: total views (incl. repeats from same user)
   *   - reach:       unique viewers
   *   - likes:       like count
   *   - comments:    comment count
   *   - saves:       number of users who saved the post
   *
   * Mapping to unified PlatformMetrics:
   *   - likes       ← likes
   *   - comments    ← comments
   *   - shares      ← saves  (closest proxy; IG has no native "shares")
   *   - impressions ← impressions
   *   - reach       ← reach
   *   - clicks      ← 0  (IG doesn't expose a clicks metric for image posts)
   *   - extraMetrics.saves ← saves (preserved for accurate analytics display)
   */
  async fetchMetrics(account, externalPostId) {
    if (!externalPostId) {
      throw new Error('[instagram adapter] fetchMetrics: empty externalPostId');
    }
    if (!account.accessToken) {
      throw new Error('[instagram adapter] fetchMetrics: missing access token');
    }

    const insightsUrl = new URL(`${GRAPH_API_BASE}/${externalPostId}/insights`);
    insightsUrl.searchParams.set('metric', 'impressions,reach,likes,comments,saves');
    insightsUrl.searchParams.set('access_token', account.accessToken);

    const result = await graphFetch<{
      data?: Array<{
        name: string;
        values?: Array<{ value: number }>;
      }>;
    }>(insightsUrl.toString());

    let impressions = 0;
    let reach = 0;
    let likes = 0;
    let comments = 0;
    let saves = 0;

    const data = result.data || [];
    for (const metric of data) {
      // IG insights return one entry per metric, each with a single-value
      // `values` array (lifetime aggregation).
      const value = metric.values?.[0]?.value;
      if (typeof value !== 'number') continue;
      switch (metric.name) {
        case 'impressions':
          impressions = value;
          break;
        case 'reach':
          reach = value;
          break;
        case 'likes':
          likes = value;
          break;
        case 'comments':
          comments = value;
          break;
        case 'saves':
          saves = value;
          break;
      }
    }

    const metrics: PlatformMetrics = {
      likes,
      comments,
      // IG has no native "shares" metric — saves is the closest semantic
      // proxy (user took an action to retain the post). We surface the
      // raw saves value in extraMetrics so the analytics dashboard can
      // display "Saves" distinctly when relevant.
      shares: saves,
      impressions,
      reach,
      // IG doesn't expose a clicks metric for image posts.
      clicks: 0,
      extraMetrics: {
        saves,
        platform: 'instagram',
      },
    };
    return metrics;
  },
};

// ─── Reputation & Comment Management Helpers ──────────────────────────────────

const GRAPH_REPUTATION_BASE = 'https://graph.facebook.com/v21.0';

export interface InstagramCommentItem {
  externalId: string;
  commentId: string;
  mediaId: string;
  mediaCaption?: string;
  permalink?: string | null;
  authorUsername: string;
  comment: string;
  createdTime?: string;
  existingReplyText?: string | null;
  existingReplyTime?: string | null;
}

function detectInstagramPermissionGap(errMsg: string): string | undefined {
  if (/instagram_manage_comments/i.test(errMsg)) return 'instagram_manage_comments';
  if (/instagram_basic/i.test(errMsg)) return 'instagram_basic';
  if (/\(code (10|200|190)\)|permission|authorized|capability/i.test(errMsg)) {
    return 'instagram_manage_comments';
  }
  return undefined;
}

/**
 * Fetch recent comments on Instagram Business media posts/Reels.
 * Requires `instagram_basic` + `instagram_manage_comments`.
 */
export async function fetchInstagramComments(
  account: SocialAccountData,
): Promise<{ items: InstagramCommentItem[]; missingPermission?: string; error?: string }> {
  const igBusinessId = getIgBusinessId(account);
  if (!igBusinessId || !account.accessToken) {
    return { items: [], error: 'Missing Instagram Business Account ID or access token' };
  }

  const igHandle = (account.accountName || '').replace(/^@/, '').trim().toLowerCase();
  const url = new URL(`${GRAPH_REPUTATION_BASE}/${igBusinessId}/media`);
  url.searchParams.set(
    'fields',
    'id,caption,permalink,timestamp,comments.limit(25){id,text,username,timestamp,replies{id,text,username,timestamp}}',
  );
  url.searchParams.set('limit', '15');
  url.searchParams.set('access_token', account.accessToken);

  try {
    const res = await graphFetch<{
      data?: Array<{
        id?: string;
        caption?: string;
        permalink?: string;
        comments?: {
          data?: Array<{
            id?: string;
            text?: string;
            username?: string;
            timestamp?: string;
            replies?: {
              data?: Array<{
                id?: string;
                text?: string;
                username?: string;
                timestamp?: string;
              }>;
            };
          }>;
        };
      }>;
    }>(url.toString());

    const items: InstagramCommentItem[] = [];
    for (const media of res.data || []) {
      const mediaId = media.id || '';
      const comments = media.comments?.data || [];
      for (const c of comments) {
        if (!c.id || !c.text?.trim()) continue;
        const username = (c.username || '').trim();
        // Skip comments left by the business account itself
        if (igHandle && username.toLowerCase() === igHandle) continue;

        const replies = c.replies?.data || [];
        const businessReply =
          (igHandle
            ? replies.find((r) => (r.username || '').trim().toLowerCase() === igHandle && r.text?.trim())
            : undefined) || replies[0];

        items.push({
          externalId: `ig_comment:${c.id}`,
          commentId: c.id,
          mediaId,
          mediaCaption: media.caption?.trim(),
          permalink: media.permalink || null,
          authorUsername: username || 'Instagram User',
          comment: c.text.trim(),
          createdTime: c.timestamp,
          existingReplyText: businessReply?.text?.trim() || null,
          existingReplyTime: businessReply?.timestamp || null,
        });
      }
    }

    return { items };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      items: [],
      missingPermission: detectInstagramPermissionGap(msg),
      error: msg,
    };
  }
}

/**
 * Reply to an Instagram comment (`POST /{commentId}/replies`).
 * Requires `instagram_manage_comments`.
 */
export async function replyToInstagramComment(
  account: SocialAccountData,
  commentId: string,
  message: string,
): Promise<{ id: string }> {
  if (!account.accessToken) {
    throw new Error('[instagram adapter] Cannot reply: missing access token');
  }
  const cleanId = commentId.trim();
  const cleanMessage = message.trim();
  if (!cleanId || !cleanMessage) {
    throw new Error('[instagram adapter] Cannot reply: comment ID and message are required');
  }

  const body = new URLSearchParams();
  body.set('message', cleanMessage);
  body.set('access_token', account.accessToken);

  const res = await graphFetch<{ id?: string }>(
    `${GRAPH_REPUTATION_BASE}/${encodeURIComponent(cleanId)}/replies`,
    {
      method: 'POST',
      body,
    },
  );

  return { id: res.id || '' };
}

/**
 * Fetch recent Instagram DM conversations & messages for a connected Instagram
 * Business Account (via its linked Facebook Page ID with `platform=instagram`).
 * Requires `instagram_manage_messages` permission.
 */
export async function fetchInstagramConversations(
  account: SocialAccountData,
  limit = 15,
): Promise<{
  threads: Array<{
    conversationId: string;
    participantId: string;
    participantName?: string;
    messages: Array<{
      id: string;
      message: string;
      fromId: string;
      fromName?: string;
      direction: 'inbound' | 'outbound';
      createdTime: string;
    }>;
  }>;
  error?: string;
  missingPermission?: string;
}> {
  if (!account.accessToken) {
    return { threads: [], error: 'Missing Instagram access token' };
  }
  let pageId = '';
  try {
    const meta = account.metadataJson ? JSON.parse(account.metadataJson) : {};
    pageId = String(meta?.pageId || meta?.facebookPageId || '').trim();
  } catch {}
  const targetId = pageId || account.accountId;
  if (!targetId) {
    return { threads: [], error: 'Missing Instagram/Page ID' };
  }

  const params = new URLSearchParams({
    platform: 'instagram',
    fields: 'id,updated_time,participants,messages.limit(15){id,message,from,created_time}',
    limit: String(Math.min(limit, 25)),
    access_token: account.accessToken,
  });

  try {
    type IgConvRes = {
      data?: Array<{
        id: string;
        participants?: { data?: Array<{ id: string; name?: string; username?: string }> };
        messages?: {
          data?: Array<{
            id: string;
            message?: string;
            from?: { id: string; name?: string; username?: string };
            created_time?: string;
          }>;
        };
      }>;
    };

    const primaryRes = await graphFetch<IgConvRes>(
      `${GRAPH_REPUTATION_BASE}/${encodeURIComponent(targetId)}/conversations?${params.toString()}`,
    );

    const otherParams = new URLSearchParams(params);
    otherParams.set('folder', 'other');
    const otherRes = await graphFetch<IgConvRes>(
      `${GRAPH_REPUTATION_BASE}/${encodeURIComponent(targetId)}/conversations?${otherParams.toString()}`,
    ).catch(() => ({ data: [] }));

    const seenConvIds = new Set<string>();
    const allConvs = [...(primaryRes.data || []), ...(otherRes.data || [])].filter((c) => {
      if (!c?.id || seenConvIds.has(c.id)) return false;
      seenConvIds.add(c.id);
      return true;
    });

    const threads: Array<{
      conversationId: string;
      participantId: string;
      participantName?: string;
      messages: Array<{
        id: string;
        message: string;
        fromId: string;
        fromName?: string;
        direction: 'inbound' | 'outbound';
        createdTime: string;
      }>;
    }> = [];

    for (const conv of allConvs) {
      const other = (conv.participants?.data || []).find(
        (p) => p.id !== account.accountId && p.id !== targetId,
      );
      if (!other?.id) continue;
      const msgs = (conv.messages?.data || [])
        .filter((m) => Boolean(m.message && m.message.trim()))
        .reverse()
        .map((m) => ({
          id: m.id,
          message: String(m.message || '').trim(),
          fromId: m.from?.id || other.id,
          fromName: m.from?.name || m.from?.username,
          direction: (
            m.from?.id === account.accountId || m.from?.id === targetId
              ? 'outbound'
              : 'inbound'
          ) as 'inbound' | 'outbound',
          createdTime: m.created_time || new Date().toISOString(),
        }));
      threads.push({
        conversationId: conv.id,
        participantId: other.id,
        participantName: other.name || other.username,
        messages: msgs,
      });
    }
    return { threads };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      threads: [],
      error: msg,
      missingPermission: /\(code (10|200|190)\)|instagram_manage_messages|permission/i.test(msg)
        ? 'instagram_manage_messages'
        : undefined,
    };
  }
}

// ─── Register ──────────────────────────────────────────────────────────────

registerAdapter(instagramAdapter);

export {};
