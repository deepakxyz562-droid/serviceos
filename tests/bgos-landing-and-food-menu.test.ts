import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const { mockDb, mockCache } = vi.hoisted(() => ({
  mockDb: {
    lead: {
      findFirst: vi.fn(),
      create: vi.fn(),
    },
  },
  mockCache: {
    get: vi.fn().mockReturnValue(null),
    set: vi.fn(),
  },
}));

vi.mock('@/lib/db', () => ({ db: mockDb }));
vi.mock('@/lib/cache', () => ({ cache: mockCache }));

import { isFoodBusinessCategory, detectFoodBusinessLabel } from '@/lib/gbp/business-type';
import {
  countFoodMenuItems,
  fromGoogleFoodMenusResponse,
  mapFoodMenuToBgosProducts,
  normalizeFoodMenuDocument,
  toGoogleFoodMenusPayload,
} from '@/lib/gbp/food-menu';
import { BGOS_RESERVED_SLUGS } from '../shared/bgos-public-routes';
import { POST as postNewsletter } from '@/app/api/bgos/newsletter/route';
import { POST as postPublicAudit } from '@/app/api/bgos/public-audit/route';

describe('BGOS Track A & Track B: Landing Tools, Food Business Detection & GBP Food Menu', () => {
  const origEnvKey = process.env.GOOGLE_PLACES_API_KEY;

  beforeEach(() => {
    vi.clearAllMocks();
    mockCache.get.mockReturnValue(null);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    if (origEnvKey !== undefined) {
      process.env.GOOGLE_PLACES_API_KEY = origEnvKey;
    } else {
      delete process.env.GOOGLE_PLACES_API_KEY;
    }
  });

  it('detects restaurant/cafe/bakery businesses cleanly while excluding non-food industries', () => {
    expect(isFoodBusinessCategory({ category: 'Indian Restaurant' })).toBe(true);
    expect(isFoodBusinessCategory({ category: 'Bakery' })).toBe(true);
    expect(isFoodBusinessCategory({ additionalCategories: ['Coffee Shop', 'Catering'] })).toBe(true);
    expect(isFoodBusinessCategory({ types: ['meal_takeaway'] })).toBe(true);

    expect(detectFoodBusinessLabel({ category: 'Bakery & Pastry Shop' })).toBe('Bakery & Desserts');
    expect(detectFoodBusinessLabel({ category: 'Cafe' })).toBe('Cafe & Beverages');
    expect(detectFoodBusinessLabel({ category: 'South Indian Restaurant' })).toBe('Restaurant & Dining');

    expect(isFoodBusinessCategory({ category: 'Dental Clinic' })).toBe(false);
    expect(isFoodBusinessCategory({ category: 'Software Company' })).toBe(false);
    expect(isFoodBusinessCategory({ category: 'Restaurant Equipment Supplier' })).toBe(false);
  });

  it('round-trips BGOS FoodMenuDocument <-> Google Business Profile foodMenus payload and QR catalog', () => {
    const doc = normalizeFoodMenuDocument(
      {
        menuName: 'Dinner Menu',
        currencyCode: 'INR',
        sections: [
          {
            name: 'Starters',
            items: [
              {
                name: 'Paneer Tikka',
                description: 'Char-grilled cottage cheese marinated in spices',
                price: 265.5,
                dietary: ['VEGETARIAN'],
                isSpicy: true,
              },
            ],
          },
        ],
      },
      'INR',
    );

    expect(countFoodMenuItems(doc)).toBe(1);
    const googlePayload = toGoogleFoodMenusPayload('12345', doc);
    expect(googlePayload.name).toBe('locations/12345/foodMenus');

    const roundTripped = fromGoogleFoodMenusResponse(googlePayload, 'INR');
    expect(roundTripped.menuName).toBe('Dinner Menu');
    expect(roundTripped.sections).toHaveLength(1);
    expect(roundTripped.sections[0].items[0].name).toBe('Paneer Tikka');
    expect(roundTripped.sections[0].items[0].price).toBeCloseTo(265.5, 2);
    expect(roundTripped.sections[0].items[0].dietary).toEqual(['VEGETARIAN']);

    const products = mapFoodMenuToBgosProducts(doc, [
      {
        id: 'merch_tshirt',
        name: 'Cafe Mug',
        description: 'Branded ceramic mug',
        price: 399,
        category: 'Merchandise',
        imageUrl: null,
        inStock: true,
        fulfillmentModes: ['pickup'],
      },
    ]);
    expect(products).toHaveLength(2);
    expect(products[0].id.startsWith('menu_')).toBe(true);
    expect(products[0].description).toContain('[Veg · Spicy]');
    expect(products[1].id).toBe('merch_tshirt');
  });

  it('reserves tools and blog slugs in BGOS_RESERVED_SLUGS', () => {
    expect(BGOS_RESERVED_SLUGS.has('tools')).toBe(true);
    expect(BGOS_RESERVED_SLUGS.has('blog')).toBe(true);
  });

  it('handles newsletter subscriptions idempotently and rejects invalid emails', async () => {
    const badReq = new NextRequest('http://localhost/api/bgos/newsletter', {
      method: 'POST',
      body: JSON.stringify({ email: 'not-an-email' }),
    });
    const badRes = await postNewsletter(badReq);
    expect(badRes.status).toBe(400);

    mockDb.lead.findFirst.mockResolvedValueOnce(null);
    mockDb.lead.create.mockResolvedValueOnce({ id: 'lead_1' });

    const req = new NextRequest('http://localhost/api/bgos/newsletter', {
      method: 'POST',
      body: JSON.stringify({ email: 'owner@bistro.in', region: 'india' }),
    });
    const res = await postNewsletter(req);
    const json = await res.json();
    expect(res.status).toBe(200);
    expect(json.success).toBe(true);
    expect(json.alreadySubscribed).toBe(false);
    expect(mockDb.lead.create).toHaveBeenCalledTimes(1);
  });

  it('runs live public Google Places audit when key is available and flags food businesses', async () => {
    process.env.GOOGLE_PLACES_API_KEY = 'test-key';
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          places: [
            {
              id: 'places/ChIJ123',
              displayName: { text: 'Spice Garden Restaurant' },
              rating: 4.6,
              userRatingCount: 185,
              websiteUri: 'https://spicegarden.example',
              primaryTypeDisplayName: { text: 'Indian Restaurant' },
              formattedAddress: 'MG Road, Patna',
              nationalPhoneNumber: '+91 98110 00000',
              regularOpeningHours: { weekdayDescriptions: ['Mon: 11 AM - 11 PM'] },
              photos: [{ name: 'p1' }, { name: 'p2' }, { name: 'p3' }, { name: 'p4' }, { name: 'p5' }],
              location: { latitude: 25.6, longitude: 85.1 },
              types: ['restaurant', 'indian_restaurant'],
            },
          ],
        }),
        { status: 200 },
      ),
    ).mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          places: [
            { id: 'places/ChIJ999', displayName: { text: 'Rival Kitchen' }, rating: 4.8, userRatingCount: 310 },
            { id: 'places/ChIJ123', displayName: { text: 'Spice Garden Restaurant' }, rating: 4.6, userRatingCount: 185 },
          ],
        }),
        { status: 200 },
      ),
    );

    const req = new NextRequest('http://localhost/api/bgos/public-audit', {
      method: 'POST',
      body: JSON.stringify({ businessName: 'Spice Garden Restaurant', city: 'Patna' }),
    });
    const res = await postPublicAudit(req);
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect(json.isLivePlacesData).toBe(true);
    expect(json.isFoodBusiness).toBe(true);
    expect(json.placeId).toBe('ChIJ123');
    expect(json.rank).toBe(2);
    expect(json.reviewLink).toContain('ChIJ123');
  });

  it('returns honest not_found status with live independent competitors instead of fake ranks', async () => {
    process.env.GOOGLE_MAPS_SERVER_API_KEY = 'AIzaTestKeyForVitestOnly123';
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    // 1) biz + city -> empty
    fetchSpy.mockResolvedValueOnce(new Response(JSON.stringify({ places: [] }), { status: 200 }));
    // 2) retry biz without city -> empty
    fetchSpy.mockResolvedValueOnce(new Response(JSON.stringify({ places: [] }), { status: 200 }));
    // 3) independent keyword + city competitor scan -> real results
    fetchSpy.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          places: [
            {
              id: 'places/ChIJComp1',
              displayName: { text: 'Dallas RV Center' },
              rating: 4.8,
              userRatingCount: 210,
              websiteUri: 'https://dallasrv.example.com',
            },
          ],
        }),
        { status: 200 },
      ),
    );

    const req = new NextRequest('http://localhost/api/bgos/public-audit', {
      method: 'POST',
      body: JSON.stringify({
        businessName: 'Boutique Caravans Australia',
        city: 'Dallas',
        keyword: 'caravan dealers in Dallas',
        mode: 'rank',
      }),
    });
    const res = await postPublicAudit(req);
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(fetchSpy).toHaveBeenCalledTimes(3);
    expect(json.auditStatus).toBe('not_found');
    expect(json.rank).toBeNull();
    expect(json.competitors.length).toBe(1);
    expect(json.competitors[0].name).toBe('Dallas RV Center');
  });

  it('detects location_mismatch when matched Google listing is in another city/country', async () => {
    process.env.GOOGLE_MAPS_SERVER_API_KEY = 'AIzaTestKeyForVitestOnly123';
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    fetchSpy.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          places: [
            {
              id: 'places/ChIJAus1',
              displayName: { text: 'Boutique Caravans Australia' },
              formattedAddress: '12 High St, Epping VIC 3076, Australia',
              primaryTypeDisplayName: { text: 'RV dealer' },
              rating: 4.8,
              userRatingCount: 132,
              websiteUri: 'https://boutiquecaravans.com.au',
            },
          ],
        }),
        { status: 200 },
      ),
    );

    const req = new NextRequest('http://localhost/api/bgos/public-audit', {
      method: 'POST',
      body: JSON.stringify({
        businessName: 'Boutique Caravans Australia',
        city: 'Dallas',
        country: 'USA',
        keyword: 'automotive in Dallas',
        mode: 'rank',
      }),
    });
    const res = await postPublicAudit(req);
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(json.auditStatus).toBe('location_mismatch');
    expect(json.locationMismatch.matchedCity).toBe('Epping');
    expect(json.locationMismatch.matchedCountry).toBe('Australia');
    expect(json.suggestedKeywords[0]).toContain('Epping');
  });

  it('filters irrelevant art-studio competitors and excludes target business from Top 3 benchmark', async () => {
    process.env.GOOGLE_MAPS_SERVER_API_KEY = 'AIzaTestKeyForVitestOnly123';
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    fetchSpy.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          places: [
            {
              id: 'places/ChIJKb1',
              displayName: { text: 'KB Painting & Refinishing' },
              formattedAddress: '2155 NW Settle Ave, Port St. Lucie, FL 34986, USA',
              primaryTypeDisplayName: { text: 'Painter' },
              rating: 5.0,
              userRatingCount: 370,
              websiteUri: 'https://kbpainting.example.com',
            },
          ],
        }),
        { status: 200 },
      ),
    );
    fetchSpy.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          places: [
            {
              id: 'places/ChIJKb1',
              displayName: { text: 'KB Painting & Refinishing' },
              rating: 5.0,
              userRatingCount: 370,
              primaryTypeDisplayName: { text: 'Painter' },
            },
            {
              id: 'places/ChIJArt1',
              displayName: { text: 'Two Sisters House of Ceramics' },
              primaryTypeDisplayName: { text: 'Art studio' },
              rating: 4.8,
              userRatingCount: 106,
            },
            {
              id: 'places/ChIJPaint1',
              displayName: { text: 'Affordable and Superior Painting' },
              primaryTypeDisplayName: { text: 'Painter' },
              rating: 4.9,
              userRatingCount: 262,
              websiteUri: 'https://affordable.example.com',
            },
            {
              id: 'places/ChIJPaint2',
              displayName: { text: 'Magic Touch Pros Painting' },
              primaryTypeDisplayName: { text: 'Painter' },
              rating: 5.0,
              userRatingCount: 134,
              websiteUri: 'https://magictouch.example.com',
            },
          ],
        }),
        { status: 200 },
      ),
    );

    const req = new NextRequest('http://localhost/api/bgos/public-audit', {
      method: 'POST',
      body: JSON.stringify({
        businessName: 'KB Painting & Refinishing',
        city: 'Port St. Lucie',
        country: 'USA',
        keyword: 'painting in Port St. Lucie',
        mode: 'rank',
      }),
    });
    const res = await postPublicAudit(req);
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json.auditStatus).toBe('matched');
    expect(json.rank).toBe(1);
    expect(json.competitors.map((c: { name: string }) => c.name)).toEqual([
      'Affordable and Superior Painting',
      'Magic Touch Pros Painting',
    ]);
    expect(json.benchmarks.excludedIrrelevantCount).toBe(1);
    expect(json.benchmarks.benchmarkSampleSize).toBe(2);
    // (262 + 134) / 2 = 198 (excludes KB Painting's 370 and Art Studio's 106)
    expect(json.benchmarks.top3AverageReviews).toBe(198);
  });
});
