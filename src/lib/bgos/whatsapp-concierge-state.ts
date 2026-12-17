import { db } from '@/lib/db';

export const BGOS_CONCIERGE_CHANNEL = 'bgos_whatsapp_concierge';
export const DEFAULT_BGOS_CONCIERGE_DIGITS = '8210883772';

export type BgosConciergeLanguage = 'hinglish' | 'english';

export type BgosConciergeStage =
  | 'greeting'
  | 'awaiting_gbp_connect'
  | 'select_gbp_location'
  | 'gbp_attach_offer'
  | 'advanced_report_offer'
  | 'keyword_pitch'
  | 'post_photo_choice'
  | 'post_preview'
  | 'review_reply_preview'
  | 'subscription_pitch'
  | 'completed';

export interface BgosConciergePendingPost {
  caption: string;
  mediaUrls: string[];
  originalMediaUrl?: string;
  brandedMediaUrl?: string;
  targets: Array<{ platform: string; socialAccountId: string; accountName: string }>;
  scheduledAt?: string;
  scheduleLabel?: string;
  topic?: string;
}

export interface BgosConciergePendingPostRequest {
  topic: string;
  scheduledAt?: string;
  scheduleLabel?: string;
}

export interface BgosConciergeProfileSnapshot {
  phone?: string;
  website?: string;
  address?: string;
  city?: string;
  category?: string;
  photosCount?: number;
  mediaUrls?: string[];
  hoursConfigured?: boolean;
  logoUrl?: string;
  rating?: number | null;
  reviewCount?: number;
  unrepliedReviewCount?: number;
  fetchedAt?: string;
}

export interface BgosConciergePendingReview {
  reviewName: string;
  reviewerName: string;
  starRating: number;
  comment: string;
  suggestedReply: string;
}

export interface BgosConciergeGbpLocationOption {
  socialAccountId: string;
  accountId: string;
  accountName: string;
}

export interface BgosConciergeBusinessCandidate {
  placeId: string;
  name: string;
  address: string;
  city: string;
  category?: string;
  rating?: number | null;
  reviewCount?: number;
  phone?: string;
  websiteUri?: string;
  photosCount?: number;
}

export interface BgosConciergeAuditSummary {
  rank: number;
  completenessPct: number;
  seoScore?: number;
  replyPct?: number;
  rating: number | null;
  reviewCount: number;
  missingGaps: string[];
  missingKeywords: string[];
  topCompetitors: string[];
}

export interface BgosConciergeSessionState {
  stage: BgosConciergeStage;
  language: BgosConciergeLanguage;
  connectCode?: string;
  businessName?: string;
  city?: string;
  placeId?: string;
  gbpTenantId?: string;
  gbpConnected?: boolean;
  selectedSocialAccountId?: string;
  gbpLocations?: BgosConciergeGbpLocationOption[];
  websiteSlug?: string;
  websiteUrl?: string;
  reportUrl?: string;
  planUrl?: string;
  pendingPost?: BgosConciergePendingPost;
  pendingPostRequest?: BgosConciergePendingPostRequest;
  pendingReview?: BgosConciergePendingReview;
  gbpSnapshot?: BgosConciergeProfileSnapshot;
  lastDailyDigestDate?: string;
  candidates?: BgosConciergeBusinessCandidate[];
  auditSummary?: BgosConciergeAuditSummary;
  dripStep: number;
  lastInboundAt?: string;
  lastOutboundAt?: string;
  subscribed?: boolean;
  optedOut?: boolean;
}

export function normalizeLast10Digits(phone: string): string {
  const digits = (phone || '').replace(/\D/g, '');
  return digits.length >= 10 ? digits.slice(-10) : digits;
}

export function getBgosConciergeDigits(): string {
  const configured =
    process.env.BGOS_CONCIERGE_WHATSAPP_NUMBER || DEFAULT_BGOS_CONCIERGE_DIGITS;
  return normalizeLast10Digits(configured) || DEFAULT_BGOS_CONCIERGE_DIGITS;
}

/**
 * Determine whether an inbound Meta WhatsApp webhook payload was sent to the
 * BGOS Growth Concierge number (+91 8210883772 by default).
 */
export function isBgosConciergeWebhookTarget(metadata?: {
  display_phone_number?: string;
  phone_number_id?: string;
} | null): boolean {
  if (!metadata) return false;
  const configuredPhoneNumberId = (process.env.BGOS_CONCIERGE_PHONE_NUMBER_ID || '').trim();
  if (configuredPhoneNumberId && metadata.phone_number_id === configuredPhoneNumberId) {
    return true;
  }
  const displayDigits = normalizeLast10Digits(metadata.display_phone_number || '');
  return Boolean(displayDigits && displayDigits === getBgosConciergeDigits());
}

/**
 * Detect whether a user message is Hinglish (Romanized Hindi) or English.
 */
