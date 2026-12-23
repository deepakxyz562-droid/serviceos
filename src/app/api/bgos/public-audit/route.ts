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

export interface PublicAuditDiagnosticItem {
  title: string;
  badge: string;
  status: 'critical' | 'warning' | 'good';
  text: string;
  fixLabel: string;
  fixNote: string;
}

export interface PublicCompetitorBenchmark {
  rank: number;
  name: string;
  rating: number | null;
  reviewCount: number;
  category?: string;
}

export interface PublicAuditResponse {
  isLivePlacesData: boolean;
  source: 'google_places' | 'estimated_fallback';
  mode: 'audit' | 'rank';
  biz: string;
  city: string;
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
      badge: reviewOk ? 'Strong Signal' : 'Action Needed',
      status: reviewOk ? 'good' : 'critical',
      text:
        input.rating != null
          ? `Rated ${input.rating.toFixed(1)}★ (${reviewVolume} reviews). Fast owner replies boost local conversion & prominence.`
          : 'No verified rating data detected yet — consistent 5★ review collection & 12s AI replies raise Map Pack trust.',
      fixLabel: 'Enable 12s AI Reviews',
      fixNote: 'Review Agent auto-replies 24/7 with neighborhood keywords.',
    },
    {
      title: input.isFoodBusiness ? 'Google Food Menu & Photos' : 'Profile Completeness & Media',
      badge: input.hasHours && input.photoCount >= 5 ? 'Healthy' : 'Gap Found',
      status: input.hasHours && input.photoCount >= 5 ? 'good' : 'warning',
      text: input.isFoodBusiness
        ? `${input.photoCount} storefront photos & ${input.hasHours ? 'hours listed' : 'hours missing'}. Syncing a Google Food Menu unlocks dish search visibility.`
        : `${input.photoCount} storefront photos & ${input.hasHours ? 'hours listed' : 'hours missing'}. Weekly geo-tagged posts drive 2.7x actions.`,
      fixLabel: input.isFoodBusiness ? 'Sync Food Menu' : 'Auto-Schedule Media',
      fixNote: input.isFoodBusiness
        ? 'Restaurant Menu Manager syncs dishes & QR ordering links.'
        : 'Poster Studio schedules weekly offers & geo-tagged photos.',
    },
    {
      title: 'Local 3-Pack Map Visibility',
      badge: input.rank != null && input.rank <= 3 ? 'Top 3 Ranked' : 'Gap Found',
      status: input.rank != null && input.rank <= 3 ? 'good' : 'warning',
      text:
        input.rank != null
          ? `Found at #${input.rank} in local "${input.category || 'category'}" search around ${input.city}. Geo-Grid scanning maps every neighborhood street.`
          : `Outside Top 20 for primary "${input.category || 'local'}" searches in ${input.city}.`,
      fixLabel: 'Optimize Categories',
      fixNote: '3×3 Geo-Grid pinpoints exact streets where rivals outrank you.',
    },
    {
      title: 'Direct Website & Lead Capture',
      badge: input.hasWebsite && input.hasPhone ? 'Connected' : 'Missing Funnel',
      status: input.hasWebsite && input.hasPhone ? 'good' : 'warning',
      text: input.hasWebsite
        ? `Website & ${input.hasPhone ? 'phone' : 'missing phone'} detected. Pair Maps traffic with an instant bgos.site/${slug} conversion card.`
        : `No linked website on Google Maps. Launch bgos.site/${slug} free with QR bookings & WhatsApp/SMS rescue.`,
      fixLabel: 'Activate Bio & Rescue',
      fixNote: 'Deploys free bgos.site link hub + missed-call rescue.',
    },
  ];

  return items;
}

