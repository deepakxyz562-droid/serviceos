import { getGooglePlacesKeyInfo } from '@/lib/gbp/keyword-planner-free';
import type {
  BgosConciergeAuditSummary,
  BgosConciergeBusinessCandidate,
} from './whatsapp-concierge-state';

interface PlacesTextSearchPlace {
  id?: string;
  displayName?: { text?: string };
  formattedAddress?: string;
  rating?: number;
  userRatingCount?: number;
  nationalPhoneNumber?: string;
  websiteUri?: string;
  primaryTypeDisplayName?: { text?: string };
  photos?: Array<{ name?: string }>;
  regularOpeningHours?: { weekdayDescriptions?: string[] };
}

export function slugifyBusinessName(name: string): string {
  return (
    (name || 'my-business')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48) || 'my-business'
  );
}

function extractCityFromAddress(address: string, fallbackQuery: string): string {
  const parts = (address || '')
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length >= 3) {
    return parts[parts.length - 3] || parts[0] || 'India';
  }
  if (parts.length >= 2) {
    return parts[0] || 'India';
  }
  const queryParts = (fallbackQuery || '')
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);
  return queryParts[queryParts.length - 1] || 'India';
}

/**
 * Search Google Places Text Search (v1) for matching local businesses when a
 * prospect enters their business name and city on WhatsApp.
 */
export async function searchBusinessesForConcierge(
  query: string,
): Promise<BgosConciergeBusinessCandidate[]> {
  const cleanQuery = (query || '').trim();
  if (!cleanQuery) return [];

  const { key: apiKey } = getGooglePlacesKeyInfo();
  if (!apiKey) {
    // Graceful fallback when Google Places key is absent in dev/test.
    const parts = cleanQuery.split(',').map((s) => s.trim()).filter(Boolean);
    const biz = parts[0] || cleanQuery;
    const city = parts[1] || 'India';
    return [
      {
        placeId: `fallback_${slugifyBusinessName(biz)}`,
        name: biz,
        address: `${biz}, ${city}`,
        city,
        category: 'Local Business',
        rating: null,
        reviewCount: 0,
        photosCount: 0,
      },
    ];
  }

  try {
    const res = await fetch('https://places.googleapis.com/v1/places:searchText', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Goog-Api-Key': apiKey,
        'X-Goog-FieldMask':
          'places.id,places.displayName,places.formattedAddress,places.rating,places.userRatingCount,places.nationalPhoneNumber,places.websiteUri,places.primaryTypeDisplayName,places.photos,places.regularOpeningHours',
      },
      body: JSON.stringify({
        textQuery: cleanQuery,
        maxResultCount: 5,
      }),
      signal: AbortSignal.timeout(8000),
    });

    if (!res.ok) return [];
    const data = (await res.json().catch(() => ({}))) as {
      places?: PlacesTextSearchPlace[];
    };
    const places = Array.isArray(data.places) ? data.places : [];

    return places.slice(0, 5).map((p) => {
      const address = p.formattedAddress || '';
      return {
        placeId: p.id || `place_${slugifyBusinessName(p.displayName?.text || cleanQuery)}`,
        name: p.displayName?.text || cleanQuery,
        address,
        city: extractCityFromAddress(address, cleanQuery),
        category: p.primaryTypeDisplayName?.text || 'Local Business',
        rating: typeof p.rating === 'number' ? p.rating : null,
        reviewCount: typeof p.userRatingCount === 'number' ? p.userRatingCount : 0,
        phone: p.nationalPhoneNumber || undefined,
        websiteUri: p.websiteUri || undefined,
        photosCount: Array.isArray(p.photos) ? p.photos.length : 0,
      };
    });
  } catch {
    return [];
  }
}

