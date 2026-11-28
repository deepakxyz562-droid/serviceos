/**
 * Star-Rating, Industry & Sentiment-Conditioned Review Reply Prompt Builder
 * ------------------------------------------------------------------------
 * Generates authentic, grounded Google Business review replies tailored to:
 * - Customer star rating (1–2★ apology/escalation, 3★ balanced improvement, 4–5★ gratitude)
 * - Business delivery model (software/IT/B2B vs field service vs physical walk-in venue)
 * - Clean city + verified services + non-dummy local SEO keywords
 * - Strict anti-hallucination guardrails (never invent physical venues/spaces or dummy areas)
 */

import {
  DUMMY_AREA_MENTION_RE,
  isPollutedSeoKeyword,
  VENUE_BOILERPLATE_RE,
} from '@/lib/bgos-business-sanitizers';

export type BusinessDeliveryModel = 'software_b2b' | 'field_service' | 'walk_in_venue';

export interface ReviewReplyParams {
  author?: string;
  rating?: number;
  comment?: string;
  businessName: string;
  category?: string;
  city?: string;
  address?: string;
  phone?: string;
  email?: string;
  salutation?: string;
  language?: 'English' | 'Hindi' | string;
  tone?: string;
  services?: string[];
  seoKeywords?: string[];
  negativeBoundaries?: string[];
}

export type ReviewSentiment = 'critical' | 'neutral' | 'positive';

export interface ReviewReplyPromptResult {
  sentiment: ReviewSentiment;
  deliveryModel: BusinessDeliveryModel;
  resolvedCity?: string;
  systemPrompt: string;
  userPrompt: string;
  fallbackText: string;
}

const STREET_OR_LOCALITY_HINT_RE =
  /\b(near|opp\.?|opposite|behind|beside|next to|road|rd\.?|street|st\.?|lane|marg|nagar|colony|bazar|bazaar|chowk|floor|shop|plot|block|sector|suite|bldg|building|apartment|apt|show\s*room|phase)\b/i;

const SOFTWARE_OR_B2B_RE =
  /\b(software|it company|it service|it consulting|information technology|web\s*(dev|development|design)|app\s*(dev|development)|saas|cloud|ai\b|automation|tech|digital\s*(marketing|agency|solutions)|consult(ant|ing)|accounting|ca\s*firm|law\s*firm|legal|architect|engineering|agency)\b/i;

const SOFTWARE_SERVICE_HINT_RE =
  /\b(software|web application|mobile app|cloud|saas|ai\b|automation|amc|devops|erp|crm|seo|api|custom\s+dev|dedicated\s+dev)\b/i;

const FIELD_SERVICE_RE =
  /\b(plumb|hvac|air conditioning|heating|electric|roof|clean|landscap|lawn|pest|handyman|contractor|repair|maintenance|garage door|solar|moving|locksmith|painting|appliance)\b/i;

const VENUE_HALLUCINATION_RE =
  /\b(banquet\s+hall|event\s+(space|hall|venue)|wedding\s+venue|farmhouse|come\s+back\s+and\s+visit\s+us|welcome\s+you\s+back\s+to\s+our\s+space)\b/i;

export function classifyReviewSentiment(rating: number): ReviewSentiment {
  const r = Math.round(rating);
  if (r <= 2) return 'critical';
  if (r === 3) return 'neutral';
  return 'positive';
}

export function classifyBusinessDeliveryModel(
  category?: string | null,
  services?: string[] | null,
): BusinessDeliveryModel {
  const cat = (category || '').trim();
  const svcText = Array.isArray(services) ? services.join(' ') : '';

  if (SOFTWARE_OR_B2B_RE.test(cat) || SOFTWARE_SERVICE_HINT_RE.test(svcText)) {
    return 'software_b2b';
  }
  if (FIELD_SERVICE_RE.test(cat) || FIELD_SERVICE_RE.test(svcText)) {
    return 'field_service';
  }
  return 'walk_in_venue';
}

