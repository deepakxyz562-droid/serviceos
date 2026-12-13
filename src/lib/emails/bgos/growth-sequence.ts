import { escapeHtml } from '@/lib/outreach/policy';
import {
  DEFAULT_BGOS_DOWNLOAD_URL,
  DEFAULT_BGOS_IOS_APP_STORE_URL,
  DEFAULT_BGOS_PLAY_STORE_URL,
} from '@/lib/bgos/open-handoff';

export type BgosBusinessSegment =
  | 'restaurants'
  | 'hotels'
  | 'salons'
  | 'clinics'
  | 'home_services'
  | 'real_estate'
  | 'coaching'
  | 'automotive'
  | 'retail'
  | 'general';

export interface BgosSegmentDefinition {
  key: BgosBusinessSegment;
  label: string;
  priority: number; // 1 = highest priority (restaurants, salons, clinics, hotels, home_services)
  angleHeadline: string;
  angleBenefit: string;
  painPoint: string;
}

export const BGOS_SEGMENT_DEFINITIONS: Record<BgosBusinessSegment, BgosSegmentDefinition> = {
  restaurants: {
    key: 'restaurants',
    label: 'Restaurants & Cafes',
    priority: 1,
    angleHeadline: 'Get more local diners and manage Google reviews effortlessly',
    angleBenefit: 'reply to diner reviews in seconds and post weekly menu specials on Google',
    painPoint: 'hungry local customers search "best food near me" on Google Maps and pick active profiles with fresh photos and owner replies',
  },
  hotels: {
    key: 'hotels',
    label: 'Hotels & Hospitality',
    priority: 1,
    angleHeadline: 'Strengthen your Google Maps presence and guest feedback',
    angleBenefit: 'respond to every guest review in your brand voice and keep seasonal offers visible on Google',
    painPoint: 'travelers compare Google ratings and recent owner responses before booking directly',
  },
  salons: {
    key: 'salons',
    label: 'Salons & Spas',
    priority: 1,
    angleHeadline: 'Stay active on Google and attract local appointments',
    angleBenefit: 'publish AI-designed beauty/grooming promos and turn happy clients into 5-star Google reviews',
    painPoint: 'local clients book salons whose Google Business Profile shows fresh offers, photos, and quick review replies',
  },
  clinics: {
    key: 'clinics',
    label: 'Doctors & Clinics',
    priority: 1,
    angleHeadline: 'Manage your clinic Google profile and build patient trust',
    angleBenefit: 'answer patient inquiries faster and maintain a trustworthy, compliant Google review presence',
    painPoint: 'patients check Google ratings, hours, and clinic updates before choosing where to book an appointment',
  },
  home_services: {
    key: 'home_services',
    label: 'Plumbers, Electricians & Home Services',
    priority: 1,
    angleHeadline: 'Win more local jobs by building trust through Google reviews',
    angleBenefit: 'collect verified 5-star reviews after every job and rank higher for "near me" emergency searches',
    painPoint: 'homeowners call the top 3 local service providers on Google Maps with strong ratings and fast responses',
  },
  real_estate: {
    key: 'real_estate',
    label: 'Real Estate Agents',
    priority: 2,
    angleHeadline: 'Improve local visibility and capture seller & buyer leads',
    angleBenefit: 'post market updates on Google automatically and showcase client testimonials',
    painPoint: 'buyers and sellers search local agents on Google before scheduling a consultation',
  },
  coaching: {
    key: 'coaching',
    label: 'Coaching Institutes',
    priority: 2,
    angleHeadline: 'Improve local discovery with students and parents',
    angleBenefit: 'highlight batch announcements, student reviews, and admission updates on Google',
    painPoint: 'students and parents rely heavily on Google Maps reviews when comparing local institutes',
  },
  automotive: {
    key: 'automotive',
    label: 'Automobile Services',
    priority: 2,
    angleHeadline: 'Manage customer feedback and boost local service bookings',
    angleBenefit: 'automate service review follow-ups and stay visible for local repair & detailing searches',
    painPoint: 'drivers pick auto shops with recent positive Google reviews and responsive profiles',
  },
  retail: {
    key: 'retail',
    label: 'Retail Shops',
    priority: 2,
    angleHeadline: 'Grow local foot traffic with active Google Business updates',
    angleBenefit: 'create weekly product spotlight posts and reply to shopper feedback with AI',
    painPoint: 'shoppers check Google hours, photos, and recent updates before visiting a store nearby',
  },
  general: {
    key: 'general',
    label: 'Local Businesses',
    priority: 3,
    angleHeadline: 'Turn Google searches into everyday local customers with AI',
    angleBenefit: 'automate Google posts, AI review replies, and customer inquiries from one workspace',
    painPoint: 'local customers choose businesses that stay active, responsive, and highly rated on Google Maps',
  },
};

