import type { MetadataRoute } from 'next';
import { db } from '@/lib/db';
import { getAdminClient, shouldUseSupabaseDB } from '@/lib/supabase-db';
import { sharedCacheWrap } from '@/lib/shared-cache';
import { resolveBgosPageVisibility } from '@/lib/bgos-business-sanitizers';
import { evaluateBgosEntitlement } from '@/lib/bgos-entitlement';
import { BGOS_RESERVED_SLUGS } from '../../shared/bgos-public-routes';
import { BGOS_BLOG_ARTICLES } from './bgos-blog';
import { BGOS_INDUSTRY_SEO_PAGES, evaluateIndustryQuality } from './bgos-industries-seo';
import { BGOS_LOCATION_SEO_PAGES, evaluateLocationQuality } from './bgos-locations-seo';
import { BGOS_TEMPLATE_PACKS } from './bgos-templates-seo';
import {
  BGOS_COMPARISON_PAGES,
  BGOS_FEATURE_PAGES,
  BGOS_GUIDE_PAGES,
} from './bgos-marketing-pages';

const BGOS_ORIGIN = 'https://bgos.site';
const BGOS_SITE_LASTMOD = '2026-12-25T00:00:00.000Z';

interface BgosTenantSitemapRow {
  id: string;
  slug: string | null;
  publicSlug?: string | null;
  signupMode?: string | null;
  publicProfileEnabled?: boolean | null;
  suspendedAt?: Date | string | null;
  plan?: string | null;
  planStatus?: string | null;
  trialEndsAt?: Date | string | null;
  planEndsAt?: Date | string | null;
  settingsJson?: string | null;
  updatedAt?: Date | string | null;
  workspaces?: Array<{ productType: string }>;
}

/**
 * Menu-wise core pages for bgos.site (used by /sitemap-pages.xml on bgos.site).
 * Enforces the SEO Quality Gate so unapproved/thin industry or location pages never enter the sitemap.
 */
export function buildBgosPagesSitemapEntries(): MetadataRoute.Sitemap {
  const qualityApprovedIndustries = BGOS_INDUSTRY_SEO_PAGES.filter(
    (ind) => evaluateIndustryQuality(ind).indexable,
  ).map((ind) => `/industries/${ind.slug}`);

  const qualityApprovedLocations = BGOS_LOCATION_SEO_PAGES.filter(
    (loc) => evaluateLocationQuality(loc).indexable,
  ).map((loc) =>
    loc.citySlug ? `/local-seo/${loc.countrySlug}/${loc.citySlug}` : `/local-seo/${loc.countrySlug}`,
  );

  const routes = [
    '',
    '/features',
    '/tools',
    '/tools/review-link-generator',
    '/tools/gbp-audit',
    '/tools/schema-generator',
    '/tools/local-rank-checker',
    '/tools/review-reply-generator',
    '/tools/category-finder',
    '/tools/review-badge-widget',
    '/tools/seo-checker',
    '/tools/post-generator',
    '/tools/review-sentiment-analyzer',
    '/tools/google-rating-calculator',
    '/tools/whatsapp-link-generator',
    '/tools/festival-marketing-calendar',
    '/tools/business-description-generator',
    '/tools/local-keyword-generator',
    '/tools/qr-standee-maker',
    '/tools/competitor-gap-analyzer',
    '/templates',
    '/blog',
    '/marketing-dictionary',
    '/link-in-bio',
    '/linktree-alternative',
    '/industries',
    '/local-seo',
    '/agencies',
    '/freelancers',
    '/affiliate',
    '/pricing',
    '/about',
    '/contact-us',
    '/ai-assistants',
    '/developers',
    '/comparisons',
    '/guides',
    ...BGOS_FEATURE_PAGES.map((p) => `/features/${p.slug}`),
    ...BGOS_COMPARISON_PAGES.map((p) => `/comparisons/${p.slug}`),
    ...BGOS_GUIDE_PAGES.map((p) => `/guides/${p.slug}`),
    ...BGOS_BLOG_ARTICLES.map((article) => `/blog/${article.slug}`),
    ...BGOS_TEMPLATE_PACKS.map((pack) => `/templates/${pack.slug}`),
    ...qualityApprovedIndustries,
    ...qualityApprovedLocations,
  ];
  return routes.map((path) => ({
    url: `${BGOS_ORIGIN}${path}`,
    lastModified: BGOS_SITE_LASTMOD,
  }));
}

/**
 * Sitemap index entries for https://bgos.site/sitemap.xml
 */
export function getBgosSitemapIndexEntries(): Array<{ url: string; lastModified: string }> {
  return [
    { url: `${BGOS_ORIGIN}/sitemap-pages.xml`, lastModified: BGOS_SITE_LASTMOD },
    { url: `${BGOS_ORIGIN}/sitemap-businesses.xml`, lastModified: BGOS_SITE_LASTMOD },
  ];
}

