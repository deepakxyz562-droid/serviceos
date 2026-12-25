import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getAuthUser } from '@/lib/auth';
import { isSuperAdminRequest } from '@/lib/admin-auth';
import { submitToIndexNow } from '@/lib/indexnow';
import { BGOS_BLOG_ARTICLES } from '@/lib/bgos-blog';
import { BGOS_DICTIONARY_TERMS } from '@/lib/bgos-dictionary';
import { BGOS_INDUSTRY_SEO_PAGES, evaluateIndustryQuality } from '@/lib/bgos-industries-seo';
import { BGOS_LOCATION_SEO_PAGES, evaluateLocationQuality } from '@/lib/bgos-locations-seo';
import { buildBgosPagesSitemapEntries } from '@/lib/bgos-sitemap';
import {
  BGOS_COMPARISON_PAGES,
  BGOS_FEATURE_PAGES,
  BGOS_GUIDE_PAGES,
} from '@/lib/bgos-marketing-pages';
import {
  detectKeywordCannibalization,
  type KeywordRegistryEntry,
} from '@/lib/bgos-seo-engine';
import {
  buildRepurposedDraftsForArticle,
  findBlogArticleForDistribution,
  type RepurposedDistributionDraft,
} from '@/lib/bgos-seo-distribution';

export const dynamic = 'force-dynamic';

const DRAFT_STORE_METRIC = 'bgos_seo:distribution_drafts_json';
const DRAFT_STORE_DATE = '2026-01-01';

async function loadSavedDrafts(): Promise<RepurposedDistributionDraft[]> {
  try {
    const row = await db.analyticsSnapshot.findFirst({
      where: {
        date: DRAFT_STORE_DATE,
        metric: DRAFT_STORE_METRIC,
        tenantId: 'bgos_marketing',
      },
      select: { dimensionsJson: true },
    });
    if (!row?.dimensionsJson) return [];
    const parsed = JSON.parse(row.dimensionsJson) as { drafts?: RepurposedDistributionDraft[] };
    return Array.isArray(parsed.drafts) ? parsed.drafts : [];
  } catch {
    return [];
  }
}

async function saveDrafts(drafts: RepurposedDistributionDraft[]): Promise<void> {
  const payload = JSON.stringify({ drafts: drafts.slice(0, 120) });
  const existing = await db.analyticsSnapshot.findFirst({
    where: {
      date: DRAFT_STORE_DATE,
      metric: DRAFT_STORE_METRIC,
      tenantId: 'bgos_marketing',
    },
    select: { id: true },
  });
  if (existing) {
    await db.analyticsSnapshot.update({
      where: { id: existing.id },
      data: { value: drafts.length, dimensionsJson: payload },
    });
  } else {
    await db.analyticsSnapshot.create({
      data: {
        date: DRAFT_STORE_DATE,
        metric: DRAFT_STORE_METRIC,
        value: drafts.length,
        tenantId: 'bgos_marketing',
        dimensionsJson: payload,
      },
    });
  }
}

