import { NextRequest, NextResponse } from 'next/server';
import { cache } from '@/lib/cache';
import { RateLimiter, applyRateLimit, rateLimitResponse } from '@/lib/rate-limit';
import {
  getGooglePlacesKeyInfo,
  matchesGooglePlaceListing,
} from '@/lib/gbp/keyword-planner-free';
import { isFoodBusinessCategory } from '@/lib/gbp/business-type';

export const dynamic = 'force-dynamic';

const publicAuditLimiter = new RateLimiter(60_000, 30);

interface RawPlaceV1 {
  id?: string;
  displayName?: { text?: string };
  rating?: number;
  userRatingCount?: number;
  websiteUri?: string;
  primaryTypeDisplayName?: { text?: string };
  formattedAddress?: string;
  nationalPhoneNumber?: string;
  googleMapsUri?: string;
  regularOpeningHours?: { weekdayDescriptions?: string[] };
  photos?: Array<{ name?: string }>;
  location?: { latitude?: number; longitude?: number };
  types?: string[];
}

export type PublicAuditStatus =
  | 'matched'
  | 'multiple_matches'
  | 'not_found'
  | 'partial_results'
  | 'api_error';

export interface PublicAuditCandidate {
  placeId: string;
  name: string;
  address?: string;
  category?: string;
  rating: number | null;
  reviewCount: number;
  googleMapsUri?: string;
}

export interface PublicAuditDiagnosticItem {
  title: string;
  badge: string;
  status: 'critical' | 'warning' | 'good' | 'unassessed';
  text: string;
  fixLabel: string;
  fixNote: string;
  bgosFeature: string;
}

export interface PublicCompetitorBenchmark {
  rank: number;
  name: string;
  rating: number | null;
  reviewCount: number;
  category?: string;
  hasWebsite?: boolean;
  googleMapsUri?: string;
}

export interface PublicAuditResponse {
  auditStatus: PublicAuditStatus;
  isLivePlacesData: boolean;
  source: 'google_places' | 'google_places_competitors_only' | 'unavailable';
  mode: 'audit' | 'rank';
  biz: string;
  city: string;
  country?: string;
  keyword?: string;
  placeId?: string;
  category?: string;
  isFoodBusiness: boolean;
  address?: string;
  phone?: string;
  websiteUri?: string;
  googleMapsUri?: string;
  reviewLink?: string;
  rating: number | null;
  reviewCount: number | null;
  photoCount: number;
  hasHours: boolean;
  score: number;
  rank: number | null;
  rankText: string;
  ratingText: string;
  completeText: string;
  missedText: string;
  candidates?: PublicAuditCandidate[];
  benchmarks?: {
    top3AverageRating: number | null;
    top3AverageReviews: number | null;
    reviewCountDifference: number | null;
    competitorsWithWebsite: number;
    totalCompetitorsSampled: number;
  };
  methodology?: {
    provider: string;
    searchType: string;
    resultDepth: number;
    searchedAt: string;
    queryUsed: string;
    limitations: string[];
  };
  competitors: PublicCompetitorBenchmark[];
  diagnostics: PublicAuditDiagnosticItem[];
}

async function searchPlacesV1(params: {
  apiKey: string;
  textQuery: string;
  pageSize?: number;
  centerLat?: number;
  centerLng?: number;
  radiusMeters?: number;
}): Promise<RawPlaceV1[]> {
  const body: Record<string, unknown> = {
    textQuery: params.textQuery,
    pageSize: Math.min(20, Math.max(1, params.pageSize ?? 5)),
  };
  if (
    typeof params.centerLat === 'number' &&
    typeof params.centerLng === 'number' &&
    Number.isFinite(params.centerLat) &&
    Number.isFinite(params.centerLng)
  ) {
    body.locationBias = {
      circle: {
        center: { latitude: params.centerLat, longitude: params.centerLng },
        radius: params.radiusMeters ?? 5000,
      },
    };
  }

  const res = await fetch('https://places.googleapis.com/v1/places:searchText', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Goog-Api-Key': params.apiKey,
      'X-Goog-FieldMask':
        'places.id,places.displayName,places.rating,places.userRatingCount,places.websiteUri,places.primaryTypeDisplayName,places.formattedAddress,places.nationalPhoneNumber,places.regularOpeningHours,places.photos,places.googleMapsUri,places.location,places.types',
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(9000),
  });
  if (!res.ok) return [];
  const json = (await res.json().catch(() => ({}))) as { places?: RawPlaceV1[] };
  return Array.isArray(json.places) ? json.places : [];
}