function buildFallbackAudit(biz: string, city: string, mode: 'audit' | 'rank', keyword?: string): PublicAuditResponse {
  const isFood = isFoodBusinessCategory(biz);
  const key = `${biz}:${city}`.toLowerCase();
  let hash = 0;
  for (let i = 0; i < key.length; i++) {
    hash = key.charCodeAt(i) + ((hash << 5) - hash);
  }
  const score = 62 + (Math.abs(hash) % 22);
  const rank = 4 + (Math.abs(hash) % 4);
  const reviews = 48 + (Math.abs(hash) % 110);

  return {
    isLivePlacesData: false,
    source: 'estimated_fallback',
    mode,
    biz,
    city,
    keyword,
    isFoodBusiness: isFood,
    rating: 4.3,
    reviewCount: reviews,
    photoCount: 4,
    hasHours: true,
    score,
    rank,
    rankText: `#${rank} Estimated Local Pack`,
    ratingText: `4.3★ (${reviews} est. reviews)`,
    completeText: `${score}% Estimated`,
    missedText: 'Missed-Call Rescue: Inactive',
    competitors: [
      { rank: 1, name: `Top Local ${isFood ? 'Dining' : 'Leader'} in ${city}`, rating: 4.9, reviewCount: 312 },
      { rank: 2, name: `Verified Neighborhood Rival`, rating: 4.7, reviewCount: 194 },
    ],
    diagnostics: buildDiagnosticsFromAudit({
      biz,
      city,
      isFoodBusiness: isFood,
      rating: 4.3,
      reviewCount: reviews,
      hasWebsite: false,
      hasHours: true,
      hasPhone: true,
      photoCount: 4,
      rank,
      score,
    }),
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
    keyword?: string;
    mode?: 'audit' | 'rank';
  };

  const biz = (body.businessName || '').trim().slice(0, 120);
  const city = (body.city || '').trim().slice(0, 100);
  const keyword = (body.keyword || '').trim().slice(0, 120);
  const mode: 'audit' | 'rank' = body.mode === 'rank' ? 'rank' : 'audit';

  if (!biz) {
    return NextResponse.json({ error: 'Please enter a business name.' }, { status: 400 });
  }

  const cleanCity = city;
  const cacheKey = `bgos:public-audit:v2:${mode}:${biz.toLowerCase()}:${cleanCity.toLowerCase()}:${keyword.toLowerCase()}`;
  const cached = cache.get<PublicAuditResponse>(cacheKey);
  if (cached) {
    return NextResponse.json(cached);
  }

  const { key: apiKey } = getGooglePlacesKeyInfo();
  if (!apiKey) {
    return NextResponse.json(buildFallbackAudit(biz, cleanCity || 'India', mode, keyword || undefined));
  }

  try {
    const query = cleanCity ? `${biz} ${cleanCity}`.trim() : biz;
    const candidates = await searchPlacesV1({ apiKey, textQuery: query, pageSize: 5 });

    if (candidates.length === 0) {
      return NextResponse.json(buildFallbackAudit(biz, cleanCity || 'Local Area', mode, keyword || undefined));
    }

    const matched =
      candidates.find((c) =>
        matchesGooglePlaceListing(
          { id: c.id, name: c.displayName?.text },
          { businessName: biz },
        ),
      ) || candidates[0];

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

    let rankQuery = `${category || biz}${inferredCity ? ` in ${inferredCity}` : ''}`;
    if (mode === 'rank' && keyword) {
      const kwLower = keyword.toLowerCase();
      const cityLower = inferredCity.toLowerCase();
      if (/\bnear me\b/i.test(keyword)) {
        rankQuery = inferredCity
          ? keyword.replace(/\bnear me\b/gi, `in ${inferredCity}`).trim()
          : keyword;
      } else if (cityLower && kwLower.includes(cityLower)) {
        rankQuery = keyword;
      } else if (inferredCity) {
        rankQuery = `${keyword} in ${inferredCity}`;
      } else {
        rankQuery = keyword;
      }
    }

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
        });
      }
    });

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
      isLivePlacesData: true,
      source: 'google_places',
      mode,
      biz: displayName,
      city: cleanCity,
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
      competitors,
      diagnostics: buildDiagnosticsFromAudit({
        biz: displayName,
        city: cleanCity,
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
    console.warn('[bgos/public-audit] Places lookup error, returning fallback:', err);
    return NextResponse.json(buildFallbackAudit(biz, cleanCity, mode, keyword || undefined));
  }
}
