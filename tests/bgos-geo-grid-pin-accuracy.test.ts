import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const { mockDb, mockGetAuthUser, mockPrepareGoogleAccount, mockRequireBgosEntitled } = vi.hoisted(() => ({
  mockDb: {
    tenant: { findUnique: vi.fn(), update: vi.fn() },
    customDomain: { findMany: vi.fn().mockResolvedValue([]) },
    rankGridScan: { findMany: vi.fn(), create: vi.fn() },
    trackedKeyword: { findMany: vi.fn(), upsert: vi.fn(), findFirst: vi.fn() },
  },
  mockGetAuthUser: vi.fn(),
  mockPrepareGoogleAccount: vi.fn().mockResolvedValue(null),
  mockRequireBgosEntitled: vi.fn().mockResolvedValue({ ok: true }),
}));

vi.mock('@/lib/db', () => ({ db: mockDb }));
vi.mock('@/lib/auth', () => ({ getAuthUser: mockGetAuthUser }));
vi.mock('@/lib/social/google-account-helper', () => ({
  prepareGoogleAccount: mockPrepareGoogleAccount,
}));
vi.mock('@/lib/bgos-entitlement', () => ({
  requireBgosEntitled: mockRequireBgosEntitled,
}));

import { scanPlacesGridFallback } from '@/lib/gbp/keyword-planner-free';
import { analyzeSixtyPlusGap } from '@/lib/gbp/grid-diagnostics';
import { isDeepMapsScraperAvailable } from '@/lib/gbp/maps-deep-rank';
import { GET, POST } from '@/app/api/gbp/rankings/route';

