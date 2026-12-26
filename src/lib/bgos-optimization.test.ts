import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { POSTER_TEMPLATES } from '../../shared/poster-templates';
import { resolveTemplatePhoto } from '../../shared/poster-photos';
import { buildMondayFirstMonthWeeks } from '../components/views/scheduling-view';
import { buildBgosWebSignupTrialUrl, getBgosLandingPlans } from './bgos-landing-locale';
import { DEFAULT_BGOS_LAUNCH_OFFER } from './bgos-launch-offer';
import { filterSeededFaqs } from './bgos-business-sanitizers';
import { buildCategoryKeywordSuggestions } from './bgos/public-audit-helpers';
import { buildQrSvgPaths } from '../components/bgos/instant-qr-code';

describe('BGOS Optimization Regressions', () => {
  it('resolves every poster template image without broken S3 category_library 404 URLs', () => {
    const localPaths = new Set<string>();
    for (const template of POSTER_TEMPLATES) {
      expect(template.photo).toBeTruthy();
      expect(template.photo).not.toContain('category_library');
      expect(template.photo.endsWith('...')).toBe(false);
      if (template.photo.startsWith('/images/')) {
        localPaths.add(template.photo);
      }
    }

    for (const rel of localPaths) {
      const diskPath = path.join(process.cwd(), 'public', decodeURIComponent(rel));
      expect(fs.existsSync(diskPath), `Missing public asset: ${rel}`).toBe(true);
    }

    expect(
      resolveTemplatePhoto(
        'https://serviceos-assets-prod.s3.ap-south-1.amazonaws.com/bgos-business-images/category_library/cafe_cafe_bakery/cafe_cafe_bakery-001.webp',
      ),
    ).toBe('/images/bgos/templates/cafe.webp');
  });

  it('builds sequential Monday-first mini calendar weeks with no duplicate or skipped dates across all months', () => {
    for (const year of [2024, 2026]) {
      for (let month = 0; month < 12; month++) {
        const weeks = buildMondayFirstMonthWeeks(year, month, new Date(year, month, 10));
        expect(weeks.length).toBeGreaterThanOrEqual(4);
        expect(weeks.every((w) => w.length === 7)).toBe(true);

        const activeDays = weeks
          .flat()
          .filter((cell) => !cell.muted)
          .map((cell) => cell.num);
        const daysInMonth = new Date(year, month + 1, 0).getDate();
        expect(activeDays).toEqual(Array.from({ length: daysInMonth }, (_, i) => i + 1));
      }
    }
  });

  it('generates synchronous QR SVG paths on initial load without requiring edits', () => {
    const waQr = buildQrSvgPaths('https://wa.me/919876543210?text=Hi');
    expect(waQr).not.toBeNull();
    expect(waQr!.size).toBeGreaterThanOrEqual(21);
    expect(waQr!.path.length).toBeGreaterThan(20);

    const reviewQr = buildQrSvgPaths('https://search.google.com/local/writereview?placeid=ChIJExamplePlaceId');
    expect(reviewQr).not.toBeNull();
    expect(reviewQr!.size).toBeGreaterThanOrEqual(21);
  });

  it('unifies India Starter ₹111/mo intro + ₹499/mo ongoing pricing and routes CTAs to web signup', () => {
    const plans = getBgosLandingPlans('india', false);
    const starter = plans.find((p) => p.key === 'starter');
    expect(starter?.price).toBe('₹499');
    expect(starter?.note).toContain('₹111/mo');
    expect(starter?.note).toContain('₹333');

    const signupUrl = buildBgosWebSignupTrialUrl({ plan: 'growth', source: 'pricing_card', region: 'india' });
    expect(signupUrl).toContain('/app?product=bgos&auth=register');
    expect(signupUrl).toContain('plan=growth');
  });

  it('filters Texas, Dallas, Fieseros, and home-maintenance template FAQs from business public pages', () => {
    const cleaned = filterSeededFaqs([
      { question: 'Do you serve Dallas, TX?', answer: 'Yes we serve all of Texas and DFW.' },
      { question: 'How does Fieseros work?', answer: 'Fieseros dispatches field teams.' },
      { question: 'What warranty do you offer?', answer: 'Every service is backed by a 1-year parts and labor warranty.' },
      { question: 'Do you accept UPI?', answer: 'Yes, pay at counter or online via UPI.' },
    ]);
    expect(cleaned).toHaveLength(1);
    expect(cleaned[0].question).toBe('Do you accept UPI?');
  });

  it('keeps dashboard launch offer aligned with ₹111/mo intro + ₹499/mo starter and avoids false rv substring keyword match', () => {
    expect(DEFAULT_BGOS_LAUNCH_OFFER.headline).toContain('₹111/mo');
    expect(DEFAULT_BGOS_LAUNCH_OFFER.regularPriceInr).toBe(499);
    const kws = buildCategoryKeywordSuggestions({
      category: 'Inspection Service',
      businessName: 'Intertek Testing Services',
      city: 'Delhi',
    });
    expect(kws.join(' ').toLowerCase()).not.toContain('caravan');
    expect(kws.join(' ').toLowerCase()).not.toContain('rv dealers');
  });
});
