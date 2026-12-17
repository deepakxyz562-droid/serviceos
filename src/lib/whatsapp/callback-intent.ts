import { db } from '@/lib/db';

const CALLBACK_PATTERN =
  /\b(call\s*back|callback|call\s*me|ring\s*me|phone\s*me|speak\s*with|talk\s*to\s*someone|call\s*kare|call\s*karo|baat\s*kar)\b/i;

const INTEREST_PATTERN =
  /\b(interested|membership|pricing|price|plans?|fees?|book|appointment|demo|quote|join)\b/i;

export function detectCallbackIntent(text: string): {
  isCallback: boolean;
  isInterested: boolean;
} {
  const clean = (text || '').trim();
  if (!clean) return { isCallback: false, isInterested: false };
  return {
    isCallback: CALLBACK_PATTERN.test(clean),
    isInterested: INTEREST_PATTERN.test(clean),
  };
}

/**
 * Best-effort auto-tagging of an open Lead when a customer asks for a callback
 * or shows buying interest in WhatsApp AI chat.
 */
export async function tagLeadCallbackIfDetected(params: {
  tenantId: string;
  phone: string;
  messageText: string;
}): Promise<{ tagged: boolean; leadId?: string }> {
  const { isCallback, isInterested } = detectCallbackIntent(params.messageText);
  if (!isCallback && !isInterested) return { tagged: false };

  const digits = (params.phone || '').replace(/\D/g, '');
  const last10 = digits.length >= 10 ? digits.slice(-10) : digits;
  if (!last10) return { tagged: false };

  const lead = await db.lead
    .findFirst({
      where: {
        tenantId: params.tenantId,
        deletedAt: null,
        phone: { contains: last10 },
      },
      orderBy: { updatedAt: 'desc' },
      select: {
        id: true,
        status: true,
        tagsJson: true,
        followUpAt: true,
      },
    })
    .catch(() => null);

  if (!lead) return { tagged: false };

  let tags: string[] = [];
  try {
    const parsed = JSON.parse(lead.tagsJson || '[]');
    if (Array.isArray(parsed)) tags = parsed.map(String);
  } catch {
    tags = [];
  }
  if (isCallback && !tags.includes('whatsapp_callback')) {
    tags.push('whatsapp_callback');
  }
  if (isInterested && !tags.includes('whatsapp_interested')) {
    tags.push('whatsapp_interested');
  }

  const nextStatus =
    isInterested && (lead.status === 'new' || lead.status === 'new_lead')
      ? 'interested'
      : lead.status;

  const nextFollowUpAt =
    isCallback && !lead.followUpAt
      ? new Date(Date.now() + 2 * 60 * 60 * 1000)
      : lead.followUpAt;

  await db.lead
    .update({
      where: { id: lead.id },
      data: {
        tagsJson: JSON.stringify(tags),
        status: nextStatus,
        followUpAt: nextFollowUpAt,
      },
    })
    .catch(() => {});

  return { tagged: true, leadId: lead.id };
}
