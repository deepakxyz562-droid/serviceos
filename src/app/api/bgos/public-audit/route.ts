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
  | 'location_mismatch'
  | 'not_found'
  | 'partial_results'
  | 'api_error';

export type DiagnosticPriority = 'High priority' | 'Medium priority' | 'Good' | 'Not assessed';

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
  badge: DiagnosticPriority;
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
  relevance?: 'relevant' | 'related';
}

export interface PublicHealthSignal {
  label: string;
  status: 'detected' | 'missing' | 'not_assessed';
  detail: string;
}

export interface PublicWebsiteAudit {
  assessed: boolean;
  url?: string;
  https: boolean;
  mobileViewport: boolean | null;
  seoTitle: boolean | null;
  metaDescription: boolean | null;
  h1Heading: boolean | null;
  localBusinessSchema: boolean | null;
  contactForm: boolean | null;
  clickToCall: boolean | null;
  quoteCta: boolean | null;
  note?: string;
}

export interface PublicHealthScore {
  overallScore: number;
  assessedWeight: number;
  totalWeight: number;
  categories: Array<{
    name: string;
    weight: number;
    earned: number | null;
    status: 'assessed' | 'not_assessed';
    note: string;
  }>;
}

export interface PublicCategorizedKeyword {
  keyword: string;
  group: 'Main' | 'Service-specific' | 'High-intent' | 'Location-specific';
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
  inTargetSample: boolean;
  rankText: string;
  ratingText: string;
  completeText: string;
  missedText: string;
  locationMismatch?: {
    matchedLocation: string;
    matchedCity: string;
    matchedCountry: string;
    requestedLocation: string;
  };
  suggestedKeywords?: string[];
  categorizedKeywords?: PublicCategorizedKeyword[];
  healthSignals?: PublicHealthSignal[];
  websiteAudit?: PublicWebsiteAudit;
  healthScore?: PublicHealthScore;
  candidates?: PublicAuditCandidate[];
  benchmarks?: {
    top3AverageRating: number | null;
    top3AverageReviews: number | null;
    reviewCountDifference: number | null;
    benchmarkSampleSize: number;
    excludedIrrelevantCount: number;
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

function extractLocationParts(formattedAddress?: string): {
  city: string;
  region: string;
  country: string;
  label: string;
} {
  const parts = (formattedAddress || '')
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length === 0) return { city: '', region: '', country: '', label: '' };
  if (parts.length === 1) return { city: parts[0], region: '', country: '', label: parts[0] };
  const country = parts[parts.length - 1] || '';
  const rawSecondLast = (parts[parts.length - 2] || '').replace(/\s+\d[\w-]*$/, '').trim();
  const stateSplit = rawSecondLast.match(/^(.+?)\s+([A-Z]{2,3})$/);
  let cityPart = rawSecondLast;
  let regionPart = '';
  if (stateSplit) {
    cityPart = stateSplit[1].trim();
    regionPart = stateSplit[2].trim();
  } else if (parts.length >= 4) {
    cityPart = (parts[parts.length - 3] || '').replace(/\s+\d[\w-]*$/, '').trim();
    regionPart = rawSecondLast;
  } else if (parts.length === 3 && !/^\d/.test(parts[0])) {
    cityPart = parts[0];
    regionPart = rawSecondLast;
  }
  const label = [cityPart, regionPart && regionPart !== cityPart ? regionPart : '', country]
    .filter(Boolean)
    .join(', ');
  return { city: cityPart, region: regionPart, country, label };
}

function buildCategoryKeywordSuggestions(params: {
  category?: string;
  businessName: string;
  city?: string;
  region?: string;
}): string[] {
  const ctx = `${params.category || ''} ${params.businessName}`.toLowerCase();
  const city = (params.city || '').trim();
  const region = (params.region || '').trim();
  let stems: string[] = [];
  if (/caravan|rv|camper|motorhome/.test(ctx)) {
    stems = ['Caravan dealers', 'RV dealers', 'Used caravans'];
  } else if (/auto|car|mechanic|garage/.test(ctx)) {
    stems = ['Car dealers', 'Auto repair', 'Car service'];
  } else if (/plumb/.test(ctx)) {
    stems = ['Plumber', 'Emergency plumber', 'Drain cleaning'];
  } else if (/electric/.test(ctx)) {
    stems = ['Electrician', 'Emergency electrician', 'Electrical repair'];
  } else if (/restaur|cafe|food|pizza|bakery|biryani/.test(ctx)) {
    stems = ['Best restaurant', 'Family restaurant', 'Takeaway food'];
  } else if (/salon|hair|spa|beauty|barber/.test(ctx)) {
    stems = ['Hair salon', 'Beauty salon', 'Barbershop'];
  } else if (/clinic|dental|dentist|doctor|medical/.test(ctx)) {
    stems = ['Dental clinic', 'Dentist', 'Medical clinic'];
  } else if (params.category) {
    stems = [params.category, `Best ${params.category.toLowerCase()}`, `Top ${params.category.toLowerCase()}`];
  } else {
    stems = ['Local services', 'Best rated near me', 'Trusted specialist'];
  }
  return stems.map((stem, idx) => {
    const loc = idx === 2 && region && region !== city ? region : city;
    return loc ? `${stem} in ${loc}` : stem;
  });
}

function normalizeLocationCompare(value: string): string {
  return value.toLowerCase().replace(/[.,]+/g, ' ').replace(/\s+/g, ' ').trim();
}

function buildCategorizedKeywords(params: {
  category?: string;
  businessName: string;
  city?: string;
  region?: string;
}): PublicCategorizedKeyword[] {
  const ctx = `${params.category || ''} ${params.businessName}`.toLowerCase();
  const city = (params.city || '').trim();
  const region = (params.region || '').trim();
  const loc = city || region;
  const suffix = loc ? ` ${loc}` : '';

  if (/paint|coating|refinish/.test(ctx)) {
    return [
      { keyword: `House painters${suffix}`, group: 'Main' },
      { keyword: `Interior painters${suffix}`, group: 'Service-specific' },
      { keyword: `Exterior painters${suffix}`, group: 'Service-specific' },
      { keyword: `Cabinet painting${suffix}`, group: 'Service-specific' },
      { keyword: `Commercial painters${suffix}`, group: 'High-intent' },
    ];
  }
  if (/caravan|rv|camper|motorhome/.test(ctx)) {
    return [
      { keyword: `Caravan dealers${suffix}`, group: 'Main' },
      { keyword: `RV dealers${suffix}`, group: 'Main' },
      { keyword: `Used caravans${suffix}`, group: 'High-intent' },
      { keyword: `Caravan servicing${suffix}`, group: 'Service-specific' },
      { keyword: region && region !== city ? `Caravan dealers ${region}` : `Caravans near me`, group: 'Location-specific' },
    ];
  }
  if (/plumb/.test(ctx)) {
    return [
      { keyword: `Plumber${suffix}`, group: 'Main' },
      { keyword: `Emergency plumber${suffix}`, group: 'High-intent' },
      { keyword: `Drain cleaning${suffix}`, group: 'Service-specific' },
      { keyword: `Water heater repair${suffix}`, group: 'Service-specific' },
    ];
  }
  if (/restaur|cafe|food|pizza|bakery|biryani/.test(ctx)) {
    return [
      { keyword: `Best restaurant${suffix}`, group: 'Main' },
      { keyword: `Family dining${suffix}`, group: 'High-intent' },
      { keyword: `Takeaway food${suffix}`, group: 'Service-specific' },
    ];
  }
  const cat = params.category || 'Local services';
  return [
    { keyword: `${cat}${suffix}`, group: 'Main' },
    { keyword: `Best ${cat.toLowerCase()}${suffix}`, group: 'High-intent' },
    { keyword: `Top rated ${cat.toLowerCase()}${suffix}`, group: 'Location-specific' },
  ];
}

async function auditWebsiteConversion(websiteUri?: string): Promise<PublicWebsiteAudit> {
  if (!websiteUri) {
    return {
      assessed: false,
      https: false,
      mobileViewport: null,
      seoTitle: null,
      metaDescription: null,
      h1Heading: null,
      localBusinessSchema: null,
      contactForm: null,
      clickToCall: null,
      quoteCta: null,
      note: 'No website URL returned in Places record.',
    };
  }
  let parsed: URL;
  try {
    parsed = new URL(websiteUri);
  } catch {
    return {
      assessed: false,
      url: websiteUri,
      https: false,
      mobileViewport: null,
      seoTitle: null,
      metaDescription: null,
      h1Heading: null,
      localBusinessSchema: null,
      contactForm: null,
      clickToCall: null,
      quoteCta: null,
      note: 'Invalid website URL.',
    };
  }
  const host = parsed.hostname.toLowerCase();
  const isHttps = parsed.protocol === 'https:';
  if (
    !['http:', 'https:'].includes(parsed.protocol) ||
    host === 'localhost' ||
    host.endsWith('.example.com') ||
    /^(127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host)
  ) {
    return {
      assessed: false,
      url: websiteUri,
      https: isHttps,
      mobileViewport: null,
      seoTitle: null,
      metaDescription: null,
      h1Heading: null,
      localBusinessSchema: null,
      contactForm: null,
      clickToCall: null,
      quoteCta: null,
      note: 'Website live inspection skipped for non-public host.',
    };
  }

  try {
    const res = await fetch(parsed.toString(), {
      method: 'GET',
      redirect: 'follow',
      headers: { 'User-Agent': 'BGOS-LocalAuditBot/1.0 (+https://bgos.site)' },
      signal: AbortSignal.timeout(3500),
    });
    if (!res.ok) {
      return {
        assessed: false,
        url: websiteUri,
        https: isHttps,
        mobileViewport: null,
        seoTitle: null,
        metaDescription: null,
        h1Heading: null,
        localBusinessSchema: null,
        contactForm: null,
        clickToCall: null,
        quoteCta: null,
        note: `Website returned HTTP ${res.status}.`,
      };
    }
    const html = (await res.text()).slice(0, 200_000);
    return {
      assessed: true,
      url: websiteUri,
      https: isHttps,
      mobileViewport: /<meta[^>]+name=["']viewport["']/i.test(html),
      seoTitle: /<title[^>]*>[^<]{3,}<\/title>/i.test(html),
      metaDescription: /<meta[^>]+name=["']description["'][^>]+content=["'][^"']{10,}/i.test(html),
      h1Heading: /<h1[^>]*>[\s\S]{2,}?<\/h1>/i.test(html),
      localBusinessSchema: /LocalBusiness|HomeAndConstructionBusiness|Restaurant|MedicalBusiness|AutoRepair/i.test(html),
      contactForm: /<form[\s>]/i.test(html),
      clickToCall: /href=["']tel:/i.test(html),
      quoteCta: /request\s+a?\s*quote|free\s+estimate|get\s+a?\s*quote|book\s+now|contact\s+us/i.test(html),
    };
  } catch {
    return {
      assessed: false,
      url: websiteUri,
      https: isHttps,
      mobileViewport: null,
      seoTitle: null,
      metaDescription: null,
      h1Heading: null,
      localBusinessSchema: null,
      contactForm: null,
      clickToCall: null,
      quoteCta: null,
      note: 'Website timed out or blocked automated inspection.',
    };
  }
}

function classifyCompetitorRelevance(
  candidate: RawPlaceV1,
  targetCategory?: string,
  keyword?: string,
): 'relevant' | 'related' | 'excluded' {
  const candCat = (candidate.primaryTypeDisplayName?.text || '').toLowerCase().trim();
  const candName = (candidate.displayName?.text || '').toLowerCase().trim();
  const candTypes = Array.isArray(candidate.types) ? candidate.types.join(' ').toLowerCase() : '';
  const targetCat = (targetCategory || '').toLowerCase().trim();
  const kw = (keyword || '').toLowerCase().trim();

  const stop = new Set(['in', 'near', 'me', 'the', 'and', 'for', 'best', 'top', 'local', 'of', 'services', 'service']);
  const stem = (w: string) => w.replace(/(ing|ers|er|s)$/i, '');
  const kwTokens = kw
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 3 && !stop.has(t))
    .map(stem);
  const targetTokens = targetCat
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 3 && !stop.has(t))
    .map(stem);

  // Explicit unrelated entertainment/art/school venues when searching trades/services
  const unrelatedArtOrVenue = /art studio|sculpture|art gallery|museum|craft store|pottery|ceramics/;
  if (
    (unrelatedArtOrVenue.test(candCat) || unrelatedArtOrVenue.test(candName)) &&
    !/art|craft|ceramic|pottery|sculpture|gallery|studio/.test(kw) &&
    !/art|craft|ceramic|pottery|sculpture|gallery|studio/.test(targetCat)
  ) {
    return 'excluded';
  }

  // If no category returned on candidate (e.g. minimal records), keep as relevant if name overlaps or default relevant
  if (!candCat && !candTypes) return 'relevant';

  const candCombined = `${candCat} ${candName} ${candTypes}`;
  const hasDirectMatch =
    (targetTokens.length > 0 && targetTokens.some((t) => candCombined.includes(t))) ||
    (kwTokens.length > 0 && kwTokens.some((t) => candCombined.includes(t)));

  if (hasDirectMatch) return 'relevant';

  // Broad trade/contractor overlap stays 'related'
  if (/contractor|remodel|handyman|home improvement|renovation|dealer|repair/.test(candCombined)) {
    return 'related';
  }

  // If candidate has an explicit non-matching primary category, exclude it from direct competitors
  if (candCat && (targetTokens.length > 0 || kwTokens.length > 0)) {
    return 'excluded';
  }

  return 'relevant';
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
  top3AvgReviews?: number | null;
}): PublicAuditDiagnosticItem[] {
  const reviewVolume = input.reviewCount ?? 0;
  const reviewOk = (input.rating ?? 0) >= 4.4 && reviewVolume >= 40;
  const belowTop3Reviews =
    input.top3AvgReviews != null && input.top3AvgReviews > reviewVolume;

  const items: PublicAuditDiagnosticItem[] = [
    {
      title: 'Review Management & Response Opportunities',
      badge: reviewOk ? 'Good' : belowTop3Reviews ? 'High priority' : 'Medium priority',
      status: reviewOk ? 'good' : belowTop3Reviews ? 'critical' : 'warning',
      text:
        input.rating != null
          ? `Rated ${input.rating.toFixed(1)}★ (${reviewVolume} reviews). Build a consistent review collection and owner response workflow to strengthen customer trust.`
          : 'No rating data observed in this Places record. Building a steady customer feedback process helps shoppers compare options.',
      fixLabel: 'AI Review Management',
      fixNote: 'Automate review reply drafts and post-visit feedback invitations.',
      bgosFeature: 'AI Review Management',
    },
    {
      title: input.isFoodBusiness ? 'Menu & Profile Completeness' : 'Profile Completeness & Media',
      badge: input.hasHours && input.photoCount >= 5 ? 'Good' : 'Medium priority',
      status: input.hasHours && input.photoCount >= 5 ? 'good' : 'warning',
      text: `${input.photoCount} photos observed in this Places record${input.hasHours ? ' and business hours listed' : '; business hours not returned'}. Keep profile details, categories, and photos up to date.`,
      fixLabel: 'Social & Google Post Scheduler',
      fixNote: 'Publish regular Google Business Profile updates and photos.',
      bgosFeature: 'Social & Google Post Scheduler',
    },
    {
      title: 'Local Keyword & Service Visibility',
      badge: input.rank != null && input.rank <= 3 ? 'Good' : 'Medium priority',
      status: input.rank != null && input.rank <= 3 ? 'good' : 'warning',
      text:
        input.rank != null
          ? `Observed at #${input.rank} in this single-point "${input.category || 'local'}" snapshot around ${input.city}. Track specific service keywords across neighborhoods.`
          : `Not returned in the sampled top 20 results for this query in ${input.city}. Track relevant service-specific keywords to monitor visibility.`,
      fixLabel: 'Local Rank Tracker',
      fixNote: 'Track multi-point local keyword visibility over time.',
      bgosFeature: 'Local Rank Tracker',
    },
    {
      title: 'Website Enquiry Conversion & Follow-Up',
      badge: input.hasWebsite && input.hasPhone ? 'Good' : input.hasWebsite ? 'Medium priority' : 'Not assessed',
      status: input.hasWebsite && input.hasPhone ? 'good' : input.hasWebsite ? 'warning' : 'unassessed',
      text: input.hasWebsite
        ? `Website URL is connected on Google Maps${input.hasPhone ? ' along with a phone number' : ''}. Focus on fast enquiry conversion and response management from visitors.`
        : 'No website URL was returned in this Places record. Verify your website link in Google Business Profile if you operate one.',
      fixLabel: 'Omnichannel Inbox',
      fixNote: 'Manage website, WhatsApp, and Google customer enquiries from one inbox.',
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
    inTargetSample: false,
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
      benchmarkSampleSize: top3.length,
      excludedIrrelevantCount: 0,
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
        badge: 'Not assessed',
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
        badge: competitors.length > 0 ? 'Medium priority' : 'Not assessed',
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
    locationChoice?: 'matched' | 'requested';
    mode?: 'audit' | 'rank';
  };

  const biz = (body.businessName || '').trim().slice(0, 120);
  const city = (body.city || '').trim().slice(0, 100);
  const country = (body.country || '').trim().slice(0, 80);
  const keyword = (body.keyword || '').trim().slice(0, 120);
  const selectedPlaceId = (body.selectedPlaceId || '').replace(/^places\//, '').trim().slice(0, 120);
  const locationChoice =
    body.locationChoice === 'matched' || body.locationChoice === 'requested'
      ? body.locationChoice
      : undefined;
  const mode: 'audit' | 'rank' = body.mode === 'rank' ? 'rank' : 'audit';

  if (!biz) {
    return NextResponse.json({ error: 'Please enter a business name.' }, { status: 400 });
  }

  const cleanCity = city;
  const locationLabel = [cleanCity, country].filter(Boolean).join(', ');
  const cacheKey = `bgos:public-audit:v4:${mode}:${biz.toLowerCase()}:${cleanCity.toLowerCase()}:${country.toLowerCase()}:${keyword.toLowerCase()}:${selectedPlaceId}:${locationChoice || ''}`;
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

    const matchedLoc = extractLocationParts(matched.formattedAddress);
    const addrLower = (matched.formattedAddress || '').toLowerCase();
    const cityMismatch =
      Boolean(cleanCity) &&
      Boolean(matched.formattedAddress) &&
      !addrLower.includes(cleanCity.toLowerCase());
    const countryMismatch =
      Boolean(country) &&
      Boolean(matchedLoc.country) &&
      !addrLower.includes(country.toLowerCase()) &&
      !country.toLowerCase().includes(matchedLoc.country.toLowerCase());
    const hasLocationMismatch = mode === 'rank' && !locationChoice && (cityMismatch || countryMismatch);

    const suggestedKeywords = buildCategoryKeywordSuggestions({
      category,
      businessName: displayName,
      city: locationChoice === 'requested' ? cleanCity : matchedLoc.city || cleanCity,
      region: matchedLoc.region,
    });

    if (hasLocationMismatch) {
      return NextResponse.json({
        auditStatus: 'location_mismatch',
        isLivePlacesData: true,
        source: 'google_places',
        mode,
        biz: displayName,
        city: cleanCity,
        country: country || undefined,
        keyword: keyword || undefined,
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
        score: 0,
        rank: null,
        inTargetSample: false,
        rankText: 'Location confirmation required',
        ratingText:
          rating != null
            ? `${rating.toFixed(1)}★ (${reviewCount} reviews)`
            : `${reviewCount} reviews`,
        completeText: 'Confirm location to run competitor scan',
        missedText: 'Location mismatch detected',
        locationMismatch: {
          matchedLocation: matchedLoc.label || matched.formattedAddress || 'Matched listing location',
          matchedCity: matchedLoc.city,
          matchedCountry: matchedLoc.country,
          requestedLocation: locationLabel || cleanCity || country,
        },
        suggestedKeywords,
        competitors: [],
        diagnostics: [],
      } satisfies PublicAuditResponse);
    }

    const useMatchedLocation = locationChoice === 'matched' || (!cityMismatch && !countryMismatch);
    const activeCity = useMatchedLocation ? matchedLoc.city || cleanCity : cleanCity;
    const activeCountry = useMatchedLocation ? matchedLoc.country || country : country;
    const inferredCity = activeCity;

    const buildActiveRankQuery = (): string => {
      const locSuffix = [activeCity, activeCountry].filter(Boolean).join(', ');
      if (mode === 'rank' && keyword) {
        const kwNorm = normalizeLocationCompare(keyword);
        const cityNorm = activeCity ? normalizeLocationCompare(activeCity) : '';
        const countryNorm = activeCountry ? normalizeLocationCompare(activeCountry) : '';
        if (/\bnear me\b/i.test(keyword)) {
          return locSuffix ? keyword.replace(/\bnear me\b/gi, `in ${locSuffix}`).trim() : keyword;
        }
        if (cityNorm && kwNorm.includes(cityNorm)) {
          if (activeCountry && countryNorm && !kwNorm.includes(countryNorm)) {
            return keyword;
          }
          return keyword;
        }
        return locSuffix ? `${keyword} in ${locSuffix}` : keyword;
      }
      return `${category || biz}${locSuffix ? ` in ${locSuffix}` : ''}`;
    };

    const rankQuery = buildActiveRankQuery();

    const [packResults, websiteAudit] = await Promise.all([
      searchPlacesV1({
        apiKey,
        textQuery: rankQuery,
        pageSize: mode === 'rank' ? 20 : 10,
        centerLat: useMatchedLocation ? lat : undefined,
        centerLng: useMatchedLocation ? lng : undefined,
        radiusMeters: mode === 'rank' ? 15000 : 5000,
      }),
      mode === 'rank'
        ? auditWebsiteConversion(matched.websiteUri)
        : Promise.resolve(undefined),
    ]);

    let rank: number | null = null;
    const relevantCompetitors: PublicCompetitorBenchmark[] = [];
    const relatedCompetitors: PublicCompetitorBenchmark[] = [];
    let excludedIrrelevantCount = 0;

    packResults.forEach((p, idx) => {
      const isTarget = matchesGooglePlaceListing(
        { id: p.id, name: p.displayName?.text },
        { placeId, businessName: displayName },
      );
      if (isTarget && rank === null) {
        rank = idx + 1;
        return;
      }
      if (isTarget) return;

      const rel =
        mode === 'rank'
          ? classifyCompetitorRelevance(p, category, keyword || rankQuery)
          : 'relevant';

      if (rel === 'excluded') {
        excludedIrrelevantCount += 1;
        return;
      }

      const item: PublicCompetitorBenchmark = {
        rank: idx + 1,
        name: p.displayName?.text?.trim() || `Local Competitor #${idx + 1}`,
        rating: typeof p.rating === 'number' ? p.rating : null,
        reviewCount: typeof p.userRatingCount === 'number' ? p.userRatingCount : 0,
        category: p.primaryTypeDisplayName?.text,
        hasWebsite: Boolean(p.websiteUri),
        googleMapsUri: p.googleMapsUri,
        relevance: rel,
      };

      if (rel === 'relevant') {
        relevantCompetitors.push(item);
      } else {
        relatedCompetitors.push(item);
      }
    });

    const maxComps = mode === 'rank' ? 5 : 2;
    const competitors: PublicCompetitorBenchmark[] = [
      ...relevantCompetitors,
      ...relatedCompetitors,
    ].slice(0, maxComps);

    // Compute Top-3 benchmark strictly from relevant competitors (never include the target business itself!)
    const benchmarkPool = relevantCompetitors.length > 0 ? relevantCompetitors : competitors;
    const top3 = benchmarkPool.slice(0, 3);
    const ratedTop3 = top3.filter((c) => typeof c.rating === 'number') as Array<PublicCompetitorBenchmark & { rating: number }>;
    const top3AverageRating =
      ratedTop3.length > 0
        ? Number((ratedTop3.reduce((sum, c) => sum + c.rating, 0) / ratedTop3.length).toFixed(1))
        : null;
    const top3AverageReviews =
      top3.length > 0
        ? Math.round(top3.reduce((sum, c) => sum + (c.reviewCount || 0), 0) / top3.length)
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
    const healthSignals: PublicHealthSignal[] = [
      {
        label: 'Primary Category',
        status: category ? 'detected' : 'not_assessed',
        detail: category || 'Not returned in Places record',
      },
      {
        label: 'Website & Phone',
        status: hasWebsite && hasPhone ? 'detected' : hasWebsite || hasPhone ? 'detected' : 'missing',
        detail: [hasWebsite ? 'Website linked' : 'No website', hasPhone ? 'Phone listed' : 'No phone'].join(' · '),
      },
      {
        label: 'Business Hours',
        status: hasHours ? 'detected' : 'missing',
        detail: hasHours ? 'Opening hours listed' : 'Hours not returned',
      },
      {
        label: 'Business Photos',
        status: photoCount >= 5 ? 'detected' : 'missing',
        detail: `${photoCount} photos observed in Places record`,
      },
      {
        label: 'Services & Description',
        status: 'not_assessed',
        detail: 'Requires Google Business Profile connection to verify',
      },
      {
        label: 'Review Response Coverage',
        status: 'not_assessed',
        detail: 'Connect GBP in BGOS to audit unanswered reviews',
      },
    ];

    const categorizedKeywords = buildCategorizedKeywords({
      category,
      businessName: displayName,
      city: inferredCity || cleanCity,
      region: matchedLoc.region,
    });

    // Transparent Local Business Health Score (excludes unassessed categories from denominator)
    const gbpHealthEarned =
      (category ? 6 : 0) + (hasHours ? 6 : 0) + (hasPhone ? 4 : 0) + (hasWebsite ? 4 : 0);
    const reviewsEarned =
      rating != null
        ? Math.round(
            (rating >= 4.7 ? 12 : rating >= 4.2 ? 9 : 5) +
              (reviewCount >= 100 ? 8 : reviewCount >= 30 ? 5 : reviewCount >= 10 ? 3 : 1),
          )
        : null;
    const visibilityEarned =
      rank != null ? (rank <= 3 ? 20 : rank <= 10 ? 14 : 9) : 5;
    const photosEarned = photoCount >= 8 ? 10 : photoCount >= 4 ? 7 : photoCount >= 1 ? 4 : 0;
    const webSeoEarned =
      websiteAudit?.assessed
        ? (websiteAudit.https ? 4 : 0) +
          (websiteAudit.mobileViewport ? 3 : 0) +
          (websiteAudit.seoTitle ? 3 : 0) +
          (websiteAudit.metaDescription ? 3 : 0) +
          (websiteAudit.localBusinessSchema ? 2 : 0)
        : null;
    const webConvEarned =
      websiteAudit?.assessed
        ? (websiteAudit.contactForm ? 5 : 0) +
          (websiteAudit.clickToCall ? 5 : 0) +
          (websiteAudit.quoteCta ? 5 : 0)
        : null;

    const scoreCategories: PublicHealthScore['categories'] = [
      { name: 'GBP Profile Health', weight: 20, earned: gbpHealthEarned, status: 'assessed', note: 'Category, hours, phone & website link' },
      { name: 'Reviews & Reputation', weight: 20, earned: reviewsEarned, status: reviewsEarned != null ? 'assessed' : 'not_assessed', note: 'Observed rating & review volume' },
      { name: 'Local Visibility', weight: 20, earned: visibilityEarned, status: 'assessed', note: 'Single-point Places search snapshot' },
      { name: 'Content & Photos', weight: 10, earned: photosEarned, status: 'assessed', note: `${photoCount} photos observed` },
      { name: 'Website SEO', weight: 15, earned: webSeoEarned, status: webSeoEarned != null ? 'assessed' : 'not_assessed', note: websiteAudit?.assessed ? 'HTTPS, mobile viewport, title, meta & schema' : (websiteAudit?.note || 'Not assessed') },
      { name: 'Lead Conversion', weight: 15, earned: webConvEarned, status: webConvEarned != null ? 'assessed' : 'not_assessed', note: websiteAudit?.assessed ? 'Contact form, click-to-call & quote CTA' : (websiteAudit?.note || 'Not assessed') },
    ];
    const assessedCats = scoreCategories.filter((c) => c.status === 'assessed' && c.earned != null);
    const assessedWeight = assessedCats.reduce((s, c) => s + c.weight, 0);
    const earnedSum = assessedCats.reduce((s, c) => s + (c.earned || 0), 0);
    const healthScore: PublicHealthScore = {
      overallScore: assessedWeight > 0 ? Math.round((earnedSum / assessedWeight) * 100) : 0,
      assessedWeight,
      totalWeight: 100,
      categories: scoreCategories,
    };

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
      inTargetSample: rank != null,
      rankText:
        rank != null
          ? `#${rank} in this Places search sample`
          : 'Not returned in sampled results',
      ratingText:
        rating != null
          ? `${rating.toFixed(1)}★ (${reviewCount} reviews)`
          : `${reviewCount} reviews`,
      completeText: `${completeCount}/4 basic signals observed (${photoCount} photos)`,
      missedText: hasWebsite ? 'Website Connected' : 'No Website Returned',
      suggestedKeywords,
      categorizedKeywords,
      healthSignals,
      websiteAudit,
      healthScore,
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
        benchmarkSampleSize: top3.length,
        excludedIrrelevantCount,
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
        top3AvgReviews: top3AverageReviews,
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
