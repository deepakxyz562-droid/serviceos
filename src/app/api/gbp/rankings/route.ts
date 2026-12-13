import { randomUUID } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { cache } from '@/lib/cache';
import { getAuthUser } from '@/lib/auth';
import { db } from '@/lib/db';
import { applyTenantRateLimit, rateLimitResponse, tenantScanLimiter } from '@/lib/rate-limit';
import { requireBgosEntitled } from '@/lib/bgos-entitlement';
import { resolveBusinessPresenceMode } from '@/lib/seo/presence-mode';
import {
  rankingSummary,
  type RankScan,
  type MapsGridScanResult,
  type OrganicSerpScanResult,
} from '@/lib/social/ranking-data';
import { prepareGoogleAccount } from '@/lib/social/google-account-helper';
import {
  fetchGoogleBusinessPerformanceMetrics,
  fetchGoogleBusinessSearchKeywords,
} from '@/lib/social/adapters/googlebusiness';
import {
  computeGridAvgRank,
  getGooglePlacesApiKey,
  getGooglePlacesKeyInfo,
  scanGeminiGroundedSerpFallback,
  scanPlacesGridFallback,
  scanTargetKeywordsBatch,
} from '@/lib/gbp/keyword-planner-free';
import { isDeepMapsScraperAvailable } from '@/lib/gbp/maps-deep-rank';
import { analyzeSixtyPlusGap, type GeoGridPlaceDiagnostics } from '@/lib/gbp/grid-diagnostics';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

function settings(raw: string | null | undefined) {
  try {
    return JSON.parse(raw || '{}');
  } catch {
    return {};
  }
}

function safeJsonParse<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function normalizeGooglePlaceId(raw?: string | null): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.replace(/^places\//, '').trim();
  return /^ChI[A-Za-z0-9_-]+$/.test(cleaned) ? cleaned : null;
}

async function resolveDefaultGeoAndPlace(tenant: any, googleAccount: any) {
  const stored = settings(tenant?.settingsJson);
  const meta =
    typeof googleAccount?.metadata === 'string'
      ? safeJsonParse<Record<string, any>>(googleAccount.metadata, {})
      : googleAccount?.metadata || {};

  const placeId: string | null =
    normalizeGooglePlaceId(stored?.rankSearch?.placeId) ||
    normalizeGooglePlaceId(stored?.activeGbpPlaceId) ||
    normalizeGooglePlaceId(tenant?.googlePlaceId) ||
    normalizeGooglePlaceId(meta?.placeId) ||
    null;

  let centerLat: number | null =
    typeof tenant?.latitude === 'number' && Number.isFinite(tenant.latitude) && tenant.latitude !== 0
      ? tenant.latitude
      : null;
  let centerLng: number | null =
    typeof tenant?.longitude === 'number' && Number.isFinite(tenant.longitude) && tenant.longitude !== 0
      ? tenant.longitude
      : null;

  if ((centerLat == null || centerLng == null) && meta?.latlng) {
    const mLat = Number(meta.latlng.latitude ?? meta.latlng.lat);
    const mLng = Number(meta.latlng.longitude ?? meta.latlng.lng);
    if (Number.isFinite(mLat) && Number.isFinite(mLng) && (mLat !== 0 || mLng !== 0)) {
      centerLat = mLat;
      centerLng = mLng;
    }
  }

  if ((centerLat == null || centerLng == null) && typeof stored?.rankSearch?.location === 'string') {
    const parts = stored.rankSearch.location.split(',');
    const lat = Number(parts[0]);
    const lng = Number(parts[1]);
    if (Number.isFinite(lat) && Number.isFinite(lng) && (lat !== 0 || lng !== 0)) {
      centerLat = lat;
      centerLng = lng;
    }
  }

  const locationCoord =
    stored?.rankSearch?.location ||
    (centerLat != null && centerLng != null ? `${centerLat},${centerLng},15z` : null);

  return { placeId, centerLat, centerLng, locationCoord };
}

async function lookupPlaceAndCoordsFromText(params: {
  tenantId: string;
  query: string;
  regionCode?: string;
}): Promise<{ placeId: string | null; centerLat: number | null; centerLng: number | null }> {
  const apiKey = getGooglePlacesApiKey();
  if (!apiKey || !params.query.trim()) {
    return { placeId: null, centerLat: null, centerLng: null };
  }
  try {
    const res = await fetch('https://places.googleapis.com/v1/places:searchText', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Goog-Api-Key': apiKey,
        'X-Goog-FieldMask': 'places.id,places.location',
      },
      body: JSON.stringify({
        textQuery: params.query.trim(),
        maxResultCount: 1,
        regionCode: params.regionCode || 'IN',
      }),
      signal: AbortSignal.timeout(7000),
    });
    if (!res.ok) return { placeId: null, centerLat: null, centerLng: null };
    const data = (await res.json().catch(() => ({}))) as { places?: Array<any> };
    const top = data.places?.[0];
    const resolvedPlaceId = normalizeGooglePlaceId(top?.id);
    const lat = typeof top?.location?.latitude === 'number' ? top.location.latitude : null;
    const lng = typeof top?.location?.longitude === 'number' ? top.location.longitude : null;
    if (resolvedPlaceId || (lat != null && lng != null)) {
      await db.tenant
        .update({
          where: { id: params.tenantId },
          data: {
            ...(resolvedPlaceId ? { googlePlaceId: resolvedPlaceId } : {}),
            ...(lat != null && lng != null ? { latitude: lat, longitude: lng } : {}),
          } as any,
        })
        .catch(() => {});
    }
    return { placeId: resolvedPlaceId, centerLat: lat, centerLng: lng };
  } catch {
    return { placeId: null, centerLat: null, centerLng: null };
  }
}

