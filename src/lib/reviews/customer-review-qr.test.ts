import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const { mockDb, mockPrepareGoogleAccount, mockCallAI, mockLogActivity } = vi.hoisted(() => ({
  mockDb: {
    tenant: {
      findFirst: vi.fn(),
      findMany: vi.fn(),
    },
    service: {
      findMany: vi.fn(),
    },
    review: {
      findMany: vi.fn(),
    },
  },
  mockPrepareGoogleAccount: vi.fn(),
  mockCallAI: vi.fn(),
  mockLogActivity: vi.fn(),
}));

vi.mock('@/lib/db', () => ({ db: mockDb }));
vi.mock('@/lib/social/google-account-helper', () => ({
  prepareGoogleAccount: mockPrepareGoogleAccount,
}));
vi.mock('@/lib/ai-client', () => ({
  callAI: mockCallAI,
}));
vi.mock('@/lib/activity-log', () => ({
  logActivity: mockLogActivity,
}));

import {
  BGOS_RESERVED_SLUGS,
  extractBgosShortPathSlug,
} from '../../../shared/bgos-public-routes';
import {
  generateCustomerPositiveReview,
  resolveCustomerReviewContext,
} from '@/lib/reviews/generate-customer-review';
import { POST as aiWritePost } from '@/app/api/reviews/ai-write/route';

describe('Zero-Question AI 5★ Review QR Flow', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('reserves "r" in BGOS_RESERVED_SLUGS so bgos.site/r/[code] is never rewritten to /b/r/[code]', () => {
    expect(BGOS_RESERVED_SLUGS.has('r')).toBe(true);
    expect(extractBgosShortPathSlug('/r/acme-salon')).toBeNull();
    expect(extractBgosShortPathSlug('/acme-salon')).toEqual({
      slug: 'acme-salon',
      subPath: '',
    });
  });

  it('resolves tenant Google review context defaulting to ai mode', async () => {
    mockDb.tenant.findFirst.mockResolvedValue({
      id: 'ten_1',
      name: 'Glow Wellness Spa',
      slug: 'glow-spa',
      industry: 'Spa & Wellness',
      address: 'Connaught Place, New Delhi',
      googlePlaceId: 'ChIJ_GLOW_123',
      googleBusinessProfileUrl: null,
      logo: 'https://bgos.site/logo.png',
      settingsJson: JSON.stringify({
        bookingPageConfig: { publicSlug: 'glow-spa', businessName: 'Glow Wellness Spa' },
      }),
      brandProfile: { businessName: 'Glow Wellness Spa', industry: 'Spa & Wellness' },
    });
    mockPrepareGoogleAccount.mockResolvedValue({
      metadata: {
        placeId: 'ChIJ_GLOW_123',
        mapsUri: 'https://maps.google.com/?cid=999',
        primaryCategory: 'Day Spa',
      },
    });
    mockDb.service.findMany.mockResolvedValue([
      { name: 'Deep Tissue Massage' },
      { name: 'Facial Glow' },
    ]);
    mockDb.review.findMany.mockResolvedValue([{ rating: 5 }, { rating: 5 }, { rating: 4 }]);

    const ctx = await resolveCustomerReviewContext('glow-spa');
    expect(ctx).not.toBeNull();
    expect(ctx?.qrMode).toBe('ai');
    expect(ctx?.businessName).toBe('Glow Wellness Spa');
    expect(ctx?.services).toEqual(['Deep Tissue Massage', 'Facial Glow']);
    expect(ctx?.reviewDestinationUrl).toBe(
      'https://search.google.com/local/writereview?placeid=ChIJ_GLOW_123',
    );
    expect(ctx?.rating).toBe(4.7);
  });

  it('generates and sanitizes an AI-written positive 5★ review and falls back gracefully if AI fails', async () => {
    const ctx = {
      tenantId: 'ten_1',
      slug: 'glow-spa',
      businessName: 'Glow Wellness Spa',
      logoUrl: null,
      category: 'Day Spa',
      city: 'New Delhi',
      tagline: 'Relax and recharge',
      rating: 4.9,
      totalReviews: 42,
      reviewDestinationUrl: 'https://search.google.com/local/writereview?placeid=ChIJ_GLOW_123',
      mapsDestinationUrl: 'https://maps.google.com/?cid=999',
      qrMode: 'ai' as const,
      services: ['Deep Tissue Massage'],
      highlights: ['Clean rooms', 'Friendly therapists'],
    };

    mockCallAI.mockResolvedValueOnce({
      content: '"Review: Had a relaxing Deep Tissue Massage at Glow Wellness Spa in New Delhi. The staff was super polite and the rooms were spotless — definitely a 5-star experience!"',
    });

    const aiRes = await generateCustomerPositiveReview(ctx, { seed: 's1' });
    expect(aiRes.source).toBe('ai');
    expect(aiRes.reviewText).not.toMatch(/^Review:/i);
    expect(aiRes.reviewText).not.toMatch(/^"/);
    expect(aiRes.reviewText).toContain('Glow Wellness Spa');

    mockCallAI.mockRejectedValueOnce(new Error('AI timeout'));
    const fallbackRes = await generateCustomerPositiveReview(ctx, {
      seed: 's2',
      previousText: aiRes.reviewText,
    });
    expect(fallbackRes.source).toBe('template');
    expect(fallbackRes.reviewText).toContain('Glow Wellness Spa');
    expect(fallbackRes.reviewText).not.toBe(aiRes.reviewText);
  });

  it('POST /api/reviews/ai-write supports rewrite and log_copy actions', async () => {
    mockDb.tenant.findFirst.mockResolvedValue({
      id: 'ten_2',
      name: 'Apex Dental Studio',
      slug: 'apex-dental',
      industry: 'Dentist',
      address: 'Austin, TX',
      googlePlaceId: 'ChIJ_APEX_456',
      googleBusinessProfileUrl: null,
      logo: null,
      settingsJson: '{}',
      brandProfile: null,
    });
    mockPrepareGoogleAccount.mockResolvedValue(null);
    mockDb.service.findMany.mockResolvedValue([{ name: 'Teeth Whitening' }]);
    mockDb.review.findMany.mockResolvedValue([]);
    mockCallAI.mockResolvedValue({
      content: 'Very gentle and caring visit at Apex Dental Studio! Everything was explained clearly and felt painless. Highly recommend them for a 5-star experience.',
    });

    const rewriteReq = new NextRequest('https://bgos.site/api/reviews/ai-write', {
      method: 'POST',
      body: JSON.stringify({
        code: 'apex-dental',
        action: 'rewrite',
        previousText: 'Old draft text',
      }),
    });
    const rewriteRes = await aiWritePost(rewriteReq);
    expect(rewriteRes.status).toBe(200);
    const rewriteJson = await rewriteRes.json();
    expect(rewriteJson.ok).toBe(true);
    expect(rewriteJson.reviewText).toContain('Apex Dental Studio');

    const copyReq = new NextRequest('https://bgos.site/api/reviews/ai-write', {
      method: 'POST',
      body: JSON.stringify({ code: 'apex-dental', action: 'log_copy' }),
    });
    const copyRes = await aiWritePost(copyReq);
    expect(copyRes.status).toBe(200);
    expect(mockLogActivity).toHaveBeenCalledWith(
      expect.objectContaining({
        tenantId: 'ten_2',
        action: 'review_qr_copy',
      }),
    );
  });
});
