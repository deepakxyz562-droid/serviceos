import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const { mockDb, mockGetAuthUser, mockRequireBgosEntitled, mockCallAI, mockPrepareGoogleAccount, mockReplyGoogle } =
  vi.hoisted(() => ({
    mockDb: {
      tenant: {
        findUnique: vi.fn(),
        update: vi.fn(),
      },
      brandProfile: {
        findUnique: vi.fn(),
        update: vi.fn(),
        create: vi.fn(),
      },
      trackedKeyword: {
        findMany: vi.fn(),
      },
      service: {
        findMany: vi.fn(),
      },
      review: {
        findFirst: vi.fn(),
        findMany: vi.fn(),
        update: vi.fn(),
      },
    },
    mockGetAuthUser: vi.fn(),
    mockRequireBgosEntitled: vi.fn(),
    mockCallAI: vi.fn(),
    mockPrepareGoogleAccount: vi.fn(),
    mockReplyGoogle: vi.fn(),
  }));

vi.mock('@/lib/db', () => ({ db: mockDb }));
vi.mock('@/lib/auth', () => ({ getAuthUser: mockGetAuthUser }));
vi.mock('@/lib/bgos-entitlement', () => ({ requireBgosEntitled: mockRequireBgosEntitled }));
vi.mock('@/lib/ai-client', () => ({
  callAI: mockCallAI,
  extractJson: vi.fn((raw: string) => {
    try {
      return JSON.parse(raw);
    } catch {
      return null;
    }
  }),
}));
vi.mock('@/lib/social/google-account-helper', () => ({
  prepareGoogleAccount: mockPrepareGoogleAccount,
}));
vi.mock('@/lib/social/adapters/googlebusiness', () => ({
  replyToGoogleBusinessReview: mockReplyGoogle,
}));

import {
  buildReviewReplyPrompt,
  classifyBusinessDeliveryModel,
  extractCleanCity,
  sanitizeGeneratedReviewReply,
} from '@/lib/reviews/reply-prompt';
import { formatSeoKeywordsPromptSection, getTenantSeoContext } from '@/lib/gbp/seo-context';
import { getBrandContext } from '@/lib/brand-context';
import { invalidateBusinessIntelligence } from '@/lib/business-intelligence/service';
import { POST as generateDraftPost } from '@/app/api/reviews/draft/route';
import { POST as autoReplyPost } from '@/app/api/reviews/auto-reply/route';
import { POST as aiCaptionPost } from '@/app/api/social/ai-caption/route';

