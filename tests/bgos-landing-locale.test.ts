import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  BGOS_PLAY_STORE_URL,
  buildBgosPlayStoreTrialUrl,
  getBgosLandingCopy,
  getBgosLandingPlans,
  resolveBgosLandingRegionFromRequest,
  resolveBgosLandingRegionFromRequestAsync,
} from '@/lib/bgos-landing-locale';

describe('BGOS landing internationalization & Google Play trial links', () => {
  it('resolves India vs international region from query overrides, CDN headers, and Accept-Language', () => {
    expect(
      resolveBgosLandingRegionFromRequest({
        searchRegion: 'intl',
        headers: new Headers({ 'x-vercel-ip-country': 'IN' }),
      }),
    ).toBe('international');

    expect(
      resolveBgosLandingRegionFromRequest({
        searchRegion: 'in',
        headers: new Headers({ 'cf-ipcountry': 'US' }),
      }),
    ).toBe('india');

    expect(
      resolveBgosLandingRegionFromRequest({
        headers: new Headers({ 'x-vercel-ip-country': 'US' }),
      }),
    ).toBe('international');

    expect(
      resolveBgosLandingRegionFromRequest({
        headers: new Headers({ 'cf-ipcountry': 'GB' }),
      }),
    ).toBe('international');

    expect(
      resolveBgosLandingRegionFromRequest({
        headers: new Headers({ 'x-vercel-ip-country': 'IN' }),
      }),
    ).toBe('india');

    expect(
      resolveBgosLandingRegionFromRequest({
        headers: new Headers({ 'accept-language': 'en-AU,en;q=0.9' }),
      }),
    ).toBe('international');

    expect(
      resolveBgosLandingRegionFromRequest({
        headers: new Headers({ 'accept-language': 'en-IN,en;q=0.9' }),
      }),
    ).toBe('india');
  });

  it('serves $16 minimum paid USD pricing for international visitors and INR pricing for India', () => {
    const intlMonthly = getBgosLandingPlans('international', false);
    expect(intlMonthly.map((p) => p.price)).toEqual(['$0', '$16', '$29', '$79']);
    expect(JSON.stringify(intlMonthly)).not.toMatch(/₹|UPI|Paytm|PhonePe/i);

    const intlAnnual = getBgosLandingPlans('international', true);
    expect(intlAnnual.map((p) => p.price)).toEqual(['$0', '$13', '$24', '$66']);
    expect(intlAnnual[1]?.note).toContain('$160/yr');

    const indiaMonthly = getBgosLandingPlans('india', false);
    expect(indiaMonthly.map((p) => p.price)).toEqual(['₹0', '₹499', '₹1,499', '₹3,999']);

    const indiaAnnual = getBgosLandingPlans('india', true);
    expect(indiaAnnual.map((p) => p.price)).toEqual(['₹0', '₹399', '₹1,199', '₹3,199']);
  });

  it('localizes copy for international visitors without India-only examples or currency', () => {
    const intlCopy = getBgosLandingCopy('international');
    const serialized = JSON.stringify(intlCopy);
    expect(intlCopy.currency).toBe('USD');
    expect(intlCopy.pricingBadge).toBe('TRANSPARENT USD PRICING');
    expect(serialized).not.toMatch(/₹|INR|Noida|Delhi|Mumbai|Bengaluru|Paytm|PhonePe|Diwali/i);
    expect(serialized).toContain('Austin, TX');
    expect(serialized).toContain('$16/mo');

    const indiaCopy = getBgosLandingCopy('india');
    expect(indiaCopy.currency).toBe('INR');
    expect(indiaCopy.pricingBadge).toBe('TRANSPARENT INR PRICING');
  });

  it('builds Google Play Store trial redirect URLs with install referrer attribution', () => {
    const url = new URL(
      buildBgosPlayStoreTrialUrl({ plan: 'starter', source: 'hero', region: 'international' }),
    );
    expect(`${url.origin}${url.pathname}?id=${url.searchParams.get('id')}`).toBe(BGOS_PLAY_STORE_URL);
    const referrer = new URLSearchParams(url.searchParams.get('referrer') || '');
    expect(referrer.get('utm_source')).toBe('bgos_web');
    expect(referrer.get('utm_medium')).toBe('hero');
    expect(referrer.get('plan')).toBe('starter');
    expect(referrer.get('region')).toBe('international');
  });

  it('routes BGOS landing and marketing shell trial CTAs directly to Google Play without web signup modal', () => {
    const landingSource = fs.readFileSync(
      path.resolve(process.cwd(), 'apps/bgos/app/landing.tsx'),
      'utf8',
    );
    expect(landingSource).not.toContain('openTrial(');
    expect(landingSource).not.toContain('auth=signup');
    expect(landingSource).toContain('buildBgosPlayStoreTrialUrl');

    const shellSource = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/bgos/bgos-marketing-shell.tsx'),
      'utf8',
    );
    expect(shellSource).toContain('buildBgosPlayStoreTrialUrl');
    expect(shellSource).not.toMatch(/href="\/\?auth=login"[^>]*>\s*Start Free Trial/);
  });

  it('keeps Creem BGOS Starter international pricing aligned at $16/mo ($160/yr)', async () => {
    const { BGOS_CREEM_PLANS } = await import('@/lib/creem');
    expect(BGOS_CREEM_PLANS.bgos_starter).toEqual(
      expect.objectContaining({
        monthlyPrice: 16,
        yearlyPrice: 160,
        currency: 'USD',
      }),
    );
    expect(BGOS_CREEM_PLANS.bgos_growth?.monthlyPrice).toBe(29);
    expect(BGOS_CREEM_PLANS.bgos_business?.monthlyPrice).toBe(79);
  });

  it('auto-selects region by location with no manual India/Global switcher tabs or localStorage override', async () => {
    const landingSource = fs.readFileSync(
      path.resolve(process.cwd(), 'apps/bgos/app/landing.tsx'),
      'utf8',
    );
    const pricingClientSource = fs.readFileSync(
      path.resolve(process.cwd(), 'src/app/bgos-site/pricing/pricing-client.tsx'),
      'utf8',
    );
    for (const src of [landingSource, pricingClientSource]) {
      expect(src).not.toContain('India (₹)');
      expect(src).not.toContain('Global ($)');
      expect(src).not.toContain('selectRegion(');
      expect(src).not.toContain('BGOS_REGION_STORAGE_KEY');
    }

    await expect(
      resolveBgosLandingRegionFromRequestAsync({
        headers: new Headers({ 'x-vercel-ip-country': 'US' }),
      }),
    ).resolves.toEqual({ region: 'international', resolvedFromGeo: true });

    await expect(
      resolveBgosLandingRegionFromRequestAsync({
        headers: new Headers({ 'cf-ipcountry': 'IN' }),
      }),
    ).resolves.toEqual({ region: 'india', resolvedFromGeo: true });
  });
});
