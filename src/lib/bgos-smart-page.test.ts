import { describe, expect, it, vi, beforeEach } from 'vitest';
import {
  filterActiveScheduledLinks,
  normalizeBgosButtonStyle,
  normalizeBgosPageTheme,
  normalizeBgosPageWallpaper,
  normalizeCustomLinks,
  normalizeMediaEmbeds,
  normalizePaymentConfig,
  resolveTenantFallbackUpiId,
  sanitizeCustomLinkUrl,
} from '@/lib/bgos-smart-page';
import { parseSocialProfiles } from '@/lib/bgos-store-catalog';
import {
  buildAppSpecificUpiLinks,
  buildUpiDeepLink,
  detectUpiPlatform,
  parseUpiDeepLink,
} from '@/lib/upi-qr';
import {
  classifyTrafficSource,
  getBgosPageAnalyticsSummary,
  isValidBgosPageEventType,
  recordBgosPublicPageEvent,
} from '@/lib/bgos-page-analytics';
import { resolveBgosPageVisibility } from '@/lib/bgos-business-sanitizers';

const { mockDb } = vi.hoisted(() => ({
  mockDb: {
    analyticsSnapshot: {
      findFirst: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      findMany: vi.fn(),
    },
  },
}));

vi.mock('@/lib/db', () => ({ db: mockDb }));