const STATE_OR_PROVINCE_SEGMENT_RE =
  /^(?:(?:andhra pradesh|arunachal pradesh|assam|bihar|chhattisgarh|goa|gujarat|haryana|himachal pradesh|jharkhand|karnataka|kerala|madhya pradesh|maharashtra|manipur|meghalaya|mizoram|nagaland|odisha|punjab|rajasthan|sikkim|tamil nadu|telangana|tripura|uttar pradesh|uttarakhand|west bengal|delhi|ncr|alabama|alaska|arizona|arkansas|california|colorado|connecticut|delaware|florida|georgia|hawaii|idaho|illinois|indiana|iowa|kansas|kentucky|louisiana|maine|maryland|massachusetts|michigan|minnesota|mississippi|missouri|montana|nebraska|nevada|new hampshire|new jersey|new mexico|new york|north carolina|north dakota|ohio|oklahoma|oregon|pennsylvania|rhode island|south carolina|south dakota|tennessee|texas|utah|vermont|virginia|washington|west virginia|wisconsin|wyoming|ontario|quebec|british columbia|alberta)(?:\s+\d{5,6})?|[A-Z]{2}(?:\s+[A-Z0-9-]{3,10})?)$/;

/**
 * Extract the city/town safely instead of grabbing street/neighborhood segments
 * (for example, `"Patna, near Hero HOnda Show Room, Rukanpura, Patna, Bihar, 800014"` -> `"Patna"`).
 */
export function extractCleanCity(explicitCity?: string | null, rawAddress?: string | null): string | undefined {
  const cleanCity = (explicitCity || '').trim();
  if (
    cleanCity &&
    !STREET_OR_LOCALITY_HINT_RE.test(cleanCity) &&
    !/^\d{4,6}$/.test(cleanCity) &&
    !isPollutedSeoKeyword(cleanCity)
  ) {
    return cleanCity;
  }

  const raw = (rawAddress || '').trim();
  if (!raw) return undefined;

  const segments = raw
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s.length >= 2 && !/^\d{4,6}$/.test(s) && !/^(india|usa|united states|uk|canada)$/i.test(s));

  if (segments.length === 0) return undefined;

  const counts = new Map<string, number>();
  for (const seg of segments) {
    const k = seg.toLowerCase();
    counts.set(k, (counts.get(k) || 0) + 1);
  }
  for (const seg of segments) {
    if ((counts.get(seg.toLowerCase()) || 0) > 1 && !STREET_OR_LOCALITY_HINT_RE.test(seg)) {
      return seg;
    }
  }

  const nonStreetSegments = segments.filter((s) => !STREET_OR_LOCALITY_HINT_RE.test(s) && !isPollutedSeoKeyword(s));
  if (nonStreetSegments.length === 0) return undefined;
  if (nonStreetSegments.length === 1) return nonStreetSegments[0];

  const last = nonStreetSegments[nonStreetSegments.length - 1];
  if (
    STATE_OR_PROVINCE_SEGMENT_RE.test(last.toLowerCase()) ||
    /^[A-Z]{2}(?:\s+\d{5})?$/.test(last) ||
    /\b\d{5,6}$/.test(last)
  ) {
    return nonStreetSegments[nonStreetSegments.length - 2];
  }
  return last;
}

export function formatSalutation(salutationTemplate: string | undefined, author: string): string {
  if (!salutationTemplate || !salutationTemplate.trim()) {
    return `Dear ${author}`;
  }
  const clean = salutationTemplate.trim();
  if (clean.includes('{author}') || clean.includes('{name}')) {
    return clean.replace('{author}', author).replace('{name}', author);
  }
  if (/^[a-zA-Z\s]+$/.test(clean) && !clean.toLowerCase().includes(author.toLowerCase())) {
    return `${clean} ${author}`;
  }
  return clean;
}

function cleanKeywordHints(keywords?: string[]): string[] {
  if (!Array.isArray(keywords)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of keywords) {
    const clean = typeof raw === 'string' ? raw.trim() : '';
    if (!clean || isPollutedSeoKeyword(clean)) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
    if (out.length >= 4) break;
  }
  return out;
}

function cleanServicesList(services?: string[]): string[] {
  if (!Array.isArray(services)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of services) {
    const clean = typeof raw === 'string' ? raw.trim() : '';
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
    if (out.length >= 6) break;
  }
  return out;
}

/**
 * Strip formatting artifacts and reject/fallback if the model still hallucinated
 * off-industry venue phrases or seeded dummy neighborhoods.
 */