export async function fetchConciergePlaceSnapshot(params: {
  placeId?: string | null;
  businessName: string;
  city?: string | null;
}): Promise<Partial<BgosConciergeBusinessCandidate> & { hasHours?: boolean } | null> {
  const { key: apiKey } = getGooglePlacesKeyInfo();
  if (!apiKey) return null;

  const cleanPlaceId = (params.placeId || '')
    .replace(/^places\//, '')
    .trim();

  if (
    cleanPlaceId &&
    !cleanPlaceId.startsWith('fallback_') &&
    !cleanPlaceId.startsWith('demo_') &&
    !cleanPlaceId.startsWith('gbp_') &&
    !cleanPlaceId.startsWith('place_')
  ) {
    try {
      const res = await fetch(`https://places.googleapis.com/v1/places/${encodeURIComponent(cleanPlaceId)}`, {
        headers: {
          'X-Goog-Api-Key': apiKey,
          'X-Goog-FieldMask':
            'displayName,formattedAddress,rating,userRatingCount,nationalPhoneNumber,websiteUri,primaryTypeDisplayName,photos,regularOpeningHours',
        },
        signal: AbortSignal.timeout(5000),
      });
      if (res.ok) {
        const p = (await res.json()) as PlacesTextSearchPlace;
        return {
          name: p.displayName?.text || undefined,
          address: p.formattedAddress || undefined,
          category: p.primaryTypeDisplayName?.text || undefined,
          rating: typeof p.rating === 'number' ? p.rating : null,
          reviewCount: typeof p.userRatingCount === 'number' ? p.userRatingCount : 0,
          phone: p.nationalPhoneNumber || undefined,
          websiteUri: p.websiteUri || undefined,
          photosCount: Array.isArray(p.photos) ? p.photos.length : 0,
          hasHours: Boolean(p.regularOpeningHours?.weekdayDescriptions?.length),
        };
      }
    } catch {
      /* fallback to text search */
    }
  }

  const query = [params.businessName, params.city].filter(Boolean).join(', ');
  if (!query) return null;
  const matches = await searchBusinessesForConcierge(query).catch(() => []);
  const first = matches[0];
  if (!first) return null;
  return {
    placeId: first.placeId,
    name: first.name,
    address: first.address,
    city: first.city,
    category: first.category,
    rating: first.rating,
    reviewCount: first.reviewCount,
    phone: first.phone,
    websiteUri: first.websiteUri,
    photosCount: first.photosCount,
  };
}

/**
 * Compute profile completeness, estimated local rank, missing gaps, missing keywords,
 * and top local competitors for the selected business.
 */
export async function runConciergeAuditAndSummary(
  candidate: BgosConciergeBusinessCandidate,
): Promise<BgosConciergeAuditSummary> {
  const missingGaps: string[] = [];
  let completeness = 22;

  if (candidate.phone) {
    completeness += 16;
  } else {
    missingGaps.push('Phone number');
  }

  if (candidate.websiteUri) {
    completeness += 18;
  } else {
    missingGaps.push('Website link');
  }

  const photosCount = candidate.photosCount || 0;
  if (photosCount >= 5) {
    completeness += 18;
  } else if (photosCount > 0) {
    completeness += 9;
    missingGaps.push('More business photos & logo');
  } else {
    missingGaps.push('Photos & Logo');
  }

  const reviewCount = candidate.reviewCount || 0;
  if (reviewCount >= 20) {
    completeness += 16;
  } else if (reviewCount > 0) {
    completeness += 8;
    missingGaps.push('More customer reviews');
  } else {
    missingGaps.push('Customer reviews');
  }

  if (candidate.category) {
    completeness += 10;
  }

  const categoryLower = (candidate.category || candidate.name || 'business').toLowerCase();
  const missingKeywords = [
    categoryLower,
    `${categoryLower} near me`,
    `best ${categoryLower} in ${candidate.city || 'city'}`.toLowerCase(),
  ];

  // Fetch nearby competitors in the same category + city
  let topCompetitors: string[] = [];
  let rank = completeness >= 80 ? 4 : completeness >= 60 ? 11 : 21;

  const { key: apiKey } = getGooglePlacesKeyInfo();
  if (apiKey) {
    try {
      const compRes = await fetch('https://places.googleapis.com/v1/places:searchText', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Goog-Api-Key': apiKey,
          'X-Goog-FieldMask': 'places.id,places.displayName,places.userRatingCount',
        },
        body: JSON.stringify({
          textQuery: `${candidate.category || candidate.name} in ${candidate.city}`,
          maxResultCount: 10,
        }),
        signal: AbortSignal.timeout(7000),
      });
      if (compRes.ok) {
        const compData = (await compRes.json().catch(() => ({}))) as {
          places?: PlacesTextSearchPlace[];
        };
        const places = Array.isArray(compData.places) ? compData.places : [];
        const idx = places.findIndex(
          (p) =>
            p.id === candidate.placeId ||
            (p.displayName?.text || '').toLowerCase() === candidate.name.toLowerCase(),
        );
        if (idx >= 0) {
          rank = idx + 1;
        }
        topCompetitors = places
          .filter(
            (p) =>
              p.id !== candidate.placeId &&
              (p.displayName?.text || '').toLowerCase() !== candidate.name.toLowerCase(),
          )
          .slice(0, 2)
          .map((p) => p.displayName?.text || '')
          .filter(Boolean);
      }
    } catch {
      // Keep default rank & empty competitors on network timeout
    }
  }

  return {
    rank,
    completenessPct: Math.min(96, completeness),
    rating: candidate.rating ?? null,
    reviewCount,
    missingGaps,
    missingKeywords,
    topCompetitors,
  };
}

export function buildConciergeUrls(params: {
  businessName: string;
  city: string;
  senderPhone: string;
  slugOverride?: string;
  address?: string;
  rank?: number;
  completion?: number;
  seoScore?: number;
  replyPct?: number;
  rating?: number | null;
  reviews?: number;
  missingCount?: number;
}): {
  websiteSlug: string;
  websiteUrl: string;
  reportUrl: string;
  planUrl: string;
  rankCardUrl: string;
} {
  const baseOrigin = (process.env.BGOS_PUBLIC_URL || 'https://bgos.site').replace(/\/+$/, '');
  const subDomain = (process.env.BGOS_SUBDOMAIN_BASE_DOMAIN || 'bgos.site').replace(/^\.+/, '');
  const websiteSlug = params.slugOverride || slugifyBusinessName(params.businessName);
  const websiteUrl = `https://${websiteSlug}.${subDomain}`;
  const reportUrl = `${baseOrigin}/tools/gbp-audit?biz=${encodeURIComponent(params.businessName)}&city=${encodeURIComponent(params.city)}`;
  const planUrl = `${baseOrigin}/pricing?utm_source=whatsapp_concierge&biz=${encodeURIComponent(websiteSlug)}`;
  const cardParams = new URLSearchParams({
    biz: params.businessName,
    address: params.address || params.city || 'Google Business Profile',
    rank: String(params.rank ?? 21),
    completion: String(params.completion ?? 42),
    seo: String(params.seoScore ?? Math.max(3, (params.completion ?? 42) - 25)),
    replyPct: String(params.replyPct ?? 0),
    rating: String(params.rating ?? 0),
    reviews: String(params.reviews ?? 0),
    missing: String(params.missingCount ?? 4),
  });
  const rankCardUrl = `${baseOrigin}/api/bgos/rank-card?${cardParams.toString()}`;
  return { websiteSlug, websiteUrl, reportUrl, planUrl, rankCardUrl };
}
