import { db } from '@/lib/db';
import { callAI } from '@/lib/ai-client';
import { sendWhatsAppMessage, type SendWhatsAppOptions } from '@/lib/whatsapp-send';
import { prepareGoogleAccount } from '@/lib/social/google-account-helper';
import { decryptToken } from '@/lib/social/crypto';
import { computeGbpAudit } from '@/lib/gbp/audit';
import { publishPost } from '@/lib/social/publisher';
import {
  fetchGoogleBusinessPlaceDetails,
  fetchGoogleBusinessReviews,
  listGoogleBusinessMedia,
  replyToGoogleBusinessReview,
  updateGoogleBusinessProfile,
} from '@/lib/social/adapters/googlebusiness';
import type { SocialAccountData } from '@/lib/social/types';
import {
  resolveConciergeAccountByPhone,
  resolveConciergeEntitlement,
} from './whatsapp-concierge-entitlement';
import {
  BGOS_CONCIERGE_CHANNEL,
  detectConciergeLanguage,
  loadOrCreateConciergeSession,
  saveConciergeSessionState,
  type BgosConciergeAuditSummary,
  type BgosConciergeBusinessCandidate,
  type BgosConciergeGbpLocationOption,
  type BgosConciergeLanguage,
  type BgosConciergeProfileSnapshot,
  type BgosConciergeSessionState,
} from './whatsapp-concierge-state';
import {
  buildConciergeUrls,
  fetchConciergePlaceSnapshot,
  runConciergeAuditAndSummary,
  slugifyBusinessName,
} from './whatsapp-concierge-audit';
import {
  applyBusinessBrandOverlay,
  buildMetaAiPromptAndUrl,
  resolveTenantBrandAssets,
  saveTenantBrandLogo,
} from './whatsapp-post-branding';
import { randomBytes } from 'crypto';

export interface BgosConciergeInboundInput {
  senderPhone: string;
  senderName?: string;
  textBody: string;
  mediaUrl?: string;
  interactiveId?: string;
  interactiveTitle?: string;
  messageId?: string;
  tenantId: string;
}

function isAffirmative(text: string, interactiveId?: string): boolean {
  if (interactiveId && interactiveId.endsWith('_yes')) return true;
  const lower = (text || '').trim().toLowerCase();
  return /^(yes|yeah|yep|yup|haan|han|ha|ji|ok|okay|sure|karo|kardo|kar do|shuru|start|update)\b/i.test(
    lower,
  );
}

function isDeclineOrLater(text: string, interactiveId?: string): boolean {
  if (interactiveId && interactiveId.endsWith('_no')) return true;
  const lower = (text || '').trim().toLowerCase();
  return /^(no|nahi|nope|later|baad mein|baad me|not now)\b/i.test(lower);
}

function isGreetingTrigger(text: string): boolean {
  const lower = (text || '').trim().toLowerCase();
  return (
    lower.includes('grow my business') ||
    lower.includes('grow business') ||
    /^(hi|hello|hey|namaste|namaskar|restart|reset|menu)\b/i.test(lower)
  );
}