describe('BGOS Smart Business Page helpers', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('normalizes themes, wallpapers, and button styles with safe fallbacks', () => {
    expect(normalizeBgosPageTheme('link_hub')).toBe('link_hub');
    expect(normalizeBgosPageTheme('bio_card')).toBe('bio_card');
    expect(normalizeBgosPageTheme('dark_luxe')).toBe('dark_luxe');
    expect(normalizeBgosPageTheme('unknown')).toBe('classic');
    expect(normalizeBgosPageWallpaper('lavender_aura')).toBe('lavender_aura');
    expect(normalizeBgosPageWallpaper('invalid')).toBe('default');
    expect(normalizeBgosButtonStyle('pill')).toBe('pill');
    expect(normalizeBgosButtonStyle('weird')).toBe('rounded');
  });

  it('sanitizes custom link URLs and blocks script/data schemes', () => {
    expect(sanitizeCustomLinkUrl('javascript:alert(1)')).toBeNull();
    expect(sanitizeCustomLinkUrl('data:text/html,<script>')).toBeNull();
    expect(sanitizeCustomLinkUrl('wa.me/919876543210')).toBe('https://wa.me/919876543210');
    expect(sanitizeCustomLinkUrl('tel:+919876543210')).toBe('tel:+919876543210');
    expect(sanitizeCustomLinkUrl('https://bgos.site/rahul-salon')).toBe('https://bgos.site/rahul-salon');
  });

  it('filters scheduled links strictly by startAt / endAt and enabled state', () => {
    const normalized = normalizeCustomLinks([
      { id: 'a', title: 'Always On', url: 'https://example.com', order: 2 },
      { id: 'b', title: 'Active Window', url: 'https://example.com/offer', startAt: '2026-12-01', endAt: '2026-12-10', order: 0 },
      { id: 'c', title: 'Future Window', url: 'https://example.com/future', startAt: '2026-12-20', order: 1 },
      { id: 'd', title: 'Disabled Link', url: 'https://example.com/off', enabled: false, order: 3 },
      { id: 'bad', title: 'XSS', url: 'javascript:alert(1)', order: 4 },
    ]);

    expect(normalized.map((l) => l.id)).toEqual(['b', 'c', 'a', 'd']);

    const visible = filterActiveScheduledLinks(normalized, new Date('2026-12-04T10:00:00Z'), 'Asia/Kolkata');
    expect(visible.map((l) => l.id)).toEqual(['b', 'a']);
  });

  it('parses YouTube & Instagram embeds while ignoring invalid links', () => {
    const embeds = normalizeMediaEmbeds([
      { title: 'Walkthrough', url: 'https://youtu.be/dQw4w9WgXcQ' },
      { title: 'Salon Reel', url: 'https://www.instagram.com/reel/C8qL1234567/' },
      { title: 'Invalid', url: 'https://example.com/not-a-video' },
    ]);

    expect(embeds).toHaveLength(2);
    expect(embeds[0].type).toBe('youtube');
    expect(embeds[0].embedUrl).toContain('youtube-nocookie.com/embed/dQw4w9WgXcQ');
    expect(embeds[1].type).toBe('instagram');
  });

  it('normalizes UPI payment config with fallback commerce & payment integration VPAs', () => {
    const cfg = normalizePaymentConfig({ enabled: true, label: 'Advance Booking' }, 'Salon@okhdfcbank');
    expect(cfg.enabled).toBe(true);
    expect(cfg.upiId).toBe('salon@okhdfcbank');
    expect(cfg.label).toBe('Advance Booking');

    // Legacy studio default { enabled: false } with no own UPI/link still enables valid fallback VPA
    const staleDefaultWithFallback = normalizePaymentConfig(
      { enabled: false, label: 'Pay Now / UPI' },
      'shop@okicici',
    );
    expect(staleDefaultWithFallback.enabled).toBe(true);
    expect(staleDefaultWithFallback.upiId).toBe('shop@okicici');

    // Explicit opt-out alongside a VPA stays disabled
    const explicitOptOut = normalizePaymentConfig(
      { enabled: false, upiId: 'shop@okicici' },
      'shop@okicici',
    );
    expect(explicitOptOut.enabled).toBe(false);

    const disabledWithoutTarget = normalizePaymentConfig({ enabled: true }, '');
    expect(disabledWithoutTarget.enabled).toBe(false);

    expect(
      resolveTenantFallbackUpiId(
        { paymentIntegrations: { upi: { upiId: 'Payments@OKAxis' } } },
        null,
      ),
    ).toBe('payments@okaxis');
  });

  it('builds NPCI %20-encoded upi://pay deep links, parses them, and converts payment custom link VPAs', () => {
    const uri = buildUpiDeepLink({
      upiId: 'RahulSalon@okhdfcbank',
      payeeName: 'Rahul Premium Salon',
      amount: 499,
      note: 'Order ORD-102',
    });
    expect(uri).toContain('pn=Rahul%20Premium%20Salon');
    expect(uri).toContain('tn=Order%20ORD-102');
    expect(uri).not.toContain('+');
    expect(uri).toContain('am=499.00');
    expect(uri).toContain('cu=INR');

    expect(parseUpiDeepLink(uri)).toEqual({
      upiId: 'rahulsalon@okhdfcbank',
      payeeName: 'Rahul Premium Salon',
      amount: 499,
      note: 'Order ORD-102',
    });

    const links = normalizeCustomLinks([
      { id: 'pay1', title: 'Pay Booking', url: 'salon@okicici', icon: 'credit_card', order: 0 },
      { id: 'mail1', title: 'Not Payment', url: 'hello@salon.com', icon: 'link', order: 1 },
    ]);
    expect(links).toHaveLength(1);
    expect(links[0].url).toBe('upi://pay?pa=salon%40okicici&cu=INR');

    expect(
      detectUpiPlatform('Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X)', 5),
    ).toBe('ios');
    expect(detectUpiPlatform('Mozilla/5.0 (Linux; Android 14; Pixel 8)', 5)).toBe('android');

    const iosApps = buildAppSpecificUpiLinks(
      { upiId: 'salon@okhdfcbank', payeeName: 'Rahul Salon', amount: 100 },
      'ios',
    );
    expect(iosApps.map((a) => a.href)).toEqual([
      'tez://upi/pay?pa=salon%40okhdfcbank&pn=Rahul%20Salon&am=100.00&cu=INR',
      'phonepe://pay?pa=salon%40okhdfcbank&pn=Rahul%20Salon&am=100.00&cu=INR',
      'paytmmp://pay?pa=salon%40okhdfcbank&pn=Rahul%20Salon&am=100.00&cu=INR',
      'bhim://upi/pay?pa=salon%40okhdfcbank&pn=Rahul%20Salon&am=100.00&cu=INR',
    ]);
    expect(iosApps.some((a) => a.href.startsWith('upi://'))).toBe(false);

    const androidApps = buildAppSpecificUpiLinks(
      { upiId: 'salon@okhdfcbank', payeeName: 'Rahul Salon', amount: 100 },
      'android',
    );
    expect(androidApps[0].href).toContain('package=com.google.android.apps.nbu.paisa.user');
    expect(androidApps[1].href).toContain('package=com.phonepe.app');
    expect(androidApps[2].href).toContain('package=net.one97.paytm');
  });

  it('includes Linktree visibility defaults, extended social profiles, and new link icons', () => {
    const vis = resolveBgosPageVisibility({});
    expect(vis.showCustomLinks).toBe(true);
    expect(vis.showSocialLinks).toBe(true);
    expect(vis.showMediaEmbeds).toBe(true);
    expect(vis.showPayments).toBe(true);
    expect(vis.showVipSignup).toBe(true);

    const socials = parseSocialProfiles(
      JSON.stringify({
        instagram: 'https://instagram.com/festclub',
        threads: 'https://threads.net/@festclub',
        spotify: 'https://open.spotify.com/artist/1',
        pinterest: 'https://pinterest.com/festclub',
      }),
    );
    expect(socials.threads).toBe('https://threads.net/@festclub');
    expect(socials.spotify).toBe('https://open.spotify.com/artist/1');
    expect(socials.pinterest).toBe('https://pinterest.com/festclub');

    const links = normalizeCustomLinks([
      { id: 'ios', title: 'App Store', url: 'https://apps.apple.com/app/fest', icon: 'app_store', order: 0 },
      { id: 'gp', title: 'Google Play', url: 'https://play.google.com/store/apps/details?id=fest', icon: 'play_store', order: 1 },
      { id: 'ag', title: 'AppGallery', url: 'https://appgallery.huawei.com', icon: 'app_gallery', order: 2 },
    ]);
    expect(links.map((l) => l.icon)).toEqual(['app_store', 'play_store', 'app_gallery']);
    expect(isValidBgosPageEventType('vip_signup')).toBe(true);
  });

  it('classifies traffic sources accurately without PII', () => {
    expect(classifyTrafficSource({ srcParam: 'qr' })).toBe('qr');
    expect(classifyTrafficSource({ referer: 'https://l.instagram.com/' })).toBe('instagram');
    expect(classifyTrafficSource({ referer: 'https://www.google.com/maps' })).toBe('google');
    expect(classifyTrafficSource({})).toBe('direct');
    expect(isValidBgosPageEventType('custom_link')).toBe(true);
    expect(isValidBgosPageEventType('drop_table')).toBe(false);
  });

  it('records events and aggregates conversion rate + top links', async () => {
    mockDb.analyticsSnapshot.findFirst.mockResolvedValue(null);
    mockDb.analyticsSnapshot.create.mockResolvedValue({ id: 'snap_1' });

    await recordBgosPublicPageEvent({
      tenantId: 't_1',
      eventType: 'page_view',
      source: 'instagram',
      now: new Date('2026-12-04T00:00:00Z'),
    });

    expect(mockDb.analyticsSnapshot.create).toHaveBeenCalledTimes(2);

    mockDb.analyticsSnapshot.findMany.mockResolvedValue([
      { date: '2026-12-04', metric: 'bgos_pv', value: 100 },
      { date: '2026-12-04', metric: 'bgos_src:instagram', value: 65 },
      { date: '2026-12-04', metric: 'bgos_src:qr', value: 35 },
      { date: '2026-12-04', metric: 'bgos_evt:whatsapp_click', value: 18 },
      { date: '2026-12-04', metric: 'bgos_evt:custom_link', value: 12 },
      { date: '2026-12-04', metric: 'bgos_lnk:lnk_menu', value: 12 },
    ]);

    const summary = await getBgosPageAnalyticsSummary({
      tenantId: 't_1',
      days: 7,
      customLinks: [{ id: 'lnk_menu', title: 'Salon Rate Card', url: 'https://example.com', enabled: true, order: 0 }],
      now: new Date('2026-12-04T00:00:00Z'),
    });

    expect(summary.views).toBe(100);
    expect(summary.totalClicks).toBe(30);
    expect(summary.whatsappClicks).toBe(18);
    expect(summary.conversionRate).toBe(18);
    expect(summary.topLinks[0]).toEqual({
      linkId: 'lnk_menu',
      title: 'Salon Rate Card',
      clicks: 12,
    });
    expect(summary.sources[0]).toEqual({ source: 'instagram', count: 65 });
  });
});
