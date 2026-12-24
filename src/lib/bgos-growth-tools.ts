import {
  FESTIVAL_GROUPS_META,
  getFestivalGroupsWithCounts,
  searchFestivalCatalog,
} from '../../shared/festival-catalog';
import { UNIVERSAL_VERTICALS, normalizeCategoryContext } from '@/lib/designs/category-taxonomy';

export interface RatingCalculationResult {
  valid: boolean;
  error?: string;
  alreadyAtOrAbove: boolean;
  impossibleExactFive: boolean;
  currentRating: number;
  currentCount: number;
  targetRating: number;
  fiveStarReviewsNeeded: number;
  projectedTotalReviews: number;
  projectedRatingAfterFiveStars: number;
  ratingAfterOneBadReview: number;
  goalSummaryText: string;
}

/**
 * Computes an estimated number of consecutive 5-star reviews required to lift
 * an arithmetic average rating from currentRating to targetRating.
 * Explicitly returns honest bounds when targetRating >= 5.0 and non-5★ reviews exist.
 */
export function calculateReviewsNeededForTarget(params: {
  currentRating: number;
  currentCount: number;
  targetRating: number;
}): RatingCalculationResult {
  const currentRating = Number(params.currentRating);
  const currentCount = Math.round(Number(params.currentCount));
  const targetRating = Number(params.targetRating);

  if (!Number.isFinite(currentRating) || currentRating < 1 || currentRating > 5) {
    return {
      valid: false,
      error: 'Current rating must be between 1.0 and 5.0.',
      alreadyAtOrAbove: false,
      impossibleExactFive: false,
      currentRating: 0,
      currentCount: 0,
      targetRating: 0,
      fiveStarReviewsNeeded: 0,
      projectedTotalReviews: 0,
      projectedRatingAfterFiveStars: 0,
      ratingAfterOneBadReview: 0,
      goalSummaryText: '',
    };
  }

  if (!Number.isFinite(currentCount) || currentCount < 1 || currentCount > 1_000_000) {
    return {
      valid: false,
      error: 'Total reviews must be at least 1.',
      alreadyAtOrAbove: false,
      impossibleExactFive: false,
      currentRating,
      currentCount: 0,
      targetRating,
      fiveStarReviewsNeeded: 0,
      projectedTotalReviews: 0,
      projectedRatingAfterFiveStars: currentRating,
      ratingAfterOneBadReview: currentRating,
      goalSummaryText: '',
    };
  }

  if (!Number.isFinite(targetRating) || targetRating < 1.1 || targetRating > 5) {
    return {
      valid: false,
      error: 'Target rating must be between 1.1 and 5.0.',
      alreadyAtOrAbove: false,
      impossibleExactFive: false,
      currentRating,
      currentCount,
      targetRating: 0,
      fiveStarReviewsNeeded: 0,
      projectedTotalReviews: currentCount,
      projectedRatingAfterFiveStars: currentRating,
      ratingAfterOneBadReview: currentRating,
      goalSummaryText: '',
    };
  }

  const currentPoints = currentRating * currentCount;
  const ratingAfterOneBadReview = Number(((currentPoints + 1) / (currentCount + 1)).toFixed(2));

  if (targetRating <= currentRating) {
    return {
      valid: true,
      alreadyAtOrAbove: true,
      impossibleExactFive: false,
      currentRating,
      currentCount,
      targetRating,
      fiveStarReviewsNeeded: 0,
      projectedTotalReviews: currentCount,
      projectedRatingAfterFiveStars: currentRating,
      ratingAfterOneBadReview,
      goalSummaryText: `Already at ${currentRating.toFixed(1)}★ (${currentCount} reviews). Keep a 5★ buffer to protect against sudden drops.`,
    };
  }

  if (targetRating >= 5 && currentRating < 5) {
    return {
      valid: true,
      alreadyAtOrAbove: false,
      impossibleExactFive: true,
      currentRating,
      currentCount,
      targetRating,
      fiveStarReviewsNeeded: 0,
      projectedTotalReviews: currentCount,
      projectedRatingAfterFiveStars: currentRating,
      ratingAfterOneBadReview,
      goalSummaryText:
        'An exact 5.00 average is mathematically impossible once any sub-5★ review exists. Aim for 4.9★ (which displays as 4.9–5.0 rounded).',
    };
  }

  // Solve: (currentPoints + 5x) / (currentCount + x) >= targetRating  =>  x >= (targetRating * currentCount - currentPoints) / (5 - targetRating)
  const denominator = 5 - targetRating;
  const rawNeeded = (targetRating * currentCount - currentPoints) / denominator;
  const fiveStarReviewsNeeded = Math.max(1, Math.ceil(rawNeeded));
  const projectedTotalReviews = currentCount + fiveStarReviewsNeeded;
  const projectedRatingAfterFiveStars = Number(
    ((currentPoints + 5 * fiveStarReviewsNeeded) / projectedTotalReviews).toFixed(2),
  );

  return {
    valid: true,
    alreadyAtOrAbove: false,
    impossibleExactFive: false,
    currentRating,
    currentCount,
    targetRating,
    fiveStarReviewsNeeded,
    projectedTotalReviews,
    projectedRatingAfterFiveStars,
    ratingAfterOneBadReview,
    goalSummaryText: `Estimated Goal: Collect ~${fiveStarReviewsNeeded} consecutive 5-star reviews to lift ${currentRating.toFixed(
      1,
    )}★ (${currentCount} reviews) toward ${targetRating.toFixed(1)}★.`,
  };
}