function buildDiagnosticsFromAudit(input: {
  biz: string;
  city: string;
  category?: string;
  isFoodBusiness: boolean;
  rating: number | null;
  reviewCount: number | null;
  hasWebsite: boolean;
  hasHours: boolean;
  hasPhone: boolean;
  photoCount: number;
  rank: number | null;
  score: number;
}): PublicAuditDiagnosticItem[] {
  const slug = input.biz.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'business';
  const reviewVolume = input.reviewCount ?? 0;
  const reviewOk = (input.rating ?? 0) >= 4.4 && reviewVolume >= 40;

  const items: PublicAuditDiagnosticItem[] = [
    {
      title: 'Review Velocity & 12s Replies',
      badge: reviewOk ? 'Strong Signal' : 'Opportunity',
      status: reviewOk ? 'good' : 'critical',
      text:
        input.rating != null
          ? `Rated ${input.rating.toFixed(1)}★ (${reviewVolume} reviews). Consistent review generation and fast owner replies strengthen customer trust.`
          : 'No rating data observed yet. Consistent 5★ review collection & fast AI replies help build local trust.',
      fixLabel: 'AI Review Management',
      fixNote: 'Review Agent auto-replies 24/7 with neighborhood keywords.',
      bgosFeature: 'AI Review Management',
    },
    {
      title: input.isFoodBusiness ? 'Google Food Menu & Photos' : 'Profile Completeness & Media',
      badge: input.hasHours && input.photoCount >= 5 ? 'Observed' : 'Recommended',
      status: input.hasHours && input.photoCount >= 5 ? 'good' : 'warning',
      text: input.isFoodBusiness
        ? `${input.photoCount} storefront photos & ${input.hasHours ? 'hours listed' : 'hours not returned'}. Syncing a Google Food Menu unlocks dish search visibility.`
        : `${input.photoCount} storefront photos & ${input.hasHours ? 'hours listed' : 'hours not returned'}. Regular photos and Google updates keep your profile active.`,
      fixLabel: 'Social & Google Post Scheduler',
      fixNote: input.isFoodBusiness
        ? 'Restaurant Menu Manager syncs dishes & QR ordering links.'
        : 'Poster Studio schedules weekly offers & geo-tagged photos.',
      bgosFeature: 'Social & Google Post Scheduler',
    },
    {
      title: 'Local Keyword & Map Visibility',
      badge: input.rank != null && input.rank <= 3 ? 'In Top 3 Snapshot' : 'Opportunity',
      status: input.rank != null && input.rank <= 3 ? 'good' : 'warning',
      text:
        input.rank != null
          ? `Observed at #${input.rank} in this single-point "${input.category || 'local'}" snapshot around ${input.city}. Rankings vary by neighborhood and searcher location.`
          : `Not observed in the top 20 results for this single-point "${input.category || 'local'}" snapshot in ${input.city}.`,
      fixLabel: 'Local Rank Tracker',
      fixNote: 'Track multi-point local rankings and category relevance over time.',
      bgosFeature: 'Local Rank Tracker',
    },
    {
      title: 'Direct Website & Enquiry Capture',
      badge: input.hasWebsite && input.hasPhone ? 'Connected' : 'Not Assessed / Unlisted',
      status: input.hasWebsite && input.hasPhone ? 'good' : 'unassessed',
      text: input.hasWebsite
        ? `Website URL observed on this profile (${input.hasPhone ? 'phone listed' : 'phone not returned'}). Pair Maps traffic with instant bgos.site/${slug} lead capture.`
        : `No website URL was returned in this Places record. Verify your website link in GBP or launch bgos.site/${slug} with QR & WhatsApp capture.`,
      fixLabel: 'Omnichannel Inbox',
      fixNote: 'Capture website chat, WhatsApp, and Google enquiries in one inbox.',
      bgosFeature: 'Omnichannel Inbox',
    },
  ];

  return items;
}

