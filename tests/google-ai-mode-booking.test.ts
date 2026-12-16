import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';
import { getLocalBusinessSchema } from '@/lib/seo/schemas';

const mockDb = {
  tenant: {
    findMany: vi.fn(),
    findUnique: vi.fn(),
  },
  service: {
    findMany: vi.fn(),
    findFirst: vi.fn(),
  },
  workspace: {
    findFirst: vi.fn(),
  },
  $transaction: vi.fn(),
};

const mockNotifyOwner = vi.fn().mockResolvedValue(undefined);

vi.mock('@/lib/db', () => ({
  db: mockDb,
}));

vi.mock('@/lib/rate-limit', () => ({
  applyRateLimit: vi.fn().mockReturnValue(null),
  apiLimiter: {},
  rateLimitResponse: vi.fn(),
}));

vi.mock('@/lib/owner-notifications', () => ({
  notifyOwner: (...args: unknown[]) => mockNotifyOwner(...args),
}));

vi.mock('@/lib/email-send', () => ({
  sendEmail: vi.fn().mockResolvedValue({ success: true }),
}));

vi.mock('@/lib/customer-magic-link', () => ({
  issueCustomerMagicLink: vi.fn().mockResolvedValue({ url: 'https://fieseros.com/magic' }),
}));

vi.mock('@/lib/logger', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
  withRequestId: () => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn() }),
}));

