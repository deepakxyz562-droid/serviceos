import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import sharp from 'sharp';

const mockGetBgosPublicBusinessProfile = vi.fn();

vi.mock('next/headers', () => ({
  headers: async () => new Headers({ host: 'bgos.site' }),
}));

vi.mock('@/lib/bgos-public-business', () => ({
  getBgosPublicBusinessProfile: (...args: unknown[]) => mockGetBgosPublicBusinessProfile(...args),
  getBgosPublicCanonicalUrl: (slug: string) => `https://bgos.site/${slug}`,
}));

vi.mock('@/lib/public-business', () => ({
  getCanonicalUrlBySlug: vi.fn().mockResolvedValue(null),
}));

import {
  buildBgosBusinessIconsMetadata,
  buildBgosSubdomainFaviconRewrite,
  buildBusinessFaviconUrl,
  buildBusinessFaviconVersion,
  buildBusinessMonogramSvg,
  normalizeFaviconSize,
} from '@/lib/bgos/business-favicon-meta';
import { fetchSafeLogoBuffer, renderBusinessFaviconImage } from '@/lib/bgos/business-favicon';
import { GET as faviconRouteGet } from '@/app/api/bgos/favicon/[slug]/route';
import { generateMetadata as generateBusinessMetadata } from '@/app/b/[slug]/page';
import { generateMetadata as generateBusinessLayoutMetadata } from '@/app/b/[slug]/layout';
import { proxy } from '@/proxy';

