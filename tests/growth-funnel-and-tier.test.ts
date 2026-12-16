import { describe, it, expect, vi, beforeEach } from 'vitest';
import { trackFunnelEvent } from '@/lib/analytics/consent';
import { computeProfileTier, isIndexableByTier } from '@/lib/marketplace/profile-tier';

describe('GA4 funnel events & SEO quality tiering', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('trackFunnelEvent dispatches standardized GA4 events when gtag is present', () => {
    const gtagSpy = vi.fn();
    (window as unknown as { gtag?: typeof gtagSpy }).gtag = gtagSpy;

    trackFunnelEvent('business_profile_view', { business_slug: 'grip-electric' });
    trackFunnelEvent('claim_business_click', { tenant_id: 't1', authenticated: false });
    trackFunnelEvent('phone_click', { business_slug: 'grip-electric' });
    trackFunnelEvent('website_click', { business_slug: 'grip-electric' });
    trackFunnelEvent('pricing_page_view', { page: '/pricing' });

    expect(gtagSpy).toHaveBeenCalledWith('event', 'business_profile_view', {
      business_slug: 'grip-electric',
    });
    expect(gtagSpy).toHaveBeenCalledWith('event', 'claim_business_click', {
      tenant_id: 't1',
      authenticated: false,
    });
    expect(gtagSpy).toHaveBeenCalledWith('event', 'phone_click', {
      business_slug: 'grip-electric',
    });
    expect(gtagSpy).toHaveBeenCalledWith('event', 'website_click', {
      business_slug: 'grip-electric',
    });
    expect(gtagSpy).toHaveBeenCalledWith('event', 'pricing_page_view', {
      page: '/pricing',
    });
  });

  it('marks unclaimed 0-review 0-badge short/templated seed listings as Tier C (noindex)', () => {
    const shortUnclaimed = computeProfileTier({
      claimed: false,
      description: 'Established Plumbing business serving Austin.',
      isTemplatedDescription: true,
      serviceCount: 0,
      hasImage: true,
      confirmedBadgeCount: 0,
      reviewCount: 0,
      publicProfileEnabled: true,
    });
    expect(shortUnclaimed).toBe('C');
    expect(isIndexableByTier(shortUnclaimed)).toBe(false);

    const longUnclaimedSeed = computeProfileTier({
      claimed: false,
      description: 'Looking for reliable HVAC services in Dundee? We provide heating, cooling, and ventilation maintenance for homes and businesses across Scotland.',
      isTemplatedDescription: false,
      serviceCount: 0,
      hasImage: true,
      confirmedBadgeCount: 0,
      reviewCount: 0,
      publicProfileEnabled: true,
    });
    expect(longUnclaimedSeed).toBe('C');
    expect(isIndexableByTier(longUnclaimedSeed)).toBe(false);
  });

  it('keeps reviewed, claimed, or genuinely enriched listings indexable (Tier B / Tier A)', () => {
    const reviewedUnclaimed = computeProfileTier({
      claimed: false,
      description: 'Established Plumbing business serving Austin.',
      isTemplatedDescription: true,
      serviceCount: 0,
      hasImage: true,
      confirmedBadgeCount: 0,
      reviewCount: 4,
      publicProfileEnabled: true,
    });
    expect(reviewedUnclaimed).toBe('B');
    expect(isIndexableByTier(reviewedUnclaimed)).toBe(true);

    const claimedListing = computeProfileTier({
      claimed: true,
      description: 'Licensed plumbing and emergency repair across Austin with upfront pricing.',
      isTemplatedDescription: false,
      serviceCount: 0,
      hasImage: true,
      confirmedBadgeCount: 0,
      reviewCount: 0,
      publicProfileEnabled: true,
    });
    expect(claimedListing).toBe('B');
    expect(isIndexableByTier(claimedListing)).toBe(true);

    const richClaimed = computeProfileTier({
      claimed: true,
      description: 'Grip Electric provides 24-hour emergency electrical fault finding for tripping RCDs, tripping breakers and loss of power across Surrey.',
      isTemplatedDescription: false,
      serviceCount: 4,
      hasImage: true,
      confirmedBadgeCount: 1,
      reviewCount: 0,
      publicProfileEnabled: true,
    });
    expect(richClaimed).toBe('A');
    expect(isIndexableByTier(richClaimed)).toBe(true);
  });
});