async function fetchGscPerformanceSummary() {
  const token = process.env.GOOGLE_SEARCH_CONSOLE_BEARER_TOKEN?.trim();
  const siteUrl = process.env.GOOGLE_SEARCH_CONSOLE_SITE_URL?.trim() || 'https://bgos.site/';
  if (!token) {
    return {
      configured: false,
      siteUrl,
      message:
        'Connect GOOGLE_SEARCH_CONSOLE_BEARER_TOKEN in server environment to stream live clicks, impressions, CTR, and position per page.',
      rows: [] as Array<{ page: string; clicks: number; impressions: number; ctr: number; position: number }>,
    };
  }

  try {
    const end = new Date().toISOString().slice(0, 10);
    const start = new Date(Date.now() - 28 * 86400_000).toISOString().slice(0, 10);
    const endpoint = `https://searchconsole.googleapis.com/webmasters/v3/sites/${encodeURIComponent(
      siteUrl,
    )}/searchAnalytics/query`;

    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        startDate: start,
        endDate: end,
        dimensions: ['page'],
        rowLimit: 50,
      }),
    });

    if (!res.ok) {
      return {
        configured: true,
        siteUrl,
        message: `Google Search Console API returned HTTP ${res.status}`,
        rows: [],
      };
    }

    const data = (await res.json()) as {
      rows?: Array<{
        keys?: string[];
        clicks?: number;
        impressions?: number;
        ctr?: number;
        position?: number;
      }>;
    };

    return {
      configured: true,
      siteUrl,
      dateRange: { start, end },
      rows: (data.rows || []).map((r) => ({
        page: r.keys?.[0] || '',
        clicks: r.clicks ?? 0,
        impressions: r.impressions ?? 0,
        ctr: Number(((r.ctr ?? 0) * 100).toFixed(2)),
        position: Number((r.position ?? 0).toFixed(1)),
      })),
    };
  } catch (err) {
    return {
      configured: true,
      siteUrl,
      message: err instanceof Error ? err.message : 'Unable to reach GSC API',
      rows: [],
    };
  }
}

