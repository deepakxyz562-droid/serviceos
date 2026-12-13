import { randomUUID } from 'node:crypto';
import { cache } from '@/lib/cache';
import { db } from '@/lib/db';
import { loadAiKeyChain } from '@/lib/ai-client';
import {
  buildGeoGridCoordinates,
  type GeoGridPointResult,
  type MapsGridScanResult,
  type OrganicSerpScanResult,
  type RankScan,
} from '@/lib/social/ranking-data';
import { prepareGoogleAccount } from '@/lib/social/google-account-helper';
import { safeParseJsonObject } from '@/lib/gbp/seo-context';
import {
  findDeepGoogleMapsCenterRank,
  findDeepGoogleMapsCenterRanksBatch,
  isDeepMapsScraperAvailable,
} from '@/lib/gbp/maps-deep-rank';
import { fetchPlaceDiagnosticsForGrid, type GeoGridPlaceDiagnostics } from '@/lib/gbp/grid-diagnostics';

export interface KeywordWinnabilityItem {
  keyword: string;
  demandSignal: string;
  nativeImpressions: number;
  inAutocomplete: boolean;
  competitionLevel: 'LOW' | 'MEDIUM' | 'HIGH';
  competitionIndex: number; // 0..100 (higher = tougher competition)
  winnabilityScore: number; // 0..100 (higher = easier/faster win)
  winnabilityTier: 'Quick Win' | 'Winnable' | 'Competitive';
  yourPlacesRank: number | null;
  top3AvgReviews: number | null;
  topCompetitorName: string | null;
  reason: string;
  checkedAt: string;
}

export function getGooglePlacesKeyInfo(): {
  key: string | null;
  keySource:
    | 'GOOGLE_PLACES_API_KEY'
    | 'GOOGLE_MAPS_SERVER_API_KEY'
    | 'GOOGLE_MAPS_API_KEY'
    | 'NEXT_PUBLIC_GOOGLE_MAPS_API_KEY'
    | 'none';
} {
  const candidates: Array<{
    name:
      | 'GOOGLE_PLACES_API_KEY'
      | 'GOOGLE_MAPS_SERVER_API_KEY'
      | 'GOOGLE_MAPS_API_KEY'
      | 'NEXT_PUBLIC_GOOGLE_MAPS_API_KEY';
    val: string | undefined;
  }> = [
    { name: 'GOOGLE_PLACES_API_KEY', val: process.env.GOOGLE_PLACES_API_KEY },
    { name: 'GOOGLE_MAPS_SERVER_API_KEY', val: process.env.GOOGLE_MAPS_SERVER_API_KEY },
    { name: 'GOOGLE_MAPS_API_KEY', val: process.env.GOOGLE_MAPS_API_KEY },
    { name: 'NEXT_PUBLIC_GOOGLE_MAPS_API_KEY', val: process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY },
  ];
  for (const c of candidates) {
    const trimmed = (c.val || '').trim();
    if (trimmed) return { key: trimmed, keySource: c.name };
  }
  return { key: null, keySource: 'none' };
}

export function getGooglePlacesApiKey(): string | null {
  return getGooglePlacesKeyInfo().key;
}

/**
 * Computes an honest Geo-Grid average rank across all sampled pins.
 * Returns null ("60+") when 0 pins rank in Top 60, and weights unranked
 * outer pins at 61 so a single lucky pin cannot masquerade as a top citywide rank.
 */
export function computeGridAvgRank(ranks: Array<number | null | undefined>): number | null {
  if (!Array.isArray(ranks) || ranks.length === 0) return null;
  let rankedCount = 0;
  let sum = 0;
  for (const r of ranks) {
    if (typeof r === 'number' && Number.isFinite(r) && r > 0 && r <= 60) {
      rankedCount += 1;
      sum += r;
    } else {
      sum += 61;
    }
  }
  if (rankedCount === 0) return null;
  const avg = Number((sum / ranks.length).toFixed(1));
  return avg > 60 ? null : avg;
}

