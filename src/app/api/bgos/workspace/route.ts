import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { db } from '@/lib/db';
import { getAuthUser } from '@/lib/auth';
import { resolveTenantLocale, getCountryLocaleMeta, isValidTimeZone } from '@/lib/locale-timezone';
import { resolveInstallCountryAndBilling } from '@/lib/bgos-billing';
import {
  isSeededDummyService,
  resolveBgosPageVisibility,
  sanitizePublicImageUrl,
} from '@/lib/bgos-business-sanitizers';
import {
  normalizeSocialUrl,
  parseBgosProducts,
  parseBgosStoreSettings,
  parseSocialProfiles,
} from '@/lib/bgos-store-catalog';
import { parseOrderDeskSettings } from '@/lib/bgos-business-mode';
import {
  BGOS_BUTTON_STYLES,
  BGOS_CUSTOM_LINK_ICONS,
  BGOS_PAGE_THEMES,
  BGOS_PAGE_WALLPAPERS,
  normalizeBgosButtonStyle,
  normalizeBgosPageTheme,
  normalizeBgosPageWallpaper,
  normalizeCustomLinks,
  normalizeMediaEmbeds,
  normalizePaymentConfig,
  resolveTenantFallbackUpiId,
} from '@/lib/bgos-smart-page';
import { checkBgosSlugAvailability, normalizeBgosSlug } from '@/lib/bgos-slug-service';
import { invalidateBootstrapCache } from '@/lib/bgos/bootstrap-cache';
import { resolveAuthoritativeBgosPlanState } from '@/lib/bgos-plan-access';
import { buildWhatsAppChatLink } from '@/lib/whatsapp/identity-sync';
import { syncWorkspaceBusinessIdentity } from '@/lib/bgos-workspace-identity-sync';
import { isFieserosHostedUrl } from '@/lib/seo/presence-mode';
import { revalidatePublicBusiness } from '@/lib/public-business';
import {
  applyBgosLaunchOfferRegionGate,
  getBgosLaunchOffer,
  isTenantEligibleForIntroOffer,
} from '@/lib/bgos-launch-offer';
import { resolveBgosLoyaltyConfig } from '@/lib/bgos-loyalty';
import type { BgosPageVisibility, BgosWorkspace } from '../../../../../shared/bgos-contracts';

const pageVisibilityPatchSchema = z.object({
  published: z.boolean().optional(),
  showAbout: z.boolean().optional(),
  showServices: z.boolean().optional(),
  showProducts: z.boolean().optional(),
  showPhotos: z.boolean().optional(),
  showReviews: z.boolean().optional(),
  showFaqs: z.boolean().optional(),
  showInquiryForm: z.boolean().optional(),
  showHours: z.boolean().optional(),
  showChatbot: z.boolean().optional(),
  showCustomLinks: z.boolean().optional(),
  showSocialLinks: z.boolean().optional(),
  showMediaEmbeds: z.boolean().optional(),
  showPayments: z.boolean().optional(),
  showVipSignup: z.boolean().optional(),
});

const customLinkSchema = z.object({
  id: z.string().max(48).optional(),
  title: z.string().max(80),
  subtitle: z.string().max(110).optional(),
  url: z.string().max(500),
  icon: z.enum(BGOS_CUSTOM_LINK_ICONS as unknown as [string, ...string[]]).optional(),
  badge: z.string().max(24).optional(),
  featured: z.boolean().optional(),
  enabled: z.boolean().optional(),
  startAt: z.string().max(24).nullable().optional(),
  endAt: z.string().max(24).nullable().optional(),
  order: z.number().optional(),
});

const mediaEmbedSchema = z.object({
  id: z.string().max(48).optional(),
  type: z.enum(['youtube', 'instagram', 'vimeo']).optional(),
  title: z.string().max(80).optional(),
  url: z.string().max(500),
  embedUrl: z.string().max(600).optional(),
  thumbnailUrl: z.string().max(600).nullable().optional(),
  enabled: z.boolean().optional(),
  order: z.number().optional(),
});

const paymentConfigSchema = z.object({
  enabled: z.boolean().optional(),
  label: z.string().max(60).optional(),
  upiId: z.string().max(120).optional().or(z.literal('')),
  paymentUrl: z.string().max(500).optional().or(z.literal('')),
  note: z.string().max(120).optional(),
  suggestedAmount: z.number().min(0).max(10_000_000).nullable().optional(),
});

const loyaltyConfigSchema = z.object({
  enabled: z.boolean().optional(),
  presetKey: z.enum(['cafe', 'salon', 'clinic', 'retail', 'fitness', 'custom']).optional(),
  stampsRequired: z.number().int().min(2).max(20).optional(),
  rewardTitle: z.string().max(120).optional(),
  rewardCodePrefix: z.string().max(12).optional(),
  cooldownHours: z.number().int().min(0).max(168).optional(),
  reviewPromptMinVisits: z.number().int().min(1).max(20).optional(),
  showStampCard: z.boolean().optional(),
  showInstagramFollow: z.boolean().optional(),
  showGoogleReview: z.boolean().optional(),
  showWhatsappChat: z.boolean().optional(),
  sendWhatsappReceipt: z.boolean().optional(),
});

