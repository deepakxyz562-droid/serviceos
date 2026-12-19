/**
 * Facebook Platform Adapter
 * --------------------------
 *
 * Implements the `PlatformAdapter` contract from `src/lib/social/types.ts`
 * for Facebook Pages publishing.
 *
 * WHAT THIS ADAPTER DOES:
 *   - `publish`       — creates a text/link post or a photo post on a FB Page
 *   - `refreshToken`  — no-op (FB Page tokens are long-lived and don't expire
 *                        until the user revokes access or 60 days pass with
 *                        no use; we still implement the method to satisfy the
 *                        optional interface contract, returning as-is)
 *   - `fetchMetrics`  — pulls FB post insights + like/comment/share counts,
 *                        normalizes into the unified `PlatformMetrics` shape
 *
 * API ENDPOINTS USED (Graph API v18.0):
 *   - POST /{pageId}/feed       (text + link posts)
 *   - POST /{pageId}/photos     (single-image posts)
 *   - GET  /{postId}/insights   (post_impressions, post_reach, post_engaged_users)
 *   - GET  /{postId}?fields=likes.summary(true),comments.summary(true),shares
 *
 * TOKEN NOTES:
 *   - We require the FB Page access token (long-lived, ~60 days), which the
 *     OAuth callback stores encrypted in SocialAccount.accessToken.
 *   - The Page ID is stored in `account.metadata.pageId` by the OAuth flow.
 *   - We DON'T implement token refresh — FB Page tokens don't have refresh
 *     tokens. The user reconnects via OAuth when they expire.
 *
 * GRAPH API VERSIONING:
 *   We pin to v18.0 (per task spec). Upgrading requires testing the response
 *   shapes — the deprecation calendar is at
 *   https://developers.facebook.com/docs/graph-api/changelog.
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
 * Extract the Facebook Page ID from the account's metadata.
 *
 * Stored by the OAuth callback as `metadata.pageId`. Falls back to
 * `account.accountId` for backwards compatibility (older rows may not have
 * the metadata field populated).
 */
