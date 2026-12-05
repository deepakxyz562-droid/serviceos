import { db } from '@/lib/db';
import { callAI } from '@/lib/ai-client';
import { getTenantSeoContext, safeParseJsonObject } from '@/lib/gbp/seo-context';
import { prepareGoogleAccount } from '@/lib/social/google-account-helper';
import {
  NOISY_FALLBACK_CATEGORY_RE,
  isDummyServiceAreaToken,
  isPlaceholderBusinessCategory,
  isPollutedSeoKeyword,
} from '@/lib/bgos-business-sanitizers';
import {
  buildReviewReplyPrompt,
  classifyBusinessDeliveryModel,
  extractCleanCity,
  extractOpeningFingerprint,
  extractVerifiedPublicEmail,
  normalizeReplyLanguage,
  normalizeReplyLength,
  parseValidReviewRating,
  sanitizeGeneratedReviewReply,
  sanitizePromptField,
  validateGeneratedReviewReply,
  type BusinessDeliveryModel,
  type ReviewReplyLanguage,
  type ReviewReplyLength,
  type ReviewSentiment,
} from '@/lib/reviews/reply-prompt';

export class ReviewReplyGenerationError extends Error {
  readonly reasons: string[];

  constructor(message: string, reasons: string[] = []) {
    super(message);
    this.name = 'ReviewReplyGenerationError';
    this.reasons = reasons;
  }
}

export interface ReviewReplyKeywordUsage {
  keyword: string;
  volume: string;
}

export interface ResolvedReviewBusinessContext {
  tenantId: string;
  businessName: string;
  description?: string;
  category: string;
  secondaryCategories: string[];
  city?: string;
  address?: string;
  publicEmail?: string;
  forbiddenEmails: string[];
  salutation?: string;
  language: ReviewReplyLanguage;
  replyLength: ReviewReplyLength;
  brandTone?: string;
  forbiddenPhrases: string[];
  recentOpenings: string[];
  products: string[];
  services: string[];
  usps: string[];
  verifiedPolicies: string[];
  seoKeywords: string[];
  negativeBoundaries: string[];
  searchTerms: Array<{ keyword: string; count: number }>;
  googleAccount: Awaited<ReturnType<typeof prepareGoogleAccount>> | null;
  gbpMeta: Record<string, any>;
}

export interface GenerateReviewReplyInput {
  tenantId: string;
  author?: string | null;
  rating: number | null | undefined;
  comment?: string | null;
  language?: string | null;
  salutation?: string | null;
  replyLength?: string | null;
  variationSeed?: string | number;
  timeoutMs?: number;
  allowFallback?: boolean;
  context?: ResolvedReviewBusinessContext;
}

export interface GenerateReviewReplyOutput {
  replyText: string;
  sentiment: ReviewSentiment;
  deliveryModel: BusinessDeliveryModel;
  resolvedCity?: string;
  category: string;
  businessName: string;
  keywords: ReviewReplyKeywordUsage[];
  usedFallback?: boolean;
}

function parseJsonStringArray(raw: unknown): string[] {
  if (!raw) return [];
  if (Array.isArray(raw)) {
    return raw.map((item) => (typeof item === 'string' ? item.trim() : '')).filter(Boolean);
  }
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed.map((item) => (typeof item === 'string' ? item.trim() : '')).filter(Boolean);
      }
    } catch {}
  }
  return [];
}

function categoriesRoughlyMatch(a: string, b: string): boolean {
  const ca = a.trim().toLowerCase();
  const cb = b.trim().toLowerCase();
  if (!ca || !cb) return false;
  return ca.includes(cb) || cb.includes(ca);
}

export function resolveAuthoritativeReviewCategory(opts: {
  gbpCategory?: string | null;
  settingsCategory?: string | null;
  brandIndustry?: string | null;
  tenantIndustry?: string | null;
  services?: string[];
}): string {
  const candidates = [
    opts.gbpCategory,
    opts.settingsCategory,
    opts.brandIndustry,
    opts.tenantIndustry,
  ]
    .map((v) => (typeof v === 'string' ? v.trim() : ''))
    .filter(Boolean);

  const specificNonNoisy = candidates.find(
    (c) => !isPlaceholderBusinessCategory(c) && !NOISY_FALLBACK_CATEGORY_RE.test(c),
  );
  if (specificNonNoisy) return specificNonNoisy;

  const svcText = Array.isArray(opts.services) ? opts.services.join(' ') : '';
  if (/\b(software|web application|mobile app|cloud|saas|ai\b|automation|amc|devops)\b/i.test(svcText)) {
    return 'Software company';
  }

  return candidates.find((c) => !isPlaceholderBusinessCategory(c)) || candidates[0] || '';
}

