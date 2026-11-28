import { db } from '@/lib/db';

/**
 * Brand Brain — Engine 4
 * ----------------------
 * Captures a tenant's brand identity (voice, persona, audience, USPs, etc.)
 * so every AI-generated post/email/SMS is on-brand.
 *
 * This module is the SINGLE source of truth for "what brand context string
 * do we prepend to an AI prompt?" Every AI route that wants on-brand
 * generation calls `getBrandContext(tenantId)` and prepends the result as
 * the first system message in its `messages` array.
 *
 * The string is intentionally human-readable and structured — LLMs follow
 * labeled sections better than free-form prose.
 */

// Prisma's generated BrandProfile type. We import the type via `import type`
// so this file stays free of side-effects and is safe to import from both
// server routes and (via the type only) any shared module.
import type { BrandProfile } from '@prisma/client';
import {
  NOISY_FALLBACK_CATEGORY_RE,
  hasLegacyAreaOrServiceBoilerplate,
  hasNonCommunityVenueBoilerplate,
  isPlaceholderBusinessCategory,
  isSeededDummyText,
  stripPlaceholderServiceAreas,
} from '@/lib/bgos-business-sanitizers';
import { formatSeoKeywordsPromptSection, getTenantSeoContext } from '@/lib/gbp/seo-context';
import { extractCleanCity } from '@/lib/reviews/reply-prompt';

// ─── Types ─────────────────────────────────────────────────────────────────

/** Subset of BrandProfile that consumers actually need (UI + context). */
export type BrandProfileData = BrandProfile;

// ─── Helpers ───────────────────────────────────────────────────────────────

/**
 * Parse a JSON array column (services, products, forbiddenPhrases, competitors)
 * into a `string[]`. Returns `[]` on null/parse-failure/invalid-shape so
 * callers can safely `.join(', ')` without null-checks.
 */
function parseJsonArray(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed
        .filter((x): x is string => typeof x === 'string')
        .map((s) => s.trim())
        .filter((s) => s.length > 0);
    }
    return [];
  } catch {
    return [];
  }
}

/**
 * Append a labelled line to the context builder only if the value is
 * non-empty. Keeps the final string compact (no empty labels).
 */
function pushLine(lines: string[], label: string, value: string | null | undefined): void {
  if (value && value.trim()) {
    lines.push(`${label}: ${value.trim()}`);
  }
}

// ─── Public API ────────────────────────────────────────────────────────────

/**
 * Fetch the tenant's BrandProfile as a typed object.
 *
 * Returns `null` when the tenant has no BrandProfile yet (first-time setup),
 * or when `tenantId` is falsy (anonymous / unauthenticated call).
 *
 * Use this from UI routes that need the raw fields (e.g. the Brand Brain
 * admin form). For AI prompts, prefer `getBrandContext()` instead.
 */
export async function getBrandContextRaw(
  tenantId: string | null | undefined,
): Promise<BrandProfileData | null> {
  if (!tenantId) return null;
  try {
    const profile = await db.brandProfile.findUnique({
      where: { tenantId },
    });
    return profile ?? null;
  } catch (err) {
    console.error('[brand-context] getBrandContextRaw failed:', err);
    return null;
  }
}

/**
 * Build the system-prompt string the AI uses to stay on-brand.
 *
 * Format (only populated lines are included):
 *   You are writing content for {businessName}, a {industry} business in {location}.
 *   Target audience: {targetCustomer}
 *   Brand voice: {tone} — {voiceDescription}
 *   Key services: {services}
 *   USPs: {usps}
 *   Current offers: {currentOffers}
 *   Call to action: {defaultCta}
 *   Avoid these phrases: {forbiddenPhrases}
 *
 * If the tenant has no BrandProfile (or the lookup fails), returns a minimal
 * generic context so AI routes never crash and still produce reasonable
 * output. This is the "fail-open" pattern — better to generate *something*
 * on-brand-ish than to throw a 500.
 */
