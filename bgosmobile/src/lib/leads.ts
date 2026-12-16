/** Shared API stage values; older records are normalized for display/filtering. */
export const leadStages = ['new_lead', 'contacted', 'qualified', 'quote_sent', 'negotiation', 'won', 'lost'] as const;
export const leadLabels: Record<string, string> = { new_lead: 'New', contacted: 'Contacted', qualified: 'Qualified', quote_sent: 'Proposal', negotiation: 'Negotiation', won: 'Won', lost: 'Lost' };
export function leadStage(status: string) { return ({ new: 'new_lead', proposal: 'quote_sent' } as Record<string, string>)[status] || status; }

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
