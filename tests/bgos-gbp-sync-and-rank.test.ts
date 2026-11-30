import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const state = vi.hoisted(() => ({
  tenant: {
    id: 'tenant-shifly',
    name: 'Fieseros',
    slug: 'fieseros',
    industry: 'Local Service',
    address: 'Sector 18, Noida',
    city: 'Noida',
    country: 'IN',
    googlePlaceId: 'ChIJ_SHIFLY_123',
    latitude: 28.57,
    longitude: 77.32,
    phone: '+919999999999',
    website: 'https://shifly.in',
    logo: null,
    settingsJson: JSON.stringify({
      boundGbpLocationId: 'locations/loc-123',
      activeGbpLocationId: 'locations/loc-123',
      activeGbpTitle: 'Fieseros',
      activeGbpCategory: 'Relocation Service',
      bookingPageConfig: { businessName: 'Fieseros', publicSlug: 'fieseros' },
      locationProfiles: { 'locations/loc-123': { title: 'Fieseros' } },
      competitorSpyCache: { selfMapsRank: 4, byKey: {} },
    }),
    brandProfile: {
      id: 'bp-1',
      businessName: 'Fieseros',
      industry: 'Relocation Service',
      location: 'Noida',
      serviceArea: 'Noida',
      logoUrl: null,
      aiGeneratedSummary: 'Trusted moving & relocation service.',
    },
  },
  workspaceUpdates: [] as any[],
  brandUpdates: [] as any[],
  socialUpdates: [] as any[],
  trackedKeywordAttempts: [] as any[],
  socialAccounts: [
    {
      id: 'sa-1',
      tenantId: 'tenant-shifly',
      platform: 'googlebusiness',
      accountId: 'locations/loc-123',
      accountName: 'Fieseros (Main Account)',
      accessToken: 'tok',
      refreshToken: 'ref',
      isActive: true,
      metadata: JSON.stringify({
        locationId: 'locations/loc-123',
        locationTitle: 'Fieseros',
        placeId: 'ChIJ_SHIFLY_123',
      }),
    },
  ],
  rejectDecimalTrackedKeyword: true,
}));

vi.mock('@/lib/auth', () => ({
  getAuthUser: vi.fn(async () => ({
    id: 'user-1',
    tenantId: state.tenant.id,
    workspaceId: 'ws-1',
    role: 'owner',
    email: 'owner@shifly.in',
  })),
}));

vi.mock('@/lib/social/google-account-helper', () => ({
  prepareGoogleAccount: vi.fn(async () => ({
    id: 'sa-1',
    tenantId: state.tenant.id,
    platform: 'googlebusiness',
    accountId: 'locations/loc-123',
    accountName: state.socialAccounts[0].accountName,
    accessToken: 'tok',
    refreshToken: 'ref',
    metadata: JSON.parse(state.socialAccounts[0].metadata),
  })),
}));

vi.mock('@/lib/social/google-review-scope', () => ({
  googleReviewScope: vi.fn(async () => ({})),
}));

vi.mock('@/lib/social/adapters/googlebusiness', () => ({
  invalidateGooglePlaceCache: vi.fn(),
  fetchGoogleBusinessPlaceDetails: vi.fn(async () => ({
    title: 'Shifly',
    liveTitleFetched: true,
    category: 'Moving and Storage Service',
    address: 'Sector 18, Noida',
    city: 'Noida',
    regionCode: 'IN',
    placeId: 'ChIJ_SHIFLY_123',
    phone: '+919999999999',
    website: 'https://shifly.in',
  })),
  fetchGoogleBusinessPerformanceMetrics: vi.fn(async () => ({
    searchImpressions: 420,
    mapsImpressions: 880,
    callClicks: 24,
    directionRequests: 31,
    websiteClicks: 19,
    bookings: 5,
    last30Days: null,
  })),
  listGooglePlaceActions: vi.fn(async () => []),
  updateGoogleBusinessProfile: vi.fn(),
}));

vi.mock('@/lib/gbp/place-actions-sync', () => ({
  resolveTenantPublicUrls: vi.fn(() => ({ bookingUrl: 'https://bgos.site/fieseros' })),
}));