function normalizePlaceId(id?: string | null): string {
  return (id || '').replace(/^places\//, '').trim();
}

function normalizeMatchTokens(raw?: string | null): string {
  return String(raw || '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const GENERIC_BUSINESS_STOPWORDS = new Set([
  'the',
  'and',
  'pvt',
  'ltd',
  'llp',
  'inc',
  'co',
  'services',
  'service',
  'solutions',
  'solution',
  'store',
  'shop',
  'center',
  'centre',
  'india',
]);

/**
 * Bidirectional Place ID + business name matcher that handles `places/` prefixes,
 * shortened/expanded GBP titles, and word-token overlap.
 */
export function matchesGooglePlaceListing(
  candidate: { id?: string | null; name?: string | null },
  target: { placeId?: string | null; businessName?: string | null },
): boolean {
  const targetPid = normalizePlaceId(target.placeId);
  const candPid = normalizePlaceId(candidate.id);
  if (targetPid && candPid) {
    return targetPid === candPid;
  }

  const candNorm = normalizeMatchTokens(candidate.name);
  const targetNorm = normalizeMatchTokens(target.businessName);
  if (!candNorm || !targetNorm) return false;
  if (candNorm === targetNorm) return true;

  if (
    (candNorm.length >= 6 && targetNorm.includes(candNorm)) ||
    (targetNorm.length >= 6 && candNorm.includes(targetNorm))
  ) {
    return true;
  }

  const targetTokens = targetNorm.split(' ').filter((w) => w.length >= 3 && !GENERIC_BUSINESS_STOPWORDS.has(w));
  const candTokens = new Set(candNorm.split(' ').filter((w) => w.length >= 3 && !GENERIC_BUSINESS_STOPWORDS.has(w)));
  if (targetTokens.length >= 2) {
    const overlap = targetTokens.filter((w) => candTokens.has(w)).length;
    if (overlap >= Math.min(2, targetTokens.length)) {
      return true;
    }
  }
  return false;
}

/**
 * Fetch live Google Autocomplete query suggestions for seed local terms.
 * Free public endpoint, fails open cleanly on timeout/error.
 */
export async function fetchGoogleAutocompleteSuggestions(
  seedQueries: string[],
  countryCode = 'in',
): Promise<string[]> {
  const gl = (countryCode || 'in').trim().toLowerCase().slice(0, 2) || 'in';
  const out: string[] = [];
  const seen = new Set<string>();

  await Promise.all(
    seedQueries.slice(0, 4).map(async (q) => {
      const clean = q.trim();
      if (!clean) return;
      try {
        const url = `https://suggestqueries.google.com/complete/search?client=firefox&hl=en&gl=${encodeURIComponent(
          gl,
        )}&q=${encodeURIComponent(clean)}`;
        const res = await fetch(url, { signal: AbortSignal.timeout(2500) });
        if (!res.ok) return;
        const json = (await res.json().catch(() => null)) as unknown;
        if (Array.isArray(json) && Array.isArray(json[1])) {
          for (const suggestion of json[1]) {
            const s = typeof suggestion === 'string' ? suggestion.trim().toLowerCase() : '';
            if (s && !seen.has(s)) {
              seen.add(s);
              out.push(s);
            }
          }
        }
      } catch {
        // fail open cleanly
      }
    }),
  );

  return out.slice(0, 15);
}

type PlacesSearchItem = {
  id?: string;
  name?: string;
  rating?: number;
  userRatingCount?: number;
  websiteUri?: string;
  primaryTypeDisplayName?: string;
  address?: string;
};

async function runPlacesSearchRequest(params: {
  apiKey: string;
  keyword: string;
  regionCode: string;
  centerLat?: number;
  centerLng?: number;
  radiusMeters?: number;
  useRestriction?: boolean;
  pageSize?: number;
  pageToken?: string;
}): Promise<{ places: PlacesSearchItem[]; nextPageToken?: string }> {
  const pageSize = Math.min(20, Math.max(1, params.pageSize ?? 20));
  const body: Record<string, unknown> = {
    textQuery: params.keyword,
    pageSize,
    regionCode: params.regionCode,
  };
  const hasCoords =
    typeof params.centerLat === 'number' &&
    typeof params.centerLng === 'number' &&
    Number.isFinite(params.centerLat) &&
    Number.isFinite(params.centerLng) &&
    !(params.centerLat === 0 && params.centerLng === 0);

  if (hasCoords && params.centerLat != null && params.centerLng != null) {
    const radiusM = Math.max(500, params.radiusMeters ?? 2500);
    if (params.useRestriction) {
      const halfKm = radiusM / 1000;
      const dLat = halfKm / 111.32;
      const dLng = halfKm / (111.32 * Math.max(0.2, Math.cos((params.centerLat * Math.PI) / 180)));
      body.locationRestriction = {
        rectangle: {
          low: {
            latitude: Number((params.centerLat - dLat).toFixed(6)),
            longitude: Number((params.centerLng - dLng).toFixed(6)),
          },
          high: {
            latitude: Number((params.centerLat + dLat).toFixed(6)),
            longitude: Number((params.centerLng + dLng).toFixed(6)),
          },
        },
      };
    } else {
      body.locationBias = {
        circle: {
          center: { latitude: params.centerLat, longitude: params.centerLng },
          radius: radiusM,
        },
      };
    }
  }
  if (params.pageToken) {
    body.pageToken = params.pageToken;
  }

  const res = await fetch('https://places.googleapis.com/v1/places:searchText', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Goog-Api-Key': params.apiKey,
      'X-Goog-FieldMask':
        'places.id,places.displayName,places.rating,places.userRatingCount,places.websiteUri,places.primaryTypeDisplayName,places.shortFormattedAddress,nextPageToken',
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) return { places: [] };
  const data = (await res.json().catch(() => ({}))) as { places?: any[]; nextPageToken?: string };
  const list = Array.isArray(data.places) ? data.places : [];
  return {
    places: list.map((p) => ({
      id: typeof p?.id === 'string' ? p.id : undefined,
      name: typeof p?.displayName?.text === 'string' ? p.displayName.text : undefined,
      rating: typeof p?.rating === 'number' ? p.rating : undefined,
      userRatingCount: typeof p?.userRatingCount === 'number' ? p.userRatingCount : undefined,
      websiteUri: typeof p?.websiteUri === 'string' ? p.websiteUri : undefined,
      primaryTypeDisplayName:
        typeof p?.primaryTypeDisplayName?.text === 'string' ? p.primaryTypeDisplayName.text : undefined,
      address: typeof p?.shortFormattedAddress === 'string' ? p.shortFormattedAddress : undefined,
    })),
    nextPageToken: typeof data.nextPageToken === 'string' ? data.nextPageToken : undefined,
  };
}

async function searchPlacesForKeyword(params: {
  apiKey: string;
  keyword: string;
  regionCode: string;
  centerLat?: number;
  centerLng?: number;
  radiusMeters?: number;
  maxResultCount?: number;
  useViewportRestriction?: boolean;
  maxPages?: 1 | 2 | 3;
  targetMatch?: { placeId?: string | null; businessName?: string | null };
  minPages?: number;
}): Promise<PlacesSearchItem[]> {
  const maxPages = params.maxPages ?? (params.maxResultCount && params.maxResultCount > 20 ? 3 : 1);
  const pageSize = params.maxResultCount && params.maxResultCount < 20 ? params.maxResultCount : 20;
  let useRestriction = Boolean(params.useViewportRestriction);

  const collected: PlacesSearchItem[] = [];
  const seenKeys = new Set<string>();
  const pushUniquePlaces = (items: PlacesSearchItem[]) => {
    for (const item of items) {
      const pid = normalizePlaceId(item.id);
      const key = pid || normalizeMatchTokens(item.name);
      if (!key || seenKeys.has(key)) continue;
      seenKeys.add(key);
      collected.push(item);
    }
  };
  let pageToken: string | undefined;

  for (let page = 0; page < maxPages; page++) {
    const res = await runPlacesSearchRequest({
      apiKey: params.apiKey,
      keyword: params.keyword,
      regionCode: params.regionCode,
      centerLat: params.centerLat,
      centerLng: params.centerLng,
      radiusMeters: params.radiusMeters,
      useRestriction,
      pageSize,
      pageToken,
    });
    pushUniquePlaces(res.places);

    // If strict viewport box returned fewer than 1 full page without pagination (common on edge pins),
    // also fetch a locationBias pass so nearby citywide competitors (#1-#60) are not artificially dropped.
    if (page === 0 && useRestriction && res.places.length < pageSize && !res.nextPageToken) {
      useRestriction = false;
      const widened = await runPlacesSearchRequest({
        apiKey: params.apiKey,
        keyword: params.keyword,
        regionCode: params.regionCode,
        centerLat: params.centerLat,
        centerLng: params.centerLng,
        radiusMeters: params.radiusMeters,
        useRestriction: false,
        pageSize,
      });
      pushUniquePlaces(widened.places);
      pageToken = widened.nextPageToken;
    } else {
      pageToken = res.nextPageToken;
    }

    const foundTarget =
      params.targetMatch &&
      collected.some((item) => matchesGooglePlaceListing(item, params.targetMatch!));
    const reachedMinPages = page + 1 >= (params.minPages ?? 1);
    if (!pageToken || (foundTarget && reachedMinPages)) {
      break;
    }
  }

  return collected;
}

/**
 * Evaluate candidate keywords without DataForSEO:
 * combines real Google Search Terms impressions, Google Autocomplete demand,
 * and live Google Places competitor strength to score local winnability.
 */
export async function analyzeKeywordWinnability(params: {
  tenantId: string;
  keywords: string[];
}): Promise<KeywordWinnabilityItem[]> {
  const tenant = await db.tenant.findUnique({
    where: { id: params.tenantId },
    select: {
      name: true,
      city: true,
      country: true,
      latitude: true,
      longitude: true,
      googlePlaceId: true,
      settingsJson: true,
      brandProfile: { select: { businessName: true, location: true } },
    },
  });
  if (!tenant) return [];

  const settings = safeParseJsonObject(tenant.settingsJson);
  const regionCode = (tenant.country || 'IN').toUpperCase();
  const city = (tenant.brandProfile?.location || tenant.city || '').trim();
  const businessName = (tenant.brandProfile?.businessName || tenant.name || '').trim().toLowerCase();
  const placeId = tenant.googlePlaceId || settings.activeGbpPlaceId || null;
  const selfReviews = await db.review.count({ where: { tenantId: params.tenantId } }).catch(() => 0);

  const discoveryRows: Array<{ keyword: string; count: number }> = Array.isArray(
    settings.googleDiscovery?.keywords,
  )
    ? settings.googleDiscovery.keywords
    : [];
  const nativeMap = new Map<string, number>();
  for (const row of discoveryRows) {
    if (row?.keyword) nativeMap.set(row.keyword.trim().toLowerCase(), Number(row.count) || 0);
  }

  const uniqueKeywords = Array.from(
    new Set(params.keywords.map((k) => k.trim()).filter(Boolean)),
  ).slice(0, 8);
  if (uniqueKeywords.length === 0) return [];

  const autocompletePool = await fetchGoogleAutocompleteSuggestions(
    uniqueKeywords.slice(0, 3),
    regionCode.toLowerCase(),
  );
  const autoSet = new Set(autocompletePool);

  const apiKey = getGooglePlacesApiKey();
  const nowIso = new Date().toISOString();

  const evaluated = await Promise.all(
    uniqueKeywords.map(async (keyword): Promise<KeywordWinnabilityItem> => {
      const lower = keyword.toLowerCase();
      const nativeImpressions = nativeMap.get(lower) || 0;
      const inAutocomplete =
        autoSet.has(lower) || autocompletePool.some((s) => s.includes(lower) || lower.includes(s));

      const queryWithGeo =
        city && !lower.includes(city.toLowerCase()) ? `${keyword} ${city}` : keyword;

      const places = apiKey
        ? await searchPlacesForKeyword({
            apiKey,
            keyword: queryWithGeo,
            regionCode,
            centerLat: tenant.latitude || undefined,
            centerLng: tenant.longitude || undefined,
          })
        : [];

      let yourPlacesRank: number | null = null;
      const peerPlaces: typeof places = [];

      const normalizedSelfPlaceId = normalizePlaceId(placeId);
      places.forEach((p, idx) => {
        const isSelf =
          (normalizedSelfPlaceId && normalizePlaceId(p.id) === normalizedSelfPlaceId) ||
          (businessName && p.name && p.name.toLowerCase().includes(businessName));
        if (isSelf) {
          if (yourPlacesRank === null) yourPlacesRank = idx + 1;
        } else {
          peerPlaces.push(p);
        }
      });

      const top3 = peerPlaces.slice(0, 3);
      const top3WithReviews = top3.filter((p) => typeof p.userRatingCount === 'number');
      const top3AvgReviews =
        top3WithReviews.length > 0
          ? Math.round(
              top3WithReviews.reduce((s, p) => s + (p.userRatingCount || 0), 0) /
                top3WithReviews.length,
            )
          : null;
      const top3WithWebsite = top3.filter((p) => Boolean(p.websiteUri)).length;

      // Competition difficulty from real Maps peer review threshold + websites
      let competitionIndex = 45;
      if (top3AvgReviews !== null) {
        if (top3AvgReviews < 25) competitionIndex = 24;
        else if (top3AvgReviews < 75) competitionIndex = 46;
        else if (top3AvgReviews < 200) competitionIndex = 68;
        else competitionIndex = 85;
      }
      competitionIndex = Math.min(95, competitionIndex + top3WithWebsite * 3);
      if (keyword.split(/\s+/).length >= 4) {
        competitionIndex = Math.max(15, competitionIndex - 10); // long-tail local modifier bonus
      }

      const competitionLevel: 'LOW' | 'MEDIUM' | 'HIGH' =
        competitionIndex <= 38 ? 'LOW' : competitionIndex <= 67 ? 'MEDIUM' : 'HIGH';

      // Winnability favors: active Google impressions, striking distance (#4-#12), low peer reviews vs ours
      let winnabilityScore = 100 - competitionIndex;
      if (nativeImpressions > 0) winnabilityScore += 18;
      if (inAutocomplete) winnabilityScore += 8;
      if (yourPlacesRank !== null) {
        if (yourPlacesRank <= 3) winnabilityScore += 14;
        else if (yourPlacesRank <= 10) winnabilityScore += 20; // strike zone quick win!
      }
      if (top3AvgReviews !== null && selfReviews >= top3AvgReviews) {
        winnabilityScore += 12;
      }
      winnabilityScore = Math.max(10, Math.min(98, Math.round(winnabilityScore)));

      const winnabilityTier: 'Quick Win' | 'Winnable' | 'Competitive' =
        winnabilityScore >= 68 ? 'Quick Win' : winnabilityScore >= 45 ? 'Winnable' : 'Competitive';

      const demandSignal =
        nativeImpressions > 0
          ? `${nativeImpressions} Google searches`
          : inAutocomplete
            ? 'Google Suggest match'
            : keyword.split(/\s+/).length >= 3
              ? 'High-intent long tail'
              : 'Local service query';

      let reason = '';
      if (yourPlacesRank !== null && yourPlacesRank >= 4 && yourPlacesRank <= 10) {
        reason = `Strike zone (#${yourPlacesRank} on Places) — optimize Services + Posts to break Top 3.`;
      } else if (top3AvgReviews !== null && top3AvgReviews <= 35) {
        reason = `Low barrier: Top 3 average only ${top3AvgReviews} reviews.`;
      } else if (nativeImpressions > 0) {
        reason = `Customers already find you ${nativeImpressions} times — reinforce in Services & Landing Page.`;
      } else if (top3AvgReviews !== null) {
        reason = `Top 3 average ${top3AvgReviews} reviews${selfReviews >= top3AvgReviews ? ' (you match or beat them)' : ''}.`;
      } else {
        reason = inAutocomplete
          ? 'Real buyer autocomplete query with local intent.'
          : 'Targeted local buyer phrase.';
      }

      return {
        keyword,
        demandSignal,
        nativeImpressions,
        inAutocomplete,
        competitionLevel,
        competitionIndex,
        winnabilityScore,
        winnabilityTier,
        yourPlacesRank,
        top3AvgReviews,
        topCompetitorName: peerPlaces[0]?.name || null,
        reason,
        checkedAt: nowIso,
      };
    }),
  );

  // Cache evaluations into settingsJson so keyword-plan & AI tools reuse them fast
  try {
    const existingCache: Record<string, KeywordWinnabilityItem> =
      settings.keywordWinnabilityCache && typeof settings.keywordWinnabilityCache === 'object'
        ? { ...settings.keywordWinnabilityCache }
        : {};
    for (const item of evaluated) {
      existingCache[item.keyword.toLowerCase()] = item;
    }
    await db.tenant.update({
      where: { id: params.tenantId },
      data: {
        settingsJson: JSON.stringify({
          ...settings,
          keywordWinnabilityCache: existingCache,
        }),
      },
    });
  } catch {}

  return evaluated.sort((a, b) => b.winnabilityScore - a.winnabilityScore);
}

/**
 * 100% DataForSEO-free 3x3 / 5x5 Area Grid powered by Google Places API (New)
 * using per-pin locationBias circles. Zero proxies, zero CAPTCHAs.
 */
export async function scanPlacesGridFallback(params: {
  keyword: string;
  placeId: string;
  businessName?: string;
  businessCategory?: string | null;
  centerLat: number;
  centerLng: number;
  gridSize?: 3 | 5;
  radiusKm?: number;
  regionCode?: string;
}): Promise<MapsGridScanResult & { providerMode: 'places_area_grid' }> {
  const apiKey = getGooglePlacesApiKey();
  if (!apiKey) {
    throw new Error('Configure GOOGLE_PLACES_API_KEY or GOOGLE_MAPS_SERVER_API_KEY on the server');
  }

  const normalizedTargetPlaceId = normalizePlaceId(params.placeId);
  const gridSize: 3 | 5 = params.gridSize === 5 ? 5 : 3;
  const radiusKm = Math.min(25, Math.max(0.5, Number(params.radiusKm) || 3));
  const coords = buildGeoGridCoordinates(params.centerLat, params.centerLng, gridSize, radiusKm, 15);
  const keyword = params.keyword.trim();
  const pinRadiusMeters = Math.max(1500, Math.round(radiusKm * 750));
  const points: GeoGridPointResult[] = [];

  const BATCH_SIZE = 5;
  for (let i = 0; i < coords.length; i += BATCH_SIZE) {
    const batch = coords.slice(i, i + BATCH_SIZE);
    const settled = await Promise.all(
      batch.map(async (pt) => {
        const list = await searchPlacesForKeyword({
          apiKey,
          keyword,
          regionCode: params.regionCode || 'IN',
          centerLat: pt.lat,
          centerLng: pt.lng,
          radiusMeters: pinRadiusMeters,
          useViewportRestriction: true,
          maxPages: 3,
          minPages: 3,
          targetMatch: {
            placeId: normalizedTargetPlaceId,
            businessName: params.businessName,
          },
        });
        const matchIdx = list.findIndex((item) =>
          matchesGooglePlaceListing(item, {
            placeId: normalizedTargetPlaceId,
            businessName: params.businessName,
          }),
        );
        const top = list[0];
        const topCompetitors = list
          .filter((item) => typeof item?.name === 'string' && item.name.trim())
          .slice(0, 60)
          .map((item, idx) => ({
            rank: idx + 1,
            placeId: item.id || null,
            name: String(item.name).trim(),
            rating: typeof item.rating === 'number' ? item.rating : null,
            reviewCount: typeof item.userRatingCount === 'number' ? item.userRatingCount : null,
            category: item.primaryTypeDisplayName || null,
            address: item.address || null,
          }));
        return {
          ...pt,
          rank: matchIdx >= 0 ? matchIdx + 1 : null,
          topCompetitorName: top?.name || null,
          topCompetitorRating: top?.rating ?? null,
          topCompetitors,
        } satisfies GeoGridPointResult;
      }),
    );
    points.push(...settled);
  }

  const ranked = points.filter((p) => p.rank != null && p.rank > 0 && p.rank <= 60).map((p) => p.rank as number);
  // Weight unranked pins at 61 so single-pin noise never masks citywide 60+ rank
  const avgRank = computeGridAvgRank(points.map((p) => p.rank));
  const top3Count = ranked.filter((r) => r <= 3).length;
  const top3Pct = Math.round((top3Count / points.length) * 100);

  const centerIdx = Math.floor(gridSize / 2);
  const centerPoint = points.find((pt) => pt.row === centerIdx && pt.col === centerIdx);
  const centerOutsideTop60 = !centerPoint || centerPoint.rank == null || centerPoint.rank > 60;

  // When citywide Geo-Grid or center pin is 60+, run 1 tight 1 km neighborhood check + Playwright deep center scan + Place diagnostics
  let local1kmRank: number | null | undefined = undefined;
  let deepCenterRank: number | null | undefined = undefined;
  let deepTotalScanned: number | null | undefined = undefined;
  let deepScanStatus: MapsGridScanResult['deepScanStatus'] = undefined;
  let placeDiagnostics: GeoGridPlaceDiagnostics | null | undefined = undefined;
  if (avgRank === null || centerOutsideTop60) {
    try {
      const localList = await searchPlacesForKeyword({
        apiKey,
        keyword,
        regionCode: params.regionCode || 'IN',
        centerLat: params.centerLat,
        centerLng: params.centerLng,
        radiusMeters: 1000,
        useViewportRestriction: false,
        maxPages: 3,
        minPages: 3,
        targetMatch: {
          placeId: normalizedTargetPlaceId,
          businessName: params.businessName,
        },
      });
      const localIdx = localList.findIndex((item) =>
        matchesGooglePlaceListing(item, {
          placeId: normalizedTargetPlaceId,
          businessName: params.businessName,
        }),
      );
      local1kmRank = localIdx >= 0 && localIdx + 1 <= 60 ? localIdx + 1 : null;
    } catch {
      local1kmRank = null;
    }

    const centerComps = points.find((pt) => pt.topCompetitors?.length)?.topCompetitors || [];
    const runDeepScraper = process.env.ENABLE_DEEP_MAPS_SCRAPER === '1';
    const [deep, diag] = await Promise.all([
      runDeepScraper && params.businessName?.trim()
        ? findDeepGoogleMapsCenterRank({
            keyword,
            businessName: params.businessName,
            placeId: normalizedTargetPlaceId,
            centerLat: params.centerLat,
            centerLng: params.centerLng,
            maxResults: 250,
            timeoutMs: 38000,
            isMatch: (cand) =>
              matchesGooglePlaceListing(cand, {
                placeId: normalizedTargetPlaceId,
                businessName: params.businessName,
              }),
          }).catch(() => ({ rank: null, totalScanned: 0, source: 'error' as const }))
        : Promise.resolve({ rank: null, totalScanned: 0, source: 'unavailable' as const }),
      fetchPlaceDiagnosticsForGrid({
        apiKey,
        placeId: normalizedTargetPlaceId,
        keyword,
        selfConfiguredCategory: params.businessCategory,
        competitors: centerComps,
      }).catch(() => null),
    ]);
    deepScanStatus = deep.source;
    deepTotalScanned = deep.totalScanned;
    if (deep.source === 'playwright_maps') {
      deepCenterRank = deep.rank;
    }
    placeDiagnostics = diag;
  }

  return {
    keyword,
    placeId: params.placeId,
    gridSize,
    radiusKm,
    centerLat: params.centerLat,
    centerLng: params.centerLng,
    avgRank,
    top3Pct,
    rankedPoints: ranked.length,
    totalPoints: points.length,
    points,
    cost: 0,
    local1kmRank,
    deepCenterRank,
    deepTotalScanned,
    deepScanStatus,
    placeDiagnostics,
    providerMode: 'places_area_grid',
  };
}

/**
 * DataForSEO-free Organic Web + Google Search Grounding check using GEMINI_API_KEY
 * (`tools: [{ google_search: {} }]`). Checks whether Google Search Grounding cites target domain.
 */
export async function scanGeminiGroundedSerpFallback(params: {
  keyword: string;
  businessName: string;
  targetDomain: string;
  city?: string | null;
}): Promise<OrganicSerpScanResult & { providerMode: 'gemini_grounded_search' }> {
  const keyChain = await loadAiKeyChain().catch(() => ({ gemini: [] as string[] }));
  const firstGeminiKey = Array.isArray(keyChain.gemini) ? keyChain.gemini[0] : undefined;
  const geminiKey =
    (typeof firstGeminiKey === 'string' ? firstGeminiKey : firstGeminiKey?.plaintext) ||
    process.env.GEMINI_API_KEY ||
    '';
  if (!geminiKey) {
    throw new Error('Configure GEMINI_API_KEY on the server to run free Google Search Grounding checks.');
  }

  const cleanTarget = params.targetDomain.toLowerCase().replace(/^www\./, '').trim();
  const promptText = params.city
    ? `Top websites and businesses for "${params.keyword}" in ${params.city}. Include official website links.`
    : `Top websites and businesses for "${params.keyword}". Include official website links.`;

  const res = await fetch(
    'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent',
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': geminiKey,
      },
      body: JSON.stringify({
        contents: [{ parts: [{ text: promptText }] }],
        tools: [{ google_search: {} }],
      }),
      signal: AbortSignal.timeout(20000),
    },
  );

  if (!res.ok) {
    throw new Error(`Gemini Grounded Search HTTP ${res.status}`);
  }

  const json: any = await res.json().catch(() => ({}));
  const cand = json?.candidates?.[0];
  const parts: any[] = Array.isArray(cand?.content?.parts) ? cand.content.parts : [];
  const text = parts.map((p) => p?.text || '').join('\n');
  const chunks: any[] = Array.isArray(cand?.groundingMetadata?.groundingChunks)
    ? cand.groundingMetadata.groundingChunks
    : [];

  const citedDomainsSet = new Set<string>();
  let matchedUrl: string | null = null;
  let aiOverviewCited = false;
  let inferredPos: number | null = null;

  chunks.forEach((c, idx) => {
    const uri = typeof c?.web?.uri === 'string' ? c.web.uri : '';
    const title = typeof c?.web?.title === 'string' ? c.web.title : '';
    if (!uri) return;
    try {
      const host = new URL(uri).hostname.toLowerCase().replace(/^www\./, '');
      citedDomainsSet.add(host);
      if (host === cleanTarget || host.endsWith(`.${cleanTarget}`)) {
        aiOverviewCited = true;
        matchedUrl = uri;
        if (inferredPos === null) inferredPos = idx + 1;
      }
    } catch {}
    if (!aiOverviewCited && title.toLowerCase().includes(params.businessName.toLowerCase())) {
      aiOverviewCited = true;
    }
  });

  if (!aiOverviewCited && text.toLowerCase().includes(cleanTarget)) {
    aiOverviewCited = true;
  }

  return {
    keyword: params.keyword,
    targetDomain: cleanTarget,
    organicRank: inferredPos,
    matchedUrl,
    aiOverviewPresent: chunks.length > 0,
    aiOverviewCited,
    citedDomains: Array.from(citedDomainsSet).slice(0, 12),
    topCompetitorDomains: Array.from(citedDomainsSet)
      .filter((d) => d !== cleanTarget && !d.endsWith(`.${cleanTarget}`))
      .slice(0, 8),
    cost: 0,
    providerMode: 'gemini_grounded_search',
  };
}

