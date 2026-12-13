import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const {
  mockGetAuthUser,
  mockTenantFindUnique,
  mockTenantUpdate,
  mockPrepareGoogleAccount,
  mockFetchDetails,
  mockFetchPerf,
  mockUpdateGbp,
  mockNotifyOwner,
  mockComputeGbpAudit,
  mockTrackedKeywordsFindMany,
  mockRankGridFindMany,
  mockReviewFindMany,
  mockCallAI,
} = vi.hoisted(() => ({
  mockGetAuthUser: vi.fn(),
  mockTenantFindUnique: vi.fn(),
  mockTenantUpdate: vi.fn(),
  mockPrepareGoogleAccount: vi.fn(),
  mockFetchDetails: vi.fn(),
  mockFetchPerf: vi.fn(),
  mockUpdateGbp: vi.fn(),
  mockNotifyOwner: vi.fn(),
  mockComputeGbpAudit: vi.fn(),
  mockTrackedKeywordsFindMany: vi.fn(),
  mockRankGridFindMany: vi.fn(),
  mockReviewFindMany: vi.fn(),
  mockCallAI: vi.fn(),
}));

vi.mock('@/lib/auth', () => ({
  getAuthUser: mockGetAuthUser,
}));

vi.mock('@/lib/db', () => ({
  db: {
    tenant: {
      findUnique: mockTenantFindUnique,
      update: mockTenantUpdate,
    },
    trackedKeyword: { findMany: mockTrackedKeywordsFindMany },
    rankGridScan: { findMany: mockRankGridFindMany },
    review: { findMany: mockReviewFindMany },
  },
}));

vi.mock('@/lib/social/google-account-helper', () => ({
  prepareGoogleAccount: mockPrepareGoogleAccount,
}));

vi.mock('@/lib/social/adapters/googlebusiness', () => ({
  fetchGoogleBusinessPlaceDetails: mockFetchDetails,
  fetchGoogleBusinessPerformanceMetrics: mockFetchPerf,
  updateGoogleBusinessProfile: mockUpdateGbp,
}));

vi.mock('@/lib/social/google-connection-state', () => ({
  invalidatePlacePayloadCacheForTenant: vi.fn(),
}));

vi.mock('@/lib/bgos/bootstrap-cache', () => ({
  invalidateBootstrapCache: vi.fn(),
}));

vi.mock('@/lib/owner-notifications', () => ({
  notifyOwner: mockNotifyOwner,
}));

vi.mock('@/lib/gbp/audit', () => ({
  computeGbpAudit: mockComputeGbpAudit,
}));

vi.mock('@/lib/ai-client', () => ({
  callAI: mockCallAI,
}));

import {
  compareGbpProtectionBaseline,
  runGbpProtectionCheckForTenant,
} from '@/lib/gbp/profile-protection';
import { GET as getProtection, POST as postProtection } from '@/app/api/gbp/protection/route';
import { GET as getVirtualCmo, POST as postVirtualCmo } from '@/app/api/bgos/virtual-cmo/route';