export function sanitizeGeneratedReviewReply(
  rawText: string,
  params: {
    deliveryModel: BusinessDeliveryModel;
    fallbackText: string;
    category?: string;
  },
): string {
  let clean = (rawText || '').trim();
  if (clean.startsWith('```')) {
    clean = clean.replace(/^```[a-z]*\n?/i, '').replace(/\n?```$/i, '').trim();
  }
  if ((clean.startsWith('"') && clean.endsWith('"')) || (clean.startsWith("'") && clean.endsWith("'"))) {
    clean = clean.slice(1, -1).trim();
  }
  // Review replies should never carry social hashtags
  clean = clean.replace(/(?:^|\s)#[a-zA-Z0-9_]+/g, '').replace(/\s{2,}/g, ' ').trim();

  if (!clean) return params.fallbackText;
  if (DUMMY_AREA_MENTION_RE.test(clean)) return params.fallbackText;

  if (
    params.deliveryModel !== 'walk_in_venue' &&
    !/community\s+cent/i.test(params.category || '') &&
    (VENUE_BOILERPLATE_RE.test(clean) || VENUE_HALLUCINATION_RE.test(clean))
  ) {
    return params.fallbackText;
  }

  return clean;
}

export function buildReviewReplyPrompt(params: ReviewReplyParams): ReviewReplyPromptResult {
  const author = (params.author || 'Valued Customer').trim();
  const rating = Math.max(1, Math.min(5, Math.round(params.rating || 5)));
  const comment = (params.comment || '').trim();
  const businessName = (params.businessName || 'our business').trim();
  const sentiment = classifyReviewSentiment(rating);
  const isHindi = params.language === 'Hindi';
  const contact = params.phone || params.email || 'our team directly';
  const salutation = formatSalutation(params.salutation, author);
  const city = extractCleanCity(params.city, params.address);
  const category = (params.category || '').trim();
  const services = cleanServicesList(params.services);
  const keywordHints = cleanKeywordHints(params.seoKeywords);
  const deliveryModel = classifyBusinessDeliveryModel(category, services);

  const profileLines = [
    `Business Name: ${businessName}`,
    category ? `Primary Category / Industry: ${category}` : '',
    city ? `Primary City: ${city}` : '',
    services.length > 0 ? `Verified Services: ${services.join(', ')}` : '',
    Array.isArray(params.negativeBoundaries) && params.negativeBoundaries.length > 0
      ? `Strictly unrelated topics (DO NOT mention): ${params.negativeBoundaries.slice(0, 6).join(', ')}`
      : '',
  ].filter(Boolean);

  const groundingBlock =
    profileLines.length > 0
      ? `\nVERIFIED BUSINESS PROFILE:\n${profileLines.map((l) => `- ${l}`).join('\n')}`
      : '';

  const industrySafetyRule =
    deliveryModel === 'software_b2b'
      ? `CRITICAL INDUSTRY RULE: ${businessName} is a software/IT/consulting company delivering digital products and technical support — NOT a physical event venue, shop, or brick-and-mortar hall. NEVER invite the customer to visit a physical space, tour facilities, or attend venue events. Instead, invite them to reach out whenever they need software development, technical support, or upcoming digital solutions.`
      : deliveryModel === 'field_service'
        ? `CRITICAL INDUSTRY RULE: ${businessName} provides on-site field/home services. Do NOT invite customers to tour showrooms or physical event spaces; invite them to reach out whenever they need service or support again.`
        : 'Only mention services and venue details matching the verified category above.';

  const antiDummyRule =
    'NEVER invent generic neighborhood or compass-side area labels that are not in the verified business profile, and do NOT use hashtags (#). Only mention the verified city or locality name naturally if helpful.';

  const systemPrompt = isHindi
    ? 'आप एक पेशेवर व्यवसाय प्रतिष्ठा प्रबंधक हैं। व्यवसाय की वास्तविक श्रेणी, सेवाओं और ग्राहक रेटिंग के अनुरूप सटीक, विनम्र और प्रामाणिक Google समीक्षा उत्तर लिखें।'
    : `You are the reputation manager for ${businessName}${category ? ` (${category})` : ''}. Write authentic, concise, industry-accurate Google Business review replies strictly grounded in the business's real industry, verified services, city, and the customer's review.`;

  let userPrompt = '';
  let fallbackText = '';

  if (sentiment === 'critical') {
    if (isHindi) {
      userPrompt = `आप ${businessName}${category ? ` (${category})` : ''} के प्रबंधक हैं। ग्राहक ${author} ने ${rating}-स्टार समीक्षा दी है:
"${comment || 'कम रेटिंग'}"
${groundingBlock}

निर्देश:
1. ग्राहक का नाम लेकर विनम्रतापूर्वक उत्तर शुरू करें।
2. असुविधा और निराशा के लिए बिना रक्षात्मक रवैये के वास्तविक क्षमा मांगें।
3. कभी भी "शानदार समीक्षा" या "धन्यवाद" कहकर गलत संदेश न दें।
4. समाधान के लिए सीधे संपर्क करने का आग्रह करें (${contact})।
5. ${antiDummyRule}
6. 2-3 वाक्यों में उत्तर लिखें। कोई उद्धरण चिह्न या हैशटैग न लगाएं।`;
      fallbackText = `${salutation}, हमें खेद है कि ${businessName} के साथ आपका अनुभव अपेक्षा के अनुरूप नहीं रहा। हम आपकी प्रतिक्रिया को गंभीरता से लेते हैं। कृपया सीधे ${contact} पर संपर्क करें ताकि हमारी टीम आपकी समस्या का समाधान कर सके।`;
    } else {
      userPrompt = `A customer named ${author} left a critical ${rating}-star review on Google for ${businessName}:
"${comment || 'Rating only with no comment'}"
${groundingBlock}

STRICT GUIDELINES:
1. NEVER thank them for a "great review" or use cheerful emojis.
2. Acknowledge their concern sincerely and apologize that our service fell short.
3. Keep the tone empathetic, humble, and accountable without making excuses.
4. Provide our direct contact (${contact}) so management can review and resolve it promptly.
5. ${industrySafetyRule}
6. ${antiDummyRule}
7. Keep to 2-3 concise sentences without quotes.`;
      fallbackText = `${salutation}, we are sincerely sorry to hear that your experience with ${businessName} did not meet expectations. We take your feedback seriously and want to make this right. Please reach out to our team directly at ${contact} so we can address your concerns personally.`;
    }
  } else if (sentiment === 'neutral') {
    if (isHindi) {
      userPrompt = `ग्राहक ${author} ने ${businessName} के लिए 3-स्टार समीक्षा दी है:
"${comment || 'औसत अनुभव'}"
${groundingBlock}

निर्देश:
1. ईमानदार प्रतिक्रिया के लिए धन्यवाद दें।
2. सेवा को और बेहतर बनाने की प्रतिबद्धता जताएं।
3. अगली बार 5-स्टार अनुभव देने का आश्वासन दें।
4. ${antiDummyRule}
5. 2-3 वाक्यों में लिखें। कोई उद्धरण चिह्न या हैशटैग न लगाएं।`;
      fallbackText = `${salutation}, अपनी ईमानदार प्रतिक्रिया साझा करने के लिए धन्यवाद। ${businessName} में हम अपनी सेवाओं को लगातार बेहतर बनाने के लिए प्रतिबद्ध हैं, और भविष्य में आपको 5-स्टार अनुभव देने की आशा करते हैं।`;
    } else {
      const futureLine =
        deliveryModel === 'software_b2b'
          ? '3. Welcome ongoing feedback and the opportunity to deliver a 5-star experience on future projects.'
          : deliveryModel === 'field_service'
            ? '3. Invite them to reach out anytime so we can earn a full 5-star experience next time.'
            : '3. Invite them back so we can deliver a complete 5-star experience next time.';
      userPrompt = `A customer named ${author} left a 3-star review on Google for ${businessName}:
"${comment || 'Rating only'}"
${groundingBlock}

STRICT GUIDELINES:
1. Thank them politely for sharing their honest feedback.
2. Express commitment to continuous improvement aligned with our real business (${category || 'our services'}).
${futureLine}
4. ${industrySafetyRule}
5. ${antiDummyRule}
6. Keep to 2-3 sentences without quotes.`;
      fallbackText =
        deliveryModel === 'walk_in_venue'
          ? `Thank you for sharing your feedback, ${author}. We are continuously refining our service at ${businessName} and hope to welcome you back soon for a 5-star experience.`
          : `Thank you for sharing your honest feedback, ${author}. We are always improving our work at ${businessName} and appreciate the opportunity to deliver a 5-star experience on future projects.`;
    }
  } else {
    const baseHint = [category, city].filter(Boolean).join(' in ');
    const seoHint = [baseHint, ...keywordHints].filter(Boolean).join(', ');

    if (isHindi) {
      const closingHindi =
        deliveryModel === 'software_b2b'
          ? 'भविष्य के प्रोजेक्ट्स और तकनीकी सहयोग के लिए दोबारा जुड़ने की कामना करें।'
          : deliveryModel === 'field_service'
            ? 'भविष्य में किसी भी सेवा आवश्यकता पर पुनः संपर्क करने के लिए कहें।'
            : 'उन्हें दोबारा आने के लिए गर्मजोशी से आमंत्रित करें।';
      userPrompt = `ग्राहक ${author} ने Google पर ${businessName} के लिए ${rating}-स्टार समीक्षा दी है:
"${comment || 'बहुत बढ़िया सेवा!'}"
${groundingBlock}

निर्देश:
1. ग्राहक का नाम लेकर आभार व्यक्त करें और उनके द्वारा बताई गई सेवा की गुणवत्ता की सराहना करें।
2. यदि स्वाभाविक लगे, तो व्यवसाय की वास्तविक श्रेणी या शहर (${city || category || businessName}) का उल्लेख करें।
3. ${closingHindi}
4. ${industrySafetyRule}
5. ${antiDummyRule}
6. 2-3 वाक्यों में विनम्र उत्तर लिखें। कोई उद्धरण चिह्न या हैशटैग न लगाएं।`;
      fallbackText =
        deliveryModel === 'walk_in_venue'
          ? `${salutation}, आपकी इस ${rating}-स्टार समीक्षा के लिए बहुत-बहुत धन्यवाद! ${businessName} की टीम आपकी सेवा करके प्रसन्न है। हम जल्द ही आपका पुनः स्वागत करने के लिए उत्सुक हैं।`
          : `${salutation}, आपकी ${rating}-स्टार समीक्षा और विश्वास के लिए बहुत-बहुत धन्यवाद! ${businessName} की टीम आपकी सहायता करके प्रसन्न है और भविष्य के प्रोजेक्ट्स में भी आपके साथ काम करने के लिए तत्पर है।`;
    } else {
      const closingGuideline =
        deliveryModel === 'software_b2b'
          ? `4. Thank them for trusting ${businessName} and welcome working together on future software, IT, or digital initiatives.`
          : deliveryModel === 'field_service'
            ? `4. Thank them for choosing ${businessName} and invite them to contact your team whenever they need assistance.`
            : '4. Warmly invite them back for their next visit.';
      userPrompt = `A customer named ${author} left a glowing ${rating}-star review on Google for ${businessName}:
"${comment || 'Great experience!'}"
${groundingBlock}

STRICT GUIDELINES:
1. Thank ${author} warmly and authentically by name.
2. Acknowledge their specific feedback or high quality of service${services.length > 0 ? ' accurately grounded in our verified services' : ''}.
3. Weave in natural, accurate business terms${seoHint ? ` (such as ${seoHint})` : ''} only where they read naturally without keyword stuffing.
${closingGuideline}
5. ${industrySafetyRule}
6. ${antiDummyRule}
7. Keep it to 2-3 sincere sentences. Do not wrap in quotes.`;

      const svcClause = category ? ` for your ${category.toLowerCase()} needs` : '';
      const cityClause = city ? ` in ${city}` : '';
      fallbackText =
        deliveryModel === 'walk_in_venue'
          ? `Thank you so much for the ${rating}-star review, ${author}! The entire team at ${businessName}${cityClause} is thrilled to hear you had a great experience. We look forward to welcoming you back soon!`
          : deliveryModel === 'field_service'
            ? `Thank you so much for the ${rating}-star review, ${author}! We truly appreciate you choosing ${businessName}${cityClause} and are glad our team delivered great service. Please reach out anytime we can assist you again.`
            : `Thank you so much for the ${rating}-star review, ${author}! Our team at ${businessName}${cityClause} is delighted you had a great experience trusting us${svcClause}. We truly appreciate your partnership and look forward to supporting your upcoming projects!`;
    }
  }

  return {
    sentiment,
    deliveryModel,
    resolvedCity: city,
    systemPrompt,
    userPrompt,
    fallbackText,
  };
}
