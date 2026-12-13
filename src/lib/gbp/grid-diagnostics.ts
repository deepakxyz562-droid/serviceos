export interface GeoGridPlaceDiagnostics {
  selfPrimaryType: string | null;
  selfTypes: string[];
  selfRating: number | null;
  selfReviewCount: number | null;
  topCompetitorPrimaryType: string | null;
  top3AvgRating: number | null;
  top3AvgReviews: number | null;
  categoryMismatch: boolean;
  reasons: string[];
}

function formatGooglePlaceTypeLabel(raw?: string | null): string {
  const clean = String(raw || '').trim();
  if (!clean) return '';
  return clean
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (m) => m.toUpperCase());
}

const GENERIC_GOOGLE_TYPES = new Set([
  'point_of_interest',
  'establishment',
  'service',
  'store',
  'business',
  'premise',
]);

export function analyzeSixtyPlusGap(params: {
  keyword: string;
  selfPrimaryType?: string | null;
  selfConfiguredCategory?: string | null;
  selfTypes?: string[];
  selfRating?: number | null;
  selfReviewCount?: number | null;
  competitors?: Array<{
    name?: string | null;
    category?: string | null;
    rating?: number | null;
    reviewCount?: number | null;
  }>;
}): GeoGridPlaceDiagnostics {
  const cleanTypes = (params.selfTypes || [])
    .map((t) => String(t || '').trim())
    .filter((t) => Boolean(t) && !GENERIC_GOOGLE_TYPES.has(t.toLowerCase()));

  const selfPrimaryRaw =
    String(params.selfPrimaryType || '').trim() ||
    (cleanTypes[0] ? formatGooglePlaceTypeLabel(cleanTypes[0]) : '');
  const selfPrimaryType = selfPrimaryRaw || null;

  const topList = (params.competitors || []).slice(0, 5);
  const top3 = topList.slice(0, 3);

  const ratedTop3 = top3.filter((c) => typeof c.rating === 'number' && c.rating > 0);
  const top3AvgRating =
    ratedTop3.length > 0
      ? Number((ratedTop3.reduce((s, c) => s + Number(c.rating || 0), 0) / ratedTop3.length).toFixed(1))
      : null;

  const reviewedTop3 = top3.filter((c) => typeof c.reviewCount === 'number' && c.reviewCount >= 0);
  const top3AvgReviews =
    reviewedTop3.length > 0
      ? Math.round(reviewedTop3.reduce((s, c) => s + Number(c.reviewCount || 0), 0) / reviewedTop3.length)
      : null;

  const catCounts = new Map<string, number>();
  for (const c of topList) {
    const cat = String(c.category || '').trim();
    if (!cat || cat.toLowerCase() === 'local business' || cat.toLowerCase() === 'services') continue;
    catCounts.set(cat, (catCounts.get(cat) || 0) + 1);
  }
  const topCompetitorPrimaryType =
    Array.from(catCounts.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] || null;

  const normTokens = (s: string) =>
    s
      .toLowerCase()
      .replace(/_/g, ' ')
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length >= 3 && !['the', 'and', 'for', 'near', 'best', 'top', 'in'].includes(w));

  const cleanKeywordForTarget = (raw: string) =>
    raw
      .replace(/\b(best|top|top rated|affordable|cheap|cheapest|near me|in\s+[a-z\s]+)\b/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim();

  const configuredCat = String(params.selfConfiguredCategory || '').trim();
  const targetCatText = [selfPrimaryType || '', ...cleanTypes.map(formatGooglePlaceTypeLabel)].join(' ');
  const targetTokens = new Set(normTokens(targetCatText));
  const expectedSource =
    topCompetitorPrimaryType ||
    (configuredCat && configuredCat.toLowerCase() !== 'local business' ? configuredCat : '') ||
    cleanKeywordForTarget(params.keyword) ||
    params.keyword;
  const expectedTokens = normTokens(expectedSource);

  let categoryMismatch = false;
  if (cleanTypes.length > 0 || selfPrimaryType) {
    if (expectedTokens.length > 0 && targetTokens.size > 0) {
      const hasOverlap = expectedTokens.some((tok) => targetTokens.has(tok));
      categoryMismatch = !hasOverlap;
    }
  }

  const reasons: string[] = [];
  if (categoryMismatch && selfPrimaryType) {
    const prettySelf = cleanTypes.length > 0
      ? cleanTypes.slice(0, 2).map(formatGooglePlaceTypeLabel).join(' / ')
      : selfPrimaryType;
    const expectedLabel =
      topCompetitorPrimaryType ||
      (configuredCat && configuredCat.toLowerCase() !== 'local business' ? configuredCat : '') ||
      formatGooglePlaceTypeLabel(cleanKeywordForTarget(params.keyword)) ||
      params.keyword;
    reasons.push(
      `Category mismatch: Google lists your place as ${prettySelf} instead of ${expectedLabel}.`,
    );
  }

  if (
    typeof params.selfRating === 'number' &&
    typeof top3AvgRating === 'number' &&
    typeof params.selfReviewCount === 'number' &&
    typeof top3AvgReviews === 'number' &&
    (params.selfRating + 0.5 < top3AvgRating || params.selfReviewCount * 3 < top3AvgReviews)
  ) {
    reasons.push(
      `Authority gap: ${params.selfRating.toFixed(1)}★ (${params.selfReviewCount} reviews) vs Top-3 avg ${top3AvgRating.toFixed(1)}★ (${top3AvgReviews} reviews).`,
    );
  } else if (
    typeof params.selfRating === 'number' &&
    params.selfRating > 0 &&
    params.selfRating < 4.0
  ) {
    reasons.push(
      `Rating below 4.0★ (${params.selfRating.toFixed(1)}★) limits Top-60 visibility on quality/best searches.`,
    );
  }

  return {
    selfPrimaryType,
    selfTypes: cleanTypes.slice(0, 4).map(formatGooglePlaceTypeLabel),
    selfRating: typeof params.selfRating === 'number' ? Number(params.selfRating.toFixed(1)) : null,
    selfReviewCount: typeof params.selfReviewCount === 'number' ? params.selfReviewCount : null,
    topCompetitorPrimaryType,
    top3AvgRating,
    top3AvgReviews,
    categoryMismatch,
    reasons,
  };
}

