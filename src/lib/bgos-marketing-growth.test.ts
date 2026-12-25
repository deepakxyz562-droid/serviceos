import { describe, expect, it } from 'vitest';
import { NextRequest } from 'next/server';
import { BGOS_RESERVED_SLUGS, extractBgosShortPathSlug } from '../../shared/bgos-public-routes';
import {
  BGOS_FEATURE_SERIES_TOTAL,
  getBgosFeatureSeriesArticles,
  getBgosResearchStudyArticles,
} from './bgos-blog';
import { BGOS_DICTIONARY_TERMS } from './bgos-dictionary';
import { BGOS_INDUSTRY_SEO_PAGES, evaluateIndustryQuality } from './bgos-industries-seo';
import { BGOS_LOCATION_SEO_PAGES, evaluateLocationQuality } from './bgos-locations-seo';
import {
  BGOS_COMPARISON_PAGES,
  BGOS_FEATURE_PAGES,
  BGOS_GUIDE_PAGES,
} from './bgos-marketing-pages';
import { buildRepurposedDraftsForArticle } from './bgos-seo-distribution';
import {
  detectKeywordCannibalization,
  evaluateSeoPageQuality,
  type KeywordRegistryEntry,
} from './bgos-seo-engine';
import { buildBgosPagesSitemapEntries } from './bgos-sitemap';
import { getSupportedIndexNowHost } from './indexnow';
import {
  buildFestivalMarketingCalendarEntries,
  buildValidatedWhatsAppLink,
  calculateReviewsNeededForTarget,
  generateGbpDescriptionsForBusiness,
  generateLocalKeywordsForTrade,
} from './bgos-growth-tools';
import {
  isReportExpired,
  sanitizePublicAuditReportInput,
} from './bgos-public-report';
import { BGOS_TEMPLATE_PACKS } from './bgos-templates-seo';
import { POST as generatePublicReviewReply } from '@/app/api/bgos/public-review-reply/route';
import { POST as runWebsiteSeoChecker } from '@/app/api/bgos/public-website-seo/route';
import { POST as generatePublicGbpPost } from '@/app/api/bgos/public-gbp-post/route';
import { POST as trackConversionEvent } from '@/app/api/bgos/public-track/route';
import { GET as getSharedReport, POST as createSharedReport } from '@/app/api/bgos/public-report/route';