function getPageId(account: SocialAccountData): string {
  const metaPageId = account.metadata?.pageId;
  if (typeof metaPageId === 'string' && metaPageId.trim()) {
    return metaPageId.trim();
  }
  // Fallback: for FB, accountId IS the pageId (OAuth stores it that way).
  return account.accountId;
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
 * Split a "{pageId}_{postId}" composite ID into its parts.
 *
 * FB's /feed endpoint returns post IDs in this format. To call /insights
 * we just need the composite ID (Graph API accepts it as-is), but we also
 * want to log the individual parts for debugging.
 */
function parsePostId(externalPostId: string): { pageId: string; postId: string } {
  const underscoreIdx = externalPostId.indexOf('_');
  if (underscoreIdx === -1) {
    return { pageId: '', postId: externalPostId };
  }
  return {
    pageId: externalPostId.slice(0, underscoreIdx),
    postId: externalPostId.slice(underscoreIdx + 1),
  };
}

/**
 * Wrapper around fetch() that throws a typed Error on non-2xx responses,
 * including the Graph API error body in the message for easier debugging.
 *
 * Graph API errors look like:
 *   { error: { message, type, code, fbtrace_id, error_subcode } }
 */
async function graphFetch<T>(
  url: string,
  options: RequestInit = {},
): Promise<T> {
  const isFormData = typeof FormData !== 'undefined' && options.body instanceof FormData;
  const headers: Record<string, string> = {
    Accept: 'application/json',
    ...((options.headers as Record<string, string>) || {}),
  };
  if (options.body && !isFormData && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/x-www-form-urlencoded';
  }

  const res = await fetch(url, {
    ...options,
    signal: options.signal || AbortSignal.timeout(25_000),
    headers,
  });

  if (!res.ok) {
    let detail = '';
    try {
      const errBody = await res.json();
      // Graph API error envelope: { error: { message, type, code, ... } }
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
    throw new Error(`[facebook adapter] Graph API ${res.status}: ${detail}`);
  }

  return (await res.json()) as T;
}

// ─── Adapter implementation ────────────────────────────────────────────────

const facebookAdapter: PlatformAdapter = {
  platform: 'facebook',

  /**
   * Publish a post to a Facebook Page.
   *
   * Decision tree:
   *   - If params.mediaUrls has at least one URL → publish as a photo post
   *     via /{pageId}/photos (uses the first image; FB multi-photo posts
   *     require multiple API calls + a published post patch — out of scope
   *     for the v1 adapter).
   *   - Else → publish as a text/link post via /{pageId}/feed. If
   *     params.linkUrl is set, it's attached as a link preview.
   *
   * Returns { externalPostId }:
   *   - Feed posts return `{ id: "{pageId}_{postId}" }` — used as-is.
   *   - Photo posts return `{ id: "photoId", post_id: "{pageId}_{postId}" }`.
   *     We prefer `post_id` (the feed story) when present so /insights works.
   */
  async publish(account, params) {
    const pageId = getPageId(account);
    if (!pageId) {
      throw new Error('[facebook adapter] Cannot publish: missing Facebook Page ID');
    }
    if (!account.accessToken) {
      throw new Error('[facebook adapter] Cannot publish: missing access token');
    }

    const message = (params.content || '').trim();
    const hasMedia = Array.isArray(params.mediaUrls) && params.mediaUrls.length > 0;

    // ─── Media post (Video or Photo) ───
    if (hasMedia) {
      const mediaUrl = params.mediaUrls[0];
      if (!mediaUrl) {
        throw new Error('[facebook adapter] mediaUrls[0] is empty');
      }

      // Video post via /{pageId}/videos
      if (isVideoUrl(mediaUrl)) {
        const videoBody = new URLSearchParams();
        videoBody.set('file_url', mediaUrl);
        videoBody.set('access_token', account.accessToken);
        if (message) videoBody.set('description', message);

        const videoRes = await graphFetch<{ id: string }>(
          `${GRAPH_API_BASE}/${pageId}/videos`,
          {
            method: 'POST',
            body: videoBody,
          },
        );

        if (!videoRes.id) {
          throw new Error('[facebook adapter] Video publish returned no ID');
        }

        const externalPostId = `${pageId}_${videoRes.id}`;
        let permalink = `https://www.facebook.com/${externalPostId}`;
        try {
          const postInfo = await graphFetch<{ permalink_url?: string }>(
            `${GRAPH_API_BASE}/${externalPostId}?fields=permalink_url&access_token=${account.accessToken}`,
          );
          if (postInfo?.permalink_url) permalink = postInfo.permalink_url;
        } catch {}
        return { externalPostId, permalink };
      }

      // Photo post via /{pageId}/photos
      let photoRes: { id: string; post_id?: string };

      if (mediaUrl.startsWith('data:')) {
        const match = mediaUrl.match(/^data:([^;]+);base64,(.+)$/);
        if (match) {
          const mimeType = match[1] || 'image/jpeg';
          const buffer = Buffer.from(match[2], 'base64');
          const formData = new FormData();
          formData.append('access_token', account.accessToken);
          if (message) formData.append('caption', message);
          formData.append('published', 'true');
          const blob = new Blob([buffer], { type: mimeType });
          formData.append('source', blob, 'post.jpg');

          photoRes = await graphFetch<{
            id: string;
            post_id?: string;
          }>(`${GRAPH_API_BASE}/${pageId}/photos`, {
            method: 'POST',
            body: formData,
          });
        } else {
          throw new Error('[facebook adapter] Malformed data URI for photo upload');
        }
      } else {
        const body = new URLSearchParams();
        body.set('url', mediaUrl);
        body.set('access_token', account.accessToken);
        if (message) body.set('caption', message);
        body.set('published', 'true');

        photoRes = await graphFetch<{
          id: string;
          post_id?: string;
        }>(`${GRAPH_API_BASE}/${pageId}/photos`, {
          method: 'POST',
          body,
        });
      }

      // Prefer post_id (composite, suitable for /insights) over the bare
      // photoId. If only photoId is returned, we synthesize the composite
      // form so callers can treat both shapes uniformly.
      const externalPostId = photoRes.post_id || `${pageId}_${photoRes.id}`;
      let permalink = `https://www.facebook.com/${externalPostId}`;
      try {
        const postInfo = await graphFetch<{ permalink_url?: string }>(
          `${GRAPH_API_BASE}/${externalPostId}?fields=permalink_url&access_token=${account.accessToken}`,
        );
        if (postInfo?.permalink_url) permalink = postInfo.permalink_url;
      } catch {}
      return { externalPostId, permalink };
    }

    // ─── Text + optional link post ───
    if (!message && !params.linkUrl) {
      throw new Error(
        '[facebook adapter] Cannot publish empty post: provide content or media',
      );
    }

    const body = new URLSearchParams();
    body.set('access_token', account.accessToken);
    if (message) body.set('message', message);
    if (params.linkUrl) body.set('link', params.linkUrl);

    const feedRes = await graphFetch<{ id: string }>(
      `${GRAPH_API_BASE}/${pageId}/feed`,
      {
        method: 'POST',
        body,
      },
    );

    if (!feedRes.id) {
      throw new Error('[facebook adapter] Graph API returned no post ID');
    }
    let permalink = `https://www.facebook.com/${feedRes.id}`;
    try {
      const postInfo = await graphFetch<{ permalink_url?: string }>(
        `${GRAPH_API_BASE}/${feedRes.id}?fields=permalink_url&access_token=${account.accessToken}`,
      );
      if (postInfo?.permalink_url) permalink = postInfo.permalink_url;
    } catch {}
    return { externalPostId: feedRes.id, permalink };
  },

  /**
   * Refresh the access token.
   *
   * FB Page tokens obtained via the long-lived user token exchange are
   * themselves long-lived (60 days) and have NO refresh token. There's
   * nothing to refresh here — the user must reconnect via OAuth when the
   * token expires. We return the existing token as-is so the publisher's
   * `refreshExpiredToken()` helper treats this as a no-op.
   */
  async refreshToken(account) {
    return {
      accessToken: account.accessToken,
      refreshToken: account.refreshToken,
      tokenExpiry: account.tokenExpiry,
    };
  },

  /**
   * Fetch metrics for a published FB post.
   *
   * Two Graph API calls:
   *   1. GET /{postId}/insights?metric=post_impressions,post_reach,post_engaged_users
   *      → returns impressions, reach, and engaged_users.
   *   2. GET /{postId}?fields=likes.summary(true),comments.summary(true),shares
   *      → returns total like/comment/share counts (the .summary(true)
   *        modifier returns the aggregate count even on paginated fields).
   *
   * We map these into the unified `PlatformMetrics` shape:
   *   - likes      ← likes.summary.total_count
   *   - comments   ← comments.summary.total_count
   *   - shares     ← shares.count (or 0)
   *   - impressions← post_impressions.values[0].value
   *   - reach      ← post_reach.values[0].value
   *   - clicks     ← post_engaged_users.values[0].value (closest available
   *                  proxy; FB doesn't expose a raw "clicks" metric at this
   *                  tier — engaged_users counts unique users who clicked
   *                  anywhere on the post)
   *
   * Both calls are made in parallel and partial failures (e.g. insights
   * available but like-count call fails) are tolerated — we return what we
   * got with zeros for missing fields.
   */
  async fetchMetrics(account, externalPostId) {
    const { postId } = parsePostId(externalPostId);
    const targetId = postId || externalPostId;
    if (!targetId) {
      throw new Error('[facebook adapter] fetchMetrics: empty externalPostId');
    }
    if (!account.accessToken) {
      throw new Error('[facebook adapter] fetchMetrics: missing access token');
    }

    // Build both request URLs up front so we can fire them in parallel.
    const insightsUrl = new URL(`${GRAPH_API_BASE}/${targetId}/insights`);
    insightsUrl.searchParams.set('metric', 'post_impressions,post_reach,post_engaged_users');
    insightsUrl.searchParams.set('access_token', account.accessToken);

    const fieldsUrl = new URL(`${GRAPH_API_BASE}/${targetId}`);
    fieldsUrl.searchParams.set('fields', 'likes.summary(true),comments.summary(true),shares');
    fieldsUrl.searchParams.set('access_token', account.accessToken);

    // Fire both in parallel. Use allSettled so a failure on one doesn't
    // nuke the entire metrics fetch — we'll gracefully degrade to zeros
    // for whichever call failed.
    const [insightsResult, fieldsResult] = await Promise.allSettled([
      graphFetch<{
        data?: Array<{
          name: string;
          values?: Array<{ value: number }>;
        }>;
      }>(insightsUrl.toString()),
      graphFetch<{
        likes?: { summary?: { total_count?: number } };
        comments?: { summary?: { total_count?: number } };
        shares?: { count?: number };
      }>(fieldsUrl.toString()),
    ]);

    // ─── Normalize insights ───
    let impressions = 0;
    let reach = 0;
    let engagedUsers = 0;

    if (insightsResult.status === 'fulfilled') {
      const data = insightsResult.value.data || [];
      for (const metric of data) {
        // Insights metrics return an array of { value } entries — typically
        // one entry per lifetime period. We take the first (current) value.
        const value = metric.values?.[0]?.value;
        if (typeof value !== 'number') continue;
        if (metric.name === 'post_impressions') impressions = value;
        else if (metric.name === 'post_reach') reach = value;
        else if (metric.name === 'post_engaged_users') engagedUsers = value;
      }
    } else {
      console.warn(
        `[facebook adapter] insights call failed for ${targetId}:`,
        insightsResult.reason?.message || insightsResult.reason,
      );
    }

    // ─── Normalize like/comment/share counts ───
    let likes = 0;
    let comments = 0;
    let shares = 0;
    if (fieldsResult.status === 'fulfilled') {
      likes = fieldsResult.value.likes?.summary?.total_count ?? 0;
      comments = fieldsResult.value.comments?.summary?.total_count ?? 0;
      shares = fieldsResult.value.shares?.count ?? 0;
    } else {
      console.warn(
        `[facebook adapter] fields call failed for ${targetId}:`,
        fieldsResult.reason?.message || fieldsResult.reason,
      );
    }

    const metrics: PlatformMetrics = {
      likes,
      comments,
      shares,
      impressions,
      reach,
      // FB doesn't expose a raw "link clicks" metric for organic Page posts
      // at the standard tier. engaged_users (unique users who clicked
      // anywhere on the post) is the closest available proxy.
      clicks: engagedUsers,
      extraMetrics: {
        engagedUsers,
        platform: 'facebook',
      },
    };
    return metrics;
  },
};

// ─── Reputation & Comment Management Helpers ──────────────────────────────────

const GRAPH_REPUTATION_BASE = 'https://graph.facebook.com/v21.0';

export interface FacebookPageRatingItem {
  externalId: string;
  reviewerId?: string;
  reviewerName: string;
  rating: number;
  recommendationType?: 'positive' | 'negative' | null;
  comment: string;
  createdTime?: string;
  replyTargetId: string | null;
  existingReplyText?: string | null;
  existingReplyTime?: string | null;
  permalink?: string | null;
}

export interface FacebookPageCommentItem {
  externalId: string;
  commentId: string;
  postId: string;
  postMessage?: string;
  permalink?: string | null;
  authorId?: string;
  authorName: string;
  comment: string;
  createdTime?: string;
  existingReplyText?: string | null;
  existingReplyTime?: string | null;
}

function detectMetaPermissionGap(errMsg: string, fallbackScope: string): string | undefined {
  if (/pages_read_user_content/i.test(errMsg)) return 'pages_read_user_content';
  if (/pages_manage_engagement/i.test(errMsg)) return 'pages_manage_engagement';
  if (/pages_read_engagement/i.test(errMsg)) return 'pages_read_engagement';
  if (/\(code (10|200|190)\)|permission|authorized|capability/i.test(errMsg)) {
    return fallbackScope;
  }
  return undefined;
}

/**
 * Fetch Facebook Page Reviews / Recommendations (`GET /{pageId}/ratings`).
 * Requires `pages_read_user_content` on the Page Access Token.
 */
export async function fetchFacebookPageRatings(
  account: SocialAccountData,
): Promise<{ items: FacebookPageRatingItem[]; missingPermission?: string; error?: string }> {
  const pageId = getPageId(account);
  if (!pageId || !account.accessToken) {
    return { items: [], error: 'Missing Facebook Page ID or access token' };
  }

  const url = new URL(`${GRAPH_REPUTATION_BASE}/${pageId}/ratings`);
  url.searchParams.set(
    'fields',
    'reviewer{id,name},rating,recommendation_type,review_text,created_time,open_graph_story{id,message,comments.limit(5){id,from,message,created_time}}',
  );
  url.searchParams.set('limit', '50');
  url.searchParams.set('access_token', account.accessToken);

  try {
    const res = await graphFetch<{
      data?: Array<{
        reviewer?: { id?: string; name?: string };
        rating?: number;
        recommendation_type?: 'positive' | 'negative';
        review_text?: string;
        created_time?: string;
        open_graph_story?: {
          id?: string;
          message?: string;
          comments?: {
            data?: Array<{
              id?: string;
              from?: { id?: string; name?: string };
              message?: string;
              created_time?: string;
            }>;
          };
        };
      }>;
    }>(url.toString());

    const items: FacebookPageRatingItem[] = [];
    for (const row of res.data || []) {
      const reviewerId = row.reviewer?.id?.trim();
      const reviewerName = row.reviewer?.name?.trim() || 'Facebook User';
      const storyId = row.open_graph_story?.id?.trim() || null;
      const recType = row.recommendation_type === 'negative'
        ? 'negative'
        : row.recommendation_type === 'positive'
          ? 'positive'
          : null;
      const rating =
        typeof row.rating === 'number' && Number.isFinite(row.rating) && row.rating >= 1 && row.rating <= 5
          ? Math.round(row.rating)
          : recType === 'negative'
            ? 1
            : 5;
      const comment =
        (row.review_text || row.open_graph_story?.message || '').trim() ||
        (recType === 'negative'
          ? 'Does not recommend on Facebook'
          : recType === 'positive'
            ? 'Recommends on Facebook'
            : '');

      // Look for an existing reply from the Page itself inside open_graph_story.comments
      const storyComments = row.open_graph_story?.comments?.data || [];
      const pageReply = storyComments.find(
        (c) => c.from?.id === pageId && typeof c.message === 'string' && c.message.trim(),
      );

      const externalKey = storyId || `${reviewerId || reviewerName}_${row.created_time || ''}`;
      items.push({
        externalId: `fb_rating:${pageId}:${externalKey}`,
        reviewerId,
        reviewerName,
        rating,
        recommendationType: recType,
        comment,
        createdTime: row.created_time,
        replyTargetId: storyId,
        existingReplyText: pageReply?.message?.trim() || null,
        existingReplyTime: pageReply?.created_time || null,
        permalink: `https://www.facebook.com/${pageId}/reviews`,
      });
    }

    return { items };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      items: [],
      missingPermission: detectMetaPermissionGap(msg, 'pages_read_user_content'),
      error: msg,
    };
  }
}

/**
 * Fetch recent comments on Facebook Page posts (`GET /{pageId}/posts` with nested comments).
 */
export async function fetchFacebookPageComments(
  account: SocialAccountData,
): Promise<{ items: FacebookPageCommentItem[]; missingPermission?: string; error?: string }> {
  const pageId = getPageId(account);
  if (!pageId || !account.accessToken) {
    return { items: [], error: 'Missing Facebook Page ID or access token' };
  }

  const url = new URL(`${GRAPH_REPUTATION_BASE}/${pageId}/posts`);
  url.searchParams.set(
    'fields',
    'id,message,permalink_url,created_time,comments.limit(20){id,from,message,created_time,comments.limit(5){id,from,message,created_time}}',
  );
  url.searchParams.set('limit', '15');
  url.searchParams.set('access_token', account.accessToken);

  try {
    const res = await graphFetch<{
      data?: Array<{
        id?: string;
        message?: string;
        permalink_url?: string;
        comments?: {
          data?: Array<{
            id?: string;
            from?: { id?: string; name?: string };
            message?: string;
            created_time?: string;
            comments?: {
              data?: Array<{
                id?: string;
                from?: { id?: string; name?: string };
                message?: string;
                created_time?: string;
              }>;
            };
          }>;
        };
      }>;
    }>(url.toString());

    const items: FacebookPageCommentItem[] = [];
    for (const post of res.data || []) {
      const postId = post.id || '';
      const comments = post.comments?.data || [];
      for (const c of comments) {
        if (!c.id || !c.message?.trim()) continue;
        // Skip comments authored by the Page itself
        if (c.from?.id && c.from.id === pageId) continue;

        const subComments = c.comments?.data || [];
        const pageReply =
          subComments.find((r) => r.from?.id === pageId && r.message?.trim()) || subComments[0];

        items.push({
          externalId: `fb_comment:${c.id}`,
          commentId: c.id,
          postId,
          postMessage: post.message?.trim(),
          permalink: post.permalink_url || (postId ? `https://www.facebook.com/${postId}` : null),
          authorId: c.from?.id,
          authorName: c.from?.name?.trim() || 'Facebook User',
          comment: c.message.trim(),
          createdTime: c.created_time,
          existingReplyText: pageReply?.message?.trim() || null,
          existingReplyTime: pageReply?.created_time || null,
        });
      }
    }

    return { items };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      items: [],
      missingPermission: detectMetaPermissionGap(msg, 'pages_read_engagement'),
      error: msg,
    };
  }
}

