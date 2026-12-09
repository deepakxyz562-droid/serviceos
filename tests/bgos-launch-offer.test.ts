import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  revenueToggleFindUnique: vi.fn(),
  revenueToggleUpsert: vi.fn(),
  billingEventFindFirst: vi.fn(),
  billingEventCreate: vi.fn(),
  subscriptionFindFirst: vi.fn(),
  subscriptionUpdate: vi.fn(),
  subscriptionCreate: vi.fn(),
  tenantUpdate: vi.fn(),
  productWorkspaceFindMany: vi.fn(),
  productSubscriptionFindUnique: vi.fn(),
  productSubscriptionUpdate: vi.fn(),
  productSubscriptionCreate: vi.fn(),
}));

vi.mock('@/lib/db', () => ({
  db: {
    revenueFeatureToggle: {
      findUnique: mocks.revenueToggleFindUnique,
      upsert: mocks.revenueToggleUpsert,
    },
    billingEvent: {
      findFirst: mocks.billingEventFindFirst,
      create: mocks.billingEventCreate,
    },
    subscription: {
      findFirst: mocks.subscriptionFindFirst,
      update: mocks.subscriptionUpdate,
      create: mocks.subscriptionCreate,
    },
    tenant: {
      update: mocks.tenantUpdate,
    },
    productWorkspace: {
      findMany: mocks.productWorkspaceFindMany,
    },
    productSubscription: {
      findUnique: mocks.productSubscriptionFindUnique,
      update: mocks.productSubscriptionUpdate,
      create: mocks.productSubscriptionCreate,
    },
  },
}));

vi.mock('@/lib/billing-events', () => ({
  logBillingEvent: vi.fn().mockResolvedValue(undefined),
}));

import {
  applyBgosLaunchOfferRegionGate,
  DEFAULT_BGOS_LAUNCH_OFFER,
  getBgosLaunchOffer,
  isTenantEligibleForIntroOffer,
  normalizeBgosLaunchOfferConfig,
  resolveBgosLaunchOffer,
  saveBgosLaunchOffer,
} from '@/lib/bgos-launch-offer';
import { activateBgosSubscription } from '@/lib/bgos-entitlement';