const socialProfilesSchema = z.object({
  facebook: z.string().max(300).optional().or(z.literal('')),
  instagram: z.string().max(300).optional().or(z.literal('')),
  linkedin: z.string().max(300).optional().or(z.literal('')),
  twitter: z.string().max(300).optional().or(z.literal('')),
  youtube: z.string().max(300).optional().or(z.literal('')),
  threads: z.string().max(300).optional().or(z.literal('')),
  spotify: z.string().max(300).optional().or(z.literal('')),
  pinterest: z.string().max(300).optional().or(z.literal('')),
});

const patch = z.object({
  mode: z.enum(['local', 'agency']).optional(),
  country: z.string().min(2).max(4).optional(),
  timeZone: z.string().min(2).max(80).optional(),
  profileAssistant: z.boolean().optional(),
  offlineReply: z.boolean().optional(),
  gbpAutomations: z.object({
    replyToReviews: z.boolean().optional(),
    generatePosts: z.boolean().optional(),
    postingSchedule: z.boolean().optional(),
    mediaSchedule: z.boolean().optional(),
  }).optional(),
  socialProfiles: socialProfilesSchema.optional(),
  websiteTemplate: z.enum(['clean', 'elegant', 'bold', 'warm', 'direct', 'gallery', 'original']).optional(),
  bookingPageConfig: z.object({
    businessName: z.string().optional(),
    phone: z.string().optional(),
    whatsapp: z.string().optional(),
    email: z.string().optional(),
    website: z.string().optional(),
    address: z.string().optional(),
    tagline: z.string().optional(),
    headline: z.string().optional(),
    seoDescription: z.string().optional(),
    coverImage: z.string().nullable().optional(),
    logoUrl: z.string().nullable().optional(),
    accentColor: z.string().optional(),
    publicSlug: z.string().optional(),
    onlineBookingEnabled: z.boolean().optional(),
    theme: z.enum(BGOS_PAGE_THEMES as unknown as [string, ...string[]]).optional(),
    wallpaper: z.enum(BGOS_PAGE_WALLPAPERS as unknown as [string, ...string[]]).optional(),
    buttonStyle: z.enum(BGOS_BUTTON_STYLES as unknown as [string, ...string[]]).optional(),
    customLinks: z.array(customLinkSchema).max(50).optional(),
    mediaEmbeds: z.array(mediaEmbedSchema).max(16).optional(),
    paymentConfig: paymentConfigSchema.optional(),
    loyaltyConfig: loyaltyConfigSchema.optional(),
    pageVisibility: pageVisibilityPatchSchema.optional(),
  }).optional(),
  intakeFormId: z.string().optional(),
  brochureUrl: z.string().nullable().optional(),
  bookingReminderHours: z.enum(['none', '1h', '24h', '2d']).optional(),
  followUp: z.object({
    enabled: z.boolean().optional(),
    delayMinutes: z.number().int().min(1).max(1440).optional(),
    languageMode: z.enum(['auto', 'english', 'hinglish']).optional(),
  }).optional(),
  leadAutoWelcome: z.object({
    enabled: z.boolean().optional(),
    message: z.string().max(600).optional(),
    sendBrochure: z.boolean().optional(),
  }).optional(),
  clearSeededDummyServices: z.boolean().optional(),
  importGbpServices: z.boolean().optional(),
}).strict();
function parse(value: string | null) { try { return JSON.parse(value || '{}'); } catch { return {}; } }

function normalizePublicSlugInput(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
}

