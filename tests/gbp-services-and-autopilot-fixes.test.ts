import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const h = vi.hoisted(() => ({
  db: {
    tenant: {
      findUnique: vi.fn(),
      findFirst: vi.fn(),
      update: vi.fn(),
    },
    service: {
      count: vi.fn(),
      findMany: vi.fn(),
    },
    review: {
      count: vi.fn(),
      findMany: vi.fn(),
    },
    socialPost: {
      count: vi.fn(),
      findMany: vi.fn(),
    },
    rankGridScan: {
      findFirst: vi.fn(),
    },
    trackedKeyword: {
      findMany: vi.fn(),
    },
    booking: {
      findMany: vi.fn(),
    },
    lead: {
      count: vi.fn(),
    },
    formResponse: {
      count: vi.fn(),
    },
    scheduledMessage: {
      count: vi.fn(),
    },
    omnichannelConversation: {
      count: vi.fn(),
    },
    socialAccount: {
      findMany: vi.fn(),
    },
    brandProfile: {
      update: vi.fn(),
    },
  },
  getAuthUser: vi.fn(),
  prepareGoogleAccount: vi.fn(),
}));

vi.mock('@/lib/db', () => ({ db: h.db }));
vi.mock('@/lib/auth', () => ({ getAuthUser: h.getAuthUser }));
vi.mock('@/lib/social/google-account-helper', () => ({
  prepareGoogleAccount: h.prepareGoogleAccount,
}));
vi.mock('@/lib/social/google-review-scope', () => ({
  googleReviewScope: vi.fn(async () => ({})),
}));
vi.mock('@/lib/gbp/marketing-score', () => ({
  computeMarketingScore: vi.fn(async () => ({ score: 82 })),
  readHistory: vi.fn(async () => []),
}));
vi.mock('@/app/api/bgos/workspace/route', () => ({
  resolveWorkspaceData: vi.fn(async () => ({ id: 'w1', name: 'FieserOS', publicSlug: 'fieseros' })),
}));
vi.mock('@/lib/supabase-db', () => ({
  shouldUseSupabaseDB: vi.fn(() => false),
}));
vi.mock('@/lib/supabase-rpc', () => ({
  getBgosDashboardSummary: vi.fn(async () => null),
}));
vi.mock('@/lib/bgos/bootstrap-cache', () => ({
  getCachedBootstrap: vi.fn(() => null),
  setCachedBootstrap: vi.fn(),
  invalidateBootstrapCache: vi.fn(),
}));
vi.mock('@/lib/social/adapters/googlebusiness', async () => {
  const actual = await vi.importActual<typeof import('@/lib/social/adapters/googlebusiness')>(
    '@/lib/social/adapters/googlebusiness',
  );
  return {
    ...actual,
    fetchGoogleBusinessPerformanceMetrics: vi.fn(async () => null),
  };
});

import { summarizeServiceDescription } from '@/lib/gbp/seo-context';
import { computeGbpAudit } from '@/lib/gbp/audit';
import {
  fetchGoogleBusinessPlaceDetails,
  updateGoogleBusinessProfile,
} from '@/lib/social/adapters/googlebusiness';
import { GET as getPublicServices } from '@/app/api/public/business/[slug]/services/route';
import { GET as getBootstrap } from '@/app/api/bgos/dashboard/bootstrap/route';
import { GET as getGrowthActions } from '@/app/api/gbp/growth-actions/route';
import { buildAutoOptimizePlan, executeAutoOptimize } from '@/lib/gbp/auto-optimizer';

