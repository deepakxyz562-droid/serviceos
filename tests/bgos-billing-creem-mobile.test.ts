import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const mocks = vi.hoisted(() => ({
  getAuthUser: vi.fn(),
  getProductAppUrl: vi.fn(() => 'https://bgos.site'),
  resolveProductAccess: vi.fn(),
  getTenantBgosEntitlement: vi.fn(),
  isCreemConfigured: vi.fn(),
  createCreemCheckoutSession: vi.fn(),
  getBgosLaunchOffer: vi.fn(),
  isTenantEligibleForIntroOffer: vi.fn(),
  leadUsage: vi.fn(),
  contactCount: vi.fn(),
  formCount: vi.fn(),
}));

vi.mock('@/lib/auth', () => ({
  getAuthUser: mocks.getAuthUser,
  getProductAppUrl: mocks.getProductAppUrl,
}));

vi.mock('@/lib/product-access', () => ({
  resolveProductAccess: mocks.resolveProductAccess,
  activateProductWorkspace: vi.fn(),
  ProductAccessError: class ProductAccessError extends Error {
    status = 403;
  },
}));

vi.mock('@/lib/bgos-entitlement', () => ({
  activateBgosSubscription: vi.fn(),
  getTenantBgosEntitlement: mocks.getTenantBgosEntitlement,
}));

vi.mock('@/lib/creem', () => ({
  isCreemConfigured: mocks.isCreemConfigured,
  createCreemCheckoutSession: mocks.createCreemCheckoutSession,
}));

vi.mock('@/lib/bgos-launch-offer', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/bgos-launch-offer')>();
  return {
    ...actual,
    getBgosLaunchOffer: mocks.getBgosLaunchOffer,
    isTenantEligibleForIntroOffer: mocks.isTenantEligibleForIntroOffer,
  };
});

vi.mock('@/lib/bgos-usage', () => ({
  leadUsage: mocks.leadUsage,
}));

vi.mock('@/lib/bgos-plan-access', () => ({
  evaluateRepeatCampaignsAccess: vi.fn(() => ({ allowed: false })),
}));

vi.mock('@/lib/razorpay-subscriptions', () => ({
  createRazorpaySubscription: vi.fn(),
  cancelRazorpaySubscription: vi.fn(),
}));

vi.mock('@/lib/billing-events', () => ({
  logBillingEvent: vi.fn(),
}));

vi.mock('@/lib/db', () => ({
  db: {
    contact: { count: mocks.contactCount },
    form: { count: mocks.formCount },
    user: { findUnique: vi.fn(), update: vi.fn() },
  },
}));

import { GET as getBgosBilling, POST as postBgosBilling } from '@/app/api/bgos/billing/route';
import { DEFAULT_BGOS_LAUNCH_OFFER, resolveBgosLaunchOffer } from '@/lib/bgos-launch-offer';

describe('Mobile /api/bgos/billing integration with Creem $16/$160 Starter plan', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getAuthUser.mockResolvedValue({
      id: 'user_us_1',
      tenantId: 'tenant_us_1',
      email: 'owner@austindental.com',
      role: 'owner',
    });
    mocks.resolveProductAccess.mockResolvedValue({
      tenant: {
        id: 'tenant_us_1',
        name: 'Austin Dental Studio',
        country: null,
        phone: '+15125550148',
        settingsJson: null,
      },
      workspace: { workspaceId: 'ws_us_1' },
      membership: { role: 'owner' },
      subscription: {
        plan: 'starter',
        status: 'trial',
        trialEndsAt: null,
        currentPeriodEnd: null,
        billingSource: 'bgos',
        provider: null,
        providerSubscriptionId: null,
      },
    });
    mocks.getTenantBgosEntitlement.mockResolvedValue({
      entitlement: {
        entitled: false,
        isTrial: false,
        isPaid: false,
        trialExpired: true,
        trialDaysLeft: 0,
        status: 'expired',
        plan: 'starter',
      },
      subscription: null,
      productSubscription: null,
    });
    mocks.isCreemConfigured.mockResolvedValue(true);
    mocks.getBgosLaunchOffer.mockResolvedValue(resolveBgosLaunchOffer(DEFAULT_BGOS_LAUNCH_OFFER));
    mocks.isTenantEligibleForIntroOffer.mockResolvedValue(true);
    mocks.leadUsage.mockResolvedValue(0);
    mocks.contactCount.mockResolvedValue(5);
    mocks.formCount.mockResolvedValue(1);
    mocks.createCreemCheckoutSession.mockResolvedValue({
      checkoutUrl: 'https://www.creem.io/checkout/prod_2tgKEgh6L06ZoW3qjI3VQn/ch_test',
      sessionId: 'ch_test',
    });
  });

  it('returns international USD pricing ($16/mo, $160/yr Starter) and Creem gateway enabled for mobile US device', async () => {
    const req = new NextRequest('https://bgos.site/api/bgos/billing', {
      headers: {
        'X-Device-Country': 'US',
        'X-Device-Timezone': 'America/New_York',
      },
    });
    const res = await getBgosBilling(req);
    expect(res.status).toBe(200);
    const json = await res.json();

    expect(json.defaultRegion).toBe('international');
    expect(json.currency).toBe('USD');
    expect(json.startingPriceLabel).toBe('$16/mo');
    expect(json.gateways.creem).toBe(true);

    const starter = json.plans.find((p: { code: string }) => p.code === 'starter');
    expect(starter).toEqual(
      expect.objectContaining({
        priceUsd: 16,
        regularPriceUsd: 16,
        yearlyPriceUsd: 160,
        price: 16,
        currency: 'USD',
      }),
    );
  });

  it('routes mobile POST /api/bgos/billing checkout for starter monthly and yearly through Creem', async () => {
    for (const billingCycle of ['monthly', 'yearly'] as const) {
      const req = new NextRequest('https://bgos.site/api/bgos/billing', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Device-Country': 'US',
          'X-Device-Timezone': 'America/New_York',
        },
        body: JSON.stringify({ plan: 'starter', billingCycle }),
      });

      const res = await postBgosBilling(req);
      expect(res.status).toBe(200);
      const json = await res.json();

      expect(json.gateway).toBe('creem');
      expect(json.url).toContain('creem.io/checkout');
      expect(mocks.createCreemCheckoutSession).toHaveBeenCalledWith(
        expect.objectContaining({
          planCode: 'bgos_starter',
          billingCycle,
          tenantId: 'tenant_us_1',
          userEmail: 'owner@austindental.com',
        }),
      );
    }
  });
});
