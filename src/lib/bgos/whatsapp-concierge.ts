import { db } from '@/lib/db';
import { callAI } from '@/lib/ai-client';
import { sendWhatsAppMessage, type SendWhatsAppOptions } from '@/lib/whatsapp-send';
import { prepareGoogleAccount } from '@/lib/social/google-account-helper';
import {
  fetchGoogleBusinessPlaceDetails,
  updateGoogleBusinessProfile,
} from '@/lib/social/adapters/googlebusiness';
import { buildWhatsappGbpConnectUrl } from './whatsapp-gbp-token';
import {
  BGOS_CONCIERGE_CHANNEL,
  detectConciergeLanguage,
  loadOrCreateConciergeSession,
  saveConciergeSessionState,
  type BgosConciergeBusinessCandidate,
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

function buildGbpConnectPromptPayload(params: {
  name: string;
  lang: BgosConciergeLanguage;
  connectUrl: string;
}): Omit<SendWhatsAppOptions, 'tenantId' | 'to'> {
  const displayName = params.name || 'Business Owner';
  const msg =
    params.lang === 'english'
      ? `Hi ${displayName}! I'm here to help your business get more customers from Google.\n\nTo start, tap the link below to *connect your Google Business Profile* in 1 tap:\n👉 ${params.connectUrl}\n\nAs soon as you connect, I'll automatically analyze your profile, send your *Rank Report Card*, and launch your *free subdomain website*!`
      : `Hi ${displayName}! Main aapke business ko zyada customers dilane mein madad karne ke liye yahaan hoon.\n\nShuru karne ke liye, neeche diye link par tap karke apna *Google Business Profile* 1-tap mein connect karein:\n👉 ${params.connectUrl}\n\nConnect hote hi main aapki profile analyze karke *Rank Report Card* aur aapki *free subdomain website* automatically bhej dunga!`;

  return { type: 'text', message: msg };
}

/**
 * Assign a clean unique subdomain slug on the user's connected BGOS Tenant
 * so `https://<slug>.bgos.site` resolves immediately.
 */
async function assignSubdomainSlugToTenant(
  tenantId: string,
  businessName: string,
): Promise<string> {
  const baseSlug = slugifyBusinessName(businessName);
  let chosen = baseSlug;

  try {
    const existingTenant = await db.tenant.findUnique({
      where: { id: tenantId },
      select: { slug: true },
    });

    for (let attempt = 0; attempt < 5; attempt++) {
      const conflict = await db.tenant.findFirst({
        where: { slug: chosen, NOT: { id: tenantId } },
        select: { id: true },
      });
      if (!conflict) break;
      chosen = `${baseSlug}-${randomBytes(2).toString('hex')}`;
    }

    if (existingTenant?.slug !== chosen) {
      await db.tenant.update({
        where: { id: tenantId },
        data: { slug: chosen, name: businessName },
      });
    }
  } catch {
    // Keep baseSlug if DB update hits a race; URL still works with fallback
  }

  return chosen;
}

async function deliverPostGbpAuditAndWebsite(params: {
  tenantId: string;
  conversationDbId: string;
  senderPhone: string;
  firstName: string;
  candidate: BgosConciergeBusinessCandidate;
  userTenantId: string;
  state: BgosConciergeSessionState;
}): Promise<BgosConciergeSessionState> {
  const { tenantId, conversationDbId, senderPhone, firstName, candidate, userTenantId, state } =
    params;
  const lang = state.language;

  const ackMsg =
    lang === 'english'
      ? `Awesome, ${firstName}! Connected *${candidate.name}*.\n\nAnalyzing your Google profile and preparing your Rank Report & free website...`
      : `Zaroor, ${firstName} ji! *${candidate.name}* connect ho gaya hai.\n\nAapki Google profile analyze ho rahi hai — bas kuch seconds mein aapki Rank Report aur free website ready ho jayegi...`;

  await sendAndLog({
    tenantId,
    conversationDbId,
    to: senderPhone,
    options: { type: 'text', message: ackMsg },
  });

  const [auditSummary, assignedSlug] = await Promise.all([
    runConciergeAuditAndSummary(candidate),
    assignSubdomainSlugToTenant(userTenantId, candidate.name),
  ]);

  const urls = buildConciergeUrls({
    businessName: candidate.name,
    city: candidate.city,
    senderPhone,
    slugOverride: assignedSlug,
    address: candidate.address,
    rank: auditSummary.rank,
    completion: auditSummary.completenessPct,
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
      ? `${firstName}, your report & free website are ready! 🥳\n\n• *Google Search Rank:* #${auditSummary.rank}\n• *Profile Completion:* ${auditSummary.completenessPct}%\n• *Missing gaps:* ${gapsBullet}\n• *Missing keywords:* ${auditSummary.missingKeywords.slice(0, 2).join(', ')}\n\n🌐 *Your Free Website:* ${urls.websiteUrl}\n\nShould I attach this website directly to your Google Business Profile?`
      : `${firstName} ji, aapki report aur free website ready hai! 🥳\n\n• *Google Search Rank:* #${auditSummary.rank}\n• *Profile Completion:* ${auditSummary.completenessPct}%\n• *Missing gaps:* ${gapsBullet}\n• *Missing keywords:* ${auditSummary.missingKeywords.slice(0, 2).join(', ')}\n\n🌐 *Aapki Free Website:* ${urls.websiteUrl}\n\nKya main ise aapke Google profile par attach kar doon? Isse customers direct aap tak pahunch payenge.`;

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
}): Promise<string> {
  const { textBody, firstName, state } = params;
  const biz = state.businessName || 'your business';
  const planUrl = state.planUrl || 'https://bgos.site/pricing';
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
          content: `You are BGOS Growth AI on WhatsApp helping business owner ${firstName} (${biz}). ${langInstruction} Be polite, helpful, and concise (under 75 words). Never scold or sound confused. Key facts: This WhatsApp assistant, SEO audit, and subdomain website are FREE. Full auto-optimization (AI review replies, missing keyword optimization, weekly Google posts, Geo-Grid rank tracking) starts at ₹499/mo with a 7-day free Pro trial at ${planUrl}. Current gaps: ${gaps}.`,
        },
        { role: 'user', content: textBody },
      ],
      { maxTokens: 200, temperature: 0.35 },
    );
    if (res?.content?.trim()) {
      return res.content.trim();
    }
  } catch {
    // Fallback below
  }

  return state.language === 'english'
    ? `${firstName}, this WhatsApp assistant and your free subdomain website are completely free! To activate automated Google SEO & AI review replies (7-day free trial), visit: ${planUrl}`
    : `${firstName} ji, ye WhatsApp agent aur aapki free website bilkul free hai! Automated Google SEO aur AI review replies shuru karne ke liye aap yahan 7-day free trial dekh sakte hain: ${planUrl}`;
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

  await logConciergeMessage({
    tenantId: input.tenantId,
    conversationDbId: session.conversationDbId,
    direction: 'inbound',
    content: cleanText,
    externalId: input.messageId || null,
    senderName: resolvedName,
  });

  // Opt-out handling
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

  // Stage 1: Greeting (on new conversation OR explicit "hi" / "restart" / "grow my business")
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

  // Stage 2: User tapped Start -> send 1-tap Google Business Profile connect link ONLY
  if (state.stage === 'awaiting_gbp_connect') {
    const connectUrl = buildWhatsappGbpConnectUrl({
      phone: input.senderPhone,
      name: resolvedName,
      conciergeTenantId: input.tenantId,
    });

    if (isStartButton(cleanText, input.interactiveId)) {
      const payload = buildGbpConnectPromptPayload({
        name: resolvedName,
        lang: state.language,
        connectUrl,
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

    // Strict GBP-first gate: remind user politely to connect GBP first (never create fake bgos.site/yes)
    const gateMsg =
      state.language === 'english'
        ? `To generate your real Rank Report & free subdomain website, please tap here to connect your Google Business Profile in 1 tap:\n👉 ${connectUrl}\n\nOnce connected, I'll handle everything automatically!`
        : `Aapki real Rank Report aur free subdomain website banane ke liye, pehle yahan tap karke apna *Google Business Profile* 1-tap mein connect karein:\n👉 ${connectUrl}\n\nConnect hote hi main saari details automatically bhej dunga!`;

    await sendAndLog({
      tenantId: input.tenantId,
      conversationDbId: session.conversationDbId,
      to: input.senderPhone,
      options: { type: 'text', message: gateMsg },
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
        const gbpAccount = await prepareGoogleAccount(state.gbpTenantId);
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

  // Stage 4: Advanced Rank Report + Competitor Callout + 7-Day Trial
  if (state.stage === 'advanced_report_offer' && isAffirmative(cleanText, input.interactiveId)) {
    const reportUrl = state.reportUrl || 'https://bgos.site/tools/gbp-audit';
    const planUrl = state.planUrl || 'https://bgos.site/pricing';
    const compNames = state.auditSummary?.topCompetitors || [];
    const compLine =
      compNames.length > 0
        ? state.language === 'english'
          ? `\n\nIn ${state.city || 'your city'}, competitors like *${compNames.join('* & *')}* are currently ranking ahead of you.`
          : `\n\nWaise, ${state.city || 'aapke sheher'} mein *${compNames.join('* aur *')}* jaise competitors aapse aage rank kar rahe hain.`
        : '';

    const msg =
      state.language === 'english'
        ? `${firstName}, your advanced report & growth plan is ready here: ${reportUrl}${compLine}\n\nBGOS AI Agent can auto-optimize your profile, add high-intent keywords, and boost calls. Activate your 7-day free trial:\n👉 ${planUrl}`
        : `${firstName} ji, aapki advanced report aur growth plan yahan hai: ${reportUrl}${compLine}\n\nHumara BGOS AI Agent aapke profile ko auto-optimize karega, sahi keywords add karega aur ranking badhayega.\n\nAap yahan se 7-day free Pro trial shuru kar sakte hain: ${planUrl}`;

    await sendAndLog({
      tenantId: input.tenantId,
      conversationDbId: session.conversationDbId,
      to: input.senderPhone,
      options: { type: 'text', message: msg },
    });

    state.stage = 'subscription_pitch';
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

  // Stage 5 / Fallback: Free-form AI Q&A
  const aiReply = await handleFreeFormAiReply({
    textBody: cleanText,
    firstName,
    state,
  });
  await sendAndLog({
    tenantId: input.tenantId,
    conversationDbId: session.conversationDbId,
    to: input.senderPhone,
    options: { type: 'text', message: aiReply },
  });

  state.lastOutboundAt = new Date().toISOString();
  await saveConciergeSessionState({
    conversationDbId: session.conversationDbId,
    state,
    lastDirection: 'outbound',
    lastMessageBody: aiReply,
    customerName: resolvedName,
  });

  return { handled: true, stage: state.stage };
}

/**
 * Called automatically by `/api/oauth/googlebusiness/callback` once a WhatsApp
 * prospect completes 1-tap Google Business Profile OAuth. Pulls their live
 * GBP details, runs the audit, creates their subdomain website, and sends
 * their Rank Report Card + Website + Attach button straight to WhatsApp.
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
