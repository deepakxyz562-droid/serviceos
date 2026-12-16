import { db } from '@/lib/db';
import { notifyOwner } from '@/lib/owner-notifications';
import { formatOrderNumber } from '@/lib/bgos-orders';

export interface AgentAwayModeConfig {
  enabled?: boolean;
  note?: string | null;
  untilDate?: string | null;
  presetKey?: string | null;
}

export interface CapturedAgentOrder {
  item: string;
  variant?: string;
  notes?: string;
  customerName?: string;
  customerPhone?: string;
  quantity?: number;
  fulfillment?: 'pickup' | 'delivery' | 'in_store';
}

const ORDER_MARKER_REGEX = /<<<ORDER_CAPTURED:\s*(\{[\s\S]*?\})\s*>>>/;

/**
 * Formats an owner away/leave/holiday override into a deterministic prompt block
 * shared by both Public Web Chat and WhatsApp AI auto-responder.
 */
export function buildAwayModeDirective(awayMode?: AgentAwayModeConfig | null): string {
  if (!awayMode?.enabled) return '';
  const note = (awayMode.note || '').trim();
  const until = (awayMode.untilDate || '').trim();
  const parts: string[] = [
    'OWNER AVAILABILITY / TEMPORARY INSTRUCTION (PRIORITY OVERRIDE):',
    note
      ? `- ${note}`
      : '- The business owner is currently away / on leave. Politely let customers know right away, while still capturing their inquiry, booking request, or custom order details.',
  ];
  if (until) {
    parts.push(`- Expected return / effective until: ${until}.`);
  }
  return parts.join('\n');
}

/**
 * Instructs the AI to qualify custom product/service orders step-by-step and emit
 * a structured <<<ORDER_CAPTURED: {...}>>> marker once item + contact details are ready.
 */
export function buildGuidedOrderPrompt(params: {
  businessName: string;
  orderIntakeEnabled?: boolean;
}): string {
  if (params.orderIntakeEnabled === false) return '';
  return [
    'CUSTOM ORDER & REQUEST QUALIFICATION:',
    `- When a customer wants to buy, order, or customize a product/service from ${params.businessName}:`,
    '  1. Ask concise follow-up questions one or two at a time (e.g. customization details, size/variant, quantity, pickup vs. delivery) instead of dumping a long form.',
    '  2. Once you have the item + key preferences AND the customer\'s name & phone (if not already in conversation context), confirm the structured summary back to them.',
    '  3. On that confirmation turn ONLY, append at the very end of your message: <<<ORDER_CAPTURED: {"item":"<item name>","variant":"<size/options>","notes":"<details>","customerName":"<name>","customerPhone":"<phone>","quantity":1,"fulfillment":"pickup"}>>>.',
  ].join('\n');
}

/**
 * Extracts and strips <<<ORDER_CAPTURED: {...}>>> from an AI response.
 */
export function extractCapturedOrder(rawReply: string): {
  cleanReply: string;
  capturedOrder: CapturedAgentOrder | null;
} {
  if (!rawReply) return { cleanReply: '', capturedOrder: null };
  const match = rawReply.match(ORDER_MARKER_REGEX);
  if (!match) {
    return { cleanReply: rawReply.trim(), capturedOrder: null };
  }

  let capturedOrder: CapturedAgentOrder | null = null;
  try {
    const parsed = JSON.parse(match[1]);
    if (parsed && typeof parsed === 'object' && typeof parsed.item === 'string' && parsed.item.trim()) {
      const qtyRaw = Number(parsed.quantity);
      const fulfillmentRaw = typeof parsed.fulfillment === 'string' ? parsed.fulfillment.trim() : '';
      capturedOrder = {
        item: parsed.item.trim().slice(0, 160),
        variant: typeof parsed.variant === 'string' ? parsed.variant.trim().slice(0, 160) : undefined,
        notes: typeof parsed.notes === 'string' ? parsed.notes.trim().slice(0, 500) : undefined,
        customerName:
          typeof parsed.customerName === 'string' ? parsed.customerName.trim().slice(0, 120) : undefined,
        customerPhone:
          typeof parsed.customerPhone === 'string' ? parsed.customerPhone.trim().slice(0, 40) : undefined,
        quantity: Number.isFinite(qtyRaw) && qtyRaw >= 1 ? Math.min(99, Math.round(qtyRaw)) : 1,
        fulfillment:
          fulfillmentRaw === 'delivery' || fulfillmentRaw === 'in_store' || fulfillmentRaw === 'pickup'
            ? fulfillmentRaw
            : 'pickup',
      };
    }
  } catch {
    capturedOrder = null;
  }

  const cleanReply = rawReply.replace(ORDER_MARKER_REGEX, '').trim();
  return { cleanReply, capturedOrder };
}

