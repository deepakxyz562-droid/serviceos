import { normalizeCategoryContext } from '../designs/category-taxonomy';
import { getCategoryVisualPool } from '../designs/dynamic-visual-resolver';
import { generateStructuredLocalSeoPost } from './seo-copy-generator';

export interface GbpCategoryDefinition {
  id: string;
  displayName: string;
  pillar: string;
  aliases?: string[];
  relatedCategories: string[];
  coreProducts: string[];
  customerIntentKeywords: string[];
  visualSearchTerms: string[];
  preferredTheme:
    | 'emerald'
    | 'amber'
    | 'rose_chic'
    | 'cyber_tech'
    | 'royal_gold'
    | 'luxe_dark'
    | 'trust_amber'
    | 'sand';
  defaultHooks: {
    offerHeadline: string;
    showcaseHeadline: string;
    trustHeadline: string;
    subtitle: string;
    bullets: string[];
    cta: string;
  };
}

export interface GeneratedCreativeBlueprint {
  id: string;
  categoryName: string;
  pillar: string;
  purpose: 'Promotion' | 'Business profile' | 'Trust-building' | 'Festival';
  tab: 'for_business' | 'promotions' | 'festivals' | 'reviews';
  layout: string;
  theme: string;
  headline: string;
  subtitle: string;
  badge: string;
  cta: string;
  bullets: string[];
  photoUrl: string;
  targetKeywords: Array<{ keyword: string; volume: number }>;
  defaultCaption: string;
}

const PILLAR_THEME_MAP: Record<string, GbpCategoryDefinition['preferredTheme']> = {
  it_software_digital: 'cyber_tech',
  professional_legal_finance: 'royal_gold',
  beauty_personal_care: 'rose_chic',
  food_sweets_confectionery: 'amber',
  health_medical_wellness: 'emerald',
};

/**
 * Dynamically synthesizes a GbpCategoryDefinition from any business category name or GCID.
 * Keeps category derivation 100% algorithmic without static trade lists or hardcoded sample copy.
 */