function buildHonestUnavailableAudit(params: {
  biz: string;
  city: string;
  country?: string;
  keyword?: string;
  mode: 'audit' | 'rank';
  status: 'not_found' | 'api_error';
  competitors?: PublicCompetitorBenchmark[];
  queryUsed?: string;
  resultDepth?: number;
}): PublicAuditResponse {
  const { biz, city, country, keyword, mode, status, competitors = [], queryUsed = '', resultDepth = 0 } = params;
  const top3 = competitors.slice(0, 3);
  const ratedTop3 = top3.filter((c) => typeof c.rating === 'number') as Array<PublicCompetitorBenchmark & { rating: number }>;
  const top3AvgRating =
    ratedTop3.length > 0
      ? Number((ratedTop3.reduce((s, c) => s + c.rating, 0) / ratedTop3.length).toFixed(1))
      : null;
  const top3AvgReviews =
    top3.length > 0
      ? Math.round(top3.reduce((s, c) => s + (c.reviewCount || 0), 0) / top3.length)
      : null;

  return {
    auditStatus: status,
    isLivePlacesData: competitors.length > 0,
    source: competitors.length > 0 ? 'google_places_competitors_only' : 'unavailable',
    mode,
    biz,
    city,
    country,
    keyword,
    isFoodBusiness: isFoodBusinessCategory(biz),
    rating: null,
    reviewCount: null,
    photoCount: 0,
    hasHours: false,
    score: 0,
    rank: null,
    rankText:
      status === 'api_error'
        ? 'Places API temporarily unavailable'
        : 'Business not matched in this search',
    ratingText: 'Not matched on Google Places',
    completeText: 'Not assessed (business not matched)',
    missedText: 'Select or refine business name to assess',
    benchmarks: {
      top3AverageRating: top3AvgRating,
      top3AverageReviews: top3AvgReviews,
      reviewCountDifference: null,
      competitorsWithWebsite: competitors.filter((c) => c.hasWebsite).length,
      totalCompetitorsSampled: competitors.length,
    },
    methodology: {
      provider: 'Google Places API (Text Search)',
      searchType: 'Single-point Places search snapshot',
      resultDepth,
      searchedAt: new Date().toISOString(),
      queryUsed: queryUsed || `${keyword || biz}${city ? ` in ${city}` : ''}`,
      limitations: [
        'Business not matched does not mean your business has no Google listing or ranks outside the top 20.',
        'Google Places Text Search results vary by searcher location, query phrasing, and time.',
      ],
    },
    competitors,
    diagnostics: [
      {
        title: 'Business Profile Match',
        badge: status === 'api_error' ? 'API Unavailable' : 'Not Matched',
        status: 'unassessed',
        text:
          status === 'api_error'
            ? 'Google Places lookup could not be completed right now. Please retry in a moment.'
            : `We could not uniquely match "${biz}"${city ? ` in ${city}` : ''} via Google Places. Try your exact Google Business Profile title or remove the city filter if you operate as a service-area business.`,
        fixLabel: 'Connect Google Business Profile',
        fixNote: 'Connect your Google account inside BGOS for verified profile & insight sync.',
        bgosFeature: 'SEO Growth Dashboard',
      },
      {
        title: 'Local Competitor Benchmark',
        badge: competitors.length > 0 ? `${competitors.length} Live Rivals` : 'Not Assessed',
        status: competitors.length > 0 ? 'warning' : 'unassessed',
        text:
          top3AvgRating != null && top3AvgReviews != null
            ? `The top 3 local results for this search average ${top3AvgRating.toFixed(1)}★ and ${top3AvgReviews} reviews.`
            : 'No competitor benchmark data was returned for this query.',
        fixLabel: 'AI Review Management',
        fixNote: 'Build steady customer reviews and fast owner replies with BGOS.',
        bgosFeature: 'AI Review Management',
      },
    ],
  };
}