export interface ValidatedWhatsAppResult {
  valid: boolean;
  error?: string;
  countryCode: string;
  localDigits: string;
  e164Digits: string;
  waMeUrl: string;
  widgetHtmlSnippet: string;
}

/**
 * Validates country dialing code + subscriber phone digits and creates a safely encoded wa.me URL.
 */
export function buildValidatedWhatsAppLink(params: {
  countryCode: string;
  phone: string;
  message?: string;
  buttonLabel?: string;
}): ValidatedWhatsAppResult {
  const cc = (params.countryCode || '').replace(/\D+/g, '').slice(0, 4);
  const rawPhone = (params.phone || '').replace(/\D+/g, '').replace(/^0+/, '');
  if (!cc || cc.length < 1 || cc.length > 4) {
    return {
      valid: false,
      error: 'Enter a valid numeric country code (e.g. 91 for India, 61 for Australia, 1 for USA).',
      countryCode: cc,
      localDigits: rawPhone,
      e164Digits: '',
      waMeUrl: '',
      widgetHtmlSnippet: '',
    };
  }

  const localDigits = rawPhone.startsWith(cc) && rawPhone.length > 10 ? rawPhone.slice(cc.length) : rawPhone;
  const e164Digits = `${cc}${localDigits}`;
  if (localDigits.length < 6 || e164Digits.length < 8 || e164Digits.length > 15) {
    return {
      valid: false,
      error: 'Enter a valid phone number (6–13 local digits, 8–15 total international digits).',
      countryCode: cc,
      localDigits,
      e164Digits: '',
      waMeUrl: '',
      widgetHtmlSnippet: '',
    };
  }

  const cleanMessage = String(params.message || '').trim().slice(0, 500);
  const baseUrl = `https://wa.me/${e164Digits}`;
  const waMeUrl = cleanMessage ? `${baseUrl}?text=${encodeURIComponent(cleanMessage)}` : baseUrl;
  const safeLabel = String(params.buttonLabel || 'Chat on WhatsApp')
    .replace(/[<>&"]/g, '')
    .slice(0, 60);

  const widgetHtmlSnippet = `<a href="${waMeUrl}" target="_blank" rel="noopener noreferrer" style="display:inline-flex;align-items:center;gap:8px;padding:10px 18px;border-radius:999px;background:#25D366;color:#ffffff;font-family:system-ui,sans-serif;font-weight:700;font-size:14px;text-decoration:none;">${safeLabel}</a>`;

  return {
    valid: true,
    countryCode: cc,
    localDigits,
    e164Digits,
    waMeUrl,
    widgetHtmlSnippet,
  };
}

export interface FestivalCalendarEntry {
  festivalKey: string;
  label: string;
  emoji: string;
  description: string;
  assetCount: number;
  monthNumber: number;
  monthLabel: string;
  timingLabel: string;
  regionTag: 'India & Global' | 'India Regional' | 'Global Celebration';
  previewImageUrl?: string;
}

const FESTIVAL_TIMING_MAP: Record<
  string,
  { monthNumber: number; monthLabel: string; timingLabel: string; regionTag: FestivalCalendarEntry['regionTag'] }
> = {
  makar_sankranti: { monthNumber: 1, monthLabel: 'January', timingLabel: 'Mid-January (Jan 14–15)', regionTag: 'India Regional' },
  winter_ice_festival: { monthNumber: 1, monthLabel: 'January', timingLabel: 'Jan – Feb', regionTag: 'Global Celebration' },
  carnival: { monthNumber: 2, monthLabel: 'February', timingLabel: 'Feb – Early Mar', regionTag: 'Global Celebration' },
  holi: { monthNumber: 3, monthLabel: 'March', timingLabel: 'March (Spring Full Moon)', regionTag: 'India & Global' },
  st_patricks_day: { monthNumber: 3, monthLabel: 'March', timingLabel: 'March 17', regionTag: 'Global Celebration' },
  eid: { monthNumber: 3, monthLabel: 'March / April', timingLabel: 'Spring (Lunar Calendar)', regionTag: 'India & Global' },
  ram_navami: { monthNumber: 4, monthLabel: 'April', timingLabel: 'Late Mar – Apr', regionTag: 'India Regional' },
  baisakhi: { monthNumber: 4, monthLabel: 'April', timingLabel: 'April 13–14', regionTag: 'India Regional' },
  cherry_blossom: { monthNumber: 4, monthLabel: 'April', timingLabel: 'Late Mar – Apr', regionTag: 'Global Celebration' },
  songkran: { monthNumber: 4, monthLabel: 'April', timingLabel: 'April 13–15', regionTag: 'Global Celebration' },
  balloon_festival: { monthNumber: 6, monthLabel: 'June – October', timingLabel: 'Seasonal Summer/Autumn', regionTag: 'Global Celebration' },
  rakhi: { monthNumber: 8, monthLabel: 'August', timingLabel: 'August (Shravana Purnima)', regionTag: 'India & Global' },
  onam_pongal: { monthNumber: 8, monthLabel: 'August / Jan', timingLabel: 'Jan (Pongal) & Aug/Sep (Onam)', regionTag: 'India Regional' },
  ganesh_chaturthi: { monthNumber: 9, monthLabel: 'September', timingLabel: 'Late Aug – Sep', regionTag: 'India Regional' },
  oktoberfest: { monthNumber: 9, monthLabel: 'September', timingLabel: 'Mid-Sep – Early Oct', regionTag: 'Global Celebration' },
  navratri: { monthNumber: 10, monthLabel: 'October', timingLabel: 'Sep – Oct (9 Nights)', regionTag: 'India & Global' },
  durga_puja: { monthNumber: 10, monthLabel: 'October', timingLabel: 'October (Ashwin)', regionTag: 'India Regional' },
  lantern_festival: { monthNumber: 10, monthLabel: 'October', timingLabel: 'Autumn Full Moon', regionTag: 'Global Celebration' },
  halloween: { monthNumber: 10, monthLabel: 'October', timingLabel: 'October 31', regionTag: 'Global Celebration' },
  diwali: { monthNumber: 11, monthLabel: 'Oct / Nov', timingLabel: 'Oct – Nov (Peak Retail Season)', regionTag: 'India & Global' },
  chhath_puja: { monthNumber: 11, monthLabel: 'November', timingLabel: '6 Days Post-Diwali', regionTag: 'India Regional' },
  day_of_the_dead: { monthNumber: 11, monthLabel: 'November', timingLabel: 'November 1–2', regionTag: 'Global Celebration' },
  regional_cultural: { monthNumber: 11, monthLabel: 'Year-Round', timingLabel: 'Regional Fairs & Exhibitions', regionTag: 'India Regional' },
  christmas: { monthNumber: 12, monthLabel: 'December', timingLabel: 'Dec 20–25', regionTag: 'Global Celebration' },
  new_year: { monthNumber: 12, monthLabel: 'December', timingLabel: 'Dec 26 – Jan 2', regionTag: 'Global Celebration' },
};

/**
 * Derives lightweight calendar metadata directly from shared/festival-catalog.ts
 * without duplicating the 242-asset array.
 */
export function buildFestivalMarketingCalendarEntries(): FestivalCalendarEntry[] {
  const counts = getFestivalGroupsWithCounts();
  return counts
    .map((group) => {
      const meta = FESTIVAL_GROUPS_META[group.id] || {
        label: group.label,
        emoji: group.emoji,
        description: group.description,
      };
      const timing = FESTIVAL_TIMING_MAP[group.id] || {
        monthNumber: 12,
        monthLabel: 'Year-Round',
        timingLabel: 'Seasonal Celebration',
        regionTag: 'India & Global' as const,
      };
      const sample = searchFestivalCatalog({ festivalKey: group.id, limit: 1 }).items[0];
      return {
        festivalKey: group.id,
        label: meta.label,
        emoji: meta.emoji,
        description: meta.description,
        assetCount: group.count,
        monthNumber: timing.monthNumber,
        monthLabel: timing.monthLabel,
        timingLabel: timing.timingLabel,
        regionTag: timing.regionTag,
        previewImageUrl: sample?.url,
      };
    })
    .sort((a, b) => a.monthNumber - b.monthNumber || b.assetCount - a.assetCount);
}

export function generateGbpDescriptionsForBusiness(params: {
  businessName: string;
  category: string;
  city: string;
  usp?: string;
  services?: string;
}): Array<{ angle: string; text: string; length: number }> {
  const biz = (params.businessName || 'Our Business').trim().slice(0, 80);
  const cat = (params.category || 'Local Service').trim().slice(0, 60);
  const city = (params.city || 'your area').trim().slice(0, 50);
  const usp = (params.usp || 'transparent pricing, verified quality, and quick WhatsApp booking')
    .trim()
    .slice(0, 140);
  const services = (params.services || `${cat.toLowerCase()} consultations, express service, and local support`)
    .trim()
    .slice(0, 180);

  const ctx = normalizeCategoryContext(`${cat} ${biz}`);
  const vertical = UNIVERSAL_VERTICALS[ctx.verticalKey] || UNIVERSAL_VERTICALS.specialty_local_services;

  const variants = [
    {
      angle: 'Customer Trust & Conversion (SEO-Balanced)',
      text: `${biz} is a trusted ${cat.toLowerCase()} serving customers across ${city}. Known for ${usp}, we specialize in ${services}. Check our latest offers, verified customer reviews, or reserve directly in seconds via WhatsApp or our booking page.`.slice(
        0,
        740,
      ),
    },
    {
      angle: 'Problem-Solution & Keyword Rich',
      text: `Looking for reliable ${cat.toLowerCase()} in ${city}? ${biz} delivers ${vertical.defaultOfferCopy.bullets.join(', ').toLowerCase()} with clear upfront estimates. From ${services}, our experienced team serves individuals and families across ${city} every week. Message or call us today.`.slice(
        0,
        740,
      ),
    },
    {
      angle: 'Concise Mobile-First Profile',
      text: `Welcome to ${biz} in ${city} — your neighborhood destination for ${cat.toLowerCase()}. Highlights: ${usp}. Services include ${services}. Open for walk-ins, scheduled appointments, and instant WhatsApp support.`.slice(
        0,
        740,
      ),
    },
  ];

  return variants.map((v) => ({ ...v, length: v.text.length }));
}

export function generateLocalKeywordsForTrade(params: {
  service: string;
  city: string;
  extraArea?: string;
}): Array<{ group: string; keywords: string[] }> {
  const svc = (params.service || 'Dentist').trim().toLowerCase().slice(0, 60);
  const city = (params.city || 'Pune').trim().slice(0, 50);
  const area = (params.extraArea || '').trim().slice(0, 50);
  const loc = area ? `${area} ${city}` : city;
  const ctx = normalizeCategoryContext(svc);

  return [
    {
      group: 'High-Intent Local Map Searches',
      keywords: [
        `${svc} near me`,
        `best ${svc} in ${city}`,
        `top rated ${svc} ${loc}`,
        `${svc} open now in ${city}`,
      ],
    },
    {
      group: 'Pricing & Quote Intent',
      keywords: [
        `${svc} price in ${city}`,
        `affordable ${svc} ${city}`,
        `${svc} cost estimate ${city}`,
        `book ${svc} online ${loc}`,
      ],
    },
    {
      group: 'Trust, Reviews & Emergency',
      keywords: [
        `trusted ${svc} reviews ${city}`,
        `same day ${svc} ${loc}`,
        `${ctx.detectedSubject.toLowerCase()} specialist ${city}`,
        `verified ${svc} near ${loc}`,
      ],
    },
  ];
}