/**
 * Saves an AI-qualified order as a structured Lead (tagged product_order) and notifies the owner.
 */
export async function persistCapturedAgentOrder(params: {
  tenantId: string;
  businessName: string;
  publicSlug?: string;
  channel: 'whatsapp' | 'mini_site';
  order: CapturedAgentOrder;
  fallbackCustomerName?: string | null;
  fallbackCustomerPhone?: string | null;
  fallbackCustomerEmail?: string | null;
}): Promise<{ leadId: string; orderNumber: string } | null> {
  const customerName =
    params.order.customerName || params.fallbackCustomerName || 'Customer';
  const customerPhone =
    params.order.customerPhone || params.fallbackCustomerPhone || '';
  const customerEmail = params.fallbackCustomerEmail || undefined;
  const qty = params.order.quantity || 1;
  const variantSuffix = params.order.variant ? ` (${params.order.variant})` : '';
  const itemSummary = `${qty}x ${params.order.item}${variantSuffix}`;
  const fulfillmentMode = params.order.fulfillment || 'pickup';

  let customerId: string | undefined;
  if (customerPhone || customerEmail) {
    try {
      const orClauses: Array<Record<string, string>> = [];
      if (customerPhone) orClauses.push({ phone: customerPhone });
      if (customerEmail) orClauses.push({ email: customerEmail });
      let customer = orClauses.length
        ? await db.customer.findFirst({
            where: { tenantId: params.tenantId, OR: orClauses },
            select: { id: true },
          })
        : null;
      if (!customer) {
        customer = await db.customer.create({
          data: {
            tenantId: params.tenantId,
            name: customerName,
            phone: customerPhone || undefined,
            email: customerEmail,
            source: params.channel === 'whatsapp' ? 'whatsapp' : 'bgos_business_page',
          },
          select: { id: true },
        });
      }
      customerId = customer.id;
    } catch {
      /* non-fatal */
    }
  }

  const lead = await db.lead.create({
    data: {
      title: `[AI Order] ${customerName} — ${itemSummary}`.slice(0, 180),
      name: customerName,
      phone: customerPhone || 'Not provided',
      email: customerEmail,
      source: params.channel === 'whatsapp' ? 'whatsapp' : 'ai_chat_widget',
      status: 'new',
      priority: 'high',
      serviceType: params.order.item,
      description: [
        `Item: ${itemSummary}`,
        params.order.notes ? `Details: ${params.order.notes}` : null,
        `Fulfillment: ${fulfillmentMode}`,
      ]
        .filter(Boolean)
        .join('\n'),
      customerId,
      tenantId: params.tenantId,
      tagsJson: JSON.stringify(['product_order', 'ai_captured_order', fulfillmentMode, 'order_status:pending']),
      lineItemsJson: JSON.stringify([
        {
          name: `${params.order.item}${variantSuffix}`,
          quantity: qty,
          unitPrice: 0,
          lineTotal: 0,
        },
      ]),
      notesJson: JSON.stringify([
        {
          at: new Date().toISOString(),
          by: 'ai_agent',
          type: 'order_status',
          orderStatus: 'pending',
          text: `Structured order captured by AI Agent on ${params.channel}.`,
        },
      ]),
    },
    select: { id: true },
  });

  const orderNumber = formatOrderNumber(lead.id);
  const pageUrl = params.publicSlug ? `https://bgos.site/${params.publicSlug}` : undefined;

  notifyOwner(params.tenantId, {
    eventType: 'lead.created',
    eventLabel: `New AI Order ${orderNumber}`,
    leadId: lead.id,
    customerId,
    actionUrl: '/leads',
    smsMessage: false,
    emailSubject: `New AI Order ${orderNumber}: ${itemSummary} — ${params.businessName}`,
    emailText: [
      `Your AI assistant captured a new custom order for ${params.businessName}:`,
      `Order: ${orderNumber}`,
      `Item: ${itemSummary}`,
      `Customer: ${customerName}`,
      customerPhone ? `Phone: ${customerPhone}` : null,
      params.order.notes ? `Details: ${params.order.notes}` : null,
    ]
      .filter(Boolean)
      .join('\n'),
    pushTitle: `New AI Order ${orderNumber}: ${customerName}`,
    pushBody: `${itemSummary}${customerPhone ? ` · ${customerPhone}` : ''}`,
    contactName: customerName,
    contactEmail: customerEmail || null,
    contactPhone: customerPhone || null,
    pageUrl,
    sourceLabel: params.channel === 'whatsapp' ? 'whatsapp_ai_order' : 'chat_ai_order',
    replyTo: customerEmail,
  }).catch((err) => {
    console.warn('[away-and-order] notifyOwner failed:', err);
  });

  return { leadId: lead.id, orderNumber };
}