vi.mock('@/lib/db', () => ({
  db: {
    tenant: {
      findUnique: vi.fn(async () => ({ ...state.tenant })),
      update: vi.fn(async ({ data }: any) => {
        Object.assign(state.tenant, data);
        return { ...state.tenant };
      }),
    },
    workspace: {
      updateMany: vi.fn(async (args: any) => {
        state.workspaceUpdates.push(args);
        return { count: 1 };
      }),
    },
    brandProfile: {
      findUnique: vi.fn(async () => ({ ...state.tenant.brandProfile })),
      update: vi.fn(async (args: any) => {
        state.brandUpdates.push(args);
        Object.assign(state.tenant.brandProfile, args.data);
        return state.tenant.brandProfile;
      }),
    },
    socialAccount: {
      findMany: vi.fn(async () => state.socialAccounts),
      update: vi.fn(async (args: any) => {
        state.socialUpdates.push(args);
        Object.assign(state.socialAccounts[0], args.data);
        return state.socialAccounts[0];
      }),
    },
    review: {
      findMany: vi.fn(async () => []),
      count: vi.fn(async () => 0),
    },
    service: {
      findMany: vi.fn(async () => []),
    },
    trackedKeyword: {
      findMany: vi.fn(async () => [{ keyword: 'movers in noida', mapsRank: null }]),
      updateMany: vi.fn(async ({ data }: any) => {
        state.trackedKeywordAttempts.push(data.mapsRank);
        if (state.rejectDecimalTrackedKeyword && typeof data.mapsRank === 'number' && !Number.isInteger(data.mapsRank)) {
          throw new Error('invalid input syntax for type integer');
        }
        return { count: 1 };
      }),
    },
  },
}));