describe('Industry-aware Review Replies & Anti-Hallucination Guards', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    invalidateBusinessIntelligence('tenant-fieseros');

    mockGetAuthUser.mockResolvedValue({
      id: 'user-1',
      email: 'deepak@fieseros.com',
      tenantId: 'tenant-fieseros',
      role: 'owner',
    });
    mockRequireBgosEntitled.mockResolvedValue({ ok: true });
    mockPrepareGoogleAccount.mockResolvedValue({
      id: 'sa-1',
      accountId: 'accounts/1/locations/2',
      accountName: 'FieserOS',
      metadata: JSON.stringify({
        locationTitle: 'FieserOS',
        primaryCategory: { displayName: 'Software company' },
        storefrontAddress: {
          addressLines: ['Patna, near Hero HOnda Show Room, Rukanpura'],
          locality: 'Patna',
        },
        phoneNumbers: { primaryPhone: '+918505945123' },
      }),
    });
    mockDb.trackedKeyword.findMany.mockResolvedValue([
      { keyword: 'custom software development patna', score: 90, mapsRank: 2, organicRank: 3, source: 'gsc' },
      { keyword: 'Downtown', score: 10, mapsRank: null, organicRank: null, source: 'seed' },
    ]);
    mockDb.service.findMany.mockResolvedValue([
      {
        id: 'svc-1',
        name: 'Custom Web Application Development',
        description: 'Tailored web apps in Patna',
        longDescription: 'Tailored web apps for businesses in Patna',
        category: 'Software company',
      },
      {
        id: 'svc-2',
        name: 'AI & Business Process Automation',
        description: 'Workflow automation',
        longDescription: 'Intelligent workflow automation for enterprises',
        category: 'Software company',
      },
    ]);
    mockDb.tenant.update.mockResolvedValue({});
    mockDb.review.update.mockResolvedValue({});
  });

  it('extracts Patna cleanly instead of street/locality tokens like Rukanpura', () => {
    expect(extractCleanCity('Patna', 'Patna, near Hero HOnda Show Room, Rukanpura, Patna, Bihar, 800014')).toBe(
      'Patna',
    );
    expect(extractCleanCity(undefined, 'Patna, near Hero HOnda Show Room, Rukanpura, Patna, Bihar, 800014')).toBe(
      'Patna',
    );
    expect(extractCleanCity(undefined, 'Plot 12, Near Hero Honda Showroom, Rukanpura, Patna, Bihar 800014')).toBe(
      'Patna',
    );
    expect(extractCleanCity(undefined, 'Rukanpura, Patna, 800014')).toBe('Patna');
    expect(extractCleanCity('Downtown', 'Patna, Bihar')).toBe('Patna');
  });

  it('prompts Software companies without walk-in venue wording and blocks versatile-spaces/Downtown leaks', () => {
    expect(classifyBusinessDeliveryModel('Software company', ['Custom Web Application Development'])).toBe(
      'software_b2b',
    );

    const prompt = buildReviewReplyPrompt({
      author: 'Rishi Chandra',
      rating: 5,
      comment: 'Good service',
      businessName: 'FieserOS',
      category: 'Software company',
      address: 'Patna, near Hero HOnda Show Room, Rukanpura, Patna, Bihar, 800014',
      services: ['Custom Web Application Development', 'AI & Business Process Automation'],
      seoKeywords: ['software company in patna', 'Downtown', 'North Side'],
    });

    expect(prompt.deliveryModel).toBe('software_b2b');
    expect(prompt.resolvedCity).toBe('Patna');
    expect(prompt.userPrompt).toContain('Primary Category / Industry: Software company');
    expect(prompt.userPrompt).toContain('Primary City: Patna');
    expect(prompt.userPrompt).toContain('Custom Web Application Development');
    expect(prompt.userPrompt).not.toContain('Warmly invite them back for their next visit');
    expect(prompt.userPrompt).not.toContain('such as Software company in Patna, software company in patna, Downtown');
    expect(prompt.fallbackText).not.toContain('welcoming you back soon');

    // Sanitizer rejects hallucinated physical spaces or Downtown/North Side leaks on Software company
    const badVenueReply = sanitizeGeneratedReviewReply(
      'Thank you Rishi Chandra! Come back and visit us again soon to experience our versatile spaces in Rukanpura.',
      {
        deliveryModel: prompt.deliveryModel,
        fallbackText: prompt.fallbackText,
        category: 'Software company',
      },
    );
    expect(badVenueReply).toBe(prompt.fallbackText);

    const badAreaReply = sanitizeGeneratedReviewReply(
      'Thank you Deepak! Glad we could serve you across the Downtown and North Side areas.',
      {
        deliveryModel: prompt.deliveryModel,
        fallbackText: prompt.fallbackText,
        category: 'Software company',
      },
    );
    expect(badAreaReply).toBe(prompt.fallbackText);
  });

  it('filters seeded Downtown..Suburbs service areas out of getTenantSeoContext & formatSeoKeywordsPromptSection', async () => {
    mockDb.tenant.findUnique.mockResolvedValue({
      id: 'tenant-fieseros',
      name: 'FieserOS',
      city: 'Patna',
      address: 'Patna, near Hero HOnda Show Room, Rukanpura, Patna, Bihar, 800014',
      industry: 'Software company',
      serviceAreasJson: JSON.stringify(['Downtown', 'North Side', 'South Side', 'Kankarbagh']),
      settingsJson: JSON.stringify({
        activeGbpTitle: 'FieserOS',
        activeGbpCategory: 'Software company',
        activeGbpCity: 'Patna',
        googleDiscovery: {
          keywords: [
            { keyword: 'software company in patna', count: 42 },
            { keyword: 'north side software', count: 5 },
          ],
        },
      }),
      brandProfile: {
        businessName: 'FieserOS',
        industry: 'Software company',
        location: 'Patna',
        serviceArea: 'Downtown, North Side, Boring Road',
      },
    });

    const ctx = await getTenantSeoContext('tenant-fieseros');
    expect(ctx?.serviceAreas).toEqual(['Kankarbagh', 'Boring Road']);
    expect(ctx?.priorityKeywords).toEqual(['software company in patna', 'custom software development patna']);

    const section = formatSeoKeywordsPromptSection(ctx);
    expect(section).toContain('software company in patna');
    expect(section).toContain('Kankarbagh, Boring Road');
    expect(section).not.toMatch(/Downtown|North Side|South Side/i);
  });

  it('ignores stale Community centre BI/BrandProfile and dummy area boilerplate in getBrandContext', async () => {
    const staleBi = {
      businessName: { value: 'FieserOS', confidence: 'VERIFIED', source: 'database_records' },
      industry: { value: 'Community centre', confidence: 'VERIFIED', source: 'google_business_profile' },
      businessCategory: { value: 'Community centre', confidence: 'VERIFIED', source: 'google_business_profile' },
      businessSubcategory: { value: 'Event Venue', confidence: 'INFERRED', source: 'ai_inference' },
      businessType: { value: 'Physical Location', confidence: 'VERIFIED', source: 'database_records' },
      description: {
        value: 'Locally rooted community hub offering versatile spaces across Rukanpura.',
        confidence: 'VERIFIED',
        source: 'ai_inference',
      },
      verifiedServices: [],
      inferredServices: [],
      unknownAttributes: [],
      products: [],
      targetAudience: { value: ['Event organizers'], confidence: 'INFERRED', source: 'customer_reviews' },
      businessModel: { value: 'Venue rentals', confidence: 'INFERRED', source: 'ai_inference' },
      location: { value: { city: 'Patna' }, confidence: 'VERIFIED', source: 'database_records' },
      marketingContentPillars: ['Community Events'],
      negativeBoundaries: ['IT Strategy & Consulting'],
      brandTone: { value: 'Welcoming', confidence: 'INFERRED', source: 'database_records' },
      usps: [],
      confidenceScore: 70,
      sourcesUsed: ['ai_inference'],
      analyzedAt: new Date().toISOString(),
      version: 1,
    };

    const refreshedBiJson = JSON.stringify({
      business_name: 'FieserOS',
      industry: 'Technology',
      business_category: 'Software company',
      business_subcategory: 'Custom Software & AI Automation',
      business_type: 'Technology',
      description: 'FieserOS builds custom software, cloud systems, and AI automation in Patna.',
      verified_services: [{ name: 'Custom Web Application Development', source: 'database_records', evidence: 'Listed' }],
      inferred_services: ['Cloud Consulting'],
      target_audience: ['Businesses in Patna'],
      marketing_content_pillars: ['Custom Software Solutions'],
      negative_boundaries: ['Hospitality venues or offline retail'],
      brand_tone: 'Professional & innovative',
      usps: ['Dedicated engineering team'],
      confidence_score: 92,
    });

    mockCallAI.mockResolvedValueOnce({ content: refreshedBiJson });

    const tenantRecord = {
      id: 'tenant-fieseros',
      name: 'FieserOS',
      city: 'Patna',
      address: 'Patna, Bihar',
      industry: 'Software company',
      serviceAreasJson: JSON.stringify(['Downtown', 'North Side', 'South Side']),
      settingsJson: JSON.stringify({
        activeGbpTitle: 'FieserOS',
        activeGbpCategory: 'Software company',
        activeGbpCity: 'Patna',
        seoServices: [
          { name: 'Custom Web Application Development', description: 'Tailored web systems in Patna.' },
        ],
        businessIntelligence: staleBi,
      }),
      services: [
        { slug: 'custom-web', name: 'Custom Web Application Development', description: 'Web apps', longDescription: null },
      ],
      socialAccounts: [],
      brandProfile: {
        id: 'bp-1',
        tenantId: 'tenant-fieseros',
        businessName: 'FieserOS',
        industry: 'Community centre',
        location: 'Patna',
        serviceArea: 'Downtown, North Side, South Side',
        website: null,
        targetCustomer: null,
        customerPainPoints: null,
        tone: null,
        voiceDescription: null,
        services: '[]',
        products: '[]',
        usps: null,
        currentOffers: null,
        forbiddenPhrases: '[]',
        defaultCta: null,
        competitors: '[]',
      },
    };

    mockDb.tenant.findUnique.mockResolvedValue(tenantRecord);
    mockDb.brandProfile.findUnique.mockResolvedValue(tenantRecord.brandProfile);
    mockDb.review.findMany.mockResolvedValue([]);

    const ctx = await getBrandContext('tenant-fieseros');
    expect(ctx).toContain('Software company business in Patna');
    expect(ctx).not.toContain('Community centre');
    expect(ctx).not.toContain('versatile spaces');
    expect(ctx).not.toContain('Downtown');
    expect(ctx).not.toContain('North Side');
  });

  it('routes POST /api/reviews/draft, POST /api/reviews/auto-reply, and legacy /api/social/ai-caption review prompts through the unified generator', async () => {
    const fieserosTenant = {
      id: 'tenant-fieseros',
      name: 'FieserOS',
      phone: '+918505945123',
      email: 'deepakchandra076@gmail.com',
      city: 'Patna',
      address: 'Patna, near Hero HOnda Show Room, Rukanpura, Patna, Bihar, 800014',
      industry: 'Software company',
      serviceAreasJson: JSON.stringify(['Downtown', 'North Side']),
      settingsJson: JSON.stringify({
        activeGbpTitle: 'FieserOS',
        activeGbpCategory: 'Software company',
        activeGbpCity: 'Patna',
      }),
      brandProfile: {
        businessName: 'FieserOS',
        industry: 'Community centre', // Stale BrandProfile must NOT override live Software company
        location: 'Patna',
        serviceArea: 'Downtown, North Side',
        services: '[]',
      },
    };

    mockDb.tenant.findUnique.mockResolvedValue(fieserosTenant);
    mockDb.review.findFirst.mockResolvedValue({
      id: 'rev-1',
      authorName: 'Rishi Chandra',
      rating: 5,
      comment: 'Good service',
    });
    mockCallAI.mockResolvedValue({
      content:
        'Thank you, Rishi Chandra, for your 5-star review of FieserOS in Patna! We appreciate your kind words about our software development services and look forward to supporting your upcoming tech projects.',
    });

    // 1. Direct Draft endpoint (used by Mobile & Web)
    const draftReq = new NextRequest('https://bgos.site/api/reviews/draft', {
      method: 'POST',
      body: JSON.stringify({ reviewId: 'rev-1' }),
    });
    const draftRes = await generateDraftPost(draftReq);
    expect(draftRes.status).toBe(200);
    const draftJson = await draftRes.json();
    expect(draftJson.category).toBe('Software company');
    expect(draftJson.resolvedCity).toBe('Patna');
    expect(draftJson.replyText).toContain('Rishi Chandra');
    expect(draftJson.replyText).not.toMatch(/versatile spaces|Rukanpura|Downtown|North Side/i);

    // Confirm prompt sent to callAI contained Software company + Patna, NOT Community centre
    const sentPrompt = mockCallAI.mock.calls[0][0].messages.map((m: any) => m.content).join('\n');
    expect(sentPrompt).toContain('Software company');
    expect(sentPrompt).toContain('Custom Web Application Development');
    expect(sentPrompt).not.toContain('Community centre');

    // 2. Legacy /api/social/ai-caption review prompt delegation (old mobile binary safety)
    mockCallAI.mockClear();
    mockCallAI.mockResolvedValue({
      content:
        'Thank you so much, Rishi Chandra, for rating FieserOS 5 stars! We are glad you liked our software solutions in Patna and look forward to collaborating again.',
    });
    const legacyCaptionReq = new NextRequest('https://bgos.site/api/social/ai-caption', {
      method: 'POST',
      body: JSON.stringify({
        topic:
          'Write an enthusiastic, grateful Google review reply (2-3 sentences) to customer Rishi Chandra for their 5★ review: "Good service".',
        platforms: ['googlebusiness'],
        tone: 'Warm, enthusiastic',
      }),
    });
    const legacyCaptionRes = await aiCaptionPost(legacyCaptionReq);
    expect(legacyCaptionRes.status).toBe(200);
    const legacyCaptionJson = await legacyCaptionRes.json();
    expect(legacyCaptionJson.caption).toContain('software solutions in Patna');
    expect(mockCallAI).toHaveBeenCalledTimes(1);
    const delegatedSysPrompt = mockCallAI.mock.calls[0][0].messages[0].content;
    expect(delegatedSysPrompt).toContain('Software company');

    // 3. Auto-reply endpoint
    mockCallAI.mockClear();
    mockReplyGoogle.mockResolvedValue({ reviewReplyState: 'APPROVED' });
    mockDb.review.findMany.mockResolvedValue([
      {
        id: 'rev-2',
        authorName: 'Deepak Chandra',
        rating: 5,
        comment: 'superb...',
        responseJson: '{}',
        googleReviewId: 'accounts/1/locations/2/reviews/r2',
      },
    ]);
    mockCallAI.mockResolvedValue({
      content:
        'Thank you, Deepak Chandra, for the 5-star review of FieserOS in Patna! Our software development team is thrilled to support your business.',
    });
    const autoReq = new NextRequest('https://bgos.site/api/reviews/auto-reply', {
      method: 'POST',
      body: JSON.stringify({ minRating: 4 }),
    });
    const autoRes = await autoReplyPost(autoReq);
    expect(autoRes.status).toBe(200);
    const autoJson = await autoRes.json();
    expect(autoJson.publishedCount).toBe(1);
    expect(autoJson.reviews[0].replyText).toContain('Patna');
  });

  it('rejects invalid ratings with 400, performs 1 corrective retry on invalid AI output, and fails/skips safely without leaking private email', async () => {
    const fieserosTenant = {
      id: 'tenant-fieseros',
      name: 'FieserOS',
      phone: '+918505945123',
      email: 'private-founder@gmail.com',
      city: 'Patna',
      address: 'Patna, Bihar',
      industry: 'Software company',
      settingsJson: JSON.stringify({
        activeGbpTitle: 'FieserOS',
        activeGbpCategory: 'Software company',
        activeGbpCity: 'Patna',
        replySettings: {
          publicEmail: 'support@fieseros.com',
        },
      }),
      brandProfile: {
        businessName: 'FieserOS',
        industry: 'Software company',
        location: 'Patna',
        services: '["Custom Web Application Development"]',
        products: '["FieserOS Platform"]',
        tone: 'Warm and concise',
        forbiddenPhrases: '["game changer"]',
      },
    };
    mockDb.tenant.findUnique.mockResolvedValue(fieserosTenant);

    // 1. Invalid rating 0 -> HTTP 400 without calling AI
    const badRatingReq = new NextRequest('https://bgos.site/api/reviews/draft', {
      method: 'POST',
      body: JSON.stringify({ authorName: 'Amit', rating: 0, comment: 'Test' }),
    });
    const badRatingRes = await generateDraftPost(badRatingReq);
    expect(badRatingRes.status).toBe(400);
    expect(mockCallAI).not.toHaveBeenCalled();

    // 2. Attempt 1 leaks URL -> triggers corrective retry -> Attempt 2 succeeds
    mockCallAI
      .mockResolvedValueOnce({
        content: 'Sorry Amit, check https://spam.example.org or call +91 99999 88888.',
      })
      .mockResolvedValueOnce({
        content:
          'Sorry your setup hit a snag, Amit. Please reach out at support@fieseros.com so we can look into what happened.',
      });

    const retryReq = new NextRequest('https://bgos.site/api/reviews/draft', {
      method: 'POST',
      body: JSON.stringify({ authorName: 'Amit', rating: 1, comment: 'Setup issue' }),
    });
    const retryRes = await generateDraftPost(retryReq);
    expect(retryRes.status).toBe(200);
    const retryJson = await retryRes.json();
    expect(mockCallAI).toHaveBeenCalledTimes(2);
    expect(retryJson.replyText).toContain('support@fieseros.com');
    expect(retryJson.keywords).toEqual([]); // No SEO keyword tags on critical reviews

    const attempt1Prompt = mockCallAI.mock.calls[0][0].messages.map((m: any) => m.content).join('\n');
    expect(attempt1Prompt).not.toContain('private-founder@gmail.com');
    expect(attempt1Prompt).toContain('FieserOS Platform');

    const retryMessages = mockCallAI.mock.calls[1][0].messages.map((m: any) => m.content).join('\n');
    expect(retryMessages).toContain('CORRECTIVE RETRY:');

    // 3. Repeated invalid AI outputs -> /api/reviews/draft returns 502 (no generic template fallback)
    mockCallAI.mockReset();
    mockCallAI.mockResolvedValue({ content: 'Visit https://bad-link.com right now!' });

    const failReq = new NextRequest('https://bgos.site/api/reviews/draft', {
      method: 'POST',
      body: JSON.stringify({ authorName: 'Ravi', rating: 5, comment: 'Great software!' }),
    });
    const failRes = await generateDraftPost(failReq);
    expect(failRes.status).toBe(502);

    // 4. Auto-reply skips publishing when AI stays invalid instead of posting generic copy
    mockDb.review.findMany.mockResolvedValue([
      {
        id: 'rev-fail',
        authorName: 'Sita',
        rating: 5,
        comment: 'Smooth onboarding',
        responseJson: '{}',
        googleReviewId: 'accounts/1/locations/2/reviews/rfail',
      },
    ]);
    const autoSkipReq = new NextRequest('https://bgos.site/api/reviews/auto-reply', {
      method: 'POST',
      body: JSON.stringify({ minRating: 4 }),
    });
    const autoSkipRes = await autoReplyPost(autoSkipReq);
    expect(autoSkipRes.status).toBe(200);
    const autoSkipJson = await autoSkipRes.json();
    expect(autoSkipJson.processedCount).toBe(0);
    expect(autoSkipJson.publishedCount).toBe(0);
    expect(mockReplyGoogle).not.toHaveBeenCalled();
  });
});
