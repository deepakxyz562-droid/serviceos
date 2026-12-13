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

import {
  computeGridAvgRank,
  matchesGooglePlaceListing,
  scanPlacesGridFallback,
} from '@/lib/gbp/keyword-planner-free';
import { GET } from '@/app/api/gbp/rankings/route';
import { formatGridRankLabel } from '@/components/bgos/web-position-map';

describe('BGOS Geo-Grid top-60 viewport ranking & Localo parity', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.GOOGLE_PLACES_API_KEY = 'test-places-key';
    process.env.DISABLE_DEEP_MAPS_SCRAPER = '1';
  });

  afterEach(() => {
    delete process.env.DISABLE_DEEP_MAPS_SCRAPER;
    vi.unstubAllGlobals();
  });

  it('uses locationRestriction viewport & nextPageToken up to 60 to resolve rank #27 instead of 20+', async () => {
    const fetchMock = vi.fn().mockImplementation(async (_url: string, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body || '{}')) as {
        pageToken?: string;
        locationRestriction?: unknown;
      };
      expect(body.locationRestriction).toBeDefined();

      if (!body.pageToken) {
        const page1 = Array.from({ length: 20 }, (_, i) => ({
          id: `ChIJ_p1_${i}`,
          displayName: { text: `Competitor P1 ${i + 1}` },
          rating: 4.8,
          userRatingCount: 80 + i,
          primaryTypeDisplayName: { text: 'Software company' },
          shortFormattedAddress: 'Patna, Bihar',
        }));
        return new Response(
          JSON.stringify({ places: page1, nextPageToken: 'tok_page2' }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }

      const page2 = Array.from({ length: 10 }, (_, i) => ({
        id: i === 6 ? 'ChIJ_target_biz' : `ChIJ_p2_${i}`,
        displayName: { text: i === 6 ? 'Siftly' : `Competitor P2 ${i + 1}` },
        rating: 4.7,
        userRatingCount: 25,
        primaryTypeDisplayName: { text: 'Software company' },
        shortFormattedAddress: 'Jagdeo Path, Patna',
      }));
      return new Response(
        JSON.stringify({ places: page2 }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    });
    vi.stubGlobal('fetch', fetchMock);

    const res = await scanPlacesGridFallback({
      keyword: 'Software Company',
      placeId: 'ChIJ_target_biz',
      businessName: 'Siftly',
      centerLat: 25.6074468,
      centerLng: 85.0737097,
      gridSize: 3,
      radiusKm: 3,
      regionCode: 'IN',
    });

    expect(res.avgRank).toBe(27);
    expect(res.rankedPoints).toBe(9);
    expect(res.top3Pct).toBe(0);
    expect(res.points[0].rank).toBe(27);
    expect(res.points[0].topCompetitors?.[0]).toMatchObject({
      rank: 1,
      name: 'Competitor P1 1',
      rating: 4.8,
      category: 'Software company',
      address: 'Patna, Bihar',
    });
  });

  it('returns avgRank: null when target is outside top 60 across all pins', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            places: Array.from({ length: 10 }, (_, i) => ({
              id: `ChIJ_comp_${i}`,
              displayName: { text: `Other ${i}` },
              rating: 4.6,
            })),
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      ),
    );

    const res = await scanPlacesGridFallback({
      keyword: 'Web Development',
      placeId: 'ChIJ_target_biz',
      businessName: 'Siftly',
      centerLat: 25.6074468,
      centerLng: 85.0737097,
      gridSize: 3,
      radiusKm: 3,
      regionCode: 'IN',
    });

    expect(res.avgRank).toBeNull();
    expect(res.rankedPoints).toBe(0);
    expect(res.points.every((p) => p.rank === null)).toBe(true);
  });

  it('preserves ranked #21-#60 scans and normalizes unranked legacy scans in GET /api/gbp/rankings', async () => {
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
    mockDb.rankGridScan.findMany.mockResolvedValue([
      {
        id: 'scan_top60',
        scanType: 'maps_grid',
        keyword: 'Web Development',
        placeId: 'ChIJ_target_biz',
        gridSize: 3,
        radiusKm: 3,
        centerLat: 25.6074468,
        centerLng: 85.0737097,
        avgRank: 36,
        top3Pct: 0,
        cost: 0,
        createdAt: new Date('2026-12-12T13:00:00Z'),
        pointsJson: JSON.stringify([
          {
            row: 1,
            col: 1,
            lat: 25.6074,
            lng: 85.0737,
            rank: 36,
            topCompetitors: [
              { rank: 1, placeId: 'ChIJ_c1', name: 'SONALI WEB TECH PVT. LTD.', rating: 4.9, reviewCount: 80, category: 'Software company', address: 'Patna' },
            ],
          },
        ]),
      },
      {
        id: 'scan_legacy',
        scanType: 'maps_grid',
        keyword: 'Legacy Unranked',
        placeId: 'ChIJ_target_biz',
        gridSize: 3,
        radiusKm: 3,
        centerLat: 25.6074468,
        centerLng: 85.0737097,
        avgRank: 21,
        top3Pct: 0,
        cost: 0,
        createdAt: new Date('2026-12-11T10:00:00Z'),
        pointsJson: JSON.stringify([{ row: 0, col: 0, lat: 25.6, lng: 85.1, rank: null }]),
      },
    ]);
    mockDb.trackedKeyword.findMany.mockResolvedValue([
      { keyword: 'Web Development', mapsRank: 36, organicRank: null },
      { keyword: 'Software Company Patna', mapsRank: 44, organicRank: null },
    ]);

    const req = new NextRequest('http://localhost/api/gbp/rankings');
    const resp = await GET(req);
    const json = await resp.json();

    expect(resp.status).toBe(200);
    expect(json.geoGrid.avgRank).toBe(36);
    expect(json.gridScans[0].avgRank).toBe(36);
    expect(json.gridScans[1].avgRank).toBeNull();
    expect(json.trackedKeywordsWithRanks).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ keyword: 'Web Development', avgRank: 36, hasGridScan: true, scanId: 'scan_top60' }),
        expect.objectContaining({ keyword: 'Software Company Patna', avgRank: 44, hasGridScan: false, scanId: null }),
      ]),
    );
  });

  it('formats rank badges accurately up to #60 with 60+ fallback', () => {
    expect(formatGridRankLabel(null)).toBe('60+');
    expect(formatGridRankLabel(0)).toBe('60+');
    expect(formatGridRankLabel(61)).toBe('60+');
    expect(formatGridRankLabel(3)).toBe('#3');
    expect(formatGridRankLabel(27)).toBe('#27');
    expect(formatGridRankLabel(36.5)).toBe('#36.5');
  });

  it('weights unranked pins cleanly so 1 lucky pin (#13) does not report misleading citywide 13.0', () => {
    expect(computeGridAvgRank([null, null, null, null, null])).toBeNull();
    expect(computeGridAvgRank([13, null, null, null, null])).toBe(51.4);
    expect(computeGridAvgRank([13, null, null, null, null, null, null, null, null])).toBe(55.7);
    expect(computeGridAvgRank([4, 6, 8])).toBe(6);
  });

  it('strictly rejects differing Place IDs in matchesGooglePlaceListing even with overlapping names', () => {
    expect(
      matchesGooglePlaceListing(
        { id: 'ChIJ_other_company', name: 'Siftly Software Patna' },
        { placeId: 'ChIJ_target_biz', businessName: 'Siftly' },
      ),
    ).toBe(false);
    expect(
      matchesGooglePlaceListing(
        { id: 'places/ChIJ_target_biz', name: 'Different Name' },
        { placeId: 'ChIJ_target_biz', businessName: 'Siftly' },
      ),
    ).toBe(true);
  });

  it('prioritizes Geo-Grid scans over stale batch scans and preserves top 20 pin competitors', async () => {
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
      settingsJson: JSON.stringify({
        measuredRankScans: [
          {
            id: 'stale-batch-1',
            date: '2026-12-10T00:00:00Z',
            provider: 'dataforseo',
            placeId: 'ChIJ_target_biz',
            location: '25.6074468,85.0737097,15z',
            cost: 0,
            keywords: [{ keyword: 'Software company in Patna', rank: 13.0 }],
          },
        ],
      }),
      brandProfile: { businessName: 'Siftly', industry: 'Software company', location: 'Patna' },
    });
    mockDb.rankGridScan.findMany.mockResolvedValue([
      {
        id: 'scan_grid_latest',
        scanType: 'maps_grid',
        keyword: 'Software company in Patna',
        placeId: 'ChIJ_target_biz',
        gridSize: 3,
        radiusKm: 3,
        centerLat: 25.6074468,
        centerLng: 85.0737097,
        avgRank: null,
        top3Pct: 0,
        cost: 0,
        createdAt: new Date('2026-12-12T14:00:00Z'),
        pointsJson: JSON.stringify([
          {
            row: 1,
            col: 1,
            lat: 25.6074,
            lng: 85.0737,
            rank: null,
            topCompetitors: Array.from({ length: 18 }, (_, i) => ({
              rank: i + 1,
              placeId: `ChIJ_c_${i + 1}`,
              name: `Comp ${i + 1}`,
              rating: 4.9,
            })),
          },
        ]),
      },
    ]);
    mockDb.trackedKeyword.findMany.mockResolvedValue([
      { keyword: 'Software company in Patna', mapsRank: 13, organicRank: null },
    ]);

    const req = new NextRequest('http://localhost/api/gbp/rankings');
    const resp = await GET(req);
    const json = await resp.json();

    expect(resp.status).toBe(200);
    expect(json.provider).toBe('google_places_grid');
    expect(json.dataForSeoConfigured).toBe(false);
    expect(json.rankedKeywords.find((k: any) => k.keyword === 'Software company in Patna')?.rank).toBeNull();
    expect(json.gridScans[0].points[0].topCompetitors).toHaveLength(18);
  });

  it('resolves hyper-local 1km rank via GOOGLE_MAPS_SERVER_API_KEY when citywide grid is 60+', async () => {
    delete process.env.GOOGLE_PLACES_API_KEY;
    process.env.GOOGLE_MAPS_SERVER_API_KEY = 'server-maps-key';

    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation(async (_url: string, init?: RequestInit) => {
        const body = JSON.parse(String(init?.body || '{}')) as {
          locationBias?: { circle?: { radius?: number } };
        };
        const is1kmProbe = body.locationBias?.circle?.radius === 1000;
        return new Response(
          JSON.stringify({
            places: is1kmProbe
              ? [
                  { id: 'ChIJ_c1', displayName: { text: 'Top 1km Rivals' } },
                  { id: 'ChIJ_target_biz', displayName: { text: 'Siftly' } },
                ]
              : Array.from({ length: 10 }, (_, i) => ({
                  id: `ChIJ_city_${i}`,
                  displayName: { text: `City Other ${i}` },
                })),
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }),
    );

    const res = await scanPlacesGridFallback({
      keyword: 'Software Company',
      placeId: 'ChIJ_target_biz',
      businessName: 'Siftly',
      centerLat: 25.6074468,
      centerLng: 85.0737097,
      gridSize: 3,
      radiusKm: 3,
      regionCode: 'IN',
    });

    expect(res.avgRank).toBeNull();
    expect(res.local1kmRank).toBe(2);
    expect(res.cost).toBe(0);
  });

  it('exposes placesKeySource and scannedKeywordStatus (deepCenterRank, local1kmRank) in GET /api/gbp/rankings and /api/gbp/keyword-plan', async () => {
    delete process.env.GOOGLE_PLACES_API_KEY;
    process.env.GOOGLE_MAPS_SERVER_API_KEY = 'server-maps-key';
    mockGetAuthUser.mockResolvedValue({ id: 'u1', tenantId: 't1' });
    mockDb.tenant.findUnique.mockResolvedValue({
      id: 't1',
      name: 'Siftly',
      slug: 'siftly',
      publicSlug: 'siftly',
      logo: null,
      address: 'Patna',
      industry: 'Software company',
      city: 'Patna',
      country: 'IN',
      website: 'https://siftly.in',
      publicProfileEnabled: true,
      claimed: true,
      latitude: 25.6074468,
      longitude: 85.0737097,
      googlePlaceId: 'ChIJ_target_biz',
      settingsJson: JSON.stringify({
        measuredGridScans: [
          {
            id: 'scan_deep_1',
            date: '2026-12-12T15:00:00Z',
            keyword: 'Web Development',
            avgRank: null,
            local1kmRank: null,
            deepCenterRank: 230,
            deepTotalScanned: 245,
            top3Pct: 0,
            gridSize: 3,
            radiusKm: 3,
            points: [],
          },
        ],
      }),
      brandProfile: { businessName: 'Siftly', industry: 'Software company', location: 'Patna' },
    });
    mockDb.rankGridScan.findMany.mockResolvedValue([
      {
        id: 'scan_deep_1',
        scanType: 'maps_grid',
        keyword: 'Web Development',
        placeId: 'ChIJ_target_biz',
        gridSize: 3,
        radiusKm: 3,
        centerLat: 25.6074468,
        centerLng: 85.0737097,
        avgRank: null,
        top3Pct: 0,
        cost: 0,
        createdAt: new Date('2026-12-12T15:00:00Z'),
        pointsJson: JSON.stringify([{ row: 1, col: 1, lat: 25.6, lng: 85.07, rank: null }]),
      },
    ]);
    mockDb.trackedKeyword.findMany.mockResolvedValue([
      {
        id: 'tk-1',
        keyword: 'Web Development',
        city: 'Patna',
        country: 'India',
        score: 70,
        position: 1,
        source: 'manual',
        mapsRank: null,
        organicRank: null,
        aiOverviewCited: null,
        lastCheckedAt: new Date('2026-12-12T15:00:00Z'),
      },
    ]);

    const rankResp = await GET(new NextRequest('http://localhost/api/gbp/rankings'));
    const rankJson = await rankResp.json();
    expect(rankResp.status).toBe(200);
    expect(rankJson.configured).toBe(true);
    expect(rankJson.placesKeySource).toBe('GOOGLE_MAPS_SERVER_API_KEY');
    expect(rankJson.scannedKeywordStatus['web development']).toMatchObject({
      scanned: true,
      deepCenterRank: 230,
    });

    const { GET: getKeywordPlan } = await import('@/app/api/gbp/keyword-plan/route');
    const kpResp = await getKeywordPlan(new NextRequest('http://localhost/api/gbp/keyword-plan'));
    const kpJson = await kpResp.json();
    expect(kpResp.status).toBe(200);
    expect(kpJson.keywords[0]).toMatchObject({
      keyword: 'Web Development',
      mapsScanned: true,
      deepCenterRank: 230,
    });
  });

  it('hydrates full competitors only for the active scan and hydrates older scans on ?scanId=', async () => {
    mockGetAuthUser.mockResolvedValue({ id: 'u1', tenantId: 't1' });
    mockDb.tenant.findUnique.mockResolvedValue({
      id: 't1',
      name: 'Siftly',
      slug: 'siftly',
      publicSlug: 'siftly',
      logo: null,
      address: 'Patna',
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
    const makePoints = (prefix: string) =>
      JSON.stringify([
        {
          row: 1,
          col: 1,
          lat: 25.6074,
          lng: 85.0737,
          rank: 12,
          topCompetitors: Array.from({ length: 5 }, (_, i) => ({
            rank: i + 1,
            placeId: `ChIJ_${prefix}_${i}`,
            name: `${prefix} Comp ${i + 1}`,
            rating: 4.8,
          })),
        },
      ]);
    mockDb.rankGridScan.findMany.mockResolvedValue([
      {
        id: 'scan_latest',
        scanType: 'maps_grid',
        keyword: 'Latest KW',
        placeId: 'ChIJ_target_biz',
        gridSize: 3,
        radiusKm: 3,
        centerLat: 25.6074468,
        centerLng: 85.0737097,
        avgRank: 12,
        top3Pct: 0,
        createdAt: new Date('2026-12-13T08:00:00Z'),
        pointsJson: makePoints('latest'),
      },
      {
        id: 'scan_older',
        scanType: 'maps_grid',
        keyword: 'Older KW',
        placeId: 'ChIJ_target_biz',
        gridSize: 3,
        radiusKm: 3,
        centerLat: 25.6074468,
        centerLng: 85.0737097,
        avgRank: 12,
        top3Pct: 0,
        createdAt: new Date('2026-12-12T08:00:00Z'),
        pointsJson: makePoints('older'),
      },
    ]);
    mockDb.trackedKeyword.findMany.mockResolvedValue([]);

    const defaultRes = await GET(new NextRequest('http://localhost/api/gbp/rankings'));
    const defaultJson = await defaultRes.json();
    expect(defaultRes.status).toBe(200);
    expect(defaultJson.gridScans[0].hydrated).toBe(true);
    expect(defaultJson.gridScans[0].competitors).toHaveLength(5);
    expect(defaultJson.gridScans[0].points[0].topCompetitors).toHaveLength(5);
    expect(defaultJson.gridScans[1].hydrated).toBe(false);
    expect(defaultJson.gridScans[1].competitors).toEqual([]);
    expect(defaultJson.gridScans[1].points[0].topCompetitors).toBeUndefined();

    const olderRes = await GET(new NextRequest('http://localhost/api/gbp/rankings?scanId=scan_older'));
    const olderJson = await olderRes.json();
    expect(olderRes.status).toBe(200);
    expect(olderJson.gridScans[0].hydrated).toBe(false);
    expect(olderJson.gridScans[1].hydrated).toBe(true);
    expect(olderJson.gridScans[1].competitors).toHaveLength(5);
    expect(olderJson.gridScans[1].points[0].topCompetitors[0].name).toBe('older Comp 1');
  });
});
