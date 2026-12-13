import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { mockDb, mockGenerateReply, mockResolveCtx } = vi.hoisted(() => ({
  mockDb: {
    socialAccount: {
      findMany: vi.fn(),
    },
    tenant: {
      findUnique: vi.fn(),
    },
    review: {
      findMany: vi.fn(),
      findFirst: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
    },
  },
  mockGenerateReply: vi.fn(),
  mockResolveCtx: vi.fn(),
}));

vi.mock('@/lib/db', () => ({ db: mockDb }));
vi.mock('@/lib/social/crypto', () => ({
  decryptToken: (val: string) => val,
  encryptToken: (val: string) => val,
}));
vi.mock('@/lib/reviews/generate-reply', () => ({
  generateReviewReplyDraft: mockGenerateReply,
  resolveReviewBusinessContext: mockResolveCtx,
}));
vi.mock('@/lib/bgos/bootstrap-cache', () => ({
  invalidateBootstrapCache: vi.fn(),
}));

import {
  fetchFacebookPageRatings,
  fetchFacebookPageComments,
  replyToFacebookComment,
} from '@/lib/social/adapters/facebook';
import {
  fetchInstagramComments,
  replyToInstagramComment,
} from '@/lib/social/adapters/instagram';
import {
  inferCommentRating,
  publishMetaReply,
  syncMetaReviewsForTenant,
} from '@/lib/reviews/sync-meta-service';
import type { SocialAccountData } from '@/lib/social/types';

const fbAccount: SocialAccountData = {
  id: 'sa_fb_1',
  platform: 'facebook',
  accountId: 'page_123',
  accountName: 'Siftly Demo Page',
  accessToken: 'fb_page_tok',
  metadata: { pageId: 'page_123' },
};

const igAccount: SocialAccountData = {
  id: 'sa_ig_1',
  platform: 'instagram',
  accountId: 'ig_456',
  accountName: 'siftly_official',
  accessToken: 'ig_page_tok',
  metadata: { igBusinessId: 'ig_456', pageId: 'page_123' },
};