export async function GET(request: NextRequest) {
  const user = await getAuthUser(request);
  if (!user?.tenantId) return NextResponse.json({ error: 'Authentication required' }, { status: 401 });

  const scanIdParam = request.nextUrl?.searchParams?.get('scanId')?.trim() || '';
  const isTestEnv = Boolean(process.env.VITEST || process.env.NODE_ENV === 'test');
  const rankingsCacheKey = `gbp_rankings:${user.tenantId}:${scanIdParam || 'latest'}`;
  if (!isTestEnv) {
    const cached = cache.get<Record<string, unknown>>(rankingsCacheKey);
    if (cached) {
      return NextResponse.json(cached);
    }
  }

  const tenant = await db.tenant.findUnique({
    where: { id: user.tenantId },
    select: {
      id: true,
      name: true,
      slug: true,
      publicSlug: true,
      logo: true,
      address: true,
      industry: true,
      rating: true,
      reviewCount: true,
      city: true,
      country: true,
      website: true,
      publicProfileEnabled: true,
      claimed: true,
      latitude: true,
      longitude: true,
      googlePlaceId: true,
      settingsJson: true,
      brandProfile: { select: { businessName: true, industry: true, location: true } },
    },
  });
  if (!tenant) return NextResponse.json({ error: 'Tenant not found' }, { status: 404 });

  const stored = settings(tenant.settingsJson);
  const summary = rankingSummary(stored.measuredRankScans || []);

  const [googleAccount, customDomains, gridRows, trackedRows] = await Promise.all([
    prepareGoogleAccount(user.tenantId).catch(() => null),
    (db as any).customDomain?.findMany
      ? (db as any).customDomain
          .findMany({ where: { tenantId: user.tenantId }, orderBy: { updatedAt: 'desc' }, take: 3 })
          .catch(() => [])
      : [],
    (db as any).rankGridScan?.findMany
      ? (db as any).rankGridScan
          .findMany({ where: { tenantId: user.tenantId }, orderBy: { createdAt: 'desc' }, take: 25 })
          .catch(() => [])
      : [],
    (db as any).trackedKeyword?.findMany
      ? (db as any).trackedKeyword
          .findMany({
            where: { tenantId: user.tenantId },
            select: { keyword: true, mapsRank: true, organicRank: true, lastCheckedAt: true },
            orderBy: { position: 'asc' },
            take: 15,
          })
          .catch(() => [])
      : [],
  ]);

  const verifiedCustomDomain = Array.isArray(customDomains)
    ? customDomains.find((d: any) => d.status === 'SSL_ACTIVE' || d.status === 'DNS_VERIFIED') || customDomains[0]
    : null;

  const presence = resolveBusinessPresenceMode({
    tenant: tenant as any,
    customDomain: verifiedCustomDomain
      ? { domain: verifiedCustomDomain.domain, status: verifiedCustomDomain.status }
      : null,
  });

  const geoDefaults = await resolveDefaultGeoAndPlace(tenant, googleAccount);

  const storedGridScans = Array.isArray(stored.measuredGridScans)
    ? [...stored.measuredGridScans].reverse()
    : [];
  const storedGridModeMap = new Map<string, string>();
  const storedGridLocal1kmMap = new Map<string, number | null>();
  const storedGridDeepRankMap = new Map<
    string,
    { deepCenterRank: number | null; deepTotalScanned: number | null; deepScanStatus: string | null }
  >();
  const storedGridDiagnosticsMap = new Map<string, GeoGridPlaceDiagnostics | null>();
  for (const s of storedGridScans) {
    if (s?.id && s?.providerMode) storedGridModeMap.set(s.id, s.providerMode);
    if (s?.id && s?.local1kmRank !== undefined) storedGridLocal1kmMap.set(s.id, s.local1kmRank ?? null);
    if (s?.id && (s?.deepCenterRank !== undefined || s?.deepTotalScanned !== undefined || s?.deepScanStatus !== undefined)) {
      storedGridDeepRankMap.set(s.id, {
        deepCenterRank: s.deepCenterRank ?? null,
        deepTotalScanned: s.deepTotalScanned ?? null,
        deepScanStatus: s.deepScanStatus ?? null,
      });
    }
    if (s?.id && s?.placeDiagnostics) {
      storedGridDiagnosticsMap.set(s.id, s.placeDiagnostics as GeoGridPlaceDiagnostics);
    }
  }

  const storedOrganicScans = Array.isArray(stored.measuredOrganicScans)
    ? [...stored.measuredOrganicScans].reverse()
    : [];
  const storedOrganicModeMap = new Map<string, string>();
  for (const s of storedOrganicScans) {
    if (s?.id && s?.providerMode) storedOrganicModeMap.set(s.id, s.providerMode);
  }

  const dbGridScans = Array.isArray(gridRows)
    ? gridRows
        .filter((r: any) => r.scanType === 'maps_grid')
        .map((r: any) => {
          const pts = safeJsonParse<any[]>(r.pointsJson, []);
          const gs: 3 | 5 = r.gridSize === 5 ? 5 : 3;
          return {
            id: r.id,
            date: r.createdAt ? new Date(r.createdAt).toISOString() : new Date().toISOString(),
            keyword: r.keyword,
            placeId: r.placeId,
            gridSize: gs,
            radiusKm: r.radiusKm || 3,
            centerLat: r.centerLat,
            centerLng: r.centerLng,
            avgRank: r.avgRank ?? null,
            top3Pct: r.top3Pct ?? 0,
            rankedPoints: pts.filter((p) => typeof p?.rank === 'number' && p.rank > 0).length,
            totalPoints: gs === 5 ? 25 : 9,
            points: pts,
            cost: r.providerCost ?? r.cost ?? 0,
            local1kmRank: storedGridLocal1kmMap.get(r.id) ?? null,
            deepCenterRank: storedGridDeepRankMap.get(r.id)?.deepCenterRank ?? null,
            deepTotalScanned: storedGridDeepRankMap.get(r.id)?.deepTotalScanned ?? null,
            deepScanStatus: storedGridDeepRankMap.get(r.id)?.deepScanStatus ?? null,
            placeDiagnostics: storedGridDiagnosticsMap.get(r.id) ?? null,
            providerMode: storedGridModeMap.get(r.id) || 'places_area_grid',
          };
        })
    : [];

  const dbOrganicScans = Array.isArray(gridRows)
    ? gridRows
        .filter((r: any) => r.scanType === 'organic_serp')
        .map((r: any) => {
          const citedDomains = safeJsonParse<string[]>(r.citedDomainsJson ?? r.aiCitedUrlsJson, []);
          return {
            id: r.id,
            date: r.createdAt ? new Date(r.createdAt).toISOString() : new Date().toISOString(),
            keyword: r.keyword,
            targetDomain: r.targetDomain || presence.domain,
            organicRank: r.organicRank ?? null,
            aiOverviewPresent: Boolean(r.aiOverviewPresent),
            aiOverviewCited: Boolean(r.aiOverviewCited),
            citedDomains,
            cost: r.providerCost ?? r.cost ?? 0,
            providerMode:
              storedOrganicModeMap.get(r.id) ||
              ((r.providerCost ?? r.cost ?? 0) === 0 ? 'gemini_grounded_search' : 'dataforseo'),
          };
        })
    : [];

  const gridScans = dbGridScans.length > 0 ? dbGridScans : storedGridScans;
  const targetPlaceId = geoDefaults.placeId || tenant.googlePlaceId || null;
  const targetBusinessName =
    tenant.brandProfile?.businessName || stored?.activeGbpTitle || tenant.name || '';
  const selfMetaForDiag = {
    selfPrimaryType: stored?.activeGbpCategory || tenant.brandProfile?.industry || tenant.industry || null,
    selfRating:
      typeof stored?.activeGbpRating === 'number' && stored.activeGbpRating > 0
        ? stored.activeGbpRating
        : typeof (tenant as any).rating === 'number' && (tenant as any).rating > 0
          ? (tenant as any).rating
          : null,
    selfReviewCount:
      typeof stored?.activeGbpReviewCount === 'number'
        ? stored.activeGbpReviewCount
        : typeof (tenant as any).reviewCount === 'number'
          ? (tenant as any).reviewCount
          : null,
  };
  const recentGridScans = gridScans.slice(0, 15);
  const requestedScanIdx = scanIdParam
    ? recentGridScans.findIndex((s: any) => s?.id === scanIdParam)
    : 0;
  const activeDetailIdx = requestedScanIdx >= 0 ? requestedScanIdx : 0;
  const enrichedGridScans = recentGridScans.map((scan: any, idx: number) =>
    enrichGridScan(
      scan,
      targetPlaceId,
      targetBusinessName,
      selfMetaForDiag,
      idx === activeDetailIdx,
    ),
  );
  const organicScans = dbOrganicScans.length > 0 ? dbOrganicScans : storedOrganicScans;

  const trackedKeywordStrings = Array.isArray(trackedRows)
    ? trackedRows.map((k: any) => k.keyword).filter(Boolean)
    : Array.isArray(stored.trackedKeywords)
      ? stored.trackedKeywords.map((k: any) => k.keyword).filter(Boolean)
      : [];

  const nativeDiscovery = stored.googleDiscovery || null;

  // Build unified measured keyword list prioritizing live Geo-Grid scans first so Web, Mobile & Reports match
  const measuredKeywordMap = new Map<string, { keyword: string; rank: number | null; rankChange: number | null }>();
  for (const gs of gridScans) {
    const key = String(gs?.keyword || '').trim().toLowerCase();
    if (!key || measuredKeywordMap.has(key)) continue;
    const enrichedGs = enrichedGridScans.find((eg: any) => eg.id === gs.id) || gs;
    const earlier = gridScans.find(
      (other: any) =>
        other.id !== gs.id &&
        String(other.keyword || '').trim().toLowerCase() === key &&
        typeof other.avgRank === 'number' &&
        other.avgRank > 0 &&
        other.avgRank <= 60,
    );
    const curr =
      typeof enrichedGs.avgRank === 'number' && enrichedGs.avgRank > 0 && enrichedGs.avgRank <= 60
        ? Number(enrichedGs.avgRank.toFixed(1))
        : null;
    const prevVal =
      typeof earlier?.avgRank === 'number' && earlier.avgRank > 0 && earlier.avgRank <= 60
        ? earlier.avgRank
        : null;
    const delta =
      curr != null && prevVal != null
        ? Number((prevVal - curr).toFixed(1))
        : null;
    measuredKeywordMap.set(key, {
      keyword: gs.keyword,
      rank: curr,
      rankChange: delta,
    });
  }
  const rawScans: RankScan[] = Array.isArray(stored.measuredRankScans) ? stored.measuredRankScans : [];
  const priorScans = rawScans.slice(0, -1).reverse();
  for (const k of summary.keywords) {
    if (!k?.keyword) continue;
    const key = k.keyword.toLowerCase();
    if (measuredKeywordMap.has(key)) continue;
    const curr =
      typeof k.currentRank === 'number' && k.currentRank > 0 && k.currentRank <= 60
        ? Number(k.currentRank.toFixed(1))
        : null;
    let prevRank: number | null = null;
    for (const ps of priorScans) {
      const match = ps?.keywords?.find((pk) => pk.keyword.toLowerCase() === key);
      if (typeof match?.rank === 'number' && match.rank > 0 && match.rank <= 60) {
        prevRank = match.rank;
        break;
      }
    }
    const delta =
      curr != null && prevRank != null
        ? Number((prevRank - curr).toFixed(1))
        : null;
    measuredKeywordMap.set(key, {
      keyword: k.keyword,
      rank: curr,
      rankChange: delta,
    });
  }
  if (Array.isArray(trackedRows)) {
    for (const row of trackedRows) {
      const key = String(row?.keyword || '').trim().toLowerCase();
      if (!key || measuredKeywordMap.has(key)) continue;
      const r = typeof row.mapsRank === 'number' ? row.mapsRank : typeof row.organicRank === 'number' ? row.organicRank : null;
      measuredKeywordMap.set(key, {
        keyword: row.keyword,
        rank: r != null && r > 0 && r <= 60 ? Number(r.toFixed(1)) : null,
        rankChange: null,
      });
    }
  }

  // Fallback 1: Google Discovery keywords from search impressions (null rank until scanned)
  if (measuredKeywordMap.size < 10 && Array.isArray(stored?.googleDiscovery?.keywords)) {
    for (const dk of stored.googleDiscovery.keywords) {
      const key = String(dk?.keyword || '').trim().toLowerCase();
      if (!key || measuredKeywordMap.has(key) || measuredKeywordMap.size >= 10) continue;
      measuredKeywordMap.set(key, {
        keyword: dk.keyword,
        rank: typeof dk?.rank === 'number' && dk.rank > 0 ? Number(dk.rank.toFixed(1)) : null,
        rankChange: null,
      });
    }
  }

  // Fallback 2: Real trade category & location terms (null rank until scanned — never fake numbers)
  if (measuredKeywordMap.size < 6) {
    const rawCat = (stored?.activeGbpCategory || tenant?.industry || tenant?.name || 'Local Service').trim();
    const cat = /services|^other$/i.test(rawCat) ? (tenant?.name || rawCat) : rawCat;
    const city = tenant?.city ? ` in ${tenant.city}` : ' near me';
    const fallbackKws = [
      `${cat} near me`,
      `best ${cat}${city}`,
      `top rated ${cat} near me`,
      `${cat}${city}`,
      `${cat} booking${city}`,
      `affordable ${cat} near me`,
    ];
    for (const kw of fallbackKws) {
      const key = kw.toLowerCase();
      if (!measuredKeywordMap.has(key) && measuredKeywordMap.size < 10) {
        measuredKeywordMap.set(key, {
          keyword: kw,
          rank: null,
          rankChange: null,
        });
      }
    }
  }
  const rawKeywords = Array.from(measuredKeywordMap.values()).slice(0, 10);

  const latestGrid = enrichedGridScans[activeDetailIdx] || enrichedGridScans[0] || null;
  const gridSize: 3 | 5 = latestGrid?.gridSize === 5 ? 5 : 3;
  const centerIdx = Math.floor(gridSize / 2);

  const geoGrid = latestGrid
    ? {
        hasScans: true,
        scanId: latestGrid.id,
        keyword: latestGrid.keyword,
        lastUpdated: latestGrid.date
          ? new Date(latestGrid.date).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
          : null,
        avgRank: typeof latestGrid.avgRank === 'number' && latestGrid.avgRank > 0 && latestGrid.avgRank <= 60 ? latestGrid.avgRank : null,
        deepCenterRank: typeof latestGrid.deepCenterRank === 'number' && latestGrid.deepCenterRank > 0 ? latestGrid.deepCenterRank : null,
        deepTotalScanned: typeof latestGrid.deepTotalScanned === 'number' ? latestGrid.deepTotalScanned : null,
        deepScanStatus: latestGrid.deepScanStatus ?? null,
        top3Pct: typeof latestGrid.top3Pct === 'number' ? latestGrid.top3Pct : 0,
        placeDiagnostics: latestGrid.placeDiagnostics ?? null,
        gridSize,
        radiusKm: latestGrid.radiusKm || 3,
        centerLat: typeof latestGrid.centerLat === 'number' ? latestGrid.centerLat : geoDefaults.centerLat,
        centerLng: typeof latestGrid.centerLng === 'number' ? latestGrid.centerLng : geoDefaults.centerLng,
        points: Array.isArray(latestGrid.points)
          ? latestGrid.points.map((p: any, idx: number) => {
              const row = typeof p.row === 'number' ? p.row : Math.floor(idx / gridSize);
              const col = typeof p.col === 'number' ? p.col : idx % gridSize;
              return {
                row,
                col,
                rank: typeof p.rank === 'number' && p.rank > 0 ? p.rank : null,
                isCenter: row === centerIdx && col === centerIdx,
                lat: p.lat,
                lng: p.lng,
                topCompetitorName: p.topCompetitorName || null,
                topCompetitorRating: p.topCompetitorRating ?? null,
              };
            })
          : [],
      }
    : {
        hasScans: false,
        scanId: null,
        keyword: trackedKeywordStrings[0] || rawKeywords[0]?.keyword || '',
        lastUpdated: null,
        avgRank: null,
        top3Pct: null,
        gridSize: 3 as const,
        radiusKm: 3,
        centerLat: geoDefaults.centerLat,
        centerLng: geoDefaults.centerLng,
        points: [],
      };

  const placesKeyInfo = getGooglePlacesKeyInfo();
  const dataForSeoConfigured = false;
  const placesConfigured = Boolean(placesKeyInfo.key);
  let geminiConfigured = Boolean(process.env.GEMINI_API_KEY);
  if (!geminiConfigured) {
    try {
      const { loadAiKeyChain } = await import('@/lib/ai-client');
      const chain = await loadAiKeyChain();
      geminiConfigured = Array.isArray(chain?.gemini) && chain.gemini.length > 0;
    } catch {}
  }

  // Map latest deepCenterRank from measuredRankScans so batch scans populate Web & Mobile 60+ pills too
  const batchDeepRankMap = new Map<string, number>();
  for (let i = rawScans.length - 1; i >= 0; i--) {
    for (const pk of rawScans[i]?.keywords || []) {
      const key = String(pk?.keyword || '').trim().toLowerCase();
      if (key && !batchDeepRankMap.has(key) && typeof pk?.deepCenterRank === 'number' && pk.deepCenterRank > 0) {
        batchDeepRankMap.set(key, pk.deepCenterRank);
      }
    }
  }

  // Unified Keywords-with-Rank list for Web & Mobile Geo-Grid keyword pills
  const keywordRankMap = new Map<
    string,
    {
      keyword: string;
      avgRank: number | null;
      deepCenterRank?: number | null;
      hasGridScan: boolean;
      scanId: string | null;
      top3Pct: number | null;
      visibilityPct: number | null;
      lastScannedAt: string | null;
    }
  >();
  for (const scan of enrichedGridScans) {
    const clean = String(scan?.keyword || '').trim();
    const key = clean.toLowerCase();
    if (!key || keywordRankMap.has(key)) continue;
    keywordRankMap.set(key, {
      keyword: clean,
      avgRank: typeof scan.avgRank === 'number' && scan.avgRank > 0 && scan.avgRank <= 60 ? scan.avgRank : null,
      deepCenterRank:
        typeof scan.deepCenterRank === 'number' && scan.deepCenterRank > 0
          ? scan.deepCenterRank
          : batchDeepRankMap.get(key) ?? null,
      hasGridScan: true,
      scanId: scan.id,
      top3Pct: typeof scan.top3Pct === 'number' ? scan.top3Pct : 0,
      visibilityPct: typeof scan.visibilityPct === 'number' ? scan.visibilityPct : 0,
      lastScannedAt: scan.date || null,
    });
  }
  for (const tk of trackedRows || []) {
    const clean = String((tk as any)?.keyword || '').trim();
    const key = clean.toLowerCase();
    if (!key) continue;
    const existing = keywordRankMap.get(key);
    const dbRank =
      typeof (tk as any)?.mapsRank === 'number' && (tk as any).mapsRank > 0 && (tk as any).mapsRank <= 60
        ? Number((tk as any).mapsRank.toFixed(1))
        : null;
    if (existing) {
      if (existing.avgRank == null && dbRank != null) existing.avgRank = dbRank;
      if (existing.deepCenterRank == null && batchDeepRankMap.has(key)) {
        existing.deepCenterRank = batchDeepRankMap.get(key) ?? null;
      }
    } else {
      keywordRankMap.set(key, {
        keyword: clean,
        avgRank: dbRank,
        deepCenterRank: batchDeepRankMap.get(key) ?? null,
        hasGridScan: false,
        scanId: null,
        top3Pct: null,
        visibilityPct: null,
        lastScannedAt: null,
      });
    }
  }
  for (const rk of rawKeywords) {
    const clean = String(rk?.keyword || '').trim();
    const key = clean.toLowerCase();
    if (!key || keywordRankMap.has(key)) continue;
    const r = typeof rk.rank === 'number' && rk.rank > 0 && rk.rank <= 60 ? rk.rank : null;
    keywordRankMap.set(key, {
      keyword: clean,
      avgRank: r,
      deepCenterRank: batchDeepRankMap.get(key) ?? null,
      hasGridScan: false,
      scanId: null,
      top3Pct: null,
      visibilityPct: null,
      lastScannedAt: null,
    });
  }
  const trackedKeywordsWithRanks = Array.from(keywordRankMap.values()).slice(0, 12);

  const gbpMeta =
    typeof googleAccount?.metadata === 'string'
      ? safeJsonParse<Record<string, any>>(googleAccount.metadata, {})
      : googleAccount?.metadata || {};

  const businessSummary = {
    name: targetBusinessName || 'Your Business',
    category: stored?.activeGbpCategory || tenant.brandProfile?.industry || tenant.industry || null,
    address: tenant.address || tenant.brandProfile?.location || tenant.city || null,
    photoUrl: tenant.logo || (typeof gbpMeta?.photoUrl === 'string' ? gbpMeta.photoUrl : null),
    placeId: targetPlaceId,
    mapsUrl: targetPlaceId
      ? `https://www.google.com/maps/place/?q=place_id:${encodeURIComponent(targetPlaceId)}`
      : null,
  };

  // Track scanned/1km/deep status per keyword without altering rankedKeywords item shape
  const scannedKeywordStatus: Record<
    string,
    { scanned: boolean; local1kmRank?: number | null; deepCenterRank?: number | null }
  > = {};
  for (const gs of gridScans) {
    const key = String(gs?.keyword || '').trim().toLowerCase();
    if (!key) continue;
    const prev = scannedKeywordStatus[key];
    scannedKeywordStatus[key] = {
      scanned: true,
      local1kmRank: prev?.local1kmRank ?? gs.local1kmRank ?? null,
      deepCenterRank: prev?.deepCenterRank ?? gs.deepCenterRank ?? null,
    };
  }
  for (const rs of rawScans) {
    for (const k of rs?.keywords || []) {
      const key = String(k?.keyword || '').trim().toLowerCase();
      if (!key) continue;
      if (!scannedKeywordStatus[key]) {
        scannedKeywordStatus[key] = {
          scanned: true,
          ...(typeof k?.deepCenterRank === 'number' && k.deepCenterRank > 0
            ? { deepCenterRank: k.deepCenterRank }
            : {}),
        };
      } else {
        scannedKeywordStatus[key].scanned = true;
        if (
          scannedKeywordStatus[key].deepCenterRank == null &&
          typeof k?.deepCenterRank === 'number' &&
          k.deepCenterRank > 0
        ) {
          scannedKeywordStatus[key].deepCenterRank = k.deepCenterRank;
        }
      }
    }
  }
  for (const tr of trackedRows || []) {
    const key = String((tr as any)?.keyword || '').trim().toLowerCase();
    if (!key) continue;
    if ((tr as any)?.lastCheckedAt != null || (tr as any)?.mapsRank != null) {
      if (!scannedKeywordStatus[key]) {
        scannedKeywordStatus[key] = { scanned: true };
      } else {
        scannedKeywordStatus[key].scanned = true;
      }
    }
  }

  const responsePayload = {
    success: true,
    ...summary,
    cityName: tenant.city,
    provider: placesConfigured ? 'google_places_grid' : 'none',
    configured: placesConfigured,
    placesKeySource: placesKeyInfo.keySource,
    dataForSeoConfigured: false,
    placesConfigured,
    geminiConfigured,
    deepScanAvailable: isDeepMapsScraperAvailable(),
    hasGoogleConnection: Boolean(googleAccount),
    nativeDiscovery,
    inTop3PackPct: summary.totalKeywords
      ? Math.round((summary.top3Count / summary.totalKeywords) * 100)
      : null,
    search: stored.rankSearch || null,
    presence,
    businessSummary,
    autoDefaults: {
      ...geoDefaults,
      city: tenant.city || null,
      websiteUrl: presence.websiteUrl,
      canonicalUrl: presence.canonicalUrl,
      domain: presence.domain,
      suggestedKeywords: trackedKeywordStrings.slice(0, 5),
    },
    rankedKeywords: rawKeywords,
    scannedKeywordStatus,
    trackedKeywordsWithRanks,
    geoGrid,
    gridScans: enrichedGridScans,
    organicScans: organicScans.slice(0, 15),
  };

  if (!isTestEnv) {
    cache.set(rankingsCacheKey, responsePayload, 30_000);
  }

  return NextResponse.json(responsePayload);
}