/**
 * Post a reply to a Facebook Page comment or review story (`POST /{targetId}/comments`).
 * Requires `pages_manage_engagement`.
 */
export async function replyToFacebookComment(
  account: SocialAccountData,
  targetId: string,
  message: string,
): Promise<{ id: string }> {
  if (!account.accessToken) {
    throw new Error('[facebook adapter] Cannot reply: missing access token');
  }
  const cleanTarget = targetId.trim();
  const cleanMessage = message.trim();
  if (!cleanTarget || !cleanMessage) {
    throw new Error('[facebook adapter] Cannot reply: target ID and message are required');
  }

  const body = new URLSearchParams();
  body.set('message', cleanMessage);
  body.set('access_token', account.accessToken);

  const res = await graphFetch<{ id?: string }>(
    `${GRAPH_REPUTATION_BASE}/${encodeURIComponent(cleanTarget)}/comments`,
    {
      method: 'POST',
      body,
    },
  );

  return { id: res.id || '' };
}

export interface MetaGraphConversationThread {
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
}

/**
 * Fetch recent Messenger conversations & messages for a connected Facebook Page.
 * Requires `pages_messaging` permission.
 */
export async function fetchFacebookConversations(
  account: SocialAccountData,
  limit = 15,
): Promise<{
  threads: MetaGraphConversationThread[];
  error?: string;
  missingPermission?: string;
}> {
  if (!account.accessToken || !account.accountId) {
    return { threads: [], error: 'Missing Facebook Page ID or access token' };
  }

  const params = new URLSearchParams({
    fields: 'id,updated_time,participants,messages.limit(15){id,message,from,created_time}',
    limit: String(Math.min(limit, 25)),
    access_token: account.accessToken,
  });

  try {
    const res = await graphFetch<{
      data?: Array<{
        id: string;
        participants?: { data?: Array<{ id: string; name?: string }> };
        messages?: {
          data?: Array<{
            id: string;
            message?: string;
            from?: { id: string; name?: string };
            created_time?: string;
          }>;
        };
      }>;
    }>(`${GRAPH_REPUTATION_BASE}/${encodeURIComponent(account.accountId)}/conversations?${params.toString()}`);

    const threads: MetaGraphConversationThread[] = [];
    for (const conv of res.data || []) {
      const other = (conv.participants?.data || []).find((p) => p.id !== account.accountId);
      if (!other?.id) continue;
      const msgs = (conv.messages?.data || [])
        .filter((m) => Boolean(m.message && m.message.trim()))
        .reverse()
        .map((m) => ({
          id: m.id,
          message: String(m.message || '').trim(),
          fromId: m.from?.id || other.id,
          fromName: m.from?.name,
          direction: (m.from?.id === account.accountId ? 'outbound' : 'inbound') as 'inbound' | 'outbound',
          createdTime: m.created_time || new Date().toISOString(),
        }));
      threads.push({
        conversationId: conv.id,
        participantId: other.id,
        participantName: other.name,
        messages: msgs,
      });
    }
    return { threads };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      threads: [],
      error: msg,
      missingPermission: detectMetaPermissionGap(msg, 'pages_messaging'),
    };
  }
}

// ─── Register ──────────────────────────────────────────────────────────────

registerAdapter(facebookAdapter);

export {};
