import type { NextRequest } from 'next/server';
import { BGOS_PLANS } from '../../shared/bgos-plans';
import { BGOS_USD_PRICES } from './bgos-billing';
import {
  DEFAULT_BGOS_DOWNLOAD_URL,
  DEFAULT_BGOS_IOS_APP_STORE_URL,
  DEFAULT_BGOS_PLAY_STORE_URL,
  type MobilePlatform,
} from './bgos/open-handoff';
import { getIpLocation } from './ip-geolocation';
import { inferCountryFromTimeZone } from './locale-timezone';

export type BgosLandingRegion = 'india' | 'international';

export const BGOS_PLAY_STORE_URL = DEFAULT_BGOS_PLAY_STORE_URL;
export const BGOS_IOS_APP_STORE_URL = DEFAULT_BGOS_IOS_APP_STORE_URL;
export const BGOS_DOWNLOAD_URL = DEFAULT_BGOS_DOWNLOAD_URL;

export type BgosAgentKey =
  | 'reviews'
  | 'geogrid'
  | 'offers'
  | 'whatsapp'
  | 'competitors'
  | 'linkinbio';

export interface BgosLandingPlanItem {
  key: 'free' | 'starter' | 'growth' | 'business';
  name: string;
  tag: string;
  price: string;
  note: string;
  features: string[];
  cta: string;
  featured: boolean;
}

export interface BgosAuditPreset {
  biz: string;
  city: string;
  label: string;
  score: number;
  rankText: string;
  ratingText: string;
  completeText: string;
  missedText: string;
}

export interface BgosIndustryItem {
  name: string;
  image: string;
  badge: string;
  desc: string;
  sampleBusiness: string;
  sampleCity: string;
}

export interface BgosAgentContent {
  key: BgosAgentKey;
  tabLabel: string;
  tag: string;
  headline: string;
  subcopy: string;
  checklist: Array<{ bold: string; text: string }>;
}

export interface BgosLandingCopy {
  region: BgosLandingRegion;
  currency: 'INR' | 'USD';
  heroSub: string;
  heroStorefront: {
    name: string;
    reviewQuote: string;
    rescueTitle: string;
    missedCallText: string;
    rescuedText: string;
  };
  howItWorksStep2Desc: string;
  auditDefaultCity: string;
  auditCityPlaceholder: string;
  auditPresets: ReadonlyArray<BgosAuditPreset>;
  agents: ReadonlyArray<BgosAgentContent>;
  agentMock: {
    reviewerName: string;
    reviewSnippet: string;
    aiReplySnippet: string;
    rescueHeader: string;
    rescueAutoReply: string;
    rescueInbound: string;
    bioLinks: ReadonlyArray<string>;
  };
  linkInBioSectionDesc: string;
  linkInBioPaymentTitle: string;
  linkInBioPaymentSub: string;
  linkInBioVipSub: string;
  industries: ReadonlyArray<BgosIndustryItem>;
  compareAgencyCost: string;
  compareStartsFree: string;
  compareMessaging: string;
  pricingBadge: string;
  annualBadge: string;
  faqs: ReadonlyArray<{ q: string; a: string }>;
  footerTagline: string;
}

const REGION_GEO_HEADERS = [
  'x-vercel-ip-country',
  'cf-ipcountry',
  'x-country-code',
  'x-geo-country',
  'cloudfront-viewer-country',
  'fastly-client-country',
] as const;

export function parseBgosRegionParam(raw?: string | string[] | null): BgosLandingRegion | null {
  const value = (Array.isArray(raw) ? raw[0] : raw || '').trim().toLowerCase();
  if (!value) return null;
  if (value === 'in' || value === 'ind' || value === 'india' || value === 'inr') {
    return 'india';
  }
  if (
    value === 'intl' ||
    value === 'international' ||
    value === 'global' ||
    value === 'usd' ||
    value === 'us' ||
    value === 'uk' ||
    value === 'eu'
  ) {
    return 'international';
  }
  return null;
}

/**
 * Resolves initial landing region on the server without throwing when CDN geo headers
 * are unavailable. Explicit `?region=` always wins, then CDN country headers, then Accept-Language.
 */
export function resolveBgosLandingRegionFromRequest(params: {
  searchRegion?: string | string[] | null;
  headers?: Headers | null;
  fallback?: BgosLandingRegion;
}): BgosLandingRegion {
  const explicit = parseBgosRegionParam(params.searchRegion);
  if (explicit) return explicit;

  const hdrs = params.headers;
  if (hdrs) {
    for (const headerName of REGION_GEO_HEADERS) {
      const code = (hdrs.get(headerName) || '').trim().toUpperCase();
      if (/^[A-Z]{2}$/.test(code) && code !== 'XX' && code !== 'T1') {
        return code === 'IN' ? 'india' : 'international';
      }
    }

    const acceptLanguage = (hdrs.get('accept-language') || '').trim();
    if (acceptLanguage) {
      const primary = acceptLanguage.split(',')[0]?.split(';')[0]?.trim() || '';
      const regionMatch = primary.match(/[-_]([A-Za-z]{2})\b/);
      if (regionMatch) {
        return regionMatch[1].toUpperCase() === 'IN' ? 'india' : 'international';
      }
      if (/^(hi|ta|te|bn|mr|gu|kn|ml|pa|or)\b/i.test(primary)) {
        return 'india';
      }
    }
  }

  return params.fallback ?? 'india';
}

