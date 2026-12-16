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
  replyToGoogleBusinessReview,
  updateGoogleBusinessProfile,
} from '@/lib/social/adapters/googlebusiness';
import type { SocialAccountData } from '@/lib/social/types';
import { resolveConciergeEntitlement } from './whatsapp-concierge-entitlement';
import {
  BGOS_CONCIERGE_CHANNEL,
  detectConciergeLanguage,
  loadOrCreateConciergeSession,
  saveConciergeSessionState,
  type BgosConciergeAuditSummary,
  type BgosConciergeBusinessCandidate,
  type BgosConciergeGbpLocationOption,
  type BgosConciergeLanguage,
  type BgosConciergeSessionState,
} from './whatsapp-concierge-state';
import {
  buildConciergeUrls,
  runConciergeAuditAndSummary,
  slugifyBusinessName,
} from './whatsapp-concierge-audit';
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
    await db.inboxMessage.create({
      data: {
        tenantId: params.tenantId,
        conversationId: params.conversationDbId,
        channel: 'whatsapp',
        direction: params.direction,
        senderName:
          params.senderName ||
          (params.direction === 'outbound' ? 'BGOS Growth AI' : 'Prospect'),
        content: params.content,
        messageType: 'text',
        externalId: params.externalId || undefined,
        status: params.direction === 'outbound' ? 'sent' : 'delivered',
      },
    });
  } catch {
    // Non-fatal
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
      website: `https://${chosen}.bgos.site`,
    };
    if (locationMeta?.locationId) settingsObj.activeGbpLocationId = locationMeta.locationId;
    settingsObj.activeGbpTitle = businessName;
    if (locationMeta?.address) settingsObj.activeGbpAddress = locationMeta.address;
    if (locationMeta?.city) settingsObj.activeGbpCity = locationMeta.city;
    if (locationMeta?.category) settingsObj.activeGbpCategory = locationMeta.category;
    if (locationMeta?.placeId) settingsObj.activeGbpPlaceId = locationMeta.placeId;

    const needsUpdate =
      !existingTenant ||
      existingTenant.slug !== chosen ||
      existingTenant.publicSlug !== chosen ||
      existingTenant.publicProfileEnabled !== true ||
      existingTenant.signupMode !== 'bgos' ||
      Boolean(locationMeta?.locationId);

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

  // Run real GBP Audit + live Reviews + Places competitor lookup + subdomain slug in parallel
  const [placesAudit, realAudit, liveReviews, assignedSlug] = await Promise.all([
    runConciergeAuditAndSummary(candidate),
    computeGbpAudit(userTenantId).catch(() => null),
    gbpAccount ? fetchGoogleBusinessReviews(gbpAccount).catch(() => null) : Promise.resolve(null),
    assignSubdomainSlugToTenant(userTenantId, candidate.name, {
      locationId: gbpAccount?.accountId,
      address: candidate.address,
      city: candidate.city,
      category: candidate.category,
      phone: candidate.phone,
      placeId: candidate.placeId,
    }),
  ]);

  const realRating =
    typeof liveReviews?.averageRating === 'number' && liveReviews.averageRating > 0
      ? liveReviews.averageRating
      : candidate.rating ?? placesAudit.rating;
  const realReviews =
    typeof liveReviews?.totalReviewCount === 'number' && liveReviews.totalReviewCount > 0
      ? liveReviews.totalReviewCount
      : candidate.reviewCount ?? placesAudit.reviewCount;

  let replyPct = placesAudit.replyPct ?? 0;
  if (liveReviews?.reviews?.length) {
    const replied = liveReviews.reviews.filter((r) => Boolean(r.reviewReply?.comment)).length;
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

  const realMissingGaps = realAudit?.findings?.length
    ? realAudit.findings
        .filter((f) => f.status === 'critical' || f.status === 'warning')
        .slice(0, 4)
        .map((f) => f.title)
    : placesAudit.missingGaps;

  const auditSummary: BgosConciergeAuditSummary = {
    rank: placesAudit.rank,
    completenessPct,
    seoScore,
    replyPct,
    rating: realRating,
    reviewCount: realReviews,
    missingGaps: realMissingGaps.length ? realMissingGaps : placesAudit.missingGaps,
    missingKeywords: placesAudit.missingKeywords,
    topCompetitors: placesAudit.topCompetitors,
  };

  const urls = buildConciergeUrls({
    businessName: candidate.name,
    city: candidate.city,
    senderPhone,
    slugOverride: assignedSlug,
    address: candidate.address,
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
      : 'Keywords & weekly updates';

  // 2. Send Text Rank Summary + Live Subdomain Website + 1-Tap Attach Offer
  const summaryMsg =
    lang === 'english'
      ? `${firstName}, your report & free website are ready! 🥳\n\n• *Google Search Rank:* #${auditSummary.rank}\n• *Profile Completion:* ${auditSummary.completenessPct}%\n• *Reviews:* ${auditSummary.rating ? `${auditSummary.rating.toFixed(1)}/5 (${auditSummary.reviewCount})` : `${auditSummary.reviewCount} reviews`}\n• *Missing gaps:* ${gapsBullet}\n\n🌐 *Your Free Website:* ${urls.websiteUrl}\n\nShould I attach this website directly to your Google Business Profile?`
      : `${firstName} ji, aapki report aur free website ready hai! 🥳\n\n• *Google Search Rank:* #${auditSummary.rank}\n• *Profile Completion:* ${auditSummary.completenessPct}%\n• *Reviews:* ${auditSummary.rating ? `${auditSummary.rating.toFixed(1)}/5 (${auditSummary.reviewCount})` : `${auditSummary.reviewCount} reviews`}\n• *Missing gaps:* ${gapsBullet}\n\n🌐 *Aapki Free Website:* ${urls.websiteUrl}\n\nKya main ise aapke Google profile par attach kar doon? Isse customers direct aap tak pahunch payenge.`;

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
    businessName: candidate.name,
    city: candidate.city,
    placeId: candidate.placeId,
    gbpConnected: true,
    gbpTenantId: userTenantId,
    selectedSocialAccountId: gbpAccount?.id || state.selectedSocialAccountId,
    gbpLocations: state.gbpLocations,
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

  const gaps = state.auditSummary?.missingGaps?.join(', ') || 'keywords, photos, and reviews';
  const langInstruction =
    state.language === 'english'
      ? 'Reply in warm, concise English.'
      : 'Reply in warm, polite Hinglish (Romanized Hindi + English, using "ji").';

  try {
    const res = await callAI(
      [
        {
          role: 'system',
          content: `You are BGOS Growth AI on WhatsApp helping business owner ${firstName} (${biz}). ${langInstruction} Be polite, helpful, and concise (under 75 words). Never scold or sound confused. Key facts: This WhatsApp assistant, SEO audit, and subdomain website are FREE. Full auto-optimization starts at ₹499/mo at ${fallbackPlanUrl}. Current gaps: ${gaps}.`,
        },
        { role: 'user', content: textBody },
      ],
      { maxTokens: 200, temperature: 0.35 },
    );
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

  const biz = state.businessName || accounts[0].accountName || 'Our Business';
  const city = state.city || '';
  let draftCaption = '';
  try {
    const aiRes = await callAI(
      [
        {
          role: 'system',
          content: `Write a short, engaging social media post (max 65 words + 3 relevant hashtags) for local business "${biz}"${city ? ` in ${city}` : ''}. Topic: ${topicOrCaption || 'daily customer offer & quality service'}. Output ONLY the post caption.`,
        },
        { role: 'user', content: topicOrCaption || `Create today's post for ${biz}` },
      ],
      { maxTokens: 160, temperature: 0.6 },
    );
    draftCaption = aiRes?.content?.trim() || '';
  } catch {
    draftCaption = '';
  }

  if (!draftCaption) {
    draftCaption = `Visit ${biz}${city ? ` in ${city}` : ''} today for trusted quality and great service! Book or call us directly. #${slugifyBusinessName(biz).replace(/-/g, '')} #LocalBusiness`;
  }

  const targets = accounts.map((a) => ({
    platform: a.platform,
    socialAccountId: a.id,
    accountName: a.accountName || a.platform,
  }));
  const channelLabels = Array.from(new Set(targets.map((t) => t.platform))).join(', ');

  const previewMsg =
    state.language === 'english'
      ? `✨ *Post Draft Ready*\n\n${draftCaption}\n\n📣 *Channels:* ${channelLabels}\n\nPublish this across all connected channels now?`
      : `✨ *Aaj ki Post Ready hai*\n\n${draftCaption}\n\n📣 *Channels:* ${channelLabels}\n\nKya main ise abhi sabhi connected channels par publish kar doon?`;

  await sendAndLog({
    tenantId,
    conversationDbId,
    to: senderPhone,
    options: {
      type: 'interactive',
      message: previewMsg,
      interactiveButtons: [
        { id: 'concierge_publish_post_yes', title: langButton(state.language, 'Publish Now', 'Publish Karo') },
        { id: 'concierge_publish_post_no', title: langButton(state.language, 'Cancel', 'Cancel') },
      ],
    },
  });

  return {
    ...state,
    stage: 'post_preview',
    pendingPost: {
      caption: draftCaption,
      mediaUrls: mediaUrl ? [mediaUrl] : [],
      targets,
    },
    lastOutboundAt: new Date().toISOString(),
  };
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

  const unreplied = (reviewsRes?.reviews || []).filter((r) => !r.reviewReply?.comment);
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
    return { ...state, lastOutboundAt: new Date().toISOString() };
  }

  const targetReview = unreplied[0];
  const reviewerName = targetReview.reviewer?.displayName || 'Customer';
  const ratingMap: Record<string, number> = { ONE: 1, TWO: 2, THREE: 3, FOUR: 4, FIVE: 5 };
  const starRating = ratingMap[String(targetReview.starRating || 'FIVE').toUpperCase()] || 5;
  const comment = targetReview.comment || `${starRating}-star rating`;

  let suggestedReply = '';
  try {
    const aiRes = await callAI(
      [
        {
          role: 'system',
          content: `Write a polite, warm Google review reply (max 45 words) from "${state.businessName || 'our business'}" to ${reviewerName} who left a ${starRating}-star review: "${comment}". Output ONLY the reply.`,
        },
        { role: 'user', content: 'Draft review reply' },
      ],
      { maxTokens: 120, temperature: 0.4 },
    );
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

  await logConciergeMessage({
    tenantId: input.tenantId,
    conversationDbId: session.conversationDbId,
    direction: 'inbound',
    content: cleanText,
    externalId: input.messageId || null,
    senderName: resolvedName,
  });

  // Publish pending multi-channel post on confirmation
  if (
    state.stage === 'post_preview' &&
    state.pendingPost &&
    isAffirmative(cleanText, input.interactiveId) &&
    state.gbpTenantId
  ) {
    const postRow = await db.socialPost.create({
      data: {
        tenantId: state.gbpTenantId,
        content: state.pendingPost.caption,
        mediaUrls: JSON.stringify(state.pendingPost.mediaUrls || []),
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

    await publishPost(postRow.id).catch(() => null);
    const channels = Array.from(new Set(state.pendingPost.targets.map((t) => t.platform))).join(', ');
    const doneMsg =
      state.language === 'english'
        ? `🚀 Published your post to *${channels}*! Want to reply to any pending Google reviews next?`
        : `🚀 Aapki post *${channels}* par publish ho gayi hai! Kya main aapke pending Google reviews check karoon?`;

    await sendAndLog({
      tenantId: input.tenantId,
      conversationDbId: session.conversationDbId,
      to: input.senderPhone,
      options: {
        type: 'interactive',
        message: doneMsg,
        interactiveButtons: [
          { id: 'concierge_reply_reviews', title: langButton(state.language, 'Reply Reviews', 'Reviews Dekho') },
          { id: 'concierge_create_post', title: langButton(state.language, 'New Post', 'Nayi Post') },
        ],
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
    input.interactiveId === 'concierge_create_post' ||
    Boolean(input.mediaUrl) ||
    /\b(create post|new post|make post|post today|aaj ki post|social post)\b/i.test(cleanText)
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
        ? {
            id: row.id,
            tenantId: row.tenantId,
            platform: 'googlebusiness',
            accountId: row.accountId,
            accountName: row.accountName || chosen.accountName,
            accessToken: row.accessToken ? decryptToken(row.accessToken) : '',
            refreshToken: row.refreshToken ? decryptToken(row.refreshToken) : undefined,
            tokenExpiry: row.tokenExpiry || undefined,
            metadataJson: row.metadataJson || undefined,
          }
        : await prepareGoogleAccount(state.gbpTenantId).catch(() => null);

      const details = gbpAccount
        ? await fetchGoogleBusinessPlaceDetails(gbpAccount, { forceRefresh: true }).catch(() => null)
        : null;

      const bizName = details?.title || chosen.accountName || 'Your Business';
      const city = details?.city || 'India';
      const candidate: BgosConciergeBusinessCandidate = {
        placeId: details?.placeId || chosen.accountId,
        name: bizName,
        address: details?.address || city,
        city,
        category: details?.category || 'Local Business',
        rating: typeof details?.rating === 'number' ? details.rating : null,
        reviewCount: typeof details?.reviewCount === 'number' ? details.reviewCount : 0,
        phone: details?.phone || undefined,
        websiteUri: details?.websiteUri || undefined,
        photosCount: typeof details?.photoCount === 'number' ? details.photoCount : 0,
      };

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
        lastMessageBody: `Selected GBP location ${bizName}`,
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
            gbpAccount = {
              id: selectedRow.id,
              tenantId: selectedRow.tenantId,
              platform: 'googlebusiness',
              accountId: selectedRow.accountId,
              accountName: selectedRow.accountName || '',
              accessToken: selectedRow.accessToken ? decryptToken(selectedRow.accessToken) : '',
              refreshToken: selectedRow.refreshToken ? decryptToken(selectedRow.refreshToken) : undefined,
              tokenExpiry: selectedRow.tokenExpiry || undefined,
              metadataJson: selectedRow.metadataJson || undefined,
            };
          }
        }
        if (!gbpAccount) {
          gbpAccount = await prepareGoogleAccount(state.gbpTenantId);
        }
        if (gbpAccount) {
          const updateRes = await updateGoogleBusinessProfile(gbpAccount, {
            websiteUri: state.websiteUrl,
          });
          attachedLive = Boolean(updateRes?.ok);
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
      const memberMsg =
        state.language === 'english'
          ? `Great news, ${firstName}! Your BGOS ${entitlement.isTrial ? `7-Day Trial (${entitlement.trialDaysLeft}d left)` : `${entitlement.plan} plan`} is already active. 🎉\n\nI can create today's multi-channel post or reply to your pending Google reviews right now:`
          : `Badhai ho ${firstName} ji! Aapka BGOS ${entitlement.isTrial ? `7-Day Trial (${entitlement.trialDaysLeft} din baaki)` : `${entitlement.plan} plan`} already active hai. 🎉\n\nMain aapke liye abhi aaj ki multi-channel post bana sakta hoon ya pending Google reviews par reply kar sakta hoon:`;

      await sendAndLog({
        tenantId: input.tenantId,
        conversationDbId: session.conversationDbId,
        to: input.senderPhone,
        options: {
          type: 'interactive',
          message: memberMsg,
          interactiveButtons: [
            { id: 'concierge_create_post', title: langButton(state.language, "Create Today's Post", 'Aaj ki Post Banao') },
            { id: 'concierge_reply_reviews', title: langButton(state.language, 'Reply Reviews', 'Reviews Reply') },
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

  // Stage 6 / Fallback: Free-form AI Q&A + direct checkout button on pricing questions
  const aiRes = await handleFreeFormAiReply({
    textBody: cleanText,
    firstName,
    state,
  });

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

  const bizName =
    details?.title ||
    gbpAccount?.accountName ||
    tenantRow?.name ||
    'Your Business';
  const city = details?.city || 'India';

  const candidate: BgosConciergeBusinessCandidate = {
    placeId: details?.placeId || gbpAccount?.accountId || `gbp_${params.userTenantId}`,
    name: bizName,
    address: details?.address || city,
    city,
    category: details?.category || 'Local Business',
    rating: typeof details?.rating === 'number' ? details.rating : null,
    reviewCount: typeof details?.reviewCount === 'number' ? details.reviewCount : 0,
    phone: details?.phone || undefined,
    websiteUri: details?.websiteUri || undefined,
    photosCount: typeof details?.photoCount === 'number' ? details.photoCount : 0,
  };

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
    lastMessageBody: `GBP connected, rank card & subdomain website sent for ${bizName}`,
  });
}

export { BGOS_CONCIERGE_CHANNEL };