export async function fetchPlaceDiagnosticsForGrid(params: {
  apiKey: string;
  placeId: string;
  keyword: string;
  selfConfiguredCategory?: string | null;
  competitors?: Array<{
    name?: string | null;
    category?: string | null;
    rating?: number | null;
    reviewCount?: number | null;
  }>;
}): Promise<GeoGridPlaceDiagnostics | null> {
  const cleanId = params.placeId.replace(/^places\//, '').trim();
  if (!params.apiKey || !/^ChI[A-Za-z0-9_-]+$/.test(cleanId)) {
    return null;
  }

  try {
    const res = await fetch(`https://places.googleapis.com/v1/places/${encodeURIComponent(cleanId)}`, {
      headers: {
        'X-Goog-Api-Key': params.apiKey,
        'X-Goog-FieldMask': 'primaryType,primaryTypeDisplayName,types,rating,userRatingCount',
      },
      signal: AbortSignal.timeout(4500),
    });
    if (!res.ok) return null;
    const data = (await res.json().catch(() => null)) as {
      primaryType?: string;
      primaryTypeDisplayName?: { text?: string };
      types?: string[];
      rating?: number;
      userRatingCount?: number;
    } | null;
    if (!data || (typeof data !== 'object')) return null;
    if (
      !data.primaryType &&
      !data.primaryTypeDisplayName?.text &&
      !Array.isArray(data.types) &&
      typeof data.rating !== 'number'
    ) {
      return null;
    }

    return analyzeSixtyPlusGap({
      keyword: params.keyword,
      selfPrimaryType: data.primaryTypeDisplayName?.text || data.primaryType || null,
      selfConfiguredCategory: params.selfConfiguredCategory,
      selfTypes: Array.isArray(data.types) ? data.types : [],
      selfRating: typeof data.rating === 'number' ? data.rating : null,
      selfReviewCount: typeof data.userRatingCount === 'number' ? data.userRatingCount : null,
      competitors: params.competitors,
    });
  } catch {
    return null;
  }
}