export async function resolveWorkspaceData(
  user: { tenantId: string; workspaceId?: string | null; role?: string },
  request?: NextRequest,
): Promise<BgosWorkspace | null> {
  try {
    const tenant = await db.tenant.findUnique({
      where: { id: user.tenantId },
      select: {
        name: true,
        slug: true,
        publicSlug: true,
        publicProfileEnabled: true,
        country: true,
        phone: true,
        whatsappPhone: true,
        email: true,
        website: true,
        address: true,
        tagline: true,
        logo: true,
        coverImage: true,
        description: true,
        settingsJson: true,
        socialLinksJson: true,
        plan: true,
        planStatus: true,
        googlePlaceId: true,
        brandProfile: {
          select: {
            businessName: true,
            industry: true,
            website: true,
            location: true,
          },
        },
      },
    });
    if (!tenant) return null;
    const settings = parse(tenant.settingsJson);
    const locationBilling = await resolveInstallCountryAndBilling({
      request: request ?? null,
      tenant,
    });
    const resolvedLocale = resolveTenantLocale({
      tenantCountry: locationBilling.countryCode || tenant.country,
      settingsJson: settings,
    });
    // Resolve primary intake form: explicitly configured or most recently updated active form
    let form: { id: string; name: string; slug: string | null } | null = null;
    if (settings.intakeFormId) {
      form = await db.form.findFirst({
        where: { id: settings.intakeFormId, tenantId: user.tenantId, status: 'active', slug: { not: null } },
        select: { id: true, name: true, slug: true },
      });
    }
    if (!form) {
      form = await db.form.findFirst({
        where: { tenantId: user.tenantId, ...(user.workspaceId ? { workspaceId: user.workspaceId } : {}), status: 'active', slug: { not: null } },
        select: { id: true, name: true, slug: true },
        orderBy: { updatedAt: 'desc' },
      });
    }
    const tenantServices = db.service?.findMany
      ? await db.service
          .findMany({
            where: { tenantId: user.tenantId, isActive: true },
            select: { id: true, slug: true, name: true, description: true, basePrice: true, duration: true },
          })
          .catch(() => [])
      : [];
    const hasSeededDummyServices = Array.isArray(tenantServices)
      ? tenantServices.some((s) =>
          isSeededDummyService({
            slug: s.slug,
            name: s.name,
            description: s.description,
            basePrice: s.basePrice,
            duration: s.duration,
          }),
        )
      : false;
    const gbpServices: string[] = Array.isArray(settings.activeGbpServices)
      ? Array.from(
          new Set(
            settings.activeGbpServices
              .map((s: unknown) => (typeof s === 'string' ? s.trim() : ''))
              .filter(Boolean),
          ),
        )
      : [];

    const profile = settings.creatorProfile;
    const subscription = user.workspaceId ? await db.productSubscription.findUnique({ where: { workspaceId: user.workspaceId } }) : null;
    const commerceCfg = typeof (db as any).gptformCommerceConfig?.findFirst === 'function'
      ? await (db as any).gptformCommerceConfig.findFirst({ where: { tenantId: user.tenantId }, select: { upiId: true } }).catch(() => null)
      : null;
    const bookingPageConfig = settings.bookingPageConfig || {};
    const brandDetails = settings.brandBrain?.brandDetails || {};
    const branding = settings.branding || {};
    const effectiveBusinessName =
      (typeof settings.activeGbpTitle === 'string' && settings.activeGbpTitle.trim()) ||
      bookingPageConfig.businessName ||
      tenant.brandProfile?.businessName ||
      tenant.name;
    const isAgencyMode = settings.bgos?.mode === 'agency';
    const businessSlug =
      bookingPageConfig.publicSlug ||
      tenant.publicSlug ||
      tenant.slug ||
      tenant.name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    const rawAccent =
      bookingPageConfig.accentColor ||
      brandDetails.primaryColor ||
      branding.primaryColor ||
      '';
    const resolvedAccentColor = /^#[0-9a-f]{6}$/i.test(String(rawAccent).trim())
      ? String(rawAccent).trim()
      : '#009F50';
    const resolvedLogoUrl =
      sanitizePublicImageUrl(bookingPageConfig.logoUrl) ||
      sanitizePublicImageUrl(brandDetails.logoUrl) ||
      sanitizePublicImageUrl(tenant.logo) ||
      null;
    const resolvedCoverImage =
      sanitizePublicImageUrl(bookingPageConfig.coverImage) ||
      sanitizePublicImageUrl(tenant.coverImage) ||
      null;
    const pageVisibility: BgosPageVisibility = resolveBgosPageVisibility(
      bookingPageConfig.pageVisibility,
      { tenantPublicProfileEnabled: tenant.publicProfileEnabled },
    );
    const products = parseBgosProducts(settings);
    const storeSettings = parseBgosStoreSettings(settings);
    const orderDeskSettings = parseOrderDeskSettings(settings, tenant.industry);
    const socialProfiles = parseSocialProfiles(tenant.socialLinksJson, settings);

    const rawPlanCode = subscription?.billingSource === 'product' ? subscription.plan : tenant.plan;
    const rawPlanStatus = subscription?.billingSource === 'product' ? subscription.status : tenant.planStatus;
    const authPlanState = await resolveAuthoritativeBgosPlanState(user.tenantId, {
      workspaceId: user.workspaceId,
      fallbackPlan: rawPlanCode,
      fallbackStatus: rawPlanStatus,
    });
    const resolvedPlan = authPlanState.plan || rawPlanCode;
    const resolvedStatus = authPlanState.status || rawPlanStatus;

    const activeAgentForFollowUp = db.formAgent?.findFirst
      ? await db.formAgent
          .findFirst({
            where: { tenantId: user.tenantId, status: 'active' },
            orderBy: { updatedAt: 'desc' },
            select: { configJson: true },
          })
          .catch(() => null)
      : null;
    let agentFollowUp: { enabled?: boolean; delayMinutes?: number; languageMode?: string } = {};
    if (activeAgentForFollowUp?.configJson) {
      try {
        const parsedCfg = JSON.parse(activeAgentForFollowUp.configJson);
        agentFollowUp = parsedCfg?.settings?.followUp || {};
      } catch {}
    }
    const followUpState = {
      enabled: Boolean(agentFollowUp.enabled ?? settings.followUp?.enabled ?? false),
      delayMinutes: Number(agentFollowUp.delayMinutes ?? settings.followUp?.delayMinutes ?? 120) || 120,
      languageMode: String(agentFollowUp.languageMode || settings.followUp?.languageMode || 'auto'),
    };
    const brochureUrl = sanitizePublicImageUrl(settings.brochureUrl) || null;
    const bookingReminderHours = (['none', '1h', '24h', '2d'].includes(settings.bookingReminderHours)
      ? settings.bookingReminderHours
      : '24h') as 'none' | '1h' | '24h' | '2d';
    const waProviderRow = db.communicationProvider?.findFirst
      ? await db.communicationProvider
          .findFirst({
            where: {
              tenantId: user.tenantId,
              type: 'whatsapp',
              status: 'active',
              sendingEnabled: true,
              isPlatform: false,
            },
            select: { id: true },
          })
          .catch(() => null)
      : null;
    const whatsappConnected = Boolean(waProviderRow);

    const data: BgosWorkspace = {
      name: effectiveBusinessName,
      mode: isAgencyMode ? 'agency' : 'local',
      publicSlug: businessSlug,
      locale: {
        country: resolvedLocale.country,
        countryName: resolvedLocale.countryName,
        callingCode: resolvedLocale.callingCode,
        timeZone: resolvedLocale.timeZone,
        locale: resolvedLocale.locale,
      },
      bookingPageConfig: {
        businessName: effectiveBusinessName,
        phone: bookingPageConfig.phone || tenant.phone || '',
        whatsapp: bookingPageConfig.whatsapp || tenant.whatsappPhone || '',
        email: bookingPageConfig.email || tenant.email || '',
        website: bookingPageConfig.website || tenant.website || '',
        address: bookingPageConfig.address || tenant.address || '',
        tagline: bookingPageConfig.tagline || tenant.tagline || '',
        headline: bookingPageConfig.headline || '',
        seoDescription: bookingPageConfig.seoDescription || tenant.description || '',
        coverImage: resolvedCoverImage,
        logoUrl: resolvedLogoUrl,
        accentColor: resolvedAccentColor,
        publicSlug: businessSlug,
        onlineBookingEnabled: bookingPageConfig.onlineBookingEnabled ?? true,
        theme: normalizeBgosPageTheme(bookingPageConfig.theme),
        wallpaper: normalizeBgosPageWallpaper(bookingPageConfig.wallpaper),
        buttonStyle: normalizeBgosButtonStyle(bookingPageConfig.buttonStyle),
        customLinks: normalizeCustomLinks(bookingPageConfig.customLinks),
        mediaEmbeds: normalizeMediaEmbeds(bookingPageConfig.mediaEmbeds),
        paymentConfig: normalizePaymentConfig(
          bookingPageConfig.paymentConfig,
          resolveTenantFallbackUpiId(settings, commerceCfg?.upiId ?? null),
        ),
        loyaltyConfig: resolveBgosLoyaltyConfig(bookingPageConfig.loyaltyConfig),
        pageVisibility,
      },
      gbpServices,
      hasSeededDummyServices,
      products,
      storeSettings,
      orderDeskSettings,
      socialProfiles,
      intakeForm: form && form.slug ? { id: form.id, name: form.name, slug: form.slug } : null,
      links: {
        profile:
          isAgencyMode && profile?.isEnabled && profile.handle
            ? `/p/${encodeURIComponent(profile.handle)}`
            : `https://${encodeURIComponent(businessSlug)}.bgos.site`,
        booking: `https://${encodeURIComponent(businessSlug)}.bgos.site/book`,
        form: form?.slug ? `/f/${encodeURIComponent(form.slug)}` : null,
        review: tenant.googlePlaceId ? `https://search.google.com/local/writereview?placeid=${encodeURIComponent(tenant.googlePlaceId)}` : null,
        brochure: brochureUrl,
      },
      automations: {
        profileAssistant: profile?.aiAgentEnabled === true,
        offlineReply: settings.autoReplyOffline?.enabled === true,
        whatsappConnected,
        bookingReminderHours,
        followUp: followUpState,
        leadAutoWelcome: {
          enabled: settings.leadAutoWelcome?.enabled === true,
          message: typeof settings.leadAutoWelcome?.message === 'string' ? settings.leadAutoWelcome.message : '',
          sendBrochure: settings.leadAutoWelcome?.sendBrochure !== false,
        },
        gbp: settings.gbpAutomations || {
          replyToReviews: false,
          generatePosts: false,
          postingSchedule: false,
          mediaSchedule: false,
        },
      },
      plan: { code: resolvedPlan, status: resolvedStatus },
      websiteTemplate: typeof settings.businessWebsite?.template === 'string' ? settings.businessWebsite.template : 'original',
      usage: await (async () => {
        const [customerCount, leadCount, formCount] = await Promise.all([
          typeof db.customer?.count === 'function'
            ? db.customer.count({ where: { tenantId: user.tenantId } }).catch(() => 0)
            : Promise.resolve(0),
          typeof db.lead?.count === 'function'
            ? db.lead.count({ where: { tenantId: user.tenantId } }).catch(() => 0)
            : Promise.resolve(0),
          typeof db.form?.count === 'function'
            ? db.form.count({ where: { tenantId: user.tenantId, status: 'active' } }).catch(() => 0)
            : Promise.resolve(0),
        ]);
        return {
          contacts: customerCount + leadCount,
          forms: formCount,
        };
      })(),
      launchOffer: await (async () => {
        const [offer, introEligible] = await Promise.all([
          getBgosLaunchOffer(),
          isTenantEligibleForIntroOffer(user.tenantId),
        ]);
        return applyBgosLaunchOfferRegionGate(
          { ...offer, introEligible },
          locationBilling.defaultRegion,
        );
      })(),
      features: authPlanState.features,
      billing: {
        region: locationBilling.defaultRegion,
        currency: locationBilling.currency,
        countryCode: locationBilling.countryCode,
        startingPriceLabel: locationBilling.startingPriceLabel,
      },
    };
    return data;
  } catch {
    return null;
  }
}

