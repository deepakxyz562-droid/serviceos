import { describe, it, expect, vi, beforeEach } from 'vitest';

const mockUploadSitemapFile = vi.fn();
const mockFetchSitemapFile = vi.fn();
const mockListAllIndexableBusinessUrls = vi.fn();
const mockInvalidateAllCache = vi.fn();
const mockShouldUseSupabaseDB = vi.fn();
const mockTenantFindMany = vi.fn();

vi.mock('@/lib/sitemap/storage', () => ({
  uploadSitemapFile: (...args: unknown[]) => mockUploadSitemapFile(...args),
  fetchSitemapFile: (...args: unknown[]) => mockFetchSitemapFile(...args),
}));

vi.mock('@/lib/db', () => ({
  db: {
    tenant: {
      findMany: (...args: unknown[]) => mockTenantFindMany(...args),
    },
    service: {
      findMany: vi.fn().mockResolvedValue([]),
    },
  },
}));

vi.mock('@/lib/supabase-db', () => ({
  shouldUseSupabaseDB: () => mockShouldUseSupabaseDB(),
  getAdminClient: vi.fn(),
}));

describe('sitemap generation & serving safeguards', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockShouldUseSupabaseDB.mockReturnValue(false);
    mockUploadSitemapFile.mockResolvedValue(true);
  });

  it('refuses to overwrite sitemaps when listAllIndexableBusinessUrls returns empty []', async () => {
    vi.doMock('@/lib/public-business', () => ({
      listAllIndexableBusinessUrls: (...args: unknown[]) =>
        mockListAllIndexableBusinessUrls(...args),
      invalidateAllIndexableBusinessUrlsCache: () => mockInvalidateAllCache(),
      countIndexableBusinessTenants: vi.fn().mockResolvedValue(0),
    }));

    vi.resetModules();
    const { generateSitemapForBucket, invalidateBusinessUrlCache } = await import(
      '@/lib/sitemap/generate'
    );
    invalidateBusinessUrlCache();

    mockListAllIndexableBusinessUrls.mockResolvedValue([]);

    for (const bucket of [0, 1, 2, 3]) {
      const ok = await generateSitemapForBucket(bucket);
      expect(ok).toBe(false);
    }
    expect(mockUploadSitemapFile).not.toHaveBeenCalled();
  });

  it('refuses to upload bucket 1-3 XML when zero businesses match that bucket', async () => {
    vi.doMock('@/lib/public-business', () => ({
      listAllIndexableBusinessUrls: (...args: unknown[]) =>
        mockListAllIndexableBusinessUrls(...args),
      invalidateAllIndexableBusinessUrlsCache: () => mockInvalidateAllCache(),
      countIndexableBusinessTenants: vi.fn().mockResolvedValue(1),
    }));

    vi.resetModules();
    const { getSitemapFileNumber } = await import('@/lib/sitemap/hash');
    const { generateSitemapForBucket, invalidateBusinessUrlCache } = await import(
      '@/lib/sitemap/generate'
    );
    invalidateBusinessUrlCache();

    let bucket0Id = 'tenant-1';
    for (let i = 1; i < 100; i += 1) {
      const candidate = `tenant-${i}`;
      if (getSitemapFileNumber(candidate) === 0) {
        bucket0Id = candidate;
        break;
      }
    }

    mockListAllIndexableBusinessUrls.mockResolvedValue([
      {
        url: 'https://fieseros.com/plumbers/toronto/acme-plumbing',
        lastModified: '2026-12-01T00:00:00.000Z',
        tenantId: bucket0Id,
        tier: 'A',
      },
    ]);

    const okBucket1 = await generateSitemapForBucket(1);
    expect(okBucket1).toBe(false);
    expect(mockUploadSitemapFile).not.toHaveBeenCalled();

    const okBucket0 = await generateSitemapForBucket(0);
    expect(okBucket0).toBe(true);
    expect(mockUploadSitemapFile).toHaveBeenCalledTimes(1);
    expect(mockUploadSitemapFile.mock.calls[0][0]).toBe('sitemap.xml');
    expect(mockUploadSitemapFile.mock.calls[0][1]).toContain('<url>');
  });

  it('serveSitemapFile returns 404 for 110-byte empty urlset and 200 for populated XML', async () => {
    vi.doUnmock('@/lib/public-business');
    vi.resetModules();
    const { serveSitemapFile } = await import('@/app/sitemap-helpers');

    mockFetchSitemapFile.mockResolvedValueOnce(
      '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n\n</urlset>',
    );
    const emptyRes = await serveSitemapFile(1);
    expect(emptyRes.status).toBe(404);

    mockFetchSitemapFile.mockResolvedValueOnce(
      '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n  <url><loc>https://fieseros.com/plumbers/toronto/acme</loc></url>\n</urlset>',
    );
    const okRes = await serveSitemapFile(1);
    expect(okRes.status).toBe(200);
  });

  it('buildStaticSitemap keeps /templates and /templates/quote without duplicating /templates/* catalog URLs', async () => {
    vi.doUnmock('@/lib/public-business');
    vi.resetModules();
    const { buildStaticSitemap } = await import('@/lib/sitemap-builder');

    const entries = await buildStaticSitemap();
    const urls = entries.map((e) => e.url);

    expect(urls).toContain('https://fieseros.com/templates');
    expect(urls).toContain('https://fieseros.com/templates/quote');

    const extraTemplateUrls = urls.filter(
      (u) =>
        u.startsWith('https://fieseros.com/templates/') &&
        u !== 'https://fieseros.com/templates/quote',
    );
    expect(extraTemplateUrls).toHaveLength(0);
    expect(urls.length).toBeLessThan(500);
  });

  it('listAllIndexableBusinessUrls re-throws DB errors instead of returning []', async () => {
    vi.doUnmock('@/lib/public-business');
    vi.resetModules();
    const { listAllIndexableBusinessUrls, invalidateAllIndexableBusinessUrlsCache } =
      await import('@/lib/public-business');
    invalidateAllIndexableBusinessUrlsCache();

    mockTenantFindMany.mockRejectedValueOnce(new Error('DB connection lost'));

    await expect(listAllIndexableBusinessUrls()).rejects.toThrow(
      'DB connection lost',
    );
  });
});