/**
 * Batch-measure Google Maps average ranks (1 decimal, 21.0 when outside top 20)
 * across up to 10 targeted keywords for a tenant using a fast 5-point area sample.
 * Saves a RankScan snapshot in Tenant.settingsJson.measuredRankScans and updates
 * TrackedKeyword.mapsRank so Performance & Growth Reports show real Rank + (Change).
 */
export async function scanTargetKeywordsBatch(params: {
  tenantId: string;
  maxAgeMs?: number;
  keywords?: string[];
}): Promise<{
  skipped?: boolean;
  scannedAt: string;
  placeId: string;
  keywords: Array<{ keyword: string; rank: number | null; rankChange: number | null }>;
}> {
  const apiKey = getGooglePlacesApiKey();
  if (!apiKey) {
    throw new Error('Configure GOOGLE_PLACES_API_KEY or GOOGLE_MAPS_SERVER_API_KEY on the server');
  }

  const tenant = await db.tenant.findUnique({
    where: { id: params.tenantId },
    select: {
      id: true,
      name: true,
      city: true,
      address: true,
      country: true,
      industry: true,
      latitude: true,
      longitude: true,
      googlePlaceId: true,
      settingsJson: true,
      brandProfile: { select: { businessName: true, industry: true, location: true } },
    },
  });
  if (!tenant) throw new Error('Tenant not found');

  const stored = safeParseJsonObject(tenant.settingsJson);
  const lastBatchAt = typeof stored.lastBatchKeywordRankScanAt === 'string'
    ? Date.parse(stored.lastBatchKeywordRankScanAt)
    : NaN;
  if (
    params.maxAgeMs &&
    Number.isFinite(lastBatchAt) &&
    Date.now() - lastBatchAt < params.maxAgeMs
  ) {
    return {
      skipped: true,
      scannedAt: stored.lastBatchKeywordRankScanAt,
      placeId: tenant.googlePlaceId || stored.activeGbpPlaceId || '',
      keywords: [],
    };
  }

  const googleAccount = await prepareGoogleAccount(params.tenantId).catch(() => null);
  const accountMeta = googleAccount?.metadata
    ? typeof googleAccount.metadata === 'string'
      ? safeParseJsonObject(googleAccount.metadata)
      : (googleAccount.metadata as Record<string, any>)
    : {};

  let placeId =
    normalizePlaceId(stored?.rankSearch?.placeId) ||
    normalizePlaceId(stored?.activeGbpPlaceId) ||
    normalizePlaceId(tenant.googlePlaceId) ||
    normalizePlaceId(accountMeta?.placeId) ||
    '';

  const parsedLocCoords =
    typeof stored?.rankSearch?.location === 'string'
      ? stored.rankSearch.location.split(',').map((s: string) => Number(s.trim()))
      : [];

  let centerLat =
    typeof tenant.latitude === 'number' && Number.isFinite(tenant.latitude) && tenant.latitude !== 0
      ? tenant.latitude
      : typeof accountMeta?.latlng?.latitude === 'number'
        ? accountMeta.latlng.latitude
        : Number.isFinite(parsedLocCoords[0]) && parsedLocCoords[0] !== 0
          ? parsedLocCoords[0]
          : NaN;
  let centerLng =
    typeof tenant.longitude === 'number' && Number.isFinite(tenant.longitude) && tenant.longitude !== 0
      ? tenant.longitude
      : typeof accountMeta?.latlng?.longitude === 'number'
        ? accountMeta.latlng.longitude
        : Number.isFinite(parsedLocCoords[1]) && parsedLocCoords[1] !== 0
          ? parsedLocCoords[1]
          : NaN;

  const regionCode = (tenant.country || 'IN').toUpperCase();
  const bizName = (stored?.activeGbpTitle || tenant.brandProfile?.businessName || tenant.name || '').trim();
  const locText = (stored?.activeGbpAddress || tenant.address || tenant.brandProfile?.location || tenant.city || '').trim();

  if (!placeId || !Number.isFinite(centerLat) || !Number.isFinite(centerLng) || (centerLat === 0 && centerLng === 0)) {
    const candidateQueries = Array.from(
      new Set(
        [`${bizName} ${locText}`.trim(), tenant.city ? `${bizName} ${tenant.city}`.trim() : '', bizName].filter(Boolean),
      ),
    );
    for (const query of candidateQueries) {
      const res = await fetch('https://places.googleapis.com/v1/places:searchText', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Goog-Api-Key': apiKey,
          'X-Goog-FieldMask': 'places.id,places.location',
        },
        body: JSON.stringify({ textQuery: query, maxResultCount: 1, regionCode }),
        signal: AbortSignal.timeout(7000),
      }).catch(() => null);
      if (res?.ok) {
        const json = (await res.json().catch(() => ({}))) as { places?: Array<any> };
        const top = json.places?.[0];
        if (!placeId && typeof top?.id === 'string') placeId = normalizePlaceId(top.id);
        if (!Number.isFinite(centerLat) && typeof top?.location?.latitude === 'number') {
          centerLat = top.location.latitude;
        }
        if (!Number.isFinite(centerLng) && typeof top?.location?.longitude === 'number') {
          centerLng = top.location.longitude;
        }
        if (placeId && Number.isFinite(centerLat) && Number.isFinite(centerLng)) break;
      }
    }
  }

  if (!placeId || !Number.isFinite(centerLat) || !Number.isFinite(centerLng) || (centerLat === 0 && centerLng === 0)) {
    throw new Error('Business coordinates or Google Place ID missing. Save your location first.');
  }

  // Persist resolved coordinates on Tenant if newly resolved
  if (!tenant.googlePlaceId || !tenant.latitude || !tenant.longitude) {
    await db.tenant
      .update({
        where: { id: params.tenantId },
        data: {
          googlePlaceId: tenant.googlePlaceId || placeId,
          latitude: tenant.latitude || centerLat,
          longitude: tenant.longitude || centerLng,
        } as any,
      })
      .catch(() => {});
  }

  // Build up to 10 targeted keywords (explicit -> TrackedKeyword -> GBP Search Terms -> category fallback)
  const trackedRows = (db as any).trackedKeyword?.findMany
    ? await (db as any).trackedKeyword
        .findMany({
          where: { tenantId: params.tenantId },
          select: { keyword: true, mapsRank: true },
          orderBy: { position: 'asc' },
          take: 10,
        })
        .catch(() => [])
    : [];

  const targetList: string[] = [];
  const seen = new Set<string>();
  const addKw = (raw?: string | null) => {
    const clean = (raw || '').trim();
    const key = clean.toLowerCase();
    if (!clean || seen.has(key) || targetList.length >= 10) return;
    seen.add(key);
    targetList.push(clean);
  };

  if (Array.isArray(params.keywords)) params.keywords.forEach(addKw);
  for (const tr of trackedRows) addKw(tr?.keyword);
  if (Array.isArray(stored.trackedKeywords)) {
    for (const st of stored.trackedKeywords) addKw(st?.keyword);
  }
  if (Array.isArray(stored.googleDiscovery?.keywords)) {
    for (const dk of stored.googleDiscovery.keywords) addKw(dk?.keyword);
  }

  const rawCat = (stored.activeGbpCategory || tenant.brandProfile?.industry || tenant.industry || tenant.name || 'Local Service').trim();
  const cat = /services|^other$/i.test(rawCat) ? (tenant.name || rawCat) : rawCat;
  const cityLabel = tenant.city ? ` in ${tenant.city}` : ' near me';
  [
    `${cat} near me`,
    `best ${cat}${cityLabel}`,
    `top rated ${cat} near me`,
    `${cat}${cityLabel}`,
    `affordable ${cat} near me`,
  ].forEach(addKw);

  if (targetList.length === 0) {
    throw new Error('Add at least one target keyword first.');
  }

  // Sample 5 neighborhood points (4 corners + center) aligned with 3km Geo-Grid radius
  const allCoords = buildGeoGridCoordinates(centerLat, centerLng, 3, 3, 15);
  const sampleCoords = [allCoords[4], allCoords[0], allCoords[2], allCoords[6], allCoords[8]].filter(Boolean);

  const existingScans: RankScan[] = Array.isArray(stored.measuredRankScans)
    ? stored.measuredRankScans
    : [];

  const findPreviousRank = (kwLower: string): number | null => {
    for (let i = existingScans.length - 1; i >= 0; i--) {
      const m = existingScans[i]?.keywords?.find((k) => k?.keyword?.toLowerCase() === kwLower);
      if (typeof m?.rank === 'number' && m.rank > 0 && m.rank <= 60) return m.rank;
    }
    const dbTr = trackedRows.find((r: any) => String(r?.keyword || '').toLowerCase() === kwLower);
    if (typeof dbTr?.mapsRank === 'number' && dbTr.mapsRank > 0 && dbTr.mapsRank <= 60) return dbTr.mapsRank;
    return null;
  };

  const scanResults: Array<{
    keyword: string;
    rank: number | null;
    rankChange: number | null;
    deepCenterRank?: number | null;
  }> = [];
  for (const keyword of targetList) {
    const pointRanks = await Promise.all(
      sampleCoords.map(async (pt) => {
        const list = await searchPlacesForKeyword({
          apiKey,
          keyword,
          regionCode,
          centerLat: pt.lat,
          centerLng: pt.lng,
          radiusMeters: 2500,
          useViewportRestriction: false,
          maxPages: 3,
          minPages: 3,
          targetMatch: {
            placeId,
            businessName: bizName,
          },
        }).catch(() => []);
        const matchIdx = list.findIndex((item) =>
          matchesGooglePlaceListing(item, {
            placeId,
            businessName: bizName,
          }),
        );
        return matchIdx >= 0 ? matchIdx + 1 : null;
      }),
    );

    const avgRank = computeGridAvgRank(pointRanks);
    const prev = findPreviousRank(keyword.toLowerCase());
    const rankChange = prev != null && avgRank != null ? Number((prev - avgRank).toFixed(1)) : null;
    scanResults.push({ keyword, rank: avgRank, rankChange });
  }

  // Run one shared headless Chromium session to resolve deep #61-#250 center ranks for any 60+ keywords
  const sixtyPlusKeywords = scanResults.filter((r) => r.rank === null).map((r) => r.keyword);
  if (sixtyPlusKeywords.length > 0 && bizName && isDeepMapsScraperAvailable()) {
    const deepBatch = await findDeepGoogleMapsCenterRanksBatch({
      keywords: sixtyPlusKeywords,
      businessName: bizName,
      placeId,
      centerLat,
      centerLng,
      maxResults: 200,
      perKeywordTimeoutMs: 22000,
      isMatch: (cand) => matchesGooglePlaceListing(cand, { placeId, businessName: bizName }),
    }).catch(() => ({} as Record<string, { rank: number | null }>));

    for (const item of scanResults) {
      const hit = deepBatch[item.keyword.toLowerCase()];
      if (hit && typeof hit.rank === 'number' && hit.rank > 0) {
        item.deepCenterRank = hit.rank;
      }
    }
  }

  const scannedAt = new Date().toISOString();
  const coordStr = `${centerLat},${centerLng},15z`;
  const newScan: RankScan = {
    id: randomUUID(),
    date: scannedAt,
    provider: 'google_places',
    placeId,
    location: coordStr,
    cost: 0,
    keywords: scanResults.map((r) => ({
      keyword: r.keyword,
      rank: r.rank,
      ...(typeof r.deepCenterRank === 'number' ? { deepCenterRank: r.deepCenterRank } : {}),
    })),
  };

  // Refresh settings & persist snapshot + TrackedKeyword.mapsRank
  const freshTenant = await db.tenant
    .findUnique({ where: { id: params.tenantId }, select: { settingsJson: true } })
    .catch(() => null);
  const freshStored = safeParseJsonObject(freshTenant?.settingsJson || tenant.settingsJson);

  if (Array.isArray(freshStored.trackedKeywords)) {
    const rankByLower = new Map(scanResults.map((r) => [r.keyword.toLowerCase(), r.rank]));
    freshStored.trackedKeywords = freshStored.trackedKeywords.map((tk: any) => {
      const kLower = String(tk?.keyword || '').toLowerCase();
      if (rankByLower.has(kLower)) {
        return { ...tk, mapsRank: rankByLower.get(kLower), lastCheckedAt: scannedAt };
      }
      return tk;
    });
  }

  await db.tenant.update({
    where: { id: params.tenantId },
    data: {
      settingsJson: JSON.stringify({
        ...freshStored,
        lastBatchKeywordRankScanAt: scannedAt,
        measuredRankScans: [...existingScans, newScan].slice(-60),
      }),
    },
  });

  if ((db as any).trackedKeyword?.updateMany) {
    for (const r of scanResults) {
      const whereClause = {
        tenantId: params.tenantId,
        keyword: { equals: r.keyword, mode: 'insensitive' },
      };
      const checkedAt = new Date(scannedAt);
      try {
        await (db as any).trackedKeyword.updateMany({
          where: whereClause,
          data: { mapsRank: r.rank, lastCheckedAt: checkedAt },
        });
      } catch {
        // PostgreSQL TrackedKeyword.mapsRank is Int? — fall back to rounded integer if decimal rejected
        if (typeof r.rank === 'number' && Number.isFinite(r.rank)) {
          await (db as any).trackedKeyword
            .updateMany({
              where: whereClause,
              data: { mapsRank: Math.round(r.rank), lastCheckedAt: checkedAt },
            })
            .catch(() => {});
        }
      }
    }
  }

  // Bust cached 4-tier growth report snapshots so Growth Action Report immediately sees updated ranks
  cache.invalidateByPrefix(`report_4tier:${params.tenantId}:`);

  return {
    skipped: false,
    scannedAt,
    placeId,
    keywords: scanResults,
  };
}