export async function GET(): Promise<NextResponse>;
export async function GET(request: NextRequest): Promise<NextResponse>;
export async function GET(request?: NextRequest): Promise<NextResponse> {
  const user = await getAuthUser(request);
  if (!user?.tenantId || user.role === 'customer') {
    return NextResponse.json({ error: 'Workspace authentication required' }, { status: 401 });
  }
  try {
    const data = await resolveWorkspaceData(
      { tenantId: user.tenantId, workspaceId: user.workspaceId, role: user.role },
      request,
    );
    if (!data) return NextResponse.json({ error: 'Workspace not found' }, { status: 404 });
    return NextResponse.json(data, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch {
    return NextResponse.json({ error: 'Workspace unavailable. Please retry.' }, { status: 503 });
  }
}

export async function PATCH(request: NextRequest) {
  const user = await getAuthUser(request);
  if (!user?.tenantId || !['owner', 'admin', 'standalone_user'].includes(user.role)) return NextResponse.json({ error: 'Workspace owner access required' }, { status: user ? 403 : 401 });
  const input = patch.safeParse(await request.json().catch(() => null));
  if (!input.success) return NextResponse.json({ error: 'Invalid workspace settings' }, { status: 400 });
  try {
    // Compare-and-swap preserves unrelated settings when another editor saves concurrently.
    const tenant = await db.tenant.findUnique({
      where: { id: user.tenantId },
      select: { settingsJson: true, socialLinksJson: true, name: true, slug: true, publicSlug: true, city: true, website: true },
    });
    if (!tenant) return NextResponse.json({ error: 'Workspace not found' }, { status: 404 });
    const settings = parse(tenant.settingsJson);
    const updateData: Record<string, any> = {};

    if (input.data.mode) settings.bgos = { ...settings.bgos, mode: input.data.mode };
    if (input.data.country) {
      const normalizedCountry = input.data.country.trim().toUpperCase();
      settings.country = normalizedCountry;
      settings.countryVerified = true;
      if (!input.data.timeZone && !settings.timezone) {
        settings.timezone = getCountryLocaleMeta(normalizedCountry).timeZone;
      }
    }
    if (input.data.timeZone && isValidTimeZone(input.data.timeZone)) {
      settings.timezone = input.data.timeZone.trim();
    }
    if (input.data.profileAssistant !== undefined) {
      if (!settings.creatorProfile) return NextResponse.json({ error: 'Create your digital profile first' }, { status: 409 });
      settings.creatorProfile.aiAgentEnabled = input.data.profileAssistant;
    }
    if (input.data.offlineReply !== undefined) settings.autoReplyOffline = { ...settings.autoReplyOffline, enabled: input.data.offlineReply };
    if (input.data.gbpAutomations) settings.gbpAutomations = { ...(settings.gbpAutomations || {}), ...input.data.gbpAutomations };
    if (input.data.bookingReminderHours !== undefined) {
      settings.bookingReminderHours = input.data.bookingReminderHours;
    }
    if (input.data.leadAutoWelcome) {
      settings.leadAutoWelcome = {
        ...(settings.leadAutoWelcome || {}),
        ...input.data.leadAutoWelcome,
      };
    }
    if (input.data.brochureUrl !== undefined) {
      if (input.data.brochureUrl && input.data.brochureUrl.trim()) {
        const safeBrochure = sanitizePublicImageUrl(input.data.brochureUrl);
        if (!safeBrochure) {
          return NextResponse.json(
            { error: 'Brochure PDF must be uploaded to cloud storage first.' },
            { status: 400 },
          );
        }
        settings.brochureUrl = safeBrochure;
      } else {
        settings.brochureUrl = null;
      }
    }
    if (input.data.followUp) {
      settings.followUp = { ...(settings.followUp || {}), ...input.data.followUp };
      if (db.formAgent?.findFirst && db.formAgent?.update) {
        const activeAgent = await db.formAgent
          .findFirst({
            where: { tenantId: user.tenantId, status: 'active' },
            orderBy: { updatedAt: 'desc' },
            select: { id: true, configJson: true },
          })
          .catch(() => null);
        if (activeAgent) {
          let parsedCfg: Record<string, any> = {};
          try {
            parsedCfg = activeAgent.configJson ? JSON.parse(activeAgent.configJson) : {};
          } catch {}
          parsedCfg.settings = {
            ...(parsedCfg.settings || {}),
            followUp: {
              ...(parsedCfg.settings?.followUp || {}),
              ...input.data.followUp,
            },
          };
          await db.formAgent
            .update({
              where: { id: activeAgent.id },
              data: { configJson: JSON.stringify(parsedCfg) },
            })
            .catch(() => {});
        }
      }
    }

    const cfg = input.data.bookingPageConfig;
    if (cfg) {
      const nextCfg: Record<string, any> = { ...(settings.bookingPageConfig || {}), ...cfg };

      if (cfg.coverImage !== undefined) {
        if (cfg.coverImage && cfg.coverImage.trim()) {
          const safeCover = sanitizePublicImageUrl(cfg.coverImage);
          if (!safeCover) {
            return NextResponse.json({ error: 'Cover image must be uploaded to cloud storage first.' }, { status: 400 });
          }
          nextCfg.coverImage = safeCover;
          updateData.coverImage = safeCover;
        } else {
          nextCfg.coverImage = null;
          updateData.coverImage = null;
        }
      }

      if (cfg.logoUrl !== undefined) {
        if (cfg.logoUrl && cfg.logoUrl.trim()) {
          const safeLogo = sanitizePublicImageUrl(cfg.logoUrl);
          if (!safeLogo) {
            return NextResponse.json({ error: 'Logo image must be uploaded to cloud storage first.' }, { status: 400 });
          }
          nextCfg.logoUrl = safeLogo;
          updateData.logo = safeLogo;
        } else {
          nextCfg.logoUrl = null;
          updateData.logo = null;
        }
        settings.brandBrain = {
          ...(settings.brandBrain || {}),
          brandDetails: {
            ...(settings.brandBrain?.brandDetails || {}),
            logoUrl: nextCfg.logoUrl,
          },
        };
      }

      if (cfg.accentColor !== undefined) {
        const cleanAccent = cfg.accentColor.trim();
        if (!/^#[0-9a-f]{6}$/i.test(cleanAccent)) {
          return NextResponse.json({ error: 'Accent color must be a valid hex code (e.g. #0f766e).' }, { status: 400 });
        }
        nextCfg.accentColor = cleanAccent;
        settings.businessWebsite = {
          ...(settings.businessWebsite || {}),
          accentColor: cleanAccent,
        };
        settings.brandBrain = {
          ...(settings.brandBrain || {}),
          brandDetails: {
            ...(settings.brandBrain?.brandDetails || {}),
            primaryColor: cleanAccent,
          },
        };
        settings.branding = {
          ...(settings.branding || {}),
          primaryColor: cleanAccent,
        };
      }

      if (cfg.publicSlug !== undefined) {
        const check = await checkBgosSlugAvailability({
          slug: cfg.publicSlug,
          excludeTenantId: user.tenantId,
          businessName: cfg.businessName || tenant.name,
          city: tenant.city || undefined,
        });

        if (!check.available) {
          return NextResponse.json(
            {
              error: check.reason || check.error || 'This short URL is already taken.',
              reason: check.reason || check.error,
              suggestions: check.suggestions,
            },
            { status: 409 }
          );
        }

        nextCfg.publicSlug = check.slug;
        const targetBizSlug = normalizeBgosSlug(cfg.businessName || tenant.name || '');
        nextCfg.customSlugLocked = Boolean(targetBizSlug && check.slug !== targetBizSlug);
        updateData.publicSlug = check.slug;
        updateData.slug = check.slug;
        const nextHostedUrl = `https://${check.slug}.bgos.site`;
        if (isFieserosHostedUrl(tenant.website)) {
          updateData.website = nextHostedUrl;
        }
        if (isFieserosHostedUrl(nextCfg.website)) {
          nextCfg.website = nextHostedUrl;
        }
      }

      if (cfg.loyaltyConfig) {
        nextCfg.loyaltyConfig = resolveBgosLoyaltyConfig({
          ...(settings.bookingPageConfig?.loyaltyConfig || {}),
          ...cfg.loyaltyConfig,
        });
      }

      if (cfg.pageVisibility) {
        nextCfg.pageVisibility = {
          ...(settings.bookingPageConfig?.pageVisibility || {}),
          ...cfg.pageVisibility,
        };
        if (cfg.pageVisibility.published !== undefined) {
          updateData.publicProfileEnabled = Boolean(cfg.pageVisibility.published);
        }
      }

      if (cfg.businessName !== undefined && cfg.businessName.trim()) {
        const cleanBizName = cfg.businessName.trim();
        nextCfg.businessName = cleanBizName;
        updateData.name = cleanBizName;
        settings.activeGbpTitle = cleanBizName;
      }
      if (cfg.phone !== undefined) updateData.phone = cfg.phone.trim() || null;
      if (cfg.whatsapp !== undefined) {
        const waNormalized = buildWhatsAppChatLink(cfg.whatsapp);
        updateData.whatsappPhone = cfg.whatsapp.trim() || null;
        if (waNormalized.phone) {
          settings.whatsappNumber = waNormalized.phone;
          settings.communicationPhone = waNormalized.phone;
        }
        if (waNormalized.whatsappUrl) {
          settings.whatsappChatLink = waNormalized.whatsappUrl;
          settings.googlePlaceActions = {
            ...(settings.googlePlaceActions || {}),
            whatsappUri: waNormalized.whatsappUrl,
          };
        }
      }
      if (cfg.email !== undefined) updateData.email = cfg.email.trim() || null;
      if (cfg.website !== undefined) updateData.website = cfg.website.trim() || null;
      if (cfg.address !== undefined) updateData.address = cfg.address.trim() || null;
      if (cfg.tagline !== undefined) updateData.tagline = cfg.tagline.trim() || null;
      if (cfg.seoDescription !== undefined) updateData.description = cfg.seoDescription.trim() || null;
      if (cfg.theme !== undefined) nextCfg.theme = normalizeBgosPageTheme(cfg.theme);
      if (cfg.wallpaper !== undefined) nextCfg.wallpaper = normalizeBgosPageWallpaper(cfg.wallpaper);
      if (cfg.buttonStyle !== undefined) nextCfg.buttonStyle = normalizeBgosButtonStyle(cfg.buttonStyle);
      if (cfg.customLinks !== undefined) nextCfg.customLinks = normalizeCustomLinks(cfg.customLinks);
      if (cfg.mediaEmbeds !== undefined) nextCfg.mediaEmbeds = normalizeMediaEmbeds(cfg.mediaEmbeds);
      if (cfg.paymentConfig !== undefined) {
        const commerceFallback = typeof (db as any).gptformCommerceConfig?.findFirst === 'function'
          ? await (db as any).gptformCommerceConfig.findFirst({ where: { tenantId: user.tenantId }, select: { upiId: true } }).catch(() => null)
          : null;
        nextCfg.paymentConfig = normalizePaymentConfig(
          cfg.paymentConfig,
          resolveTenantFallbackUpiId(settings, commerceFallback?.upiId ?? null),
        );
      }

      settings.bookingPageConfig = nextCfg;
    }

    if (input.data.socialProfiles) {
      const currentSocial = parseSocialProfiles(tenant.socialLinksJson, settings);
      const nextSocial: Record<string, string> = {};
      for (const key of ['facebook', 'instagram', 'linkedin', 'twitter', 'youtube', 'threads', 'spotify', 'pinterest'] as const) {
        const raw = input.data.socialProfiles[key] !== undefined
          ? input.data.socialProfiles[key]
          : currentSocial[key];
        const clean = normalizeSocialUrl(raw);
        if (clean) nextSocial[key] = clean;
      }
      settings.socialProfiles = nextSocial;
      updateData.socialLinksJson = JSON.stringify(nextSocial);
    }

    if (input.data.websiteTemplate !== undefined) {
      settings.businessWebsite = {
        ...(settings.businessWebsite || {}),
        template: input.data.websiteTemplate,
      };
    }
    if (input.data.intakeFormId !== undefined) {
      settings.intakeFormId = input.data.intakeFormId;
    }
    if (input.data.clearSeededDummyServices && Array.isArray(settings.seoServices)) {
      settings.seoServices = settings.seoServices.filter((s: any) => {
        if (!s || typeof s.name !== 'string') return true;
        const derivedSlug = normalizePublicSlugInput(s.name);
        return !isSeededDummyService({
          slug: derivedSlug,
          name: s.name,
          description: typeof s.description === 'string' ? s.description : '',
        });
      });
    }
    updateData.settingsJson = JSON.stringify(settings);
    if (input.data.country) {
      const normalizedCountry = input.data.country.trim().toUpperCase();
      updateData.country = normalizedCountry;
      updateData.currency = normalizedCountry === 'IN' ? 'INR' : 'USD';
    }

    const updated = await db.tenant.updateMany({ where: { id: user.tenantId, settingsJson: tenant.settingsJson }, data: updateData });
    if (!updated.count) return NextResponse.json({ error: 'Settings changed in another session. Refresh and retry.' }, { status: 409 });
    if (typeof updateData.slug === 'string' && updateData.slug && db.workspace?.updateMany) {
      await db.workspace
        .updateMany({ where: { tenantId: user.tenantId }, data: { slug: updateData.slug } })
        .catch(() => {});
    }
    if (cfg || input.data.socialProfiles || input.data.websiteTemplate !== undefined) {
      for (const s of [tenant.slug, tenant.publicSlug, settings.bookingPageConfig?.publicSlug, updateData.slug]) {
        if (typeof s === 'string' && s) {
          try { revalidatePublicBusiness(s); } catch {}
        }
      }
    }
    invalidateBootstrapCache(user.tenantId);

    if (typeof updateData.name === 'string' && updateData.name.trim()) {
      await syncWorkspaceBusinessIdentity({
        tenantId: user.tenantId,
        title: updateData.name,
        source: 'workspace_settings',
        syncSocialAccount: false,
      }).catch(() => {});
    }

    let removedDummyCount = 0;
    if (input.data.clearSeededDummyServices && db.service?.findMany && db.service?.deleteMany) {
      const rows = await db.service
        .findMany({
          where: { tenantId: user.tenantId },
          select: { id: true, slug: true, name: true, description: true, basePrice: true, duration: true },
        })
        .catch(() => []);
      const dummyIds = rows
        .filter((s) =>
          isSeededDummyService({
            slug: s.slug,
            name: s.name,
            description: s.description,
            basePrice: s.basePrice,
            duration: s.duration,
          }),
        )
        .map((s) => s.id);
      if (dummyIds.length > 0) {
        const res = await db.service.deleteMany({ where: { tenantId: user.tenantId, id: { in: dummyIds } } }).catch(() => ({ count: 0 }));
        removedDummyCount = res.count || 0;
      }
    }

    let importedGbpCount = 0;
    if (input.data.importGbpServices && db.service?.findMany && db.service?.create) {
      const gbpList: string[] = Array.isArray(settings.activeGbpServices)
        ? settings.activeGbpServices
            .map((s: unknown) => (typeof s === 'string' ? s.trim() : ''))
            .filter(Boolean)
        : [];
      if (gbpList.length > 0) {
        const existingRows = await db.service
          .findMany({
            where: { tenantId: user.tenantId },
            select: { name: true, slug: true },
          })
          .catch(() => []);
        const existingNames = new Set(existingRows.map((s) => s.name.trim().toLowerCase()));
        const existingSlugs = new Set(existingRows.map((s) => (s.slug || '').trim().toLowerCase()));

        for (const serviceName of gbpList) {
          if (existingNames.has(serviceName.toLowerCase())) continue;
          const baseSlug = normalizePublicSlugInput(serviceName) || 'service';
          let candidateSlug = baseSlug;
          let counter = 1;
          while (existingSlugs.has(candidateSlug)) {
            candidateSlug = `${baseSlug}-${counter}`;
            counter += 1;
          }
          existingNames.add(serviceName.toLowerCase());
          existingSlugs.add(candidateSlug);
          await db.service
            .create({
              data: {
                tenantId: user.tenantId,
                name: serviceName,
                slug: candidateSlug,
                description: `Professional ${serviceName} offered by ${settings.bookingPageConfig?.businessName || 'our team'}.`,
                basePrice: 0,
                duration: 60,
                isActive: true,
              },
            })
            .then(() => {
              importedGbpCount += 1;
            })
            .catch(() => {});
        }
      }
    }

    const { ensureAndSyncBusinessChatbot } = await import('@/lib/bgos-business-chatbot');
    await ensureAndSyncBusinessChatbot(user.tenantId, { triggerSource: 'workspace_update' }).catch(() => {});

    if (cfg && (cfg.onlineBookingEnabled === true || cfg.publicSlug !== undefined)) {
      const { syncGooglePlaceActionsForTenant } = await import('@/lib/gbp/place-actions-sync');
      await syncGooglePlaceActionsForTenant({
        tenantId: user.tenantId,
        includeAppointment: cfg.onlineBookingEnabled !== false,
        includeOrdering: false,
      }).catch(() => {});
    }

    return NextResponse.json({
      success: true,
      ...(input.data.clearSeededDummyServices ? { removedDummyCount } : {}),
      ...(input.data.importGbpServices ? { importedGbpCount } : {}),
    });
  } catch { return NextResponse.json({ error: 'Could not save workspace settings' }, { status: 503 }); }
}