/**
 * Async server resolver for automatic GeoIP-first detection:
 *   1. Explicit `?region=` override (for QA)
 *   2. CDN Geo headers (`x-vercel-ip-country`, `cf-ipcountry`, etc.)
 *   3. Cached public IP geolocation (`getIpLocation`, capped at 700ms so SSR stays fast)
 *   4. `Accept-Language` header
 *   5. Fallback (`'india'`)
 */
export async function resolveBgosLandingRegionFromRequestAsync(params: {
  searchRegion?: string | string[] | null;
  headers?: Headers | null;
  fallback?: BgosLandingRegion;
}): Promise<{ region: BgosLandingRegion; resolvedFromGeo: boolean }> {
  const explicit = parseBgosRegionParam(params.searchRegion);
  if (explicit) return { region: explicit, resolvedFromGeo: true };

  const hdrs = params.headers;
  if (hdrs) {
    for (const headerName of REGION_GEO_HEADERS) {
      const code = (hdrs.get(headerName) || '').trim().toUpperCase();
      if (/^[A-Z]{2}$/.test(code) && code !== 'XX' && code !== 'T1') {
        return {
          region: code === 'IN' ? 'india' : 'international',
          resolvedFromGeo: true,
        };
      }
    }

    try {
      const ipLoc = await Promise.race([
        getIpLocation({ headers: hdrs } as unknown as NextRequest),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 700)),
      ]);
      const ipCode = (ipLoc?.countryCode || '').trim().toUpperCase();
      if (/^[A-Z]{2}$/.test(ipCode) && ipCode !== 'XX' && ipCode !== 'T1') {
        return {
          region: ipCode === 'IN' ? 'india' : 'international',
          resolvedFromGeo: true,
        };
      }
    } catch {
      // Non-fatal: fall through to Accept-Language / client timezone detection
    }
  }

  return {
    region: resolveBgosLandingRegionFromRequest(params),
    resolvedFromGeo: false,
  };
}

/**
 * Client-side region hint using browser timezone / language when server geo wasn't conclusive.
 */
export function detectClientBgosLandingRegion(): BgosLandingRegion | null {
  if (typeof window === 'undefined') return null;
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (tz) {
      if (/^Asia\/(Kolkata|Calcutta)$/i.test(tz)) {
        return 'india';
      }
      const tzCountry = inferCountryFromTimeZone(tz)?.code;
      if (tzCountry) {
        return tzCountry === 'IN' ? 'india' : 'international';
      }
      if (/^(America|Europe|Australia|Pacific|Africa|Atlantic|Indian|Antarctica)\//i.test(tz)) {
        return 'international';
      }
      if (/^Asia\//i.test(tz)) {
        return 'international';
      }
    }
  } catch {
    // Ignore Intl errors in constrained webviews
  }

  try {
    const lang = (navigator.language || '').trim();
    const match = lang.match(/[-_]([A-Za-z]{2})\b/);
    if (match) {
      return match[1].toUpperCase() === 'IN' ? 'india' : 'international';
    }
  } catch {
    // Ignore navigator access errors
  }

  return null;
}

/**
 * Builds the canonical Google Play Store install URL with Play Install Referrer attribution
 * so every "Start Free Trial" CTA tracks which placement, plan, and region drove the install.
 */
export function buildBgosPlayStoreTrialUrl(params?: {
  plan?: string;
  source?: string;
  region?: BgosLandingRegion;
}): string {
  try {
    const url = new URL(BGOS_PLAY_STORE_URL);
    const refParams = new URLSearchParams();
    refParams.set('utm_source', 'bgos_web');
    refParams.set('utm_medium', params?.source || 'landing_cta');
    if (params?.plan) refParams.set('plan', params.plan);
    if (params?.region) refParams.set('region', params.region);
    url.searchParams.set('referrer', refParams.toString());
    return url.toString();
  } catch {
    return BGOS_PLAY_STORE_URL;
  }
}

/**
 * Builds the platform-aware BGOS download/trial URL:
 *   - iOS     -> Apple App Store
 *   - Android -> Google Play Store (with Install Referrer attribution)
 *   - Desktop -> Universal /download page (auto-routes mobile scans, shows both stores on desktop)
 */
export function buildBgosStoreTrialUrl(params?: {
  platform?: MobilePlatform;
  plan?: string;
  source?: string;
  region?: BgosLandingRegion;
}): string {
  if (params?.platform === 'ios') {
    return BGOS_IOS_APP_STORE_URL;
  }
  if (params?.platform === 'android') {
    return buildBgosPlayStoreTrialUrl({
      plan: params.plan,
      source: params.source,
      region: params.region,
    });
  }
  return '/download';
}

export function buildBgosWebSignupTrialUrl(params?: {
  plan?: string;
  source?: string;
  region?: BgosLandingRegion;
}): string {
  const qs = new URLSearchParams();
  qs.set('product', 'bgos');
  qs.set('auth', 'register');
  if (params?.plan) qs.set('plan', params.plan);
  if (params?.source) qs.set('utm_source', params.source);
  if (params?.region) qs.set('region', params.region);
  return `/app?${qs.toString()}`;
}

