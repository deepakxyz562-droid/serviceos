import { db } from '@/lib/db';
import { resolveBusinessPresenceMode, type BusinessPresenceMode } from '@/lib/seo/presence-mode';
import {
  mergeStructuredServices,
  isServiceSeoDescriptionOptimal,
} from '@/lib/gbp/seo-context';
import {
  analyzeGbpSuspensionRisks,
  type GbpSuspensionShieldResult,
} from '@/lib/gbp/suspension-shield';
import { isFoodBusinessCategory } from '@/lib/gbp/business-type';
import { countFoodMenuItems, normalizeFoodMenuDocument } from '@/lib/gbp/food-menu';

export type AuditCheckGroup = 'basics' | 'competitors' | 'activity';

export interface AuditCheckItem {
  id: string;
  category: string;
  group?: AuditCheckGroup;
  label: string;
  passed: boolean;
  scoreWeight: number;
  currentValue?: string;
  recommendation: string;
  actionRequired: string;
}

export interface GbpAuditGroupSummary {
  basics: { passed: number; total: number };
  competitors: { passed: number; total: number };
  activity: { passed: number; total: number };
}

export interface GbpAuditResult {
  score: number;
  grade: string;
  isFullyOptimized: boolean;
  checks: AuditCheckItem[];
  groupSummary?: GbpAuditGroupSummary;
  monthlyPace?: {
    postsLast30d: number;
    postsTarget: number;
    reviewsLast30d: number;
    reviewsTarget: number;
    photosLast30d: number;
    photosTarget: number;
  };
  missingCount: number;
  recommendations: string[];
  connectedToGoogle: boolean;
  reviewsCount: number;
  presenceMode?: BusinessPresenceMode;
  websiteSeoScore?: number | null;
  suspensionShield?: GbpSuspensionShieldResult;
}