export async function POST(request: NextRequest) {
  const blocked = applyRateLimit(publicAuditLimiter, request);
  if (blocked) {
    return rateLimitResponse(blocked.resetAtMs);
  }

  const body = (await request.json().catch(() => ({}))) as {
    businessName?: string;
    city?: string;
    country?: string;
    keyword?: string;
    selectedPlaceId?: string;
    mode?: 'audit' | 'rank';
  };

  const biz = (body.businessName || '').trim().slice(0, 120);
  const city = (body.city || '').trim().slice(0, 100);
  const country = (body.country || '').trim().slice(0, 80);
  const keyword = (body.keyword || '').trim().slice(0, 120);
  const selectedPlaceId = (body.selectedPlaceId || '').replace(/^places\//, '').trim().slice(0, 120);
  const mode: 'audit' | 'rank' = body.mode === 'rank' ? 'rank' : 'audit';

  if (!biz) {
    return NextResponse.json({ error: 'Please enter a business name.' }, { status: 400 });
  }

  const cleanCity = city;
  const locationLabel = [cleanCity, country].filter(Boolean).join(', ');
  const cacheKey = `bgos:public-audit:v3:${mode}:${biz.toLowerCase()}:${cleanCity.toLowerCase()}:${country.toLowerCase()}:${keyword.toLowerCase()}:${selectedPlaceId}`;
  const cached = cache.get<PublicAuditResponse>(cacheKey);
  if (cached) {
    return NextResponse.json(cached);
  }

  const { key: apiKey } = getGooglePlacesKeyInfo();
  if (!apiKey) {
    return NextResponse.json(
      buildHonestUnavailableAudit({
        biz,
        city: cleanCity,
        country: country || undefined,
        keyword: keyword || undefined,
        mode,
        status: 'api_error',
      }),
    );
  }

  const buildRankQuery = (fallbackCategory?: string, inferredCity?: string): string => {
    const cityForQuery = inferredCity || cleanCity;
    const locSuffix = [cityForQuery, country].filter(Boolean).join(', ');
    if (mode === 'rank' && keyword) {
      const kwLower = keyword.toLowerCase();
      if (/\bnear me\b/i.test(keyword)) {
        return locSuffix
          ? keyword.replace(/\bnear me\b/gi, `in ${locSuffix}`).trim()
          : keyword;
      }
      if (cityForQuery && kwLower.includes(cityForQuery.toLowerCase())) {
        return country && !kwLower.includes(country.toLowerCase()) ? `${keyword}, ${country}` : keyword;
      }
      return locSuffix ? `${keyword} in ${locSuffix}` : keyword;
    }
    return `${fallbackCategory || biz}${locSuffix ? ` in ${locSuffix}` : ''}`;
  };

  try {
    const query = [biz, cleanCity, country].filter(Boolean).join(' ').trim();
    let candidates = await searchPlacesV1({ apiKey, textQuery: query, pageSize: 5 });

    // Retry without city/country if initial lookup returns 0 (useful for service-area businesses)
    if (candidates.length === 0 && (cleanCity || country)) {
      candidates = await searchPlacesV1({ apiKey, textQuery: biz, pageSize: 5 });
    }

    // If business still isn't matched, still fetch real local competitors independently for rankQuery
    if (candidates.length === 0) {
      const independentQuery = buildRankQuery(undefined, cleanCity);
      const packResults =
        mode === 'rank' && independentQuery
          ? await searchPlacesV1({
              apiKey,
              textQuery: independentQuery,
              pageSize: 20,
              radiusMeters: 15000,
            })
          : [];
      const liveCompetitors: PublicCompetitorBenchmark[] = packResults.slice(0, 5).map((p, idx) => ({
        rank: idx + 1,
        name: p.displayName?.text?.trim() || `Local Result #${idx + 1}`,
        rating: typeof p.rating === 'number' ? p.rating : null,
        reviewCount: typeof p.userRatingCount === 'number' ? p.userRatingCount : 0,
        category: p.primaryTypeDisplayName?.text,
        hasWebsite: Boolean(p.websiteUri),
        googleMapsUri: p.googleMapsUri,
      }));
      return NextResponse.json(
        buildHonestUnavailableAudit({
          biz,
          city: cleanCity,
          country: country || undefined,
          keyword: keyword || undefined,
          mode,
          status: 'not_found',
          competitors: liveCompetitors,
          queryUsed: independentQuery,
          resultDepth: packResults.length,
        }),
      );
    }

    const nameMatches = candidates.filter((c) =>
      matchesGooglePlaceListing(
        { id: c.id, name: c.displayName?.text },
        { businessName: biz },
      ),
    );

    let matched: RawPlaceV1 | undefined;
    if (selectedPlaceId) {
      matched = candidates.find(
        (c) => (c.id || '').replace(/^places\//, '').trim() === selectedPlaceId,
      );
    }
    if (!matched) {
      matched = nameMatches[0] || candidates[0];
    }

    const hasMultipleDistinctMatches =
      mode === 'rank' && !selectedPlaceId && nameMatches.length > 1;

    const placeId = (matched.id || '').replace(/^places\//, '').trim() || undefined;
    const displayName = matched.displayName?.text?.trim() || biz;
    const category = matched.primaryTypeDisplayName?.text?.trim();
    const rating = typeof matched.rating === 'number' ? matched.rating : null;
    const reviewCount = typeof matched.userRatingCount === 'number' ? matched.userRatingCount : 0;
    const hasWebsite = Boolean(matched.websiteUri);
    const hasPhone = Boolean(matched.nationalPhoneNumber);
    const hasHours = Boolean(matched.regularOpeningHours?.weekdayDescriptions?.length);
    const photoCount = Array.isArray(matched.photos) ? matched.photos.length : 0;
    const lat = matched.location?.latitude;
    const lng = matched.location?.longitude;
    const isFood = isFoodBusinessCategory({
      category,
      types: matched.types,
      industry: displayName,
    });

    const addressParts = (matched.formattedAddress || '')
      .split(',')
      .map((p) => p.trim())
      .filter(Boolean);
    const inferredCity =
      cleanCity ||
      (addressParts.length >= 3 ? addressParts[addressParts.length - 3] : addressParts[0]) ||
      '';

    const rankQuery = buildRankQuery(category, inferredCity);

    const packResults = await searchPlacesV1({
      apiKey,
      textQuery: rankQuery,
      pageSize: mode === 'rank' ? 20 : 10,
      centerLat: lat,
      centerLng: lng,
      radiusMeters: mode === 'rank' ? 15000 : 5000,
    });

    let rank: number | null = null;
    const competitors: PublicCompetitorBenchmark[] = [];

    packResults.forEach((p, idx) => {
      const isTarget = matchesGooglePlaceListing(
        { id: p.id, name: p.displayName?.text },
        { placeId, businessName: displayName },
      );
      if (isTarget && rank === null) {
        rank = idx + 1;
      }
      if (!isTarget && competitors.length < (mode === 'rank' ? 5 : 2)) {
        competitors.push({
          rank: idx + 1,
          name: p.displayName?.text?.trim() || `Local Competitor #${idx + 1}`,
          rating: typeof p.rating === 'number' ? p.rating : null,
          reviewCount: typeof p.userRatingCount === 'number' ? p.userRatingCount : 0,
          category: p.primaryTypeDisplayName?.text,
          hasWebsite: Boolean(p.websiteUri),
          googleMapsUri: p.googleMapsUri,
        });
      }
    });

    const top3 = packResults.slice(0, 3);
    const ratedTop3 = top3.filter((p) => typeof p.rating === 'number') as Array<RawPlaceV1 & { rating: number }>;
    const top3AverageRating =
      ratedTop3.length > 0
        ? Number((ratedTop3.reduce((sum, p) => sum + p.rating, 0) / ratedTop3.length).toFixed(1))
        : null;
    const top3AverageReviews =
      top3.length > 0
        ? Math.round(top3.reduce((sum, p) => sum + (p.userRatingCount || 0), 0) / top3.length)
        : null;
    const reviewCountDifference =
      top3AverageReviews != null ? Math.max(0, top3AverageReviews - reviewCount) : null;

    // Compute deterministic 0..100 Google Completeness Score from real Places signals
    let score = 22; // Claimed & active GBP listing on Google
    if (hasWebsite) score += 16;
    if (hasPhone) score += 12;
    if (hasHours) score += 14;
    if (photoCount >= 8) score += 14;
    else if (photoCount >= 4) score += 9;
    else if (photoCount >= 1) score += 4;
    if ((rating ?? 0) >= 4.5) score += 10;
    else if ((rating ?? 0) >= 4.0) score += 6;
    else if ((rating ?? 0) > 0) score += 3;
    if (reviewCount >= 100) score += 12;
    else if (reviewCount >= 30) score += 8;
    else if (reviewCount >= 10) score += 4;
    score = Math.min(98, Math.max(25, score));

    const completeCount = [hasWebsite, hasPhone, hasHours, photoCount >= 5].filter(Boolean).length;
    const completePct = Math.round((completeCount / 4) * 100);

    const payload: PublicAuditResponse = {
      auditStatus: hasMultipleDistinctMatches ? 'multiple_matches' : 'matched',
      isLivePlacesData: true,
      source: 'google_places',
      mode,
      biz: displayName,
      city: inferredCity || cleanCity,
      country: country || undefined,
      keyword: mode === 'rank' ? keyword || rankQuery : undefined,
      placeId,
      category,
      isFoodBusiness: isFood,
      address: matched.formattedAddress,
      phone: matched.nationalPhoneNumber,
      websiteUri: matched.websiteUri,
      googleMapsUri:
        matched.googleMapsUri ||
        (placeId ? `https://www.google.com/maps/place/?q=place_id:${placeId}` : undefined),
      reviewLink: placeId
        ? `https://search.google.com/local/writereview?placeid=${encodeURIComponent(placeId)}`
        : undefined,
      rating,
      reviewCount,
      photoCount,
      hasHours,
      score,
      rank,
      rankText:
        rank != null
          ? `#${rank} in Local ${rank <= 3 ? '3-Pack' : 'Maps'}`
          : 'Outside Top 20 in Maps',
      ratingText:
        rating != null
          ? `${rating.toFixed(1)}★ (${reviewCount} reviews)`
          : `${reviewCount} reviews`,
      completeText: `${completePct}% Core Signals (${photoCount} photos)`,
      missedText: hasWebsite ? 'Website Linked · Needs Rescue Funnel' : 'No Instant Booking Link',
      candidates: hasMultipleDistinctMatches
        ? nameMatches.slice(0, 5).map((c) => ({
            placeId: (c.id || '').replace(/^places\//, '').trim(),
            name: c.displayName?.text?.trim() || biz,
            address: c.formattedAddress,
            category: c.primaryTypeDisplayName?.text,
            rating: typeof c.rating === 'number' ? c.rating : null,
            reviewCount: typeof c.userRatingCount === 'number' ? c.userRatingCount : 0,
            googleMapsUri: c.googleMapsUri,
          }))
        : undefined,
      benchmarks: {
        top3AverageRating,
        top3AverageReviews,
        reviewCountDifference,
        competitorsWithWebsite: competitors.filter((c) => c.hasWebsite).length,
        totalCompetitorsSampled: competitors.length,
      },
      methodology: {
        provider: 'Google Places API (Text Search)',
        searchType: 'Single-point Places search snapshot',
        resultDepth: packResults.length,
        searchedAt: new Date().toISOString(),
        queryUsed: rankQuery,
        limitations: [
          'Observed position reflects a single-point Google Places Text Search snapshot, not a universal Google Maps ranking.',
          locationLabel ? `Scoped to ${locationLabel}; rankings vary by neighborhood and searcher context.` : 'Rankings vary by neighborhood and searcher context.',
        ],
      },
      competitors,
      diagnostics: buildDiagnosticsFromAudit({
        biz: displayName,
        city: inferredCity || cleanCity || 'your area',
        category,
        isFoodBusiness: isFood,
        rating,
        reviewCount,
        hasWebsite,
        hasHours,
        hasPhone,
        photoCount,
        rank,
        score,
      }),
    };

    cache.set(cacheKey, payload, 10 * 60 * 1000);
    return NextResponse.json(payload);
  } catch (err) {
    console.warn('[bgos/public-audit] Places lookup error:', err);
    return NextResponse.json(
      buildHonestUnavailableAudit({
        biz,
        city: cleanCity,
        country: country || undefined,
        keyword: keyword || undefined,
        mode,
        status: 'api_error',
      }),
    );
  }
}