export function getBgosLandingPlans(
  region: BgosLandingRegion,
  annualBilling: boolean,
): BgosLandingPlanItem[] {
  const isIndia = region === 'india';

  const starterMonthlyInr = BGOS_PLANS.starter.priceInr; // 499
  const growthMonthlyInr = BGOS_PLANS.growth.priceInr; // 1499
  const businessMonthlyInr = BGOS_PLANS.business.priceInr; // 3999

  const starterMonthlyUsd = BGOS_USD_PRICES.starter; // 16
  const growthMonthlyUsd = BGOS_USD_PRICES.growth; // 29
  const businessMonthlyUsd = BGOS_USD_PRICES.business; // 79

  // Annual USD matches backend 10-month/yr billing (`yearlyPriceUsd = effectiveUsd * 10`)
  const starterAnnualUsdPerMo = Math.round((starterMonthlyUsd * 10) / 12); // $13/mo ($160/yr)
  const growthAnnualUsdPerMo = Math.round((growthMonthlyUsd * 10) / 12); // $24/mo ($290/yr)
  const businessAnnualUsdPerMo = Math.round((businessMonthlyUsd * 10) / 12); // $66/mo ($790/yr)

  return [
    {
      key: 'free',
      name: 'Free',
      tag: '1 Location',
      price: isIndia ? '₹0' : '$0',
      note: 'Free forever • No card needed',
      features: [
        'Free Bio Card & Link in Bio (bgos.site/yourname)',
        'Unlimited links, wallpapers & per-link ⋮ share QR',
        'Google Maps Growth Audit score',
        '1 hosted intake form • QR review collector link',
      ],
      cta: 'Start Free on BGOS',
      featured: false,
    },
    {
      key: 'starter',
      name: 'Starter',
      tag: '1 Location',
      price: isIndia
        ? annualBilling
          ? '₹399'
          : `₹${starterMonthlyInr}`
        : annualBilling
          ? `$${starterAnnualUsdPerMo}`
          : `$${starterMonthlyUsd}`,
      note: isIndia
        ? annualBilling
          ? 'Billed annually (Save ₹1,200/yr)'
          : 'Launch offer: ₹111/mo for 3 mos (₹333), then ₹499/mo · 7-day free trial'
        : annualBilling
          ? `Billed $${starterMonthlyUsd * 10}/yr (Save $${starterMonthlyUsd * 2}/yr)`
          : 'Reg. $19/mo • 7-day free trial • Billed monthly',
      features: [
        isIndia
          ? 'Direct UPI Pay & QR, 1-Tap VIP alerts & CTR analytics'
          : '0% Fee Pay Links (Apple/Google Pay & Cards), VIP alerts & CTR',
        'AI chatbot & shared inbox',
        'Unlimited forms & appointment booking',
        'GBP posts, SEO audit & 3×3 grid',
        '200 AI studio images/mo • 1,000 contacts',
      ],
      cta: 'Start 7-Day Free Trial',
      featured: false,
    },
    {
      key: 'growth',
      name: 'Growth',
      tag: 'Most Popular',
      price: isIndia
        ? annualBilling
          ? '₹1,199'
          : `₹${growthMonthlyInr.toLocaleString('en-IN')}`
        : annualBilling
          ? `$${growthAnnualUsdPerMo}`
          : `$${growthMonthlyUsd}`,
      note: isIndia
        ? annualBilling
          ? 'Up to 3 Locations • Billed annually (Save ₹3,600/yr)'
          : 'Up to 3 Locations • Billed monthly'
        : annualBilling
          ? `Up to 3 Locations • Billed $${growthMonthlyUsd * 10}/yr (Save $${growthMonthlyUsd * 2}/yr)`
          : 'Up to 3 Locations • Billed monthly',
      features: [
        'Everything in Starter',
        isIndia
          ? '1-Tap WhatsApp Business reviews & chat'
          : '1-Tap SMS & WhatsApp reviews & chat',
        '12-Second AI review autopilot & alerts',
        'Weekly auto-published GBP offers',
        '600 AI studio images/mo • 10,000 contacts',
      ],
      cta: 'Start 7-Day Free Trial →',
      featured: true,
    },
    {
      key: 'business',
      name: 'Business',
      tag: 'Multi-Location',
      price: isIndia
        ? annualBilling
          ? '₹3,199'
          : `₹${businessMonthlyInr.toLocaleString('en-IN')}`
        : annualBilling
          ? `$${businessAnnualUsdPerMo}`
          : `$${businessMonthlyUsd}`,
      note: isIndia
        ? annualBilling
          ? 'Up to 25 Team Seats • Save ₹9,600/yr'
          : 'Up to 25 Team Seats • Billed monthly'
        : annualBilling
          ? `Up to 25 Team Seats • Billed $${businessMonthlyUsd * 10}/yr (Save $${businessMonthlyUsd * 2}/yr)`
          : 'Up to 25 Team Seats • Billed monthly',
      features: [
        'Everything in Growth',
        isIndia
          ? 'WhatsApp Repeat & Comeback Campaigns'
          : 'SMS & WhatsApp Repeat Comeback Campaigns',
        '5×5 Live Geo-Grid & Competitor Spy',
        '2,500 lead credits • 100,000 contacts',
      ],
      cta: 'Start Business Trial',
      featured: false,
    },
  ];
}

