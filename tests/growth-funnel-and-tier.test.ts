import { describe, it, expect, vi, beforeEach } from 'vitest';
import { trackFunnelEvent } from '@/lib/analytics/consent';
import { computeProfileTier, isIndexableByTier } from '@/lib/marketplace/profile-tier';
import { getSiteNavigationSchema } from '@/lib/seo/schemas';
import { buildUniqueBusinessMetaDescription } from '@/lib/marketplace/industry-content';
import { buildBgosPagesSitemapEntries } from '@/lib/bgos-sitemap';
import { isTradieIndexableTemplate } from '@/lib/forms/templates/taxonomy/industries';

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

  it('emits SiteNavigationElement schema for primary menu pages', () => {
    const nav = getSiteNavigationSchema();
    expect(nav['@type']).toBe('ItemList');
    expect(nav.itemListElement.length).toBeGreaterThanOrEqual(5);
    expect(nav.itemListElement.every((item) => item['@type'] === 'SiteNavigationElement')).toBe(true);
    expect(nav.itemListElement.map((i) => i.name)).toEqual(
      expect.arrayContaining(['Features', 'Pricing', 'Marketplace', 'AI Receptionist', 'Templates', 'Log In']),
    );
  });

  it('replaces generic boilerplate seoDescription with unique business signals', () => {
    const desc = buildUniqueBusinessMetaDescription({
      name: 'Urban Roofing',
      industry: 'Roofing',
      city: 'Riverside',
      state: 'CA',
      seoDescription:
        'Urban Roofing is a Roofing company in Riverside, CA. Book local professionals for quality workmanship and transparent pricing.',
      rating: 4.9,
      reviewCount: 42,
      phone: '+19515550199',
    });

    expect(desc).not.toContain('quality workmanship and transparent pricing');
    expect(desc).toContain('Urban Roofing');
    expect(desc).toContain('Riverside, CA');
    expect(desc).toContain('4.9/5 (42 reviews)');
    expect(desc).toContain('+19515550199');
  });

  it('includes BGOS features, comparisons, guides, ai-assistants, and developers in bgos sitemap-pages', () => {
    const entries = buildBgosPagesSitemapEntries();
    const urls = entries.map((e) => e.url);
    expect(urls.length).toBeGreaterThanOrEqual(55);
    expect(urls).toEqual(
      expect.arrayContaining([
        'https://bgos.site/ai-assistants',
        'https://bgos.site/developers',
        'https://bgos.site/comparisons',
        'https://bgos.site/guides',
        'https://bgos.site/comparisons/bgos-vs-localo',
        'https://bgos.site/guides/reply-to-1-star-google-review',
        'https://bgos.site/features/bgos-ai-assistant',
        'https://bgos.site/tools/whatsapp-link-generator',
      ]),
    );
  });

  it('keeps tradie templates indexable and marks off-topic template industries non-indexable', () => {
    expect(isTradieIndexableTemplate(['plumbing'])).toBe(true);
    expect(isTradieIndexableTemplate(['hvac', 'home_services'])).toBe(true);
    expect(isTradieIndexableTemplate(['government'])).toBe(false);
    expect(isTradieIndexableTemplate(['human_resources'])).toBe(false);
    expect(isTradieIndexableTemplate([])).toBe(false);
  });
});
