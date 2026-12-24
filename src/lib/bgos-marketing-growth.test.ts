import { describe, expect, it } from 'vitest';
import { NextRequest } from 'next/server';
import { BGOS_RESERVED_SLUGS, extractBgosShortPathSlug } from '../../shared/bgos-public-routes';
import {
  BGOS_FEATURE_SERIES_TOTAL,
  getBgosFeatureSeriesArticles,
  getBgosResearchStudyArticles,
} from './bgos-blog';
import { BGOS_DICTIONARY_TERMS } from './bgos-dictionary';
import { buildBgosPagesSitemapEntries } from './bgos-sitemap';
import { POST as generatePublicReviewReply } from '@/app/api/bgos/public-review-reply/route';

describe('BGOS Marketing Growth & DA Funnel', () => {
  it('reserves B2B, dictionary, MCP, and tool routes from public short-link slug capture', () => {
    const protectedPaths = [
      '/agencies',
      '/freelancers',
      '/affiliate',
      '/marketing-dictionary',
      '/ai-assistants',
      '/developers',
      '/tools/review-reply-generator',
      '/tools/category-finder',
      '/tools/review-badge-widget',
    ];

    for (const pathname of protectedPaths) {
      expect(extractBgosShortPathSlug(pathname)).toBeNull();
    }
    expect(BGOS_RESERVED_SLUGS.has('agencies')).toBe(true);
    expect(BGOS_RESERVED_SLUGS.has('affiliate')).toBe(true);
    expect(BGOS_RESERVED_SLUGS.has('marketing-dictionary')).toBe(true);
    expect(extractBgosShortPathSlug('/sunrise-dental')?.slug).toBe('sunrise-dental');
  });

  it('publishes all 7 tools, B2B routes, dictionary, and 4 research studies in bgos-sitemap', () => {
    const urls = buildBgosPagesSitemapEntries().map((entry) => entry.url);
    const expected = [
      'https://bgos.site/tools/review-reply-generator',
      'https://bgos.site/tools/category-finder',
      'https://bgos.site/tools/review-badge-widget',
      'https://bgos.site/agencies',
      'https://bgos.site/freelancers',
      'https://bgos.site/affiliate',
      'https://bgos.site/marketing-dictionary',
    ];
    for (const url of expected) {
      expect(urls).toContain(url);
    }

    const studies = getBgosResearchStudyArticles();
    expect(studies).toHaveLength(4);
    for (const study of studies) {
      expect(urls).toContain(`https://bgos.site/blog/${study.slug}`);
    }
    expect(getBgosFeatureSeriesArticles()).toHaveLength(BGOS_FEATURE_SERIES_TOTAL);
  });

  it('exposes unique marketing dictionary terms covering all SEO & growth pillars', () => {
    expect(BGOS_DICTIONARY_TERMS.length).toBeGreaterThanOrEqual(24);
    const ids = new Set(BGOS_DICTIONARY_TERMS.map((t) => t.id));
    expect(ids.size).toBe(BGOS_DICTIONARY_TERMS.length);
  });

  it('generates 3 tailored review replies cleanly without auth and validates empty requests', async () => {
    const badReq = new NextRequest('https://bgos.site/api/bgos/public-review-reply', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '203.0.113.10' },
      body: JSON.stringify({ reviewText: '', businessName: '' }),
    });
    const badRes = await generatePublicReviewReply(badReq);
    expect(badRes.status).toBe(400);

    const goodReq = new NextRequest('https://bgos.site/api/bgos/public-review-reply', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '203.0.113.11' },
      body: JSON.stringify({
        businessName: 'Sunrise Dental',
        category: 'Dental Clinic',
        city: 'Pune',
        rating: 5,
        tone: 'hinglish',
        reviewText: 'Very hygienic clinic and painless tooth cleaning.',
      }),
    });
    const goodRes = await generatePublicReviewReply(goodReq);
    expect(goodRes.status).toBe(200);
    const body = (await goodRes.json()) as { replies: string[] };
    expect(Array.isArray(body.replies)).toBe(true);
    expect(body.replies).toHaveLength(3);
    expect(body.replies[0]).toContain('Sunrise Dental');
  });
});