function safeParseArray(json: string | null | undefined): string[] {
  try {
    const v = json ? JSON.parse(json) : [];
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

/**
 * Deterministic 0-100% Google Business Profile completeness audit across the
 * local-ranking factors Google publishes (identity, SEO content, hours,
 * service area, booking conversion, catalog, media freshness).
 *
 * Shared by:
 *   - GET /api/gbp/audit          (audit UI)
 *   - GET /api/gbp/marketing-score (composite Marketing Score)
 *   - GET /api/gbp/growth-actions ("Complete your Profile" task card)
 */
export async function computeGbpAudit(tenantId: string): Promise<GbpAuditResult> {
  const tenant = await db.tenant.findUnique({
    where: { id: tenantId },
    include: { brandProfile: true },
  });

  if (!tenant) {
    throw new Error('Tenant not found');
  }

  const { prepareGoogleAccount } = await import('@/lib/social/google-account-helper');
  const { googleReviewScope } = await import('@/lib/social/google-review-scope');

  const [googleAccount, reviewScope] = await Promise.all([
    prepareGoogleAccount(tenantId),
    googleReviewScope(tenantId),
  ]);

  const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
  const [reviewsCount, photosCount, servicesCount, dbServices, postsLast30d, reviewsLast30d, photosLast30d] = await Promise.all([
    db.review?.count?.({ where: { tenantId, ...reviewScope } }).catch(() => 0) ?? 0,
    db.socialPost
      ?.count?.({
        where: { tenantId, mediaUrls: { not: '[]' } },
      })
      .catch(() => 0) ?? 0,
    db.service?.count?.({ where: { tenantId } }).catch(() => 0) ?? 0,
    db.service
      ?.findMany?.({
        where: { tenantId, isActive: true },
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
      .catch(() => []) ?? [],
    db.socialPost
      ?.count?.({
        where: { tenantId, status: 'published', publishedAt: { gte: thirtyDaysAgo } },
      })
      .catch(() => 0) ?? 0,
    db.review
      ?.count?.({
        where: { tenantId, ...reviewScope, createdAt: { gte: thirtyDaysAgo } },
      })
      .catch(() => 0) ?? 0,
    db.socialPost
      ?.count?.({
        where: { tenantId, mediaUrls: { not: '[]' }, createdAt: { gte: thirtyDaysAgo } },
      })
      .catch(() => 0) ?? 0,
  ]);

  const brand = tenant.brandProfile;
  let settings: Record<string, any> = {};
  try {
    settings = JSON.parse(tenant.settingsJson || '{}');
  } catch {}
  const presence = resolveBusinessPresenceMode({ tenant });

  const additionalCats = Array.isArray(settings.additionalCategories)
    ? settings.additionalCategories.filter((c: unknown) => typeof c === 'string' && c.trim().length > 0)
    : [];
  const legacyServices = safeParseArray(brand?.services);
  const effectiveSecondaryCount = additionalCats.length > 0 ? additionalCats.length : legacyServices.length;

  const mergedServices = mergeStructuredServices(settings, dbServices);
  const optimizedServiceDescCount = mergedServices.filter((s) =>
    isServiceSeoDescriptionOptimal(s?.description),
  ).length;
  const incompleteServiceDescCount = mergedServices.filter(
    (s) => !isServiceSeoDescriptionOptimal(s?.description),
  ).length;
  const unsyncedServiceCount = googleAccount
    ? mergedServices.filter((s) => !s?.syncedToGoogle).length
    : 0;
  const effectiveServicesCount = Math.max(
    servicesCount,
    Array.isArray(settings.services) ? settings.services.length : 0,
    mergedServices.length,
  );
  const descCandidates = [
    typeof tenant.description === 'string' ? tenant.description.trim() : '',
    brand?.aiGeneratedSummary && typeof brand.aiGeneratedSummary === 'string' ? brand.aiGeneratedSummary.trim() : '',
    typeof settings.activeGbpDescription === 'string' ? settings.activeGbpDescription.trim() : '',
    typeof settings.aboutBusiness === 'string' ? settings.aboutBusiness.trim() : '',
    typeof settings.description === 'string' ? settings.description.trim() : '',
    typeof (tenant as any).seoDescription === 'string' ? (tenant as any).seoDescription.trim() : '',
  ].filter(Boolean);

  // Pick the best / longest populated candidate so a short stub never shadows a valid description
  descCandidates.sort((a, b) => b.length - a.length);
  const longDescValue = descCandidates[0] || '';

  // Auto-heal: if we have a valid description candidate and tenant.description is missing or too short, sync it
  if (longDescValue.length >= 120 && (!tenant.description || tenant.description.trim().length < 100)) {
    void db.tenant
      .update({
        where: { id: tenantId },
        data: { description: longDescValue },
      })
      .catch(() => {});
    if (brand?.id) {
      void db.brandProfile
        .update({
          where: { id: brand.id },
          data: { aiGeneratedSummary: longDescValue },
        })
        .catch(() => {});
    }
  }

  const effectivePhone = (
    tenant.phone ||
    (brand as any)?.phone ||
    settings.phone ||
    settings.primaryPhone ||
    ''
  ).trim();

  const effectiveWebsite = (
    (brand as any)?.website ||
    settings.website ||
    settings.websiteUrl ||
    settings.storeUrl ||
    ((tenant as any).website || '')
  ).trim();

  const effectiveAddress = (
    tenant.address ||
    (brand as any)?.address ||
    settings.address ||
    settings.businessAddress ||
    settings.streetAddress ||
    ((tenant as any).locationAddress || '')
  ).trim();

  const checks: AuditCheckItem[] = [
    {
      id: 'business_name_and_category',
      category: 'Core Identity',
      label: 'Business Name & Primary Category',
      passed: Boolean(tenant.name && (brand?.industry || (tenant as any).businessType)),
      scoreWeight: 15,
      currentValue: `${tenant.name} (${brand?.industry || (tenant as any).businessType || 'Missing Category'})`,
      recommendation: 'Ensure your primary category matches your highest-revenue local search query.',
      actionRequired: 'Set your primary business category in Business Settings.',
    },
    {
      id: 'business_address',
      category: 'Core Identity',
      label: 'Storefront Address & GPS Location',
      passed: Boolean(effectiveAddress && effectiveAddress.length >= 8),
      scoreWeight: 15,
      currentValue: effectiveAddress || 'Missing physical storefront address',
      recommendation: 'Google Maps requires an exact street address to rank your listing in "Near Me" searches and calculate driving directions.',
      actionRequired: 'Add your business street address and GPS pin in Business Profile.',
    },
    {
      id: 'phone_number',
      category: 'Contact & Conversion',
      label: 'Primary Phone Number & Direct Call Action',
      passed: Boolean(effectivePhone && effectivePhone.length >= 7),
      scoreWeight: 15,
      currentValue: effectivePhone || 'Missing phone number',
      recommendation: '60% of Google Maps mobile searchers call businesses directly. Adding a verified phone number boosts direct inquiries.',
      actionRequired: 'Add your primary business phone number.',
    },
    {
      id: 'website_url',
      category: 'Contact & Conversion',
      label: 'Website URL & Online Storefront Link',
      passed: Boolean(effectiveWebsite && effectiveWebsite.length > 3),
      scoreWeight: 10,
      currentValue: effectiveWebsite || 'Missing website link',
      recommendation: 'Profiles with a linked website receive 35% more clicks and drive qualified traffic to your online catalog.',
      actionRequired: 'Add your website or BGOS storefront link.',
    },
    {
      id: 'secondary_categories',
      category: 'Core Identity',
      label: 'Secondary Business Categories',
      passed: additionalCats.length >= 2,
      scoreWeight: 10,
      currentValue:
        additionalCats.length > 0
          ? `${additionalCats.length} secondary category(ies) set`
          : `${effectiveSecondaryCount} tag(s) — no secondary GBP categories saved yet`,
      recommendation: 'Add 2-5 competitor-backed secondary categories so Google indexes you for related nearby searches.',
      actionRequired: 'Run 1-Click Auto-Optimize inside Growth Actions or AI Growth Autopilot.',
    },
    {
      id: 'optimized_description',
      category: 'SEO Content',
      label: 'SEO-Rich Long Description (Up to 750 Chars)',
      passed: longDescValue.length >= 150,
      scoreWeight: 15,
      currentValue: longDescValue ? `${longDescValue.length} characters` : 'Empty or too short',
      recommendation: 'Google GBP descriptions support up to 750 characters. Include your city name, Search Terms, and service specialties.',
      actionRequired: 'Generate an SEO-optimized description with our 1-click AI optimizer.',
    },
    {
      id: 'business_hours',
      category: 'Operations',
      label: 'Complete Operating Hours & Weekend Schedule',
      passed:
        Boolean(settings.businessHours && Object.keys(settings.businessHours).length > 0) ||
        Boolean(settings.operatingHours && Object.keys(settings.operatingHours).length > 0) ||
        Boolean((tenant as any).businessHoursJson && (tenant as any).businessHoursJson !== '{}'),
      scoreWeight: 10,
      currentValue:
        settings.businessHours || settings.operatingHours || ((tenant as any).businessHoursJson && (tenant as any).businessHoursJson !== '{}')
          ? 'Operating hours configured'
          : 'Not configured',
      recommendation: 'Profiles with accurate opening hours receive 42% more direction requests on Google Maps.',
      actionRequired: 'Add your opening hours in Business Profile so Google can display them.',
    },
    {
      id: 'service_areas',
      category: 'Local Reach',
      label: 'Service Area Radius & Cities',
      passed: Boolean(
        safeParseArray((tenant as any).serviceAreasJson).length > 0 ||
          brand?.serviceArea ||
          (tenant as any).city,
      ),
      scoreWeight: 15,
      currentValue: (() => {
        const list = safeParseArray((tenant as any).serviceAreasJson);
        if (list.length > 0) return `${list.length} area(s): ${list.slice(0, 3).join(', ')}${list.length > 3 ? '…' : ''}`;
        return brand?.serviceArea || (tenant as any).city || 'Not specified';
      })(),
      recommendation: 'Define up to 20 nearby cities or neighborhoods you serve to rank in the Google Maps Local 3-Pack.',
      actionRequired: 'Add up to 20 local service areas in Manage Profile.',
    },
    {
      id: 'booking_link',
      category: 'Conversion',
      label: 'Dedicated GBP Landing Page / Booking Link',
      passed: Boolean(
        settings.googlePlaceActions?.appointmentUri ||
          settings.bookingLink ||
          (brand as any)?.bookingLink ||
          settings.onlineBookingEnabled === true ||
          (tenant as any).publicProfileEnabled === true
      ),
      scoreWeight: 15,
      currentValue:
        settings.googlePlaceActions?.appointmentUri
          ? 'Synced to Google Appointments button'
          : settings.bookingLink || (brand as any)?.bookingLink
            ? 'Booking link configured'
            : (tenant as any).publicProfileEnabled
              ? 'Dedicated GBP Landing Page active'
              : 'Not configured',
      recommendation: 'Linking a dedicated localized GBP Landing Page and Booking URL on Google Search & Maps converts discovery views directly into bookings.',
      actionRequired: 'Sync your BGOS Booking URL & Landing Page to Google Business Profile.',
    },
    {
      id: 'services_catalog',
      category: 'Catalog',
      label: 'Services with 140–280 Char Localized SEO Descriptions',
      passed:
        effectiveServicesCount >= 3 &&
        incompleteServiceDescCount === 0 &&
        unsyncedServiceCount === 0,
      scoreWeight: 10,
      currentValue:
        effectiveServicesCount === 0
          ? 'No services added yet'
          : incompleteServiceDescCount > 0
            ? `${effectiveServicesCount} service(s) — ${incompleteServiceDescCount} missing 140–280 char details`
            : unsyncedServiceCount > 0
              ? `${effectiveServicesCount} service(s) — ${unsyncedServiceCount} pending Google sync`
              : `${effectiveServicesCount} service(s) (${optimizedServiceDescCount} optimized & synced)`,
      recommendation:
        'Add at least 3 services, each with a 140–280 character localized description synced to Google Business Profile.',
      actionRequired: 'Auto-write missing service details & sync to Google',
    },
    {
      id: 'fresh_photos',
      category: 'Media Freshness',
      label: 'Media Gallery & Fresh Photos (Min 5)',
      passed: photosCount >= 3,
      scoreWeight: 10,
      currentValue: `${photosCount} photo(s) published/scheduled`,
      recommendation: 'Profiles with 10+ photos get 35% more clicks to their website. Keep fresh with weekly photo uploads.',
      actionRequired: 'Bulk upload photos using the AI Photo Scheduler.',
    },
    ...(isFoodBusinessCategory({
      category: (typeof settings.activeGbpCategory === 'string' && settings.activeGbpCategory) || brand?.industry,
      additionalCategories: additionalCats,
      industry: (tenant as any).industry || (tenant as any).businessType,
    })
      ? (() => {
          const menuDoc = normalizeFoodMenuDocument(
            settings.gbpFoodMenu,
            tenant.country === 'IN' ? 'INR' : 'USD',
          );
          const itemCount = countFoodMenuItems(menuDoc);
          return [
            {
              id: 'food_menu_catalog',
              category: 'Restaurant Menu',
              label: 'Google Business Profile Food Menu (Min 5 Dishes)',
              passed: itemCount >= 5 && (!googleAccount || Boolean(menuDoc.syncedToGoogle)),
              scoreWeight: 10,
              currentValue:
                itemCount === 0
                  ? 'No menu dishes added yet'
                  : googleAccount && !menuDoc.syncedToGoogle
                    ? `${itemCount} dish(es) saved locally — pending Google sync`
                    : `${itemCount} dish(es) synced across ${menuDoc.sections.length} section(s)`,
              recommendation:
                'Diners search specific dishes on Google Maps. Sync structured menu sections, prices, and Veg/Non-Veg tags to Google.',
              actionRequired: 'Add menu dishes or scan your menu card in Food Menu Manager.',
            } satisfies AuditCheckItem,
          ];
        })()
      : []),
  ];

  const passedWeight = checks.filter((c) => c.passed).reduce((sum, c) => sum + c.scoreWeight, 0);
  const totalWeight = checks.reduce((sum, c) => sum + c.scoreWeight, 0);
  const score = Math.round((passedWeight / totalWeight) * 100);
  const missingChecks = checks.filter((c) => !c.passed);

  const suspensionShield = analyzeGbpSuspensionRisks({
    name:
      (typeof settings.activeGbpTitle === 'string' && settings.activeGbpTitle.trim()) ||
      brand?.businessName ||
      tenant.name,
    address:
      (typeof settings.activeGbpAddress === 'string' && settings.activeGbpAddress.trim()) ||
      tenant.address ||
      brand?.location ||
      (tenant as any).city,
    phone: tenant.phone || settings.communicationPhone,
    website: effectiveWebsite,
    category:
      (typeof settings.activeGbpCategory === 'string' && settings.activeGbpCategory.trim()) ||
      brand?.industry ||
      (tenant as any).industry,
    openingDate: settings.openingDate,
  });

  const COMPETITOR_CHECK_IDS = new Set([
    'business_description',
    'seo_description',
    'secondary_categories',
    'additional_categories',
    'target_keywords',
    'services_catalog',
    'services_descriptions',
  ]);
  const ACTIVITY_CHECK_IDS = new Set([
    'photos_freshness',
    'photo_freshness',
    'reviews_velocity',
    'monthly_posts',
  ]);

  const taggedChecks: AuditCheckItem[] = checks.map((c) => {
    const group: AuditCheckGroup = ACTIVITY_CHECK_IDS.has(c.id)
      ? 'activity'
      : COMPETITOR_CHECK_IDS.has(c.id)
        ? 'competitors'
        : 'basics';
    return { ...c, group };
  });

  const groupSummary: GbpAuditGroupSummary = {
    basics: {
      passed: taggedChecks.filter((c) => c.group === 'basics' && c.passed).length,
      total: taggedChecks.filter((c) => c.group === 'basics').length,
    },
    competitors: {
      passed: taggedChecks.filter((c) => c.group === 'competitors' && c.passed).length,
      total: taggedChecks.filter((c) => c.group === 'competitors').length,
    },
    activity: {
      passed: taggedChecks.filter((c) => c.group === 'activity' && c.passed).length,
      total: taggedChecks.filter((c) => c.group === 'activity').length,
    },
  };

  return {
    score,
    grade: score >= 90 ? 'A+' : score >= 80 ? 'A' : score >= 70 ? 'B' : score >= 50 ? 'C' : 'D',
    isFullyOptimized: score === 100,
    checks: taggedChecks,
    groupSummary,
    monthlyPace: {
      postsLast30d,
      postsTarget: 4,
      reviewsLast30d,
      reviewsTarget: 3,
      photosLast30d,
      photosTarget: 4,
    },
    missingCount: missingChecks.length,
    recommendations: missingChecks.map((m) => m.recommendation),
    connectedToGoogle: Boolean(googleAccount),
    reviewsCount,
    presenceMode: presence.mode,
    websiteSeoScore:
      typeof settings.seoAuditSnapshot?.websiteScore === 'number'
        ? settings.seoAuditSnapshot.websiteScore
        : null,
    suspensionShield,
  };
}