export function synthesizeCategoryDefinition(nameOrGcid: string): GbpCategoryDefinition {
  const clean = (nameOrGcid || '')
    .replace(/^gcid:/i, '')
    .replace(/_/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();

  const displayName = clean ? clean.charAt(0).toUpperCase() + clean.slice(1) : 'Local business';
  const gcid = displayName.toLowerCase().replace(/[^a-z0-9]+/g, '_');
  const context = normalizeCategoryContext(displayName);
  const pillar = context.verticalKey || 'specialty_local_services';

  return {
    id: `gcid:${gcid}`,
    displayName,
    pillar,
    aliases: clean ? [gcid, clean, displayName.toLowerCase()] : [gcid],
    relatedCategories: [],
    coreProducts: [],
    customerIntentKeywords: [
      `best ${displayName.toLowerCase()} in {city}`,
      `${displayName.toLowerCase()} near me`,
      `${displayName.toLowerCase()} pricing and availability`,
      `verified ${displayName.toLowerCase()} reviews`,
    ],
    visualSearchTerms: [...context.searchKeywords, `${displayName.toLowerCase()} business`],
    preferredTheme: PILLAR_THEME_MAP[pillar] || 'trust_amber',
    defaultHooks: {
      offerHeadline: `Featured ${displayName} in {city}`,
      showcaseHeadline: `Trusted ${displayName} Serving {city}`,
      trustHeadline: `Top-Rated ${displayName} in {city}`,
      subtitle: `Delivering reliable ${displayName} services tailored for customers in {city}.`,
      bullets: [
        `Experienced ${displayName} Team`,
        'Transparent Pricing & Clear Estimates',
        'Responsive Local Support',
      ],
      cta: 'LEARN MORE',
    },
  };
}

/**
 * Category lookup by ID via dynamic synthesis.
 */
export function getGbpCategoryById(id: string): GbpCategoryDefinition | undefined {
  if (!id || !id.trim()) return undefined;
  return synthesizeCategoryDefinition(id);
}

/**
 * Category lookup by display name or GCID via dynamic synthesis.
 */
export function getGbpCategoryByNameOrAlias(rawText: string): GbpCategoryDefinition | undefined {
  if (!rawText || !rawText.trim()) return undefined;
  return synthesizeCategoryDefinition(rawText);
}

/**
 * Synthesizes a normalized category match for a concrete query when live/AI lookup is offline.
 * Returns [] when empty so upstream handlers rely on live Google API / AI discovery first.
 */
export function searchGbpCategories(query: string, limit = 10): GbpCategoryDefinition[] {
  const clean = (query || '').trim();
  if (!clean || limit <= 0) return [];
  return [synthesizeCategoryDefinition(clean)];
}

/**
 * Synthesizes reusable creative blueprints directly from merchant trade context & real services.
 */
export function generateCategoryBlueprints(params: {
  categoryOrTitle: string;
  businessName: string;
  city?: string;
  phone?: string;
  realServices?: string[];
}): GeneratedCreativeBlueprint[] {
  const { categoryOrTitle, businessName, city = 'your area', phone = '', realServices } = params;

  const category = getGbpCategoryByNameOrAlias(categoryOrTitle);
  const context = normalizeCategoryContext(categoryOrTitle);
  const matchedPillar = category?.pillar || context.verticalKey || 'specialty_local_services';
  const displayName =
    category?.displayName ||
    (context.detectedSubject ? `${context.detectedSubject} Service` : categoryOrTitle.trim()) ||
    'Local Business';

  const visuals = getCategoryVisualPool(categoryOrTitle);
  const distinctVisuals = Array.from(new Set(visuals.filter(Boolean)));
  let photoCursor = 0;
  const getNextUniquePhoto = (): string => {
    if (distinctVisuals.length === 0) return '';
    return distinctVisuals[photoCursor++ % distinctVisuals.length];
  };

  const isServiceTrade =
    /service|agency|consult|guard|security|law|tech|clean|repair|contractor|salon|clinic|driver|transport|hire|rental|care|app|hospital|education|academy|advisory|paint/i.test(
      categoryOrTitle,
    );

  const fallbackSubject = context.detectedSubject || displayName;
  const primaryOffering = realServices?.[0] || fallbackSubject;
  const secondaryOffering = realServices?.[1] || displayName;
  const theme = category?.preferredTheme || (isServiceTrade ? 'cyber_tech' : 'emerald');
  const formattedBullets = (category?.defaultHooks.bullets || []).map((b) =>
    b.replace(/\{city\}/g, city),
  );

  const blueprints: GeneratedCreativeBlueprint[] = [];
  const tradeOfferings =
    Array.isArray(realServices) && realServices.length > 0 ? realServices : [primaryOffering];

  for (const [sIdx, sName] of tradeOfferings.slice(0, 6).entries()) {
    const serviceSeo = generateStructuredLocalSeoPost({
      businessName,
      city,
      topic: sName,
      categoryOrIndustry: displayName,
      phone,
      ctaType: isServiceTrade ? 'CALL' : 'BOOK',
      angle: 'service',
      customBullets: formattedBullets,
    });

    blueprints.push({
      id: `bp-service-${category?.id || 'core'}-${sIdx}`,
      categoryName: displayName,
      pillar: matchedPillar,
      purpose: 'Business profile',
      tab: 'for_business',
      layout: sIdx % 2 === 0 ? 'business_1' : 'business_0',
      theme,
      headline: serviceSeo.headline,
      subtitle: `Quality ${sName} and dedicated support from ${businessName} in ${city}.`,
      badge: 'CORE SERVICE',
      cta: isServiceTrade ? 'BOOK NOW' : 'GET QUOTE',
      bullets: formattedBullets,
      photoUrl: getNextUniquePhoto(),
      targetKeywords: [
        { keyword: `${sName.toLowerCase()} in ${city}`, volume: 450 },
        { keyword: `${sName.toLowerCase()} near me`, volume: 600 },
      ],
      defaultCaption: serviceSeo.fullContent,
    });
  }

  const promoSeo = generateStructuredLocalSeoPost({
    businessName,
    city,
    topic: primaryOffering,
    categoryOrIndustry: displayName,
    phone,
    ctaType: isServiceTrade ? 'BOOK' : 'CALL',
    angle: 'promotion',
    customBullets: formattedBullets,
  });

  const showcaseSeo = generateStructuredLocalSeoPost({
    businessName,
    city,
    topic: secondaryOffering,
    categoryOrIndustry: displayName,
    phone,
    ctaType: 'CALL',
    angle: 'showcase',
    customBullets: formattedBullets,
  });

  const reviewsSeo = generateStructuredLocalSeoPost({
    businessName,
    city,
    topic: displayName,
    categoryOrIndustry: displayName,
    phone,
    ctaType: 'CALL',
    angle: 'reviews',
    customBullets: formattedBullets,
  });

  blueprints.push(
    {
      id: `bp-${category?.id || 'gen'}-promo`,
      categoryName: displayName,
      pillar: matchedPillar,
      purpose: 'Promotion',
      tab: 'promotions',
      layout: 'business_0',
      theme,
      headline: promoSeo.headline,
      subtitle: `Explore ${primaryOffering} options from ${businessName} in ${city}.`,
      badge: 'SPECIAL OFFER',
      cta: isServiceTrade ? 'BOOK NOW' : 'LEARN MORE',
      bullets: formattedBullets,
      photoUrl: getNextUniquePhoto(),
      targetKeywords: (category?.customerIntentKeywords || []).slice(0, 3).map((k) => ({
        keyword: k.replace(/\{city\}/g, city),
        volume: 850,
      })),
      defaultCaption: promoSeo.fullContent,
    },
    {
      id: `bp-${category?.id || 'gen'}-showcase`,
      categoryName: displayName,
      pillar: matchedPillar,
      purpose: 'Business profile',
      tab: 'for_business',
      layout: 'business_1',
      theme,
      headline: showcaseSeo.headline,
      subtitle: `Serving customers across ${city} with trusted ${displayName} solutions from ${businessName}.`,
      badge: 'FEATURED SHOWCASE',
      cta: isServiceTrade ? 'CONTACT US' : 'EXPLORE',
      bullets: formattedBullets,
      photoUrl: getNextUniquePhoto(),
      targetKeywords: (category?.customerIntentKeywords || []).slice(1, 4).map((k) => ({
        keyword: k.replace(/\{city\}/g, city),
        volume: 620,
      })),
      defaultCaption: showcaseSeo.fullContent,
    },
    {
      id: `bp-${category?.id || 'gen'}-reviews`,
      categoryName: displayName,
      pillar: matchedPillar,
      purpose: 'Trust-building',
      tab: 'reviews',
      layout: 'business_2',
      theme: 'royal_gold',
      headline: reviewsSeo.headline,
      subtitle: `Thank you to our customers in ${city} for choosing ${businessName} for ${displayName}.`,
      badge: 'CUSTOMER REVIEWS',
      cta: 'READ REVIEWS',
      bullets: formattedBullets,
      photoUrl: getNextUniquePhoto(),
      targetKeywords: [
        { keyword: `best ${displayName.toLowerCase()} in ${city}`, volume: 1200 },
        { keyword: `top rated ${displayName.toLowerCase()}`, volume: 450 },
      ],
      defaultCaption: reviewsSeo.fullContent,
    },
  );

  return blueprints;
}