describe('BGOS Anchored Pricing & Launch Offer', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.revenueToggleFindUnique.mockResolvedValue(null);
    mocks.billingEventFindFirst.mockResolvedValue(null);
    mocks.subscriptionFindFirst.mockResolvedValue(null);
    mocks.subscriptionCreate.mockResolvedValue({ id: 'sub_1' });
    mocks.tenantUpdate.mockResolvedValue({});
    mocks.productWorkspaceFindMany.mockResolvedValue([]);
  });

  it('defaults to ₹999 regular price, 7-day trial, ₹333 3-month intro, and ₹499 ongoing', async () => {
    const offer = await getBgosLaunchOffer();
    expect(offer.enabled).toBe(true);
    expect(offer.isActiveNow).toBe(true);
    expect(offer.introActiveNow).toBe(true);
    expect(offer.regularPriceInr).toBe(999);
    expect(offer.trialDays).toBe(7);
    expect(offer.introPriceInr).toBe(333);
    expect(offer.introMonths).toBe(3);
    expect(offer.ongoingPriceInr).toBe(499);
    expect(offer.effectiveStarterMonthlyInr).toBe(499);
    expect(offer.savingsPercentInr).toBeGreaterThan(80);
  });

  it('supports ₹111 for 1 month intro preset and normalizes bounds', () => {
    const normalized = normalizeBgosLaunchOfferConfig({
      regularPriceInr: 999,
      introPriceInr: 111,
      introMonths: 1,
      ongoingPriceInr: 499,
      trialDays: 7,
    });
    const resolved = resolveBgosLaunchOffer(normalized);
    expect(resolved.introLabel).toBe('1st Month Intro Offer');
    expect(resolved.introPriceInr).toBe(111);
    expect(resolved.effectiveStarterMonthlyInr).toBe(499);
    expect(resolved.savingsPercentInr).toBe(89);
  });

  it('reverts Starter to regular ₹999 price when offer is disabled or expired', () => {
    const disabled = resolveBgosLaunchOffer({
      ...DEFAULT_BGOS_LAUNCH_OFFER,
      enabled: false,
    });
    expect(disabled.isActiveNow).toBe(false);
    expect(disabled.introActiveNow).toBe(false);
    expect(disabled.effectiveStarterMonthlyInr).toBe(999);

    const expired = resolveBgosLaunchOffer(
      {
        ...DEFAULT_BGOS_LAUNCH_OFFER,
        enabled: true,
        expiresAt: '2020-01-01T00:00:00.000Z',
      },
      { now: new Date('2026-12-03T00:00:00.000Z') },
    );
    expect(expired.isActiveNow).toBe(false);
    expect(expired.introActiveNow).toBe(false);
    expect(expired.effectiveStarterMonthlyInr).toBe(999);
  });

  it('persists SuperAdmin edits via saveBgosLaunchOffer', async () => {
    mocks.revenueToggleUpsert.mockResolvedValue({
      updatedAt: new Date('2026-12-03T10:00:00.000Z'),
    });

    const saved = await saveBgosLaunchOffer({
      introPriceInr: 111,
      introMonths: 1,
      headline: '7 Days Free + ₹111 1st Month',
    });

    expect(mocks.revenueToggleUpsert).toHaveBeenCalledTimes(1);
    expect(saved.introPriceInr).toBe(111);
    expect(saved.introMonths).toBe(1);
    expect(saved.headline).toBe('7 Days Free + ₹111 1st Month');
  });

  it('checks first-time intro eligibility from prior successful billing captures', async () => {
    mocks.billingEventFindFirst.mockResolvedValueOnce(null);
    expect(await isTenantEligibleForIntroOffer('ten_new')).toBe(true);

    mocks.billingEventFindFirst.mockResolvedValueOnce({ id: 'be_1' });
    expect(await isTenantEligibleForIntroOffer('ten_paid')).toBe(false);
  });

  it('grants multi-month endDate when activateBgosSubscription receives periodMonths for intro offer', async () => {
    const before = new Date();
    const res = await activateBgosSubscription({
      tenantId: 'ten_intro',
      planCode: 'starter',
      provider: 'razorpay',
      billingCycle: 'monthly',
      periodMonths: 3,
      isIntroOffer: true,
      amount: 333,
      currency: 'INR',
      providerOrderId: 'order_intro_1',
      providerPaymentId: 'pay_intro_1',
    });

    const diffDays = (res.endDate.getTime() - before.getTime()) / (24 * 60 * 60 * 1000);
    expect(res.plan).toBe('starter');
    expect(diffDays).toBeGreaterThanOrEqual(88);
    expect(diffDays).toBeLessThanOrEqual(93);
  });

  it('keeps India INR intro offer while gating international USD to $19/mo -> $16/mo without intro offer', () => {
    const resolved = resolveBgosLaunchOffer(DEFAULT_BGOS_LAUNCH_OFFER);
    expect(resolved.regularPriceUsd).toBe(19);
    expect(resolved.ongoingPriceUsd).toBe(16);
    expect(resolved.introOfferUsdEnabled).toBe(false);
    expect(resolved.introUsdActiveNow).toBe(false);
    expect(resolved.savingsPercentUsd).toBe(16);
    expect(resolved.usdHeadline).toContain('$16/mo');

    const indiaOffer = applyBgosLaunchOfferRegionGate({ ...resolved, introEligible: true }, 'india');
    expect(indiaOffer.isActiveNow).toBe(true);
    expect(indiaOffer.introActiveNow).toBe(true);
    expect(indiaOffer.showBanner).toBe(true);
    expect(indiaOffer.showPopupOnHome).toBe(true);
    expect(indiaOffer.introEligible).toBe(true);

    const intlOffer = applyBgosLaunchOfferRegionGate(
      { ...resolved, introEligible: true },
      'international',
    );
    expect(intlOffer.enabled).toBe(true);
    expect(intlOffer.isActiveNow).toBe(true);
    expect(intlOffer.introActiveNow).toBe(false);
    expect(intlOffer.introOfferEnabled).toBe(false);
    expect(intlOffer.introUsdActiveNow).toBe(false);
    expect(intlOffer.introEligible).toBe(false);
    expect(intlOffer.showBanner).toBe(true);
    expect(intlOffer.showPopupOnHome).toBe(true);
    expect(intlOffer.regularPriceUsd).toBe(19);
    expect(intlOffer.ongoingPriceUsd).toBe(16);
    expect(intlOffer.effectiveStarterMonthlyUsd).toBe(16);
  });
});
