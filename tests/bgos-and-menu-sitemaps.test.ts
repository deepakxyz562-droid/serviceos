import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const mockFindMany = vi.fn();
const mockDirFindMany = vi.fn();
const mockShouldUseSupabaseDB = vi.fn();

vi.mock('@/lib/db', () => ({
  db: {
    tenant: {
      findMany: (...args: unknown[]) => mockFindMany(...args),
    },
    directoryLocation: {
      findMany: (...args: unknown[]) => mockDirFindMany(...args),
    },
  },
}));

vi.mock('@/lib/supabase-db', () => ({
  shouldUseSupabaseDB: () => mockShouldUseSupabaseDB(),
  getAdminClient: vi.fn(),
}));

describe('Fieseros menu-wise sitemaps & BGOS host-aware SEO routes', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockShouldUseSupabaseDB.mockReturnValue(false);
    mockDirFindMany.mockResolvedValue([]);
    mockFindMany.mockResolvedValue([]);
  });

  it('fieseros menu sitemaps separate pages (including /pricing), industries, and blog cleanly', async () => {
    const { buildPagesSitemap, buildIndustriesSitemap, buildBlogSitemap } = await import(
      '@/lib/sitemap-builder'
    );
    const robots = (await import('@/app/robots')).default;

    const pages = (await buildPagesSitemap()).map((e) => e.url);
    expect(pages).toContain('https://fieseros.com');
    expect(pages).toContain('https://fieseros.com/pricing');
    expect(pages).toContain('https://fieseros.com/features');
    expect(pages).toContain('https://fieseros.com/about');
    expect(pages).toContain('https://fieseros.com/careers');
    expect(pages).toContain('https://fieseros.com/contact-us');

    const industries = (await buildIndustriesSitemap()).map((e) => e.url);
    expect(industries).toContain('https://fieseros.com/industries');
    expect(industries).toContain('https://fieseros.com/marketplace');
    expect(industries).toContain('https://fieseros.com/plumbing-software');

    const blog = (await buildBlogSitemap()).map((e) => e.url);
    expect(blog).toContain('https://fieseros.com/blog');

    const robotsConfig = robots();
    expect(robotsConfig.sitemap).toEqual(
      expect.arrayContaining([
        'https://fieseros.com/sitemap-pages.xml',
        'https://fieseros.com/sitemap-industries.xml',
        'https://fieseros.com/sitemap-blog.xml',
        'https://fieseros.com/templates/sitemap.xml',
        'https://fieseros.com/sitemap.xml',
      ]),
    );
  });

  it('bgos.site robots.txt and sitemap endpoints emit strictly bgos.site URLs and filter unpublished/expired pages', async () => {
    const robotsGet = (await import('@/app/bgos-robots.txt/route')).GET;
    const robotsRes = await robotsGet();
    const robotsTxt = await robotsRes.text();
    expect(robotsRes.status).toBe(200);
    expect(robotsTxt).toContain('Host: https://bgos.site');
    expect(robotsTxt).toContain('Sitemap: https://bgos.site/sitemap.xml');
    expect(robotsTxt).toContain('Sitemap: https://bgos.site/sitemap-pages.xml');
    expect(robotsTxt).toContain('Sitemap: https://bgos.site/sitemap-businesses.xml');
    expect(robotsTxt).not.toContain('fieseros.com');

    const indexGet = (await import('@/app/bgos-sitemap.xml/route')).GET;
    const indexXml = await (await indexGet()).text();
    expect(indexXml).toContain('<sitemapindex');
    expect(indexXml).toContain('<loc>https://bgos.site/sitemap-pages.xml</loc>');
    expect(indexXml).toContain('<loc>https://bgos.site/sitemap-businesses.xml</loc>');

    const pagesGet = (await import('@/app/bgos-sitemap-pages.xml/route')).GET;
    const pagesXml = await (await pagesGet()).text();
    expect(pagesXml).toContain('<loc>https://bgos.site</loc>');
    expect(pagesXml).toContain('<loc>https://bgos.site/features</loc>');
    expect(pagesXml).toContain('<loc>https://bgos.site/industries</loc>');
    expect(pagesXml).toContain('<loc>https://bgos.site/pricing</loc>');
    expect(pagesXml).toContain('<loc>https://bgos.site/about</loc>');
    expect(pagesXml).toContain('<loc>https://bgos.site/contact-us</loc>');

    mockFindMany.mockResolvedValueOnce([
      {
        id: 't-active',
        slug: 'shieldhire',
        signupMode: 'bgos',
        publicProfileEnabled: true,
        suspendedAt: null,
        settingsJson: null,
        updatedAt: '2026-12-01T00:00:00.000Z',
      },
      {
        id: 't-reserved',
        slug: 'pricing',
        signupMode: 'bgos',
        publicProfileEnabled: true,
        suspendedAt: null,
        settingsJson: null,
        updatedAt: '2026-12-01T00:00:00.000Z',
      },
      {
        id: 't-paused',
        slug: 'paused-shop',
        signupMode: 'bgos',
        publicProfileEnabled: true,
        suspendedAt: null,
        settingsJson: JSON.stringify({
          bookingPageConfig: { pageVisibility: { published: false } },
        }),
        updatedAt: '2026-12-01T00:00:00.000Z',
      },
    ]);

    const bizGet = (await import('@/app/bgos-sitemap-businesses.xml/route')).GET;
    const bizXml = await (await bizGet()).text();
    expect(bizXml).toContain('<loc>https://bgos.site/shieldhire</loc>');
    expect(bizXml).not.toContain('<loc>https://bgos.site/pricing</loc>');
    expect(bizXml).not.toContain('<loc>https://bgos.site/paused-shop</loc>');
  });

  it('proxy rewrites bgos.site robots, sitemaps, and menu routes without touching fieseros.com', async () => {
    const { proxy } = await import('@/proxy');

    const bgosRobotsReq = new NextRequest('https://bgos.site/robots.txt', {
      headers: { host: 'bgos.site' },
    });
    const bgosRobotsRes = await proxy(bgosRobotsReq);
    expect(bgosRobotsRes.headers.get('x-middleware-rewrite')).toContain('/bgos-robots.txt');

    const bgosPricingReq = new NextRequest('https://bgos.site/pricing', {
      headers: { host: 'bgos.site' },
    });
    const bgosPricingRes = await proxy(bgosPricingReq);
    expect(bgosPricingRes.headers.get('x-middleware-rewrite')).toContain('/bgos-site/pricing');

    const bgosAboutReq = new NextRequest('https://bgos.site/about', {
      headers: { host: 'bgos.site' },
    });
    const bgosAboutRes = await proxy(bgosAboutReq);
    expect(bgosAboutRes.headers.get('x-middleware-rewrite')).toContain('/bgos-site/about');

    const fieserosPricingReq = new NextRequest('https://fieseros.com/pricing', {
      headers: { host: 'fieseros.com' },
    });
    const fieserosPricingRes = await proxy(fieserosPricingReq);
    expect(fieserosPricingRes.headers.get('x-middleware-rewrite')).toBeNull();
  });
});