export async function GET() {
  const auth = await getAuthUser();
  if (!auth) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  if (!(await isSuperAdminRequest())) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const industryChecks = BGOS_INDUSTRY_SEO_PAGES.map((ind) => {
    const q = evaluateIndustryQuality(ind);
    return {
      url: `/industries/${ind.slug}`,
      primaryKeyword: ind.primaryKeyword,
      intent: 'industry' as const,
      editorialApproved: ind.editorialApproved,
      indexable: q.indexable,
      score: q.score,
      wordCount: q.wordCount,
      reasons: q.reasons,
    };
  });

  const locationChecks = BGOS_LOCATION_SEO_PAGES.map((loc) => {
    const q = evaluateLocationQuality(loc);
    const url = loc.citySlug ? `/local-seo/${loc.countrySlug}/${loc.citySlug}` : `/local-seo/${loc.countrySlug}`;
    return {
      url,
      primaryKeyword: loc.primaryKeyword,
      intent: 'location' as const,
      editorialApproved: loc.editorialApproved,
      indexable: q.indexable,
      score: q.score,
      wordCount: q.wordCount,
      reasons: q.reasons,
    };
  });

  const registry: KeywordRegistryEntry[] = [
    ...industryChecks,
    ...locationChecks,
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

  const conflicts = detectKeywordCannibalization(registry);

  let conversionSnapshots: Array<{ date: string; metric: string; value: number }> = [];
  try {
    conversionSnapshots = await db.analyticsSnapshot.findMany({
      where: {
        tenantId: 'bgos_marketing',
        metric: { startsWith: 'bgos_seo:' },
      },
      orderBy: { date: 'desc' },
      take: 100,
      select: { date: true, metric: true, value: true },
    });
  } catch {
    // Graceful when offline
  }

  const [savedDrafts, searchConsole] = await Promise.all([
    loadSavedDrafts(),
    fetchGscPerformanceSummary(),
  ]);

  return NextResponse.json({
    inventory: {
      industriesTotal: industryChecks.length,
      industriesIndexable: industryChecks.filter((i) => i.indexable).length,
      locationsTotal: locationChecks.length,
      locationsIndexable: locationChecks.filter((l) => l.indexable).length,
      featuresCount: BGOS_FEATURE_PAGES.length,
      comparisonsCount: BGOS_COMPARISON_PAGES.length,
      blogCount: BGOS_BLOG_ARTICLES.length,
      dictionaryTermsCount: BGOS_DICTIONARY_TERMS.length,
    },
    cannibalizationConflicts: conflicts,
    qualityFailures: [...industryChecks, ...locationChecks].filter((item) => !item.indexable),
    conversions: conversionSnapshots.filter((row) => row.metric !== DRAFT_STORE_METRIC),
    searchConsole,
    distributionDrafts: savedDrafts,
  });
}

export async function POST(request: NextRequest) {
  const auth = await getAuthUser();
  if (!auth) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  if (!(await isSuperAdminRequest())) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const body = (await request.json().catch(() => ({}))) as {
    action?: 'generate_drafts' | 'approve_draft' | 'reject_draft' | 'ping_indexnow' | 'submit_sitemap';
    slug?: string;
    draftId?: string;
    urls?: string[];
  };

  if (body.action === 'generate_drafts') {
    const article = findBlogArticleForDistribution(body.slug || '');
    if (!article) {
      return NextResponse.json({ error: 'Article slug not found.' }, { status: 404 });
    }
    const generated = buildRepurposedDraftsForArticle(article);
    const existing = await loadSavedDrafts();
    const merged = [
      ...generated,
      ...existing.filter((d) => !generated.some((g) => g.id === d.id)),
    ];
    await saveDrafts(merged);
    return NextResponse.json({
      success: true,
      requiresApproval: true,
      generatedCount: generated.length,
      drafts: generated,
    });
  }

  if (body.action === 'approve_draft' || body.action === 'reject_draft') {
    const existing = await loadSavedDrafts();
    const target = existing.find((d) => d.id === body.draftId);
    if (!target) {
      return NextResponse.json({ error: 'Draft ID not found.' }, { status: 404 });
    }
    const approved = body.action === 'approve_draft';
    const updated = existing.map((d) =>
      d.id === body.draftId
        ? {
            ...d,
            status: approved ? ('approved' as const) : ('rejected' as const),
            approvedAt: new Date().toISOString(),
            approvedBy: auth.email || auth.userId,
          }
        : d,
    );
    await saveDrafts(updated);
    if (approved) {
      void submitToIndexNow([target.canonicalUrl]).catch(() => {});
    }
    return NextResponse.json({
      success: true,
      draft: updated.find((d) => d.id === body.draftId),
    });
  }

  if (body.action === 'ping_indexnow') {
    const urls = (body.urls || []).filter((u) => u.startsWith('https://bgos.site/')).slice(0, 50);
    if (urls.length === 0) {
      return NextResponse.json({ error: 'Provide at least one https://bgos.site/ URL.' }, { status: 400 });
    }
    const indexNowRes = await submitToIndexNow(urls);
    return NextResponse.json({ success: true, indexNow: indexNowRes });
  }

  if (body.action === 'submit_sitemap') {
    const sitemapUrls = ['https://bgos.site/sitemap.xml', 'https://bgos.site/sitemap-pages.xml'];
    const token = process.env.GOOGLE_SEARCH_CONSOLE_BEARER_TOKEN?.trim();
    const siteUrl = process.env.GOOGLE_SEARCH_CONSOLE_SITE_URL?.trim() || 'https://bgos.site/';

    const gscResults: Array<{ sitemap: string; status: number | string; ok: boolean }> = [];
    if (token) {
      for (const feedpath of sitemapUrls) {
        try {
          const endpoint = `https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(
            siteUrl,
          )}/sitemaps/${encodeURIComponent(feedpath)}`;
          const res = await fetch(endpoint, {
            method: 'PUT',
            headers: { Authorization: `Bearer ${token}` },
          });
          gscResults.push({ sitemap: feedpath, status: res.status, ok: res.ok });
        } catch (err) {
          gscResults.push({
            sitemap: feedpath,
            status: err instanceof Error ? err.message : 'network_error',
            ok: false,
          });
        }
      }
    }

    const approvedUrls = buildBgosPagesSitemapEntries()
      .map((entry) => entry.url)
      .slice(0, 200);
    const indexNowResult = await submitToIndexNow(approvedUrls);

    return NextResponse.json({
      success: true,
      gscConfigured: Boolean(token),
      gscSubmissions: gscResults,
      indexNow: indexNowResult,
      sitemaps: sitemapUrls,
      totalStaticUrls: approvedUrls.length,
    });
  }

  return NextResponse.json({ error: 'Unsupported action' }, { status: 400 });
}
