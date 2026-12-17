/** Shared API stage values; older records are normalized for display/filtering. */
export const leadStages = [
  'new_lead',
  'contacted',
  'interested',
  'qualified',
  'quote_sent',
  'confirmed',
  'negotiation',
  'won',
  'purchased',
  'lost',
  'not_interested',
] as const;
export const leadLabels: Record<string, string> = {
  new_lead: 'New',
  contacted: 'Contacted',
  interested: 'Interested',
  qualified: 'Qualified',
  quote_sent: 'Proposal',
  confirmed: 'Confirmed',
  negotiation: 'Negotiation',
  won: 'Won',
  purchased: 'Purchased',
  lost: 'Lost',
  not_interested: 'Not Interested',
};
export function leadStage(status: string) {
  return ({ new: 'new_lead', proposal: 'quote_sent' } as Record<string, string>)[status] || status;
}

export type SmartLeadQueue = 'none' | 'callback_requested' | 'confirmed_noshow' | 'missed_followup';

export const SMART_LEAD_QUEUE_LABELS: Array<{ id: Exclude<SmartLeadQueue, 'none'>; label: string }> = [
  { id: 'callback_requested', label: 'Callback Requested' },
  { id: 'confirmed_noshow', label: 'Confirmed / No-Show' },
  { id: 'missed_followup', label: 'Missed Follow-Up' },
];

export function matchesSmartLeadQueue(
  lead: {
    status: string;
    source?: string | null;
    description?: string | null;
    followUpAt?: string | null;
    tagsJson?: string | null;
    notesJson?: string | null;
  },
  queue: SmartLeadQueue,
  nowMs = Date.now(),
): boolean {
  if (queue === 'none') return true;
  const stage = leadStage(lead.status);
  const isClosed = ['won', 'purchased', 'lost', 'not_interested', 'archived'].includes(stage);

  if (queue === 'callback_requested') {
    const blob = `${lead.description || ''} ${lead.tagsJson || ''} ${lead.notesJson || ''}`.toLowerCase();
    return /callback|call back|call me|whatsapp_callback/.test(blob) && !isClosed;
  }

  if (queue === 'confirmed_noshow') {
    return stage === 'confirmed';
  }

  if (queue === 'missed_followup') {
    if (isClosed || !lead.followUpAt) return false;
    const ts = Date.parse(lead.followUpAt);
    return Number.isFinite(ts) && ts < nowMs;
  }

  return true;
}

const LEAD_SOURCE_LABELS: Record<string, string> = {
  google_ai_mode: 'Google AI Mode',
  google_ai: 'Google AI Mode',
  bgos_business_page: 'Business Page',
  public_booking: 'Business Page',
  public_quote: 'Business Page Quote',
  public_request: 'Business Page Request',
  scheduling_link: 'Booking Link',
  form_submission: 'Form',
  ai_chat_widget: 'AI Chat',
  ai_chatbot_escalation: 'AI Chat',
  whatsapp: 'WhatsApp',
  google_business: 'Google Business',
  phone_call: 'Phone Call',
  walk_in: 'Walk-in',
  website: 'Website',
  referral: 'Referral',
  manual: 'Direct',
};

/** Formats raw lead source codes into readable channel labels for mobile CRM lists. */
export function formatLeadSourceLabel(source?: string | null): string {
  const raw = String(source || '').trim();
  if (!raw) return 'Direct';
  const normalized = raw.toLowerCase().replace(/[\s-]+/g, '_');
  if (LEAD_SOURCE_LABELS[normalized]) return LEAD_SOURCE_LABELS[normalized];
  if (raw.includes('_')) {
    return raw
      .split('_')
      .filter(Boolean)
      .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
      .join(' ');
  }
  return raw;
}
