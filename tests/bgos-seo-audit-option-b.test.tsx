import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';

const state = vi.hoisted(() => ({
  tenant: {
    id: 't-opt-b',
    name: 'FieserOS',
    slug: 'fieseros',
    publicSlug: 'fieseros',
    city: 'Patna',
    country: 'IN',
    industry: 'Software company',
    phone: '+91 99999 00000',
    address: 'Bailey Road, Patna',
    latitude: 25.6074,
    longitude: 85.0737,
    googlePlaceId: 'ChIJZTMdDrdX7TkRHLnXKX1NUM4',
    website: null as string | null,
    coverImage: null as string | null,
    logo: null as string | null,
    galleryJson: '[]',
    publicProfileEnabled: true,
    claimed: true,
    identityVerified: true,
    businessVerified: false,
    insuranceVerified: false,
    licenceNumber: null as string | null,
    reviewCount: 18,
    seoTitle: 'FieserOS — Software company in Patna',
    seoDescription: 'Custom software and mobile apps in Patna.',
    faqsJson: JSON.stringify([
      { question: 'What services do you provide?', answer: 'Web and mobile development.' },
    ]),
    description:
      'FieserOS builds scalable web platforms, mobile apps, CRM automation, and Google Business Profile tools for growing service businesses across Patna and globally.',
    settingsJson: '{}',
    brandProfile: {
      id: 'bp-1',
      businessName: 'FieserOS',
      industry: 'Software company',
      location: 'Patna',
      aiGeneratedSummary: '',
    },
  },
  socialPhotoCount: 3,
  seoFixRows: [
    {
      id: 'task-1',
      tenantId: 't-opt-b',
      source: 'ai_gap',
      title: 'Maintain steady review velocity and service FAQ updates',
      rationale: 'Keep publishing weekly updates.',
      category: 'ai_visibility',
      severity: 'low',
      status: 'open',
      autoFixable: false,
      actionKey: null,
      createdAt: new Date('2026-12-12T10:00:00Z'),
    },
    {
      id: 'task-2',
      tenantId: 't-opt-b',
      source: 'ai_gap',
      title: 'Maintain steady review velocity and service FAQ updates',
      rationale: 'Duplicate entry from earlier scan.',
      category: 'ai_visibility',
      severity: 'low',
      status: 'open',
      autoFixable: false,
      actionKey: null,
      createdAt: new Date('2026-12-11T10:00:00Z'),
    },
    {
      id: 'task-3',
      tenantId: 't-opt-b',
      source: 'ai_gap',
      title: 'Maintain steady review velocity and service FAQ updates',
      rationale: 'Already applied.',
      category: 'ai_visibility',
      severity: 'low',
      status: 'applied',
      autoFixable: false,
      actionKey: null,
      createdAt: new Date('2026-12-10T10:00:00Z'),
    },
  ],
  googleAccount: {
    id: 'sa-gbp',
    provider: 'googlebusiness',
    avatarUrl: null as string | null,
    metadata: {} as Record<string, any>,
  } as Record<string, any> | null,
  summaryResponse: {
    mode: 'bgos_hosted',
    overallScore: 74,
    gbpHealthScore: 100,
    aiReadinessScore: 47,
    openFixCount: 5,
    websiteUrl: 'https://bgos.site/fieseros',
  },
}));

vi.mock('@/lib/db', () => ({
  db: {
    tenant: {
      findUnique: vi.fn(async ({ select }: any) => {
        if (select?.settingsJson && !select?.name) {
          return { settingsJson: state.tenant.settingsJson };
        }
        return { ...state.tenant };
      }),
      update: vi.fn(async ({ data }: any) => {
        Object.assign(state.tenant, data);
        return { ...state.tenant };
      }),
    },
    service: {
      findMany: vi.fn(async () => [
        { name: 'Custom Web Apps' },
        { name: 'Mobile App Development' },
        { name: 'Local SEO Automation' },
      ]),
    },
    customDomain: {
      findMany: vi.fn(async () => []),
    },
    socialPost: {
      count: vi.fn(async () => state.socialPhotoCount),
    },
    seoFixTask: {
      findMany: vi.fn(async () => [...state.seoFixRows]),
      findFirst: vi.fn(async ({ where }: any) =>
        state.seoFixRows.find(
          (r) => r.title === where.title && r.status === where.status,
        ) ?? null,
      ),
      create: vi.fn(async ({ data }: any) => {
        const created = { id: `task-${state.seoFixRows.length + 1}`, ...data };
        state.seoFixRows.unshift(created);
        return created;
      }),
      deleteMany: vi.fn(async () => ({ count: 0 })),
    },
    websiteAuditSnapshot: {
      findFirst: vi.fn(async () => null),
      create: vi.fn(async ({ data }: any) => ({ id: 'snap-1', ...data })),
    },
  },
}));

vi.mock('@/lib/gbp/audit', () => ({
  computeGbpAudit: vi.fn(async () => ({
    score: 100,
    grade: 'A+',
    isFullyOptimized: true,
    checks: [
      { id: 'fresh_photos', passed: state.socialPhotoCount >= 3 },
    ],
    monthlyPace: {
      postsLast30d: 4,
      postsTarget: 4,
      reviewsLast30d: 3,
      reviewsTarget: 3,
      photosLast30d: state.socialPhotoCount,
      photosTarget: 4,
    },
    missingCount: 0,
    recommendations: [],
    connectedToGoogle: true,
    reviewsCount: 18,
  })),
}));