describe('FieserOS Services Sync, GBP serviceItems API & Growth Autopilot Detection', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    h.getAuthUser.mockResolvedValue({
      id: 'u1',
      tenantId: 't-fieseros',
      workspaceId: 'w-fieseros',
      role: 'owner',
    });
    h.prepareGoogleAccount.mockResolvedValue(null);
    h.db.review.count.mockResolvedValue(1);
    h.db.review.findMany.mockResolvedValue([
      { id: 'rev-1', rating: 5, comment: 'Great!', responseJson: '{}' },
    ]);
    h.db.socialPost.count.mockResolvedValue(4);
    h.db.socialPost.findMany.mockResolvedValue([]);
    h.db.rankGridScan.findFirst.mockResolvedValue(null);
    h.db.trackedKeyword.findMany.mockResolvedValue([]);
    h.db.booking.findMany.mockResolvedValue([]);
    h.db.lead.count.mockResolvedValue(0);
    h.db.formResponse.count.mockResolvedValue(0);
    h.db.scheduledMessage.count.mockResolvedValue(0);
    h.db.omnichannelConversation.count.mockResolvedValue(0);
    h.db.socialAccount.findMany.mockResolvedValue([]);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('truncates short descriptions on word/sentence boundary instead of mid-word chop', () => {
    const raw =
      'FieserOS builds scalable AI automation and custom web software in Patna designed to eliminate repetitive work, streamline billing, and increase lead conversion for your whole team.';
    const summarized = summarizeServiceDescription(raw, 120);
    expect(summarized).not.toBeNull();
    expect(summarized!.length).toBeLessThanOrEqual(120);
    expect(summarized!.endsWith('.')).toBe(true);
    expect(raw.startsWith(summarized!.slice(0, -1))).toBe(true);
    // Ended cleanly at whitespace or punctuation boundary, never mid-word
    expect(/[\s.,;:-]/.test(raw[summarized!.length - 1])).toBe(true);
  });

  it('sends valid v1 freeFormServiceItem payload without legacy categoryId and reads serviceItems back', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if ((!init?.method || init.method === 'GET') && url.includes('readMask=categories,metadata')) {
        return new Response(
          JSON.stringify({
            categories: { primaryCategory: { name: 'categories/gcid:software_company' } },
            metadata: { canModifyServiceList: true },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (init?.method === 'PATCH' && url.includes('updateMask=serviceItems')) {
        return new Response(JSON.stringify({ name: 'locations/loc-1' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if ((!init?.method || init.method === 'GET') && url.includes('readMask=') && url.includes('serviceItems')) {
        return new Response(
          JSON.stringify({
            title: 'FieserOS',
            serviceItems: [
              {
                isOffered: true,
                freeFormServiceItem: {
                  category: 'gcid:software_company',
                  label: {
                    displayName: 'AI Process Automation',
                    description: 'Automated CRM workflows and chatbots for growing teams in Patna.',
                  },
                },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response('{}', { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);

    const account = {
      id: 'sa-1',
      accountId: 'loc-fieseros-1',
      accountName: 'accounts/acc-1',
      accessToken: 'tok-abc',
      metadata: {
        accountName: 'accounts/acc-1',
        locationId: 'loc-fieseros-1',
        locationName: 'accounts/acc-1/locations/loc-fieseros-1',
      },
    } as any;

    const patchRes = await updateGoogleBusinessProfile(account, {
      serviceItems: [
        {
          name: 'Custom Web Application Development',
          description: 'End-to-end web apps built for businesses in Patna with local SEO optimization.',
        },
        {
          name: 'custom web application development',
          description: 'Duplicate entry with different casing should be ignored.',
        },
        {
          name: 'Long Description Service',
          description:
            'Enterprise workflow automation and custom CRM engineering built for scaling local service companies across India. Includes automated customer onboarding, live Google Business Profile updates, invoicing pipelines, and dedicated engineering support every week.',
        },
      ],
    });

    expect(patchRes.appliedMasks).toContain('serviceItems');
    expect(patchRes.warnings).toEqual([]);

    const patchCall = fetchMock.mock.calls.find(
      ([u, init]) => init?.method === 'PATCH' && String(u).includes('updateMask=serviceItems'),
    );
    expect(patchCall).toBeDefined();
    const sentBody = JSON.parse(String(patchCall![1]!.body));
    expect(sentBody.serviceItems).toHaveLength(2);
    expect('isOffered' in sentBody.serviceItems[0]).toBe(false);
    expect(sentBody.serviceItems[0].freeFormServiceItem).toEqual({
      category: 'gcid:software_company',
      label: {
        displayName: 'Custom Web Application Development',
        description: 'End-to-end web apps built for businesses in Patna with local SEO optimization.',
        languageCode: 'en',
      },
    });
    expect(sentBody.serviceItems[0].freeFormServiceItem.categoryId).toBeUndefined();
    expect(sentBody.serviceItems[1].freeFormServiceItem.label.description.length).toBeLessThanOrEqual(250);

    const details = await fetchGoogleBusinessPlaceDetails(account);
    expect(details.serviceItems).toEqual([
      {
        name: 'AI Process Automation',
        description: 'Automated CRM workflows and chatbots for growing teams in Patna.',
        category: 'gcid:software_company',
      },
    ]);
  });

  it('flags missing service details and computes non-zero pendingApprovalCount in dashboard bootstrap', async () => {
    const fullCopy =
      'FieserOS provides tailored software architecture and automation engineering in Patna with fast turnarounds, clear pricing, and dedicated local support for growing teams.';

    h.db.tenant.findUnique.mockResolvedValue({
      id: 't-fieseros',
      name: 'FieserOS',
      phone: '+918505945123',
      address: '80 Murlichak, Patna, India',
      city: 'Patna',
      website: 'https://bgos.site/fieseros',
      description: fullCopy + ' Reliable cloud engineering.',
      businessHoursJson: JSON.stringify({ Monday: { open: true, openTime: '09:00', closeTime: '18:00' } }),
      serviceAreasJson: JSON.stringify(['Patna']),
      publicProfileEnabled: true,
      settingsJson: JSON.stringify({
        additionalCategories: ['Web designer', 'IT consultant'],
        bookingLink: 'https://bgos.site/fieseros/book',
        seoServices: [
          { id: '1', name: 'Web Development', description: fullCopy, syncedToGoogle: true },
          { id: '2', name: 'Cloud Architecture', description: fullCopy, syncedToGoogle: true },
          // 3rd service has NO description yet -> previously audit passed silently!
          { id: '3', name: 'AI Process Automation', description: '', syncedToGoogle: false },
        ],
      }),
      brandProfile: {
        id: 'bp-1',
        businessName: 'FieserOS',
        industry: 'Software company',
        location: 'Patna',
        serviceArea: 'Patna',
        aiGeneratedSummary: fullCopy,
      },
    });
    h.db.service.count.mockResolvedValue(3);
    h.db.service.findMany.mockResolvedValue([]);

    const audit = await computeGbpAudit('t-fieseros');
    const svcCheck = audit.checks.find((c) => c.id === 'services_catalog');
    expect(svcCheck?.passed).toBe(false);
    expect(svcCheck?.currentValue).toContain('1 missing 140–280 char details');

    const bootRes = await getBootstrap(new NextRequest('http://localhost/api/bgos/dashboard/bootstrap'));
    expect(bootRes.status).toBe(200);
    const bootJson = await bootRes.json();

    expect(bootJson.growthActions.pendingApprovalCount).toBeGreaterThan(0);
    expect(bootJson.growthActions.readinessScore).toBeLessThan(100);
    expect(
      bootJson.growthActions.autopilotActions.some((a: any) => a.id === 'services_catalog' && a.actionType === 'add_services'),
    ).toBe(true);
  });

  it('returns longDescription instead of 220-char slice in GET /api/public/business/[slug]/services', async () => {
    const fullDescription =
      'FieserOS builds enterprise-grade web applications, SaaS platforms, and AI automation workflows tailored for growing teams in Patna, delivering high availability, local SEO optimization, and end-to-end engineering support.';
    h.db.tenant.findFirst.mockResolvedValue({
      id: 't-fieseros',
      name: 'FieserOS',
      slug: 'fieseros',
      publicSlug: 'fieseros',
      phone: '+918505945123',
      email: 'support@fieseros.com',
      website: 'https://bgos.site/fieseros',
      address: 'Patna, India',
      city: 'Patna',
      country: 'IN',
      currency: 'INR',
      logo: null,
      description: 'Software company',
      settingsJson: '{}',
      brandProfile: { businessName: 'FieserOS', industry: 'Software company' },
    });
    h.db.service.findMany.mockResolvedValue([
      {
        id: 'svc-1',
        slug: 'custom-web-app',
        name: 'Custom Web Application Development',
        description: summarizeServiceDescription(fullDescription),
        longDescription: fullDescription,
        duration: 60,
        basePrice: 25000,
        category: 'Software company',
      },
    ]);

    const res = await getPublicServices(new NextRequest('http://localhost/api/public/business/fieseros/services'), {
      params: Promise.resolve({ slug: 'fieseros' }),
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.services[0].description).toBe(fullDescription);
  });

  it('routes secondary_categories with stepId="categories", dynamically resolves Google categories without hardcoded lists, and marks geogrid_scan completed when scanned', async () => {
    const fullCopy =
      'FieserOS provides tailored software architecture and automation engineering in Patna with fast turnarounds, clear pricing, and dedicated local support for growing teams.';

    h.db.tenant.findUnique.mockResolvedValue({
      id: 't-fieseros',
      name: 'FieserOS',
      industry: 'Software company',
      city: 'Patna, Bihar',
      country: 'IN',
      phone: '+918505945123',
      address: '80 Murlichak, Patna, Bihar',
      website: 'https://bgos.site/fieseros',
      description: fullCopy,
      businessHoursJson: JSON.stringify({ Monday: { open: true, openTime: '09:00', closeTime: '18:00' } }),
      serviceAreasJson: JSON.stringify(['Patna']),
      publicProfileEnabled: true,
      claimed: true,
      seoTitle: 'FieserOS — Software & Automation in Patna',
      settingsJson: JSON.stringify({
        additionalCategories: [],
        bookingLink: 'https://bgos.site/fieseros/book',
        seoServices: [
          { id: '1', name: 'Web Development', description: fullCopy, syncedToGoogle: true },
          { id: '2', name: 'CRM Automation', description: fullCopy, syncedToGoogle: true },
          { id: '3', name: 'AI Chatbots', description: fullCopy, syncedToGoogle: true },
        ],
      }),
      brandProfile: {
        id: 'bp-1',
        businessName: 'FieserOS',
        industry: 'Software company',
        location: 'Patna, Bihar',
        serviceArea: 'Patna',
        aiGeneratedSummary: fullCopy,
      },
    });
    h.db.service.count.mockResolvedValue(3);
    h.db.service.findMany.mockResolvedValue([]);
    h.db.rankGridScan.findFirst.mockResolvedValue({
      id: 'grid-1',
      createdAt: new Date(),
      keyword: 'software company Patna',
      avgRank: 3.2,
    });

    const plan = await buildAutoOptimizePlan('t-fieseros', { syncCompetitors: false });
    expect(plan.servicesNeedingSeo).toHaveLength(0);

    const res = await getGrowthActions(new NextRequest('http://localhost/api/gbp/growth-actions'));
    expect(res.status).toBe(200);
    const data = await res.json();

    const secondaryCatAction = data.autopilotActions.find((a: any) => a.id === 'secondary_categories');
    expect(secondaryCatAction).toBeDefined();
    expect(secondaryCatAction.stepId).toBe('categories');

    const geoAction = data.autopilotActions.find((a: any) => a.id === 'geogrid_scan');
    expect(geoAction?.status).toBe('completed');

    const phase3 = data.roadmap.find((p: any) => p.phase === 3);
    const tGrid = phase3?.tasks?.find((t: any) => t.id === 't_grid');
    expect(tGrid?.done).toBe(true);

    // Dynamic secondary category discovery queries live Google Business Information v1 /categories
    h.prepareGoogleAccount.mockResolvedValue({
      id: 'sa-1',
      accountId: 'loc-fieseros-1',
      accountName: 'accounts/acc-1',
      accessToken: 'tok-live',
      metadata: {
        accountName: 'accounts/acc-1',
        locationId: 'loc-fieseros-1',
        locationName: 'accounts/acc-1/locations/loc-fieseros-1',
      },
    });
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('/v1/categories')) {
        return new Response(
          JSON.stringify({
            categories: [
              { name: 'categories/gcid:software_company', displayName: 'Software company' },
              { name: 'categories/gcid:computer_consultant', displayName: 'Computer consultant' },
              { name: 'categories/gcid:website_designer', displayName: 'Website designer' },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (init?.method === 'PATCH' && url.includes('updateMask=categories.additionalCategories')) {
        return new Response(JSON.stringify({ name: 'locations/loc-fieseros-1' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response('{}', { status: 200 });
    });
    vi.stubGlobal('fetch', fetchMock);

    const optRes = await executeAutoOptimize('t-fieseros', {
      steps: ['categories'],
      syncCompetitors: false,
      pushToGoogle: true,
    });
    expect(optRes.appliedSteps).toContain('categories');
    expect(optRes.suggestedCategoriesApplied).toEqual(['Computer consultant', 'Website designer']);
    expect(optRes.appliedMasks).toContain('categories.additionalCategories');
    expect(h.db.tenant.update).toHaveBeenCalled();
  });
});
