import { NextRequest, NextResponse } from 'next/server';
import { RateLimiter, applyRateLimit, rateLimitResponse } from '@/lib/rate-limit';
import { assertSafePublicHttpUrl, safeFetchPublicText } from '@/lib/seo/safe-fetch';
import {
  analyzeHtmlDocument,
  fetchPageSpeedInsights,
  fetchRobotsTxtAnalysis,
} from '@/lib/seo/website-audit';

export const dynamic = 'force-dynamic';

const websiteSeoLimiter = new RateLimiter(15 * 60 * 1000, 15);

export async function POST(request: NextRequest) {
  const blocked = applyRateLimit(websiteSeoLimiter, request);
  if (blocked) {
    return rateLimitResponse(blocked.resetAtMs);
  }

  const body = (await request.json().catch(() => ({}))) as {
    url?: string;
    businessName?: string;
    city?: string;
  };

  const rawUrl = String(body.url || '').trim();
  if (!rawUrl) {
    return NextResponse.json({ error: 'Please enter a website URL (e.g. https://example.com).' }, { status: 400 });
  }

  let targetUrl: URL;
  try {
    targetUrl = await assertSafePublicHttpUrl(rawUrl);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Invalid or unsafe URL.' },
      { status: 400 },
    );
  }

  try {
    const htmlFetch = await safeFetchPublicText(targetUrl.toString(), { timeoutMs: 7000 });
    if (!htmlFetch.ok) {
      return NextResponse.json(
        { error: `Website returned HTTP ${htmlFetch.status}. Ensure the page is publicly accessible.` },
        { status: 422 },
      );
    }

    const htmlAnalysis = analyzeHtmlDocument(htmlFetch.text, {
      finalUrl: htmlFetch.finalUrl,
      status: htmlFetch.status,
      businessName: body.businessName?.trim().slice(0, 80),
      city: body.city?.trim().slice(0, 60),
    });

    const [robots, cwv] = await Promise.all([
      fetchRobotsTxtAnalysis(htmlFetch.finalUrl).catch(() => null),
      fetchPageSpeedInsights(htmlFetch.finalUrl).catch(() => null),
    ]);

    const checks: Array<{
      id: string;
      label: string;
      passed: boolean;
      detail: string;
      fix: string;
    }> = [
      {
        id: 'https',
        label: 'HTTPS Secure Transport',
        passed: htmlAnalysis.isHttps,
        detail: htmlAnalysis.isHttps ? 'Served over HTTPS' : 'Not using HTTPS',
        fix: 'Serve every public page over HTTPS to avoid browser warnings.',
      },
      {
        id: 'title',
        label: 'SEO Title Tag (30–65 chars)',
        passed: htmlAnalysis.titleLength >= 25 && htmlAnalysis.titleLength <= 70,
        detail: htmlAnalysis.title ? `${htmlAnalysis.titleLength} chars: "${htmlAnalysis.title}"` : 'Missing <title>',
        fix: 'Write a unique 45–60 character title combining your primary service + city.',
      },
      {
        id: 'meta-description',
        label: 'Meta Description (70–160 chars)',
        passed: htmlAnalysis.metaDescriptionLength >= 70 && htmlAnalysis.metaDescriptionLength <= 165,
        detail: htmlAnalysis.metaDescription
          ? `${htmlAnalysis.metaDescriptionLength} chars present`
          : 'Missing meta description',
        fix: 'Add a compelling 120–155 character summary with service benefit and booking CTA.',
      },
      {
        id: 'h1',
        label: 'Single Clear H1 Heading',
        passed: htmlAnalysis.h1Count === 1,
        detail: `${htmlAnalysis.h1Count} H1 tag(s) detected${htmlAnalysis.h1Texts[0] ? ` ("${htmlAnalysis.h1Texts[0].slice(0, 60)}")` : ''}`,
        fix: 'Keep exactly one primary H1 matching the main topic or local offer.',
      },
      {
        id: 'canonical',
        label: 'Canonical URL & Indexability',
        passed: Boolean(htmlAnalysis.canonicalUrl) && !htmlAnalysis.hasNoindex,
        detail: htmlAnalysis.hasNoindex
          ? 'Blocked by noindex directive'
          : htmlAnalysis.canonicalUrl
            ? `Canonical: ${htmlAnalysis.canonicalUrl}`
            : 'No canonical link tag found',
        fix: 'Declare a self-referencing canonical URL and verify noindex is removed before publishing.',
      },
      {
        id: 'schema',
        label: 'Structured Data (LocalBusiness / Schema)',
        passed: htmlAnalysis.hasLocalBusinessSchema || htmlAnalysis.jsonLdTypes.length > 0,
        detail:
          htmlAnalysis.jsonLdTypes.length > 0
            ? `Found JSON-LD: ${htmlAnalysis.jsonLdTypes.join(', ')}`
            : 'No JSON-LD structured data found',
        fix: 'Add LocalBusiness JSON-LD schema (use BGOS Schema Generator in 30 seconds).',
      },
      {
        id: 'ai-crawlers',
        label: 'AI Crawler & Search Visibility (robots.txt)',
        passed: robots ? !robots.hasGlobalDisallow : true,
        detail: robots
          ? robots.hasGlobalDisallow
            ? 'robots.txt blocks crawlers with Disallow: /'
            : `Accessible${robots.hasSitemapDirective ? ' · Sitemap declared' : ' · Add Sitemap line in robots.txt'}`
          : 'robots.txt not reachable',
        fix: 'Ensure GPTBot, Googlebot, and PerplexityBot are not unintentionally blocked and link your XML sitemap.',
      },
    ];

    const passedCount = checks.filter((c) => c.passed).length;
    const score = Math.round((passedCount / checks.length) * 100);

    return NextResponse.json({
      url: htmlAnalysis.finalUrl,
      score,
      wordCount: htmlAnalysis.wordCount,
      checks,
      coreWebVitals: cwv,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Unable to scan this website right now.' },
      { status: 500 },
    );
  }
}