describe('Geo-Grid pin accuracy, 60-competitor retention & providerCost persistence', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.GOOGLE_PLACES_API_KEY = 'test-places-key';
    process.env.DISABLE_DEEP_MAPS_SCRAPER = '1';
  });

  afterEach(() => {
    delete process.env.DISABLE_DEEP_MAPS_SCRAPER;
    vi.unstubAllGlobals();
  });

  it('widens sparse edge pins via locationBias and preserves up to 60 competitors on outer pins', async () => {
    const fetchMock = vi.fn().mockImplementation(async (_url: string, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body || '{}')) as {
        pageToken?: string;
        locationRestriction?: unknown;
        locationBias?: unknown;
      };

      if (body.locationRestriction && !body.pageToken) {
        // Strict edge box returns <20 places with no nextPageToken -> should widen via locationBias
        return new Response(
          JSON.stringify({
            places: Array.from({ length: 6 }, (_, i) => ({
              id: `ChIJ_edge_${i}`,
              displayName: { text: `Edge Biz ${i + 1}` },
              rating: 4.5,
            })),
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }

      if (body.locationBias && !body.pageToken) {
        return new Response(
          JSON.stringify({
            places: Array.from({ length: 20 }, (_, i) => ({
              id: i === 0 ? 'ChIJ_cmsh' : `ChIJ_bias_p1_${i}`,
              displayName: { text: i === 0 ? 'CMSH Technology' : `City Biz ${i + 1}` },
              rating: 4.9,
              userRatingCount: 109,
            })),
            nextPageToken: 'tok_2',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }

      return new Response(
        JSON.stringify({
          places: Array.from({ length: 12 }, (_, i) => ({
            id: i === 4 ? 'ChIJ_target_biz' : `ChIJ_bias_p2_${i}`,
            displayName: { text: i === 4 ? 'Siftly' : `City Biz P2 ${i + 1}` },
            rating: 4.2,
          })),
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    });
    vi.stubGlobal('fetch', fetchMock);

    const grid = await scanPlacesGridFallback({
      keyword: 'Software Company in Patna',
      placeId: 'ChIJ_target_biz',
      businessName: 'Siftly',
      centerLat: 25.6074468,
      centerLng: 85.0737097,
      gridSize: 3,
      radiusKm: 3,
      regionCode: 'IN',
    });

    // Widened list captured 6 edge + 20 bias p1 (deduped) + 12 p2 = >20 competitors on outer pin[0] too!
    expect((grid.points[0].topCompetitors || []).length).toBeGreaterThan(20);
    expect(grid.points[0].topCompetitors?.some((c) => c.name === 'CMSH Technology')).toBe(true);
    // Target matched beyond #20 on outer pin[0]
    expect(grid.points[0].rank).toBeGreaterThan(20);
  });

  it('preserves >20 competitors per pin in GET enrichGridScan and saves providerCost in POST maps_grid', async () => {
    mockGetAuthUser.mockResolvedValue({ id: 'u1', tenantId: 't1' });
    mockDb.tenant.findUnique.mockResolvedValue({
      id: 't1',
      name: 'Siftly',
      slug: 'siftly',
      publicSlug: 'siftly',
      logo: null,
      address: 'Jagdeo Path, Patna',
      industry: 'Software company',
      city: 'Patna',
      country: 'IN',
      website: 'https://siftly.in',
      publicProfileEnabled: true,
      claimed: true,
      latitude: 25.6074468,
      longitude: 85.0737097,
      googlePlaceId: 'ChIJ_target_biz',
      settingsJson: JSON.stringify({}),
      brandProfile: { businessName: 'Siftly', industry: 'Software company', location: 'Patna' },
    });
    mockDb.trackedKeyword.findMany.mockResolvedValue([]);
    mockDb.trackedKeyword.findFirst.mockResolvedValue(null);
    mockDb.trackedKeyword.upsert.mockResolvedValue({});
    mockDb.tenant.update.mockResolvedValue({});
    mockDb.rankGridScan.create.mockResolvedValue({});

    const top35 = Array.from({ length: 35 }, (_, i) => ({
      rank: i + 1,
      placeId: `ChIJ_c_${i + 1}`,
      name: `Competitor #${i + 1}`,
      rating: 4.8,
      reviewCount: 40,
    }));
    mockDb.rankGridScan.findMany.mockResolvedValue([
      {
        id: 'scan-35',
        scanType: 'maps_grid',
        keyword: 'Software Company Patna',
        placeId: 'ChIJ_target_biz',
        gridSize: 3,
        radiusKm: 3,
        centerLat: 25.6074468,
        centerLng: 85.0737097,
        avgRank: 28,
        top3Pct: 0,
        providerCost: 0,
        createdAt: new Date(),
        pointsJson: JSON.stringify([
          { row: 0, col: 0, lat: 25.6, lng: 85.0, rank: 28, topCompetitors: top35 },
        ]),
      },
    ]);

    const getRes = await GET(new NextRequest('http://localhost/api/gbp/rankings'));
    const getJson = await getRes.json();
    expect(getJson.gridScans[0].points[0].topCompetitors).toHaveLength(35);

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            places: [
              { id: 'ChIJ_comp_1', displayName: { text: 'Competitor 1' }, rating: 4.9 },
              { id: 'ChIJ_target_biz', displayName: { text: 'Siftly' }, rating: 3.4 },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      ),
    );

    const postRes = await POST(
      new NextRequest('http://localhost/api/gbp/rankings', {
        method: 'POST',
        body: JSON.stringify({ mode: 'maps_grid', keyword: 'Software Company Patna', gridSize: 3, radiusKm: 3 }),
      }),
    );
    expect(postRes.status).toBe(200);
    expect(mockDb.rankGridScan.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          providerCost: 0,
        }),
      }),
    );
  });

  it('explains category mismatch and authority gap when a 60+ profile has mismatched Google types & low rating', () => {
    const diag = analyzeSixtyPlusGap({
      keyword: 'top rated Software company near me',
      selfPrimaryType: 'Travel agency',
      selfTypes: ['travel_agency', 'university', 'point_of_interest'],
      selfRating: 3.0,
      selfReviewCount: 4,
      competitors: [
        { name: 'Kala Softech Pvt. Ltd.', category: 'Software company', rating: 4.9, reviewCount: 912 },
        { name: 'Devkant infotech', category: 'Software company', rating: 4.9, reviewCount: 193 },
        { name: 'CMSH Technology', category: 'Software company', rating: 4.9, reviewCount: 109 },
      ],
    });

    expect(diag.categoryMismatch).toBe(true);
    expect(diag.topCompetitorPrimaryType).toBe('Software company');
    expect(diag.top3AvgRating).toBe(4.9);
    expect(diag.reasons[0]).toContain('Category mismatch');
    expect(diag.reasons[1]).toContain('Authority gap');
  });

  it('uses configured business category instead of raw search phrase when competitors return generic Local business', () => {
    const diag = analyzeSixtyPlusGap({
      keyword: 'affordable Software company near me',
      selfPrimaryType: 'Travel agency',
      selfConfiguredCategory: 'Software company',
      selfTypes: ['travel_agency', 'university', 'point_of_interest'],
      selfRating: 3.0,
      selfReviewCount: 4,
      competitors: [
        { name: 'Kala Softech Pvt. Ltd.', category: 'Local business', rating: 4.9, reviewCount: 912 },
      ],
    });

    expect(diag.categoryMismatch).toBe(true);
    expect(diag.reasons[0]).toContain('instead of Software company');
    expect(diag.reasons[0]).not.toContain('affordable Software company near me');
  });

  it('does not falsely report deep scraper availability when configured Chromium path does not exist', () => {
    process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH = '/nonexistent/path/chromium';
    expect(isDeepMapsScraperAvailable()).toBe(false);
    delete process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;
  });
});