describe('Subscriber business white-label favicons', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it('normalizes requested icon sizes and invalidates versions when branding changes', () => {
    expect(normalizeFaviconSize(null)).toBe(64);
    expect(normalizeFaviconSize('31')).toBe(32);
    expect(normalizeFaviconSize('180')).toBe(180);

    const v1 = buildBusinessFaviconVersion({
      slug: 'fieseros',
      businessName: 'Fieseros Home Services',
      logoUrl: 'https://cdn.example.com/logo1.png',
      accentColor: '#059669',
    });
    const v2 = buildBusinessFaviconVersion({
      slug: 'fieseros',
      businessName: 'Fieseros Home Services',
      logoUrl: 'https://cdn.example.com/logo2.png',
      accentColor: '#059669',
    });
    expect(v1).not.toBe(v2);

    const icons = buildBgosBusinessIconsMetadata({
      slug: 'fieseros',
      businessName: 'Fieseros Home Services',
      accentColor: '#0f2149',
    });
    expect(icons.shortcut).toBe(
      buildBusinessFaviconUrl({
        slug: 'fieseros',
        businessName: 'Fieseros Home Services',
        accentColor: '#0f2149',
      }),
    );
    expect(Array.isArray(icons.icon)).toBe(true);
    expect(Array.isArray(icons.apple)).toBe(true);
  });

  it('builds crisp SVG monogram badges from business name initials and brand accent', () => {
    const svg = buildBusinessMonogramSvg({
      slug: 'fieseros',
      businessName: 'Fieseros Home',
      accentColor: '#0F2149',
      size: 64,
    });
    expect(svg).toContain('width="64"');
    expect(svg).toContain('#0F2149');
    expect(svg).toContain('>FH</text>');
  });

  it('blocks private/SSRF and traversal logo URLs cleanly', async () => {
    expect(await fetchSafeLogoBuffer('http://127.0.0.1:8080/logo.png')).toBeNull();
    expect(await fetchSafeLogoBuffer('http://localhost/secret.png')).toBeNull();
    expect(await fetchSafeLogoBuffer('http://169.254.169.254/latest/meta-data')).toBeNull();
    expect(await fetchSafeLogoBuffer('/../package.json')).toBeNull();
    expect(await fetchSafeLogoBuffer('/api/bgos/workspace')).toBeNull();
  });

  it('normalizes a valid rectangular remote logo into square PNG icons', async () => {
    const wideLogo = await sharp({
      create: {
        width: 240,
        height: 80,
        channels: 4,
        background: { r: 15, g: 33, b: 73, alpha: 1 },
      },
    })
      .png()
      .toBuffer();

    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response(new Uint8Array(wideLogo), {
        status: 200,
        headers: { 'Content-Type': 'image/png' },
      }),
    );

    const result = await renderBusinessFaviconImage({
      slug: 'fieseros',
      businessName: 'Fieseros',
      logoUrl: 'https://cdn.example.com/fieseros-logo.png',
      accentColor: '#059669',
      size: 48,
    });

    expect(result.source).toBe('logo');
    expect(result.contentType).toBe('image/png');
    const meta = await sharp(result.body).metadata();
    expect(meta.width).toBe(48);
    expect(meta.height).toBe(48);
  });

  it('falls back to a monogram PNG when remote logo download fails or errors', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue(new Response('Not found', { status: 404 }));

    const result = await renderBusinessFaviconImage({
      slug: 'fieseros',
      businessName: 'Fieseros',
      logoUrl: 'https://cdn.example.com/missing-logo.png',
      accentColor: '#009F50',
      size: 32,
    });

    expect(result.source).toBe('monogram');
    expect(result.contentType).toBe('image/png');
    const meta = await sharp(result.body).metadata();
    expect(meta.width).toBe(32);
    expect(meta.height).toBe(32);
  });

  it('serves dynamic icons from /api/bgos/favicon/[slug] using profile data', async () => {
    mockGetBgosPublicBusinessProfile.mockResolvedValueOnce({
      slug: 'fieseros',
      businessName: 'Fieseros',
      logoUrl: null,
      accentColor: '#009F50',
      pageVisibility: { published: true },
    });

    const req = new NextRequest('https://bgos.site/api/bgos/favicon/fieseros?size=180&opaque=1');
    const res = await faviconRouteGet(req, { params: Promise.resolve({ slug: 'fieseros' }) });

    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('image/png');
    expect(res.headers.get('x-favicon-source')).toBe('monogram');
    const buf = Buffer.from(await res.arrayBuffer());
    const meta = await sharp(buf).metadata();
    expect(meta.width).toBe(180);
    expect(meta.height).toBe(180);
  });

  it('wires per-business favicons into /b/[slug] page and layout metadata', async () => {
    mockGetBgosPublicBusinessProfile.mockResolvedValue({
      slug: 'fieseros',
      canonicalUrl: 'https://bgos.site/fieseros',
      businessName: 'Fieseros',
      seoTitle: 'Fieseros — Local Services',
      seoDescription: 'Book trusted services online.',
      logoUrl: null,
      coverImage: null,
      accentColor: '#009F50',
      marketplaceOptIn: false,
      pageVisibility: { published: true },
    });

    const [pageMeta, layoutMeta] = await Promise.all([
      generateBusinessMetadata({
        params: Promise.resolve({ slug: 'fieseros' }),
        searchParams: Promise.resolve({}),
      }),
      generateBusinessLayoutMetadata({
        children: null,
        params: Promise.resolve({ slug: 'fieseros' }),
      }),
    ]);

    const pageShortcut =
      pageMeta.icons && typeof pageMeta.icons === 'object' && 'shortcut' in pageMeta.icons
        ? pageMeta.icons.shortcut
        : '';
    const layoutShortcut =
      layoutMeta.icons && typeof layoutMeta.icons === 'object' && 'shortcut' in layoutMeta.icons
        ? layoutMeta.icons.shortcut
        : '';

    expect(pageMeta.manifest).toBeNull();
    expect(String(pageShortcut)).toContain('/api/bgos/favicon/fieseros');
    expect(String(layoutShortcut)).toContain('/api/bgos/favicon/fieseros');
  });

  it('rewrites subdomain root favicon requests to business favicon without disturbing bgos.site root', async () => {
    expect(buildBgosSubdomainFaviconRewrite('fieseros', '/favicon.ico')).toBe(
      '/api/bgos/favicon/fieseros?size=32',
    );
    expect(buildBgosSubdomainFaviconRewrite('fieseros', '/apple-touch-icon.png')).toBe(
      '/api/bgos/favicon/fieseros?size=180&opaque=1',
    );

    const subReq = new NextRequest('https://fieseros.bgos.site/favicon.ico', {
      headers: { host: 'fieseros.bgos.site' },
    });
    const subRes = await proxy(subReq);
    expect(subRes.headers.get('x-middleware-rewrite')).toBe(
      'https://fieseros.bgos.site/api/bgos/favicon/fieseros?size=32',
    );

    const rootPageReq = new NextRequest('https://bgos.site/fieseros', {
      headers: { host: 'bgos.site' },
    });
    const rootPageRes = await proxy(rootPageReq);
    expect(rootPageRes.headers.get('x-middleware-rewrite')).toBe('https://bgos.site/b/fieseros');

    const rootLandingReq = new NextRequest('https://bgos.site/', {
      headers: { host: 'bgos.site' },
    });
    const rootLandingRes = await proxy(rootLandingReq);
    expect(rootLandingRes.headers.get('x-middleware-rewrite')).toBe('https://bgos.site/bgos-home');
  });
});
