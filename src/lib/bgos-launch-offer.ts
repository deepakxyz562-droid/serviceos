import { db } from '@/lib/db';

export const BGOS_LAUNCH_OFFER_FEATURE_KEY = 'bgos_launch_offer';

export interface BgosLaunchOfferConfig {
  enabled: boolean;
  targetPlan: 'starter';
  badgeText: string;
  headline: string;
  subheadline: string;
  usdHeadline: string;
  usdSubheadline: string;
  regularPriceInr: number;
  regularPriceUsd: number;
  trialDays: number;
  introOfferEnabled: boolean;
  introOfferUsdEnabled: boolean;
  introPriceInr: number;
  introPriceUsd: number;
  introMonths: number;
  ongoingPriceInr: number;
  ongoingPriceUsd: number;
  popupTitle: string;
  popupSubtitle: string;
  usdPopupTitle: string;
  usdPopupSubtitle: string;
  showBanner: boolean;
  showPopupOnHome: boolean;
  expiresAt: string | null;
}

export interface BgosLaunchOfferResolved extends BgosLaunchOfferConfig {
  isActiveNow: boolean;
  introActiveNow: boolean;
  introUsdActiveNow: boolean;
  introLabel: string;
  savingsPercentInr: number;
  savingsPercentUsd: number;
  effectiveStarterMonthlyInr: number;
  effectiveStarterMonthlyUsd: number;
  updatedAt?: string | null;
}

export const DEFAULT_BGOS_LAUNCH_OFFER: BgosLaunchOfferConfig = {
  enabled: true,
  targetPlan: 'starter',
  badgeText: 'LIMITED-TIME LAUNCH OFFER',
  headline: '7 Days Free + ₹111/mo Intro Offer',
  subheadline: '₹111/mo for first 3 months (₹333 total) · Then ₹499/mo ongoing (Annual ₹399/mo)',
  usdHeadline: '7 Days Free + $16/mo Launch Price',
  usdSubheadline: 'Regular $19/mo · Lock in $16/mo after 7-day free trial',
  regularPriceInr: 499,
  regularPriceUsd: 19,
  trialDays: 7,
  introOfferEnabled: true,
  introOfferUsdEnabled: false,
  introPriceInr: 333,
  introPriceUsd: 16,
  introMonths: 3,
  ongoingPriceInr: 499,
  ongoingPriceUsd: 16,
  popupTitle: 'Special Business Growth Offer',
  popupSubtitle:
    'Start with 7 Days Free, then unlock 3 months of BGOS Starter at ₹111/mo (₹333 total). Renews at ₹499/mo (or ₹399/mo billed annually).',
  usdPopupTitle: 'Special International Launch Price',
  usdPopupSubtitle:
    'Start with 7 Days Free, then lock in BGOS Starter for $16/mo (Regular $19/mo). Cancel anytime.',
  showBanner: true,
  showPopupOnHome: true,
  expiresAt: null,
};

function sanitizePositiveInt(raw: unknown, fallback: number, min = 1, max = 999999): number {
  const num = Number(raw);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, Math.round(num)));
}

function sanitizeText(raw: unknown, fallback: string, maxLen = 280): string {
  if (typeof raw !== 'string') return fallback;
  const cleaned = raw.trim();
  if (!cleaned) return fallback;
  return cleaned.slice(0, maxLen);
}