describe('Google AI Mode & Reserve with Google integration', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('getLocalBusinessSchema ReserveAction & OfferCatalog', () => {
    it('emits potentialAction ReserveAction and hasOfferCatalog when bookingUrl and services are provided', () => {
      const schema = getLocalBusinessSchema({
        name: 'Apex Plumbing',
        url: 'https://fieseros.com/plumbing/austin/apex-plumbing',
        bookingUrl: 'https://fieseros.com/plumbing/austin/apex-plumbing?book=1&utm_source=google_ai',
        services: [
          {
            name: 'Emergency Drain Cleaning',
            description: '24/7 drain unclogging',
            price: 120,
            currency: 'USD',
            category: 'plumbing',
          },
        ],
      }) as Record<string, unknown>;

      expect(schema.potentialAction).toEqual({
        '@type': 'ReserveAction',
        target: {
          '@type': 'EntryPoint',
          urlTemplate: 'https://fieseros.com/plumbing/austin/apex-plumbing?book=1&utm_source=google_ai',
          actionPlatform: [
            'http://schema.org/DesktopWebPlatform',
            'http://schema.org/MobileWebPlatform',
          ],
        },
        result: {
          '@type': 'Reservation',
          name: 'Book Apex Plumbing',
        },
      });

      expect(schema.hasOfferCatalog).toEqual({
        '@type': 'OfferCatalog',
        name: 'Apex Plumbing Services',
        itemListElement: [
          {
            '@type': 'Offer',
            itemOffered: {
              '@type': 'Service',
              name: 'Emergency Drain Cleaning',
              description: '24/7 drain unclogging',
              serviceType: 'plumbing',
            },
            priceSpecification: {
              '@type': 'PriceSpecification',
              price: 120,
              priceCurrency: 'USD',
            },
          },
        ],
      });
    });

    it('omits potentialAction and hasOfferCatalog when bookingUrl and services are absent', () => {
      const schema = getLocalBusinessSchema({
        name: 'Basic Biz',
        url: 'https://fieseros.com/general/austin/basic-biz',
      }) as Record<string, unknown>;

      expect(schema.potentialAction).toBeUndefined();
      expect(schema.hasOfferCatalog).toBeUndefined();
    });
  });

  describe('GET /api/public/google-actions/feed', () => {
    it('returns merchants, services, and next-3-days availability_slots for active claimed providers', async () => {
      mockDb.tenant.findMany.mockResolvedValueOnce([
        {
          id: 'ten_1',
          name: 'Apex Plumbing',
          slug: 'apex-plumbing',
          industry: 'plumbing',
          phone: '+15125550100',
          address: '100 Congress Ave',
          city: 'Austin',
          state: 'TX',
          postalCode: '78701',
          country: 'US',
          currency: 'USD',
          businessHoursJson: JSON.stringify({
            mon: { open: '09:00', close: '17:00' },
            tue: { open: '09:00', close: '17:00' },
            wed: { open: '09:00', close: '17:00' },
            thu: { open: '09:00', close: '17:00' },
            fri: { open: '09:00', close: '17:00' },
            sat: { open: '10:00', close: '14:00' },
            sun: { open: '10:00', close: '14:00' },
          }),
        },
      ]);
      mockDb.service.findMany.mockResolvedValueOnce([
        {
          id: 'svc_1',
          tenantId: 'ten_1',
          name: 'Leak Repair',
          description: 'Fix pipe leaks',
          category: 'plumbing',
          basePrice: 150,
          duration: 60,
        },
      ]);

      const { GET } = await import('@/app/api/public/google-actions/feed/route');
      const req = new NextRequest('https://fieseros.com/api/public/google-actions/feed?slug=apex-plumbing');
      const res = await GET(req);
      const body = await res.json();

      expect(res.status).toBe(200);
      expect(body.feed_version).toBe('1.0');
      expect(body.merchants).toHaveLength(1);
      expect(body.merchants[0].booking_url).toBe(
        'https://fieseros.com/plumbing/austin/apex-plumbing?book=1&utm_source=google_ai',
      );
      expect(body.services).toHaveLength(1);
      expect(body.services[0].price).toEqual({ amount: 150, currency: 'USD' });
      expect(body.availability_slots.length).toBeGreaterThan(0);
    });
  });

  describe('POST /api/marketplace/book/instant Google AI Mode attribution', () => {
    it('stores booking.source = google_ai_mode and notifies owner with Google AI Mode label when utmSource=google_ai', async () => {
      mockDb.tenant.findUnique.mockResolvedValueOnce({
        id: 'ten_1',
        name: 'Apex Plumbing',
        slug: 'apex-plumbing',
        currency: 'USD',
        email: 'owner@apexplumbing.com',
        phone: '+15125550100',
        marketplaceEligible: true,
        suspendedAt: null,
        planStatus: 'active',
      });
      mockDb.workspace.findFirst.mockResolvedValueOnce({ id: 'ws_1' });
      mockDb.service.findFirst.mockResolvedValueOnce({
        id: 'svc_1',
        name: 'Leak Repair',
        basePrice: 150,
      });

      let capturedBookingData: Record<string, unknown> | null = null;
      mockDb.$transaction.mockImplementationOnce(async (cb: (tx: unknown) => Promise<unknown>) => {
        const tx = {
          booking: {
            create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
              capturedBookingData = data;
              return { id: 'bkg_1', ...data };
            }),
          },
          marketplaceTransaction: {
            create: vi.fn(async () => ({ id: 'txn_1' })),
            update: vi.fn(async () => ({ id: 'txn_1' })),
          },
          customer: {
            findFirst: vi.fn(async () => null),
            create: vi.fn(async () => ({ id: 'cust_1' })),
          },
          job: {
            create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({ id: 'job_1', ...data })),
          },
        };
        return cb(tx);
      });

      const { POST } = await import('@/app/api/marketplace/book/instant/route');
      const req = new NextRequest('https://fieseros.com/api/marketplace/book/instant', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          providerTenantId: 'ten_1',
          serviceId: 'svc_1',
          customerName: 'Jane Doe',
          customerPhone: '+15125550199',
          utmSource: 'google_ai',
        }),
      });

      const res = await POST(req);
      expect(res.status).toBe(201);
      expect(capturedBookingData).not.toBeNull();
      expect(capturedBookingData!.source).toBe('google_ai_mode');
      expect(JSON.parse(String(capturedBookingData!.metadataJson))).toMatchObject({
        bookingSource: 'google_ai_mode',
        utmSource: 'google_ai',
      });
      expect(mockNotifyOwner).toHaveBeenCalledWith(
        'ten_1',
        expect.objectContaining({
          eventLabel: 'New Request from Google AI Mode',
          pushTitle: 'New Request from Google AI Mode',
        }),
      );
    });
  });
});