export function detectConciergeLanguage(
  text: string,
  previous?: BgosConciergeLanguage,
): BgosConciergeLanguage {
  const lower = (text || '').toLowerCase();
  const hinglishHints = [
    'shuru',
    'karte',
    'hain',
    'hai',
    'kaise',
    'kya',
    'nahi',
    'aap',
    'mera',
    'meri',
    'dukaan',
    'madad',
    'batayein',
    'chahiye',
    'karo',
    'haan',
    'ji',
    'lena',
    'hoga',
    'free hai',
  ];
  if (hinglishHints.some((hint) => new RegExp(`\\b${hint}\\b`, 'i').test(lower))) {
    return 'hinglish';
  }
  if (previous) return previous;
  return 'hinglish';
}

export function buildConciergeConversationId(senderPhone: string): string {
  const last10 = normalizeLast10Digits(senderPhone) || senderPhone.replace(/\D/g, '');
  return `bgos_concierge_${last10}`;
}

export function parseConciergeState(metadataJson?: string | null): BgosConciergeSessionState {
  try {
    const parsed = JSON.parse(metadataJson || '{}') as Partial<BgosConciergeSessionState>;
    return {
      stage: parsed.stage || 'greeting',
      language: parsed.language === 'english' ? 'english' : 'hinglish',
      connectCode: parsed.connectCode,
      businessName: parsed.businessName,
      city: parsed.city,
      placeId: parsed.placeId,
      gbpTenantId: parsed.gbpTenantId,
      gbpConnected: Boolean(parsed.gbpConnected),
      selectedSocialAccountId: parsed.selectedSocialAccountId,
      gbpLocations: Array.isArray(parsed.gbpLocations) ? parsed.gbpLocations : undefined,
      websiteSlug: parsed.websiteSlug,
      websiteUrl: parsed.websiteUrl,
      reportUrl: parsed.reportUrl,
      planUrl: parsed.planUrl,
      pendingPost: parsed.pendingPost,
      pendingPostRequest: parsed.pendingPostRequest,
      pendingReview: parsed.pendingReview,
      gbpSnapshot: parsed.gbpSnapshot,
      lastDailyDigestDate: parsed.lastDailyDigestDate,
      candidates: Array.isArray(parsed.candidates) ? parsed.candidates : undefined,
      auditSummary: parsed.auditSummary,
      dripStep: typeof parsed.dripStep === 'number' ? parsed.dripStep : 0,
      lastInboundAt: parsed.lastInboundAt,
      lastOutboundAt: parsed.lastOutboundAt,
      subscribed: Boolean(parsed.subscribed),
      optedOut: Boolean(parsed.optedOut),
    };
  } catch {
    return {
      stage: 'greeting',
      language: 'hinglish',
      dripStep: 0,
    };
  }
}

export async function loadOrCreateConciergeSession(params: {
  senderPhone: string;
  senderName?: string;
  tenantId: string;
}): Promise<{
  conversationDbId: string;
  conversationId: string;
  customerName?: string;
  state: BgosConciergeSessionState;
  isNew: boolean;
}> {
  const conversationId = buildConciergeConversationId(params.senderPhone);
  const existing = await db.conversation.findUnique({
    where: { conversationId },
    select: { id: true, metadataJson: true, customerName: true },
  });

  if (existing) {
    return {
      conversationDbId: existing.id,
      conversationId,
      customerName: existing.customerName || params.senderName,
      state: parseConciergeState(existing.metadataJson),
      isNew: false,
    };
  }

  const initialState: BgosConciergeSessionState = {
    stage: 'greeting',
    language: 'hinglish',
    dripStep: 0,
  };

  const created = await db.conversation.create({
    data: {
      conversationId,
      customerPhone: params.senderPhone,
      customerName: params.senderName || null,
      customerWhatsappId: params.senderPhone,
      channel: BGOS_CONCIERGE_CHANNEL,
      status: 'active',
      currentStage: 'greeting',
      tenantId: params.tenantId,
      metadataJson: JSON.stringify(initialState),
    },
    select: { id: true },
  });

  return {
    conversationDbId: created.id,
    conversationId,
    customerName: params.senderName,
    state: initialState,
    isNew: true,
  };
}

export async function saveConciergeSessionState(params: {
  conversationDbId: string;
  state: BgosConciergeSessionState;
  lastDirection?: 'inbound' | 'outbound';
  lastMessageBody?: string;
  customerName?: string;
}): Promise<void> {
  await db.conversation.update({
    where: { id: params.conversationDbId },
    data: {
      currentStage: params.state.stage,
      metadataJson: JSON.stringify(params.state),
      lastMessageAt: new Date(),
      ...(params.lastDirection ? { lastDirection: params.lastDirection } : {}),
      ...(params.lastMessageBody ? { lastMessageBody: params.lastMessageBody.slice(0, 500) } : {}),
      ...(params.customerName ? { customerName: params.customerName } : {}),
    },
  });
}
