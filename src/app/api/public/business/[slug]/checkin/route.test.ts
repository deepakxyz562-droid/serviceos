import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { signRewardsQrToken } from '@/lib/bgos-loyalty';

const {
  mockTenantFindFirst,
  mockCustomerFindFirst,
  mockCustomerFindMany,
  mockCustomerCreate,
  mockCustomerUpdate,
  mockLoyaltyFindFirst,
  mockLoyaltyCreate,
  mockLoyaltyUpdate,
  mockCouponCreate,
  mockLeadFindFirst,
  mockLeadCreate,
  mockLeadUpdate,
  mockSendWhatsAppMessage,
  mockRecordPageEvent,
} = vi.hoisted(() => ({
  mockTenantFindFirst: vi.fn(),
  mockCustomerFindFirst: vi.fn(),
  mockCustomerFindMany: vi.fn(),
  mockCustomerCreate: vi.fn(),
  mockCustomerUpdate: vi.fn(),
  mockLoyaltyFindFirst: vi.fn(),
  mockLoyaltyCreate: vi.fn(),
  mockLoyaltyUpdate: vi.fn(),
  mockCouponCreate: vi.fn(),
  mockLeadFindFirst: vi.fn(),
  mockLeadCreate: vi.fn(),
  mockLeadUpdate: vi.fn(),
  mockSendWhatsAppMessage: vi.fn(),
  mockRecordPageEvent: vi.fn(),
}));

vi.mock('@/lib/db', () => ({
  db: {
    tenant: { findFirst: mockTenantFindFirst },
    customer: {
      findFirst: mockCustomerFindFirst,
      findMany: mockCustomerFindMany,
      create: mockCustomerCreate,
      update: mockCustomerUpdate,
    },
    loyaltyPoint: {
      findFirst: mockLoyaltyFindFirst,
      create: mockLoyaltyCreate,
      update: mockLoyaltyUpdate,
    },
    coupon: { create: mockCouponCreate },
    lead: {
      findFirst: mockLeadFindFirst,
      create: mockLeadCreate,
      update: mockLeadUpdate,
    },
  },
}));

vi.mock('@/lib/whatsapp-send', () => ({
  sendWhatsAppMessage: mockSendWhatsAppMessage,
}));

vi.mock('@/lib/bgos-page-analytics', () => ({
  recordBgosPublicPageEvent: mockRecordPageEvent,
}));

vi.mock('@/lib/bgos-entitlement', () => ({
  evaluateBgosEntitlement: () => ({ trialExpired: false }),
}));

import { GET, POST } from './route';

describe('Counter QR Digital Stamp Card API', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSendWhatsAppMessage.mockResolvedValue({ success: true });
    mockRecordPageEvent.mockResolvedValue(undefined);
    mockCouponCreate.mockResolvedValue({ id: 'cpn_1' });
    mockLeadFindFirst.mockResolvedValue(null);
    mockLeadCreate.mockResolvedValue({ id: 'lead_1' });
    mockLeadUpdate.mockResolvedValue({ id: 'lead_1' });
    mockCustomerFindMany.mockResolvedValue([]);

    mockTenantFindFirst.mockResolvedValue({
      id: 'ten_cafe',
      name: 'Brew & Bean',
      slug: 'brew-bean',
      publicSlug: 'brew-bean',
      settingsJson: JSON.stringify({
        bookingPageConfig: {
          loyaltyConfig: {
            enabled: true,
            stampsRequired: 5,
            reviewPromptMinVisits: 3,
            rewardTitle: 'Free Artisan Coffee',
            rewardCodePrefix: 'BREW',
            cooldownHours: 0,
          },
        },
      }),
    });
  });

  it('GET returns stamp card balance cleanly without requiring a qrToken', async () => {
    mockCustomerFindFirst.mockResolvedValue({
      id: 'cust_1',
      name: 'Anita',
      phone: '9876543210',
    });
    mockLoyaltyFindFirst.mockResolvedValue({
      id: 'lp_1',
      points: 2,
      totalEarned: 2,
      metadataJson: JSON.stringify({
        visitCount: 2,
        lastCheckinAt: '2026-12-20T10:00:00.000Z',
        activeCoupons: [],
      }),
    });

    const req = new NextRequest(
      'http://localhost/api/public/business/brew-bean/checkin?phone=9876543210',
    );
    const res = await GET(req, { params: Promise.resolve({ slug: 'brew-bean' }) });
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.found).toBe(true);
    expect(body.stamps).toBe(2);
    expect(body.visitCount).toBe(2);
    expect(body.reviewPromptMinVisits).toBe(3);
  });

  it('POST nudges Google review starting on the 3rd visit and unlocks reward on the 5th stamp', async () => {
    const token = signRewardsQrToken('ten_cafe');
    mockCustomerFindFirst.mockResolvedValue({
      id: 'cust_1',
      name: 'Anita',
      phone: '9876543210',
    });

    // Visit #3 -> shouldPromptReview = true, WA receipt includes review link
    mockLoyaltyFindFirst.mockResolvedValueOnce({
      id: 'lp_1',
      points: 2,
      totalEarned: 2,
      metadataJson: JSON.stringify({ visitCount: 2, activeCoupons: [] }),
    });

    const reqVisit3 = new NextRequest('http://localhost/api/public/business/brew-bean/checkin', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: '9876543210', name: 'Anita', qrToken: token }),
    });
    const res3 = await POST(reqVisit3, { params: Promise.resolve({ slug: 'brew-bean' }) });
    const body3 = await res3.json();

    expect(res3.status).toBe(200);
    expect(body3.visitCount).toBe(3);
    expect(body3.stamps).toBe(3);
    expect(body3.shouldPromptReview).toBe(true);
    expect(body3.justUnlockedCoupon).toBeNull();
    expect(mockSendWhatsAppMessage).toHaveBeenCalledWith(
      'ten_cafe',
      '9876543210',
      expect.stringContaining('/r/brew-bean'),
    );

    // Visit #5 -> 5th stamp unlocks reward coupon & resets stamps to 0
    mockLoyaltyFindFirst.mockResolvedValueOnce({
      id: 'lp_1',
      points: 4,
      totalEarned: 4,
      metadataJson: JSON.stringify({ visitCount: 4, activeCoupons: [] }),
    });

    const reqVisit5 = new NextRequest('http://localhost/api/public/business/brew-bean/checkin', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: '9876543210', name: 'Anita', qrToken: token }),
    });
    const res5 = await POST(reqVisit5, { params: Promise.resolve({ slug: 'brew-bean' }) });
    const body5 = await res5.json();

    expect(res5.status).toBe(200);
    expect(body5.visitCount).toBe(5);
    expect(body5.stamps).toBe(0);
    expect(body5.justUnlockedCoupon).toBeTruthy();
    expect(body5.justUnlockedCoupon.code).toMatch(/^BREW-/);
  });
});