/**
 * Load unified, sanitized tenant + GBP + BrandProfile + SEO context for AI review replies.
 */
export async function resolveReviewBusinessContext(
  tenantId: string,
  options?: {
    googleAccount?: Awaited<ReturnType<typeof prepareGoogleAccount>> | null;
    languageOverride?: string | null;
  },
): Promise<ResolvedReviewBusinessContext> {
  const [tenant, googleAccount, seoCtx] = await Promise.all([
    db.tenant.findUnique({
      where: { id: tenantId },
      select: {
        id: true,
        name: true,
        email: true,
        city: true,
        address: true,
        industry: true,
        settingsJson: true,
        brandProfile: {
          select: {
            businessName: true,
            industry: true,
            location: true,
            tone: true,
            voiceDescription: true,
            forbiddenPhrases: true,
            services: true,
            products: true,
            usps: true,
            aiGeneratedSummary: true,
          },
        },
      },
    }),
    options?.googleAccount !== undefined
      ? Promise.resolve(options.googleAccount)
      : prepareGoogleAccount(tenantId).catch(() => null),
    getTenantSeoContext(tenantId).catch(() => null),
  ]);

  const settings = safeParseJsonObject(tenant?.settingsJson);
  const gbpMeta = safeParseJsonObject(googleAccount?.metadata);
  const replySettings =
    settings.replySettings && typeof settings.replySettings === 'object'
      ? (settings.replySettings as Record<string, unknown>)
      : {};

  const businessName =
    (typeof settings.activeGbpTitle === 'string' && settings.activeGbpTitle.trim()) ||
    (typeof gbpMeta.locationTitle === 'string' && gbpMeta.locationTitle.trim()) ||
    (typeof googleAccount?.accountName === 'string' && googleAccount.accountName.trim()) ||
    tenant?.brandProfile?.businessName?.trim() ||
    tenant?.name?.trim() ||
    'our business';

  const servicesFromSeo = Array.isArray(seoCtx?.seoServices)
    ? seoCtx.seoServices
        .map((s) => (s && typeof s.name === 'string' ? s.name.trim() : ''))
        .filter(Boolean)
    : [];
  const servicesFromSettings = Array.isArray(settings.activeGbpServices)
    ? settings.activeGbpServices.map((s: unknown) => (typeof s === 'string' ? s.trim() : '')).filter(Boolean)
    : Array.isArray(settings.services)
      ? settings.services.map((s: unknown) => (typeof s === 'string' ? s.trim() : '')).filter(Boolean)
      : [];

  // Resolve primary category before trusting BrandProfile/BI descriptions or products
  const preCategory = resolveAuthoritativeReviewCategory({
    gbpCategory: gbpMeta.primaryCategory?.displayName || gbpMeta.category || null,
    settingsCategory:
      (typeof settings.activeGbpCategory === 'string' && settings.activeGbpCategory.trim()) ||
      (typeof settings.locationCategory === 'string' && settings.locationCategory.trim()) ||
      seoCtx?.category ||
      null,
    brandIndustry: tenant?.brandProfile?.industry || null,
    tenantIndustry: tenant?.industry || null,
    services: [...servicesFromSeo, ...servicesFromSettings],
  });

  const brandIndustry = (tenant?.brandProfile?.industry || '').trim();
  const brandMatchesCategory =
    !brandIndustry ||
    !preCategory ||
    categoriesRoughlyMatch(brandIndustry, preCategory);

  const servicesFromBrand = brandMatchesCategory
    ? parseJsonStringArray(tenant?.brandProfile?.services)
    : [];
  const products = brandMatchesCategory
    ? parseJsonStringArray(tenant?.brandProfile?.products).slice(0, 6)
    : [];

  const services = Array.from(
    new Set([...servicesFromSeo, ...servicesFromSettings, ...servicesFromBrand]),
  ).slice(0, 6);

  const category = resolveAuthoritativeReviewCategory({
    gbpCategory: gbpMeta.primaryCategory?.displayName || gbpMeta.category || null,
    settingsCategory:
      (typeof settings.activeGbpCategory === 'string' && settings.activeGbpCategory.trim()) ||
      (typeof settings.locationCategory === 'string' && settings.locationCategory.trim()) ||
      seoCtx?.category ||
      null,
    brandIndustry: tenant?.brandProfile?.industry || null,
    tenantIndustry: tenant?.industry || null,
    services,
  });

  const secondaryCategories = Array.isArray(gbpMeta.additionalCategories)
    ? gbpMeta.additionalCategories
        .map((c: unknown) =>
          c && typeof c === 'object' && typeof (c as any).displayName === 'string'
            ? (c as any).displayName.trim()
            : typeof c === 'string'
              ? c.trim()
              : '',
        )
        .filter((c: string) => c && c.toLowerCase() !== category.toLowerCase())
        .slice(0, 4)
    : [];

  const description =
    (typeof gbpMeta.profile?.description === 'string' && gbpMeta.profile.description.trim()) ||
    (typeof settings.activeGbpDescription === 'string' && settings.activeGbpDescription.trim()) ||
    (brandMatchesCategory && typeof tenant?.brandProfile?.aiGeneratedSummary === 'string'
      ? tenant.brandProfile.aiGeneratedSummary.trim()
      : '') ||
    undefined;

  const address =
    (Array.isArray(gbpMeta.storefrontAddress?.addressLines)
      ? gbpMeta.storefrontAddress.addressLines.join(', ')
      : '') ||
    (typeof gbpMeta.address === 'string' ? gbpMeta.address : '') ||
    (typeof settings.activeGbpAddress === 'string' ? settings.activeGbpAddress : '') ||
    tenant?.address ||
    undefined;

  const explicitCity =
    (typeof gbpMeta.storefrontAddress?.locality === 'string' && gbpMeta.storefrontAddress.locality.trim()) ||
    (typeof settings.activeGbpCity === 'string' && settings.activeGbpCity.trim()) ||
    tenant?.city?.trim() ||
    seoCtx?.city?.trim() ||
    undefined;

  const city = extractCleanCity(explicitCity, address || tenant?.brandProfile?.location || undefined);

  // Strict privacy: ONLY use an explicitly configured public reply email (never tenant.email)
  const publicEmail = extractVerifiedPublicEmail(
    replySettings.publicEmail ||
      replySettings.contactEmail ||
      settings.publicSupportEmail ||
      gbpMeta.publicEmail,
  );
  const forbiddenEmails = Array.from(
    new Set(
      [tenant?.email, gbpMeta.email]
        .filter((e): e is string => typeof e === 'string' && e.trim().length > 3)
        .map((e) => e.trim())
        .filter((e) => !publicEmail || e.toLowerCase() !== publicEmail.toLowerCase()),
    ),
  );

  const salutation =
    (typeof settings.aiReplySalutation === 'string' && settings.aiReplySalutation.trim()) ||
    (typeof replySettings.salutation === 'string' && replySettings.salutation.trim()) ||
    undefined;
  const language = normalizeReplyLanguage(
    options?.languageOverride?.trim() ||
      (typeof replySettings.replyLanguage === 'string' ? replySettings.replyLanguage : '') ||
      'English',
  );
  const replyLength = normalizeReplyLength(
    typeof replySettings.replyLength === 'string' ? replySettings.replyLength : undefined,
  );

  const brandTone =
    (typeof tenant?.brandProfile?.tone === 'string' && tenant.brandProfile.tone.trim()) ||
    (typeof tenant?.brandProfile?.voiceDescription === 'string' &&
      tenant.brandProfile.voiceDescription.trim()) ||
    undefined;
  const forbiddenPhrases = parseJsonStringArray(tenant?.brandProfile?.forbiddenPhrases).slice(0, 8);
  const usps = brandMatchesCategory ? parseJsonStringArray(tenant?.brandProfile?.usps).slice(0, 4) : [];
  const verifiedPolicies = parseJsonStringArray(replySettings.verifiedPolicies).slice(0, 4);

  let recentOpenings: string[] = [];
  if (typeof db.review?.findMany === 'function') {
    const recentRows = await db.review
      .findMany({
        where: {
          tenantId,
          OR: [
            { responseJson: { contains: '"text":' } },
            { responseJson: { contains: '"replyText":' } },
          ],
        },
        orderBy: { createdAt: 'desc' },
        take: 6,
        select: { responseJson: true },
      })
      .catch(() => []);
    if (Array.isArray(recentRows)) {
      recentOpenings = Array.from(
        new Set(
          recentRows
            .map((row) => {
              const parsed = safeParseJsonObject(row?.responseJson);
              const replyText =
                typeof parsed?.text === 'string'
                  ? parsed.text
                  : typeof parsed?.replyText === 'string'
                    ? parsed.replyText
                    : '';
              return extractOpeningFingerprint(replyText);
            })
            .filter(Boolean),
        ),
      ).slice(0, 6);
    }
  }

  const cleanKeywords = (Array.isArray(seoCtx?.priorityKeywords) ? seoCtx.priorityKeywords : [])
    .filter((k): k is string => typeof k === 'string')
    .map((k) => k.trim())
    .filter((k) => !isPollutedSeoKeyword(k))
    .slice(0, 6);

  const bi = safeParseJsonObject(settings.businessIntelligence);
  const biCat = String(bi?.businessCategory?.value || '').trim();
  const biMatches = biCat && category && categoriesRoughlyMatch(biCat, category);
  const storedNegatives =
    biMatches && Array.isArray(bi.negativeBoundaries)
      ? bi.negativeBoundaries.filter((x: unknown): x is string => typeof x === 'string' && x.trim().length > 0)
      : [];

  const deliveryModel = classifyBusinessDeliveryModel(
    category,
    [...services, ...products],
    description,
  );
  const defaultNegatives =
    deliveryModel === 'software_b2b'
      ? [
          'Physical banquet hall or event venue rentals',
          'Brick-and-mortar retail stores or dine-in hospitality visits',
        ]
      : [];

  const validSearchTerms = (Array.isArray(seoCtx?.searchTerms) ? seoCtx.searchTerms : [])
    .filter(
      (term): term is { keyword: string; count: number } =>
        Boolean(term) &&
        typeof term.keyword === 'string' &&
        term.keyword.trim().length > 0 &&
        typeof term.count === 'number' &&
        Number.isFinite(term.count) &&
        term.count >= 0,
    )
    .map((term) => ({ keyword: term.keyword.trim(), count: term.count }));

  return {
    tenantId,
    businessName,
    description,
    category,
    secondaryCategories,
    city,
    address,
    publicEmail,
    forbiddenEmails,
    salutation,
    language,
    replyLength,
    brandTone,
    forbiddenPhrases,
    recentOpenings,
    products,
    services,
    usps,
    verifiedPolicies,
    seoKeywords: cleanKeywords,
    negativeBoundaries: Array.from(new Set([...defaultNegatives, ...storedNegatives])).slice(0, 8),
    searchTerms: validSearchTerms,
    googleAccount,
    gbpMeta,
  };
}