function isStartButton(text: string, interactiveId?: string): boolean {
  if (
    interactiveId === 'concierge_start_hinglish' ||
    interactiveId === 'concierge_start_english' ||
    interactiveId === 'concierge_start_hindi'
  ) {
    return true;
  }
  const lower = (text || '').trim().toLowerCase();
  return /^(shuru karte hain|let'?s start|चलिए शुरू करें|start now|begin)\b/i.test(lower);
}

function langButton(lang: BgosConciergeLanguage, en: string, hi: string): string {
  return (lang === 'english' ? en : hi).slice(0, 20);
}

function buildShortConnectUrl(connectCode: string): string {
  const base = (process.env.BGOS_PUBLIC_URL || 'https://bgos.site').replace(/\/+$/, '');
  return `${base}/c/${connectCode}`;
}

async function logConciergeMessage(params: {
  tenantId: string;
  conversationDbId: string;
  direction: 'inbound' | 'outbound';
  content: string;
  externalId?: string | null;
  senderName?: string;
}): Promise<void> {
  try {
    // InboxMessage.conversationId references Conversation.conversationId (the @unique string),
    // NOT Conversation.id (the CUID primary key).
    const conv = await db.conversation
      .findUnique({
        where: { id: params.conversationDbId },
        select: { conversationId: true },
      })
      .catch(() => null);
    const targetConversationId = conv?.conversationId || params.conversationDbId;

    await db.inboxMessage.create({
      data: {
        tenantId: params.tenantId,
        conversationId: targetConversationId,
        channel: 'whatsapp',
        direction: params.direction,
        senderType: params.direction === 'outbound' ? 'bot' : 'customer',
        senderName:
          params.senderName ||
          (params.direction === 'outbound' ? 'BGOS Growth AI' : 'Prospect'),
        content: params.content,
        messageType: 'text',
        externalId: params.externalId || undefined,
        status: params.direction === 'outbound' ? 'sent' : 'delivered',
        isInternalNote: false,
        mentionsJson: '[]',
        reactionsJson: '[]',
        attachmentsJson: '[]',
        metadataJson: '{}',
      },
    });
  } catch (err) {
    console.warn('[WhatsApp Concierge] Failed to log InboxMessage:', err);
  }
}

async function sendAndLog(params: {
  tenantId: string;
  conversationDbId: string;
  to: string;
  options: Omit<SendWhatsAppOptions, 'tenantId' | 'to'>;
}): Promise<void> {
  const res = await sendWhatsAppMessage({
    tenantId: params.tenantId,
    to: params.to,
    ...params.options,
  });
  await logConciergeMessage({
    tenantId: params.tenantId,
    conversationDbId: params.conversationDbId,
    direction: 'outbound',
    content: params.options.message,
    externalId: res.messageId || null,
  });
}

function buildGreetingPayload(
  lang: BgosConciergeLanguage,
): Omit<SendWhatsAppOptions, 'tenantId' | 'to'> {
  const body =
    lang === 'english'
      ? `Hello Business Owner 👋\n\nWant up to 200% more calls from Google? BGOS gives you these 4 things instantly & completely FREE ⬇️\n\n1️⃣ Free SEO Audit\n2️⃣ Your Own Website (Forever Free)\n3️⃣ Free AI Reply to Google Reviews\n4️⃣ Google Review QR Code to get more reviews\n\n🚀 Built by BGOS AI — helping local businesses win more calls from Google Maps!\n\nShould we start?`
      : `Hello Business Owner 👋\n\nWant up to 200% more calls from Google? Hum aapko ye 4 cheezein instantly & completely FREE dete hain ⬇️\n\n1️⃣ Free SEO Audit\n2️⃣ Your Own Website (Forever Free)\n3️⃣ Free AI reply to Google reviews\n4️⃣ Google Review QR Code to increase reviews\n\n🚀 Built by BGOS AI — helping local businesses get more calls from Google Maps!\n\nShould we start?`;

  return {
    type: 'interactive',
    message: body,
    interactiveButtons: [
      { id: 'concierge_start_hinglish', title: 'Shuru karte hain' },
      { id: 'concierge_start_english', title: "Let's start" },
      { id: 'concierge_start_hindi', title: 'चलिए शुरू करें!' },
    ],
  };
}

function buildSelectBusinessCtaPayload(params: {
  name: string;
  lang: BgosConciergeLanguage;
  shortUrl: string;
}): Omit<SendWhatsAppOptions, 'tenantId' | 'to'> {
  const displayName = params.name || 'Business Owner';
  const msg =
    params.lang === 'english'
      ? `Hi ${displayName}! I'm here to help your business get more customers from Google.\n\nTo start, tap the button below to select and connect your Google Business Profile.\n\nOnce connected, I'll inspect your profile, send your *Rank Report Card*, and launch your *free subdomain website*!`
      : `Hi ${displayName}! Main aapke business ko zyada customers dilane mein madad karne ke liye yahaan hoon.\n\nShuru karne ke liye, neeche diye button se apna Google business select karein.\n\nIske baad main aapki profile dekh kar *Rank Report Card*, *free website* aur ranking behtar karne ke FREE fixes bhej dunga!`;

  return {
    type: 'cta_url',
    message: msg,
    interactiveFooter: 'BGOS • Official Google OAuth Sync',
    ctaUrl: {
      displayText: 'Select Business',
      url: params.shortUrl,
    },
  };
}

async function activateConciergeGbpLocation(
  tenantId: string,
  socialAccountId?: string | null,
): Promise<void> {
  if (!socialAccountId) return;
  try {
    const saModel = db.socialAccount as unknown as {
      updateMany?: (args: any) => Promise<any>;
      update?: (args: any) => Promise<any>;
    };
    if (typeof saModel.updateMany === 'function') {
      await saModel
        .updateMany({
          where: {
            tenantId,
            platform: 'googlebusiness',
            id: { not: socialAccountId },
          },
          data: { isActive: false },
        })
        .catch(() => {});
    }
    if (typeof saModel.update === 'function') {
      await saModel
        .update({
          where: { id: socialAccountId },
          data: { isActive: true },
        })
        .catch(() => {});
    }
  } catch {
    /* non-fatal */
  }
}

/**
 * Assign a clean unique subdomain slug on the user's connected BGOS Tenant
 * and ensure publicProfileEnabled + publicSlug + bookingPageConfig are active
 * so `https://<slug>.bgos.site` resolves immediately.
 */
async function assignSubdomainSlugToTenant(
  tenantId: string,
  businessName: string,
  locationMeta?: {
    locationId?: string;
    address?: string;
    city?: string;
    category?: string;
    phone?: string;
    website?: string;
    placeId?: string;
  },
): Promise<string> {
  const baseSlug = slugifyBusinessName(businessName);
  let chosen = baseSlug;

  try {
    const existingTenant = await db.tenant.findUnique({
      where: { id: tenantId },
      select: {
        slug: true,
        publicSlug: true,
        publicProfileEnabled: true,
        signupMode: true,
        settingsJson: true,
      },
    });

    for (let attempt = 0; attempt < 5; attempt++) {
      const conflict = await db.tenant.findFirst({
        where: {
          OR: [{ slug: chosen }, { publicSlug: chosen }],
          NOT: { id: tenantId },
        },
        select: { id: true },
      });
      if (!conflict) break;
      chosen = `${baseSlug}-${randomBytes(2).toString('hex')}`;
    }

    let settingsObj: Record<string, any> = {};
    if (existingTenant?.settingsJson) {
      try {
        const parsed = JSON.parse(existingTenant.settingsJson);
        if (parsed && typeof parsed === 'object') settingsObj = parsed;
      } catch {}
    }

    const prevBookingCfg =
      settingsObj.bookingPageConfig && typeof settingsObj.bookingPageConfig === 'object'
        ? settingsObj.bookingPageConfig
        : {};
    settingsObj.bookingPageConfig = {
      ...prevBookingCfg,
      businessName,
      publicSlug: chosen,
      website: locationMeta?.website || `https://${chosen}.bgos.site`,
      ...(locationMeta?.phone ? { phone: locationMeta.phone } : {}),
    };
    if (locationMeta?.locationId) settingsObj.activeGbpLocationId = locationMeta.locationId;
    settingsObj.activeGbpTitle = businessName;
    if (locationMeta?.address) settingsObj.activeGbpAddress = locationMeta.address;
    if (locationMeta?.city) settingsObj.activeGbpCity = locationMeta.city;
    if (locationMeta?.category) settingsObj.activeGbpCategory = locationMeta.category;
    if (locationMeta?.placeId) settingsObj.activeGbpPlaceId = locationMeta.placeId;
    if (locationMeta?.phone) settingsObj.activeGbpPhone = locationMeta.phone;
    if (locationMeta?.website) settingsObj.activeGbpWebsite = locationMeta.website;

    const needsUpdate =
      !existingTenant ||
      existingTenant.slug !== chosen ||
      existingTenant.publicSlug !== chosen ||
      existingTenant.publicProfileEnabled !== true ||
      existingTenant.signupMode !== 'bgos' ||
      Boolean(locationMeta?.locationId) ||
      Boolean(locationMeta?.phone) ||
      Boolean(locationMeta?.website);

    if (needsUpdate) {
      await db.tenant.update({
        where: { id: tenantId },
        data: {
          slug: chosen,
          publicSlug: chosen,
          name: businessName,
          publicProfileEnabled: true,
          signupMode: 'bgos',
          ...(locationMeta?.address ? { address: locationMeta.address } : {}),
          ...(locationMeta?.city ? { city: locationMeta.city } : {}),
          ...(locationMeta?.category ? { industry: locationMeta.category } : {}),
          ...(locationMeta?.phone ? { phone: locationMeta.phone } : {}),
          ...(locationMeta?.placeId ? { googlePlaceId: locationMeta.placeId } : {}),
          settingsJson: JSON.stringify(settingsObj),
        },
      });
    }
  } catch {
    // Keep baseSlug if DB update hits a race
  }

  return chosen;
}

function buildCandidateFromGbpDetails(params: {
  details: Awaited<ReturnType<typeof fetchGoogleBusinessPlaceDetails>> | null;
  fallbackName: string;
  fallbackId: string;
}): {
  candidate: BgosConciergeBusinessCandidate;
  hoursConfigured: boolean;
} {
  const { details, fallbackName, fallbackId } = params;
  const bizName = details?.title || fallbackName || 'Your Business';
  const city = details?.city || 'India';
  const legacyWebsite = (details as unknown as { websiteUri?: string } | null)?.websiteUri;
  const websiteUri = details?.website || legacyWebsite || undefined;
  const legacyRating = (details as unknown as { rating?: number } | null)?.rating;
  const legacyReviewCount = (details as unknown as { reviewCount?: number } | null)?.reviewCount;
  const legacyPhotoCount = (details as unknown as { photoCount?: number } | null)?.photoCount;

  return {
    candidate: {
      placeId: details?.placeId || fallbackId,
      name: bizName,
      address: details?.address || city,
      city,
      category: details?.category || 'Local Business',
      rating: typeof legacyRating === 'number' ? legacyRating : null,
      reviewCount: typeof legacyReviewCount === 'number' ? legacyReviewCount : 0,
      phone: details?.phone || undefined,
      websiteUri,
      photosCount: typeof legacyPhotoCount === 'number' ? legacyPhotoCount : 0,
    },
    hoursConfigured: Boolean(
      details?.regularHours &&
        Object.values(details.regularHours).some((entry) => entry && entry.open !== false),
    ),
  };
}

function rowToSocialAccountData(
  row: {
    id: string;
    accountId: string;
    accountName: string | null;
    accessToken: string | null;
    refreshToken: string | null;
    tokenExpiry: Date | null;
    metadata: string | null;
  },
  fallbackName = '',
): SocialAccountData {
  let metadata: Record<string, unknown> | undefined;
  if (row.metadata) {
    try {
      const parsed = JSON.parse(row.metadata);
      if (parsed && typeof parsed === 'object') {
        metadata = parsed as Record<string, unknown>;
      }
    } catch {
      /* ignore invalid metadata JSON */
    }
  }
  return {
    id: row.id,
    platform: 'googlebusiness',
    accountId: row.accountId,
    accountName: row.accountName || fallbackName,
    accessToken: row.accessToken ? decryptToken(row.accessToken) : '',
    refreshToken: row.refreshToken ? decryptToken(row.refreshToken) : undefined,
    tokenExpiry: row.tokenExpiry || undefined,
    metadata,
  };
}

function isPostCreateIntent(cleanText: string, interactiveId?: string): boolean {
  if (interactiveId === 'concierge_create_post' || interactiveId === 'concierge_publish_post_regen') {
    return true;
  }
  return (
    /(create|make|write|draft|generate|schedule|banao|likho).{0,25}\bposts?\b/i.test(cleanText) ||
    /\b(gbp|google|social)\s*post(\s+(create|banao|karo|now))?\b/i.test(cleanText) ||
    /\b(aaj ki post|kal ki post|new post|post today|post tomorrow|post for tomorrow)\b/i.test(
      cleanText,
    )
  );
}

function extractPostScheduleOption(
  cleanText: string,
  lang: BgosConciergeLanguage,
): { scheduledAt?: string; scheduleLabel?: string } {
  if (!/\b(tomorrow|kal|next day|agla din)\b/i.test(cleanText)) {
    return {};
  }
  // Schedule for tomorrow 10:00 AM IST (+05:30)
  const now = new Date();
  const istNow = new Date(now.getTime() + 5.5 * 60 * 60 * 1000);
  const tomorrowUtc = new Date(
    Date.UTC(istNow.getUTCFullYear(), istNow.getUTCMonth(), istNow.getUTCDate() + 1, 4, 30, 0),
  );
  return {
    scheduledAt: tomorrowUtc.toISOString(),
    scheduleLabel: lang === 'english' ? 'Tomorrow 10:00 AM' : 'Kal Subah 10:00 AM',
  };
}

/**
 * Generate a direct Razorpay payment link (for India) or fallback pricing URL
 * so the user can subscribe directly from WhatsApp.
 */
async function createConciergeCheckoutUrl(params: {
  tenantId: string;
  businessName?: string;
  fallbackUrl: string;
}): Promise<string> {
  const rzpKey = process.env.RAZORPAY_KEY_ID || '';
  const rzpSecret = process.env.RAZORPAY_KEY_SECRET || '';
  if (!rzpKey || !rzpSecret) {
    return params.fallbackUrl;
  }

  try {
    const auth = Buffer.from(`${rzpKey}:${rzpSecret}`).toString('base64');
    const base = (process.env.BGOS_PUBLIC_URL || 'https://bgos.site').replace(/\/+$/, '');
    const res = await fetch('https://api.razorpay.com/v1/payment_links', {
      method: 'POST',
      headers: {
        Authorization: `Basic ${auth}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        amount: 49900, // ₹499 Starter Monthly
        currency: 'INR',
        description: `BGOS Growth AI Plan${params.businessName ? ` — ${params.businessName}` : ''}`,
        notes: {
          tenantId: params.tenantId,
          product: 'bgos',
          plan: 'starter',
          source: 'whatsapp_concierge',
        },
        callback_url: `${base}/checkout/razorpay?plan=starter&billingCycle=monthly&status=success`,
        callback_method: 'get',
      }),
      signal: AbortSignal.timeout(8000),
    });
    if (res.ok) {
      const data = (await res.json().catch(() => ({}))) as { short_url?: string };
      if (data?.short_url) return data.short_url;
    }
  } catch {
    // Fallback to pricing page
  }

  return params.fallbackUrl;
}

async function deliverPostGbpAuditAndWebsite(params: {
  tenantId: string;
  conversationDbId: string;
  senderPhone: string;
  firstName: string;
  candidate: BgosConciergeBusinessCandidate;
  userTenantId: string;
  gbpAccount: SocialAccountData | null;
  state: BgosConciergeSessionState;
}): Promise<BgosConciergeSessionState> {
  const {
    tenantId,
    conversationDbId,
    senderPhone,
    firstName,
    candidate,
    userTenantId,
    gbpAccount,
    state,
  } = params;
  const lang = state.language;

  const ackMsg =
    lang === 'english'
      ? `Awesome, ${firstName}! Selected *${candidate.name}*.\n\nAnalyzing your live Google Business Profile and preparing your Rank Report & free subdomain website...`
      : `Zaroor, ${firstName} ji! *${candidate.name}* ki details mil gayi hain.\n\nAapki Google profile analyze ho rahi hai — bas kuch seconds mein aapki live Rank Report aur free subdomain website ready ho jayegi...`;

  await sendAndLog({
    tenantId,
    conversationDbId,
    to: senderPhone,
    options: { type: 'text', message: ackMsg },
  });

  // Ensure chosen location is active before computeGbpAudit / reviews run
  if (gbpAccount?.id) {
    await activateConciergeGbpLocation(userTenantId, gbpAccount.id);
  }

  // Phase 1: Pull live Reviews, Media, Places enrichment, and local Rank Audit in parallel
  const [liveReviews, liveMedia, placesSnap, placesAudit] = await Promise.all([
    gbpAccount ? fetchGoogleBusinessReviews(gbpAccount).catch(() => null) : Promise.resolve(null),
    gbpAccount && typeof listGoogleBusinessMedia === 'function'
      ? listGoogleBusinessMedia(gbpAccount, { pageSize: 10 }).catch(() => null)
      : Promise.resolve(null),
    typeof fetchConciergePlaceSnapshot === 'function'
      ? fetchConciergePlaceSnapshot({
          placeId: candidate.placeId,
          businessName: candidate.name,
          city: candidate.city,
        }).catch(() => null)
      : Promise.resolve(null),
    runConciergeAuditAndSummary(candidate),
  ]);

  const gbpLogoItem = (liveMedia?.mediaItems || []).find((m) => {
    const cat = String(m.category || '').toUpperCase();
    return cat === 'LOGO' || cat === 'PROFILE';
  });
  const samplePhotoUrls = (liveMedia?.mediaItems || [])
    .map((m) => m.googleUrl || m.thumbnailUrl || '')
    .filter((u) => Boolean(u))
    .slice(0, 5);

  const enrichedCandidate: BgosConciergeBusinessCandidate = {
    ...candidate,
    phone: candidate.phone || placesSnap?.phone || undefined,
    websiteUri: candidate.websiteUri || placesSnap?.websiteUri || undefined,
    photosCount: Math.max(
      candidate.photosCount || 0,
      liveMedia?.mediaItems?.length || 0,
      placesSnap?.photosCount || 0,
    ),
  };

  // Phase 2: Persist real GBP profile details onto Tenant BEFORE computeGbpAudit runs
  const assignedSlug = await assignSubdomainSlugToTenant(userTenantId, enrichedCandidate.name, {
    locationId: gbpAccount?.accountId,
    address: enrichedCandidate.address,
    city: enrichedCandidate.city,
    category: enrichedCandidate.category,
    phone: enrichedCandidate.phone,
    website: enrichedCandidate.websiteUri,
    placeId: enrichedCandidate.placeId,
  });

  const realAudit = await computeGbpAudit(userTenantId).catch(() => null);

  const realRating =
    typeof liveReviews?.averageRating === 'number' && liveReviews.averageRating > 0
      ? liveReviews.averageRating
      : enrichedCandidate.rating ?? placesSnap?.rating ?? placesAudit.rating;
  const realReviews =
    typeof liveReviews?.totalReviewCount === 'number' && liveReviews.totalReviewCount > 0
      ? liveReviews.totalReviewCount
      : Math.max(
          enrichedCandidate.reviewCount || 0,
          placesSnap?.reviewCount || 0,
          placesAudit.reviewCount || 0,
        );

  let replyPct = placesAudit.replyPct ?? 0;
  if (liveReviews?.reviews?.length) {
    const replied = liveReviews.reviews.filter((r: any) =>
      Boolean(r.reply?.comment || r.reviewReply?.comment),
    ).length;
    replyPct = Math.round((replied / liveReviews.reviews.length) * 100);
  }

  const completenessPct =
    typeof realAudit?.score === 'number' && realAudit.score > 0
      ? realAudit.score
      : placesAudit.completenessPct;
  const seoScore = Math.max(
    12,
    Math.min(
      95,
      Math.round(
        completenessPct * 0.7 + (placesAudit.missingKeywords.length === 0 ? 25 : 5),
      ),
    ),
  );

  // Build honest missing gaps: never falsely flag fields already confirmed by GBP/Places
  const hoursConfigured = Boolean(placesSnap?.hasHours);
  const auditChecks = Array.isArray(realAudit?.checks)
    ? realAudit.checks
        .filter((c) => !c.passed)
        .map((c) => ({ id: c.id || '', title: c.label }))
    : Array.isArray((realAudit as any)?.findings)
      ? ((realAudit as any).findings as Array<{ id?: string; title: string; status?: string }>)
          .filter((f) => f.status === 'critical' || f.status === 'warning')
          .map((f) => ({ id: f.id || '', title: f.title }))
      : [];

  let realMissingGaps: string[] = [];
  if (auditChecks.length) {
    realMissingGaps = auditChecks
      .filter((f) => {
        const t = `${f.title} ${f.id}`.toLowerCase();
        if (enrichedCandidate.phone && /phone|contact|number/.test(t)) return false;
        if (enrichedCandidate.websiteUri && /website|url|domain/.test(t)) return false;
        if ((enrichedCandidate.photosCount || 0) > 0 && /photo|media|image|logo/.test(t)) return false;
        if ((realReviews || 0) > 0 && /review|rating/.test(t)) return false;
        if (hoursConfigured && /hour|timing|schedule/.test(t)) return false;
        return true;
      })
      .slice(0, 4)
      .map((f) => f.title);
  } else {
    if (!enrichedCandidate.phone) realMissingGaps.push('Phone number');
    if (!enrichedCandidate.websiteUri) realMissingGaps.push('Website link');
    if (!enrichedCandidate.photosCount) realMissingGaps.push('Photos & Logo');
    if (!realReviews) realMissingGaps.push('Customer reviews');
    if (placesAudit.missingKeywords.length) realMissingGaps.push('Local keywords');
  }

  const gbpSnapshot: BgosConciergeProfileSnapshot = {
    phone: enrichedCandidate.phone,
    website: enrichedCandidate.websiteUri,
    photosCount: enrichedCandidate.photosCount || 0,
    mediaUrls: samplePhotoUrls,
    rating: realRating,
    reviewCount: realReviews,
    unrepliedReviewCount: liveReviews?.reviews
      ? liveReviews.reviews.filter((r: any) => !r.reply?.comment && !r.reviewReply?.comment).length
      : 0,
    hoursConfigured,
    logoUrl: gbpLogoItem?.googleUrl || gbpLogoItem?.thumbnailUrl || undefined,
    address: enrichedCandidate.address,
    city: enrichedCandidate.city,
    category: enrichedCandidate.category,
    fetchedAt: new Date().toISOString(),
  };

  const auditSummary: BgosConciergeAuditSummary = {
    rank: placesAudit.rank,
    completenessPct,
    seoScore,
    replyPct,
    rating: realRating,
    reviewCount: realReviews,
    missingGaps: realMissingGaps,
    missingKeywords: placesAudit.missingKeywords,
    topCompetitors: placesAudit.topCompetitors,
  };

  const urls = buildConciergeUrls({
    businessName: enrichedCandidate.name,
    city: enrichedCandidate.city,
    senderPhone,
    slugOverride: assignedSlug,
    address: enrichedCandidate.address,
    rank: auditSummary.rank,
    completion: auditSummary.completenessPct,
    seoScore: auditSummary.seoScore,
    replyPct: auditSummary.replyPct,
    rating: auditSummary.rating,
    reviews: auditSummary.reviewCount,
    missingCount: auditSummary.missingGaps.length,
  });

  // 1. Send Visual Rank Report Card PNG
  await sendWhatsAppMessage({
    tenantId,
    to: senderPhone,
    type: 'image',
    mediaUrl: urls.rankCardUrl,
    message: "Here's your personalized Rank Report",
  }).catch(() => null);

  const gapsBullet =
    auditSummary.missingGaps.length > 0
      ? auditSummary.missingGaps.join(', ')
      : lang === 'english'
        ? 'All core fields look great! Focus on weekly posts & keywords'
        : 'Sabhi core details set hain! Ab weekly posts aur keywords par focus karein';

  const loginHint =
    lang === 'english'
      ? `\n📱 *BGOS App & Dashboard Login:* Sign in anytime using your WhatsApp mobile number (OTP) — your profile & website are saved.`
      : `\n📱 *BGOS App & Dashboard Login:* Aap kabhi bhi apne is WhatsApp mobile number (OTP) se login kar sakte hain — aapka profile aur website auto-saved hain.`;

  // 2. Send Text Rank Summary + Live Subdomain Website + 1-Tap Attach Offer
  const summaryMsg =
    lang === 'english'
      ? `${firstName}, your report & free website are ready! 🥳\n\n• *Google Search Rank:* #${auditSummary.rank}\n• *Profile Completion:* ${auditSummary.completenessPct}%\n• *Reviews:* ${auditSummary.rating ? `${auditSummary.rating.toFixed(1)}/5 (${auditSummary.reviewCount})` : `${auditSummary.reviewCount} reviews`}\n• *Missing gaps:* ${gapsBullet}\n\n🌐 *Your Free Website:* ${urls.websiteUrl}${loginHint}\n\nShould I attach this website directly to your Google Business Profile?`
      : `${firstName} ji, aapki report aur free website ready hai! 🥳\n\n• *Google Search Rank:* #${auditSummary.rank}\n• *Profile Completion:* ${auditSummary.completenessPct}%\n• *Reviews:* ${auditSummary.rating ? `${auditSummary.rating.toFixed(1)}/5 (${auditSummary.reviewCount})` : `${auditSummary.reviewCount} reviews`}\n• *Missing gaps:* ${gapsBullet}\n\n🌐 *Aapki Free Website:* ${urls.websiteUrl}${loginHint}\n\nKya main ise aapke Google profile par attach kar doon? Isse customers direct aap tak pahunch payenge.`;

  await sendAndLog({
    tenantId,
    conversationDbId,
    to: senderPhone,
    options: {
      type: 'interactive',
      message: summaryMsg,
      interactiveButtons: [
        { id: 'concierge_attach_yes', title: langButton(lang, 'Yes, Attach Now', 'Yes, Attach Karo') },
        { id: 'concierge_attach_no', title: langButton(lang, 'Later', 'Baad mein') },
      ],
    },
  });

  return {
    ...state,
    stage: 'gbp_attach_offer',
    businessName: enrichedCandidate.name,
    city: enrichedCandidate.city,
    placeId: enrichedCandidate.placeId,
    gbpConnected: true,
    gbpTenantId: userTenantId,
    selectedSocialAccountId: gbpAccount?.id || state.selectedSocialAccountId,
    gbpLocations: state.gbpLocations,
    gbpSnapshot,
    websiteSlug: urls.websiteSlug,
    websiteUrl: urls.websiteUrl,
    reportUrl: urls.reportUrl,
    planUrl: urls.planUrl,
    auditSummary,
    dripStep: 0,
    lastOutboundAt: new Date().toISOString(),
  };
}

async function handleFreeFormAiReply(params: {
  textBody: string;
  firstName: string;
  state: BgosConciergeSessionState;
}): Promise<{ text: string; checkoutUrl?: string }> {
  const { textBody, firstName, state } = params;
  const biz = state.businessName || 'your business';
  const fallbackPlanUrl = state.planUrl || 'https://bgos.site/pricing';
  const isPricingQuery =
    /(subscrib|subscription|plan|price|pricing|cost|free|payment|pay|activate|kharid|lena)/i.test(
      textBody,
    );

  if (isPricingQuery) {
    const checkoutUrl = state.gbpTenantId
      ? await createConciergeCheckoutUrl({
          tenantId: state.gbpTenantId,
          businessName: state.businessName,
          fallbackUrl: fallbackPlanUrl,
        })
      : fallbackPlanUrl;

    const text =
      state.language === 'english'
        ? `${firstName}, this WhatsApp assistant, SEO audit, and your subdomain website are completely FREE!\n\nFor full Google Profile auto-optimization, missing keyword injection, and 24/7 AI review replies, activate your BGOS Growth Plan (starting ₹499/mo) directly using the button below:`
        : `${firstName} ji, ye WhatsApp agent aur aapki website bilkul FREE hai! Lekin highest growth aur auto-optimization (missing keywords, AI review replies, weekly posts) ke liye aap platform subscribe kar sakte hain.\n\nNeeche diye button se aap direct payment karke plan activate kar sakte hain:`;
    return { text, checkoutUrl };
  }

  const snap = state.gbpSnapshot;
  const gaps = state.auditSummary?.missingGaps?.length
    ? state.auditSummary.missingGaps.join(', ')
    : 'none (all core profile fields are verified)';
  const verifiedFacts = [
    `Business: ${biz}`,
    state.websiteUrl || snap?.website
      ? `Website: Already connected (${state.websiteUrl || snap?.website}) — DO NOT ask for website.`
      : 'Website: Not linked yet.',
    snap?.phone
      ? `Phone Number: Already verified (${snap.phone}) — DO NOT ask for phone number.`
      : 'Phone Number: Missing.',
    snap && (snap.photosCount || 0) > 0
      ? `Photos & Logo: Already ${snap.photosCount} uploaded — DO NOT say photos are missing.`
      : 'Photos & Logo: 0 photos uploaded.',
    `Reviews: ${state.auditSummary?.rating || snap?.rating || 0}/5 (${state.auditSummary?.reviewCount ?? snap?.reviewCount ?? 0} reviews)`,
    `GBP Connected: ${state.gbpConnected ? 'Yes (Live)' : 'No'}`,
  ].join(' | ');

  const langInstruction =
    state.language === 'english'
      ? 'Reply in warm, concise English.'
      : 'Reply in warm, polite Hinglish (Romanized Hindi + English, using "ji").';

  try {
    const res = await callAI({
      messages: [
        {
          role: 'system',
          content: `You are BGOS Growth AI on WhatsApp helping business owner ${firstName} (${biz}). ${langInstruction} Be polite, helpful, and concise (under 75 words). Never scold or sound confused. VERIFIED PROFILE FACTS: ${verifiedFacts}. CRITICAL RULE: NEVER ask the user for any detail marked "Already connected/verified/uploaded" above — we already have it. Actual remaining gaps: ${gaps}. Key facts: This WhatsApp assistant, SEO audit, and subdomain website are FREE; full auto-optimization starts at ₹499/mo at ${fallbackPlanUrl}. Guide with actionable next steps (create post, reply to reviews, or attach website).`,
        },
        { role: 'user', content: textBody },
      ],
      maxTokens: 200,
      temperature: 0.35,
    });
    if (res?.content?.trim()) {
      return { text: res.content.trim() };
    }
  } catch {
    // Fallback below
  }

  return {
    text:
      state.language === 'english'
        ? `${firstName}, this WhatsApp assistant and your free subdomain website are completely free! Check plans & start here: ${fallbackPlanUrl}`
        : `${firstName} ji, ye WhatsApp agent aur aapki free website bilkul free hai! Plans dekhne aur activate karne ke liye yahan tap karein: ${fallbackPlanUrl}`,
  };
}

async function sendEntitlementUpsell(params: {
  tenantId: string;
  conversationDbId: string;
  senderPhone: string;
  firstName: string;
  userTenantId?: string | null;
  state: BgosConciergeSessionState;
}): Promise<void> {
  const { tenantId, conversationDbId, senderPhone, firstName, userTenantId, state } = params;
  const fallbackUrl = state.planUrl || 'https://bgos.site/pricing';
  const checkoutUrl = userTenantId
    ? await createConciergeCheckoutUrl({
        tenantId: userTenantId,
        businessName: state.businessName,
        fallbackUrl,
      })
    : fallbackUrl;

  const msg =
    state.language === 'english'
      ? `${firstName}, multi-channel posting, AI review replies, and daily WhatsApp growth alerts are included in our *7-Day Free Pro Trial* & paid plans.\n\nTap below to activate in 30 seconds:`
      : `${firstName} ji, multi-channel post publishing, AI review replies aur daily WhatsApp growth alerts *7-Day Free Pro Trial* aur paid plans mein included hain.\n\n30 seconds mein activate karne ke liye neeche button par tap karein:`;

  await sendAndLog({
    tenantId,
    conversationDbId,
    to: senderPhone,
    options: {
      type: 'cta_url',
      message: msg,
      interactiveFooter: '7-Day Free Trial • Cancel Anytime',
      ctaUrl: { displayText: 'Start 7-Day Trial', url: checkoutUrl },
    },
  });
}

async function handleCreatePostCommand(params: {
  tenantId: string;
  conversationDbId: string;
  senderPhone: string;
  firstName: string;
  userTenantId: string;
  topicOrCaption: string;
  mediaUrl?: string;
  state: BgosConciergeSessionState;
}): Promise<BgosConciergeSessionState> {
  const {
    tenantId,
    conversationDbId,
    senderPhone,
    firstName,
    userTenantId,
    topicOrCaption,
    mediaUrl,
    state,
  } = params;

  const accounts = await db.socialAccount
    .findMany({
      where: { tenantId: userTenantId, isActive: true },
      select: { id: true, platform: true, accountName: true },
      take: 10,
    })
    .catch(() => []);

  if (!accounts.length) {
    const connectCode = state.connectCode || randomBytes(4).toString('hex');
    const msg =
      state.language === 'english'
        ? `${firstName}, please connect your Google Business Profile first so I can publish posts to your channels:`
        : `${firstName} ji, post publish karne ke liye pehle apna Google Business Profile connect karein:`;
    await sendAndLog({
      tenantId,
      conversationDbId,
      to: senderPhone,
      options: {
        type: 'cta_url',
        message: msg,
        ctaUrl: { displayText: 'Select Business', url: buildShortConnectUrl(connectCode) },
      },
    });
    return { ...state, connectCode, stage: 'awaiting_gbp_connect' };
  }

  // Resolve rich connected GBP & Tenant business context so captions NEVER guess wrong industries
  const tenantInfo = await (db.tenant as any)
    ?.findUnique?.({
      where: { id: userTenantId },
      select: {
        name: true,
        industry: true,
        description: true,
        address: true,
        city: true,
        phone: true,
        settingsJson: true,
      },
    })
    ?.catch(() => null);

  let activeGbpTitle = '';
  let activeGbpCategory = '';
  let activeGbpAddress = '';
  let activeGbpCity = '';
  let activeGbpWebsite = '';
  if (tenantInfo?.settingsJson) {
    try {
      const s = JSON.parse(tenantInfo.settingsJson);
      activeGbpTitle = s?.activeGbpTitle || '';
      activeGbpCategory = s?.activeGbpCategory || '';
      activeGbpAddress = s?.activeGbpAddress || '';
      activeGbpCity = s?.activeGbpCity || '';
      activeGbpWebsite = s?.activeGbpWebsite || '';
    } catch {}
  }

  let publicBizDesc = '';
  let publicServices: string[] = [];
  let publicCategory = '';
  try {
    const { getBgosPublicBusinessProfileUncached } = await import('@/lib/bgos-public-business');
    const pubProfile = await getBgosPublicBusinessProfileUncached(userTenantId).catch(() => null);
    if (pubProfile) {
      publicCategory = pubProfile.category || '';
      publicBizDesc = (pubProfile.description || '').slice(0, 220);
      publicServices = (pubProfile.services || [])
        .slice(0, 6)
        .map((svc) => svc.name)
        .filter(Boolean);
    }
  } catch {}

  let liveGbpCategory = state.gbpSnapshot?.category || activeGbpCategory || publicCategory || tenantInfo?.industry || '';
  let liveGbpTitle = state.businessName || activeGbpTitle || '';
  if (!liveGbpCategory || /^local business$/i.test(liveGbpCategory)) {
    try {
      const gbpAcct = await prepareGoogleAccount(userTenantId).catch(() => null);
      const liveDetails = gbpAcct
        ? await fetchGoogleBusinessPlaceDetails(gbpAcct).catch(() => null)
        : null;
      if (liveDetails?.category) liveGbpCategory = liveDetails.category;
      if (liveDetails?.title && !liveGbpTitle) liveGbpTitle = liveDetails.title;
    } catch {}
  }

  const biz = liveGbpTitle || accounts[0].accountName || tenantInfo?.name || 'Our Business';
  const category =
    liveGbpCategory && !/^local business$/i.test(liveGbpCategory) ? liveGbpCategory : '';
  const city = state.city || activeGbpCity || tenantInfo?.city || '';
  const websiteRef = state.websiteUrl || state.gbpSnapshot?.website || activeGbpWebsite || '';
  const bizDesc = publicBizDesc || (tenantInfo?.description ? String(tenantInfo.description).slice(0, 220) : '');

  const schedule = extractPostScheduleOption(topicOrCaption, state.language);
  const effectiveScheduleAt = schedule.scheduledAt || state.pendingPost?.scheduledAt;
  const effectiveScheduleLabel = schedule.scheduleLabel || state.pendingPost?.scheduleLabel;
  const gbpFallbackPhoto = state.gbpSnapshot?.mediaUrls?.[0];
  const resolvedMediaUrls = mediaUrl
    ? [mediaUrl]
    : state.pendingPost?.mediaUrls?.length
      ? state.pendingPost.mediaUrls
      : gbpFallbackPhoto
        ? [gbpFallbackPhoto]
        : [];

  const profileLines = [
    `Business Name: ${biz}`,
    category ? `Exact Industry / Category: ${category}` : '',
    city ? `City / Location: ${city}` : '',
    activeGbpAddress || tenantInfo?.address ? `Address: ${activeGbpAddress || tenantInfo?.address}` : '',
    bizDesc ? `About: ${bizDesc}` : '',
    publicServices.length > 0 ? `Core Services / Offerings: ${publicServices.join(', ')}` : '',
    websiteRef ? `Website: ${websiteRef}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  let draftCaption = '';
  try {
    const aiRes = await callAI({
      messages: [
        {
          role: 'system',
          content:
            `Write a short, engaging social media post (max 65 words + 3 relevant hashtags) specifically for the connected Google Business Profile below:\n` +
            `${profileLines}\n` +
            `${effectiveScheduleLabel ? `Schedule target: ${effectiveScheduleLabel}\n` : ''}` +
            `Topic/Request: ${topicOrCaption || 'daily customer offer & quality service'}\n` +
            `CRITICAL ACCURACY RULES:\n` +
            `1. Write STRICTLY about this business's exact industry, category, and services above.\n` +
            `2. NEVER guess or invent unrelated industries (e.g. NEVER write about bakery, coffee, food, or restaurants unless the category/services actually are food/hospitality).\n` +
            `3. If the category is general or software/IT/services, focus on authentic professionalism, reliability, and customer benefits.\n` +
            `Output ONLY the post caption.`,
        },
        { role: 'user', content: topicOrCaption || `Create today's post for ${biz}` },
      ],
      maxTokens: 160,
      temperature: 0.45,
    });
    draftCaption = aiRes?.content?.trim() || '';
  } catch {
    draftCaption = '';
  }

  if (!draftCaption) {
    draftCaption = `Visit ${biz}${category ? ` (${category})` : ''}${city ? ` in ${city}` : ''} for trusted quality and expert service!${publicServices[0] ? ` Featured: ${publicServices[0]}.` : ''} Book or contact us today. #${slugifyBusinessName(biz).replace(/-/g, '')} #LocalBusiness`;
  }

  const targets = accounts.map((a) => ({
    platform: a.platform,
    socialAccountId: a.id,
    accountName: a.accountName || a.platform,
  }));
  const channelLabels = Array.from(new Set(targets.map((t) => t.platform))).join(', ');

  const photoHint = mediaUrl
    ? state.language === 'english'
      ? '🖼️ *Photo:* Your image is attached.'
      : '🖼️ *Photo:* Aapki image attach ho gayi hai.'
    : resolvedMediaUrls.length > 0
      ? state.language === 'english'
        ? '🖼️ *Photo:* Auto-picked from your Google profile *(reply with a photo anytime to replace it)*.'
        : '🖼️ *Photo:* Google profile ki photo add ki hai *(chahein to apni photo bhej kar replace kar sakte hain)*.'
      : state.language === 'english'
        ? '📸 *Photo Tip:* Send/attach an image right here if you want a photo included, or tap below to confirm!'
        : '📸 *Photo Tip:* Agar photo lagani ho to abhi WhatsApp par bhej dein, warna neeche button se confirm karein!';

  const whenLine = effectiveScheduleLabel
    ? `\n⏰ *Schedule:* ${effectiveScheduleLabel}`
    : '';
  const bizLine = `🏢 *Business:* ${biz}${category ? ` (${category})` : ''}`;

  const previewMsg =
    state.language === 'english'
      ? `✨ *Post Draft Ready*\n${bizLine}\n\n${draftCaption}\n\n📣 *Channels:* ${channelLabels}${whenLine}\n${photoHint}\n\n_${effectiveScheduleLabel ? 'Tap below to Schedule, Add/Create an Image, or Regenerate' : 'Tap below to Publish, Add/Create an Image, or Regenerate'} (reply "cancel" anytime)_`
      : `✨ *Post Draft Ready hai*\n${bizLine}\n\n${draftCaption}\n\n📣 *Channels:* ${channelLabels}${whenLine}\n${photoHint}\n\n_${effectiveScheduleLabel ? 'Neeche se Schedule karein, Photo/Meta AI Image lagayein, ya Naya Likhein' : 'Neeche se Publish karein, Photo/Meta AI Image lagayein, ya Naya Likhein'} (cancel ke liye "cancel" likhein)_`;

  await sendAndLog({
    tenantId,
    conversationDbId,
    to: senderPhone,
    options: {
      type: 'interactive',
      message: previewMsg,
      interactiveButtons: [
        {
          id: 'concierge_publish_post_yes',
          title: effectiveScheduleLabel
            ? langButton(state.language, 'Schedule Post', 'Schedule Karo')
            : langButton(state.language, 'Publish Now', 'Publish Karo'),
        },
        {
          id: 'concierge_post_add_image',
          title: langButton(state.language, 'Add / AI Image', 'Photo / AI Image'),
        },
        {
          id: 'concierge_publish_post_regen',
          title: langButton(state.language, 'Regenerate', 'Naya Likho'),
        },
      ],
    },
  });

  return {
    ...state,
    stage: 'post_preview',
    pendingPost: {
      caption: draftCaption,
      mediaUrls: resolvedMediaUrls,
      originalMediaUrl: mediaUrl || resolvedMediaUrls[0],
      targets,
      scheduledAt: effectiveScheduleAt,
      scheduleLabel: effectiveScheduleLabel,
      topic: topicOrCaption,
    },
    lastOutboundAt: new Date().toISOString(),
  };
}

async function getConciergeUnrepliedReviewsCount(userTenantId?: string | null): Promise<number> {
  if (!userTenantId) return 0;
  try {
    const gbpAccount = await prepareGoogleAccount(userTenantId).catch(() => null);
    if (!gbpAccount) return 0;
    const reviewsRes = await fetchGoogleBusinessReviews(gbpAccount).catch(() => null);
    if (!reviewsRes?.reviews?.length) return 0;
    return reviewsRes.reviews.filter(
      (r: any) => !r.reply?.comment && !r.reviewReply?.comment,
    ).length;
  } catch {
    return 0;
  }
}

async function handleReplyReviewsCommand(params: {
  tenantId: string;
  conversationDbId: string;
  senderPhone: string;
  firstName: string;
  userTenantId: string;
  state: BgosConciergeSessionState;
}): Promise<BgosConciergeSessionState> {
  const { tenantId, conversationDbId, senderPhone, firstName, userTenantId, state } = params;
  const gbpAccount = await prepareGoogleAccount(userTenantId).catch(() => null);
  const reviewsRes = gbpAccount
    ? await fetchGoogleBusinessReviews(gbpAccount).catch(() => null)
    : null;

  const unreplied = (reviewsRes?.reviews || []).filter(
    (r: any) => !r.reply?.comment && !r.reviewReply?.comment,
  );
  if (!unreplied.length) {
    const cleanMsg =
      state.language === 'english'
        ? `Great job, ${firstName}! You have 0 unreplied Google reviews right now. 🎉`
        : `Badhai ho ${firstName} ji! Aapke sabhi Google reviews par reply ho chuka hai (0 pending). 🎉`;
    await sendAndLog({
      tenantId,
      conversationDbId,
      to: senderPhone,
      options: { type: 'text', message: cleanMsg },
    });
    return {
      ...state,
      gbpSnapshot: { ...(state.gbpSnapshot || {}), unrepliedReviewCount: 0 },
      lastOutboundAt: new Date().toISOString(),
    };
  }

  const targetReview = unreplied[0] as any;
  const reviewerName =
    targetReview.authorName || targetReview.reviewer?.displayName || 'Customer';
  const ratingMap: Record<string, number> = { ONE: 1, TWO: 2, THREE: 3, FOUR: 4, FIVE: 5 };
  const starRating =
    typeof targetReview.rating === 'number' && targetReview.rating > 0
      ? targetReview.rating
      : ratingMap[String(targetReview.starRating || 'FIVE').toUpperCase()] || 5;
  const comment = targetReview.comment || `${starRating}-star rating`;

  let suggestedReply = '';
  try {
    const aiRes = await callAI({
      messages: [
        {
          role: 'system',
          content: `Write a polite, warm Google review reply (max 45 words) from "${state.businessName || 'our business'}" to ${reviewerName} who left a ${starRating}-star review: "${comment}". Output ONLY the reply.`,
        },
        { role: 'user', content: 'Draft review reply' },
      ],
      maxTokens: 120,
      temperature: 0.4,
    });
    suggestedReply = aiRes?.content?.trim() || '';
  } catch {
    suggestedReply = '';
  }

  if (!suggestedReply) {
    suggestedReply = `Thank you so much ${reviewerName} for your ${starRating}-star review! We truly appreciate your support and look forward to serving you again.`;
  }

  const msg =
    state.language === 'english'
      ? `⭐ *Unreplied Review (${unreplied.length} pending)*\nFrom: *${reviewerName}* (${starRating}/5)\n"${comment.slice(0, 140)}"\n\n🤖 *Suggested AI Reply:*\n"${suggestedReply}"\n\nPost this reply on Google now?`
      : `⭐ *Pending Google Review (${unreplied.length} baaki hain)*\nCustomer: *${reviewerName}* (${starRating}/5)\n"${comment.slice(0, 140)}"\n\n🤖 *AI Reply Draft:*\n"${suggestedReply}"\n\nKya main ye reply Google par post kar doon?`;

  await sendAndLog({
    tenantId,
    conversationDbId,
    to: senderPhone,
    options: {
      type: 'interactive',
      message: msg,
      interactiveButtons: [
        { id: 'concierge_post_review_yes', title: langButton(state.language, 'Post Reply', 'Reply Post Karo') },
        { id: 'concierge_post_review_no', title: langButton(state.language, 'Skip', 'Skip') },
      ],
    },
  });

  return {
    ...state,
    stage: 'review_reply_preview',
    pendingReview: {
      reviewName: targetReview.name || targetReview.reviewId,
      reviewerName,
      starRating,
      comment,
      suggestedReply,
    },
    lastOutboundAt: new Date().toISOString(),
  };
}

/**
 * Main entry point for inbound WhatsApp messages directed to BGOS's own
 * Growth Concierge number (+91 8210883772).
 */
export async function handleBgosConciergeInbound(
  input: BgosConciergeInboundInput,
): Promise<{ handled: boolean; stage: string }> {
  const cleanText = (input.textBody || input.interactiveTitle || '').trim();
  if (!input.senderPhone || !cleanText) {
    return { handled: false, stage: 'ignored' };
  }

  if (input.messageId) {
    const existingMsg = await db.inboxMessage
      .findFirst({
        where: { tenantId: input.tenantId, channel: 'whatsapp', externalId: input.messageId },
        select: { id: true },
      })
      .catch(() => null);
    if (existingMsg) {
      return { handled: true, stage: 'duplicate' };
    }
  }

  const session = await loadOrCreateConciergeSession({
    senderPhone: input.senderPhone,
    senderName: input.senderName,
    tenantId: input.tenantId,
  });

  const resolvedName = input.senderName || session.customerName || 'Business Owner';
  const firstName = resolvedName.trim().split(/\s+/)[0] || 'Business Owner';

  let state: BgosConciergeSessionState = {
    ...session.state,
    language:
      input.interactiveId === 'concierge_start_english'
        ? 'english'
        : input.interactiveId === 'concierge_start_hinglish' ||
            input.interactiveId === 'concierge_start_hindi'
          ? 'hinglish'
          : detectConciergeLanguage(cleanText, session.state.language),
    lastInboundAt: new Date().toISOString(),
    dripStep: 0,
  };

  // Check existing subscription OR 7-day active trial
  const entitlement = await resolveConciergeEntitlement({
    senderPhone: input.senderPhone,
    gbpTenantId: state.gbpTenantId,
  });
  if (entitlement.tenantId && !state.gbpTenantId) {
    state.gbpTenantId = entitlement.tenantId;
  }
  if (entitlement.entitled) {
    state.subscribed = true;
  }

  // Hydrate unified phone-based account & profile data so existing subscribers aren't duplicated or asked again
  if (!state.gbpTenantId || !state.businessName || !state.websiteUrl) {
    const phoneAcct = await resolveConciergeAccountByPhone(input.senderPhone).catch(() => null);
    if (phoneAcct?.tenantId) {
      if (!state.gbpTenantId) state.gbpTenantId = phoneAcct.tenantId;
      if (phoneAcct.businessName && !state.businessName) state.businessName = phoneAcct.businessName;
      if (phoneAcct.city && !state.city) state.city = phoneAcct.city;
      if (phoneAcct.websiteSlug && !state.websiteSlug) state.websiteSlug = phoneAcct.websiteSlug;
      if (phoneAcct.websiteUrl && !state.websiteUrl) state.websiteUrl = phoneAcct.websiteUrl;
      if (phoneAcct.hasGbp) state.gbpConnected = true;
      if (!state.gbpSnapshot && (phoneAcct.phone || phoneAcct.websiteUrl || phoneAcct.category)) {
        state.gbpSnapshot = {
          phone: phoneAcct.phone || undefined,
          website: phoneAcct.websiteUrl || undefined,
          category: phoneAcct.category || undefined,
          address: phoneAcct.address || undefined,
          city: phoneAcct.city || undefined,
          photosCount: 0,
          reviewCount: state.auditSummary?.reviewCount || 0,
          fetchedAt: new Date().toISOString(),
        };
      } else if (state.gbpSnapshot && phoneAcct.category && !state.gbpSnapshot.category) {
        state.gbpSnapshot = {
          ...state.gbpSnapshot,
          category: phoneAcct.category,
        };
      }
    }
  }

  await logConciergeMessage({
    tenantId: input.tenantId,
    conversationDbId: session.conversationDbId,
    direction: 'inbound',
    content: cleanText,
    externalId: input.messageId || null,
    senderName: resolvedName,
  });

  // Save user logo directly from WhatsApp ("logo https://..." OR image with "save/set logo" caption)
  const logoUrlCmdMatch = cleanText.match(/^logo\s+(https?:\/\/\S+)/i);
  const isSaveLogoImage =
    Boolean(input.mediaUrl) && /\b(save|set|update|my)\s*logo\b|^logo$/i.test(cleanText);
  if ((logoUrlCmdMatch?.[1] || (isSaveLogoImage && input.mediaUrl)) && state.gbpTenantId) {
    const newLogoUrl = (logoUrlCmdMatch?.[1] || input.mediaUrl || '').trim();
    const ok = await saveTenantBrandLogo({ tenantId: state.gbpTenantId, logoUrl: newLogoUrl });
    if (ok) {
      state.gbpSnapshot = {
        ...(state.gbpSnapshot || {}),
        logoUrl: newLogoUrl,
      };
    }
    const logoMsg = ok
      ? state.language === 'english'
        ? `✅ Saved your business logo! From now on, when you attach a Meta AI or gallery image to a post, I'll automatically stamp your logo, phone & address on it.`
        : `✅ Aapka business logo save ho gaya hai! Ab jab bhi aap Meta AI ya gallery se photo bhejenge, main us par aapka logo, phone aur address automatically laga doonga.`
      : state.language === 'english'
        ? `Please send a valid https:// logo URL or send your logo image with caption *"set logo"*.`
        : `Kripya sahi https:// logo URL bhejein ya logo image par *"set logo"* likh kar bhejein.`;
    await sendAndLog({
      tenantId: input.tenantId,
      conversationDbId: session.conversationDbId,
      to: input.senderPhone,
      options: { type: 'text', message: logoMsg },
    });
    state.lastOutboundAt = new Date().toISOString();
    await saveConciergeSessionState({
      conversationDbId: session.conversationDbId,
      state,
      lastDirection: 'outbound',
      lastMessageBody: logoMsg,
      customerName: resolvedName,
    });
    return { handled: true, stage: state.stage };
  }

  // Open Image Options for active Post Draft ("Add / AI Image" button)
  if (
    (input.interactiveId === 'concierge_post_add_image' ||
      /\b(add|attach|create|generate).{0,15}\b(image|photo|poster)\b/i.test(cleanText)) &&
    state.pendingPost &&
    state.gbpTenantId
  ) {
    const { prompt, metaAiUrl } = buildMetaAiPromptAndUrl({
      businessName: state.businessName || 'Your Business',
      category: state.gbpSnapshot?.category,
      city: state.city,
      topic: state.pendingPost.topic,
      caption: state.pendingPost.caption,
    });

    if (entitlement.isPaid) {
      const choiceMsg =
        state.language === 'english'
          ? `🎨 *Choose how to add an image:*\n\n• *AI Image (Pro):* Generates an image on our server & automatically adds your Logo, Phone & Address.\n• *Meta AI (Free):* Opens WhatsApp Meta AI with a pre-filled prompt — forward that photo back here and I'll stamp your Logo, Phone & Address!`
          : `🎨 *Photo add karne ka option chunein:*\n\n• *AI Image (Pro):* Humara server image banakar uspe aapka Logo, Phone aur Address lagayega.\n• *Meta AI (Free):* Free Meta AI chat open karein, image banayein aur yahan forward kar dein — main Logo & details stamp kar doonga!`;

      await sendAndLog({
        tenantId: input.tenantId,
        conversationDbId: session.conversationDbId,
        to: input.senderPhone,
        options: {
          type: 'interactive',
          message: choiceMsg,
          interactiveButtons: [
            { id: 'concierge_post_gen_image', title: langButton(state.language, 'AI Image (Pro)', 'AI Image (Pro)') },
            { id: 'concierge_post_meta_ai_link', title: langButton(state.language, 'Meta AI (Free)', 'Meta AI (Free)') },
            { id: 'concierge_post_back_draft', title: langButton(state.language, 'Back to Post', 'Wapas Post Par') },
          ],
        },
      });
    } else {
      const metaMsg =
        state.language === 'english'
          ? `✨ *Create Free Poster Background in Meta AI*\n\n1️⃣ Tap *"Open Meta AI (Free)"* below & hit Send.\n2️⃣ Forward the generated image right back here!\n3️⃣ I'll automatically add your *Logo, Phone & Address* cleanly onto the image.\n\n_Prompt ready:_ "${prompt.slice(0, 140)}..."`
          : `✨ *Meta AI se Free Poster Background Banayein*\n\n1️⃣ Neeche *"Open Meta AI (Free)"* par tap karke prompt bhejein.\n2️⃣ Jo image bane use yahan forward kar dein!\n3️⃣ Main uspe aapka *Logo, Phone Number aur Address* automatically laga doonga.`;

      await sendAndLog({
        tenantId: input.tenantId,
        conversationDbId: session.conversationDbId,
        to: input.senderPhone,
        options: {
          type: 'cta_url',
          message: metaMsg,
          interactiveFooter: 'Free Meta AI + Auto Logo & Contact Branding',
          ctaUrl: {
            displayText: 'Open Meta AI (Free)',
            url: metaAiUrl,
          },
        },
      });
    }

    state.stage = 'post_photo_choice';
    state.lastOutboundAt = new Date().toISOString();
    await saveConciergeSessionState({
      conversationDbId: session.conversationDbId,
      state,
      lastDirection: 'outbound',
      lastMessageBody: 'Post photo options sent',
      customerName: resolvedName,
    });
    return { handled: true, stage: state.stage };
  }

  // Send direct Meta AI Free cta_url button when requested
  if (input.interactiveId === 'concierge_post_meta_ai_link' && state.pendingPost) {
    const { metaAiUrl } = buildMetaAiPromptAndUrl({
      businessName: state.businessName || 'Your Business',
      category: state.gbpSnapshot?.category,
      city: state.city,
      topic: state.pendingPost.topic,
      caption: state.pendingPost.caption,
    });
    const metaMsg =
      state.language === 'english'
        ? `Tap *"Open Meta AI (Free)"* below -> hit Send in Meta AI -> forward the generated image back here so I can stamp your *Logo, Phone & Address*!`
        : `Neeche *"Open Meta AI (Free)"* tap karein -> Meta AI mein Send dabayein -> image banne par yahan forward kar dein, main aapka *Logo, Phone aur Address* laga doonga!`;

    await sendAndLog({
      tenantId: input.tenantId,
      conversationDbId: session.conversationDbId,
      to: input.senderPhone,
      options: {
        type: 'cta_url',
        message: metaMsg,
        ctaUrl: {
          displayText: 'Open Meta AI (Free)',
          url: metaAiUrl,
        },
      },
    });
    state.stage = 'post_photo_choice';
    state.lastOutboundAt = new Date().toISOString();
    await saveConciergeSessionState({
      conversationDbId: session.conversationDbId,
      state,
      lastDirection: 'outbound',
      lastMessageBody: metaMsg,
      customerName: resolvedName,
    });
    return { handled: true, stage: state.stage };
  }

  // Subscriber-only server AI Image generation + automatic Brand Overlay
  if (input.interactiveId === 'concierge_post_gen_image' && state.pendingPost && state.gbpTenantId) {
    if (!entitlement.isPaid) {
      const { metaAiUrl } = buildMetaAiPromptAndUrl({
        businessName: state.businessName || 'Your Business',
        category: state.gbpSnapshot?.category,
        city: state.city,
        topic: state.pendingPost.topic,
        caption: state.pendingPost.caption,
      });
      const gateMsg =
        state.language === 'english'
          ? `🔒 Built-in Pro AI Image Generation is exclusive to paid BGOS Subscribers & App Studio.\n\nGood news: You can use *Meta AI for FREE* right now — tap below, generate the visual, and forward it here to auto-add your Logo, Phone & Address!`
          : `🔒 Built-in AI Image Generation sirf BGOS Paid Subscribers aur App ke liye hai.\n\nAap *Meta AI (Free)* button se free mein image banakar yahan forward kar sakte hain — hum us par aapka Logo, Phone aur Address laga denge!`;
      await sendAndLog({
        tenantId: input.tenantId,
        conversationDbId: session.conversationDbId,
        to: input.senderPhone,
        options: {
          type: 'cta_url',
          message: gateMsg,
          ctaUrl: { displayText: 'Open Meta AI (Free)', url: metaAiUrl },
        },
      });
      state.stage = 'post_photo_choice';
      state.lastOutboundAt = new Date().toISOString();
      await saveConciergeSessionState({
        conversationDbId: session.conversationDbId,
        state,
        lastDirection: 'outbound',
        lastMessageBody: gateMsg,
        customerName: resolvedName,
      });
      return { handled: true, stage: state.stage };
    }

    const brand = await resolveTenantBrandAssets({
      tenantId: state.gbpTenantId,
      fallbackBusinessName: state.businessName,
      snapshot: state.gbpSnapshot,
    });
    const { prompt } = buildMetaAiPromptAndUrl({
      businessName: brand.businessName,
      category: state.gbpSnapshot?.category,
      city: state.city,
      topic: state.pendingPost.topic,
      caption: state.pendingPost.caption,
    });

    let rawImageUrl: string | undefined;
    let brandedUrl: string | undefined;
    try {
      const { generateDesignImage, resolveCuratedImageFallback } = await import(
        '@/lib/designs/image-provider'
      );
      const { uploadFile } = await import('@/lib/supabase-storage');
      const ac = new AbortController();
      const timer = setTimeout(() => ac.abort(), 14000);
      const generated = await generateDesignImage(prompt, 'cloudflare', ac.signal, false, {
        businessName: brand.businessName,
        category: state.gbpSnapshot?.category,
        city: state.city,
      })
        .catch(() =>
          resolveCuratedImageFallback(prompt, {
            businessName: brand.businessName,
            category: state.gbpSnapshot?.category,
          }),
        )
        .finally(() => clearTimeout(timer));

      if (generated?.bytes?.length) {
        const rawUpload = await uploadFile({
          bucket: 'campaign-assets',
          companyId: state.gbpTenantId,
          folder: 'whatsapp-ai-posts',
          fileName: `ai-raw-${Date.now()}.png`,
          file: generated.bytes,
          contentType: 'image/png',
        }).catch(() => null);
        rawImageUrl = rawUpload?.url || undefined;

        const brandedRes = await applyBusinessBrandOverlay({
          tenantId: state.gbpTenantId,
          imageBuffer: generated.bytes,
          brand,
        }).catch(() => null);
        brandedUrl = brandedRes?.brandedUrl;
      }
    } catch {
      rawImageUrl = undefined;
    }

    const chosenUrl = brandedUrl || rawImageUrl;
    if (chosenUrl) {
      state.pendingPost = {
        ...state.pendingPost,
        originalMediaUrl: rawImageUrl || chosenUrl,
        brandedMediaUrl: brandedUrl,
        mediaUrls: [chosenUrl],
      };
      await sendWhatsAppMessage({
        tenantId: input.tenantId,
        to: input.senderPhone,
        type: 'image',
        mediaUrl: chosenUrl,
        message: `${brand.businessName} — Branded AI Post Visual`,
      }).catch(() => null);

      const confirmMsg =
        state.language === 'english'
          ? `✨ Generated your branded post image with *${brand.businessName}* details!\n\nReady to publish?`
          : `✨ Aapke *${brand.businessName}* ke details ke saath AI image ready hai!\n\nKya main ise publish kar doon?`;

      await sendAndLog({
        tenantId: input.tenantId,
        conversationDbId: session.conversationDbId,
        to: input.senderPhone,
        options: {
          type: 'interactive',
          message: confirmMsg,
          interactiveButtons: [
            { id: 'concierge_publish_post_yes', title: langButton(state.language, 'Publish Branded', 'Publish Karo') },
            ...(rawImageUrl && brandedUrl
              ? [{ id: 'concierge_post_use_raw_photo', title: langButton(state.language, 'Use Plain Photo', 'Bina Logo Bhejo') }]
              : [{ id: 'concierge_post_gen_image', title: langButton(state.language, 'Regenerate Img', 'Nayi Image') }]),
            { id: 'concierge_publish_post_no', title: langButton(state.language, 'Cancel', 'Cancel') },
          ],
        },
      });
      state.stage = 'post_preview';
      state.lastOutboundAt = new Date().toISOString();
      await saveConciergeSessionState({
        conversationDbId: session.conversationDbId,
        state,
        lastDirection: 'outbound',
        lastMessageBody: confirmMsg,
        customerName: resolvedName,
      });
      return { handled: true, stage: state.stage };
    }
  }

  // Switch between Branded vs Plain Photo on pending post
  if (input.interactiveId === 'concierge_post_use_raw_photo' && state.pendingPost?.originalMediaUrl) {
    state.pendingPost = {
      ...state.pendingPost,
      mediaUrls: [state.pendingPost.originalMediaUrl],
    };
    const rawMsg =
      state.language === 'english'
        ? `🖼️ Switched to your original plain photo. Confirm to publish now?`
        : `🖼️ Original plain photo select ho gayi hai. Kya main ise publish kar doon?`;
    await sendAndLog({
      tenantId: input.tenantId,
      conversationDbId: session.conversationDbId,
      to: input.senderPhone,
      options: {
        type: 'interactive',
        message: rawMsg,
        interactiveButtons: [
          { id: 'concierge_publish_post_yes', title: langButton(state.language, 'Publish Now', 'Publish Karo') },
          { id: 'concierge_post_add_image', title: langButton(state.language, 'Change Image', 'Photo Badlo') },
          { id: 'concierge_publish_post_no', title: langButton(state.language, 'Cancel', 'Cancel') },
        ],
      },
    });
    state.stage = 'post_preview';
    state.lastOutboundAt = new Date().toISOString();
    await saveConciergeSessionState({
      conversationDbId: session.conversationDbId,
      state,
      lastDirection: 'outbound',
      lastMessageBody: rawMsg,
      customerName: resolvedName,
    });
    return { handled: true, stage: state.stage };
  }

  if (input.interactiveId === 'concierge_post_back_draft' && state.pendingPost) {
    const backMsg =
      state.language === 'english'
        ? `✨ *Post Draft Ready*\n\n${state.pendingPost.caption}\n\nReady to publish or add a photo?`
        : `✨ *Post Draft Ready hai*\n\n${state.pendingPost.caption}\n\nPublish karein ya photo add karein?`;
    await sendAndLog({
      tenantId: input.tenantId,
      conversationDbId: session.conversationDbId,
      to: input.senderPhone,
      options: {
        type: 'interactive',
        message: backMsg,
        interactiveButtons: [
          { id: 'concierge_publish_post_yes', title: langButton(state.language, 'Publish Now', 'Publish Karo') },
          { id: 'concierge_post_add_image', title: langButton(state.language, 'Add / AI Image', 'Photo / AI Image') },
          { id: 'concierge_publish_post_regen', title: langButton(state.language, 'Regenerate', 'Naya Likho') },
        ],
      },
    });
    state.stage = 'post_preview';
    state.lastOutboundAt = new Date().toISOString();
    await saveConciergeSessionState({
      conversationDbId: session.conversationDbId,
      state,
      lastDirection: 'outbound',
      lastMessageBody: backMsg,
      customerName: resolvedName,
    });
    return { handled: true, stage: state.stage };
  }

  // Attach & auto-brand user-uploaded or Meta AI-forwarded image when in post_preview or post_photo_choice
  if (
    (state.stage === 'post_preview' || state.stage === 'post_photo_choice') &&
    state.pendingPost &&
    input.mediaUrl
  ) {
    const brand = state.gbpTenantId
      ? await resolveTenantBrandAssets({
          tenantId: state.gbpTenantId,
          fallbackBusinessName: state.businessName,
          snapshot: state.gbpSnapshot,
        })
      : { businessName: state.businessName || 'Your Business' };

    const brandedRes = state.gbpTenantId
      ? await applyBusinessBrandOverlay({
          tenantId: state.gbpTenantId,
          imageUrl: input.mediaUrl,
          brand,
        }).catch(() => null)
      : null;

    const finalMediaUrl = brandedRes?.brandedUrl || input.mediaUrl;
    state.pendingPost = {
      ...state.pendingPost,
      originalMediaUrl: input.mediaUrl,
      brandedMediaUrl: brandedRes?.brandedUrl,
      mediaUrls: [finalMediaUrl],
    };

    if (brandedRes?.brandedUrl) {
      await sendWhatsAppMessage({
        tenantId: input.tenantId,
        to: input.senderPhone,
        type: 'image',
        mediaUrl: brandedRes.brandedUrl,
        message: `${brand.businessName} — Branded with Logo & Contact Info`,
      }).catch(() => null);
    }

    const isScheduled = Boolean(state.pendingPost.scheduleLabel);
    const brandNote = brandedRes?.brandedUrl
      ? state.language === 'english'
        ? `✨ Added your *Logo, Phone & Address* cleanly onto the image!`
        : `✨ Aapki photo par *Logo, Phone Number aur Address* stamp kar diya hai!`
      : state.language === 'english'
        ? `🖼️ Photo attached to your post draft!`
        : `🖼️ Aapki photo post draft mein attach ho gayi hai!`;

    const attachedMsg =
      state.language === 'english'
        ? `${brandNote}\n\n"${state.pendingPost.caption}"\n\n${isScheduled ? `⏰ Scheduled: *${state.pendingPost.scheduleLabel}*\n\nConfirm to schedule now?` : 'Ready to publish across your connected channels?'}`
        : `${brandNote}\n\n"${state.pendingPost.caption}"\n\n${isScheduled ? `⏰ Schedule: *${state.pendingPost.scheduleLabel}*\n\nKya main ise schedule kar doon?` : 'Kya main ise sabhi connected channels par publish kar doon?'}`;

    await sendAndLog({
      tenantId: input.tenantId,
      conversationDbId: session.conversationDbId,
      to: input.senderPhone,
      options: {
        type: 'interactive',
        message: attachedMsg,
        interactiveButtons: [
          {
            id: 'concierge_publish_post_yes',
            title: isScheduled
              ? langButton(state.language, 'Schedule Post', 'Schedule Karo')
              : brandedRes?.brandedUrl
                ? langButton(state.language, 'Publish Branded', 'Publish Karo')
                : langButton(state.language, 'Publish Now', 'Publish Karo'),
          },
          brandedRes?.brandedUrl
            ? { id: 'concierge_post_use_raw_photo', title: langButton(state.language, 'Use Plain Photo', 'Bina Logo Bhejo') }
            : { id: 'concierge_publish_post_regen', title: langButton(state.language, 'Regenerate', 'Naya Likho') },
          {
            id: 'concierge_publish_post_no',
            title: langButton(state.language, 'Cancel', 'Cancel'),
          },
        ],
      },
    });
    state.stage = 'post_preview';
    state.lastOutboundAt = new Date().toISOString();
    await saveConciergeSessionState({
      conversationDbId: session.conversationDbId,
      state,
      lastDirection: 'outbound',
      lastMessageBody: attachedMsg,
      customerName: resolvedName,
    });
    return { handled: true, stage: state.stage };
  }

  // Publish or Schedule pending multi-channel post on confirmation
  if (
    state.stage === 'post_preview' &&
    state.pendingPost &&
    isAffirmative(cleanText, input.interactiveId) &&
    state.gbpTenantId
  ) {
    const isScheduled = Boolean(state.pendingPost.scheduledAt);
    const ownerRow = await (db.user as any)
      ?.findFirst?.({
        where: { tenantId: state.gbpTenantId, role: 'owner' },
        select: { id: true },
      })
      .catch(() => null);
    const createdById = ownerRow?.id || state.gbpTenantId;
    const postRow = await db.socialPost.create({
      data: {
        tenantId: state.gbpTenantId,
        createdById,
        content: state.pendingPost.caption,
        mediaUrls: JSON.stringify(state.pendingPost.mediaUrls || []),
        scheduledAt: isScheduled && state.pendingPost.scheduledAt ? new Date(state.pendingPost.scheduledAt) : null,
        status: 'scheduled',
        approvalStatus: 'approved',
        publishTargets: JSON.stringify(
          state.pendingPost.targets.map((t) => ({
            platform: t.platform,
            socialAccountId: t.socialAccountId,
            status: 'pending',
          })),
        ),
      },
      select: { id: true },
    });

    if (!isScheduled) {
      await publishPost(postRow.id).catch(() => null);
    }

    const channels = Array.from(new Set(state.pendingPost.targets.map((t) => t.platform))).join(', ');
    const whenText = state.pendingPost.scheduleLabel || '';
    const unrepliedCount = await getConciergeUnrepliedReviewsCount(state.gbpTenantId);
    state.gbpSnapshot = {
      ...(state.gbpSnapshot || {}),
      unrepliedReviewCount: unrepliedCount,
    };

    const doneMsg = isScheduled
      ? state.language === 'english'
        ? unrepliedCount > 0
          ? `🗓️ Scheduled your post for *${whenText}* on *${channels}*! You have *${unrepliedCount}* pending Google ${unrepliedCount === 1 ? 'review' : 'reviews'} — want to reply next?`
          : `🗓️ Scheduled your post for *${whenText}* on *${channels}*! All set — what would you like to do next?`
        : unrepliedCount > 0
          ? `🗓️ Aapki post *${whenText}* ke liye *${channels}* par schedule ho gayi hai! Aapke *${unrepliedCount}* pending Google reviews baaki hain — kya un par reply karein?`
          : `🗓️ Aapki post *${whenText}* ke liye *${channels}* par schedule ho gayi hai! Aage aap kya karna chahenge?`
      : state.language === 'english'
        ? unrepliedCount > 0
          ? `🚀 Published your post to *${channels}*! You have *${unrepliedCount}* pending Google ${unrepliedCount === 1 ? 'review' : 'reviews'} — want to reply next?`
          : `🚀 Published your post to *${channels}*! What would you like to do next?`
        : unrepliedCount > 0
          ? `🚀 Aapki post *${channels}* par publish ho gayi hai! Aapke *${unrepliedCount}* pending Google reviews baaki hain — kya un par reply karein?`
          : `🚀 Aapki post *${channels}* par publish ho gayi hai! Aage aap kya karna chahenge?`;

    const postActionButtons =
      unrepliedCount > 0
        ? [
            { id: 'concierge_reply_reviews', title: langButton(state.language, 'Reply Reviews', 'Reviews Dekho') },
            { id: 'concierge_create_post', title: langButton(state.language, 'New Post', 'Nayi Post') },
          ]
        : [
            { id: 'concierge_create_post', title: langButton(state.language, 'New Post', 'Nayi Post') },
            (state.gbpLocations?.length || 0) > 1
              ? { id: 'concierge_switch_business', title: langButton(state.language, 'Switch Business', 'Business Badlo') }
              : { id: 'concierge_show_report', title: langButton(state.language, 'My Report', 'Meri Report') },
          ];

    await sendAndLog({
      tenantId: input.tenantId,
      conversationDbId: session.conversationDbId,
      to: input.senderPhone,
      options: {
        type: 'interactive',
        message: doneMsg,
        interactiveButtons: postActionButtons,
      },
    });
    state.pendingPost = undefined;
    state.stage = 'completed';
    state.lastOutboundAt = new Date().toISOString();
    await saveConciergeSessionState({
      conversationDbId: session.conversationDbId,
      state,
      lastDirection: 'outbound',
      lastMessageBody: doneMsg,
      customerName: resolvedName,
    });
    return { handled: true, stage: state.stage };
  }

  // Publish pending AI review reply on confirmation
  if (
    state.stage === 'review_reply_preview' &&
    state.pendingReview &&
    isAffirmative(cleanText, input.interactiveId) &&
    state.gbpTenantId
  ) {
    const gbpAccount = await prepareGoogleAccount(state.gbpTenantId).catch(() => null);
    if (gbpAccount) {
      await replyToGoogleBusinessReview(
        gbpAccount,
        state.pendingReview.reviewName,
        state.pendingReview.suggestedReply,
      ).catch(() => null);
    }
    const doneMsg =
      state.language === 'english'
        ? `✅ Replied to *${state.pendingReview.reviewerName}*'s review on Google! Reply *"create post"* anytime to publish today's post.`
        : `✅ *${state.pendingReview.reviewerName}* ke Google review par reply post ho gaya hai! Aaj ki post banane ke liye *"create post"* reply karein.`;
    await sendAndLog({
      tenantId: input.tenantId,
      conversationDbId: session.conversationDbId,
      to: input.senderPhone,
      options: { type: 'text', message: doneMsg },
    });
    state.pendingReview = undefined;
    state.stage = 'completed';
    state.lastOutboundAt = new Date().toISOString();
    await saveConciergeSessionState({
      conversationDbId: session.conversationDbId,
      state,
      lastDirection: 'outbound',
      lastMessageBody: doneMsg,
      customerName: resolvedName,
    });
    return { handled: true, stage: state.stage };
  }

  // On-demand Multi-Channel Post Creator (for paid OR active 7-day trial users)
  if (
    isPostCreateIntent(cleanText, input.interactiveId) ||
    Boolean(input.mediaUrl)
  ) {
    if (!entitlement.entitled || !state.gbpTenantId) {
      await sendEntitlementUpsell({
        tenantId: input.tenantId,
        conversationDbId: session.conversationDbId,
        senderPhone: input.senderPhone,
        firstName,
        userTenantId: entitlement.tenantId || state.gbpTenantId,
        state,
      });
      state.lastOutboundAt = new Date().toISOString();
      await saveConciergeSessionState({
        conversationDbId: session.conversationDbId,
        state,
        lastDirection: 'outbound',
        lastMessageBody: 'Entitlement gate shown for Create Post',
        customerName: resolvedName,
      });
      return { handled: true, stage: state.stage };
    }

    state = await handleCreatePostCommand({
      tenantId: input.tenantId,
      conversationDbId: session.conversationDbId,
      senderPhone: input.senderPhone,
      firstName,
      userTenantId: state.gbpTenantId,
      topicOrCaption: cleanText,
      mediaUrl: input.mediaUrl,
      state,
    });
    await saveConciergeSessionState({
      conversationDbId: session.conversationDbId,
      state,
      lastDirection: 'outbound',
      lastMessageBody: 'Post draft preview sent',
      customerName: resolvedName,
    });
    return { handled: true, stage: state.stage };
  }

  // On-demand Restaurant Menu Update via WhatsApp ("menu" / "update menu")
  if (
    input.interactiveId === 'concierge_update_menu' ||
    /^(update\s+menu|menu|refresh\s+menu)$/i.test(cleanText)
  ) {
    if (entitlement.entitled && state.gbpTenantId) {
      const { applyRestaurantMenuSuggestionToGbp } = await import('@/lib/gbp/restaurant-growth');
      const res = await applyRestaurantMenuSuggestionToGbp(state.gbpTenantId).catch(() => null);
      const replyMsg = res
        ? `🍽️ ${res.message}`
        : 'Could not update your menu right now. Please try again shortly.';
      await sendConciergeText({
        tenantId: input.tenantId,
        to: input.senderPhone,
        body: replyMsg,
      });
      state.lastOutboundAt = new Date().toISOString();
      await saveConciergeSessionState({
        conversationDbId: session.conversationDbId,
        state,
        lastDirection: 'outbound',
        lastMessageBody: replyMsg,
        customerName: resolvedName,
      });
      return { handled: true, stage: state.stage };
    }
  }

  // On-demand Linktree-style Short URL commands via WhatsApp ("short ...", "shorturl ...")
  if (/^(?:short|shorturl|shortlink)\s+/i.test(cleanText)) {
    const {
      buildShortPublicUrl,
      createShortUrl,
      listShortUrls,
      parseShortUrlWhatsAppCommand,
    } = await import('@/lib/bgos/short-urls');
    const shortCmd = parseShortUrlWhatsAppCommand(cleanText);
    if (shortCmd) {
      if (!entitlement.entitled || !state.gbpTenantId) {
        await sendEntitlementUpsell({
          tenantId: input.tenantId,
          conversationDbId: session.conversationDbId,
          senderPhone: input.senderPhone,
          firstName,
          userTenantId: entitlement.tenantId || state.gbpTenantId,
          reason: 'Reply or upgrade to create and manage custom short URLs on bgos.site.',
        });
        return { handled: true, stage: state.stage };
      }

      let replyMsg = '';
      if (shortCmd.action === 'list') {
        const items = await listShortUrls(state.gbpTenantId);
        if (items.length === 0) {
          replyMsg =
            '🔗 You have no short URLs yet.\n\nCreate one anytime:\n• *short https://example.com*\n• *short offer https://example.com*\n• *short bio* / *short vcard* / *short review*';
        } else {
          const lines = items.slice(0, 10).map((it) => {
            const url = buildShortPublicUrl(it.code);
            return `• ${url} (${it.type}, ${it.clicks} clicks)`;
          });
          replyMsg = `🔗 *Your Short URLs (${items.length}):*\n${lines.join('\n')}`;
        }
      } else {
        try {
          const created = await createShortUrl(state.gbpTenantId, {
            type: shortCmd.type,
            code: shortCmd.code,
            targetUrl: shortCmd.targetUrl,
          });
          replyMsg = `✅ *Short URL created!*\n\n🔗 ${created.shortUrl}\n📌 Type: ${created.entry.type}${created.entry.targetUrl ? `\n➡️ Target: ${created.entry.targetUrl}` : ''}`;
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Could not create short URL.';
          replyMsg = `❌ ${msg}`;
        }
      }

      await sendConciergeText({
        tenantId: input.tenantId,
        to: input.senderPhone,
        body: replyMsg,
      });
      state.lastOutboundAt = new Date().toISOString();
      await saveConciergeSessionState({
        conversationDbId: session.conversationDbId,
        state,
        lastDirection: 'outbound',
        lastMessageBody: replyMsg,
        customerName: resolvedName,
      });
      return { handled: true, stage: state.stage };
    }
  }

  // On-demand Unreplied Google Review AI Reply (for paid OR active 7-day trial users)
  if (
    input.interactiveId === 'concierge_reply_reviews' ||
    /\b(reply reviews?|pending reviews?|unreplied reviews?|check reviews?)\b/i.test(cleanText)
  ) {
    if (!entitlement.entitled || !state.gbpTenantId) {
      await sendEntitlementUpsell({
        tenantId: input.tenantId,
        conversationDbId: session.conversationDbId,
        senderPhone: input.senderPhone,
        firstName,
        userTenantId: entitlement.tenantId || state.gbpTenantId,
        state,
      });
      state.lastOutboundAt = new Date().toISOString();
      await saveConciergeSessionState({
        conversationDbId: session.conversationDbId,
        state,
        lastDirection: 'outbound',
        lastMessageBody: 'Entitlement gate shown for Review Replies',
        customerName: resolvedName,
      });
      return { handled: true, stage: state.stage };
    }

    state = await handleReplyReviewsCommand({
      tenantId: input.tenantId,
      conversationDbId: session.conversationDbId,
      senderPhone: input.senderPhone,
      firstName,
      userTenantId: state.gbpTenantId,
      state,
    });
    await saveConciergeSessionState({
      conversationDbId: session.conversationDbId,
      state,
      lastDirection: 'outbound',
      lastMessageBody: 'Review reply preview sent',
      customerName: resolvedName,
    });
    return { handled: true, stage: state.stage };
  }

  // Quick interactive action: Show Report or Switch Business
  if (input.interactiveId === 'concierge_switch_business' && state.gbpTenantId) {
    const dbLocs = await db.socialAccount
      .findMany({
        where: { tenantId: state.gbpTenantId, platform: 'googlebusiness' },
        select: { id: true, accountId: true, accountName: true },
        take: 15,
      })
      .catch(() => []);
    const locations = dbLocs.map((loc) => ({
      socialAccountId: loc.id,
      accountId: loc.accountId,
      accountName: loc.accountName || loc.accountId,
    }));
    if (locations.length > 0) {
      const listMsg =
        state.language === 'english'
          ? `${firstName}, choose which Google Business Profile you want to manage:`
          : `${firstName} ji, jis Google Business Profile ko manage karna hai use select karein:`;
      await sendAndLog({
        tenantId: input.tenantId,
        conversationDbId: session.conversationDbId,
        to: input.senderPhone,
        options: {
          type: 'interactive_list',
          message: listMsg,
          interactiveList: {
            buttonText: 'Select Business',
            sections: [
              {
                title: 'Verified Google Profiles',
                rows: locations.map((loc, idx) => ({
                  id: `concierge_gbp_${idx}`,
                  title: loc.accountName.slice(0, 24),
                  description: loc.accountId.slice(0, 72),
                })),
              },
            ],
          },
        },
      });
      state.stage = 'select_gbp_location';
      state.gbpLocations = locations;
      state.lastOutboundAt = new Date().toISOString();
      await saveConciergeSessionState({
        conversationDbId: session.conversationDbId,
        state,
        lastDirection: 'outbound',
        lastMessageBody: listMsg,
        customerName: resolvedName,
      });
      return { handled: true, stage: state.stage };
    }
  }

  if (input.interactiveId === 'concierge_show_report' && state.auditSummary) {
    const gaps = state.auditSummary.missingGaps.length
      ? state.auditSummary.missingGaps.join(', ')
      : state.language === 'english'
        ? 'All core fields verified!'
        : 'Sabhi core fields verified hain!';
    const rptMsg =
      state.language === 'english'
        ? `📊 *${state.businessName || 'Your Business'} Summary*\n• Rank: #${state.auditSummary.rank}\n• Profile Score: ${state.auditSummary.completenessPct}%\n• Reviews: ${state.auditSummary.rating || 0}/5 (${state.auditSummary.reviewCount})\n• Focus Areas: ${gaps}\n\n🌐 Website: ${state.websiteUrl || 'https://bgos.site'}\n📄 Full Report: ${state.reportUrl || 'https://bgos.site/tools/gbp-audit'}`
        : `📊 *${state.businessName || 'Aapke Business'} ki Summary*\n• Rank: #${state.auditSummary.rank}\n• Profile Score: ${state.auditSummary.completenessPct}%\n• Reviews: ${state.auditSummary.rating || 0}/5 (${state.auditSummary.reviewCount})\n• Focus Areas: ${gaps}\n\n🌐 Website: ${state.websiteUrl || 'https://bgos.site'}\n📄 Full Report: ${state.reportUrl || 'https://bgos.site/tools/gbp-audit'}`;
    const rptHasPendingReviews = (state.gbpSnapshot?.unrepliedReviewCount ?? 0) > 0;
    const rptButtons = [
      { id: 'concierge_create_post', title: langButton(state.language, 'Create Post', 'Post Banao') },
      ...(rptHasPendingReviews
        ? [{ id: 'concierge_reply_reviews', title: langButton(state.language, 'Reply Reviews', 'Reviews Reply') }]
        : (state.gbpLocations?.length || 0) > 1
          ? [{ id: 'concierge_switch_business', title: langButton(state.language, 'Switch Business', 'Business Badlo') }]
          : []),
    ];
    await sendAndLog({
      tenantId: input.tenantId,
      conversationDbId: session.conversationDbId,
      to: input.senderPhone,
      options: {
        type: 'interactive',
        message: rptMsg,
        interactiveButtons: rptButtons,
      },
    });
    state.lastOutboundAt = new Date().toISOString();
    await saveConciergeSessionState({
      conversationDbId: session.conversationDbId,
      state,
      lastDirection: 'outbound',
      lastMessageBody: rptMsg,
      customerName: resolvedName,
    });
    return { handled: true, stage: state.stage };
  }

  // Opt-out
  if (/^(stop|unsubscribe|opt out|band karo)\b/i.test(cleanText)) {
    state.optedOut = true;
    state.stage = 'completed';
    const optOutMsg =
      state.language === 'english'
        ? 'Got it — we have paused automated updates. Message us anytime if you want help growing your business!'
        : 'Theek hai ji — humne automated messages band kar diye hain. Jab bhi zaroorat ho, aap humein message kar sakte hain!';
    await sendAndLog({
      tenantId: input.tenantId,
      conversationDbId: session.conversationDbId,
      to: input.senderPhone,
      options: { type: 'text', message: optOutMsg },
    });
    state.lastOutboundAt = new Date().toISOString();
    await saveConciergeSessionState({
      conversationDbId: session.conversationDbId,
      state,
      lastDirection: 'outbound',
      lastMessageBody: optOutMsg,
      customerName: resolvedName,
    });
    return { handled: true, stage: state.stage };
  }

  // Stage 1: Greeting (on new conversation OR explicit "hi" / "restart")
  if (session.isNew || isGreetingTrigger(cleanText)) {
    const payload = buildGreetingPayload(state.language);
    await sendAndLog({
      tenantId: input.tenantId,
      conversationDbId: session.conversationDbId,
      to: input.senderPhone,
      options: payload,
    });
    state.stage = 'awaiting_gbp_connect';
    state.optedOut = false;
    state.lastOutboundAt = new Date().toISOString();
    await saveConciergeSessionState({
      conversationDbId: session.conversationDbId,
      state,
      lastDirection: 'outbound',
      lastMessageBody: payload.message,
      customerName: resolvedName,
    });
    return { handled: true, stage: state.stage };
  }

  // Stage 2: Send clean "Select Business" CTA button with short /c/<code> URL
  if (state.stage === 'awaiting_gbp_connect') {
    const connectCode = state.connectCode || randomBytes(4).toString('hex');
    state.connectCode = connectCode;
    const shortUrl = buildShortConnectUrl(connectCode);

    if (isStartButton(cleanText, input.interactiveId)) {
      const payload = buildSelectBusinessCtaPayload({
        name: resolvedName,
        lang: state.language,
        shortUrl,
      });
      await sendAndLog({
        tenantId: input.tenantId,
        conversationDbId: session.conversationDbId,
        to: input.senderPhone,
        options: payload,
      });
      state.lastOutboundAt = new Date().toISOString();
      await saveConciergeSessionState({
        conversationDbId: session.conversationDbId,
        state,
        lastDirection: 'outbound',
        lastMessageBody: payload.message,
        customerName: resolvedName,
      });
      return { handled: true, stage: state.stage };
    }

    const gateMsg =
      state.language === 'english'
        ? `To generate your real Rank Report & free subdomain website, please tap *Select Business* below to connect your Google Business Profile:`
        : `Aapki real Rank Report aur free subdomain website banane ke liye, pehle neeche diye *Select Business* button par tap karke apna Google Business Profile connect karein:`;

    await sendAndLog({
      tenantId: input.tenantId,
      conversationDbId: session.conversationDbId,
      to: input.senderPhone,
      options: {
        type: 'cta_url',
        message: gateMsg,
        ctaUrl: { displayText: 'Select Business', url: shortUrl },
      },
    });
    state.lastOutboundAt = new Date().toISOString();
    await saveConciergeSessionState({
      conversationDbId: session.conversationDbId,
      state,
      lastDirection: 'outbound',
      lastMessageBody: gateMsg,
      customerName: resolvedName,
    });
    return { handled: true, stage: state.stage };
  }

  // Explicit "switch business" request when multiple GBP locations exist
  if (
    state.gbpTenantId &&
    /\b(switch business|change business|another business|other business|doosra business|dusra business)\b/i.test(
      cleanText,
    )
  ) {
    const rawLocations = await db.socialAccount
      .findMany({
        where: { tenantId: state.gbpTenantId, platform: 'googlebusiness' },
        select: { id: true, accountId: true, accountName: true },
        take: 10,
      })
      .catch(() => []);
    const fallbackLocations =
      rawLocations.length > 0
        ? rawLocations.map((loc) => ({
            socialAccountId: loc.id,
            accountId: loc.accountId,
            accountName: loc.accountName || loc.accountId,
          }))
        : state.gbpLocations || [];

    if (fallbackLocations.length > 1) {
      const listMsg =
        state.language === 'english'
          ? `${firstName}, select the business you want to audit & generate a website for:`
          : `${firstName} ji, jis business ki report aur website dekhni hai wo select karein:`;
      await sendAndLog({
        tenantId: input.tenantId,
        conversationDbId: session.conversationDbId,
        to: input.senderPhone,
        options: {
          type: 'interactive_list',
          message: listMsg,
          interactiveList: {
            buttonText: 'Select Business',
            sections: [
              {
                title: 'Verified Google Profiles',
                rows: fallbackLocations.map((loc, idx) => ({
                  id: `concierge_gbp_${idx}`,
                  title: loc.accountName.slice(0, 24),
                  description: loc.accountId.slice(0, 72),
                })),
              },
            ],
          },
        },
      });
      state.stage = 'select_gbp_location';
      state.gbpLocations = fallbackLocations;
      state.lastOutboundAt = new Date().toISOString();
      await saveConciergeSessionState({
        conversationDbId: session.conversationDbId,
        state,
        lastDirection: 'outbound',
        lastMessageBody: listMsg,
        customerName: resolvedName,
      });
      return { handled: true, stage: state.stage };
    }
  }

  // Stage 2b: Multi-location Google Business Profile selection (works initially AND if user taps another business later)
  const isLocationListTap = Boolean(input.interactiveId?.startsWith('concierge_gbp_'));
  if (
    state.gbpTenantId &&
    ((state.stage === 'select_gbp_location' && Boolean(state.gbpLocations?.length)) || isLocationListTap)
  ) {
    let availableLocations = state.gbpLocations || [];
    if (availableLocations.length === 0) {
      const dbLocs = await db.socialAccount
        .findMany({
          where: { tenantId: state.gbpTenantId, platform: 'googlebusiness' },
          select: { id: true, accountId: true, accountName: true },
          take: 10,
        })
        .catch(() => []);
      availableLocations = dbLocs.map((loc) => ({
        socialAccountId: loc.id,
        accountId: loc.accountId,
        accountName: loc.accountName || loc.accountId,
      }));
      state.gbpLocations = availableLocations;
    }

    if (availableLocations.length > 0) {
      let idx = -1;
      if (isLocationListTap && input.interactiveId) {
        const suffix = input.interactiveId.replace('concierge_gbp_', '');
        if (/^\d+$/.test(suffix)) {
          idx = Number(suffix);
        } else {
          idx = availableLocations.findIndex((l) => l.socialAccountId === suffix || l.accountId === suffix);
        }
      } else if (/^[1-9]$/.test(cleanText)) {
        idx = Number(cleanText) - 1;
      } else {
        idx = availableLocations.findIndex(
          (l) => l.accountName.toLowerCase() === cleanText.toLowerCase(),
        );
      }

      const chosen = availableLocations[idx >= 0 && idx < availableLocations.length ? idx : 0];
      await activateConciergeGbpLocation(state.gbpTenantId, chosen.socialAccountId);

      const row = await db.socialAccount
        .findUnique({ where: { id: chosen.socialAccountId } })
        .catch(() => null);
      const gbpAccount: SocialAccountData | null = row
        ? rowToSocialAccountData(row, chosen.accountName)
        : await prepareGoogleAccount(state.gbpTenantId).catch(() => null);

      const details = gbpAccount
        ? await fetchGoogleBusinessPlaceDetails(gbpAccount, { forceRefresh: true }).catch(() => null)
        : null;

      const { candidate } = buildCandidateFromGbpDetails({
        details,
        fallbackName: chosen.accountName || 'Your Business',
        fallbackId: chosen.accountId,
      });

      state = await deliverPostGbpAuditAndWebsite({
        tenantId: input.tenantId,
        conversationDbId: session.conversationDbId,
        senderPhone: input.senderPhone,
        firstName,
        candidate,
        userTenantId: state.gbpTenantId,
        gbpAccount,
        state,
      });

      await saveConciergeSessionState({
        conversationDbId: session.conversationDbId,
        state,
        lastDirection: 'outbound',
        lastMessageBody: `Selected GBP location ${candidate.name}`,
        customerName: resolvedName,
      });
      return { handled: true, stage: state.stage };
    }
  }

  // Polite "Later" / "No" handler across button stages
  if (isDeclineOrLater(cleanText, input.interactiveId)) {
    const laterMsg =
      state.language === 'english'
        ? `No problem, ${firstName}! Your free website (${state.websiteUrl || 'https://bgos.site'}) and report are saved here whenever you're ready. Just reply *"hi"* anytime to continue!`
        : `Koi baat nahi ${firstName} ji! Aapki free website (${state.websiteUrl || 'https://bgos.site'}) aur report yahan saved hai. Jab bhi aage badhna ho, bas *"hi"* ya *"yes"* reply kar dijiyega!`;

    await sendAndLog({
      tenantId: input.tenantId,
      conversationDbId: session.conversationDbId,
      to: input.senderPhone,
      options: { type: 'text', message: laterMsg },
    });
    state.lastOutboundAt = new Date().toISOString();
    await saveConciergeSessionState({
      conversationDbId: session.conversationDbId,
      state,
      lastDirection: 'outbound',
      lastMessageBody: laterMsg,
      customerName: resolvedName,
    });
    return { handled: true, stage: state.stage };
  }

  // Stage 3: Attach website to Google Business Profile + offer Advanced Rank Report
  if (state.stage === 'gbp_attach_offer' && isAffirmative(cleanText, input.interactiveId)) {
    let attachedLive = false;
    if (state.gbpConnected && state.gbpTenantId && state.websiteUrl) {
      try {
        let gbpAccount: SocialAccountData | null = null;
        if (state.selectedSocialAccountId) {
          const selectedRow = await db.socialAccount
            .findUnique({ where: { id: state.selectedSocialAccountId } })
            .catch(() => null);
          if (selectedRow) {
            gbpAccount = rowToSocialAccountData(selectedRow);
          }
        }
        if (!gbpAccount) {
          gbpAccount = await prepareGoogleAccount(state.gbpTenantId);
        }
        if (gbpAccount) {
          const updateRes = await updateGoogleBusinessProfile(gbpAccount, {
            websiteUri: state.websiteUrl,
          });
          attachedLive = Boolean(
            updateRes &&
              ((updateRes.appliedMasks?.length || 0) > 0 || (updateRes as any).ok),
          );
        }
      } catch {
        attachedLive = false;
      }
    }

    const msg = attachedLive
      ? state.language === 'english'
        ? `Congratulations, ${firstName}! Your website (${state.websiteUrl}) is now attached to your Google Business Profile. 🚀\n\nI also have an *Advanced Rank Report* showing your local competitors and the exact issues holding back your rank. Want to see it?`
        : `Badhai ho ${firstName} ji! Aapki website (${state.websiteUrl}) aapke Google profile par attach ho gayi hai. 🚀\n\nAb aapki ranking aur visibility badhane ke liye mere paas ek *Advanced Rank Report* hai — jisme competitor data aur rank rokne wale issues ki jaankari hai. Kya aap ise dekhna chahenge?`
      : state.language === 'english'
        ? `Your website (${state.websiteUrl || 'https://bgos.site'}) is ready! Next, I have an *Advanced Rank Report* showing your local competitors and missing keywords. Want to see it?`
        : `Aapki website (${state.websiteUrl || 'https://bgos.site'}) ready hai! Ab mere paas ek *Advanced Rank Report* hai jisme aapke competitors aur missing keywords ki jaankari hai. Kya aap ise dekhna chahenge?`;

    await sendAndLog({
      tenantId: input.tenantId,
      conversationDbId: session.conversationDbId,
      to: input.senderPhone,
      options: {
        type: 'interactive',
        message: msg,
        interactiveButtons: [
          { id: 'concierge_report_yes', title: langButton(state.language, 'Yes, Show Report', 'Yes, Report Dikhao') },
          { id: 'concierge_report_no', title: langButton(state.language, 'Later', 'Baad mein') },
        ],
      },
    });

    state.stage = 'advanced_report_offer';
    state.lastOutboundAt = new Date().toISOString();
    await saveConciergeSessionState({
      conversationDbId: session.conversationDbId,
      state,
      lastDirection: 'outbound',
      lastMessageBody: msg,
      customerName: resolvedName,
    });
    return { handled: true, stage: state.stage };
  }

  // Stage 4: Advanced Rank Report + Competitor Callout + Keyword Work Question
  if (state.stage === 'advanced_report_offer' && isAffirmative(cleanText, input.interactiveId)) {
    const reportUrl = state.reportUrl || 'https://bgos.site/tools/gbp-audit';
    const compNames = state.auditSummary?.topCompetitors || [];
    const compLine =
      compNames.length > 0
        ? state.language === 'english'
          ? `\n\nIn ${state.city || 'your city'}, competitors like *${compNames.join('* & *')}* are currently ranking ahead of you.`
          : `\n\nWaise, ${state.city || 'aapke sheher'} mein *${compNames.join('* aur *')}* jaise competitors aapse aage rank kar rahe hain.`
        : '';

    const msg =
      state.language === 'english'
        ? `${firstName}, your advanced report & growth plan is ready here: ${reportUrl}${compLine}\n\nWant our AI Agent to work on the high-intent keywords customers are searching for?`
        : `${firstName} ji, aapki advanced report aur growth plan yahan hai: ${reportUrl}${compLine}\n\nKya aap chahte hain ki humara AI Agent un keywords par kaam kare jise log Google par search kar rahe hain?`;

    await sendAndLog({
      tenantId: input.tenantId,
      conversationDbId: session.conversationDbId,
      to: input.senderPhone,
      options: {
        type: 'interactive',
        message: msg,
        interactiveButtons: [
          { id: 'concierge_keywords_yes', title: langButton(state.language, 'Yes, Optimize', 'Yes, Optimize Karo') },
          { id: 'concierge_keywords_no', title: langButton(state.language, 'Later', 'Baad mein') },
        ],
      },
    });

    state.stage = 'keyword_pitch';
    state.lastOutboundAt = new Date().toISOString();
    await saveConciergeSessionState({
      conversationDbId: session.conversationDbId,
      state,
      lastDirection: 'outbound',
      lastMessageBody: msg,
      customerName: resolvedName,
    });
    return { handled: true, stage: state.stage };
  }

  // Stage 5: Keyword Optimization -> Already subscribed/trial gets instant action buttons; free gets checkout CTA
  if (state.stage === 'keyword_pitch' && isAffirmative(cleanText, input.interactiveId)) {
    const missingKw =
      state.auditSummary?.missingKeywords?.slice(0, 3).map((k) => `'${k}'`).join(', ') ||
      "'local services'";

    if (entitlement.entitled) {
      const unrepliedCount = await getConciergeUnrepliedReviewsCount(state.gbpTenantId);
      state.gbpSnapshot = {
        ...(state.gbpSnapshot || {}),
        unrepliedReviewCount: unrepliedCount,
      };
      const memberMsg =
        state.language === 'english'
          ? unrepliedCount > 0
            ? `Great news, ${firstName}! Your BGOS ${entitlement.isTrial ? `7-Day Trial (${entitlement.trialDaysLeft}d left)` : `${entitlement.plan} plan`} is already active. 🎉\n\nI can create today's multi-channel post or reply to your ${unrepliedCount} pending Google ${unrepliedCount === 1 ? 'review' : 'reviews'} right now:`
            : `Great news, ${firstName}! Your BGOS ${entitlement.isTrial ? `7-Day Trial (${entitlement.trialDaysLeft}d left)` : `${entitlement.plan} plan`} is already active. 🎉\n\nI can create today's multi-channel post or show your Growth Report right now:`
          : unrepliedCount > 0
            ? `Badhai ho ${firstName} ji! Aapka BGOS ${entitlement.isTrial ? `7-Day Trial (${entitlement.trialDaysLeft} din baaki)` : `${entitlement.plan} plan`} already active hai. 🎉\n\nMain aapke liye abhi aaj ki multi-channel post bana sakta hoon ya ${unrepliedCount} pending Google reviews par reply kar sakta hoon:`
            : `Badhai ho ${firstName} ji! Aapka BGOS ${entitlement.isTrial ? `7-Day Trial (${entitlement.trialDaysLeft} din baaki)` : `${entitlement.plan} plan`} already active hai. 🎉\n\nMain aapke liye abhi aaj ki multi-channel post bana sakta hoon ya aapki Growth Report dikha sakta hoon:`;

      await sendAndLog({
        tenantId: input.tenantId,
        conversationDbId: session.conversationDbId,
        to: input.senderPhone,
        options: {
          type: 'interactive',
          message: memberMsg,
          interactiveButtons: [
            { id: 'concierge_create_post', title: langButton(state.language, "Create Today's Post", 'Aaj ki Post Banao') },
            unrepliedCount > 0
              ? { id: 'concierge_reply_reviews', title: langButton(state.language, 'Reply Reviews', 'Reviews Reply') }
              : { id: 'concierge_show_report', title: langButton(state.language, 'My Report', 'Meri Report') },
          ],
        },
      });

      state.stage = 'completed';
      state.subscribed = true;
      state.lastOutboundAt = new Date().toISOString();
      await saveConciergeSessionState({
        conversationDbId: session.conversationDbId,
        state,
        lastDirection: 'outbound',
        lastMessageBody: memberMsg,
        customerName: resolvedName,
      });
      return { handled: true, stage: state.stage };
    }

    const checkoutUrl = state.gbpTenantId
      ? await createConciergeCheckoutUrl({
          tenantId: state.gbpTenantId,
          businessName: state.businessName,
          fallbackUrl: state.planUrl || 'https://bgos.site/pricing',
        })
      : state.planUrl || 'https://bgos.site/pricing';

    const msg =
      state.language === 'english'
        ? `Great decision, ${firstName}! Your report shows keywords like ${missingKw} are missing.\n\nBGOS AI Agent will add these to your description & services and automate review replies & posts to boost your rank.\n\nTap below to activate your subscription directly from WhatsApp:`
        : `Sahi faisla hai ${firstName} ji! Aapki report ke mutabiq ${missingKw} jaise keywords missing hain.\n\nHumara BGOS AI Agent in keywords ko description aur services mein add karke aapki rank sudharega.\n\nNeeche button par tap karke aap aaj hi subscription activate kar sakte hain:`;

    await sendAndLog({
      tenantId: input.tenantId,
      conversationDbId: session.conversationDbId,
      to: input.senderPhone,
      options: {
        type: 'cta_url',
        message: msg,
        interactiveFooter: 'BGOS Growth AI • Instant Activation',
        ctaUrl: {
          displayText: 'Activate Plan',
          url: checkoutUrl,
        },
      },
    });

    state.stage = 'subscription_pitch';
    state.planUrl = checkoutUrl;
    state.lastOutboundAt = new Date().toISOString();
    await saveConciergeSessionState({
      conversationDbId: session.conversationDbId,
      state,
      lastDirection: 'outbound',
      lastMessageBody: msg,
      customerName: resolvedName,
    });
    return { handled: true, stage: state.stage };
  }

  // Stage 6 / Fallback: Free-form AI Q&A + direct checkout OR quick-action suggestions when connected
  const aiRes = await handleFreeFormAiReply({
    textBody: cleanText,
    firstName,
    state,
  });

  const hasPendingReviews =
    typeof state.gbpSnapshot?.unrepliedReviewCount === 'number'
      ? state.gbpSnapshot.unrepliedReviewCount > 0
      : (state.gbpSnapshot?.reviewCount || state.auditSummary?.reviewCount || 0) > 0;

  const suggestionButtons =
    !aiRes.checkoutUrl && (state.gbpConnected || state.subscribed)
      ? [
          { id: 'concierge_create_post', title: langButton(state.language, 'Create Post', 'Post Banao') },
          ...(hasPendingReviews
            ? [{ id: 'concierge_reply_reviews', title: langButton(state.language, 'Reply Reviews', 'Reviews Reply') }]
            : []),
          (state.gbpLocations?.length || 0) > 1
            ? { id: 'concierge_switch_business', title: langButton(state.language, 'Switch Business', 'Business Badlo') }
            : { id: 'concierge_show_report', title: langButton(state.language, 'My Report', 'Meri Report') },
        ]
      : undefined;

  await sendAndLog({
    tenantId: input.tenantId,
    conversationDbId: session.conversationDbId,
    to: input.senderPhone,
    options: aiRes.checkoutUrl
      ? {
          type: 'cta_url',
          message: aiRes.text,
          ctaUrl: {
            displayText: 'View Plans & Pay',
            url: aiRes.checkoutUrl,
          },
        }
      : suggestionButtons
        ? {
            type: 'interactive',
            message: aiRes.text,
            interactiveButtons: suggestionButtons,
          }
        : { type: 'text', message: aiRes.text },
  });

  state.lastOutboundAt = new Date().toISOString();
  await saveConciergeSessionState({
    conversationDbId: session.conversationDbId,
    state,
    lastDirection: 'outbound',
    lastMessageBody: aiRes.text,
    customerName: resolvedName,
  });

  return { handled: true, stage: state.stage };
}

/**
 * Called automatically by `/api/oauth/googlebusiness/callback` once a WhatsApp
 * prospect completes 1-tap Google Business Profile OAuth.
 *   - If the Google account manages multiple verified locations, sends an
 *     interactive list ("Select Business") so the user picks one.
 *   - If 1 location, immediately runs the real GBP audit + Rank Card PNG +
 *     subdomain website.
 */
export async function onConciergeGbpConnected(params: {
  senderPhone: string;
  conciergeTenantId: string;
  userTenantId: string;
}): Promise<void> {
  const session = await loadOrCreateConciergeSession({
    senderPhone: params.senderPhone,
    tenantId: params.conciergeTenantId,
  });

  const firstName =
    (session.customerName || 'Business Owner').trim().split(/\s+/)[0] || 'Business Owner';

  // Check all connected Google Business locations (include inactive secondary locations saved during OAuth)
  const rawConnectedLocations = await db.socialAccount
    .findMany({
      where: {
        tenantId: params.userTenantId,
        platform: 'googlebusiness',
      },
      select: { id: true, accountId: true, accountName: true },
      take: 15,
    })
    .catch(() => []);

  const seenAccountIds = new Set<string>();
  const connectedLocations = rawConnectedLocations.filter((loc) => {
    const key = String(loc.accountId || loc.id);
    if (seenAccountIds.has(key)) return false;
    seenAccountIds.add(key);
    return true;
  });

  if (connectedLocations.length > 1) {
    const locations: BgosConciergeGbpLocationOption[] = connectedLocations.map((loc) => ({
      socialAccountId: loc.id,
      accountId: loc.accountId,
      accountName: loc.accountName || loc.accountId,
    }));

    const listMsg =
      session.state.language === 'english'
        ? `${firstName}, we found ${locations.length} verified businesses on your Google account. Select the one you want to audit & build a website for:`
        : `${firstName} ji, aapke Google account mein ${locations.length} verified businesses mile hain. Jiske liye report aur free website banani hai, wo select karein:`;

    await sendAndLog({
      tenantId: params.conciergeTenantId,
      conversationDbId: session.conversationDbId,
      to: params.senderPhone,
      options: {
        type: 'interactive_list',
        message: listMsg,
        interactiveList: {
          buttonText: 'Select Business',
          sections: [
            {
              title: 'Verified Google Profiles',
              rows: locations.map((loc, idx) => ({
                id: `concierge_gbp_${idx}`,
                title: loc.accountName.slice(0, 24),
                description: loc.accountId.slice(0, 72),
              })),
            },
          ],
        },
      },
    });

    await saveConciergeSessionState({
      conversationDbId: session.conversationDbId,
      state: {
        ...session.state,
        stage: 'select_gbp_location',
        gbpConnected: true,
        gbpTenantId: params.userTenantId,
        gbpLocations: locations,
        lastOutboundAt: new Date().toISOString(),
      },
      lastDirection: 'outbound',
      lastMessageBody: listMsg,
    });
    return;
  }

  const gbpAccount = await prepareGoogleAccount(params.userTenantId).catch(() => null);
  const details = gbpAccount
    ? await fetchGoogleBusinessPlaceDetails(gbpAccount, { forceRefresh: true }).catch(() => null)
    : null;

  const tenantRow = await db.tenant
    .findUnique({
      where: { id: params.userTenantId },
      select: { name: true },
    })
    .catch(() => null);

  const { candidate } = buildCandidateFromGbpDetails({
    details,
    fallbackName: gbpAccount?.accountName || tenantRow?.name || 'Your Business',
    fallbackId: gbpAccount?.accountId || `gbp_${params.userTenantId}`,
  });

  const nextState = await deliverPostGbpAuditAndWebsite({
    tenantId: params.conciergeTenantId,
    conversationDbId: session.conversationDbId,
    senderPhone: params.senderPhone,
    firstName,
    candidate,
    userTenantId: params.userTenantId,
    gbpAccount,
    state: {
      ...session.state,
      gbpConnected: true,
      gbpTenantId: params.userTenantId,
    },
  });

  await saveConciergeSessionState({
    conversationDbId: session.conversationDbId,
    state: nextState,
    lastDirection: 'outbound',
    lastMessageBody: `GBP connected, rank card & subdomain website sent for ${candidate.name}`,
  });
}

export { BGOS_CONCIERGE_CHANNEL };