export function classifyBusinessCategory(
  rawCategory?: string | null,
  businessName?: string | null,
): BgosSegmentDefinition {
  const haystack = `${rawCategory || ''} ${businessName || ''}`.toLowerCase();
  if (/restaurant|cafe|coffee|bakery|bistro|pizza|diner|food|kitchen|catering|bar\b/.test(haystack)) {
    return BGOS_SEGMENT_DEFINITIONS.restaurants;
  }
  if (/hotel|resort|motel|inn\b|hostel|lodge|hospitality|guest house/.test(haystack)) {
    return BGOS_SEGMENT_DEFINITIONS.hotels;
  }
  if (/salon|spa|barber|beauty|hair|nail|skin|aesthetic|massage|grooming/.test(haystack)) {
    return BGOS_SEGMENT_DEFINITIONS.salons;
  }
  if (/clinic|doctor|dental|dentist|hospital|medical|physio|chiro|health|pharmacy|vet/.test(haystack)) {
    return BGOS_SEGMENT_DEFINITIONS.clinics;
  }
  if (/auto|car\b|garage|mechanic|tire|tyre|detailing|motor|vehicle/.test(haystack)) {
    return BGOS_SEGMENT_DEFINITIONS.automotive;
  }
  if (/plumb|electric|hvac|roof|clean|handyman|repair|contractor|pest|landscap|solar|paint|locksmith/.test(haystack)) {
    return BGOS_SEGMENT_DEFINITIONS.home_services;
  }
  if (/real estate|realtor|property|brokerage|housing|mortgage/.test(haystack)) {
    return BGOS_SEGMENT_DEFINITIONS.real_estate;
  }
  if (/coach|tutor|academy|school|institute|training|classes|education/.test(haystack)) {
    return BGOS_SEGMENT_DEFINITIONS.coaching;
  }
  if (/retail|shop|store|boutique|mart|jewel|furniture|electronics|clothing/.test(haystack)) {
    return BGOS_SEGMENT_DEFINITIONS.retail;
  }
  return BGOS_SEGMENT_DEFINITIONS.general;
}

export interface GrowthStepDefinition {
  step: 1 | 2 | 3 | 4 | 5;
  dayOffset: number;
  name: string;
  defaultSubject: string;
  goal: string;
}

export const BGOS_GROWTH_SEQUENCE_STEPS: GrowthStepDefinition[] = [
  {
    step: 1,
    dayOffset: 0,
    name: 'Email 1 — Introduce the problem',
    defaultSubject: 'Is {{businessName}} active on Google in {{city}}?',
    goal: 'Explain why an updated, active Google Business Profile matters for local discovery.',
  },
  {
    step: 2,
    dayOffset: 2,
    name: 'Email 2 — Introduce BGOS',
    defaultSubject: 'Meet your AI Business Assistant for {{businessName}}',
    goal: 'Show how BGOS automates Google posts, AI review replies, and profile management.',
  },
  {
    step: 3,
    dayOffset: 4,
    name: 'Email 3 — Demonstrate the product',
    defaultSubject: 'Imagine managing {{businessName}} on Google with AI',
    goal: 'Show a concise workflow walkthrough + demo video / Play Store preview.',
  },
  {
    step: 4,
    dayOffset: 7,
    name: 'Email 4 — Offer something valuable',
    defaultSubject: 'Free AI business visibility check for {{businessName}}',
    goal: 'Invite the owner to run their free Google Maps Growth Score audit on bgos.site.',
  },
  {
    step: 5,
    dayOffset: 10,
    name: 'Email 5 — Conversion',
    defaultSubject: 'Start growing {{businessName}} with BGOS (7-day free trial)',
    goal: 'Offer the 7-day free trial + international launch price ($16/mo, Reg. $19/mo).',
  },
];

