import { googleReviewScope } from '@/lib/social/google-review-scope';
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getAuthUser } from '@/lib/auth';
import { prepareGoogleAccount } from '@/lib/social/google-account-helper';
import {
  PLACE_PAYLOAD_CACHE,
  invalidatePlacePayloadCacheForTenant,
  resolveGoogleConnectionState,
} from '@/lib/social/google-connection-state';
import {
  fetchGoogleBusinessPlaceDetails,
  fetchGoogleBusinessPerformanceMetrics,
  listGooglePlaceActions,
  updateGoogleBusinessProfile,
} from '@/lib/social/adapters/googlebusiness';
import {
  computeGoogleAiModeReadiness,
  resolveTenantPublicUrls,
} from '@/lib/gbp/place-actions-sync';
import {
  mergeStructuredServices,
  upsertTenantStructuredServices,
  finalizeLocalizedServiceDescription,
  type StructuredSeoService,
} from '@/lib/gbp/seo-context';
import {
  getPendingGoogleUpdate,
  setPendingGoogleUpdate,
  checkAndEnforcePendingLock,
  type PendingGoogleUpdate,
} from '@/lib/gbp/pending-update';
import { sendBgosGbpUpdatePendingEmail } from '@/lib/emails/bgos/sender';
import { invalidateBootstrapCache } from '@/lib/bgos/bootstrap-cache';
import { invalidateBusinessIntelligence } from '@/lib/business-intelligence/service';
import { stripPlaceholderServiceAreas } from '@/lib/bgos-business-sanitizers';
import { syncWorkspaceBusinessIdentity } from '@/lib/bgos-workspace-identity-sync';
import { detectFoodBusinessLabel, isFoodBusinessCategory } from '@/lib/gbp/business-type';

export const dynamic = 'force-dynamic';

const CACHE_TTL_MS = 3 * 60 * 1000; // 3 minutes

export function invalidatePlacePayloadCache(tenantId?: string) {
  invalidatePlacePayloadCacheForTenant(tenantId);
}

type PlacesBackfillResult = {
  rating?: number;
  userRatingCount?: number;
  formattedAddress?: string;
  category?: string;
  phone?: string;
  website?: string;
  mapsUri?: string;
  openNow?: boolean;
  regularHours?: Record<string, { open: boolean; openTime: string; closeTime: string }>;
};

const PLACES_DAY_KEYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const;

function parsePlacesRegularHours(
  periods?: Array<{
    open?: { day?: number; hour?: number; minute?: number };
    close?: { day?: number; hour?: number; minute?: number };
  }>,
): Record<string, { open: boolean; openTime: string; closeTime: string }> | undefined {
  if (!Array.isArray(periods) || periods.length === 0) return undefined;
  const hours: Record<string, { open: boolean; openTime: string; closeTime: string }> = {
    Monday: { open: false, openTime: '09:00', closeTime: '17:00' },
    Tuesday: { open: false, openTime: '09:00', closeTime: '17:00' },
    Wednesday: { open: false, openTime: '09:00', closeTime: '17:00' },
    Thursday: { open: false, openTime: '09:00', closeTime: '17:00' },
    Friday: { open: false, openTime: '09:00', closeTime: '17:00' },
    Saturday: { open: false, openTime: '09:00', closeTime: '17:00' },
    Sunday: { open: false, openTime: '09:00', closeTime: '17:00' },
  };
  const fmt = (t?: { hour?: number; minute?: number }) =>
    `${String(typeof t?.hour === 'number' ? t.hour : 0).padStart(2, '0')}:${String(
      typeof t?.minute === 'number' ? t.minute : 0,
    ).padStart(2, '0')}`;
  for (const p of periods) {
    const dayIdx = p.open?.day;
    if (typeof dayIdx !== 'number' || dayIdx < 0 || dayIdx > 6) continue;
    const key = PLACES_DAY_KEYS[dayIdx];
    const openTime = fmt(p.open);
    const closeTime = p.close ? fmt(p.close) : '23:59';
    hours[key] = { open: true, openTime, closeTime };
  }
  return hours;
}

/**
 * Safely backfill public Google Place rating, review count, hours, and address
 * when Google Business Profile API quota is limited or local cache is empty.
 */
