import { describe, expect, it, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const mockDb = {
  tenant: {
    findFirst: vi.fn(),
  },
  service: {
    findMany: vi.fn(),
  },
  lead: {
    create: vi.fn(),
  },
};

vi.mock('@/lib/db', () => ({ db: mockDb }));

describe('Public LocalBusiness Schema & Agency Audit Widget APIs', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('GET /api/public/schema/[slug] returns LocalBusiness JSON-LD and snippet', async () => {
    mockDb.tenant.findFirst.mockResolvedValue({
      id: 't_1',
      name: 'Siftly',
      slug: 'siftly',
      publicSlug: 'siftly',
      phone: '+918505945123',
      address: '80, Murlichak, Patna',
      city: 'Patna',
      country: 'IN',
      website: 'https://siftly.ai',
      logo: 'https://siftly.ai/logo.png',
      rating: 4.9,
      reviewCount: 12,
      socialLinksJson: JSON.stringify({ facebook: 'https://facebook.com/siftly' }),
      settingsJson: JSON.stringify({
        activeGbpTitle: 'Siftly Software',
        businessHours: { Monday: { open: true, openTime: '09:00', closeTime: '18:00' } },
      }),
      brandProfile: { businessName: 'Siftly' },
    });
    mockDb.service.findMany.mockResolvedValue([
      { name: 'Custom Software', description: 'Web & Mobile Apps', basePrice: 1000 },
    ]);

    const { GET } = await import('./schema/[slug]/route');
    const req = new NextRequest('https://bgos.site/api/public/schema/siftly');
    const res = await GET(req, { params: Promise.resolve({ slug: 'siftly' }) });
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json['@type']).toBe('LocalBusiness');
    expect(json.name).toBe('Siftly Software');
    expect(json.aggregateRating.ratingValue).toBe('4.9');
    expect(json.hasOfferCatalog.itemListElement).toHaveLength(1);

    const snipReq = new NextRequest('https://bgos.site/api/public/schema/siftly?format=snippet');
    const snipRes = await GET(snipReq, { params: Promise.resolve({ slug: 'siftly' }) });
    const snipJson = await snipRes.json();
    expect(snipJson.snippet).toContain('https://bgos.site/api/public/schema/siftly');
    expect(snipJson.snippet).toContain('application/ld+json');
  });

  it('POST /api/public/widget/audit enforces allowedDomains and captures leads', async () => {
    mockDb.tenant.findFirst.mockResolvedValue({
      id: 't_agency',
      name: 'Singh Web Services',
      slug: 'singh-web-services',
      publicSlug: 'singh-web-services',
      settingsJson: JSON.stringify({
        auditWidget: {
          allowedDomains: ['singhwebservices.com'],
          ctaText: 'Book Free Audit',
          ctaUrl: 'https://singhwebservices.com/contact',
        },
      }),
    });
    mockDb.lead.create.mockResolvedValue({ id: 'lead_1' });

    const { POST } = await import('./widget/audit/route');

    const blockedReq = new NextRequest('https://bgos.site/api/public/widget/audit', {
      method: 'POST',
      headers: { origin: 'https://evil.example.com', 'content-type': 'application/json' },
      body: JSON.stringify({
        agencySlug: 'singh-web-services',
        businessName: 'Acme Plumbing',
        keyword: 'plumber',
      }),
    });
    const blockedRes = await POST(blockedReq);
    expect(blockedRes.status).toBe(403);

    const okReq = new NextRequest('https://bgos.site/api/public/widget/audit', {
      method: 'POST',
      headers: { origin: 'https://www.singhwebservices.com', 'content-type': 'application/json' },
      body: JSON.stringify({
        agencySlug: 'singh-web-services',
        businessName: 'Acme Plumbing',
        keyword: 'plumber',
        email: 'owner@acme.com',
      }),
    });
    const okRes = await POST(okReq);
    expect(okRes.status).toBe(200);
    const okJson = await okRes.json();
    expect(okJson.leadCaptured).toBe(true);
    expect(mockDb.lead.create).toHaveBeenCalledTimes(1);
  });
});