describe('BGOS GBP workspace identity sync and mobile rank fixes', () => {
  beforeEach(() => {
    state.tenant.name = 'Fieseros';
    state.tenant.settingsJson = JSON.stringify({
      boundGbpLocationId: 'locations/loc-123',
      activeGbpLocationId: 'locations/loc-123',
      activeGbpTitle: 'Fieseros',
      activeGbpCategory: 'Relocation Service',
      bookingPageConfig: { businessName: 'Fieseros', publicSlug: 'fieseros' },
      locationProfiles: { 'locations/loc-123': { title: 'Fieseros' } },
      competitorSpyCache: { selfMapsRank: 4, byKey: {} },
    });
    state.tenant.brandProfile.businessName = 'Fieseros';
    state.socialAccounts[0].accountName = 'Fieseros (Main Account)';
    state.socialAccounts[0].metadata = JSON.stringify({
      locationId: 'locations/loc-123',
      locationTitle: 'Fieseros',
      placeId: 'ChIJ_SHIFLY_123',
    });
    state.workspaceUpdates = [];
    state.brandUpdates = [];
    state.socialUpdates = [];
    state.trackedKeywordAttempts = [];
    state.rejectDecimalTrackedKeyword = true;
  });

  it('auto-updates workspace, tenant, brandProfile, socialAccount, and settingsJson when Google Business name changes Fieseros -> Shifly', async () => {
    const { GET } = await import('@/app/api/gbp/place/route');
    const res = await GET(new NextRequest('https://bgos.site/api/gbp/place?refresh=true'));
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.place.title).toBe('Shifly');
    expect(state.tenant.name).toBe('Shifly');

    const updatedSettings = JSON.parse(state.tenant.settingsJson);
    expect(updatedSettings.activeGbpTitle).toBe('Shifly');
    expect(updatedSettings.bookingPageConfig.businessName).toBe('Shifly');
    expect(updatedSettings.locationProfiles['locations/loc-123'].title).toBe('Shifly');

    expect(state.workspaceUpdates.some((u) => u.data?.name === 'Shifly')).toBe(true);
    expect(state.brandUpdates.some((u) => u.data?.businessName === 'Shifly')).toBe(true);
    expect(state.socialAccounts[0].accountName).toBe('Shifly');
    expect(JSON.parse(state.socialAccounts[0].metadata).locationTitle).toBe('Shifly');
  });

  it('skips overwriting bound workspace identity when incoming locationId belongs to a different location', async () => {
    const { syncWorkspaceBusinessIdentity } = await import('@/lib/bgos-workspace-identity-sync');
    const result = await syncWorkspaceBusinessIdentity({
      tenantId: state.tenant.id,
      locationId: 'locations/other-999',
      title: 'Unrelated Branch',
      source: 'gbp_live_sync',
    });

    expect(result.updated).toBe(false);
    expect(result.skippedReason).toBe('bound_location_mismatch');
    expect(state.tenant.name).toBe('Fieseros');
  });

  it('matches Google Places listings bidirectionally across places/ prefix and shortened or expanded titles', async () => {
    const { matchesGooglePlaceListing } = await import('@/lib/gbp/keyword-planner-free');

    expect(
      matchesGooglePlaceListing(
        { id: 'places/ChIJ_SHIFLY_123', name: 'Something Else' },
        { placeId: 'ChIJ_SHIFLY_123', businessName: 'Shifly' },
      ),
    ).toBe(true);

    expect(
      matchesGooglePlaceListing(
        { id: 'other', name: 'Delhi Farm Kanvi' },
        { placeId: null, businessName: 'Delhi Farm Kanvi & Holiday Stays' },
      ),
    ).toBe(true);

    expect(
      matchesGooglePlaceListing(
        { id: 'other', name: 'Shifly Relocation & Packers' },
        { placeId: null, businessName: 'Shifly Relocation Noida' },
      ),
    ).toBe(true);
  });

  it('retries integer rounding in PostgreSQL when decimal mapsRank write rejects on Int? column', async () => {
    process.env.GOOGLE_MAPS_SERVER_API_KEY = 'test-places-key';
    const originalFetch = globalThis.fetch;
    globalThis.fetch = vi.fn(async () =>
      new Response(
        JSON.stringify({
          places: [
            { id: 'places/other-1', displayName: { text: 'Competitor A' } },
            { id: 'places/ChIJ_SHIFLY_123', displayName: { text: 'Shifly' } },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    ) as any;

    try {
      const { scanTargetKeywordsBatch } = await import('@/lib/gbp/keyword-planner-free');
      const result = await scanTargetKeywordsBatch({
        tenantId: state.tenant.id,
        maxAgeMs: 0,
        keywords: ['movers in noida'],
      });
      expect(result.keywords[0].rank).toBe(2);
    } finally {
      globalThis.fetch = originalFetch;
    }

    // Verify updateTrackedKeywordRanks falls back from decimal (1.6) to rounded int (2) on Int? constraint error
    const { POST } = await import('@/app/api/gbp/rankings/route');
    expect(typeof POST).toBe('function');

    state.trackedKeywordAttempts = [];
    // Simulate decimal rank rejection + integer retry in scanTargetKeywordsBatch path
    const fetchMock = vi.fn(async (_url: any, opts: any) => {
      const body = JSON.parse(String(opts?.body || '{}'));
      const lat = body?.locationBias?.circle?.center?.latitude;
      const isOffset = typeof lat === 'number' && Math.abs(lat - 28.57) > 0.001;
      return new Response(
        JSON.stringify({
          places: isOffset
            ? [
                { id: 'places/other-1', displayName: { text: 'Competitor A' } },
                { id: 'places/ChIJ_SHIFLY_123', displayName: { text: 'Shifly' } },
              ]
            : [{ id: 'places/ChIJ_SHIFLY_123', displayName: { text: 'Shifly' } }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    });
    globalThis.fetch = fetchMock as any;
    try {
      const { scanTargetKeywordsBatch } = await import('@/lib/gbp/keyword-planner-free');
      const res = await scanTargetKeywordsBatch({
        tenantId: state.tenant.id,
        maxAgeMs: 0,
        keywords: ['movers in noida'],
      });
      expect(res.keywords[0].rank).toBe(1.8);
      expect(state.trackedKeywordAttempts.slice(0, 2)).toEqual([1.8, 2]);
      expect(state.trackedKeywordAttempts.every((v, idx) => (idx % 2 === 0 ? v === 1.8 : v === 2))).toBe(true);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('paginates fetchAllGbpLocations across pages and returns all locations under one Google account', async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = vi.fn(async (url: any) => {
      const urlStr = String(url);
      if (urlStr.includes('pageToken=page-2')) {
        return new Response(
          JSON.stringify({
            locations: [{ name: 'accounts/acc-1/locations/loc-2', title: 'Kanvi Farmhouse' }],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response(
        JSON.stringify({
          locations: [{ name: 'accounts/acc-1/locations/loc-1', title: 'Shifly' }],
          nextPageToken: 'page-2',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }) as any;

    try {
      const { fetchAllGbpLocations } = await import('@/lib/gbp/live-discovery');
      const all = await fetchAllGbpLocations('tok-live', 'accounts/acc-1');
      expect(all.map((l) => [l.locationId, l.title])).toEqual([
        ['loc-1', 'Shifly'],
        ['loc-2', 'Kanvi Farmhouse'],
      ]);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});