function buildKeywordUsageList(
  ctx: ResolvedReviewBusinessContext,
  city: string | undefined,
): ReviewReplyKeywordUsage[] {
  const rows: ReviewReplyKeywordUsage[] = [];
  const seen = new Set<string>();
  const push = (keyword: unknown, volume: string) => {
    if (typeof keyword !== 'string') return;
    const clean = sanitizePromptField(keyword, 80);
    if (!clean || isDummyServiceAreaToken(clean)) return;
    const key = clean.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    rows.push({ keyword: clean, volume });
  };

  for (const term of ctx.searchTerms.slice(0, 3)) {
    if (isDummyServiceAreaToken(term.keyword)) continue;
    push(term.keyword, term.count > 0 ? `${term.count} searches` : 'High intent');
  }

  if (rows.length < 3 && ctx.category && city) {
    push(`${ctx.category.toLowerCase()} in ${city}`, 'Local SEO');
  }
  if (rows.length < 3) {
    for (const svc of ctx.services.slice(0, 2)) {
      if (rows.length >= 3) break;
      push(city ? `${svc} ${city}` : svc, 'Verified service');
    }
  }
  return rows.slice(0, 3);
}

function extractAiText(aiRes: unknown): string {
  if (typeof aiRes === 'string') return aiRes;
  if (aiRes && typeof aiRes === 'object') {
    const record = aiRes as Record<string, unknown>;
    if (typeof record.content === 'string') return record.content;
    if (typeof record.text === 'string') return record.text;
  }
  return '';
}

