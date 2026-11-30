import { describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const state = vi.hoisted(() => ({
  dbReviews: [
    {
      id: 'rev-older-imported-late',
      source: 'google',
      rating: 5,
      authorName: 'Older Customer',
      comment: 'Old review imported recently',
      createdAt: '2026-11-30T10:00:00.000Z',
      responseJson: JSON.stringify({ googleCreateTime: '2026-10-01T08:00:00.000Z' }),
    },
    {
      id: 'rev-latest-google',
      source: 'google',
      rating: 5,
      authorName: 'Latest Customer',
      comment: 'Brand new review!',
      createdAt: '2026-11-29T10:00:00.000Z',
      responseJson: JSON.stringify({ googleCreateTime: '2026-11-30T09:30:00.000Z' }),
    },
  ],
}));

vi.mock('@/lib/auth', () => ({
  getAuthUser: vi.fn(async () => ({
    id: 'usr-1',
    tenantId: 'ten-1',
    workspaceId: 'ws-1',
    role: 'owner',
    email: 'owner@example.com',
  })),
}));

vi.mock('@/lib/social/google-review-scope', () => ({
  googleReviewScope: vi.fn(async () => ({ source: 'google' })),
}));

vi.mock('@/lib/db', () => ({
  db: {
    review: {
      groupBy: vi.fn(async () => [{ rating: 5, _count: { _all: 2 } }]),
      count: vi.fn(async () => 2),
      findMany: vi.fn(async () => state.dbReviews),
    },
  },
}));

describe('BGOS latest Google reviews fetch & sorting', () => {
  it('requests reviews with orderBy=updateTime desc and skips malformed star-less items', async () => {
    const originalFetch = globalThis.fetch;
    let requestedUrl = '';
    globalThis.fetch = vi.fn(async (url: any) => {
      requestedUrl = String(url);
      return new Response(
        JSON.stringify({
          reviews: [
            {
              reviewId: 'r-newest',
              reviewer: { displayName: 'Aman' },
              starRating: 'FIVE',
              comment: 'Great service!',
              createTime: '2026-11-30T12:00:00.000Z',
              updateTime: '2026-11-30T12:00:00.000Z',
            },
            {
              reviewId: 'r-broken-no-rating',
              reviewer: { displayName: 'Missing Star' },
              starRating: 'STAR_RATING_UNSPECIFIED',
              comment: 'Incomplete item',
            },
          ],
          averageRating: 5,
          totalReviewCount: 1,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }) as any;

    try {
      const { fetchGoogleBusinessReviews } = await import('@/lib/social/adapters/googlebusiness');
      const res = await fetchGoogleBusinessReviews({
        id: 'sa-1',
        platform: 'googlebusiness',
        accountId: 'locations/loc-123',
        accountName: 'Shifly',
        accessToken: 'tok-1',
        metadata: { accountName: 'accounts/acc-1', locationId: 'loc-123' },
      });

      expect(requestedUrl).toContain('orderBy=updateTime%20desc');
      expect(res.reviews).toHaveLength(1);
      expect(res.reviews[0].reviewId).toBe('locations/loc-123/reviews/r-newest');
      expect(res.reviews[0].authorName).toBe('Aman');
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('sorts GET /api/reviews by normalized googleCreateTime descending so newest review is first', async () => {
    const { GET } = await import('@/app/api/reviews/route');
    const req = new NextRequest('https://bgos.site/api/reviews?source=google&limit=50');
    const res = await GET(req);
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(json.reviews.map((r: any) => r.id)).toEqual([
      'rev-latest-google',
      'rev-older-imported-late',
    ]);
    expect(json.reviews[0].createdAt).toBe('2026-11-30T09:30:00.000Z');
  });
});