export interface RenderGrowthEmailInput {
  step: 1 | 2 | 3 | 4 | 5;
  businessName: string;
  city?: string | null;
  category?: string | null;
  unsubscribeUrl: string;
  auditUrl?: string;
  signupUrl?: string;
  demoUrl?: string;
  playStoreUrl?: string;
  appStoreUrl?: string;
  downloadUrl?: string;
  promoBannerImageUrl?: string | null;
  regularPriceUsd?: number;
  launchPriceUsd?: number;
  trialDays?: number;
  subjectOverride?: string;
  customIntroOverride?: string;
}

function interpolateTokens(
  template: string,
  vars: Record<string, string>,
): string {
  return template
    .replace(/\{\{\s*businessName\s*\}\}/gi, vars.businessName)
    .replace(/\{\{\s*city\s*\}\}/gi, vars.city)
    .replace(/\{\{\s*categoryLabel\s*\}\}/gi, vars.categoryLabel);
}

export function renderBgosGrowthSequenceEmail(input: RenderGrowthEmailInput): {
  subject: string;
  html: string;
  text: string;
  segment: BgosSegmentDefinition;
} {
  const seg = classifyBusinessCategory(input.category, input.businessName);
  const biz = input.businessName?.trim() || 'your business';
  const city = input.city?.trim() || 'your area';
  const regularUsd = input.regularPriceUsd ?? 19;
  const launchUsd = input.launchPriceUsd ?? 16;
  const trialDays = input.trialDays ?? 7;

  const baseBgosUrl = 'https://bgos.site?region=international';
  const auditUrl =
    input.auditUrl ||
    `${baseBgosUrl}&biz=${encodeURIComponent(biz)}&city=${encodeURIComponent(city)}#audit`;
  const signupUrl = input.signupUrl || `${baseBgosUrl}#pricing`;
  const demoUrl = input.demoUrl || 'https://bgos.site?region=international#how-it-works';
  const playStoreUrl = input.playStoreUrl || DEFAULT_BGOS_PLAY_STORE_URL;
  const appStoreUrl = input.appStoreUrl || DEFAULT_BGOS_IOS_APP_STORE_URL;
  const downloadUrl = input.downloadUrl || DEFAULT_BGOS_DOWNLOAD_URL;

  const stepMeta =
    BGOS_GROWTH_SEQUENCE_STEPS.find((s) => s.step === input.step) || BGOS_GROWTH_SEQUENCE_STEPS[0];

  const subject = interpolateTokens(input.subjectOverride?.trim() || stepMeta.defaultSubject, {
    businessName: biz,
    city,
    categoryLabel: seg.label,
  });

  let eyebrow = 'BGOS · BUSINESS GROWTH AI';
  let headline = 'Your business deserves to be seen.';
  let subheadline = 'Let AI handle your Google Business activities.';
  let bodyParagraphs: string[] = [];
  let highlights: string[] = [];
  let ctaLabel = 'Explore BGOS Free Trial';
  let ctaUrl = signupUrl;
  let secondaryLabel = 'Download BGOS App';
  let secondaryUrl = downloadUrl;

  switch (input.step) {
    case 1:
      eyebrow = `${seg.label.toUpperCase()} · LOCAL VISIBILITY`;
      headline = `Is ${biz} active on Google?`;
      subheadline = seg.angleHeadline;
      bodyParagraphs = [
        `Hi ${biz} team,`,
        `Today, ${seg.painPoint}. Yet most busy owners don't have hours every week to keep posting updates, uploading photos, and replying to every review.`,
        `When your Google Business Profile goes quiet, nearby customers often pick a competitor that simply looks more active on Maps.`,
      ];
      highlights = [
        'Active profiles earn significantly more calls and direction taps',
        'Fast owner review replies build immediate trust with new customers',
        'Consistent weekly updates signal relevance to Google Maps',
      ];
      ctaLabel = 'See How BGOS Keeps You Active →';
      ctaUrl = auditUrl;
      break;

    case 2:
      eyebrow = 'MEET BGOS · YOUR AI BUSINESS ASSISTANT';
      headline = 'Managing your business online shouldn’t take hours every week.';
      subheadline = `Built for ${seg.label.toLowerCase()} in ${city}.`;
      bodyParagraphs = [
        `Hi ${biz} team,`,
        `Meet BGOS — your AI Business Growth Assistant designed to ${seg.angleBenefit}.`,
        `Instead of juggling disconnected marketing tools or expensive agencies, BGOS handles your daily Google Business growth in a few minutes a week:`,
      ];
      highlights = [
        'AI-powered review replies in your brand tone',
        'Regular AI-generated Google posts & marketing creatives',
        'Business performance insights & local rank tracking',
      ];
      ctaLabel = `Start Your ${trialDays}-Day Free Trial →`;
      ctaUrl = signupUrl;
      break;

    case 3:
      eyebrow = 'PRODUCT WALKTHROUGH · BGOS IN ACTION';
      headline = `Imagine managing ${biz}'s Google profile with AI`;
      subheadline = '2-minute workflow — no marketing team required.';
      bodyParagraphs = [
        `Hi ${biz} team,`,
        `Here is what a typical week looks like inside BGOS for ${seg.label.toLowerCase()}:`,
        `1) A new customer leaves a Google review → BGOS drafts a thoughtful reply in seconds.\n2) You want a weekly offer post → BGOS generates the visual creative + caption.\n3) A prospect messages after hours → Your AI Business Assistant answers and captures the inquiry.`,
      ];
      highlights = [
        'Works from web or mobile app (iPhone & Android)',
        'Supports multi-channel customer enquiries & review links',
        'Takes under 5 minutes to connect your Google Business Profile',
      ];
      ctaLabel = 'Watch How BGOS Works →';
      ctaUrl = demoUrl;
      break;

    case 4:
      eyebrow = 'FREE AI VISIBILITY CHECK';
      headline = `Check ${biz}'s Google Maps Growth Score`;
      subheadline = `See how ${biz} compares in ${city} in 30 seconds.`;
      bodyParagraphs = [
        `Hi ${biz} team,`,
        `Before changing anything about your marketing, see exactly where ${biz} stands on Google Maps today.`,
        `Our free AI Visibility Assessment checks your profile completeness, review velocity, local pack ranking signals, and missed-inquiry gaps — with no credit card required.`,
      ];
      highlights = [
        'Instant Google Maps Growth Score (0–100)',
        'Actionable checklist tailored to your local market',
        'Spot quick wins to get more calls and direction requests',
      ];
      ctaLabel = 'Run Free AI Visibility Check →';
      ctaUrl = auditUrl;
      break;

    case 5:
    default:
      eyebrow = `${trialDays}-DAY FREE TRIAL · LAUNCH PRICING`;
      headline = `Start growing ${biz} with BGOS`;
      subheadline = `Try everything free for ${trialDays} days — then $${launchUsd}/mo (Reg. $${regularUsd}/mo).`;
      bodyParagraphs = [
        `Hi ${biz} team,`,
        `If you're ready to put ${biz}'s Google reviews, local posts, and customer visibility on autopilot, now is the best time to try BGOS.`,
        `Start with a full ${trialDays}-day free trial. Upgrade only if you love the results — Starter is locked in at $${launchUsd}/mo (regularly $${regularUsd}/mo) with 1-click cancellation anytime.`,
      ];
      highlights = [
        `${trialDays}-Day Free Trial — full AI Growth access`,
        `International Launch Price: $${launchUsd}/mo (Regular $${regularUsd}/mo)`,
        'Includes AI Chatbot, Unlimited Forms, GBP Posts & 200 AI Studio images/mo',
      ];
      ctaLabel = `Claim ${trialDays}-Day Free Trial →`;
      ctaUrl = signupUrl;
      break;
  }

  if (input.customIntroOverride?.trim()) {
    bodyParagraphs = [
      input.customIntroOverride.trim(),
      ...bodyParagraphs.slice(1),
    ];
  }

  const bannerBlock = input.promoBannerImageUrl
    ? `<div style="margin:0 0 20px;border-radius:14px;overflow:hidden;border:1px solid #e2e8f0;">
         <img src="${escapeHtml(input.promoBannerImageUrl)}" alt="BGOS — Grow Your Local Business" style="width:100%;max-height:260px;object-fit:cover;display:block;" />
       </div>`
    : '';

  const paragraphsHtml = bodyParagraphs
    .map(
      (p) =>
        `<p style="margin:0 0 14px;color:#334155;font-size:15px;line-height:1.65;">${escapeHtml(p).replace(/\n/g, '<br/>')}</p>`,
    )
    .join('');

  const highlightsHtml = `<div style="background:#f0fdf4;border:1px solid #bbf7d0;border-radius:14px;padding:16px 18px;margin:18px 0 22px;">
    <p style="margin:0 0 10px;font-size:12px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;color:#15803d;">What You Get With BGOS</p>
    <ul style="margin:0;padding-left:18px;color:#14532d;font-size:14px;line-height:1.6;">
      ${highlights.map((h) => `<li style="margin-bottom:6px;">${escapeHtml(h)}</li>`).join('')}
    </ul>
  </div>`;

  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(subject)}</title>