function parseSettingsObject(settingsJson?: string | null): Record<string, unknown> {
  if (!settingsJson) return {};
  try {
    const parsed = JSON.parse(settingsJson);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

async function fetchBgosSitemapRowsFromSupabase(): Promise<{
  tenants: BgosTenantSitemapRow[];
  wsByTenantId: Map<string, string[]>;
  subByTenantId: Map<string, { plan?: string | null; status?: string | null; trialEndsAt?: string | null; endDate?: string | null }>;
  prodSubByWsId: Map<string, { plan?: string | null; status?: string | null; trialEndsAt?: string | null; currentPeriodEnd?: string | null; billingSource?: string | null }>;
}> {
  const supabase = getAdminClient();
  const wsByTenantId = new Map<string, string[]>();
  const wsIds: string[] = [];

  const PAGE = 1000;
  for (let page = 0; ; page += 1) {
    const { data, error } = await supabase
      .from('Workspace')
      .select('id,tenantId')
      .eq('productType', 'bgos')
      .range(page * PAGE, page * PAGE + PAGE - 1);
    if (error) throw new Error(`Supabase BGOS workspace error: ${error.message}`);
    const rows = (data ?? []) as Array<{ id: string; tenantId?: string | null }>;
    for (const row of rows) {
      if (row.tenantId) {
        wsIds.push(row.id);
        const list = wsByTenantId.get(row.tenantId) || [];
        list.push(row.id);
        wsByTenantId.set(row.tenantId, list);
      }
    }
    if (rows.length < PAGE) break;
  }

  const wsTenantIds = [...wsByTenantId.keys()];
  const [byModeRes, byWsRes] = await Promise.all([
    supabase
      .from('Tenant')
      .select('id,slug,publicSlug,signupMode,publicProfileEnabled,suspendedAt,plan,planStatus,trialEndsAt,planEndsAt,settingsJson,updatedAt')
      .eq('signupMode', 'bgos')
      .eq('publicProfileEnabled', true)
      .is('suspendedAt', null),
    wsTenantIds.length > 0
      ? supabase
          .from('Tenant')
          .select('id,slug,publicSlug,signupMode,publicProfileEnabled,suspendedAt,plan,planStatus,trialEndsAt,planEndsAt,settingsJson,updatedAt')
          .in('id', wsTenantIds)
          .eq('publicProfileEnabled', true)
          .is('suspendedAt', null)
      : Promise.resolve({ data: [], error: null }),
  ]);

  if (byModeRes.error) throw new Error(`Supabase BGOS tenant mode query error: ${byModeRes.error.message}`);
  if (byWsRes.error) throw new Error(`Supabase BGOS tenant workspace query error: ${byWsRes.error.message}`);

  const tenantMap = new Map<string, BgosTenantSitemapRow>();
  for (const row of [...(byModeRes.data ?? []), ...(byWsRes.data ?? [])] as BgosTenantSitemapRow[]) {
    tenantMap.set(row.id, row);
  }
  const tenants = [...tenantMap.values()];
  const allTenantIds = tenants.map((t) => t.id);

  const [subRes, prodSubRes] = await Promise.all([
    allTenantIds.length > 0
      ? supabase
          .from('Subscription')
          .select('tenantId,plan,status,trialEndsAt,endDate')
          .in('tenantId', allTenantIds)
      : Promise.resolve({ data: [], error: null }),
    wsIds.length > 0
      ? supabase
          .from('ProductSubscription')
          .select('workspaceId,plan,status,trialEndsAt,currentPeriodEnd,billingSource,updatedAt')
          .in('workspaceId', wsIds)
          .order('updatedAt', { ascending: false })
      : Promise.resolve({ data: [], error: null }),
  ]);

  const subByTenantId = new Map<string, { plan?: string | null; status?: string | null; trialEndsAt?: string | null; endDate?: string | null }>();
  for (const s of (subRes.data ?? []) as Array<{ tenantId: string; plan?: string | null; status?: string | null; trialEndsAt?: string | null; endDate?: string | null }>) {
    subByTenantId.set(s.tenantId, s);
  }

  const prodSubByWsId = new Map<string, { plan?: string | null; status?: string | null; trialEndsAt?: string | null; currentPeriodEnd?: string | null; billingSource?: string | null }>();
  for (const ps of (prodSubRes.data ?? []) as Array<{ workspaceId: string; plan?: string | null; status?: string | null; trialEndsAt?: string | null; currentPeriodEnd?: string | null; billingSource?: string | null }>) {
    if (!prodSubByWsId.has(ps.workspaceId)) {
      prodSubByWsId.set(ps.workspaceId, ps);
    }
  }

  return { tenants, wsByTenantId, subByTenantId, prodSubByWsId };
}

async function buildBgosBusinessesSitemapUncached(): Promise<MetadataRoute.Sitemap> {
  try {
    let tenants: BgosTenantSitemapRow[] = [];
    let wsByTenantId = new Map<string, string[]>();
    let subByTenantId = new Map<string, { plan?: string | null; status?: string | null; trialEndsAt?: string | null; endDate?: string | null }>();
    let prodSubByWsId = new Map<string, { plan?: string | null; status?: string | null; trialEndsAt?: string | null; currentPeriodEnd?: string | null; billingSource?: string | null }>();

    if (shouldUseSupabaseDB()) {
      const res = await fetchBgosSitemapRowsFromSupabase();
      tenants = res.tenants;
      wsByTenantId = res.wsByTenantId;
      subByTenantId = res.subByTenantId;
      prodSubByWsId = res.prodSubByWsId;
    } else {
      tenants = await db.tenant.findMany({
        where: {
          publicProfileEnabled: true,
          suspendedAt: null,
          OR: [
            { signupMode: 'bgos' },
            { workspaces: { some: { productType: 'bgos' } } },
          ],
        },
        select: {
          id: true,
          slug: true,
          publicSlug: true,
          signupMode: true,
          publicProfileEnabled: true,
          suspendedAt: true,
          plan: true,
          planStatus: true,
          trialEndsAt: true,
          planEndsAt: true,
          settingsJson: true,
          updatedAt: true,
          workspaces: { select: { productType: true } },
        },
      });
    }

    const seenSlugs = new Set<string>();
    const entries: MetadataRoute.Sitemap = [];

    for (const t of tenants) {
      if (t.suspendedAt) continue;

      const wsList = wsByTenantId.get(t.id) || [];
      const isExplicitBgos =
        t.signupMode === 'bgos' ||
        wsList.length > 0 ||
        Boolean(t.workspaces?.some((w) => w.productType === 'bgos'));
      const isExplicitNonBgos =
        (t.signupMode === 'crm_trial' ||
          t.signupMode === 'standalone' ||
          t.signupMode === 'marketplace') &&
        !isExplicitBgos;
      if (isExplicitNonBgos) continue;

      const settings = parseSettingsObject(t.settingsJson);
      const bookingConfig =
        settings.bookingPageConfig && typeof settings.bookingPageConfig === 'object'
          ? (settings.bookingPageConfig as Record<string, unknown>)
          : {};
      const bookingPublicSlug =
        typeof bookingConfig.publicSlug === 'string' ? bookingConfig.publicSlug.trim() : '';
      const slug = (
        (typeof t.publicSlug === 'string' && t.publicSlug.trim()) ||
        bookingPublicSlug ||
        (typeof t.slug === 'string' && t.slug.trim()) ||
        ''
      );
      if (!slug) continue;

      const lowerSlug = slug.toLowerCase();
      if (BGOS_RESERVED_SLUGS.has(lowerSlug) || seenSlugs.has(lowerSlug)) continue;

      const visibility = resolveBgosPageVisibility(
        bookingConfig.pageVisibility as Record<string, unknown> | undefined,
        { tenantPublicProfileEnabled: Boolean(t.publicProfileEnabled ?? true) },
      );
      if (visibility.published === false) continue;

      const isLinkBioMode = settings.bgosOnboardingMode === 'link_bio';
      const subRow = subByTenantId.get(t.id) ?? null;
      const prodSubRow = wsList.map((wsId) => prodSubByWsId.get(wsId)).find(Boolean) ?? null;
      const hasBillingState = Boolean(t.planStatus || t.trialEndsAt || subRow || prodSubRow);
      if (hasBillingState && !isLinkBioMode) {
        const entitlement = evaluateBgosEntitlement({
          tenant: {
            plan: t.plan,
            planStatus: t.planStatus,
            trialEndsAt: t.trialEndsAt,
            planEndsAt: t.planEndsAt,
          },
          subscription: subRow,
          productSubscription: prodSubRow,
        });
        if (entitlement.trialExpired) continue;
      }

      seenSlugs.add(lowerSlug);
      const lastModified =
        t.updatedAt instanceof Date
          ? t.updatedAt.toISOString()
          : t.updatedAt
            ? new Date(t.updatedAt).toISOString()
            : BGOS_SITE_LASTMOD;

      entries.push({
        url: `${BGOS_ORIGIN}/${encodeURIComponent(slug)}`,
        lastModified,
      });
    }

    entries.sort((a, b) => a.url.localeCompare(b.url));
    return entries;
  } catch (err) {
    console.error('[bgos-sitemap] buildBgosBusinessesSitemap error:', err);
    return [];
  }
}

export async function buildBgosBusinessesSitemapEntries(): Promise<MetadataRoute.Sitemap> {
  const result = await sharedCacheWrap<MetadataRoute.Sitemap>(
    'bgos:sitemap:businesses',
    60 * 60 * 1000,
    24 * 60 * 60 * 1000,
    buildBgosBusinessesSitemapUncached,
  );
  return result.value;
}

/**
 * Combined BGOS sitemap entries (menu pages + published BGOS business storefronts)
 * served directly on https://bgos.site/sitemap.xml.
 */
export async function buildBgosFullSitemapEntries(): Promise<MetadataRoute.Sitemap> {
  const pages = buildBgosPagesSitemapEntries();
  const businesses = await buildBgosBusinessesSitemapEntries();
  return [...pages, ...businesses];
}