async function fetchPublicPlacesBackfill(placeId?: string | null): Promise<PlacesBackfillResult | null> {
  const apiKey = process.env.GOOGLE_MAPS_SERVER_API_KEY || process.env.GOOGLE_MAPS_API_KEY;
  if (!apiKey || !placeId || placeId.startsWith('demo_') || placeId.startsWith('places/')) {
    const normalizedId = placeId?.startsWith('places/') ? placeId.slice('places/'.length) : placeId;
    if (!apiKey || !normalizedId || normalizedId.startsWith('demo_')) return null;
    placeId = normalizedId;
  }

  try {
    const res = await fetch(`https://places.googleapis.com/v1/places/${encodeURIComponent(placeId)}`, {
      headers: {
        'X-Goog-Api-Key': apiKey,
        'X-Goog-FieldMask':
          'rating,userRatingCount,formattedAddress,primaryTypeDisplayName,nationalPhoneNumber,websiteUri,googleMapsUri,regularOpeningHours,currentOpeningHours',
      },
      signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as any;
    const regularHours = parsePlacesRegularHours(data.regularOpeningHours?.periods);
    const openNow =
      typeof data.currentOpeningHours?.openNow === 'boolean'
        ? data.currentOpeningHours.openNow
        : typeof data.regularOpeningHours?.openNow === 'boolean'
          ? data.regularOpeningHours.openNow
          : undefined;
    return {
      rating: typeof data.rating === 'number' ? data.rating : undefined,
      userRatingCount: typeof data.userRatingCount === 'number' ? data.userRatingCount : undefined,
      formattedAddress: typeof data.formattedAddress === 'string' ? data.formattedAddress : undefined,
      category: typeof data.primaryTypeDisplayName?.text === 'string' ? data.primaryTypeDisplayName.text : undefined,
      phone: typeof data.nationalPhoneNumber === 'string' ? data.nationalPhoneNumber : undefined,
      website: typeof data.websiteUri === 'string' ? data.websiteUri : undefined,
      mapsUri: typeof data.googleMapsUri === 'string' ? data.googleMapsUri : undefined,
      openNow,
      regularHours,
    };
  } catch {
    return null;
  }
}

/**
 * GET /api/gbp/place
 * Returns the genuine connected Google Place details, location metadata,
 * verified Google category, direct Maps URL, Place ID, and performance telemetry.
 */
export async function GET(request: NextRequest) {
  try {
    const user = await getAuthUser(request);
    if (!user || !user.tenantId) {
      return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
    }

    const requestedLocationId = request.nextUrl.searchParams.get('locationId') || undefined;
    const rawRefresh = String(request.nextUrl.searchParams.get('refresh') || '').toLowerCase();
    const forceRefresh = rawRefresh === 'true' || rawRefresh === '1';
    const cacheKey = `${user.tenantId}:${requestedLocationId || 'active'}`;

    if (!forceRefresh) {
      const cached = PLACE_PAYLOAD_CACHE.get(cacheKey);
      if (cached && cached.expiresAt > Date.now()) {
        return NextResponse.json(cached.data, {
          headers: {
            'Cache-Control': 'private, max-age=60, stale-while-revalidate=180',
          },
        });
      }
    }

    const tenant = await db.tenant.findUnique({
      where: { id: user.tenantId },
      include: {
        brandProfile: true,
      },
    });

    const reviewWhere = { tenantId: user.tenantId, ...(await googleReviewScope(user.tenantId)) };

    const [reviews, totalReviews, dbServices] = await Promise.all([
      db.review.findMany({
        where: reviewWhere,
        select: { rating: true, createdAt: true, responseJson: true, source: true },
      }),
      db.review.count({
        where: reviewWhere,
      }),
      ((db as any).service
        ? (db as any).service
            .findMany({
              where: { tenantId: user.tenantId, isActive: true },
              orderBy: { createdAt: 'asc' },
              take: 40,
              select: {
                id: true,
                slug: true,
                name: true,
                description: true,
                longDescription: true,
                category: true,
                basePrice: true,
                duration: true,
              },
            })
            .catch(() => [])
        : Promise.resolve([])),
    ]);

    const sourceBreakdown: Record<string, number> = { google: 0, internal: 0, website: 0, sms: 0, qr: 0 };
    for (const r of reviews) {
      const s = ((r as any).source || 'google').toLowerCase();
      sourceBreakdown[s] = (sourceBreakdown[s] || 0) + 1;
    }

    const repliedCount = reviews.filter((r) => {
      try {
        const parsed = JSON.parse(r.responseJson || '{}');
        return Boolean(parsed.text);
      } catch {
        return false;
      }
    }).length;

    const responseRate = totalReviews > 0 ? Math.round((repliedCount / totalReviews) * 100) : 0;
    const avgRating =
      totalReviews > 0
        ? Number((reviews.reduce((acc, r) => acc + (r.rating || 5), 0) / totalReviews).toFixed(1))
        : 0;

    let tenantSettings: Record<string, any> = {};
    if ((tenant as any)?.settingsJson) {
      try {
        tenantSettings = JSON.parse((tenant as any).settingsJson);
      } catch {}
    }
    const mergedSeoServices = mergeStructuredServices(tenantSettings, dbServices);
    const effectiveServicesList = mergedSeoServices.map((s) => s.name);

    const fallbackName =
      (typeof tenantSettings.activeGbpTitle === 'string' && tenantSettings.activeGbpTitle.trim()) ||
      (typeof tenantSettings.locationName === 'string' && tenantSettings.locationName.trim()) ||
      tenant?.brandProfile?.businessName ||
      tenant?.name ||
      'Business Profile';
    const fallbackCategory =
      (typeof tenantSettings.activeGbpCategory === 'string' && tenantSettings.activeGbpCategory.trim()) ||
      tenant?.brandProfile?.industry ||
      (tenant as any)?.industry ||
      'Professional Services';
    const formatCleanAddress = (raw?: string | null): string => {
      if (!raw || typeof raw !== 'string') return '';
      const trimmed = raw.trim();
      if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
        try {
          const parsed = JSON.parse(trimmed);
          if (parsed && typeof parsed === 'object') {
            const parts = [
              parsed.street,
              parsed.city,
              parsed.state,
              parsed.pincode || parsed.zip,
              parsed.country && parsed.country !== 'IN' ? parsed.country : null,
            ].filter((p): p is string => typeof p === 'string' && p.trim().length > 0);
            if (parts.length > 0) return parts.join(', ');
          }
        } catch {}
      }
      return trimmed;
    };

    const rawCandidateAddress =
      (typeof tenantSettings.activeGbpAddress === 'string' && tenantSettings.activeGbpAddress.trim()) ||
      (tenant as any)?.address ||
      tenant?.brandProfile?.location ||
      (tenant as any)?.city ||
      '';
    const fallbackAddress = formatCleanAddress(rawCandidateAddress);
    const fallbackCity =
      (typeof tenantSettings.activeGbpCity === 'string' && tenantSettings.activeGbpCity.trim()) ||
      (tenant as any)?.city ||
      null;
    const fallbackPlaceId =
      (typeof tenantSettings.activeGbpPlaceId === 'string' && tenantSettings.activeGbpPlaceId.trim()) ||
      (tenant as any)?.googlePlaceId ||
      null;
    const fallbackPhone = tenant?.phone || '';
    const fallbackWebsite = tenant?.website || '';
    let storedServiceAreas: string[] = [];
    try {
      const parsedAreas = JSON.parse((tenant as any)?.serviceAreasJson || '[]');
      if (Array.isArray(parsedAreas)) {
        storedServiceAreas = parsedAreas
          .filter((a: unknown): a is string => typeof a === 'string' && a.trim().length > 0)
          .map((a) => a.trim())
          .slice(0, 20);
      }
    } catch {}
    if (storedServiceAreas.length === 0 && tenant?.brandProfile?.serviceArea) {
      storedServiceAreas = tenant.brandProfile.serviceArea
        .split(',')
        .map((a) => a.trim())
        .filter(Boolean)
        .slice(0, 20);
    }
    const fallbackDescription =
      [
        (tenant as any)?.description,
        tenant?.brandProfile?.aiGeneratedSummary,
        tenantSettings.activeGbpDescription,
        tenantSettings.aboutBusiness,
        tenantSettings.description,
      ]
        .filter((d): d is string => typeof d === 'string' && d.trim().length > 0)
        .sort((a, b) => b.trim().length - a.trim().length)[0] || '';

    let regularHours: any = null;
    if ((tenant as any)?.businessHoursJson) {
      try {
        const parsed = JSON.parse((tenant as any).businessHoursJson);
        if (parsed && typeof parsed === 'object' && Object.keys(parsed).length > 0) {
          regularHours = parsed;
        }
      } catch {}
    }

    // Calculate genuine profile completeness matching Google Profile Strength gauge (e.g. 76% when secondary info is pending)
    const computeCompleteness = (
      t: string,
      c: string,
      a: string,
      p: string,
      w: string,
      d?: string,
      sCount?: number,
      logoPresent?: boolean,
      openingDatePresent?: boolean,
      attributesPresent?: boolean,
      hoursPresent?: boolean,
    ) => {
      let score = 0;
      const missing: string[] = [];
      if (t && t !== 'Business Profile') score += 15; else missing.push('Business Name');
      if (c && c !== 'Professional Services') score += 15; else missing.push('Primary Category');
      if (a) score += 15; else missing.push('Address / Location');
      if (p) score += 15; else missing.push('Phone Number');
      if (w) score += 8; else missing.push('Website');
      if (hoursPresent ?? Boolean(regularHours)) score += 8; else missing.push('Regular Hours');
      if (d && d.trim().length >= 30) score += 5; else missing.push('Description');
      if (sCount && sCount >= 3) score += 5; else missing.push('Services');
      if (logoPresent) score += 5; else missing.push('Logo');
      if (openingDatePresent) score += 5; else missing.push('Opening Date');
      if (attributesPresent) score += 5; else missing.push('Business Attributes');
      if (tenantSettings.specialHours && tenantSettings.specialHours.length > 0) score += 4; else missing.push('Special Hours');

      return { score: Math.min(100, Math.max(score, 20)), missing };
    };

    const googleAccount = await prepareGoogleAccount(user.tenantId, requestedLocationId);
    const { connectionState } = await resolveGoogleConnectionState(user.tenantId, googleAccount);

    const hasLogo = Boolean(tenant?.logo || (tenant as any)?.brandProfile?.logoUrl);
    const hasOpeningDate = Boolean(tenantSettings.openingDate);
    const hasAttributes = Boolean(tenantSettings.attributes && Object.keys(tenantSettings.attributes).length > 0);

    const publicUrls = resolveTenantPublicUrls(
      tenant ? { name: fallbackName, slug: tenant.slug, publicSlug: (tenant as any).publicSlug } : { name: fallbackName },
      { ...tenantSettings, bookingLink: undefined },
    );
    const defaultBookingUrl = publicUrls.bookingUrl;
    const savedBookingUrl =
      (typeof tenantSettings.googlePlaceActions?.appointmentUri === 'string' &&
      tenantSettings.googlePlaceActions.appointmentUri.trim()
        ? tenantSettings.googlePlaceActions.appointmentUri.trim()
        : '') ||
      (typeof tenantSettings.bookingLink === 'string' && tenantSettings.bookingLink.trim()
        ? tenantSettings.bookingLink.trim()
        : '') ||
      null;
    const isBookingPageActive =
      (tenant as any)?.publicProfileEnabled !== false &&
      tenantSettings?.bookingPageConfig?.onlineBookingEnabled !== false;

    if (!googleAccount) {
      const placesBackfill = await fetchPublicPlacesBackfill(fallbackPlaceId);
      const resolvedFallbackCategory = placesBackfill?.category || fallbackCategory;
      const resolvedFallbackAddress = fallbackAddress || placesBackfill?.formattedAddress || '';
      const resolvedFallbackPhone = fallbackPhone || placesBackfill?.phone || '';
      const resolvedFallbackWebsite = fallbackWebsite || placesBackfill?.website || '';
      const resolvedFallbackHours = regularHours || placesBackfill?.regularHours || null;
      const resolvedFallbackReviews = totalReviews > 0 ? totalReviews : (placesBackfill?.userRatingCount ?? 0);
      const resolvedFallbackRating = totalReviews > 0 ? avgRating : (placesBackfill?.rating ?? 0);

      const { score, missing } = computeCompleteness(
        fallbackName,
        resolvedFallbackCategory,
        resolvedFallbackAddress,
        resolvedFallbackPhone,
        resolvedFallbackWebsite,
        fallbackDescription,
        tenantSettings.services?.length,
        hasLogo,
        hasOpeningDate,
        hasAttributes,
        Boolean(resolvedFallbackHours),
      );

      const disconnectedPayload = {
        isConnected: false,
        connectionState,
        place: null,
        tenantFallback: {
          name: fallbackName,
          category: resolvedFallbackCategory,
          address: resolvedFallbackAddress,
          city: fallbackCity,
          phone: resolvedFallbackPhone,
          website: resolvedFallbackWebsite,
          description: fallbackDescription,
          serviceAreas: storedServiceAreas,
          placeId: fallbackPlaceId,
          mapsUrl:
            placesBackfill?.mapsUri ||
            (fallbackPlaceId
              ? `https://www.google.com/maps/place/?q=place_id:${fallbackPlaceId}`
              : null),
          reviewUrl: fallbackPlaceId
            ? `https://search.google.com/local/writereview?placeid=${fallbackPlaceId}`
            : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(fallbackName)}`,
          regularHours: resolvedFallbackHours,
          openNow: placesBackfill?.openNow ?? null,
          completionScore: score,
          missingFields: missing,
          communicationPhone: tenantSettings.communicationPhone || null,
          secondaryPhone: tenantSettings.secondaryPhone || null,
          aiReplySalutation: tenantSettings.aiReplySalutation || null,
          supportBranding: tenantSettings.supportBranding ?? true,
          additionalCategories: tenantSettings.additionalCategories || [],
          openingDate: tenantSettings.openingDate || null,
          services: effectiveServicesList,
          seoServices: mergedSeoServices,
          isFoodBusiness: isFoodBusinessCategory({
            category: resolvedFallbackCategory,
            additionalCategories: tenantSettings.additionalCategories || [],
            industry: tenant?.brandProfile?.industry || (tenant as any)?.industry,
          }),
          foodBusinessLabel: detectFoodBusinessLabel({
            category: resolvedFallbackCategory,
            additionalCategories: tenantSettings.additionalCategories || [],
            industry: tenant?.brandProfile?.industry || (tenant as any)?.industry,
          }),
          attributes: tenantSettings.attributes || {},
          specialHours: tenantSettings.specialHours || [],
          moreHours: tenantSettings.moreHours || {},
          googleBookingUrl: null,
          savedBookingUrl,
          bookingUrl: savedBookingUrl,
          defaultBookingUrl,
          placeActionLinks: [],
          aiModeReadiness: computeGoogleAiModeReadiness({
            gbpConnected: false,
            address: resolvedFallbackAddress,
            publicProfileEnabled: (tenant as any)?.publicProfileEnabled,
            bookingEnabled: tenantSettings?.bookingPageConfig?.onlineBookingEnabled,
            aiModeEnabled: tenantSettings?.googleAiModeEnabled,
            liveGoogleAppointmentLink: null,
            savedBookingUrl,
            aiModeBookingUrl: publicUrls.aiModeBookingUrl,
          }),
        },
        metrics: {
          totalViews: 0,
          searchImpressions: 0,
          mapsImpressions: 0,
          callClicks: 0,
          directionRequests: 0,
          websiteClicks: 0,
          bookings: 0,
          totalReviews: resolvedFallbackReviews,
          avgRating: resolvedFallbackRating,
          responseRate,
          sourceBreakdown,
          last30Days: null,
        },
      };

      return NextResponse.json(disconnectedPayload, {
        headers: {
          'Cache-Control': 'no-store, max-age=0',
        },
      });
    }

    // Connected Google Account: Fetch genuine place details, performance metrics & live Place Action Links in parallel
    const [placeDetailsResult, perfResult, placeActionsResult] = await Promise.allSettled([
      fetchGoogleBusinessPlaceDetails(googleAccount, { forceRefresh }),
      fetchGoogleBusinessPerformanceMetrics(googleAccount),
      listGooglePlaceActions(googleAccount),
    ]);

    const placeActionLinks =
      placeActionsResult.status === 'fulfilled' && Array.isArray(placeActionsResult.value)
        ? placeActionsResult.value
        : [];
    const liveGoogleAppointmentLink =
      placeActionLinks.find((l) => l.placeActionType === 'APPOINTMENT')?.uri || null;
    const effectiveBookingUrl = liveGoogleAppointmentLink || savedBookingUrl || null;

    const placeDetails: {
      title: string;
      liveTitleFetched?: boolean;
      category?: string;
      address?: string;
      city?: string;
      regionCode?: string;
      serviceAreas?: string[];
      isServiceAreaBusiness?: boolean;
      phone?: string;
      website?: string;
      placeId?: string | null;
      mapsUri?: string;
      metadata?: Record<string, any>;
      regularHours?: Record<string, { open: boolean; openTime: string; closeTime: string }>;
      serviceItems?: Array<{ name: string; description: string; category?: string }>;
    } = placeDetailsResult.status === 'fulfilled'
      ? placeDetailsResult.value
      : {
          title: fallbackName,
          category: fallbackCategory,
          address: fallbackAddress,
          city: fallbackCity || undefined,
          phone: fallbackPhone,
          website: fallbackWebsite,
          placeId: fallbackPlaceId,
          mapsUri: undefined,
        };

    let searchImpressions = 0;
    let mapsImpressions = 0;
    let callClicks = 0;
    let directionRequests = 0;
    let websiteClicks = 0;
    let bookings = 0;
    let last30Days: {
      searchImpressions: number;
      mapsImpressions: number;
      totalViews: number;
      callClicks: number;
      directionRequests: number;
      websiteClicks: number;
      bookings: number;
      conversations: number;
    } | null = null;

    if (perfResult.status === 'fulfilled') {
      const perf = perfResult.value as any;
      searchImpressions = perf.searchImpressions || 0;
      mapsImpressions = perf.mapsImpressions || 0;
      callClicks = perf.callClicks || 0;
      directionRequests = perf.directionRequests || 0;
      websiteClicks = perf.websiteClicks || 0;
      bookings = perf.bookings || 0;
      last30Days = perf.last30Days || null;
    }

    const meta = (googleAccount.metadata || {}) as Record<string, any>;
    const isPendingApproval = Boolean(meta.pendingApiApproval);
    const googleEmail = (meta.googleEmail as string) || '';
    const googleName = (meta.googleName as string) || '';
    const googlePicture = (meta.googlePicture as string) || '';

    const candidatePlaceId =
      placeDetails.placeId ||
      meta.placeId ||
      fallbackPlaceId ||
      null;
    const needsPlacesBackfill =
      Boolean(candidatePlaceId) &&
      (totalReviews === 0 ||
        (!regularHours && !placeDetails.regularHours) ||
        !placeDetails.address ||
        !placeDetails.category);
    const placesBackfill = needsPlacesBackfill
      ? await fetchPublicPlacesBackfill(candidatePlaceId)
      : null;

    const liveGoogleTitle =
      placeDetails.liveTitleFetched && typeof placeDetails.title === 'string' && placeDetails.title.trim()
        ? placeDetails.title.trim()
        : '';

    const resolvedTitle =
      liveGoogleTitle ||
      (typeof meta.locationTitle === 'string' && meta.locationTitle.trim() ? meta.locationTitle.trim() : '') ||
      (googleAccount.accountName && googleAccount.accountName !== 'accounts/primary'
        ? googleAccount.accountName
        : isPendingApproval
          ? (placeDetails.title && placeDetails.title !== fallbackName
              ? placeDetails.title
              : (googleName ? `${googleName}${googleEmail ? ` (${googleEmail})` : ''}` : (googleEmail || placeDetails.title || fallbackName)))
          : (placeDetails.title || fallbackName));
    const resolvedCategory = placeDetails.category || placesBackfill?.category || fallbackCategory;
    const resolvedAddress = placeDetails.address || placesBackfill?.formattedAddress || fallbackAddress;
    const resolvedCity = placeDetails.city || fallbackCity || null;
    const resolvedRegionCode = placeDetails.regionCode || (tenant as any)?.country || null;
    const resolvedPhone = placeDetails.phone || placesBackfill?.phone || fallbackPhone;
    const resolvedWebsite = placeDetails.website || placesBackfill?.website || fallbackWebsite;
    const resolvedHours = regularHours || placeDetails.regularHours || placesBackfill?.regularHours || null;
    const resolvedMapsUrl = placeDetails.mapsUri || placesBackfill?.mapsUri;
    const resolvedTotalReviews = totalReviews > 0 ? totalReviews : (placesBackfill?.userRatingCount ?? 0);
    const resolvedAvgRating = totalReviews > 0 ? avgRating : (placesBackfill?.rating ?? 0);
    const resolvedPlaceId = candidatePlaceId;

    // Auto-sync live Google Business Profile title & geo metadata to Tenant, Workspace, BrandProfile & SocialAccount
    const needsIdentitySync =
      Boolean(liveGoogleTitle && liveGoogleTitle !== tenant?.name) ||
      Boolean(liveGoogleTitle && liveGoogleTitle !== tenantSettings.activeGbpTitle) ||
      Boolean(liveGoogleTitle && liveGoogleTitle !== meta.locationTitle) ||
      Boolean(resolvedCity && (!(tenant as any)?.city || (tenant as any).city !== resolvedCity)) ||
      Boolean(resolvedRegionCode && (!(tenant as any)?.country || (tenant as any).country !== resolvedRegionCode));

    if (needsIdentitySync) {
      await syncWorkspaceBusinessIdentity({
        tenantId: user.tenantId,
        locationId: googleAccount.accountId,
        title: liveGoogleTitle || undefined,
        category: resolvedCategory,
        address: resolvedAddress,
        city: resolvedCity,
        country: resolvedRegionCode,
        placeId: resolvedPlaceId,
        source: 'gbp_live_sync',
      }).catch(() => {});
    }

    const totalViews = searchImpressions + mapsImpressions;

    const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const now = new Date();
    const months: string[] = [];
    for (let i = 5; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      months.push(monthNames[d.getMonth()]);
    }
    const zeroSeries = months.map(() => 0);
    const monthlyTrends = {
      months,
      views: zeroSeries,
      calls: zeroSeries,
      directions: zeroSeries,
      website: zeroSeries,
      bookings: zeroSeries,
      interactions: zeroSeries,
    };

    const effectiveLast30Days = last30Days || {
      views: 0,
      totalViews: 0,
      searches: 0,
      searchImpressions: 0,
      mapsImpressions: 0,
      calls: callClicks,
      callClicks,
      directions: directionRequests,
      directionRequests,
      website: websiteClicks,
      websiteClicks,
      bookings,
      conversations: 0,
    };

    const { score, missing } = computeCompleteness(
      resolvedTitle,
      resolvedCategory,
      resolvedAddress,
      resolvedPhone,
      resolvedWebsite,
      fallbackDescription,
      tenantSettings.services?.length,
      hasLogo,
      hasOpeningDate,
      hasAttributes,
      Boolean(resolvedHours),
    );

    const reviewUrl = resolvedPlaceId
      ? `https://search.google.com/local/writereview?placeid=${resolvedPlaceId}`
      : resolvedMapsUrl ||
        meta.mapsUri ||
        (resolvedTitle
          ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
              `${resolvedTitle} ${resolvedAddress || ''}`.trim()
            )}`
          : null);

    let pendingGoogleUpdate = getPendingGoogleUpdate(tenant?.settingsJson);
    if (pendingGoogleUpdate && pendingGoogleUpdate.status === 'PENDING') {
      const submittedMs = new Date(pendingGoogleUpdate.submittedAt).getTime();
      const ageMinutes = (Date.now() - submittedMs) / (1000 * 60);
      const googleFinished = placeDetails?.metadata?.hasPendingEdits === false;
      if (googleFinished || Number.isNaN(ageMinutes) || ageMinutes > 5) {
        pendingGoogleUpdate = {
          ...pendingGoogleUpdate,
          status: 'COMPLETED',
          hasPendingEdits: false,
        };
        await setPendingGoogleUpdate(user.tenantId, pendingGoogleUpdate).catch(() => {});
      }
    }

    const googleServiceItems = Array.isArray(placeDetails.serviceItems) ? placeDetails.serviceItems : [];
    const connectedSeoServices: StructuredSeoService[] = (() => {
      if (googleServiceItems.length === 0) return mergedSeoServices;
      const byName = new Map(mergedSeoServices.map((s) => [s.name.trim().toLowerCase(), { ...s }]));
      for (const gSvc of googleServiceItems) {
        const key = gSvc.name.trim().toLowerCase();
        if (!key) continue;
        const existing = byName.get(key);
        if (!existing) {
          byName.set(key, {
            name: gSvc.name.trim(),
            description: gSvc.description || '',
            category: gSvc.category,
            syncedToGoogle: true,
          });
        } else {
          if (!existing.description.trim() && gSvc.description.trim()) {
            existing.description = gSvc.description.trim();
          }
          existing.syncedToGoogle = true;
          byName.set(key, existing);
        }
      }
      return Array.from(byName.values());
    })();
    const connectedServicesList = connectedSeoServices.map((s) => s.name);

    const connectedPayload = {
      isConnected: true,
      connectionState,
      isPendingApproval,
      googleEmail,
      googleName,
      googlePicture,
      place: {
        locationId: googleAccount.accountId,
        title: resolvedTitle,
        category: resolvedCategory,
        address: resolvedAddress,
        city: resolvedCity,
        regionCode: resolvedRegionCode,
        serviceAreas:
          storedServiceAreas.length > 0
            ? storedServiceAreas
            : placeDetails.serviceAreas || [],
        isServiceAreaBusiness: Boolean(placeDetails.isServiceAreaBusiness),
        phone: resolvedPhone,
        website: resolvedWebsite,
        description: fallbackDescription,
        regularHours: resolvedHours,
        openNow: placesBackfill?.openNow ?? null,
        placeId: resolvedPlaceId,
        mapsUrl: resolvedMapsUrl,
        reviewUrl,
        isVerified: !isPendingApproval,
        isPendingApproval,
        googleEmail,
        googleName,
        googlePicture,
        status: isPendingApproval ? 'PENDING_APPROVAL' : 'ACTIVE',
        statusMessage: isPendingApproval
          ? 'Google Account connected. Listing locations pending Google API access approval (0 QPM quota).'
          : 'Google Business Profile connected and active (300 QPM approved).',
        completionScore: score,
        missingFields: missing,
        communicationPhone: tenantSettings.communicationPhone || null,
        secondaryPhone: tenantSettings.secondaryPhone || null,
        aiReplySalutation: tenantSettings.aiReplySalutation || null,
        supportBranding: tenantSettings.supportBranding ?? true,
        additionalCategories: tenantSettings.additionalCategories || [],
        openingDate: tenantSettings.openingDate || null,
        services: connectedServicesList,
        seoServices: connectedSeoServices,
        isFoodBusiness: isFoodBusinessCategory({
          category: resolvedCategory,
          additionalCategories: tenantSettings.additionalCategories || [],
          industry: tenant?.brandProfile?.industry || (tenant as any)?.industry,
        }),
        foodBusinessLabel: detectFoodBusinessLabel({
          category: resolvedCategory,
          additionalCategories: tenantSettings.additionalCategories || [],
          industry: tenant?.brandProfile?.industry || (tenant as any)?.industry,
        }),
        attributes: tenantSettings.attributes || {},
        specialHours: tenantSettings.specialHours || [],
        moreHours: tenantSettings.moreHours || {},
        googleBookingUrl: liveGoogleAppointmentLink,
        savedBookingUrl,
        bookingUrl: effectiveBookingUrl,
        defaultBookingUrl,
        placeActionLinks,
        pendingGoogleUpdate: pendingGoogleUpdate || null,
        aiModeReadiness: computeGoogleAiModeReadiness({
          gbpConnected: !isPendingApproval,
          address: resolvedAddress,
          publicProfileEnabled: (tenant as any)?.publicProfileEnabled,
          bookingEnabled: tenantSettings?.bookingPageConfig?.onlineBookingEnabled,
          aiModeEnabled: tenantSettings?.googleAiModeEnabled,
          liveGoogleAppointmentLink,
          savedBookingUrl,
          aiModeBookingUrl: publicUrls.aiModeBookingUrl,
        }),
      },
      metrics: {
        totalViews,
        searchImpressions,
        mapsImpressions,
        callClicks,
        directionRequests,
        websiteClicks,
        bookings,
        totalReviews: resolvedTotalReviews,
        avgRating: resolvedAvgRating,
        responseRate,
        sourceBreakdown,
        last30Days: effectiveLast30Days,
        monthlyTrends,
      },
    };

    PLACE_PAYLOAD_CACHE.set(cacheKey, { data: connectedPayload, expiresAt: Date.now() + CACHE_TTL_MS });

    return NextResponse.json(connectedPayload, {
      headers: {
        'Cache-Control': 'private, max-age=60, stale-while-revalidate=180',
      },
    });
  } catch (error: unknown) {
    console.error('Error fetching GBP place:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to fetch GBP place' },
      { status: 500 },
    );
  }
}

/**
 * PATCH /api/gbp/place
 * Update business basics, category, phone, website, opening hours, or description.
 */
export async function PATCH(request: NextRequest) {
  try {
    const user = await getAuthUser(request);
    if (!user || !user.tenantId) {
      return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
    }

    const body = await request.json().catch(() => ({}));

    // If pushing live to Google, enforce short pending lock unless caller passes forceOverride
    if (body.pushToGoogle === true && body.forceOverride !== true) {
      const tenantForLock = await db.tenant.findUnique({
        where: { id: user.tenantId },
        select: { settingsJson: true },
      });
      const lockCheck = checkAndEnforcePendingLock(tenantForLock?.settingsJson);
      if (lockCheck.locked) {
        return NextResponse.json(
          {
            error: lockCheck.reason,
            locked: true,
            pending: lockCheck.pending,
          },
          { status: 409 },
        );
      }
    }

    const updateData: Record<string, unknown> = {};

    if (typeof body.title === 'string' && body.title.trim()) {
      updateData.name = body.title.trim();
    }
    if (typeof body.phone === 'string') {
      updateData.phone = body.phone.trim();
    }
    if (typeof body.address === 'string') {
      updateData.address = body.address.trim();
    }
    if (typeof body.website === 'string') {
      updateData.website = body.website.trim() || null;
    }
    if (typeof body.category === 'string') {
      updateData.industry = body.category.trim();
    }
    if (typeof body.description === 'string') {
      updateData.description = body.description.trim();
    }
    if (body.regularHours && typeof body.regularHours === 'object') {
      updateData.businessHoursJson = JSON.stringify(body.regularHours);
    }
    let cleanedServiceAreas: string[] | null = null;
    if (Array.isArray(body.serviceAreas)) {
      cleanedServiceAreas = stripPlaceholderServiceAreas(body.serviceAreas).slice(0, 20);
      updateData.serviceAreasJson = JSON.stringify(cleanedServiceAreas);
    }

    // Handle settingsJson updates (WhatsApp communication phone, secondary phone, AI salutation, branding, additional categories, opening date, services, attributes, special hours, more hours)
    const hasSettingsField =
      typeof body.communicationPhone !== 'undefined' ||
      typeof body.secondaryPhone !== 'undefined' ||
      typeof body.aiReplySalutation !== 'undefined' ||
      typeof body.supportBranding !== 'undefined' ||
      typeof body.additionalCategories !== 'undefined' ||
      typeof body.openingDate !== 'undefined' ||
      typeof body.services !== 'undefined' ||
      typeof body.seoServices !== 'undefined' ||
      typeof body.attributes !== 'undefined' ||
      typeof body.specialHours !== 'undefined' ||
      typeof body.moreHours !== 'undefined';

    let resolvedSeoServices: StructuredSeoService[] | null = null;
    if (Array.isArray(body.seoServices)) {
      resolvedSeoServices = body.seoServices
        .filter((s: any) => s && typeof s.name === 'string' && s.name.trim())
        .map((s: any) => ({
          id: typeof s.id === 'string' ? s.id : undefined,
          name: String(s.name).trim(),
          description: typeof s.description === 'string' ? s.description.trim().slice(0, 500) : '',
          targetKeyword: typeof s.targetKeyword === 'string' ? s.targetKeyword.trim() : undefined,
          category: typeof s.category === 'string' ? s.category.trim() : undefined,
          syncedToGoogle: Boolean(s.syncedToGoogle),
        }));
    } else if (Array.isArray(body.services)) {
      const currentTenantForSvc = await db.tenant.findUnique({
        where: { id: user.tenantId },
        select: { settingsJson: true },
      });
      let existingSettings: Record<string, any> = {};
      try {
        existingSettings = JSON.parse(currentTenantForSvc?.settingsJson || '{}');
      } catch {}
      const existingByName = new Map(
        mergeStructuredServices(existingSettings).map((s) => [s.name.toLowerCase(), s]),
      );
      resolvedSeoServices = body.services
        .map((s: unknown) => (typeof s === 'string' ? s.trim() : ''))
        .filter(Boolean)
        .map((name: string) => {
          const prev = existingByName.get(name.toLowerCase());
          return prev ? prev : { name, description: '' };
        });
    }

    let currentTenantForGeo: {
      name?: string | null;
      industry?: string | null;
      city?: string | null;
      address?: string | null;
      brandProfile?: { businessName?: string | null; industry?: string | null; location?: string | null } | null;
    } | null = null;

    if (resolvedSeoServices) {
      currentTenantForGeo = await db.tenant.findUnique({
        where: { id: user.tenantId },
        select: {
          name: true,
          industry: true,
          city: true,
          address: true,
          brandProfile: { select: { businessName: true, industry: true, location: true } },
        },
      });
      const tCity =
        currentTenantForGeo?.city ||
        currentTenantForGeo?.brandProfile?.location ||
        (currentTenantForGeo?.address ? currentTenantForGeo.address.split(',')[0].trim() : '') ||
        'Patna';
      const tName =
        currentTenantForGeo?.brandProfile?.businessName ||
        currentTenantForGeo?.name ||
        'our business';

      resolvedSeoServices = resolvedSeoServices.map((s) => {
        const cleanDesc = (s.description || '').trim();
        return {
          ...s,
          // Preserve custom user descriptions as typed; auto-generate only when left blank on explicit request
          description: cleanDesc
            ? cleanDesc.slice(0, 500)
            : body.autoFillDescriptions === true
              ? finalizeLocalizedServiceDescription('', {
                  serviceName: s.name,
                  targetKeyword: s.targetKeyword,
                  city: tCity,
                  businessName: tName,
                })
              : '',
        };
      });
    }

    let currentSettings: Record<string, any> = {};
    if (hasSettingsField || body.pushToGoogle === true) {
      const currentTenant = await db.tenant.findUnique({
        where: { id: user.tenantId },
        select: { settingsJson: true },
      });
      try {
        currentSettings = JSON.parse(currentTenant?.settingsJson || '{}');
      } catch {}
    }

    if (hasSettingsField) {

      if (typeof body.communicationPhone !== 'undefined') {
        currentSettings.communicationPhone = String(body.communicationPhone).trim();
      }
      if (typeof body.secondaryPhone !== 'undefined') {
        currentSettings.secondaryPhone = String(body.secondaryPhone).trim();
      }
      if (typeof body.aiReplySalutation !== 'undefined') {
        currentSettings.aiReplySalutation = String(body.aiReplySalutation).trim();
      }
      if (typeof body.supportBranding !== 'undefined') {
        currentSettings.supportBranding = Boolean(body.supportBranding);
      }
      if (typeof body.additionalCategories !== 'undefined') {
        currentSettings.additionalCategories = Array.isArray(body.additionalCategories) ? body.additionalCategories : [];
      }
      if (typeof body.openingDate !== 'undefined') {
        currentSettings.openingDate = String(body.openingDate).trim();
      }
      if (resolvedSeoServices) {
        currentSettings.seoServices = resolvedSeoServices;
        currentSettings.services = resolvedSeoServices.map((s) => s.name);
      } else if (typeof body.services !== 'undefined') {
        currentSettings.services = Array.isArray(body.services) ? body.services : [];
      }
      if (typeof body.attributes !== 'undefined') {
        currentSettings.attributes = typeof body.attributes === 'object' && body.attributes !== null ? body.attributes : {};
      }
      if (typeof body.specialHours !== 'undefined') {
        currentSettings.specialHours = Array.isArray(body.specialHours) ? body.specialHours : [];
      }
      if (typeof body.moreHours !== 'undefined') {
        currentSettings.moreHours = typeof body.moreHours === 'object' && body.moreHours !== null ? body.moreHours : {};
      }
      if (typeof body.category === 'string' || resolvedSeoServices || typeof body.description === 'string') {
        delete currentSettings.businessIntelligence;
      }
      updateData.settingsJson = JSON.stringify(currentSettings);
    }

    if (Object.keys(updateData).length > 0) {
      await db.tenant.update({
        where: { id: user.tenantId },
        data: updateData,
      });
      invalidateBusinessIntelligence(user.tenantId);

      if (resolvedSeoServices) {
        await upsertTenantStructuredServices(user.tenantId, resolvedSeoServices, {
          syncMissingToInactive: true,
        });
      }

      // Synchronize phone to owner user record so Phone OTP login automatically recognizes the business owner
      if (updateData.phone) {
        await db.user.updateMany({
          where: { tenantId: user.tenantId, role: 'owner' },
          data: { phone: String(updateData.phone).trim() },
        }).catch((err) => {
          console.warn('[PATCH /api/gbp/place] User phone sync notice:', err);
        });
      }

      // Sync edited name/category/address across Workspace, settingsJson.activeGbpTitle, bookingPageConfig, BrandProfile & SocialAccount
      await syncWorkspaceBusinessIdentity({
        tenantId: user.tenantId,
        locationId: typeof body.locationId === 'string' ? body.locationId : undefined,
        title: typeof updateData.name === 'string' ? updateData.name : undefined,
        category: typeof updateData.industry === 'string' ? updateData.industry : undefined,
        address: typeof updateData.address === 'string' ? updateData.address : undefined,
        source: 'manual_edit',
        forceSyncPrimary: true,
      }).catch(() => {});

      // Sync to brandProfile if it exists (preserving website/serviceArea/description fields)
      const brandProfile = await db.brandProfile.findUnique({
        where: { tenantId: user.tenantId },
      });
      if (brandProfile) {
        await db.brandProfile.update({
          where: { tenantId: user.tenantId },
          data: {
            ...(updateData.name ? { businessName: updateData.name as string } : {}),
            ...(updateData.industry ? { industry: updateData.industry as string } : {}),
            ...(updateData.website !== undefined ? { website: updateData.website as string } : {}),
            ...(updateData.address ? { location: updateData.address as string } : {}),
            ...(cleanedServiceAreas ? { serviceArea: cleanedServiceAreas.join(', ') } : {}),
            ...(updateData.description !== undefined ? { aiGeneratedSummary: updateData.description as string } : {}),
          },
        });
      }
    }

    // Optional live Google Business Profile writeback (categories, services, description, websiteUri, attributes)
    let syncedToGoogle = false;
    let appliedMasks: string[] = [];
    let googleWarnings: string[] = [];

    if (body.pushToGoogle === true) {
      try {
        const googleAccount = await prepareGoogleAccount(
          user.tenantId,
          typeof body.locationId === 'string' ? body.locationId : undefined,
        );
        if (googleAccount?.accessToken) {
          const pushRes = await updateGoogleBusinessProfile(googleAccount, {
            ...(typeof updateData.description === 'string' ? { description: updateData.description } : {}),
            ...(typeof updateData.website === 'string' && updateData.website
              ? { websiteUri: updateData.website }
              : {}),
            ...(typeof updateData.phone === 'string' && updateData.phone
              ? { primaryPhone: updateData.phone }
              : {}),
            ...(body.regularHours && typeof body.regularHours === 'object'
              ? { regularHours: body.regularHours }
              : {}),
            ...(Array.isArray(body.additionalCategories)
              ? { additionalCategories: body.additionalCategories }
              : {}),
            ...(resolvedSeoServices && resolvedSeoServices.length > 0
              ? {
                  primaryCategory:
                    currentSettings.activeGbpCategory ||
                    currentSettings.category ||
                    currentTenantForGeo?.brandProfile?.industry ||
                    currentTenantForGeo?.industry ||
                    undefined,
                  serviceItems: resolvedSeoServices.map((s) => ({
                    name: s.name,
                    description: s.description,
                  })),
                }
              : {}),
            ...(body.attributes && typeof body.attributes === 'object'
              ? { attributes: body.attributes }
              : {}),
          });
          appliedMasks = pushRes.appliedMasks;
          googleWarnings = pushRes.warnings;
          syncedToGoogle = appliedMasks.length > 0;

          const servicesSynced = appliedMasks.includes('serviceItems');
          if (resolvedSeoServices && resolvedSeoServices.length > 0) {
            resolvedSeoServices = resolvedSeoServices.map((s) => ({
              ...s,
              syncedToGoogle: servicesSynced ? true : Boolean(s.syncedToGoogle),
            }));
            currentSettings.seoServices = resolvedSeoServices;
            await db.tenant.update({
              where: { id: user.tenantId },
              data: { settingsJson: JSON.stringify(currentSettings) },
            });
          }

          if (body.pushToGoogle && resolvedSeoServices && resolvedSeoServices.length > 0 && !servicesSynced) {
            const svcWarn = pushRes.warnings.find((w) => w.toLowerCase().includes('services catalog'));
            if (svcWarn && !googleWarnings.includes(svcWarn)) {
              googleWarnings.unshift(svcWarn);
            }
          }

          // Also sync Place Actions (Booking / Appointment) if configured
          try {
            const { syncGooglePlaceActionsForTenant } = await import('@/lib/gbp/place-actions-sync');
            const actionSync = await syncGooglePlaceActionsForTenant({
              tenantId: user.tenantId,
              includeAppointment: true,
              googleAccount,
            });
            if (actionSync?.syncedActions && actionSync.syncedActions.length > 0) {
              syncedToGoogle = true;
              appliedMasks.push(...actionSync.syncedActions);
            }
            if (actionSync?.warnings && actionSync.warnings.length > 0) {
              googleWarnings.push(...actionSync.warnings);
            }
          } catch (actionErr: unknown) {
            console.warn('[PATCH /api/gbp/place] Place Action sync notice:', actionErr);
          }

          if (syncedToGoogle) {
            try {
              const { syncGbpProtectionBaselineFields } = await import('@/lib/gbp/profile-protection');
              await syncGbpProtectionBaselineFields(user.tenantId, {
                ...(typeof updateData.phone === 'string' && updateData.phone ? { phone: updateData.phone } : {}),
                ...(typeof updateData.website === 'string' ? { website: updateData.website } : {}),
                ...(typeof updateData.address === 'string' && updateData.address ? { address: updateData.address } : {}),
                ...(body.regularHours && typeof body.regularHours === 'object'
                  ? { regularHours: body.regularHours }
                  : {}),
              });
            } catch (protSyncErr) {
              console.warn('[PATCH /api/gbp/place] protection baseline sync warning:', protSyncErr);
            }
          }
        }
      } catch (gErr: unknown) {
        googleWarnings.push(gErr instanceof Error ? gErr.message : 'Google Business sync notice');
      }

      if (syncedToGoogle) {
        const hasVerificationWarning = googleWarnings.some((w) =>
          /verif|voice\s*of\s*merchant|permission|suspended/i.test(w),
        );
        const newPending: PendingGoogleUpdate = {
          status: hasVerificationWarning ? 'VERIFICATION_REQUIRED' : 'PENDING',
          type: 'profile',
          label: 'Profile Details & Services',
          submittedAt: new Date().toISOString(),
          targetFields: appliedMasks,
          hasPendingEdits: true,
          notes: googleWarnings.length > 0 ? googleWarnings.join(', ') : undefined,
        };
        await setPendingGoogleUpdate(user.tenantId, newPending).catch(() => {});
        sendBgosGbpUpdatePendingEmail({
          tenantId: user.tenantId,
          updateLabel: 'Profile Details & Services',
          updateType: 'profile',
          requiresVerification: hasVerificationWarning,
        }).catch((err) => console.warn('[sendBgosGbpUpdatePendingEmail error]:', err));
      }
    }

    invalidatePlacePayloadCache(user.tenantId);
    invalidateBootstrapCache(user.tenantId);

    import('@/lib/bgos-business-chatbot')
      .then(({ ensureAndSyncBusinessChatbot }) =>
        ensureAndSyncBusinessChatbot(user.tenantId!, {
          triggerSource: 'gbp_place_update',
        }),
      )
      .catch(() => {});

    return NextResponse.json({
      success: true,
      message: syncedToGoogle
        ? 'Business profile saved and synced to Google Business Profile.'
        : 'Business profile updated successfully.',
      updated: updateData,
      seoServices: resolvedSeoServices || undefined,
      syncedToGoogle,
      servicesSynced: appliedMasks.includes('serviceItems'),
      appliedMasks,
      googleWarnings,
    });
  } catch (error: unknown) {
    console.error('Error updating GBP place:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to update GBP place' },
      { status: 500 },
    );
  }
}