function parseJsonSafe(raw: string | null | undefined): Record<string, unknown> {
  if (!raw || typeof raw !== 'string') return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

export function normalizeBgosLaunchOfferConfig(
  input: Partial<BgosLaunchOfferConfig> | Record<string, unknown> | null | undefined,
): BgosLaunchOfferConfig {
  const raw = (input || {}) as Record<string, unknown>;
  const regularPriceInr = sanitizePositiveInt(
    raw.regularPriceInr,
    DEFAULT_BGOS_LAUNCH_OFFER.regularPriceInr,
    99,
    99999,
  );
  const regularPriceUsd = sanitizePositiveInt(
    raw.regularPriceUsd,
    DEFAULT_BGOS_LAUNCH_OFFER.regularPriceUsd,
    1,
    9999,
  );
  const ongoingPriceInr = sanitizePositiveInt(
    raw.ongoingPriceInr,
    DEFAULT_BGOS_LAUNCH_OFFER.ongoingPriceInr,
    1,
    regularPriceInr,
  );
  const ongoingPriceUsd = sanitizePositiveInt(
    raw.ongoingPriceUsd,
    DEFAULT_BGOS_LAUNCH_OFFER.ongoingPriceUsd,
    1,
    regularPriceUsd,
  );
  const introPriceInr = sanitizePositiveInt(
    raw.introPriceInr,
    DEFAULT_BGOS_LAUNCH_OFFER.introPriceInr,
    1,
    regularPriceInr * 12,
  );
  const introPriceUsd = sanitizePositiveInt(
    raw.introPriceUsd,
    DEFAULT_BGOS_LAUNCH_OFFER.introPriceUsd,
    1,
    regularPriceUsd * 12,
  );
  const introMonths = sanitizePositiveInt(
    raw.introMonths,
    DEFAULT_BGOS_LAUNCH_OFFER.introMonths,
    1,
    12,
  );
  const trialDays = sanitizePositiveInt(
    raw.trialDays,
    DEFAULT_BGOS_LAUNCH_OFFER.trialDays,
    0,
    90,
  );

  let expiresAt: string | null = null;
  if (typeof raw.expiresAt === 'string' && raw.expiresAt.trim()) {
    const parsedDate = new Date(raw.expiresAt.trim());
    if (!Number.isNaN(parsedDate.getTime())) {
      expiresAt = parsedDate.toISOString();
    }
  }

  return {
    enabled: typeof raw.enabled === 'boolean' ? raw.enabled : DEFAULT_BGOS_LAUNCH_OFFER.enabled,
    targetPlan: 'starter',
    badgeText: sanitizeText(raw.badgeText, DEFAULT_BGOS_LAUNCH_OFFER.badgeText, 80),
    headline: sanitizeText(raw.headline, DEFAULT_BGOS_LAUNCH_OFFER.headline, 120),
    subheadline: sanitizeText(raw.subheadline, DEFAULT_BGOS_LAUNCH_OFFER.subheadline, 180),
    usdHeadline: sanitizeText(raw.usdHeadline, DEFAULT_BGOS_LAUNCH_OFFER.usdHeadline, 120),
    usdSubheadline: sanitizeText(raw.usdSubheadline, DEFAULT_BGOS_LAUNCH_OFFER.usdSubheadline, 180),
    regularPriceInr,
    regularPriceUsd,
    trialDays,
    introOfferEnabled:
      typeof raw.introOfferEnabled === 'boolean'
        ? raw.introOfferEnabled
        : DEFAULT_BGOS_LAUNCH_OFFER.introOfferEnabled,
    introOfferUsdEnabled:
      typeof raw.introOfferUsdEnabled === 'boolean'
        ? raw.introOfferUsdEnabled
        : DEFAULT_BGOS_LAUNCH_OFFER.introOfferUsdEnabled,
    introPriceInr,
    introPriceUsd,
    introMonths,
    ongoingPriceInr,
    ongoingPriceUsd,
    popupTitle: sanitizeText(raw.popupTitle, DEFAULT_BGOS_LAUNCH_OFFER.popupTitle, 120),
    popupSubtitle: sanitizeText(raw.popupSubtitle, DEFAULT_BGOS_LAUNCH_OFFER.popupSubtitle, 320),
    usdPopupTitle: sanitizeText(raw.usdPopupTitle, DEFAULT_BGOS_LAUNCH_OFFER.usdPopupTitle, 120),
    usdPopupSubtitle: sanitizeText(
      raw.usdPopupSubtitle,
      DEFAULT_BGOS_LAUNCH_OFFER.usdPopupSubtitle,
      320,
    ),
    showBanner:
      typeof raw.showBanner === 'boolean' ? raw.showBanner : DEFAULT_BGOS_LAUNCH_OFFER.showBanner,
    showPopupOnHome:
      typeof raw.showPopupOnHome === 'boolean'
        ? raw.showPopupOnHome
        : DEFAULT_BGOS_LAUNCH_OFFER.showPopupOnHome,
    expiresAt,
  };
}

export function resolveBgosLaunchOffer(
  config: BgosLaunchOfferConfig,
  options?: { now?: Date; updatedAt?: string | null },
): BgosLaunchOfferResolved {
  const nowMs = (options?.now ?? new Date()).getTime();
  const expiresMs = config.expiresAt ? new Date(config.expiresAt).getTime() : null;
  const notExpired = expiresMs === null || (!Number.isNaN(expiresMs) && expiresMs > nowMs);
  const isActiveNow = Boolean(config.enabled && notExpired);
  const introActiveNow = Boolean(isActiveNow && config.introOfferEnabled);
  const introUsdActiveNow = Boolean(isActiveNow && config.introOfferUsdEnabled);

  const effectiveStarterMonthlyInr = isActiveNow
    ? config.ongoingPriceInr
    : config.regularPriceInr;
  const effectiveStarterMonthlyUsd = isActiveNow
    ? config.ongoingPriceUsd
    : config.regularPriceUsd;

  const introLabel =
    config.introMonths === 1
      ? '1st Month Intro Offer'
      : `${config.introMonths} Months Intro Offer`;

  const comparisonTotalInr = config.regularPriceInr * config.introMonths;
  const savingsPercentInr =
    introActiveNow && comparisonTotalInr > 0 && config.introPriceInr < comparisonTotalInr
      ? Math.min(95, Math.max(1, Math.round(((comparisonTotalInr - config.introPriceInr) / comparisonTotalInr) * 100)))
      : isActiveNow && config.regularPriceInr > config.ongoingPriceInr
        ? Math.min(95, Math.max(1, Math.round(((config.regularPriceInr - config.ongoingPriceInr) / config.regularPriceInr) * 100)))
        : 0;

  const savingsPercentUsd =
    isActiveNow && config.regularPriceUsd > config.ongoingPriceUsd
      ? Math.min(95, Math.max(1, Math.round(((config.regularPriceUsd - config.ongoingPriceUsd) / config.regularPriceUsd) * 100)))
      : 0;

  return {
    ...config,
    isActiveNow,
    introActiveNow,
    introUsdActiveNow,
    introLabel,
    savingsPercentInr,
    savingsPercentUsd,
    effectiveStarterMonthlyInr,
    effectiveStarterMonthlyUsd,
    updatedAt: options?.updatedAt ?? null,
  };
}

/**
 * Applies regional pricing/intro-offer rules:
 * - India (`region === 'india'`): keeps full INR intro offer (₹999 -> ₹333 for 3 mo -> ₹499/mo).
 * - International (`region === 'international'`): keeps anchored USD pricing ($19/mo -> $16/mo + 7-day free trial)
 *   and banner/popup visibility, while disabling the India INR intro offer (unless introOfferUsdEnabled is toggled).
 */
export function applyBgosLaunchOfferRegionGate<
  T extends BgosLaunchOfferResolved & { introEligible?: boolean },
>(offer: T, region: 'india' | 'international'): T {
  if (region === 'india') return offer;
  const allowUsdIntro = Boolean(offer.isActiveNow && offer.introOfferUsdEnabled);
  return {
    ...offer,
    introActiveNow: allowUsdIntro,
    introOfferEnabled: allowUsdIntro,
    introUsdActiveNow: allowUsdIntro,
    ...(typeof offer.introEligible === 'boolean'
      ? { introEligible: allowUsdIntro ? offer.introEligible : false }
      : {}),
  };
}

/**
 * Loads the SuperAdmin-configured BGOS launch offer from RevenueFeatureToggle.
 * Falls back cleanly to DEFAULT_BGOS_LAUNCH_OFFER if no row exists yet.
 */
export async function getBgosLaunchOffer(options?: { now?: Date }): Promise<BgosLaunchOfferResolved> {
  try {
    const row = await db.revenueFeatureToggle.findUnique({
      where: { featureKey: BGOS_LAUNCH_OFFER_FEATURE_KEY },
    });
    if (!row) {
      return resolveBgosLaunchOffer(DEFAULT_BGOS_LAUNCH_OFFER, options);
    }

    const pricing = parseJsonSafe(row.pricingJson);
    const cfg = parseJsonSafe(row.configJson);
    const normalized = normalizeBgosLaunchOfferConfig({
      ...cfg,
      ...pricing,
      enabled: row.enabled,
    });
    return resolveBgosLaunchOffer(normalized, {
      ...options,
      updatedAt: row.updatedAt instanceof Date ? row.updatedAt.toISOString() : String(row.updatedAt || ''),
    });
  } catch (err) {
    console.warn('[bgos-launch-offer] Falling back to default offer:', err);
    return resolveBgosLaunchOffer(DEFAULT_BGOS_LAUNCH_OFFER, options);
  }
}

/**
 * Persists SuperAdmin updates to the BGOS launch offer in RevenueFeatureToggle.
 */
export async function saveBgosLaunchOffer(
  patch: Partial<BgosLaunchOfferConfig>,
): Promise<BgosLaunchOfferResolved> {
  const current = await getBgosLaunchOffer();
  const merged = normalizeBgosLaunchOfferConfig({
    ...current,
    ...patch,
  });

  const pricingJson = JSON.stringify({
    regularPriceInr: merged.regularPriceInr,
    regularPriceUsd: merged.regularPriceUsd,
    trialDays: merged.trialDays,
    introOfferEnabled: merged.introOfferEnabled,
    introOfferUsdEnabled: merged.introOfferUsdEnabled,
    introPriceInr: merged.introPriceInr,
    introPriceUsd: merged.introPriceUsd,
    introMonths: merged.introMonths,
    ongoingPriceInr: merged.ongoingPriceInr,
    ongoingPriceUsd: merged.ongoingPriceUsd,
  });

  const configJson = JSON.stringify({
    targetPlan: merged.targetPlan,
    badgeText: merged.badgeText,
    headline: merged.headline,
    subheadline: merged.subheadline,
    usdHeadline: merged.usdHeadline,
    usdSubheadline: merged.usdSubheadline,
    popupTitle: merged.popupTitle,
    popupSubtitle: merged.popupSubtitle,
    usdPopupTitle: merged.usdPopupTitle,
    usdPopupSubtitle: merged.usdPopupSubtitle,
    showBanner: merged.showBanner,
    showPopupOnHome: merged.showPopupOnHome,
    expiresAt: merged.expiresAt,
  });

  const saved = await db.revenueFeatureToggle.upsert({
    where: { featureKey: BGOS_LAUNCH_OFFER_FEATURE_KEY },
    create: {
      featureKey: BGOS_LAUNCH_OFFER_FEATURE_KEY,
      displayName: 'BGOS Anchored Trial & Intro Offer',
      description:
        'Anchored ₹999/mo regular price, 7-day free trial, intro offer (₹111 / ₹333), and in-app promo banner/pop-up.',
      enabled: merged.enabled,
      perTenantOverride: false,
      defaultForNewTenants: true,
      pricingJson,
      configJson,
    },
    update: {
      enabled: merged.enabled,
      pricingJson,
      configJson,
    },
  });

  return resolveBgosLaunchOffer(merged, {
    updatedAt: saved.updatedAt instanceof Date ? saved.updatedAt.toISOString() : String(saved.updatedAt || ''),
  });
}

/**
 * Determines whether a tenant is eligible for the first-time intro offer
 * (true when they haven't completed a prior paid BGOS capture).
 */
export async function isTenantEligibleForIntroOffer(tenantId: string): Promise<boolean> {
  try {
    const priorPaid = await db.billingEvent.findFirst({
      where: {
        tenantId,
        type: 'capture',
        status: 'success',
      },
      select: { id: true },
    });
    return !priorPaid;
  } catch {
    return true;
  }
}