describe('BGOS SEO Growth Engine (Phases A–D)', () => {
  it('reserves B2B, dictionary, MCP, industry, location, and all 10 tool routes from short-link slug capture', () => {
    const protectedPaths = [
      '/agencies',
      '/freelancers',
      '/affiliate',
      '/marketing-dictionary',
      '/local-seo',
      '/local-seo/india/patna',
      '/industries/plumbers',
      '/ai-assistants',
      '/developers',
      '/tools/review-reply-generator',
      '/tools/category-finder',
      '/tools/review-badge-widget',
      '/tools/seo-checker',
      '/tools/post-generator',
      '/tools/review-sentiment-analyzer',
    ];

    for (const pathname of protectedPaths) {
      expect(extractBgosShortPathSlug(pathname)).toBeNull();
    }
    expect(BGOS_RESERVED_SLUGS.has('local-seo')).toBe(true);
    expect(BGOS_RESERVED_SLUGS.has('industries')).toBe(true);
    expect(extractBgosShortPathSlug('/sunrise-dental')?.slug).toBe('sunrise-dental');
  });

  it('passes quality gate across all 30 industries & 30 locations and blocks unapproved/thin pages', () => {
    expect(BGOS_INDUSTRY_SEO_PAGES).toHaveLength(30);
    for (const ind of BGOS_INDUSTRY_SEO_PAGES) {
      const q = evaluateIndustryQuality(ind);
      expect(q.indexable).toBe(true);
      expect(q.passed).toBe(true);
    }

    expect(BGOS_LOCATION_SEO_PAGES).toHaveLength(30);
    for (const loc of BGOS_LOCATION_SEO_PAGES) {
      const q = evaluateLocationQuality(loc);
      expect(q.indexable).toBe(true);
      expect(q.passed).toBe(true);
    }

    const rejected = evaluateSeoPageQuality({
      slug: 'thin-draft',
      editorialApproved: false,
      primaryKeyword: 'short',
      title: 'Placeholder [city]',
      description: 'Coming soon',
      problems: ['Only one'],
      workflows: [],
      faqs: [],
      uniqueCopyBlocks: ['lorem ipsum'],
    });
    expect(rejected.passed).toBe(false);
    expect(rejected.indexable).toBe(false);
    expect(rejected.reasons.length).toBeGreaterThanOrEqual(4);
  });

  it('prevents keyword cannibalization across industry, location, feature, and comparison pages', () => {
    const entries: KeywordRegistryEntry[] = [
      ...BGOS_INDUSTRY_SEO_PAGES.map((i) => ({
        url: `/industries/${i.slug}`,
        primaryKeyword: i.primaryKeyword,
        intent: 'industry' as const,
        editorialApproved: i.editorialApproved,
        indexable: true,
      })),
      ...BGOS_LOCATION_SEO_PAGES.map((l) => ({
        url: l.citySlug ? `/local-seo/${l.countrySlug}/${l.citySlug}` : `/local-seo/${l.countrySlug}`,
        primaryKeyword: l.primaryKeyword,
        intent: 'location' as const,
        editorialApproved: l.editorialApproved,
        indexable: true,
      })),
      ...BGOS_FEATURE_PAGES.map((f) => ({
        url: `/features/${f.slug}`,
        primaryKeyword: f.title,
        intent: 'feature' as const,
        editorialApproved: true,
        indexable: true,
      })),
      ...BGOS_COMPARISON_PAGES.map((c) => ({
        url: `/comparisons/${c.slug}`,
        primaryKeyword: c.title,
        intent: 'comparison' as const,
        editorialApproved: true,
        indexable: true,
      })),
      ...BGOS_GUIDE_PAGES.map((g) => ({
        url: `/guides/${g.slug}`,
        primaryKeyword: g.title,
        intent: 'learn' as const,
        editorialApproved: true,
        indexable: true,
      })),
    ];

    expect(detectKeywordCannibalization(entries)).toEqual([]);
  });

  it('publishes all 10 tools, B2B routes, dictionary, research studies, 30 industries, and 30 locations in bgos-sitemap', () => {
    const urls = buildBgosPagesSitemapEntries().map((entry) => entry.url);
    const expected = [
      'https://bgos.site/tools/seo-checker',
      'https://bgos.site/tools/post-generator',
      'https://bgos.site/tools/review-sentiment-analyzer',
      'https://bgos.site/tools/review-reply-generator',
      'https://bgos.site/tools/category-finder',
      'https://bgos.site/tools/review-badge-widget',
      'https://bgos.site/agencies',
      'https://bgos.site/freelancers',
      'https://bgos.site/affiliate',
      'https://bgos.site/marketing-dictionary',
      'https://bgos.site/industries/plumbers',
      'https://bgos.site/industries/dentists',
      'https://bgos.site/local-seo',
      'https://bgos.site/local-seo/india',
      'https://bgos.site/local-seo/india/patna',
      'https://bgos.site/local-seo/australia/sydney',
      'https://bgos.site/local-seo/usa/austin',
    ];
    for (const url of expected) {
      expect(urls).toContain(url);
    }

    expect(urls.length).toBeGreaterThanOrEqual(120);
    expect(getBgosResearchStudyArticles()).toHaveLength(4);
    expect(getBgosFeatureSeriesArticles()).toHaveLength(BGOS_FEATURE_SERIES_TOTAL);
    expect(BGOS_DICTIONARY_TERMS.length).toBeGreaterThanOrEqual(24);
  });

  it('enforces SSRF security on Website SEO Checker and validates public tool & tracking APIs', async () => {
    const ssrfReq = new NextRequest('https://bgos.site/api/bgos/public-website-seo', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '203.0.113.20' },
      body: JSON.stringify({ url: 'http://127.0.0.1:8080/admin' }),
    });
    const ssrfRes = await runWebsiteSeoChecker(ssrfReq);
    expect(ssrfRes.status).toBe(400);

    const metadataReq = new NextRequest('https://bgos.site/api/bgos/public-website-seo', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '203.0.113.21' },
      body: JSON.stringify({ url: 'http://169.254.169.254/latest/meta-data/' }),
    });
    const metadataRes = await runWebsiteSeoChecker(metadataReq);
    expect(metadataRes.status).toBe(400);

    const postReq = new NextRequest('https://bgos.site/api/bgos/public-gbp-post', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '203.0.113.22' },
      body: JSON.stringify({
        businessName: 'City Smile Dental',
        category: 'Dental Clinic',
        city: 'Sydney',
        offer: 'Checkup & Clean',
        postType: 'offer',
      }),
    });
    const postRes = await generatePublicGbpPost(postReq);
    expect(postRes.status).toBe(200);
    const postBody = (await postRes.json()) as { posts: Array<{ body: string }> };
    expect(postBody.posts).toHaveLength(3);
    expect(postBody.posts[0].body).toContain('City Smile Dental');

    const replyReq = new NextRequest('https://bgos.site/api/bgos/public-review-reply', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '203.0.113.23' },
      body: JSON.stringify({
        businessName: 'Sunrise Dental',
        category: 'Dental Clinic',
        city: 'Pune',
        rating: 5,
        tone: 'hinglish',
        reviewText: 'Very hygienic clinic and painless tooth cleaning.',
      }),
    });
    const replyRes = await generatePublicReviewReply(replyReq);
    expect(replyRes.status).toBe(200);

    const badTrack = new NextRequest('https://bgos.site/api/bgos/public-track', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '203.0.113.24' },
      body: JSON.stringify({ event: 'invalid_event' }),
    });
    expect((await trackConversionEvent(badTrack)).status).toBe(400);
  });

  it('repurposes published articles into multi-channel drafts requiring editorial approval', () => {
    const studies = getBgosResearchStudyArticles();
    const drafts = buildRepurposedDraftsForArticle(studies[0]);
    expect(drafts).toHaveLength(5);
    expect(drafts.every((d) => d.status === 'draft_pending_approval')).toBe(true);
    expect(drafts.map((d) => d.channel)).toEqual([
      'linkedin',
      'reddit',
      'medium_devto',
      'facebook_group',
      'newsletter',
    ]);
  });

  it('computes Google Rating Calculator estimates accurately and handles edge bounds', () => {
    // 4.1 * 84 = 344.4; target 4.6 -> (4.6 * 84 - 344.4) / 0.4 = 105 five-star reviews
    const sample = calculateReviewsNeededForTarget({
      currentRating: 4.1,
      currentCount: 84,
      targetRating: 4.6,
    });
    expect(sample.valid).toBe(true);
    expect(sample.fiveStarReviewsNeeded).toBe(105);
    expect(sample.projectedTotalReviews).toBe(189);
    expect(sample.ratingAfterOneBadReview).toBeLessThan(4.1);

    const exactFive = calculateReviewsNeededForTarget({
      currentRating: 4.5,
      currentCount: 20,
      targetRating: 5.0,
    });
    expect(exactFive.impossibleExactFive).toBe(true);
    expect(exactFive.fiveStarReviewsNeeded).toBe(0);

    const bad = calculateReviewsNeededForTarget({
      currentRating: 6.2,
      currentCount: 10,
      targetRating: 4.5,
    });
    expect(bad.valid).toBe(false);
  });

  it('validates WhatsApp country codes/numbers and encodes pre-filled messages safely', () => {
    const valid = buildValidatedWhatsAppLink({
      countryCode: '+91',
      phone: '098765 43210',
      message: 'Hello & Welcome!',
    });
    expect(valid.valid).toBe(true);
    expect(valid.e164Digits).toBe('919876543210');
    expect(valid.waMeUrl).toBe('https://wa.me/919876543210?text=Hello%20%26%20Welcome!');

    const badCc = buildValidatedWhatsAppLink({ countryCode: 'abc', phone: '9876543210' });
    expect(badCc.valid).toBe(false);
  });

  it('reuses shared/festival-catalog for Festival Calendar and generates descriptions & local keywords', () => {
    const festivals = buildFestivalMarketingCalendarEntries();
    expect(festivals.length).toBeGreaterThanOrEqual(20);
    expect(festivals.reduce((sum, f) => sum + f.assetCount, 0)).toBeGreaterThanOrEqual(200);

    const descs = generateGbpDescriptionsForBusiness({
      businessName: 'City Smile Dental',
      category: 'Dental Clinic',
      city: 'Pune',
    });
    expect(descs).toHaveLength(3);
    expect(descs.every((d) => d.length > 50 && d.length <= 750)).toBe(true);

    const kwGroups = generateLocalKeywordsForTrade({ service: 'Plumber', city: 'Sydney' });
    expect(kwGroups).toHaveLength(3);
    expect(kwGroups[0].keywords).toContain('plumber near me');
  });

  it('strips private fields on Shareable Reports, enforces expiry, and reserves Growth Hub & template routes', async () => {
    expect(BGOS_RESERVED_SLUGS.has('templates')).toBe(true);
    expect(extractBgosShortPathSlug('/templates/google-post-templates')).toBeNull();
    expect(extractBgosShortPathSlug('/tools/google-rating-calculator')).toBeNull();
    expect(BGOS_TEMPLATE_PACKS).toHaveLength(8);

    const urls = buildBgosPagesSitemapEntries().map((e) => e.url);
    expect(urls).toContain('https://bgos.site/tools/google-rating-calculator');
    expect(urls).toContain('https://bgos.site/tools/whatsapp-link-generator');
    expect(urls).toContain('https://bgos.site/tools/festival-marketing-calendar');
    expect(urls).toContain('https://bgos.site/tools/qr-standee-maker');
    expect(urls).toContain('https://bgos.site/tools/competitor-gap-analyzer');
    expect(urls).toContain('https://bgos.site/templates/google-post-templates');
    expect(urls.some((u) => u.includes('/tools/report/'))).toBe(false);

    const sanitized = sanitizePublicAuditReportInput({
      biz: 'Apex Bakery',
      city: 'Patna',
      score: 78,
      phone: '+91-99999-00000',
      email: 'owner@example.com',
      tenantId: 'private_tenant_1',
    });
    expect(sanitized).not.toBeNull();
    expect((sanitized as unknown as Record<string, unknown>).phone).toBeUndefined();
    expect((sanitized as unknown as Record<string, unknown>).email).toBeUndefined();
    expect((sanitized as unknown as Record<string, unknown>).tenantId).toBeUndefined();
    expect(isReportExpired(sanitized!)).toBe(false);

    const createReq = new NextRequest('https://bgos.site/api/bgos/public-report', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '203.0.113.55' },
      body: JSON.stringify({ biz: 'Apex Bakery', city: 'Patna', score: 82, rating: 4.5, reviewCount: 38 }),
    });
    const createRes = await createSharedReport(createReq);
    expect(createRes.status).toBe(200);
    const created = (await createRes.json()) as { id: string; reportUrl: string };
    expect(created.id).toMatch(/^[a-f0-9]{12}$/);

    const fetchRes = await getSharedReport(
      new NextRequest(`https://bgos.site/api/bgos/public-report?id=${created.id}`),
    );
    expect(fetchRes.status).toBe(200);
  });

  it('supports bgos.site and fieseros.com for multi-host IndexNow verification and blocks foreign domains', () => {
    expect(getSupportedIndexNowHost('https://bgos.site/tools/google-rating-calculator')).toBe('bgos.site');
    expect(getSupportedIndexNowHost('https://www.bgos.site/industries/plumbers')).toBe('bgos.site');
    expect(getSupportedIndexNowHost('https://fieseros.com/templates')).toBe('fieseros.com');
    expect(getSupportedIndexNowHost('https://untrusted.example.com/spam')).toBeNull();
  });
});