export async function getBrandContext(tenantId: string | null | undefined): Promise<string> {
  // Load authoritative SEO + Business Intelligence profiles cleanly
  let intelligence: any = null;
  let seoCtx: Awaited<ReturnType<typeof getTenantSeoContext>> = null;
  if (tenantId) {
    const [intelRes, seoRes] = await Promise.all([
      (async () => {
        try {
          const { getBusinessIntelligence } = await import('@/lib/business-intelligence/service');
          return await getBusinessIntelligence(tenantId);
        } catch (err) {
          console.warn('[brand-context] Failed to load business intelligence:', err);
          return null;
        }
      })(),
      getTenantSeoContext(tenantId).catch(() => null),
    ]);
    intelligence = intelRes;
    seoCtx = seoRes;
  }

  const profile = await getBrandContextRaw(tenantId);

  if (!profile && !intelligence && !seoCtx) {
    return (
      'You are writing content for a small service business. ' +
      'Keep the tone professional, friendly, and concise. ' +
      'Do not invent prices, dates, or guarantees. ' +
      'Prefer clear calls-to-action that drive the reader to book or contact the business.'
    );
  }
  if (!profile && !intelligence && seoCtx) {
    const seoSection = formatSeoKeywordsPromptSection(seoCtx);
    const cat = seoCtx.category || 'service business';
    const citySuffix = seoCtx.city ? ` in ${seoCtx.city}` : '';
    const base =
      `You are writing content for ${seoCtx.businessName}, a ${cat}${citySuffix}. ` +
      'Keep the tone professional, friendly, and concise. ' +
      'Do not invent prices, dates, or guarantees. ' +
      'Prefer clear calls-to-action that drive the reader to book or contact the business.';
    return seoSection ? `${base}\n${seoSection}` : base;
  }

  const rawServices = parseJsonArray(profile?.services);
  const products = parseJsonArray(profile?.products);
  const forbidden = parseJsonArray(profile?.forbiddenPhrases);
  const competitors = parseJsonArray(profile?.competitors);

  // Use authoritative live GBP/SEO business name & industry over stale placeholder/noisy values
  const rawBizName = profile?.businessName || '';
  const isPlaceholderName = !rawBizName || /^(owner\s+\d+|my business|test business|default business)$/i.test(rawBizName.trim());
  const businessName =
    seoCtx?.businessName ||
    (isPlaceholderName && intelligence?.businessName?.value ? intelligence.businessName.value : rawBizName) ||
    'Our Business';

  const seoCategory = (seoCtx?.category || '').trim();
  const intelCategory = (intelligence?.businessCategory?.value || '').trim();
  const rawIndustry = (profile?.industry || '').trim();
  const industryCandidates = [seoCategory, intelCategory, rawIndustry].filter(Boolean);
  const industry =
    industryCandidates.find(
      (c) => !isPlaceholderBusinessCategory(c) && !NOISY_FALLBACK_CATEGORY_RE.test(c),
    ) ||
    industryCandidates.find((c) => !isPlaceholderBusinessCategory(c)) ||
    'Local Service';

  const cleanCity = extractCleanCity(
    seoCtx?.city || intelligence?.location?.value?.city || '',
    intelligence?.location?.value?.formattedAddress || profile?.location || '',
  );
  const location =
    cleanCity ||
    intelligence?.location?.value?.formattedAddress ||
    profile?.location?.trim();

  const lines: string[] = [];

  // Identity opener
  const opener = location
    ? `You are writing content for ${businessName}, a ${industry} business in ${location}.`
    : `You are writing content for ${businessName}, a ${industry} business.`;
  lines.push(opener);

  const rawDesc = typeof intelligence?.description?.value === 'string' ? intelligence.description.value.trim() : '';
  if (
    rawDesc &&
    !hasNonCommunityVenueBoilerplate(rawDesc, industry) &&
    !isSeededDummyText(rawDesc) &&
    !hasLegacyAreaOrServiceBoilerplate(rawDesc)
  ) {
    lines.push(`Business Description: ${rawDesc}`);
  }

  const cleanServiceAreas = stripPlaceholderServiceAreas(
    profile?.serviceArea ? profile.serviceArea.split(',') : seoCtx?.serviceAreas || [],
  );
  if (cleanServiceAreas.length > 0) {
    lines.push(`Service area: ${cleanServiceAreas.join(', ')}`);
  }
  if (profile?.website?.trim()) {
    const rawSite = profile.website.trim();
    if (
      !rawSite.includes('fieseros.com') &&
      !rawSite.includes('serviceos.com') &&
      !rawSite.includes('localhost')
    ) {
      lines.push(`Website: ${rawSite}`);
    }
  }

  // Target audience
  const audience = profile?.targetCustomer || (intelligence?.targetAudience?.value ? intelligence.targetAudience.value.join(', ') : null);
  pushLine(lines, 'Target audience', audience);
  pushLine(lines, 'Customer pain points', profile?.customerPainPoints);

  // Brand voice
  const tone = profile?.tone?.trim() || intelligence?.brandTone?.value;
  if (tone || profile?.voiceDescription?.trim()) {
    const voiceParts: string[] = [];
    if (tone) voiceParts.push(tone);
    if (profile?.voiceDescription?.trim()) voiceParts.push(profile.voiceDescription.trim());
    lines.push(`Brand voice: ${voiceParts.join(' — ')}`);
  }

  // Key services: combine verified SEO services, intelligence verified services, and profile services
  const seoServiceNames = Array.isArray(seoCtx?.seoServices)
    ? seoCtx.seoServices.map((s) => s.name.trim()).filter(Boolean)
    : [];
  const verifiedServices = Array.isArray(intelligence?.verifiedServices)
    ? intelligence.verifiedServices.map((s: any) => s.name)
    : [];
  const combinedServices = Array.from(new Set([...seoServiceNames, ...rawServices, ...verifiedServices])).filter(Boolean);
  if (combinedServices.length > 0) {
    lines.push(`Key services: ${combinedServices.join(', ')}`);
  }

  if (products.length > 0) {
    lines.push(`Products: ${products.join(', ')}`);
  }
  pushLine(lines, 'USPs (unique selling points)', profile?.usps || (intelligence?.usps?.length ? intelligence.usps.join(', ') : null));
  pushLine(lines, 'Current offers', profile?.currentOffers);

  // Marketing content pillars from intelligence
  if (intelligence?.marketingContentPillars?.length) {
    lines.push(`Core Marketing Themes: ${intelligence.marketingContentPillars.join(', ')}`);
  }

  // Strict negative boundaries
  if (intelligence?.negativeBoundaries?.length) {
    lines.push(`Strictly avoid these unrelated industries and topics: ${intelligence.negativeBoundaries.join(', ')}`);
  }

  if (forbidden.length > 0) {
    lines.push(`Avoid these phrases: ${forbidden.join(', ')}`);
  }
  pushLine(lines, 'Call to action', profile?.defaultCta);

  // Ingest expanded Brand Brain from tenant settingsJson (sellingItems, founder, story, hashtags)
  try {
    const tenant = await db.tenant.findUnique({
      where: { id: tenantId as string },
      select: { settingsJson: true },
    });
    if (tenant?.settingsJson) {
      const parsed = JSON.parse(tenant.settingsJson);
      const bb = parsed?.brandBrain;
      if (bb) {
        if (Array.isArray(bb.sellingItems) && bb.sellingItems.length > 0) {
          const items = bb.sellingItems.map((it: any) => `${it.name}${it.description ? ` (${it.description})` : ''}${it.price ? ` - ${it.price}` : ''}`).join('; ');
          lines.push(`Featured Products/Services catalog: ${items}`);
        }
        if (bb.brandDetails?.founder?.name) {
          lines.push(`Founder: ${bb.brandDetails.founder.name}${bb.brandDetails.founder.bio ? ` (${bb.brandDetails.founder.bio})` : ''}`);
        }
        if (
          bb.brandDetails?.businessStory &&
          !isSeededDummyText(bb.brandDetails.businessStory) &&
          !hasLegacyAreaOrServiceBoilerplate(bb.brandDetails.businessStory)
        ) {
          lines.push(`Business story & background: ${bb.brandDetails.businessStory}`);
        }
        if (bb.brandDetails?.phoneOnPoster || bb.brandDetails?.addressOnPoster) {
          const contactParts: string[] = [];
          if (bb.brandDetails.phoneOnPoster) contactParts.push(`Phone: ${bb.brandDetails.phoneOnPoster}`);
          if (bb.brandDetails.addressOnPoster) contactParts.push(`Address: ${bb.brandDetails.addressOnPoster}`);
          lines.push(`Poster Contact Details: ${contactParts.join(' | ')}`);
        }
        if (Array.isArray(bb.brandDetails?.hashtags) && bb.brandDetails.hashtags.length > 0) {
          lines.push(`Brand Hashtags: ${bb.brandDetails.hashtags.join(' ')}`);
        }
      }
    }
  } catch {}

  // Competitors (for tone differentiation — never copy them)
  if (competitors.length > 0) {
    lines.push(`Known competitors (differentiate from, do not mention by name unless asked): ${competitors.join(', ')}`);
  }

  // Real Google Business Search Terms & Tracked Local SEO Keywords
  const resolvedSeoCtx = seoCtx ?? (await getTenantSeoContext(tenantId));
  const seoSection = formatSeoKeywordsPromptSection(resolvedSeoCtx);
  if (seoSection) {
    lines.push(seoSection);
  }

  // Closing guidance
  lines.push(
    'Stay on-brand: match the tone above, use the customer\'s language for pain points, ' +
      'and end with the call to action when appropriate. Never invent prices, dates, or guarantees not stated above.',
  );

  return lines.join('\n');
}