export function getBgosLandingCopy(region: BgosLandingRegion): BgosLandingCopy {
  if (region === 'international') {
    return {
      region: 'international',
      currency: 'USD',
      heroSub:
        'BGOS connects directly to your Google Business Profile to reply to reviews in 12 seconds, climb into the Top-3 Map Pack, and rescue missed calls via SMS & WhatsApp.',
      heroStorefront: {
        name: 'BrightSmile Dental & Implant',
        reviewQuote:
          '“Best dental clinic in Austin! Painless treatment and super polite team...”',
        rescueTitle: 'BGOS SMS & WhatsApp AI',
        missedCallText: 'Missed call from +1 (512) 555-0148 at 7:15 PM',
        rescuedText: '✓ Sent instant booking link → Slot Booked!',
      },
      howItWorksStep2Desc:
        'AI replies to reviews in 12s, posts weekly offers, monitors your 3×3 geo-grid, and catches missed inquiries via SMS & WhatsApp.',
      auditDefaultCity: 'Austin, TX',
      auditCityPlaceholder: 'e.g. Austin, London, Toronto',
      auditPresets: [
        {
          biz: 'BrightSmile Dental Studio',
          city: 'Austin, TX',
          label: 'BrightSmile Dental • Austin',
          score: 72,
          rankText: '#4 in Local Pack',
          ratingText: '4.6★ (142 reviews)',
          completeText: '82% Complete',
          missedText: '22% Calls Missed',
        },
        {
          biz: 'Kensington Glow Salon',
          city: 'London',
          label: 'Kensington Salon • London',
          score: 64,
          rankText: '#5 in Local Pack',
          ratingText: '4.3★ (68 reviews)',
          completeText: '74% Complete',
          missedText: '31% Calls Missed',
        },
        {
          biz: 'Maple Leaf Roasters',
          city: 'Toronto',
          label: 'Maple Leaf Cafe • Toronto',
          score: 68,
          rankText: '#5 in Local Pack',
          ratingText: '4.4★ (118 reviews)',
          completeText: '78% Complete',
          missedText: '26% Calls Missed',
        },
        {
          biz: 'Harbourside Auto Care',
          city: 'Sydney',
          label: 'Harbourside Auto • Sydney',
          score: 61,
          rankText: '#7 in Local Pack',
          ratingText: '4.2★ (54 reviews)',
          completeText: '69% Complete',
          missedText: '35% Calls Missed',
        },
      ],
      agents: [
        {
          key: 'reviews',
          tabLabel: 'AI Review Responder',
          tag: 'REPUTATION AUTOPILOT',
          headline: 'Reply to Every Google Review in 12 Seconds with Local SEO Keywords',
          subcopy:
            'Google boosts storefronts that respond quickly and consistently. BGOS writes warm, human replies tailored to every review while naturally reinforcing your services and neighborhood.',
          checklist: [
            { bold: 'Auto-Replies 24/7:', text: 'Instant customized responses for 4★ and 5★ Google reviews in seconds.' },
            { bold: 'Low-Rating Instant Alert:', text: 'Private escalation for 1–3★ reviews before complaints cost more customers.' },
            { bold: 'QR Review Standee & Funnel:', text: 'Turn walk-in customers into verified Google reviews via 1-tap QR standees.' },
          ],
        },
        {
          key: 'geogrid',
          tabLabel: '3×3 Geo-Grid Tracker',
          tag: 'GEO-GRID MAP TRACKER',
          headline: 'See Your Exact #1–#3 Map Rankings Across Every Street',
          subcopy:
            'Your Google Maps rank changes every half-mile. BGOS scans a live neighborhood grid and tunes your categories, service areas, and local keywords to expand your #1 visibility zone.',
          checklist: [
            { bold: 'Live 3×3 & 5×5 Geo-Grid Heatmap:', text: 'Pinpoint exact streets where competitors currently outrank your listing.' },
            { bold: 'Auto Category & Service Tuning:', text: 'AI recommends high-converting secondary Google Business categories.' },
            { bold: 'Instant Booking Short Link:', text: 'Pair Maps traffic with your hosted micro-site at bgos.site/your-business.' },
          ],
        },
        {
          key: 'offers',
          tabLabel: 'Posts & Offer Autopilot',
          tag: 'CONTENT & OFFER AUTOPILOT',
          headline: 'Publish High-Converting Google Posts & Promos Every Week',
          subcopy:
            'Active Google Business Profiles earn 2.7x more customer actions. BGOS designs branded seasonal promos, weekly offers, and geo-tagged storefront updates automatically.',
          checklist: [
            { bold: 'AI Offer & Poster Studio:', text: 'Generates persuasive local promo creatives with Call Now or Book CTAs.' },
            { bold: 'Seasonal & Holiday Calendar:', text: 'Pre-scheduled templates for holidays, Black Friday, New Year, and weekend specials.' },
            { bold: 'Geo-Tagged Photo Rhythm:', text: 'Keeps your Google storefront media gallery fresh without manual effort.' },
          ],
        },
        {
          key: 'whatsapp',
          tabLabel: 'Missed-Call Rescue',
          tag: 'MISSED-CALL SMS & WHATSAPP RESCUE',
          headline: 'Never Lose a Caller to a Competitor During Rush Hours',
          subcopy:
            'When your front desk is busy or closed, BGOS triggers a polite automated SMS or WhatsApp text-back within seconds—capturing inquiries and confirming appointments 24/7.',
          checklist: [
            { bold: 'Instant Missed-Call Text-Back:', text: 'Engages callers before they dial the next local listing on Maps.' },
            { bold: '24/7 Multilingual AI Concierge:', text: 'Answers pricing questions and collects booking details in 20+ languages.' },
            { bold: 'Repeat & Comeback Campaigns:', text: 'Segment CRM customers by group to send targeted seasonal & comeback offers.' },
          ],
        },
        {
          key: 'competitors',
          tabLabel: 'Competitor Spy',
          tag: 'COMPETITOR SPY AGENT',
          headline: 'Monitor Nearby Rivals 24/7 and Stay #1 in Your Local Pack',
          subcopy:
            'BGOS continuously benchmarks the top local competitors in your category—alerting you whenever rivals gain review velocity or update keywords so you always stay ahead.',
          checklist: [
            { bold: 'Live Local Leaderboard:', text: 'Compare ratings, total reviews, and response speeds against nearby listings.' },
            { bold: 'Hidden Category Discovery:', text: 'Uncover the exact primary & secondary GBP categories helping rivals rank.' },
            { bold: '1-Click Counter Actions:', text: 'Generate fresh posts and review sprints automatically when a rival surges.' },
          ],
        },
        {
          key: 'linkinbio',
          tabLabel: 'Link in Bio + Pay',
          tag: 'FREE BIO CARD • LINKTREE ALTERNATIVE',
          headline: 'One Smart Link in Bio for Links, 0% Fee Pay Links & VIP Capture',
          subcopy:
            'Replace expensive link-in-bio tools with a centered bgos.site/yourname Bio Card featuring wallpapers, drag-and-drop links, App Store & Threads icons, direct pay links, and click attribution.',
          checklist: [
            { bold: 'Centered Bio Card & Wallpapers:', text: 'Free Link Card with per-link ⋮ share menu, drag-and-drop order, and PNG QR download.' },
            { bold: '0% Fee Pay Links + 1-Tap VIP Capture:', text: 'Connect Apple Pay, Google Pay, or Stripe links with 0% BGOS fee and save VIP subscribers to CRM.' },
            { bold: '14-Day Views vs. Clicks & CTR:', text: 'Track per-link CTR % and separate Instagram (?src=ig), SMS/WhatsApp (?src=wa), YouTube & Maps clicks.' },
          ],
        },
      ],
      agentMock: {
        reviewerName: 'Sarah Jenkins',
        reviewSnippet: '“Best dental clinic in Austin! Painless root canal and very kind doctors.”',
        aiReplySnippet:
          '“Thank you, Sarah! We’re thrilled your root canal visit at our Austin clinic felt comfortable and smooth.”',
        rescueHeader: 'SMS & WhatsApp Missed-Call Rescue',
        rescueAutoReply:
          '“Hi! Sorry we missed your call at BrightSmile Dental. Reply 1 to book an appointment slot.”',
        rescueInbound: '“1 — Looking for a slot tomorrow at 11 AM.”',
        bioLinks: [
          'Fest Club on App Store',
          'Pay Direct (Apple Pay / Cards — 0% Fee)',
          '1-Tap VIP SMS & Email Updates',
        ],
      },
      linkInBioSectionDesc:
        'Launch a centered Bio Card with wallpapers, drag-and-drop links, App Store & social icons, 0% fee payment links, and 1-Tap VIP capture in minutes.',
      linkInBioPaymentTitle: '0% Fee Direct Pay Links',
      linkInBioPaymentSub: 'Cards, Apple Pay & Google Pay in 1 tap',
      linkInBioVipSub: 'SMS, WhatsApp & email signup to CRM',
      industries: [
        {
          name: 'Dental & Clinics',
          image: '/bgos/landing/dental.webp',
          badge: '+68% Map Views',
          desc: 'Auto-reply to patient reviews in 12s, fill chair slots, and convert nearby searches 24/7.',
          sampleBusiness: 'BrightSmile Dental Studio',
          sampleCity: 'Austin, TX',
        },
        {
          name: 'Salons & Spas',
          image: '/bgos/landing/salon.webp',
          badge: '4.9★ Avg Rating',
          desc: 'Publish seasonal & weekend grooming offers directly on Google Maps and messaging.',
          sampleBusiness: 'Kensington Glow Salon',
          sampleCity: 'London',
        },
        {
          name: 'Restaurants & Cafes',
          image: '/bgos/landing/cafe.webp',
          badge: '3.2x Direction Clicks',
          desc: 'Showcase chef specials, reply to diner reviews fast, and drive walk-ins with QR standees.',
          sampleBusiness: 'Maple Leaf Roasters',
          sampleCity: 'Toronto',
        },
        {
          name: 'Trades & Auto Repair',
          image: '/bgos/landing/plumbing.webp',
          badge: '0 Lost Emergency Calls',
          desc: 'Instant missed-call follow-up and automated job photo sync for top 3 rank.',
          sampleBusiness: 'Harbourside Auto Care',
          sampleCity: 'Sydney',
        },
        {
          name: 'Properties & Real Estate',
          image: '/bgos/landing/property.webp',
          badge: '+64% Direct Leads',
          desc: 'Accept direct bookings on bgos.site/your-brand with zero OTA commission fees.',
          sampleBusiness: 'Bayside Villa Stays',
          sampleCity: 'Miami, FL',
        },
        {
          name: 'Gyms & Wellness',
          image: '/bgos/landing/fitness.webp',
          badge: '+54% Trial Bookings',
          desc: 'Convert local fitness & studio searches into booked trial passes and repeat renewals.',
          sampleBusiness: 'Apex Athletic Club',
          sampleCity: 'Melbourne',
        },
      ],
      compareAgencyCost: 'Paying $500+/mo to agencies for slow, generic monthly posts.',
      compareStartsFree: 'Starts Free ($0/mo)',
      compareMessaging: 'SMS & WhatsApp Rescue & CRM Groups',
      pricingBadge: 'TRANSPARENT USD PRICING',
      annualBadge: '2 Months Free',
      faqs: [
        {
          q: '1. Is BGOS 100% safe and compliant with Google Business Profile policies?',
          a: 'Yes. BGOS connects strictly via official Google OAuth APIs and follows Google Business Profile guidelines. You keep full ownership of your listing and can pause or adjust any AI agent anytime.',
        },
        {
          q: '2. Can I approve AI review replies and posts before they go live?',
          a: 'Yes. Run Full Autopilot (auto-publishes replies to 4★ and 5★ reviews while routing 1–3★ alerts instantly) or Approval Mode where drafts wait for your 1-tap review.',
        },
        {
          q: '3. How do Missed-Call Rescue & Repeat Campaigns work?',
          a: 'BGOS captures missed inquiries via instant SMS or WhatsApp booking flows, organizes leads & customers into targeted CRM groups, and tracks repeat comeback campaigns in one dashboard.',
        },
        {
          q: '4. How quickly will I see improvements in my Google Maps ranking?',
          a: 'Most storefronts see higher profile engagement and review response consistency within the first 7–14 days, and measurable Top-3 Local Map Pack gains over 3 to 6 weeks.',
        },
        {
          q: '5. Can I manage BGOS from Android, web, and across multiple branches?',
          a: 'Yes. Manage 1 storefront or multi-location teams from the BGOS Android app on Google Play and our unified web studio dashboard using a single login.',
        },
        {
          q: '6. Can I use BGOS as a free Link in Bio / Linktree alternative?',
          a: 'Yes. Every BGOS Free Forever workspace gives you an instant Bio Card and Link Hub at bgos.site/yourname with wallpapers, drag-and-drop unlimited links, App Store and social icons, per-link share actions, and QR export with no card required.',
        },
        {
          q: '7. Can customers pay directly and join VIP updates from my bio link?',
          a: 'Yes. Starter plans ($16/mo) and above unlock 0% BGOS-fee direct payment buttons (Stripe, Apple Pay, Google Pay, or custom checkout links) plus 1-Tap VIP SMS/WhatsApp/email signup straight into your CRM.',
        },
        {
          q: '8. How do I track Instagram, messaging, and Google Maps link clicks separately?',
          a: 'Inside Business Page Studio under QR & Sharing, copy one-click tagged URLs (?src=ig, ?src=wa, ?src=gbp, ?src=youtube) and view daily Views vs. Clicks trends plus per-link CTR %.',
        },
      ],
      footerTagline:
        'BGOS (Business Growth OS) is the autonomous AI growth platform built for local storefronts worldwide to rank higher on Google Maps, automate 5-star reviews, and convert inquiries 24/7.',
    };
  }

  return {
    region: 'india',
    currency: 'INR',
    heroSub:
      'BGOS connects directly to your Google Business Profile to reply to reviews in 12 seconds, climb into the Top-3 Map Pack, and rescue missed calls on WhatsApp.',
    heroStorefront: {
      name: 'SmileCare Dental & Implant',
      reviewQuote:
        '“Best dental clinic in Noida! Painless treatment and very polite doctors...”',
      rescueTitle: 'BGOS WhatsApp AI',
      missedCallText: 'Missed call from +91 98110-XXXXX at 7:15 PM',
      rescuedText: '✓ Sent WhatsApp booking link → Slot Booked!',
    },
    howItWorksStep2Desc:
      'AI replies to reviews in 12s, posts weekly offers, monitors your 3×3 geo-grid, and catches missed inquiries on WhatsApp.',
    auditDefaultCity: 'India',
    auditCityPlaceholder: 'e.g. Delhi, Mumbai',
    auditPresets: [
      {
        biz: 'ShieldHire SOS App',
        city: 'Delhi',
        label: 'ShieldHire SOS • Delhi',
        score: 64,
        rankText: '#5 in Local Pack',
        ratingText: '4.3★ (68 reviews)',
        completeText: '74% Complete',
        missedText: '31% Calls Missed',
      },
      {
        biz: 'Dr. Mehta Dental Clinic',
        city: 'Mumbai',
        label: 'Dr. Mehta Dental • Mumbai',
        score: 72,
        rankText: '#4 in Local Pack',
        ratingText: '4.6★ (142 reviews)',
        completeText: '82% Complete',
        missedText: '22% Calls Missed',
      },
      {
        biz: 'The Roast Cafe & Bakery',
        city: 'Bengaluru',
        label: 'The Roast Cafe • BLR',
        score: 68,
        rankText: '#5 in Local Pack',
        ratingText: '4.4★ (118 reviews)',
        completeText: '78% Complete',
        missedText: '26% Calls Missed',
      },
      {
        biz: 'SpeedX Auto Detailing',
        city: 'Pune',
        label: 'SpeedX Auto • Pune',
        score: 61,
        rankText: '#7 in Local Pack',
        ratingText: '4.2★ (54 reviews)',
        completeText: '69% Complete',
        missedText: '35% Calls Missed',
      },
    ],
    agents: [
      {
        key: 'reviews',
        tabLabel: 'AI Review Responder',
        tag: 'REPUTATION AUTOPILOT',
        headline: 'Reply to Every Google Review in 12 Seconds with Local SEO Keywords',
        subcopy:
          'Google boosts storefronts that respond quickly and consistently. BGOS writes warm, human replies tailored to every review while naturally reinforcing your services and neighborhood.',
        checklist: [
          { bold: 'Auto-Replies 24/7:', text: 'Instant customized responses for 4★ and 5★ Google reviews in seconds.' },
          { bold: 'Low-Rating WhatsApp Alert:', text: 'Private escalation for 1–3★ reviews before complaints cost more customers.' },
          { bold: 'QR Review Standee & Funnel:', text: 'Turn walk-in customers into verified Google reviews via 1-tap QR standees.' },
        ],
      },
      {
        key: 'geogrid',
        tabLabel: '3×3 Geo-Grid Tracker',
        tag: 'GEO-GRID MAP TRACKER',
        headline: 'See Your Exact #1–#3 Map Rankings Across Every Street',
        subcopy:
          'Your Google Maps rank changes every 500 meters. BGOS scans a live neighborhood grid and tunes your categories, service areas, and local keywords to expand your #1 visibility zone.',
        checklist: [
          { bold: 'Live 3×3 & 5×5 Geo-Grid Heatmap:', text: 'Pinpoint exact streets where competitors currently outrank your listing.' },
          { bold: 'Auto Category & Service Tuning:', text: 'AI recommends high-converting secondary Google Business categories.' },
          { bold: 'Instant Booking Short Link:', text: 'Pair Maps traffic with your hosted micro-site at bgos.site/your-business.' },
        ],
      },
      {
        key: 'offers',
        tabLabel: 'Posts & Offer Autopilot',
        tag: 'CONTENT & OFFER AUTOPILOT',
        headline: 'Publish High-Converting Google Posts & Posters Every Week',
        subcopy:
          'Active Google Business Profiles earn 2.7x more customer actions. BGOS designs branded festival posters, weekly offers, and geo-tagged storefront updates automatically.',
        checklist: [
          { bold: 'AI Offer & Poster Studio:', text: 'Generates persuasive local promo creatives with Call Now or Book CTAs.' },
          { bold: 'Regional Festival Calendar:', text: 'Pre-scheduled templates for Diwali, Eid, New Year, and weekend specials.' },
          { bold: 'Geo-Tagged Photo Rhythm:', text: 'Keeps your Google storefront media gallery fresh without manual effort.' },
        ],
      },
      {
        key: 'whatsapp',
        tabLabel: 'Missed-Call Rescue',
        tag: 'MISSED-CALL WHATSAPP RESCUE',
        headline: 'Never Lose a Caller to a Competitor During Rush Hours',
        subcopy:
          'When your front desk is busy or closed, BGOS triggers a polite automated WhatsApp response within seconds—capturing inquiries and confirming appointments 24/7.',
        checklist: [
          { bold: 'Instant WhatsApp Text-Back:', text: 'Engages callers before they dial the next local listing on Maps.' },
          { bold: '24/7 AI Sales Concierge:', text: 'Answers pricing questions and collects booking details in English or Hindi.' },
          { bold: 'Repeat & Comeback Campaigns:', text: 'Segment CRM customers by group to send targeted festive & comeback offers.' },
        ],
      },
      {
        key: 'competitors',
        tabLabel: 'Competitor Spy',
        tag: 'COMPETITOR SPY AGENT',
        headline: 'Monitor Nearby Rivals 24/7 and Stay #1 in Your Local Pack',
        subcopy:
          'BGOS continuously benchmarks the top local competitors in your category—alerting you whenever rivals gain review velocity or update keywords so you always stay ahead.',
        checklist: [
          { bold: 'Live Local Leaderboard:', text: 'Compare ratings, total reviews, and response speeds against nearby listings.' },
          { bold: 'Hidden Category Discovery:', text: 'Uncover the exact primary & secondary GBP categories helping rivals rank.' },
          { bold: '1-Click Counter Actions:', text: 'Generate fresh posts and review sprints automatically when a rival surges.' },
        ],
      },
      {
        key: 'linkinbio',
        tabLabel: 'Link in Bio + UPI',
        tag: 'FREE BIO CARD • LINKTREE ALTERNATIVE',
        headline: 'One Smart Link in Bio for Links, 0% Fee UPI Pay & VIP Capture',
        subcopy:
          'Replace paid link-in-bio tools with a centered bgos.site/yourname Bio Card featuring wallpapers, drag-and-drop links, App Store & Threads icons, direct UPI QR pay, and click attribution.',
        checklist: [
          { bold: 'Centered Bio Card & Wallpapers:', text: 'Free Link Card with per-link ⋮ share menu, drag-and-drop order, and PNG QR download.' },
          { bold: 'Direct UPI Pay + 1-Tap VIP Capture:', text: 'Collect GPay/PhonePe payments with 0% commission and save VIP WhatsApp/email subscribers to CRM.' },
          { bold: '14-Day Views vs. Clicks & CTR:', text: 'Track per-link CTR % and separate Instagram (?src=ig), WhatsApp (?src=wa), YouTube & Google Maps clicks.' },
        ],
      },
    ],
    agentMock: {
      reviewerName: 'Rahul Sharma',
      reviewSnippet: '“Best dental clinic in Noida! Painless root canal and very polite doctors.”',
      aiReplySnippet:
        '“Thank you, Rahul! We’re glad your root canal treatment at our Noida clinic felt comfortable and smooth.”',
      rescueHeader: 'WhatsApp Missed-Call Rescue',
      rescueAutoReply:
        '“Hi! Sorry we missed your call at SmileCare Dental. Reply 1 to book an appointment slot.”',
      rescueInbound: '“1 — Looking for a slot tomorrow at 11 AM.”',
      bioLinks: [
        'Fest Club on App Store',
        'Pay Direct via UPI QR (0% Fee)',
        '1-Tap VIP WhatsApp Updates',
      ],
    },
    linkInBioSectionDesc:
      'Launch a centered Bio Card with wallpapers, drag-and-drop links, App Store & social icons, direct UPI QR pay, and 1-Tap VIP capture in minutes.',
    linkInBioPaymentTitle: '0% Fee UPI QR Pay',
    linkInBioPaymentSub: 'GPay, PhonePe & Paytm in 1 tap',
    linkInBioVipSub: 'WhatsApp/email signup to CRM',
    industries: [
      {
        name: 'Dental & Clinics',
        image: '/bgos/landing/dental.webp',
        badge: '+68% Map Views',
        desc: 'Auto-reply to patient reviews in 12s, fill chair slots, and convert nearby searches 24/7.',
        sampleBusiness: 'SmileCare Dental Clinic',
        sampleCity: 'Noida',
      },
      {
        name: 'Salons & Spas',
        image: '/bgos/landing/salon.webp',
        badge: '4.9★ Avg Rating',
        desc: 'Publish bridal & weekend grooming offers directly on Google Maps and WhatsApp.',
        sampleBusiness: 'Aura Studio & Salon',
        sampleCity: 'Delhi',
      },
      {
        name: 'Restaurants & Cafes',
        image: '/bgos/landing/cafe.webp',
        badge: '3.2x Direction Clicks',
        desc: 'Showcase chef specials, reply to diner reviews fast, and drive walk-ins with QR standees.',
        sampleBusiness: 'The Roast Cafe & Bakery',
        sampleCity: 'Bengaluru',
      },
      {
        name: 'Tradies & Auto Repair',
        image: '/bgos/landing/plumbing.webp',
        badge: '0 Lost Emergency Calls',
        desc: 'Instant WhatsApp follow-up on missed calls and automated job photo sync for top 3 rank.',
        sampleBusiness: 'ProFix Home & Auto',
        sampleCity: 'Pune',
      },
      {
        name: 'Farmhouses & Real Estate',
        image: '/bgos/landing/property.webp',
        badge: '+64% Direct Leads',
        desc: 'Accept direct bookings on bgos.site/your-brand with zero OTA commission fees.',
        sampleBusiness: 'Delhi Farm Kanvi',
        sampleCity: 'New Delhi',
      },
      {
        name: 'Gyms & Wellness',
        image: '/bgos/landing/fitness.webp',
        badge: '+54% Trial Bookings',
        desc: 'Convert local fitness & yoga searches into booked trial passes and repeat renewals.',
        sampleBusiness: 'Apex Fitness Club',
        sampleCity: 'Hyderabad',
      },
    ],
    compareAgencyCost: 'Paying ₹20,000+/mo to agencies for slow, generic monthly posts.',
    compareStartsFree: 'Starts Free (₹0/mo)',
    compareMessaging: 'WhatsApp Rescue & CRM Groups',
    pricingBadge: 'TRANSPARENT INR PRICING',
    annualBadge: 'Save 20%',
    faqs: [
      {
        q: '1. Is BGOS 100% safe and compliant with Google Business Profile policies?',
        a: 'Yes. BGOS connects strictly via official Google OAuth APIs and follows Google Business Profile guidelines. You keep full ownership of your listing and can pause or adjust any AI agent anytime.',
      },
      {
        q: '2. Can I approve AI review replies and posts before they go live?',
        a: 'Yes. Run Full Autopilot (auto-publishes replies to 4★ and 5★ reviews while routing 1–3★ alerts to WhatsApp) or Approval Mode where drafts wait for your 1-tap review.',
      },
      {
        q: '3. How do Missed-Call Rescue & WhatsApp Campaigns work?',
        a: 'BGOS helps capture missed inquiries via instant WhatsApp booking flows, lets you organize leads & customers into targeted CRM groups, and tracks repeat comeback campaigns in one dashboard.',
      },
      {
        q: '4. How quickly will I see improvements in my Google Maps ranking?',
        a: 'Most storefronts see higher profile engagement and review response consistency within the first 7–14 days, and measurable Top-3 Local Map Pack gains over 3 to 6 weeks.',
      },
      {
        q: '5. Can I manage BGOS from Android, web, and across multiple branches?',
        a: 'Yes. Manage 1 storefront or multi-location teams from the BGOS Android app on Google Play and our unified web studio dashboard using a single login.',
      },
      {
        q: '6. Can I use BGOS as a free Link in Bio / Linktree alternative?',
        a: 'Yes. Every BGOS Free Forever workspace gives you an instant Bio Card and Link Hub at bgos.site/yourname with wallpapers, drag-and-drop unlimited links, App Store and social icons, per-link share actions, and QR export with no card required.',
      },
      {
        q: '7. Can customers pay me via UPI and join VIP updates from my bio link?',
        a: 'Yes. Starter plans (₹499/mo) and above unlock Direct UPI QR & GPay/PhonePe/Paytm buttons with 0% BGOS platform fees plus 1-Tap VIP WhatsApp/email signup that writes straight into your CRM.',
      },
      {
        q: '8. How do I track Instagram, WhatsApp, and Google Maps link clicks separately?',
        a: 'Inside Business Page Studio under QR & Sharing, copy one-click tagged URLs (?src=ig, ?src=wa, ?src=gbp, ?src=youtube) and view daily Views vs. Clicks trends plus per-link CTR %.',
      },
    ],
    footerTagline:
      'BGOS (Business Growth OS) is the autonomous AI growth platform built for local storefronts to rank higher on Google Maps, automate 5-star reviews, and convert inquiries 24/7.',
  };
}