describe('Meta Reviews, Comments & Auto-Reply Integration', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('fetches Facebook Page ratings and detects missing pages_read_user_content gracefully', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              data: [
                {
                  reviewer: { id: 'u_1', name: 'Aarav Patel' },
                  recommendation_type: 'positive',
                  review_text: 'Quick turnaround and helpful team!',
                  created_time: '2026-12-10T10:00:00Z',
                  open_graph_story: { id: 'story_99' },
                },
              ],
            }),
            { status: 200 },
          ),
        )
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              error: { message: '(#200) Requires pages_read_user_content permission', code: 200 },
            }),
            { status: 403 },
          ),
        ),
    );

    const okRes = await fetchFacebookPageRatings(fbAccount);
    expect(okRes.missingPermission).toBeUndefined();
    expect(okRes.items).toHaveLength(1);
    expect(okRes.items[0]).toMatchObject({
      reviewerName: 'Aarav Patel',
      rating: 5,
      replyTargetId: 'story_99',
    });

    const deniedRes = await fetchFacebookPageRatings(fbAccount);
    expect(deniedRes.items).toEqual([]);
    expect(deniedRes.missingPermission).toBe('pages_read_user_content');
  });

  it('fetches Facebook & Instagram comments and posts replies via Graph API', async () => {
    const mockFetch = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            data: [
              {
                id: 'page_123_post_1',
                permalink_url: 'https://facebook.com/post/1',
                comments: {
                  data: [
                    {
                      id: 'fb_c_1',
                      from: { id: 'cust_1', name: 'Neha' },
                      message: 'Love your service!',
                      created_time: '2026-12-11T09:00:00Z',
                    },
                  ],
                },
              },
            ],
          }),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            data: [
              {
                id: 'ig_media_1',
                permalink: 'https://instagram.com/p/abc',
                comments: {
                  data: [
                    {
                      id: 'ig_c_1',
                      username: 'rohit_k',
                      text: 'Great quality work!',
                      timestamp: '2026-12-11T11:00:00Z',
                    },
                  ],
                },
              },
            ],
          }),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(new Response(JSON.stringify({ id: 'fb_reply_1' }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ id: 'ig_reply_1' }), { status: 200 }));

    vi.stubGlobal('fetch', mockFetch);

    const fbComments = await fetchFacebookPageComments(fbAccount);
    expect(fbComments.items).toHaveLength(1);
    expect(fbComments.items[0].commentId).toBe('fb_c_1');

    const igComments = await fetchInstagramComments(igAccount);
    expect(igComments.items).toHaveLength(1);
    expect(igComments.items[0].commentId).toBe('ig_c_1');

    const fbReply = await replyToFacebookComment(fbAccount, 'fb_c_1', 'Thank you Neha!');
    expect(fbReply.id).toBe('fb_reply_1');

    const igReply = await replyToInstagramComment(igAccount, 'ig_c_1', 'Thanks Rohit!');
    expect(igReply.id).toBe('ig_reply_1');
  });

  it('infers sentiment ratings and syncs + auto-replies to new Meta items', async () => {
    expect(inferCommentRating('Worst service ever, total waste')).toBe(1);
    expect(inferCommentRating('What is the price?')).toBe(4);
    expect(inferCommentRating('Awesome experience!')).toBe(5);

    mockDb.socialAccount.findMany.mockResolvedValue([
      { ...fbAccount, accessToken: 'fb_page_tok', metadata: JSON.stringify(fbAccount.metadata) },
      { ...igAccount, accessToken: 'ig_page_tok', metadata: JSON.stringify(igAccount.metadata) },
    ]);
    mockDb.tenant.findUnique.mockResolvedValue({
      name: 'Siftly',
      settingsJson: JSON.stringify({
        autoReplyReviews: { enabled: true, autoPublish: true, minRating: 4 },
        replySettings: { replyLanguage: 'English' },
      }),
    });
    mockDb.review.findMany.mockResolvedValue([]);
    mockDb.review.findFirst.mockResolvedValue(null);
    mockDb.review.create.mockImplementation(async ({ data }: any) => ({
      id: `rev_${Math.random().toString(36).slice(2, 7)}`,
      ...data,
    }));
    mockDb.review.update.mockResolvedValue({});
    mockResolveCtx.mockResolvedValue({ businessName: 'Siftly' });
    mockGenerateReply.mockResolvedValue({
      replyText: 'Thank you for sharing your feedback with Siftly!',
      keywords: ['software'],
    });

    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        // 1. FB ratings
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              data: [
                {
                  reviewer: { id: 'u1', name: 'Priya' },
                  recommendation_type: 'positive',
                  review_text: 'Best team in town',
                  open_graph_story: { id: 'story_1' },
                },
              ],
            }),
            { status: 200 },
          ),
        )
        // 2. FB comments
        .mockResolvedValueOnce(new Response(JSON.stringify({ data: [] }), { status: 200 }))
        // 3. IG comments
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              data: [
                {
                  id: 'm1',
                  permalink: 'https://instagram.com/p/xyz',
                  comments: {
                    data: [{ id: 'ig_c_9', username: 'maya', text: 'Amazing app!' }],
                  },
                },
              ],
            }),
            { status: 200 },
          ),
        )
        // 4. Auto-reply FB
        .mockResolvedValueOnce(new Response(JSON.stringify({ id: 'rep_fb' }), { status: 200 }))
        // 5. Auto-reply IG
        .mockResolvedValueOnce(new Response(JSON.stringify({ id: 'rep_ig' }), { status: 200 })),
    );

    const summary = await syncMetaReviewsForTenant({ tenantId: 'ten_1' });
    expect(summary.totalFetched).toBe(2);
    expect(summary.newReviewsCount).toBe(2);
    expect(summary.autoRepliesCount).toBe(2);
    expect(summary.facebookCount).toBe(1);
    expect(summary.instagramCount).toBe(1);

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValueOnce(new Response(JSON.stringify({ id: 'ig_direct_rep_1' }), { status: 200 })),
    );
    const directPub = await publishMetaReply({
      tenantId: 'ten_1',
      source: 'instagram',
      replyTargetId: 'ig_c_9',
      message: 'Thanks Maya!',
    });
    expect(directPub.publishedToMeta).toBe(true);
    expect(directPub.metaReplyId).toBe('ig_direct_rep_1');
  });
});