vi.mock('@/lib/social/google-account-helper', () => ({
  prepareGoogleAccount: vi.fn(async () => state.googleAccount),
}));

vi.mock('@/lib/social/adapters/googlebusiness', () => ({
  extractLocationRef: vi.fn(async () => ({ accountName: 'accounts/1', locationId: 'loc-1' })),
  fetchGoogleBusinessPlaceDetails: vi.fn(async () => ({
    title: 'FieserOS',
    category: 'Software company',
    website: '',
  })),
}));

vi.mock('@/lib/public-business', () => ({
  revalidatePublicBusiness: vi.fn(async () => {}),
}));

vi.mock('@/lib/indexnow', () => ({
  submitToIndexNow: vi.fn(async () => {}),
}));

vi.mock('@/lib/client-auth', () => ({
  authFetch: vi.fn(async () => ({
    ok: true,
    json: async () => ({
      snapshot: {
        presence: { mode: state.summaryResponse.mode },
        overallScore: state.summaryResponse.overallScore,
        gbpScore: state.summaryResponse.gbpHealthScore,
        aiReadinessScore: state.summaryResponse.aiReadinessScore,
      },
      tasks: Array.from({ length: state.summaryResponse.openFixCount }, (_, idx) => ({
        id: `t-${idx}`,
        status: 'open',
      })),
    }),
  })),
}));

vi.mock('@/components/bgos/website-ai-audit-card', () => ({
  WebsiteAiAuditCard: () => <div data-testid="website-ai-audit-card">Audit Card</div>,
}));

vi.mock('@/components/bgos/rank-tracker', () => ({
  RankTracker: () => <div data-testid="rank-tracker">Rank Tracker</div>,
}));

vi.mock('@/components/bgos/ai-competitor-gap-card', () => ({
  AiCompetitorGapCard: () => <div data-testid="ai-competitor-gap-card">AI Gap Card</div>,
}));

describe('BGOS SEO Audit Option B hardening', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    state.socialPhotoCount = 3;
    state.googleAccount = {
      id: 'sa-gbp',
      provider: 'googlebusiness',
      avatarUrl: null,
      metadata: {},
    };
    state.summaryResponse = {
      mode: 'bgos_hosted',
      overallScore: 74,
      gbpHealthScore: 100,
      aiReadinessScore: 47,
      openFixCount: 5,
      websiteUrl: 'https://bgos.site/fieseros',
    };
  });

  afterEach(() => {
    cleanup();
  });

  it('deduplicates repeated open seoFixTask rows while keeping different statuses', async () => {
    const { getLatestWebsiteAudit } = await import('@/lib/seo/website-audit');
    const result = await getLatestWebsiteAudit('t-opt-b');

    expect(result.tasks).toHaveLength(2);
    expect(result.tasks.filter((t) => t.status === 'open')).toHaveLength(1);
    expect(result.tasks.filter((t) => t.status === 'applied')).toHaveLength(1);
  });

  it('counts synced GBP/social photos in hasImage so hosted profiles do not falsely show missing image Tier C', async () => {
    const { computeWebsiteAndAiAudit } = await import('@/lib/seo/website-audit');
    const report = await computeWebsiteAndAiAudit('t-opt-b');

    const tierCheck = report.checks.find((c) => c.id === 'hosted_indexability_tier');
    expect(report.presence.mode).toBe('bgos_hosted');
    expect(report.hostedProfileTier).not.toBe('C');
    expect(tierCheck).toBeDefined();
    expect(tierCheck?.currentValue).not.toContain('missing image');
  });

  it('hides Website & AI SEO Audit tab and audit KPIs for bgos_hosted while defaulting to Geo-Grid', async () => {
    const { AiSearchSeoHub } = await import('@/components/bgos/ai-search-seo-hub');
    render(<AiSearchSeoHub initialTab="audit" />);

    await waitFor(() => {
      expect(screen.getByTestId('rank-tracker')).toBeTruthy();
    });

    expect(screen.queryByTestId('website-ai-audit-card')).toBeNull();
    expect(screen.queryByRole('button', { name: /Website & AI SEO Audit/i })).toBeNull();
    expect(screen.queryByText('AI Ready')).toBeNull();
    expect(screen.queryByText('Open Fixes')).toBeNull();
    expect(screen.getByText('GBP Health')).toBeTruthy();
  });

  it('shows Website & AI SEO Audit tab and audit KPIs when mode is custom_domain', async () => {
    state.summaryResponse = {
      mode: 'custom_domain',
      overallScore: 88,
      gbpHealthScore: 100,
      aiReadinessScore: 82,
      openFixCount: 1,
      websiteUrl: 'https://fieseros.com',
    };

    const { AiSearchSeoHub } = await import('@/components/bgos/ai-search-seo-hub');
    render(<AiSearchSeoHub />);

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Website & AI SEO Audit/i })).toBeTruthy();
    });

    expect(screen.getByText('Overall')).toBeTruthy();
    expect(screen.getByText('AI Ready')).toBeTruthy();
    expect(screen.getByText('Open Fixes')).toBeTruthy();
  });
});
