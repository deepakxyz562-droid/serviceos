import { describe, expect, it } from 'vitest';
import {
  buildAwayModeDirective,
  buildGuidedOrderPrompt,
  extractCapturedOrder,
} from './away-and-order';
import { isBgosStaticAssetPath } from '../../../shared/bgos-public-routes';
import { buildBusinessLlmsTxt } from '../../app/b/[slug]/llms.txt/route';

describe('Away Mode, Guided Order Intake & llms.txt', () => {
  it('formats away mode override directive only when enabled', () => {
    expect(buildAwayModeDirective({ enabled: false, note: 'Ignored' })).toBe('');
    const prompt = buildAwayModeDirective({
      enabled: true,
      note: 'On weekend leave until Monday.',
      untilDate: 'Monday 9 AM',
    });
    expect(prompt).toContain('PRIORITY OVERRIDE');
    expect(prompt).toContain('On weekend leave until Monday.');
    expect(prompt).toContain('Monday 9 AM');
  });

  it('includes guided order qualification instructions unless disabled', () => {
    expect(buildGuidedOrderPrompt({ businessName: 'Acme Apparel', orderIntakeEnabled: false })).toBe('');
    const prompt = buildGuidedOrderPrompt({ businessName: 'Acme Apparel', orderIntakeEnabled: true });
    expect(prompt).toContain('<<<ORDER_CAPTURED:');
  });

  it('extracts and strips <<<ORDER_CAPTURED:...>>> safely', () => {
    const raw =
      'Done! Captured your custom shirt in size L.\n<<<ORDER_CAPTURED: {"item":"Custom Racing Tee","variant":"Size L","notes":"Small logo front, 90s racing back","customerName":"Rohan","customerPhone":"+919876543210","quantity":2,"fulfillment":"delivery"}>>>';
    const parsed = extractCapturedOrder(raw);
    expect(parsed.cleanReply).toBe('Done! Captured your custom shirt in size L.');
    expect(parsed.capturedOrder).toEqual({
      item: 'Custom Racing Tee',
      variant: 'Size L',
      notes: 'Small logo front, 90s racing back',
      customerName: 'Rohan',
      customerPhone: '+919876543210',
      quantity: 2,
      fulfillment: 'delivery',
    });

    const malformed = extractCapturedOrder('Hello <<<ORDER_CAPTURED: {bad json}>>>');
    expect(malformed.capturedOrder).toBeNull();
    expect(malformed.cleanReply).toBe('Hello');
  });

  it('allows llms.txt short path routing while keeping static extensions excluded', () => {
    expect(isBgosStaticAssetPath('/llms.txt')).toBe(false);
    expect(isBgosStaticAssetPath('/acme-hvac/llms.txt')).toBe(false);
    expect(isBgosStaticAssetPath('/favicon.ico')).toBe(true);
    expect(isBgosStaticAssetPath('/_next/static/chunk.js')).toBe(true);
  });

  it('formats machine-readable llms.txt markdown for public BGOS pages', () => {
    const md = buildBusinessLlmsTxt({
      tenantId: 't_1',
      slug: 'mfashion',
      canonicalUrl: 'https://bgos.site/mfashion',
      businessName: 'M Fashion Co',
      category: 'Custom Apparel',
      additionalCategories: [],
      tagline: null,
      headline: null,
      seoDescription: 'Custom printed t-shirts & studio workshops.',
      address: '42 MG Road, Bengaluru',
      city: 'Bengaluru',
      state: 'KA',
      postalCode: '560001',
      country: 'IN',
      phone: '+919876543210',
      whatsappPhone: '+919876543210',
      whatsappDigits: '919876543210',
      email: 'hello@mfashion.in',
      website: null,
      mapsUrl: null,
      googlePlaceId: null,
      latitude: null,
      longitude: null,
      logoUrl: null,
      coverImage: null,
      accentColor: '#009F50',
      currency: 'INR',
      timeZone: 'Asia/Kolkata',
      rating: 4.9,
      reviewCount: 42,
      bookingEnabled: true,
      isFoodBusiness: false,
      foodBusinessLabel: null,
      trialExpired: false,
      theme: 'classic',
      wallpaper: 'default',
      buttonStyle: 'rounded',
      customLinks: [],
      socialLinks: {},
      mediaEmbeds: [],
      paymentConfig: { enabled: false, label: 'Pay Now' },
      services: [{ id: 's1', name: 'Custom Screen Printing', description: 'Front & back tees', price: 799, duration: 30, category: 'Print', slug: 'screen-printing' }],
      products: [{ id: 'p1', name: 'Retro Racing Tee', description: 'Heavyweight cotton', price: 999, category: 'Tees', inStock: true, imageUrl: null }],
      gallery: [],
      reviews: [],
      faqs: [{ id: 'f1', question: 'Do you accept custom bulk orders?', answer: 'Yes, from 10 tees upwards.' }],
      hours: [{ day: 'Monday', open: true, openTime: '10:00', closeTime: '19:00' }],
      serviceAreas: ['Bengaluru'],
      pageVisibility: {
        published: true,
        showAbout: true,
        showServices: true,
        showProducts: true,
        showPhotos: true,
        showReviews: true,
        showFaqs: true,
        showInquiryForm: true,
        showHours: true,
        showChatbot: true,
        showCustomLinks: true,
        showSocialLinks: true,
        showMediaEmbeds: true,
        showPayments: true,
        showVipSignup: true,
      },
      activities: [],
    } as any);

    expect(md).toContain('# M Fashion Co');
    expect(md).toContain('https://bgos.site/mfashion?book=1&utm_source=chatgpt');
    expect(md).toContain('## Services & Pricing');
    expect(md).toContain('Custom Screen Printing');
    expect(md).toContain('https://bgos.site/api/public/business/mfashion/products-feed');
    expect(md).toContain('Do you accept custom bulk orders?');
  });
});