/**
 * Generate a single business-aware, validated AI review reply with 1 corrective retry.
 * Throws ReviewReplyGenerationError when AI fails or keeps failing validation unless `allowFallback: true`.
 */
export async function generateReviewReplyDraft(
  input: GenerateReviewReplyInput,
): Promise<GenerateReviewReplyOutput> {
  const effectiveRating = parseValidReviewRating(input.rating);

  const ctx =
    input.context ||
    (await resolveReviewBusinessContext(input.tenantId, {
      languageOverride: input.language,
    }));

  const effectiveReplyLength = normalizeReplyLength(input.replyLength || ctx.replyLength);
  const effectiveLanguage = normalizeReplyLanguage(input.language || ctx.language);
  const variationSeed =
    input.variationSeed ?? `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

  const promptConfig = buildReviewReplyPrompt({
    author: input.author || 'Valued Customer',
    rating: effectiveRating,
    comment: input.comment || '',
    businessName: ctx.businessName,
    description: ctx.description,
    category: ctx.category,
    secondaryCategories: ctx.secondaryCategories,
    city: ctx.city,
    address: ctx.address,
    publicEmail: ctx.publicEmail,
    salutation: input.salutation || ctx.salutation,
    language: effectiveLanguage,
    brandTone: ctx.brandTone,
    replyLength: effectiveReplyLength,
    variationSeed,
    recentOpenings: ctx.recentOpenings,
    products: ctx.products,
    services: ctx.services,
    usps: ctx.usps,
    verifiedPolicies: ctx.verifiedPolicies,
    seoKeywords: ctx.seoKeywords,
    forbiddenPhrases: ctx.forbiddenPhrases,
    negativeBoundaries: ctx.negativeBoundaries,
  });

  const maxTokens =
    effectiveReplyLength === 'ultra-short'
      ? 90
      : effectiveReplyLength === 'short'
        ? 150
        : effectiveReplyLength === 'medium'
          ? 240
          : 340;

  const temperature = promptConfig.sentiment === 'critical' ? 0.5 : 0.75;
  const validatorOpts = {
    deliveryModel: promptConfig.deliveryModel,
    category: ctx.category,
    replyLength: effectiveReplyLength,
    sentiment: promptConfig.sentiment,
    language: promptConfig.language,
    publicEmail: ctx.publicEmail,
    forbiddenEmails: ctx.forbiddenEmails,
    forbiddenPhrases: ctx.forbiddenPhrases,
    enforceStrictLength: true,
  };

  let lastReasons: string[] = [];
  let acceptedReply = '';

  // Attempt 1 + optional 1-time corrective retry on validation failure
  for (let attempt = 0; attempt < 2; attempt++) {
    const messages =
      attempt === 0
        ? [
            { role: 'system' as const, content: promptConfig.systemPrompt },
            { role: 'user' as const, content: promptConfig.userPrompt },
          ]
        : [
            { role: 'system' as const, content: promptConfig.systemPrompt },
            { role: 'user' as const, content: promptConfig.userPrompt },
            {
              role: 'user' as const,
              content: `CORRECTIVE RETRY: Your previous draft failed quality/safety validation for: ${lastReasons.join('; ')}. Rewrite the reply strictly obeying all instructions, length limits, and safety constraints.`,
            },
          ];

    try {
      const aiRes = await callAI({
        messages,
        temperature: attempt === 0 ? temperature : Math.min(0.4, temperature),
        maxTokens,
        timeoutMs: input.timeoutMs ?? 12000,
        usageContext: { tenantId: input.tenantId, feature: 'review_reply' },
      });

      const rawReply = extractAiText(aiRes);
      const validation = validateGeneratedReviewReply(rawReply, validatorOpts);
      if (validation.valid) {
        acceptedReply = validation.replyText;
        break;
      }
      lastReasons = validation.reasons;
      console.warn(
        `[reviews/generate-reply] Attempt ${attempt + 1} failed validation:`,
        validation.reasons.join('; '),
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      lastReasons = [msg || 'AI provider error'];
      console.warn(`[reviews/generate-reply] Attempt ${attempt + 1} callAI error:`, msg);
      break;
    }
  }

  let usedFallback = false;
  if (!acceptedReply) {
    if (input.allowFallback === true) {
      acceptedReply = sanitizeGeneratedReviewReply('', {
        ...validatorOpts,
        fallbackText: promptConfig.fallbackText,
      });
      usedFallback = true;
    } else {
      throw new ReviewReplyGenerationError(
        'Could not generate a valid review reply. Please try again or write a manual reply.',
        lastReasons,
      );
    }
  }

  const fp = extractOpeningFingerprint(acceptedReply);
  if (fp && Array.isArray(ctx.recentOpenings) && !ctx.recentOpenings.includes(fp)) {
    ctx.recentOpenings = [fp, ...ctx.recentOpenings].slice(0, 6);
  }

  return {
    replyText: acceptedReply,
    sentiment: promptConfig.sentiment,
    deliveryModel: promptConfig.deliveryModel,
    resolvedCity: promptConfig.resolvedCity,
    category: ctx.category,
    businessName: ctx.businessName,
    keywords:
      promptConfig.sentiment === 'positive'
        ? buildKeywordUsageList(ctx, promptConfig.resolvedCity)
        : [],
    usedFallback,
  };
}
