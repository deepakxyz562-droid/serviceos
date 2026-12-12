import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const {
  mockDb,
  mockGetAuthUser,
  mockPrepareGoogleAccount,
} = vi.hoisted(() => ({
  mockDb: {
    tenant: {
      findUnique: vi.fn(),
      update: vi.fn(),
    },
    customDomain: {
      findMany: vi.fn().mockResolvedValue([]),
    },
    rankGridScan: {
      findMany: vi.fn(),
    },
    trackedKeyword: {
      findMany: vi.fn(),
    },
  },
  mockGetAuthUser: vi.fn(),
  mockPrepareGoogleAccount: vi.fn().mockResolvedValue(null),
}));

vi.mock('@/lib/db', () => ({ db: mockDb }));
vi.mock('@/lib/auth', () => ({ getAuthUser: mockGetAuthUser }));
vi.mock('@/lib/social/google-account-helper', () => ({
  prepareGoogleAccount: mockPrepareGoogleAccount,
}));

import { scanPlacesGridFallback } from '@/lib/gbp/keyword-planner-free';
import { GET } from '@/app/api/gbp/rankings/route';
import { formatGridRankLabel } from '@/components/bgos/web-position-map';

describe('BGOS Geo-Grid ranking & Localo parity', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.GOOGLE_PLACES_API_KEY = 'test-places-key';
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('returns avgRank: null (not 21) and rich competitors when target is outside top 20 on all pins', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            places: [
              {
                id: 'ChIJ_comp_1',
                displayName: { text: 'Competitor One' },
                rating: 4.9,
                userRatingCount: 120,
                primaryTypeDisplayName: { text: 'Software company' },
                shortFormattedAddress: 'Patna, Bihar',
              },
              {
                id: 'ChIJ_comp_2',
                displayName: { text: 'Competitor Two' },
                rating: 4.7,
                userRatingCount: 42,
                primaryTypeDisplayName: { text: 'Web designer' },
                shortFormattedAddress: 'Danapur, Patna',
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      ),
    );

    const res = await scanPlacesGridFallback({
      keyword: 'Web Development',
      placeId: 'ChIJ_target_biz',
      businessName: 'Siftly',
      centerLat: 25.5941,
      centerLng: 85.1376,
      gridSize: 3,
      radiusKm: 3,
      regionCode: 'IN',
    });

    expect(res.avgRank).toBeNull();
    expect(res.rankedPoints).toBe(0);
    expect(res.top3Pct).toBe(0);
    expect(res.points).toHaveLength(9);
    expect(res.points[0].rank).toBeNull();
    expect(res.points[0].topCompetitors?.[0]).toMatchObject({
      rank: 1,
      name: 'Competitor One',
      rating: 4.9,
      reviewCount: 120,
      category: 'Software company',
      address: 'Patna, Bihar',
    });
  });

  it('averages ranked pins cleanly when some pins rank in top 20', async () => {
    let callIdx = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation(async () => {
        callIdx += 1;
        const places =
          callIdx === 5
            ? [
                { id: 'ChIJ_other', displayName: { text: 'Top Shop' }, rating: 4.8 },
                { id: 'ChIJ_target_biz', displayName: { text: 'Siftly' }, rating: 4.5 },
              ]
            : callIdx === 6
              ? Array.from({ length: 7 }, (_, i) => ({
                  id: `ChIJ_o_${i}`,
                  displayName: { text: `Other ${i}` },
                })).concat([{ id: 'ChIJ_target_biz', displayName: { text: 'Siftly' } }])
              : [{ id: 'ChIJ_other', displayName: { text: 'Top Shop' }, rating: 4.8 }];
        return new Response(JSON.stringify({ places }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }),
    );

    const res = await scanPlacesGridFallback({
      keyword: 'Software Company',
      placeId: 'ChIJ_target_biz',
      businessName: 'Siftly',
      centerLat: 25.5941,
      centerLng: 85.1376,
      gridSize: 3,
      radiusKm: 3,
      regionCode: 'IN',
    });

    expect(res.rankedPoints).toBe(2);
    expect(res.avgRank).toBe(5);
    expect(res.top3Pct).toBe(Math.round((1 / 9) * 100));
  });

  it('normalizes legacy avgRank=21 and returns trackedKeywordsWithRanks + deduped competitors', async () => {
    mockGetAuthUser.mockResolvedValue({ id: 'u1', tenantId: 't1' });
    mockDb.tenant.findUnique.mockResolvedValue({
      id: 't1',
      name: 'Siftly',
      slug: 'siftly',
      publicSlug: 'siftly',
      logo: null,
      address: 'Boring Road, Patna',
      industry: 'Software company',
      city: 'Patna',
      country: 'IN',
      website: 'https://siftly.in',
      publicProfileEnabled: true,
      claimed: true,
      latitude: 25.5941,
      longitude: 85.1376,
      googlePlaceId: 'ChIJ_target_biz',
      settingsJson: JSON.stringify({}),
      brandProfile: { businessName: 'Siftly', industry: 'Software company', location: 'Patna' },
    });
    mockDb.rankGridScan.findMany.mockResolvedValue([
      {
        id: 'scan_1',
        scanType: 'maps_grid',
        keyword: 'Web Development',
        placeId: 'ChIJ_target_biz',
        gridSize: 3,
        radiusKm: 3,
        centerLat: 25.5941,
        centerLng: 85.1376,
        avgRank: 21,
        top3Pct: 0,
        cost: 0,
        createdAt: new Date('2026-12-11T03:58:00Z'),
        pointsJson: JSON.stringify([
          {
            row: 0,
            col: 0,
            lat: 25.6,
            lng: 85.1,
            rank: null,
            topCompetitors: [
              { rank: 1, placeId: 'ChIJ_c1', name: 'CMSH Technology', rating: 4.9, reviewCount: 80, category: 'Software company', address: 'Panch Mandir Rd' },
              { rank: 2, placeId: 'ChIJ_target_biz', name: 'Siftly', rating: 5.0 },
            ],
          },
        ]),
      },
    ]);
    mockDb.trackedKeyword.findMany.mockResolvedValue([
      { keyword: 'Web Development', mapsRank: 21, organicRank: null },
      { keyword: 'Software Company Patna', mapsRank: 4, organicRank: null },
    ]);

    const req = new NextRequest('http://localhost/api/gbp/rankings');
    const resp = await GET(req);
    const json = await resp.json();

    expect(resp.status).toBe(200);
    expect(json.geoGrid.avgRank).toBeNull();
    expect(json.gridScans[0].avgRank).toBeNull();
    expect(json.gridScans[0].totalCompetitorsCount).toBe(1);
    expect(json.gridScans[0].competitors[0]).toMatchObject({
      rank: 1,
      name: 'CMSH Technology',
      category: 'Software company',
      address: 'Panch Mandir Rd',
    });
    expect(json.trackedKeywordsWithRanks).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ keyword: 'Web Development', avgRank: null, hasGridScan: true, scanId: 'scan_1' }),
        expect.objectContaining({ keyword: 'Software Company Patna', avgRank: 4, hasGridScan: false, scanId: null }),
      ]),
    );
  });

  it('formats rank badges cleanly with 20+ fallback instead of 21', () => {
    expect(formatGridRankLabel(null)).toBe('20+');
    expect(formatGridRankLabel(21)).toBe('20+');
    expect(formatGridRankLabel(0)).toBe('20+');
    expect(formatGridRankLabel(3)).toBe('#3');
    expect(formatGridRankLabel(4.2)).toBe('#4.2');
  });
});