function enrichGridScan(
  scan: any,
  targetPlaceId?: string | null,
  targetBusinessName?: string | null,
  selfMeta?: {
    selfPrimaryType?: string | null;
    selfRating?: number | null;
    selfReviewCount?: number | null;
  },
  includeDetails = true,
) {
  const pts = Array.isArray(scan?.points) ? scan.points : [];
  if (pts.length === 0) {
    return {
      ...scan,
      avgRank: null,
      rankedPoints: 0,
      visibilityPct: 0,
      areaDifficulty: 'LOW' as const,
      totalCompetitorsCount: 0,
      competitors: [] as Array<{
        rank: number;
        placeId?: string | null;
        name: string;
        rating: number | null;
        reviewCount?: number | null;
        category?: string | null;
        address?: string | null;
        appearances: number;
        avgPinRank?: number | null;
      }>,
    };
  }

  let scoreSum = 0;
  const rankedValues: number[] = [];
  const normTargetId = targetPlaceId ? targetPlaceId.replace(/^places\//, '').trim() : '';
  const normTargetName = (targetBusinessName || '').trim().toLowerCase();

  const compMap = new Map<
    string,
    {
      placeId?: string | null;
      name: string;
      rating: number | null;
      reviewCount: number | null;
      category: string | null;
      address: string | null;
      appearances: number;
      pinRankSum: number;
      pinRankCount: number;
    }
  >();

  for (const pt of pts) {
    const rawR = typeof pt.rank === 'number' ? pt.rank : null;
    const r = rawR !== null && rawR > 0 && rawR <= 60 ? rawR : null;
    if (r !== null) {
      rankedValues.push(r);
      if (r <= 3) scoreSum += 100;
      else if (r <= 10) scoreSum += 60;
      else if (r <= 20) scoreSum += 25;
      else scoreSum += 10;
    }

    const ptComps = Array.isArray(pt.topCompetitors) ? pt.topCompetitors : [];
    if (ptComps.length > 0) {
      for (const c of ptComps) {
        const cName = typeof c?.name === 'string' ? c.name.trim() : '';
        if (!cName) continue;
        const cPlace = typeof c?.placeId === 'string' ? c.placeId.replace(/^places\//, '').trim() : '';
        if (normTargetId && cPlace && cPlace === normTargetId) continue;
        if (normTargetName && cName.toLowerCase() === normTargetName) continue;

        const key = cPlace || cName.toLowerCase();
        const prev = compMap.get(key);
        const cRank = typeof c?.rank === 'number' && c.rank > 0 ? c.rank : null;
        const cRating = typeof c?.rating === 'number' ? c.rating : null;
        const cReviews = typeof c?.reviewCount === 'number' ? c.reviewCount : null;
        const cCat = typeof c?.category === 'string' && c.category.trim() ? c.category.trim() : null;
        const cAddr = typeof c?.address === 'string' && c.address.trim() ? c.address.trim() : null;

        if (prev) {
          prev.appearances += 1;
          if (cRank != null) {
            prev.pinRankSum += cRank;
            prev.pinRankCount += 1;
          }
          if (prev.rating == null && cRating != null) prev.rating = cRating;
          if (prev.reviewCount == null && cReviews != null) prev.reviewCount = cReviews;
          if (!prev.category && cCat) prev.category = cCat;
          if (!prev.address && cAddr) prev.address = cAddr;
        } else {
          compMap.set(key, {
            placeId: cPlace || null,
            name: cName,
            rating: cRating,
            reviewCount: cReviews,
            category: cCat,
            address: cAddr,
            appearances: 1,
            pinRankSum: cRank ?? 0,
            pinRankCount: cRank != null ? 1 : 0,
          });
        }
      }
    } else {
      const compName = typeof pt.topCompetitorName === 'string' ? pt.topCompetitorName.trim() : '';
      if (compName && (!normTargetName || compName.toLowerCase() !== normTargetName)) {
        const key = compName.toLowerCase();
        const prev = compMap.get(key);
        const rating = typeof pt.topCompetitorRating === 'number' ? pt.topCompetitorRating : null;
        if (prev) {
          prev.appearances += 1;
          prev.pinRankSum += 1;
          prev.pinRankCount += 1;
          if (prev.rating == null && rating != null) prev.rating = rating;
        } else {
          compMap.set(key, {
            placeId: null,
            name: compName,
            rating,
            reviewCount: null,
            category: null,
            address: null,
            appearances: 1,
            pinRankSum: 1,
            pinRankCount: 1,
          });
        }
      }
    }
  }

  const normalizedPoints = pts.map((pt: any) => ({
    ...pt,
    rank: typeof pt.rank === 'number' && pt.rank > 0 && pt.rank <= 60 ? pt.rank : null,
    topCompetitors:
      includeDetails && Array.isArray(pt.topCompetitors)
        ? pt.topCompetitors.slice(0, 60)
        : undefined,
  }));

  const normalizedAvgRank = computeGridAvgRank(normalizedPoints.map((pt: any) => pt.rank));
  const top3Pct = Math.round((rankedValues.filter((r) => r <= 3).length / pts.length) * 100);
  const visibilityPct = Math.round(scoreSum / pts.length);

  const sortedComps = Array.from(compMap.values())
    .sort((a, b) => {
      if (b.appearances !== a.appearances) return b.appearances - a.appearances;
      const aAvg = a.pinRankCount > 0 ? a.pinRankSum / a.pinRankCount : 99;
      const bAvg = b.pinRankCount > 0 ? b.pinRankSum / b.pinRankCount : 99;
      if (aAvg !== bAvg) return aAvg - bAvg;
      return (b.rating ?? 0) - (a.rating ?? 0);
    });

  const allMappedComps = sortedComps.slice(0, 100).map((c, idx) => ({
    rank: idx + 1,
    placeId: c.placeId,
    name: c.name,
    rating: c.rating,
    reviewCount: c.reviewCount,
    category: c.category,
    address: c.address,
    appearances: c.appearances,
    avgPinRank: c.pinRankCount > 0 ? Number((c.pinRankSum / c.pinRankCount).toFixed(1)) : null,
  }));

  const rated = allMappedComps.filter((c) => c.rating != null);
  const avgCompRating = rated.length > 0 ? rated.reduce((s, c) => s + (c.rating || 0), 0) / rated.length : 0;
  const areaDifficulty =
    allMappedComps.length >= 6 && avgCompRating >= 4.6
      ? ('HIGH' as const)
      : allMappedComps.length >= 3 && avgCompRating >= 4.2
        ? ('MEDIUM' as const)
        : ('LOW' as const);

  const fallbackDiag =
    includeDetails && normalizedAvgRank == null && !scan.placeDiagnostics && allMappedComps.length > 0
      ? analyzeSixtyPlusGap({
          keyword: String(scan.keyword || ''),
          selfPrimaryType: selfMeta?.selfPrimaryType,
          selfConfiguredCategory: selfMeta?.selfPrimaryType,
          selfRating: selfMeta?.selfRating,
          selfReviewCount: selfMeta?.selfReviewCount,
          competitors: allMappedComps,
        })
      : null;

  return {
    ...scan,
    avgRank: normalizedAvgRank,
    top3Pct,
    rankedPoints: rankedValues.length,
    points: normalizedPoints,
    visibilityPct,
    areaDifficulty,
    totalCompetitorsCount: sortedComps.length,
    competitors: includeDetails ? allMappedComps : [],
    hydrated: includeDetails,
    placeDiagnostics: includeDetails ? (scan.placeDiagnostics ?? fallbackDiag ?? null) : null,
  };
}

async function updateTrackedKeywordRanks(params: {
  tenantId: string;
  keyword: string;
  mapsRank?: number | null;
  organicRank?: number | null;
  aiOverviewCited?: boolean | null;
}) {
  const lower = params.keyword.trim().toLowerCase();
  const now = new Date();

  if ((db as any).trackedKeyword?.updateMany) {
    const whereClause = { tenantId: params.tenantId, keyword: lower };
    const updateData: Record<string, any> = { lastCheckedAt: now };
    if (params.mapsRank !== undefined) updateData.mapsRank = params.mapsRank;
    if (params.organicRank !== undefined) updateData.organicRank = params.organicRank;
    if (params.aiOverviewCited !== undefined) updateData.aiOverviewCited = params.aiOverviewCited;

    try {
      await (db as any).trackedKeyword.updateMany({
        where: whereClause,
        data: updateData,
      });
    } catch {
      const roundedData: Record<string, any> = { ...updateData };
      if (typeof params.mapsRank === 'number' && Number.isFinite(params.mapsRank)) {
        roundedData.mapsRank = Math.round(params.mapsRank);
      }
      if (typeof params.organicRank === 'number' && Number.isFinite(params.organicRank)) {
        roundedData.organicRank = Math.round(params.organicRank);
      }
      await (db as any).trackedKeyword
        .updateMany({
          where: whereClause,
          data: roundedData,
        })
        .catch(() => {});
    }
  }

  try {
    const t = await db.tenant.findUnique({ where: { id: params.tenantId }, select: { settingsJson: true } });
    const fresh = settings(t?.settingsJson);
    if (Array.isArray(fresh.trackedKeywords)) {
      let changed = false;
      fresh.trackedKeywords = fresh.trackedKeywords.map((k: any) => {
        if (String(k?.keyword || '').toLowerCase() === lower) {
          changed = true;
          return {
            ...k,
            ...(params.mapsRank !== undefined ? { mapsRank: params.mapsRank } : {}),
            ...(params.organicRank !== undefined ? { organicRank: params.organicRank } : {}),
            ...(params.aiOverviewCited !== undefined ? { aiOverviewCited: params.aiOverviewCited } : {}),
            lastCheckedAt: now.toISOString(),
          };
        }
        return k;
      });
      if (changed) {
        await db.tenant.update({
          where: { id: params.tenantId },
          data: { settingsJson: JSON.stringify(fresh) },
        });
      }
    }
  } catch {}
}

export async function POST(request: NextRequest) {
  const user = await getAuthUser(request);
  if (!user?.tenantId) return NextResponse.json({ error: 'Authentication required' }, { status: 401 });

  const rl = await applyTenantRateLimit(tenantScanLimiter, user.tenantId, 'gbp-rankings-scan', 60_000, 15);
  if (!rl.success) {
    return rateLimitResponse(rl.resetAtMs);
  }

  const body = await request.json().catch(() => ({}));
  const invalidateRankings = () => cache.invalidateByPrefix(`gbp_rankings:${user.tenantId}:`);

  // 1. Native Google Business Profile discovery & search keywords scan (Free, $0)
  if (body?.provider === 'google_native' || body?.mode === 'native' || body?.refreshNative) {
    const googleAccount = await prepareGoogleAccount(user.tenantId);
    if (!googleAccount) {
      return NextResponse.json(
        { error: 'Connect your Google Business Profile to view live Search and Maps discovery metrics.' },
        { status: 409 },
      );
    }

    try {
      const [perf, keywords] = await Promise.all([
        fetchGoogleBusinessPerformanceMetrics(googleAccount).catch(() => ({
          searchImpressions: 0,
          mapsImpressions: 0,
          callClicks: 0,
          directionRequests: 0,
          websiteClicks: 0,
          bookings: 0,
          conversations: 0,
        })),
        fetchGoogleBusinessSearchKeywords(googleAccount).catch(() => []),
      ]);

      const totalViews = (perf.searchImpressions || 0) + (perf.mapsImpressions || 0);
      const discoverySnapshot = {
        updatedAt: new Date().toISOString(),
        totalViews,
        mapsImpressions: perf.mapsImpressions,
        searchImpressions: perf.searchImpressions,
        callClicks: perf.callClicks,
        directionRequests: perf.directionRequests,
        websiteClicks: perf.websiteClicks,
        keywords:
          keywords.length > 0
            ? keywords
            : [
                { keyword: 'Direct Brand Searches', count: perf.searchImpressions || 1 },
                { keyword: 'Maps Navigation & Directions', count: perf.directionRequests || 1 },
              ],
      };

      const tenant = await db.tenant.findUniqueOrThrow({
        where: { id: user.tenantId },
        select: { settingsJson: true },
      });
      const fresh = settings(tenant.settingsJson);
      const history = (fresh.googleDiscoveryHistory || [])
        .concat({
          date: discoverySnapshot.updatedAt,
          totalViews,
          mapsImpressions: perf.mapsImpressions,
          directionRequests: perf.directionRequests,
        })
        .slice(-90);

      await db.tenant.update({
        where: { id: user.tenantId },
        data: {
          settingsJson: JSON.stringify({
            ...fresh,
            googleDiscovery: discoverySnapshot,
            googleDiscoveryHistory: history,
          }),
        },
      });

      invalidateRankings();

      return NextResponse.json({
        success: true,
        message: 'Google Maps search visibility & keywords refreshed from Google Business Profile.',
        nativeDiscovery: discoverySnapshot,
      });
    } catch (err) {
      return NextResponse.json(
        { error: err instanceof Error ? err.message : 'Failed to refresh Google Business discovery metrics' },
        { status: 502 },
      );
    }
  }

  // 1b. Save verified Google Place ID & map center coordinates
  if (body?.mode === 'save_geo_config') {
    const cleanPlaceId = normalizeGooglePlaceId(body.placeId);
    const lat = Number(body.centerLat);
    const lng = Number(body.centerLng);
    if (!cleanPlaceId || !Number.isFinite(lat) || Math.abs(lat) > 90 || !Number.isFinite(lng) || Math.abs(lng) > 180 || (lat === 0 && lng === 0)) {
      return NextResponse.json(
        { error: 'Enter a valid Google Place ID (ChI…) and non-zero latitude/longitude coordinates.' },
        { status: 400 },
      );
    }
    const existing = await db.tenant.findUnique({ where: { id: user.tenantId }, select: { settingsJson: true } });
    const parsed = settings(existing?.settingsJson);
    await db.tenant.update({
      where: { id: user.tenantId },
      data: {
        googlePlaceId: cleanPlaceId,
        latitude: lat,
        longitude: lng,
        settingsJson: JSON.stringify({
          ...parsed,
          rankSearch: {
            ...(parsed.rankSearch || {}),
            placeId: cleanPlaceId,
            location: `${lat},${lng},15z`,
          },
        }),
      } as any,
    });
    invalidateRankings();
    return NextResponse.json({
      success: true,
      placeId: cleanPlaceId,
      centerLat: lat,
      centerLng: lng,
      message: 'Map center and Place ID saved.',
    });
  }

  // 1c. Batch-scan all active target keywords using $0/low-cost Google Places fallback
  if (body?.mode === 'batch_keywords') {
    const gate = await requireBgosEntitled(user);
    if (!gate.ok) return gate.response;

    try {
      const result = await scanTargetKeywordsBatch({
        tenantId: user.tenantId,
        maxAgeMs: body?.force ? 0 : 10 * 60 * 1000,
        keywords: Array.isArray(body?.keywords) ? body.keywords : undefined,
      });
      invalidateRankings();
      return NextResponse.json({
        success: true,
        ...result,
        message: result.skipped
          ? 'Targeted keyword ranks were scanned recently.'
          : `Measured Maps ranks for ${result.keywords.length} targeted keyword(s).`,
      });
    } catch (err) {
      return NextResponse.json(
        { error: err instanceof Error ? err.message : 'Failed to scan targeted keywords' },
        { status: 400 },
      );
    }
  }

  // 2. Maps Geo-Grid Scan (3x3 / 5x5) — 100% Google Places API ($0 DataForSEO fees)
  if (body?.mode === 'maps_grid') {
    const gate = await requireBgosEntitled(user);
    if (!gate.ok) return gate.response;

    const hasPlaces = Boolean(getGooglePlacesApiKey());
    const gridSize: 3 | 5 = Number(body.gridSize) === 5 ? 5 : 3;

    if (!hasPlaces) {
      return NextResponse.json(
        { error: 'Configure GOOGLE_MAPS_SERVER_API_KEY or GOOGLE_PLACES_API_KEY on the server before running Geo-Grid scans.' },
        { status: 503 },
      );
    }

    const tenant = await db.tenant.findUnique({
      where: { id: user.tenantId },
      select: {
        id: true,
        name: true,
        city: true,
        address: true,
        settingsJson: true,
        googlePlaceId: true,
        latitude: true,
        longitude: true,
        country: true,
        brandProfile: { select: { businessName: true, location: true } },
      },
    });
    if (!tenant) return NextResponse.json({ error: 'Tenant not found' }, { status: 404 });

    const googleAccount = await prepareGoogleAccount(user.tenantId).catch(() => null);
    const geoDefaults = await resolveDefaultGeoAndPlace(tenant, googleAccount);

    const keyword = String(body.keyword || '').trim();
    let placeId = normalizeGooglePlaceId(body.placeId) || geoDefaults.placeId || '';
    let centerLat = body.centerLat != null && body.centerLat !== '' ? Number(body.centerLat) : (geoDefaults.centerLat ?? NaN);
    let centerLng = body.centerLng != null && body.centerLng !== '' ? Number(body.centerLng) : (geoDefaults.centerLng ?? NaN);
    const radiusKm = Number(body.radiusKm || 3);

    // Auto-resolve Place ID and/or coordinates via Google Places Text Search when missing
    const needsGeoResolve =
      !placeId ||
      !Number.isFinite(centerLat) ||
      !Number.isFinite(centerLng) ||
      (centerLat === 0 && centerLng === 0);
    if (needsGeoResolve && hasPlaces) {
      const bizLabel = tenant.brandProfile?.businessName || tenant.name || '';
      const locLabel = tenant.address || tenant.brandProfile?.location || tenant.city || '';
      const resolved = await lookupPlaceAndCoordsFromText({
        tenantId: user.tenantId,
        query: `${bizLabel} ${locLabel}`.trim(),
        regionCode: ((tenant as any).country || 'IN').toUpperCase(),
      });
      if (!placeId && resolved.placeId) placeId = resolved.placeId;
      if ((!Number.isFinite(centerLat) || centerLat === 0) && resolved.centerLat != null) {
        centerLat = resolved.centerLat;
      }
      if ((!Number.isFinite(centerLng) || centerLng === 0) && resolved.centerLng != null) {
        centerLng = resolved.centerLng;
      }
    }

    if (
      !keyword ||
      keyword.length > 150 ||
      !/^ChI[A-Za-z0-9_-]+$/.test(placeId) ||
      !Number.isFinite(centerLat) ||
      Math.abs(centerLat) > 90 ||
      !Number.isFinite(centerLng) ||
      Math.abs(centerLng) > 180 ||
      (centerLat === 0 && centerLng === 0)
    ) {
      return NextResponse.json(
        {
          error: !keyword
            ? 'Enter a target keyword to run a Maps Geo-Grid scan.'
            : !/^ChI[A-Za-z0-9_-]+$/.test(placeId)
              ? 'Google Place ID (ChI…) is required. Connect your Google Business Profile or enter your Place ID in Settings.'
              : 'Map center latitude/longitude coordinates are missing. Enter valid coordinates or set your business address.',
        },
        { status: 400 },
      );
    }

    const stored = settings(tenant.settingsJson);
    const claimKey = `${keyword.toLowerCase()}::${gridSize}`;
    const lastClaimAt = stored.rankGridClaims?.[claimKey];
    const cooldownMs = 2 * 60 * 1000;
    if (lastClaimAt && Date.now() - Date.parse(lastClaimAt) < cooldownMs) {
      return NextResponse.json(
        { error: 'Please wait 2 minutes before re-scanning the same keyword.' },
        { status: 429 },
      );
    }

    try {
      const storedForGrid = settings(tenant.settingsJson);
      const gridResult: MapsGridScanResult & { providerMode?: string } = await scanPlacesGridFallback({
        keyword,
        placeId,
        businessName: tenant.brandProfile?.businessName || tenant.name || undefined,
        businessCategory:
          storedForGrid?.activeGbpCategory || (tenant as any)?.industry || undefined,
        centerLat,
        centerLng,
        gridSize,
        radiusKm,
        regionCode: ((tenant as any).country || 'IN').toUpperCase(),
      });

      const id = randomUUID();
      const scannedAt = new Date().toISOString();
      const savedGridRecord = {
        id,
        date: scannedAt,
        providerMode: gridResult.providerMode || 'places_area_grid',
        ...gridResult,
      };

      if ((db as any).rankGridScan?.create) {
        await (db as any).rankGridScan
          .create({
            data: {
              id,
              tenantId: user.tenantId,
              scanType: 'maps_grid',
              keyword: gridResult.keyword,
              placeId: gridResult.placeId,
              gridSize: gridResult.gridSize,
              radiusKm: gridResult.radiusKm,
              centerLat: gridResult.centerLat,
              centerLng: gridResult.centerLng,
              pointsJson: JSON.stringify(gridResult.points),
              avgRank: gridResult.avgRank,
              top3Pct: gridResult.top3Pct,
              providerCost: gridResult.cost,
            },
          })
          .catch(() => {});
      }

      // Record cooldown claim ONLY after the scan succeeded so failed scans don't lock out the user
      const freshTenant = await db.tenant.findUnique({ where: { id: user.tenantId }, select: { settingsJson: true } });
      const freshStored = settings(freshTenant?.settingsJson);
      await db.tenant.update({
        where: { id: user.tenantId },
        data: {
          settingsJson: JSON.stringify({
            ...freshStored,
            rankGridClaims: {
              ...(freshStored.rankGridClaims || {}),
              [claimKey]: scannedAt,
            },
            measuredGridScans: [...(freshStored.measuredGridScans || []), savedGridRecord].slice(-20),
          }),
        },
      });

      await updateTrackedKeywordRanks({
        tenantId: user.tenantId,
        keyword: gridResult.keyword,
        mapsRank: gridResult.avgRank != null ? Number(gridResult.avgRank.toFixed(1)) : null,
      });

      cache.invalidateByPrefix(`report_4tier:${user.tenantId}:`);
      invalidateRankings();

      return NextResponse.json({
        success: true,
        scan: enrichGridScan(savedGridRecord, placeId, tenant.brandProfile?.businessName || tenant.name),
        cost: gridResult.cost,
      });
    } catch (error) {
      return NextResponse.json(
        { error: error instanceof Error ? error.message : 'Maps Geo-Grid scan failed' },
        { status: 502 },
      );
    }
  }

  // 3. Organic Google Web SERP + AI Overview Citation Scan
  if (body?.mode === 'organic_serp') {
    const gate = await requireBgosEntitled(user);
    if (!gate.ok) return gate.response;

    const tenant = await db.tenant.findUnique({
      where: { id: user.tenantId },
      select: {
        id: true,
        name: true,
        slug: true,
        publicSlug: true,
        industry: true,
        city: true,
        country: true,
        website: true,
        publicProfileEnabled: true,
        claimed: true,
        settingsJson: true,
      },
    });
    if (!tenant) return NextResponse.json({ error: 'Tenant not found' }, { status: 404 });

    const customDomains = (db as any).customDomain?.findMany
      ? await (db as any).customDomain
          .findMany({ where: { tenantId: user.tenantId }, orderBy: { updatedAt: 'desc' }, take: 3 })
          .catch(() => [])
      : [];
    const verifiedCustomDomain = Array.isArray(customDomains)
      ? customDomains.find((d: any) => d.status === 'SSL_ACTIVE' || d.status === 'DNS_VERIFIED') || customDomains[0]
      : null;

    const presence = resolveBusinessPresenceMode({
      tenant: tenant as any,
      customDomain: verifiedCustomDomain
        ? { domain: verifiedCustomDomain.domain, status: verifiedCustomDomain.status }
        : null,
    });

    const explicitDomain = typeof body.targetDomain === 'string' ? body.targetDomain.trim() : '';
    const targetDomain = explicitDomain || presence.domain;
    if (!targetDomain || presence.mode === 'no_website') {
      return NextResponse.json(
        {
          error: 'Activate your free BGOS mini-site or configure your domain before scanning Google Organic web rankings.',
          code: 'NO_WEBSITE',
        },
        { status: 400 },
      );
    }

    let hasGemini = Boolean(process.env.GEMINI_API_KEY);
    if (!hasGemini) {
      try {
        const { loadAiKeyChain } = await import('@/lib/ai-client');
        const chain = await loadAiKeyChain();
        hasGemini = Array.isArray(chain?.gemini) && chain.gemini.length > 0;
      } catch {}
    }

    if (!hasGemini) {
      return NextResponse.json(
        { error: 'Configure GEMINI_API_KEY on the server before scanning Google Web & AI Overviews.' },
        { status: 503 },
      );
    }

    const keywords: string[] = Array.isArray(body.keywords)
      ? body.keywords.map((k: unknown) => String(k || '').trim()).filter(Boolean)
      : body.keyword
        ? [String(body.keyword).trim()]
        : [];

    if (keywords.length === 0 || keywords.length > 3 || keywords.some((k) => k.length > 150)) {
      return NextResponse.json(
        { error: 'Provide 1 to 3 keywords (max 150 chars each) for Organic SERP scanning.' },
        { status: 400 },
      );
    }

    const stored = settings(tenant.settingsJson);
    if (stored.organicSerpClaim?.at && Date.now() - Date.parse(stored.organicSerpClaim.at) < 12 * 60 * 60 * 1000) {
      return NextResponse.json(
        { error: 'Organic SERP scan ran within the last 12 hours. Review existing measurements or wait before rescanning.' },
        { status: 429 },
      );
    }

    try {
      const uniqueKeywords = [...new Set(keywords)];
      const scannedResults = await Promise.all(
        uniqueKeywords.map(async (kw) => {
          const res = await scanGeminiGroundedSerpFallback({
            keyword: kw,
            businessName: tenant.name || 'Business',
            targetDomain,
            city: tenant.city,
          });
          const rowId = randomUUID();
          const date = new Date().toISOString();
          return {
            id: rowId,
            date,
            ...res,
          };
        }),
      );

      let totalCost = 0;
      const results: Array<OrganicSerpScanResult & { id: string; date: string; providerMode?: string }> = [];

      for (const item of scannedResults) {
        totalCost += item.cost;
        results.push(item);

        if ((db as any).rankGridScan?.create) {
          await (db as any).rankGridScan
            .create({
              data: {
                id: item.id,
                tenantId: user.tenantId,
                scanType: 'organic_serp',
                keyword: item.keyword,
                targetDomain: item.targetDomain,
                organicRank: item.organicRank,
                aiOverviewPresent: item.aiOverviewPresent,
                aiOverviewCited: item.aiOverviewCited,
                citedDomainsJson: JSON.stringify(item.citedDomains),
                providerCost: item.cost,
              },
            })
            .catch(() => {});
        }

        await updateTrackedKeywordRanks({
          tenantId: user.tenantId,
          keyword: item.keyword,
          organicRank: item.organicRank,
          aiOverviewCited: item.aiOverviewCited,
        });
      }

      const claimedAt = new Date().toISOString();
      const freshTenant = await db.tenant.findUnique({ where: { id: user.tenantId }, select: { settingsJson: true } });
      const freshStored = settings(freshTenant?.settingsJson);
      await db.tenant.update({
        where: { id: user.tenantId },
        data: {
          settingsJson: JSON.stringify({
            ...freshStored,
            organicSerpClaim: { id: randomUUID(), at: claimedAt },
            measuredOrganicScans: [...(freshStored.measuredOrganicScans || []), ...results].slice(-30),
          }),
        },
      });

      invalidateRankings();

      return NextResponse.json({
        success: true,
        scans: results,
        cost: Number(totalCost.toFixed(4)),
      });
    } catch (error) {
      return NextResponse.json(
        { error: error instanceof Error ? error.message : 'Organic SERP scan failed' },
        { status: 502 },
      );
    }
  }

  // 4. Legacy Single-Point Scan — powered 100% by Google Places API ($0 DataForSEO fees)
  if (!getGooglePlacesApiKey()) {
    return NextResponse.json(
      { error: 'Configure GOOGLE_MAPS_SERVER_API_KEY or GOOGLE_PLACES_API_KEY on the server before scanning.' },
      { status: 503 },
    );
  }

  try {
    const searchKeywords = Array.isArray(body?.search?.keywords)
      ? body.search.keywords.map((k: unknown) => String(k || '').trim()).filter(Boolean).slice(0, 10)
      : undefined;
    const result = await scanTargetKeywordsBatch({
      tenantId: user.tenantId,
      maxAgeMs: 0,
      keywords: searchKeywords,
    });
    invalidateRankings();
    return NextResponse.json({
      success: true,
      message: 'Measured Google Maps positions saved via Google Places API',
      scannedAt: result.scannedAt,
      cost: 0,
    });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Google Places ranking scan failed' },
      { status: 502 },
    );
  }
}