</head>
<body style="margin:0;padding:24px 12px;background-color:#f1f5f9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#0f172a;">
  <div style="max-width:600px;margin:0 auto;background:#ffffff;border-radius:20px;overflow:hidden;border:1px solid #e2e8f0;box-shadow:0 4px 20px rgba(15,23,42,0.06);">
    <div style="background:linear-gradient(135deg,#043B26 0%,#009F50 100%);padding:28px 28px 24px;color:#ffffff;">
      <div style="display:inline-block;background:rgba(255,255,255,0.16);border:1px solid rgba(255,255,255,0.28);border-radius:999px;padding:4px 12px;font-size:11px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;margin-bottom:12px;">
        ${escapeHtml(eyebrow)}
      </div>
      <h1 style="margin:0 0 8px;font-size:24px;line-height:1.25;font-weight:800;color:#ffffff;">
        ${escapeHtml(headline)}
      </h1>
      <p style="margin:0;font-size:14px;line-height:1.5;color:#d1fae5;">
        ${escapeHtml(subheadline)}
      </p>
    </div>

    <div style="padding:26px 28px 24px;">
      ${bannerBlock}
      ${paragraphsHtml}
      ${highlightsHtml}

      <div style="margin:24px 0 12px;text-align:center;">
        <a href="${escapeHtml(ctaUrl)}" style="display:inline-block;background:#009F50;color:#ffffff;text-decoration:none;font-weight:700;font-size:15px;padding:13px 26px;border-radius:12px;">
          ${escapeHtml(ctaLabel)}
        </a>
      </div>
      <div style="text-align:center;margin-bottom:8px;">
        <a href="${escapeHtml(secondaryUrl)}" style="font-size:13px;font-weight:600;color:#0f766e;text-decoration:underline;">
          ${escapeHtml(secondaryLabel)}
        </a>
        <p style="margin:6px 0 0;font-size:11.5px;color:#64748b;">
          <a href="${escapeHtml(appStoreUrl)}" style="color:#475569;text-decoration:underline;">iPhone (App Store)</a>
          &nbsp;·&nbsp;
          <a href="${escapeHtml(playStoreUrl)}" style="color:#475569;text-decoration:underline;">Android (Google Play)</a>
        </p>
      </div>
    </div>

    <div style="background:#f8fafc;border-top:1px solid #e2e8f0;padding:18px 28px;font-size:12px;color:#64748b;line-height:1.55;">
      <p style="margin:0 0 6px;font-weight:600;color:#334155;">BGOS · Business Growth Operating System (Fieseros)</p>
      <p style="margin:0 0 6px;">You are receiving this B2B growth message because your business was included in an outreach campaign for local businesses.</p>
      <p style="margin:0;">
        <a href="${escapeHtml(input.unsubscribeUrl)}" style="color:#475569;text-decoration:underline;">Unsubscribe</a>
        &nbsp;·&nbsp;
        <a href="https://bgos.site?region=international" style="color:#475569;text-decoration:underline;">Visit bgos.site</a>
        &nbsp;·&nbsp;
        <a href="https://fieseros.com/privacy-policy" style="color:#475569;text-decoration:underline;">Privacy Policy</a>
      </p>
    </div>
  </div>
</body>
</html>`;

  const text = `${eyebrow}\n${headline}\n${subheadline}\n\n${bodyParagraphs.join('\n\n')}\n\nHighlights:\n${highlights.map((h) => `- ${h}`).join('\n')}\n\n${ctaLabel}: ${ctaUrl}\n${secondaryLabel}: ${secondaryUrl}\niPhone App Store: ${appStoreUrl}\nAndroid Google Play: ${playStoreUrl}\n\nUnsubscribe: ${input.unsubscribeUrl}`;

  return { subject, html, text, segment: seg };
}
