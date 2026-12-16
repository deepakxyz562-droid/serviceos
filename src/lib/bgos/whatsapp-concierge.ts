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
  searchBusinessesForConcierge,
} from './whatsapp-concierge-audit';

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
  return /^(yes|yeah|yep|yup|haan|han|ha|ji|ok|okay|sure|karo|kardo|kar do|shuru|start|update|banao|banaiye)\b/i.test(
    lower,
  );
}

function isGreetingTrigger(text: string): boolean {
  const lower = (text || '').trim().toLowerCase();
  return (
    lower.includes('grow my business') ||
    lower.includes('grow business') ||
    /^(hi|hello|hey|namaste|namaskar|start|help|menu)\b/i.test(lower)
  );
}

function isStartButton(text: string, interactiveId?: string): boolean {
  if (interactiveId === 'concierge_start_hinglish' || interactiveId === 'concierge_start_english') {
    return true;
  }
  const lower = (text || '').trim().toLowerCase();
  return /^(shuru karte hain|let'?s start|start now|begin)\b/i.test(lower);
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
        senderName: params.senderName || (params.direction === 'outbound' ? 'BGOS Growth AI' : 'Prospect'),
        content: params.content,
        messageType: 'text',
        externalId: params.externalId || undefined,
        status: params.direction === 'outbound' ? 'sent' : 'delivered',
      },
    });
  } catch {
    // Non-fatal: logging failure must never block reply delivery.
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

function buildGreetingPayload(lang: BgosConciergeLanguage): Omit<SendWhatsAppOptions, 'tenantId' | 'to'> {
  const body =
    lang === 'english'
      ? `Hello Business Owner 👋\n\nWant up to 200% more calls from Google? BGOS gives you these 4 things instantly & completely FREE ⬇️\n\n1️⃣ Free SEO Audit\n2️⃣ Your Own Website (Forever Free)\n3️⃣ Free AI Reply to Google Reviews\n4️⃣ Google Review QR Code to get more reviews\n\n🚀 Built with BGOS AI — helping local businesses win more calls from Google Maps!\n\nShould we start?`
      : `Hello Business Owner 👋\n\nWant up to 200% more calls from Google? Hum aapko ye 4 cheezein instantly & completely FREE dete hain ⬇️\n\n1️⃣ Free SEO Audit\n2️⃣ Your Own Website (Forever Free)\n3️⃣ Free AI reply to Google reviews\n4️⃣ Google Review QR Code to increase reviews\n\n🚀 Built by BGOS AI — helping local businesses get more calls from Google Maps!\n\nShould we start?`;

  return {
    type: 'interactive',
    message: body,
    interactiveButtons: [
      { id: 'concierge_start_hinglish', title: 'Shuru karte hain' },
      { id: 'concierge_start_english', title: "Let's Start" },
    ],
  };
}

function buildBusinessPromptPayload(params: {
  name: string;
  lang: BgosConciergeLanguage;
  connectUrl: string;
}): Omit<SendWhatsAppOptions, 'tenantId' | 'to'> {
  const displayName = params.name || 'Business Owner';
  const msg =
    params.lang === 'english'
      ? `Hi ${displayName}! I'm here to help your business get more customers from Google.\n\nTo start, tap below to *connect your Google Business Profile* in 1 click:\n👉 ${params.connectUrl}\n\nOnce connected, I'll automatically generate your live SEO Rank Report, free website, and easy fixes!\n\n_(No Google login handy right now? Just reply with your *Business Name, City* e.g. *Abc Kirana, Patna*.)_`
      : `Hi ${displayName}! Main aapke business ko zyada customers dilane mein madad karne ke liye yahaan hoon.\n\nShuru karne ke liye, neeche diye link se apna *Google Business Profile* 1-click mein connect karein:\n👉 ${params.connectUrl}\n\nConnect hote hi main aapki live Rank Report, free website aur FREE fixes automatically bhej dunga!\n\n_(Agar abhi Google login available nahi hai, toh aap apna *Business Name, City* bhi reply kar sakte hain — jaise: *Abc Kirana, Patna*.)_`;

  return { type: 'text', message: msg };
}

async function deliverAuditAndWebsiteOffer(params: {
  tenantId: string;
  conversationDbId: string;
  senderPhone: string;
  firstName: string;
  candidate: BgosConciergeBusinessCandidate;
  state: BgosConciergeSessionState;
}): Promise<BgosConciergeSessionState> {
  const { tenantId, conversationDbId, senderPhone, firstName, candidate, state } = params;
  const lang = state.language;

  const ackMsg =
    lang === 'english'
      ? `Sure, ${firstName}! Got the details for *${candidate.name}*.\n\nYour business rank report is getting ready in the background.\n\nMeanwhile, should I generate a free website for you? It helps build customer trust.`
      : `Zaroor, ${firstName}! *${candidate.name}* ki details mil gayi hain.\n\nAapki business report background mein ready ho rahi hai.\n\nTab tak, kya main aapke liye ek free website generate karoon? Isse customers ka trust badhta hai.`;

  await sendAndLog({
    tenantId,
    conversationDbId,
    to: senderPhone,
    options: { type: 'text', message: ackMsg },
  });

  const [auditSummary, urls] = await Promise.all([
    runConciergeAuditAndSummary(candidate),
    Promise.resolve(
      buildConciergeUrls({
        businessName: candidate.name,
        city: candidate.city,
        senderPhone,
      }),
    ),
  ]);

  const gapsBullet =
    auditSummary.missingGaps.length > 0
      ? auditSummary.missingGaps.join(', ')
      : 'Keywords & weekly updates';

  const reportMsg =
    lang === 'english'
      ? `📊 *Here's your personalized Rank Report*\n\n${firstName}, your report is ready! *${candidate.name}* is currently around rank *#${auditSummary.rank}* on Google — which means many local customers aren't seeing you on Page 1.\n\n• Profile completeness: *${auditSummary.completenessPct}%*\n• Missing signals: *${gapsBullet}*\n• Missing keywords: *${auditSummary.missingKeywords.slice(0, 2).join(', ')}*\n\nShould I create a *free website* for you so your trust and ranking improve?`
      : `📊 *Here's your personalized Rank Report*\n\n${firstName} ji, aapki report ready hai! *${candidate.name}* Google par abhi lagbhag *#${auditSummary.rank}* rank par hai — iska matlab bahut saare customers aapko top results mein nahi dekh paa rahe.\n\n• Profile sirf *${auditSummary.completenessPct}%* complete hai\n• Missing gaps: *${gapsBullet}*\n• Missing keywords: *${auditSummary.missingKeywords.slice(0, 2).join(', ')}*\n\nKya main aapke liye ek *free website* banau taaki trust aur ranking behtar ho sake?`;

  await sendAndLog({
    tenantId,
    conversationDbId,
    to: senderPhone,
    options: {
      type: 'interactive',
      message: reportMsg,
      interactiveButtons: [
        { id: 'concierge_website_yes', title: lang === 'english' ? 'Yes, Create Website' : 'Yes, Website Banao' },
        { id: 'concierge_website_no', title: lang === 'english' ? 'Later' : 'Baad mein' },
      ],
    },
  });

  return {
    ...state,
    stage: 'website_offer',
    businessName: candidate.name,
    city: candidate.city,
    placeId: candidate.placeId,
    websiteSlug: urls.websiteSlug,
    websiteUrl: urls.websiteUrl,
    reportUrl: urls.reportUrl,
    planUrl: urls.planUrl,
    auditSummary,
    candidates: undefined,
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
      ? 'Reply in clear, friendly English.'
      : 'Reply in natural, friendly Hinglish (Romanized Hindi + English, polite with "ji").';

  try {
    const res = await callAI(
      [
        {
          role: 'system',
          content: `You are BGOS Growth AI on WhatsApp helping local business owner ${firstName} (${biz}). ${langInstruction} Keep replies under 90 words, WhatsApp-friendly (short paragraphs/bullets). Key facts: This WhatsApp assistant & basic free website/audit are FREE. Full auto-optimization (AI review replies, keyword & description optimization, weekly Google posts, Geo-Grid rank tracking) starts at ₹499/mo (Starter) with a 7-day free Pro trial at ${planUrl}. Current profile gaps for ${biz}: ${gaps}. Never invent fake numbers.`,
        },
        { role: 'user', content: textBody },
      ],
      { maxTokens: 220, temperature: 0.4 },
    );
    if (res?.content?.trim()) {
      return res.content.trim();
    }
  } catch {
    // Fallback below if AI provider is unavailable
  }

  return state.language === 'english'
    ? `${firstName}, this WhatsApp assistant and your free website are completely free. For full Google Profile auto-optimization and AI review replies, you can activate your 7-day free Pro trial here: ${planUrl}`
    : `${firstName} ji, ye WhatsApp agent aur free website bilkul free hai. Full Google Profile auto-optimization aur AI review replies ke liye aap yahan se 7-day free trial start kar sakte hain: ${planUrl}`;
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

  // Idempotency check on WhatsApp message ID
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

  const firstName = (input.senderName || 'Business Owner').trim().split(/\s+/)[0] || 'Business Owner';
  let state: BgosConciergeSessionState = {
    ...session.state,
    language:
      input.interactiveId === 'concierge_start_english'
        ? 'english'
        : input.interactiveId === 'concierge_start_hinglish'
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
    senderName: input.senderName || input.senderPhone,
  });

  // Opt-out handling
  if (/^(stop|unsubscribe|opt out|band karo)\b/i.test(cleanText)) {
    state.optedOut = true;
    state.stage = 'completed';
    await sendAndLog({
      tenantId: input.tenantId,
      conversationDbId: session.conversationDbId,
      to: input.senderPhone,
      options: {
        type: 'text',
        message:
          state.language === 'english'
            ? 'Got it — we have paused automated updates. Message us anytime if you want help growing your business!'
            : 'Theek hai ji — humne automated messages band kar diye hain. Jab bhi zaroorat ho, aap humein message kar sakte hain!',
      },
    });
    state.lastOutboundAt = new Date().toISOString();
    await saveConciergeSessionState({
      conversationDbId: session.conversationDbId,
      state,
      lastDirection: 'outbound',
      lastMessageBody: cleanText,
      customerName: input.senderName,
    });
    return { handled: true, stage: state.stage };
  }

  // Stage 1: Greeting
  if (session.isNew || (state.stage === 'greeting' && isGreetingTrigger(cleanText))) {
    const payload = buildGreetingPayload(state.language);
    await sendAndLog({
      tenantId: input.tenantId,
      conversationDbId: session.conversationDbId,
      to: input.senderPhone,
      options: payload,
    });
    state.stage = 'awaiting_business';
    state.lastOutboundAt = new Date().toISOString();
    await saveConciergeSessionState({
      conversationDbId: session.conversationDbId,
      state,
      lastDirection: 'outbound',
      lastMessageBody: payload.message,
      customerName: input.senderName,
    });
    return { handled: true, stage: state.stage };
  }

  // Stage 2: User tapped "Shuru karte hain" / "Let's Start"
  if (state.stage === 'awaiting_business' && isStartButton(cleanText, input.interactiveId)) {
    const connectUrl = buildWhatsappGbpConnectUrl({
      phone: input.senderPhone,
      name: input.senderName || firstName,
      conciergeTenantId: input.tenantId,
    });
    const payload = buildBusinessPromptPayload({
      name: input.senderName || firstName,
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
      customerName: input.senderName,
    });
    return { handled: true, stage: state.stage };
  }

  // Stage 2b: User typed Business Name & City -> search Google Places
  if (state.stage === 'awaiting_business') {
    const candidates = await searchBusinessesForConcierge(cleanText);
    if (candidates.length === 0) {
      const retryMsg =
        state.language === 'english'
          ? `I couldn't find a matching Google listing for "${cleanText}". Please reply with your exact *Business Name, City* (e.g. *Abc Kirana, Patna*).`
          : `Mujhe "${cleanText}" ke liye Google listing nahi mili. Kripya apna exact *Business Name, City* likh kar bhejein (jaise: *Abc Kirana, Patna*).`;
      await sendAndLog({
        tenantId: input.tenantId,
        conversationDbId: session.conversationDbId,
        to: input.senderPhone,
        options: { type: 'text', message: retryMsg },
      });
      state.lastOutboundAt = new Date().toISOString();
      await saveConciergeSessionState({
        conversationDbId: session.conversationDbId,
        state,
        lastDirection: 'outbound',
        lastMessageBody: retryMsg,
      });
      return { handled: true, stage: state.stage };
    }

    if (candidates.length === 1) {
      state = await deliverAuditAndWebsiteOffer({
        tenantId: input.tenantId,
        conversationDbId: session.conversationDbId,
        senderPhone: input.senderPhone,
        firstName,
        candidate: candidates[0],
        state,
      });
      await saveConciergeSessionState({
        conversationDbId: session.conversationDbId,
        state,
        lastDirection: 'outbound',
        lastMessageBody: `Audit sent for ${candidates[0].name}`,
      });
      return { handled: true, stage: state.stage };
    }

    // Multiple matches -> send interactive list picker
    const listMsg =
      state.language === 'english'
        ? `I found ${candidates.length} matching listings. Tap below to select your business:`
        : `Mujhe ${candidates.length} matching businesses mile hain. Neeche button se apna business select karein:`;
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
              title: 'Google Business Listings',
              rows: candidates.map((c, idx) => ({
                id: `concierge_biz_${idx}`,
                title: c.name.slice(0, 24),
                description: (c.address || c.city).slice(0, 72),
              })),
            },
          ],
        },
      },
    });
    state.stage = 'select_business';
    state.candidates = candidates;
    state.lastOutboundAt = new Date().toISOString();
    await saveConciergeSessionState({
      conversationDbId: session.conversationDbId,
      state,
      lastDirection: 'outbound',
      lastMessageBody: listMsg,
    });
    return { handled: true, stage: state.stage };
  }

  // Stage 3: Business selected from interactive list or numeric reply
  if (state.stage === 'select_business' && state.candidates?.length) {
    let selectedIdx = -1;
    if (input.interactiveId?.startsWith('concierge_biz_')) {
      selectedIdx = Number(input.interactiveId.replace('concierge_biz_', ''));
    } else if (/^[1-5]$/.test(cleanText)) {
      selectedIdx = Number(cleanText) - 1;
    } else {
      selectedIdx = state.candidates.findIndex(
        (c) => c.name.toLowerCase() === cleanText.toLowerCase(),
      );
    }

    const picked = state.candidates[selectedIdx >= 0 ? selectedIdx : 0];
    state = await deliverAuditAndWebsiteOffer({
      tenantId: input.tenantId,
      conversationDbId: session.conversationDbId,
      senderPhone: input.senderPhone,
      firstName,
      candidate: picked,
      state,
    });
    await saveConciergeSessionState({
      conversationDbId: session.conversationDbId,
      state,
      lastDirection: 'outbound',
      lastMessageBody: `Audit sent for ${picked.name}`,
    });
    return { handled: true, stage: state.stage };
  }

  // Stage 4: Free Website Offer -> generate bgos.site/<slug>
  if (state.stage === 'website_offer' && isAffirmative(cleanText, input.interactiveId)) {
    const generatingMsg =
      state.language === 'english'
        ? `${firstName}, your free website is being generated. Just a moment...`
        : `${firstName} ji, aapki free website generate ho rahi hai. Bas ek minute...`;
    await sendAndLog({
      tenantId: input.tenantId,
      conversationDbId: session.conversationDbId,
      to: input.senderPhone,
      options: { type: 'text', message: generatingMsg },
    });

    const websiteUrl =
      state.websiteUrl ||
      buildConciergeUrls({
        businessName: state.businessName || 'my-business',
        city: state.city || 'India',
        senderPhone: input.senderPhone,
      }).websiteUrl;

    const readyMsg =
      state.language === 'english'
        ? `${firstName}, your website is ready! 🥳\n\nLink: ${websiteUrl}\n\nThis boosts customer trust right away. Should I help attach it to your Google Business Profile?`
        : `${firstName} ji, aapki website ready hai! 🥳\n\nLink: ${websiteUrl}\n\nIsse aapke business ki credibility badhegi. Kya main ise aapke Google profile par attach karne mein madad karoon?`;

    await sendAndLog({
      tenantId: input.tenantId,
      conversationDbId: session.conversationDbId,
      to: input.senderPhone,
      options: {
        type: 'interactive',
        message: readyMsg,
        interactiveButtons: [
          { id: 'concierge_attach_yes', title: langButton(state.language, 'Yes, Attach to Google', 'Yes, Attach Karo') },
          { id: 'concierge_attach_no', title: langButton(state.language, 'Later', 'Baad mein') },
        ],
      },
    });

    state.websiteUrl = websiteUrl;
    state.stage = 'gbp_attach_offer';
    state.lastOutboundAt = new Date().toISOString();
    await saveConciergeSessionState({
      conversationDbId: session.conversationDbId,
      state,
      lastDirection: 'outbound',
      lastMessageBody: readyMsg,
    });
    return { handled: true, stage: state.stage };
  }

  // Stage 5: Attach website to Google Business Profile + offer Advanced Rank Report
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

    const connectUrl = buildWhatsappGbpConnectUrl({
      phone: input.senderPhone,
      name: input.senderName || firstName,
      conciergeTenantId: input.tenantId,
    });
    const msg = attachedLive
      ? state.language === 'english'
        ? `Congratulations! Your website (${state.websiteUrl}) is now attached to your Google Business Profile. 🚀\n\nNext, I have an *Advanced Rank Report* showing your local competitors and the exact issues holding back your rank. Want to see it?`
        : `Badhai ho! Aapki website (${state.websiteUrl}) aapke Google profile par attach ho gayi hai. 🚀\n\nAb aapki ranking aur visibility badhane ke liye mere paas ek *Advanced Rank Report* hai — jisme competitor data aur rank rokne wale issues ki jaankari hai. Kya aap ise dekhna chahenge?`
      : state.language === 'english'
        ? `Tap here to link your Google Business Profile in 1 click so BGOS can publish ${state.websiteUrl || 'your website'} directly: ${connectUrl}\n\nMeanwhile, I also have an *Advanced Rank Report* showing your local competitors and the exact issues holding back your rank. Want to see it?`
        : `Apne Google profile par ${state.websiteUrl || 'website'} attach karne ke liye yahan 1-click Google connect karein: ${connectUrl}\n\nAb aapki ranking aur visibility badhane ke liye mere paas ek *Advanced Rank Report* hai — jisme competitor data aur rank rokne wale issues ki jaankari hai. Kya aap ise dekhna chahenge?`;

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
    });
    return { handled: true, stage: state.stage };
  }

  // Stage 6: Advanced Rank Report + Competitor Callout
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
        ? `${firstName}, your advanced report & growth plan is ready here: ${reportUrl}${compLine}\n\nBGOS AI Agent can auto-optimize your profile, add high-intent keywords, and boost calls. Want to activate your 7-day free trial?\n👉 ${planUrl}`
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
    });
    return { handled: true, stage: state.stage };
  }

  // Stage 7 / Fallback: Free-form AI Q&A grounded in BGOS pricing & audit gaps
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
  });

  return { handled: true, stage: state.stage };
}

function langButton(lang: BgosConciergeLanguage, en: string, hi: string): string {
  return (lang === 'english' ? en : hi).slice(0, 20);
}

/**
 * Called automatically by `/api/oauth/googlebusiness/callback` once a WhatsApp
 * prospect completes 1-tap Google Business Profile OAuth. Pulls their live
 * GBP details, runs the audit, and sends their Rank Report + Website offer
 * straight to WhatsApp.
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

  const nextState = await deliverAuditAndWebsiteOffer({
    tenantId: params.conciergeTenantId,
    conversationDbId: session.conversationDbId,
    senderPhone: params.senderPhone,
    firstName: 'Business Owner',
    candidate,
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
    lastMessageBody: `GBP connected & audit sent for ${bizName}`,
  });
}

export { BGOS_CONCIERGE_CHANNEL };