describe('Google Profile Protection & Owner Virtual CMO', () => {
  let tenantSettings: Record<string, any>;

  beforeEach(() => {
    vi.clearAllMocks();
    tenantSettings = {};

    mockGetAuthUser.mockResolvedValue({
      id: 'user-1',
      tenantId: 'tenant-1',
      role: 'owner',
    });

    mockTenantFindUnique.mockImplementation(async () => ({
      id: 'tenant-1',
      name: 'FieserOS Studio',
      city: 'Patna',
      website: 'https://fieseros.com',
      industry: 'Software company',
      settingsJson: JSON.stringify(tenantSettings),
      brandProfile: {
        businessName: 'FieserOS Studio',
        industry: 'Software company',
      },
    }));

    mockTenantUpdate.mockImplementation(async ({ data }: { data: { settingsJson: string } }) => {
      tenantSettings = JSON.parse(data.settingsJson);
      return { id: 'tenant-1' };
    });

    mockPrepareGoogleAccount.mockResolvedValue({
      id: 'acc-1',
      accessToken: 'token-123',
      accountId: 'loc-1',
      platform: 'googlebusiness',
    });

    mockFetchDetails.mockResolvedValue({
      title: 'FieserOS Studio',
      phone: '+91 98765 43210',
      website: 'https://fieseros.com/',
      address: 'Bailey Road, Patna',
      category: 'Software company',
      regularHours: {
        Monday: { open: true, openTime: '09:00', closeTime: '18:00' },
      },
    });

    mockUpdateGbp.mockResolvedValue({
      descriptionApplied: false,
      appliedMasks: ['title', 'phoneNumbers.primaryPhone'],
      warnings: [],
    });

    mockComputeGbpAudit.mockResolvedValue({
      score: 82,
      grade: 'B',
      missingCount: 1,
      checks: [
        { id: 'photos', label: 'Add 5 storefront photos', passed: false, actionRequired: 'Upload photos' },
      ],
      monthlyPace: { postsLast30d: 1, postsTarget: 4, reviewsLast30d: 2, reviewsTarget: 4, photosLast30d: 0, photosTarget: 5 },
      suspensionShield: { riskLevel: 'low', safetyScore: 95, criticalCount: 0, warningCount: 0 },
    });

    mockTrackedKeywordsFindMany.mockResolvedValue([
      { keyword: 'software company patna', mapsRank: 4, organicRank: 7, aiOverviewCited: false },
    ]);
    mockRankGridFindMany.mockResolvedValue([
      { keyword: 'software company patna', avgRank: 6.2, top3Pct: 33, gridSize: 3, radiusKm: 3 },
    ]);
    mockReviewFindMany.mockResolvedValue([
      { rating: 5, comment: 'Fast delivery', responseJson: '{}' },
      { rating: 4, comment: 'Good support', responseJson: JSON.stringify({ text: 'Thank you!' }) },
    ]);
    mockFetchPerf.mockResolvedValue({
      last30Days: {
        totalViews: 1450,
        searchImpressions: 900,
        mapsImpressions: 550,
        callClicks: 28,
        directionRequests: 14,
        websiteClicks: 42,
      },
    });
  });

  it('ignores benign whitespace, phone formatting & trailing-slash differences', () => {
    const drifts = compareGbpProtectionBaseline(
      {
        title: 'FieserOS Studio',
        phone: '+91 98765 43210',
        website: 'https://www.fieseros.com/',
        address: 'Bailey Road, Patna',
        category: 'Software company',
        regularHours: { Monday: { open: true, openTime: '9:00', closeTime: '18:00' } },
        capturedAt: '2026-12-12T00:00:00Z',
      },
      {
        title: '  FieserOS Studio ',
        phone: '9876543210',
        website: 'https://fieseros.com',
        address: 'Bailey Road,   Patna',
        category: 'Software company',
        regularHours: { Monday: { open: true, openTime: '09:00', closeTime: '18:00' } },
        capturedAt: '2026-12-12T01:00:00Z',
      },
    );
    expect(drifts).toEqual([]);
  });

  it('detects unauthorized Google changes across key fields and marks address non-auto-revertible', () => {
    const drifts = compareGbpProtectionBaseline(
      {
        title: 'FieserOS Studio',
        phone: '+91 98765 43210',
        website: 'https://fieseros.com',
        address: 'Bailey Road, Patna',
        category: 'Software company',
        capturedAt: '2026-12-12T00:00:00Z',
      },
      {
        title: 'FieserOS Spam Co',
        phone: '+91 99999 00000',
        website: 'https://spam-site.example',
        address: 'Other Street, Patna',
        category: 'Marketing agency',
        capturedAt: '2026-12-12T01:00:00Z',
      },
    );
    expect(drifts.map((d) => d.field)).toEqual(['title', 'phone', 'website', 'category', 'address']);
    expect(drifts.find((d) => d.field === 'title')?.autoRevertible).toBe(true);
    expect(drifts.find((d) => d.field === 'address')?.autoRevertible).toBe(false);
  });

  it('enables lock, detects drift with owner alert, and reverts to baseline via /api/gbp/protection', async () => {
    const enableRes = await postProtection(
      new NextRequest('http://localhost/api/gbp/protection', {
        method: 'POST',
        body: JSON.stringify({ action: 'enable_lock' }),
      }),
    );
    expect(enableRes.status).toBe(200);
    const enableJson = await enableRes.json();
    expect(enableJson.protection.status).toBe('protected');

    // Simulate external change on Google
    mockFetchDetails.mockResolvedValueOnce({
      title: 'Hijacked Listing Name',
      phone: '+91 91111 22222',
      website: 'https://fieseros.com/',
      address: 'Bailey Road, Patna',
      category: 'Software company',
    });

    const cronCheck = await runGbpProtectionCheckForTenant('tenant-1', {
      forceRefresh: true,
      notifyOnDrift: true,
    });
    expect(cronCheck.status).toBe('drift_detected');
    expect(cronCheck.drifts).toHaveLength(2);
    expect(mockNotifyOwner).toHaveBeenCalledTimes(1);

    const revertRes = await postProtection(
      new NextRequest('http://localhost/api/gbp/protection', {
        method: 'POST',
        body: JSON.stringify({ action: 'revert_drift' }),
      }),
    );
    const revertJson = await revertRes.json();
    expect(revertRes.status).toBe(200);
    expect(mockUpdateGbp).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'acc-1' }),
      expect.objectContaining({
        title: 'FieserOS Studio',
        primaryPhone: '+91 98765 43210',
      }),
    );
    expect(revertJson.protection.status).toBe('protected');
    expect(revertJson.protection.drifts).toEqual([]);
  });

  it('rejects unauthenticated GET /api/gbp/protection requests', async () => {
    mockGetAuthUser.mockResolvedValueOnce(null);
    const res = await getProtection(new NextRequest('http://localhost/api/gbp/protection'));
    expect(res.status).toBe(401);
  });

  it('returns grounded context & AI coaching from /api/bgos/virtual-cmo and filters non-restaurant actions', async () => {
    const ctxRes = await getVirtualCmo(new NextRequest('http://localhost/api/bgos/virtual-cmo'));
    expect(ctxRes.status).toBe(200);
    const ctxJson = await ctxRes.json();
    expect(ctxJson.context.audit.score).toBe(82);
    expect(ctxJson.context.reviews.unrepliedCount).toBe(1);
    expect(ctxJson.context.performance30d.callClicks).toBe(28);

    mockCallAI.mockResolvedValueOnce({
      content: JSON.stringify({
        reply: 'Focus on answering your 1 unreplied review and pushing software company patna from #4 into Top 3.',
        actionKeys: ['open_reviews', 'open_geo_grid', 'open_food_menu'],
      }),
      provider: 'gemini',
      model: 'gemini-2.5-flash',
    });

    const chatRes = await postVirtualCmo(
      new NextRequest('http://localhost/api/bgos/virtual-cmo', {
        method: 'POST',
        body: JSON.stringify({ message: 'How do I get more calls?' }),
      }),
    );
    expect(chatRes.status).toBe(200);
    const chatJson = await chatRes.json();
    expect(chatJson.reply).toContain('Top 3');
    // Not a restaurant -> open_food_menu stripped cleanly
    expect(chatJson.actions.map((a: any) => a.key)).toEqual(['open_reviews', 'open_geo_grid']);
  });

  it('falls back cleanly to deterministic grounded summary when AI call fails', async () => {
    mockCallAI.mockRejectedValueOnce(new Error('Provider timeout'));

    const res = await postVirtualCmo(
      new NextRequest('http://localhost/api/bgos/virtual-cmo', {
        method: 'POST',
        body: JSON.stringify({ message: 'Weekly plan', language: 'Hindi' }),
      }),
    );
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.provider).toBe('deterministic-fallback');
    expect(json.reply).toContain('82/100');
  });

  it('recovers gracefully from Supabase table/relation errors in Virtual CMO using settingsJson fallback', async () => {
    mockTenantFindUnique
      .mockRejectedValueOnce(new Error('[SupabaseDB] findUnique on Tenant relation failed'))
      .mockResolvedValueOnce({
        id: 'tenant-1',
        name: 'Siftly',
        industry: 'Software company',
        city: 'Patna',
        website: 'https://bgos.site/siftly',
        settingsJson: JSON.stringify({
          trackedKeywords: [{ keyword: 'software company in patna', mapsRank: 51 }],
          measuredGridScans: [{ keyword: 'software company in patna', avgRank: 51, top3Pct: 0, gridSize: 3, radiusKm: 3 }],
        }),
      });
    mockTrackedKeywordsFindMany.mockRejectedValueOnce(
      new Error('[SupabaseDB] findMany on TrackedKeyword failed'),
    );
    mockRankGridFindMany.mockRejectedValueOnce(
      new Error('[SupabaseDB] Table RankGridScan not in Supabase'),
    );
    mockReviewFindMany.mockRejectedValueOnce(
      new Error('[SupabaseDB] findMany on Review failed'),
    );

    const res = await getVirtualCmo(new NextRequest('http://localhost/api/bgos/virtual-cmo'));
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.context.business.name).toBe('Siftly');
    expect(json.context.rankings.trackedKeywordsCount).toBe(1);
    expect(json.context.rankings.recentGridScans[0].avgRank).toBe(51);
  });
});
