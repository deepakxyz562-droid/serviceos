import { db } from '@/lib/db';
import { sendWhatsAppMessage } from '@/lib/whatsapp-send';
import { notifyOwner } from '@/lib/owner-notifications';
import { parseOrderDeskSettings } from '@/lib/bgos-business-mode';
import {
  buildOrderCustomerWhatsappMessage,
  extractOrderFromLead,
  formatOrderNumber,
  isProductOrderLead,
  mapOrderStatusToLeadStatus,
} from '@/lib/bgos-orders';
import { resolveCountryCode } from '@/lib/bgos-business-sanitizers';

function safeParseArray(raw: string | null | undefined): any[] {
  try {
    const parsed = JSON.parse(raw || '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function phoneDigitsTail(phone?: string | null): string {
  const digits = String(phone || '').replace(/\D/g, '');
  return digits.length >= 8 ? digits.slice(-10) : digits;
}

export interface StaffRecipient {
  id: string;
  name: string;
  phone: string;
  role: string;
}

export async function resolveOrderDeskStaffChain(params: {
  tenantId: string;
  staffRoutingUserIds?: string[];
}): Promise<StaffRecipient[]> {
  const users = await db.user
    .findMany({
      where: { tenantId: params.tenantId, isActive: true },
      select: { id: true, name: true, email: true, role: true, phone: true },
      orderBy: { createdAt: 'asc' },
      take: 30,
    })
    .catch(() => []);

  const withPhones = users
    .filter((u) => typeof u.phone === 'string' && u.phone.replace(/\D/g, '').length >= 8)
    .map((u) => ({
      id: u.id,
      name: (u.name || u.email.split('@')[0] || 'Staff').trim(),
      phone: u.phone!.trim(),
      role: u.role,
    }));

  const preferred = params.staffRoutingUserIds || [];
  if (preferred.length === 0) {
    // Prioritize staff/manager first, then admin/owner
    return withPhones.sort((a, b) => {
      const rank = (r: string) => (r === 'staff' ? 0 : r === 'manager' ? 1 : 2);
      return rank(a.role) - rank(b.role);
    });
  }

  const byId = new Map(withPhones.map((u) => [u.id, u]));
  const ordered: StaffRecipient[] = [];
  for (const id of preferred) {
    const match = byId.get(id);
    if (match) ordered.push(match);
  }
  return ordered;
}

export async function dispatchOrderAlertToStaff(params: {
  tenantId: string;
  leadId: string;
  stepIndex?: number;
  escalateReason?: string;
}): Promise<{ dispatched: boolean; staffName?: string; escalatedToOwner?: boolean }> {
  const stepIndex = params.stepIndex ?? 0;

  const [tenant, lead] = await Promise.all([
    db.tenant.findUnique({
      where: { id: params.tenantId },
      select: {
        id: true,
        name: true,
        phone: true,
        currency: true,
        country: true,
        address: true,
        industry: true,
        settingsJson: true,
      },
    }),
    db.lead.findFirst({
      where: { id: params.leadId, tenantId: params.tenantId, deletedAt: null },
      select: {
        id: true,
        title: true,
        name: true,
        phone: true,
        status: true,
        value: true,
        description: true,
        address: true,
        serviceType: true,
        tagsJson: true,
        lineItemsJson: true,
        notesJson: true,
        createdAt: true,
        updatedAt: true,
      },
    }),
  ]);

  if (!tenant || !lead) return { dispatched: false };

  let settings: Record<string, any> = {};
  try {
    settings = tenant.settingsJson ? JSON.parse(tenant.settingsJson) : {};
  } catch {}

  const deskCfg = parseOrderDeskSettings(settings, tenant.industry);
  if (!deskCfg.modules.staffEscalation) {
    return { dispatched: false };
  }

  const currency = tenant.currency || (tenant.country === 'IN' ? 'INR' : 'USD');
  const symbol = currency === 'INR' ? '₹' : '$';
  const order = extractOrderFromLead(lead, currency, resolveCountryCode(tenant));
  const chain = await resolveOrderDeskStaffChain({
    tenantId: tenant.id,
    staffRoutingUserIds: deskCfg.staffRoutingUserIds,
  });

  const targetStaff = chain[stepIndex] || null;
  const itemSummary = order.items
    .map((i) => `• ${i.quantity}× ${i.name}${i.variantLabel ? ` (${i.variantLabel})` : ''}`)
    .join('\n');

  const preOrderTag = order.scheduledFor === 'tomorrow' ? '📅 *NEXT-DAY PRE-ORDER*\n' : '';
  const zoneLine = order.deliveryZoneName
    ? `\n🚚 *Zone:* ${order.deliveryZoneName}${order.deliveryFee ? ` (+${symbol}${order.deliveryFee})` : ''}`
    : order.address
      ? `\n📍 *Address:* ${order.address}`
      : `\n🏪 *Mode:* ${order.fulfillment}`;

  const escalationPrefix =
    stepIndex > 0
      ? `⚠️ *ESCALATED ORDER (#${order.orderNumber})*\n${params.escalateReason || 'Previous staff did not respond in time.'}\n\n`
      : `🔔 *New Order Alert — ${tenant.name}*\n`;

  const bodyText =
    `${escalationPrefix}${preOrderTag}` +
    `*Order:* #${order.orderNumber}\n` +
    `*Customer:* ${order.customerName} (${order.customerPhone})\n` +
    `${itemSummary}\n` +
    `*Total:* ${symbol}${order.totalAmount}` +
    zoneLine +
    `\n*Payment:* ${order.paymentStatus === 'paid' ? '✅ PAID' : `${(order.paymentMethod || 'COD').toUpperCase()} (Pending)`}`;

  if (targetStaff) {
    await sendWhatsAppMessage({
      tenantId: tenant.id,
      to: targetStaff.phone,
      type: 'interactive',
      message: bodyText,
      interactiveButtons: [
        { id: `staff_accept_${order.id}`, title: '✅ Accept Order' },
        { id: `staff_pass_${order.id}`, title: '⏭️ Pass to Next' },
      ],
    }).catch(() => null);

    const prevNotes = safeParseArray(lead.notesJson);
    prevNotes.push({
      at: new Date().toISOString(),
      type: 'order_escalation',
      assignedStaffId: targetStaff.id,
      assignedStaffName: targetStaff.name,
      escalationStep: stepIndex,
      staffAlertSentAt: new Date().toISOString(),
      ...(stepIndex > 0 ? { escalatedAt: new Date().toISOString() } : {}),
    });

    await db.lead
      .update({
        where: { id: lead.id },
        data: { notesJson: JSON.stringify(prevNotes) },
      })
      .catch(() => null);
  }

  let escalatedToOwner = false;
  if (stepIndex > 0 || !targetStaff) {
    escalatedToOwner = true;
    const ownerTitle =
      stepIndex > 0
        ? `Order #${order.orderNumber} escalated`
        : `New Order #${order.orderNumber}`;
    const ownerMsg = targetStaff
      ? `Unaccepted for ${deskCfg.escalationMinutes} mins — reassigned to ${targetStaff.name}.`
      : `${order.customerName} placed order #${order.orderNumber} (${symbol}${order.totalAmount}).`;
    const shouldWa = Boolean(
      tenant.phone && (!targetStaff || phoneDigitsTail(tenant.phone) !== phoneDigitsTail(targetStaff.phone)),
    );

    await notifyOwner(tenant.id, {
      eventType: 'order_escalation',
      eventLabel: ownerTitle,
      leadId: lead.id,
      pushTitle: ownerTitle,
      pushBody: ownerMsg,
      actionUrl: '/?view=orderDesk',
      smsMessage: false,
      ...(shouldWa ? { whatsappMessage: `🔔 *${ownerTitle}*\n${ownerMsg}` } : {}),
    }).catch(() => null);
  }

  return {
    dispatched: Boolean(targetStaff || escalatedToOwner),
    staffName: targetStaff?.name,
    escalatedToOwner,
  };
}

export async function handleStaffWhatsappAction(params: {
  buttonId: string;
  senderPhone: string;
  tenantId?: string | null;
}): Promise<{ handled: boolean }> {
  const { buttonId, senderPhone } = params;
  const match = buttonId.match(/^staff_(accept|pass|ready|paid)_([a-zA-Z0-9_-]+)$/);
  if (!match) return { handled: false };

  const action = match[1] as 'accept' | 'pass' | 'ready' | 'paid';
  const orderId = match[2];

  const lead = await db.lead
    .findFirst({
      where: {
        id: orderId,
        deletedAt: null,
        ...(params.tenantId ? { tenantId: params.tenantId } : {}),
      },
      select: {
        id: true,
        tenantId: true,
        title: true,
        name: true,
        phone: true,
        status: true,
        value: true,
        description: true,
        address: true,
        serviceType: true,
        tagsJson: true,
        lineItemsJson: true,
        notesJson: true,
        createdAt: true,
        updatedAt: true,
      },
    })
    .catch(() => null);

  if (!lead || !lead.tenantId) return { handled: false };
  const tenantId = lead.tenantId;

  const tenant = await db.tenant.findUnique({
    where: { id: tenantId },
    select: { id: true, name: true, currency: true, country: true, address: true, phone: true },
  });
  if (!tenant) return { handled: false };

  // Find acting staff member by phone tail
  const tail = phoneDigitsTail(senderPhone);
  const staffUser = tail
    ? await db.user
        .findFirst({
          where: { tenantId, phone: { contains: tail } },
          select: { id: true, name: true, email: true },
        })
        .catch(() => null)
    : null;
  const staffName = staffUser?.name || staffUser?.email?.split('@')[0] || 'Staff';
  const currency = tenant.currency || (tenant.country === 'IN' ? 'INR' : 'USD');
  const order = extractOrderFromLead(lead, currency, resolveCountryCode(tenant));

  if (action === 'pass') {
    await dispatchOrderAlertToStaff({
      tenantId: tenant.id,
      leadId: lead.id,
      stepIndex: (order.escalationStep ?? 0) + 1,
      escalateReason: `${staffName} passed this order.`,
    });
    await sendWhatsAppMessage({
      tenantId: tenant.id,
      to: senderPhone,
      type: 'text',
      message: `👍 Passed order #${order.orderNumber} to the next team member.`,
    }).catch(() => null);
    return { handled: true };
  }

  const prevTags = safeParseArray(lead.tagsJson).filter(
    (t): t is string => typeof t === 'string' && !t.startsWith('order_status:'),
  );
  if (!prevTags.includes('product_order')) prevTags.push('product_order');
  const prevNotes = safeParseArray(lead.notesJson);

  if (action === 'paid') {
    prevTags.push(`order_status:${order.status}`);
    prevNotes.push({
      at: new Date().toISOString(),
      by: staffUser?.id || senderPhone,
      type: 'order_payment',
      paymentStatus: 'paid',
      paymentMethod: order.paymentMethod || 'upi',
      markedPaidAt: new Date().toISOString(),
      text: `Marked PAID by ${staffName} via WhatsApp.`,
    });
    await db.lead.update({
      where: { id: lead.id },
      data: { notesJson: JSON.stringify(prevNotes), tagsJson: JSON.stringify(Array.from(new Set(prevTags))) },
    });
    await sendWhatsAppMessage({
      tenantId: tenant.id,
      to: senderPhone,
      type: 'text',
      message: `✅ Payment recorded as PAID for order #${order.orderNumber}.`,
    }).catch(() => null);
    return { handled: true };
  }

  const nextStatus = action === 'accept' ? 'confirmed' : 'ready';
  prevTags.push(`order_status:${nextStatus}`);
  prevNotes.push({
    at: new Date().toISOString(),
    by: staffUser?.id || senderPhone,
    type: 'order_status',
    orderStatus: nextStatus,
    ...(staffUser ? { assignedStaffId: staffUser.id, assignedStaffName: staffName } : {}),
    text: `${nextStatus === 'confirmed' ? 'Accepted' : 'Marked Ready'} by ${staffName} via WhatsApp.`,
  });

  await db.lead.update({
    where: { id: lead.id },
    data: {
      status: mapOrderStatusToLeadStatus(nextStatus),
      tagsJson: JSON.stringify(Array.from(new Set(prevTags))),
      notesJson: JSON.stringify(prevNotes),
    },
  });

  // Notify customer automatically
  if (order.customerPhone) {
    const custMsg = buildOrderCustomerWhatsappMessage({
      businessName: tenant.name,
      orderNumber: order.orderNumber || formatOrderNumber(lead.id),
      customerName: order.customerName,
      items: order.items,
      fulfillment: order.fulfillment,
      status: nextStatus,
      totalAmount: order.totalAmount,
      currency,
    });
    await sendWhatsAppMessage({
      tenantId: tenant.id,
      to: order.customerPhone,
      type: 'text',
      message: custMsg,
    }).catch(() => null);
  }

  if (nextStatus === 'confirmed') {
    await sendWhatsAppMessage({
      tenantId: tenant.id,
      to: senderPhone,
      type: 'interactive',
      message: `✅ Order #${order.orderNumber} assigned to *${staffName}*! Tap below when ready:`,
      interactiveButtons: [
        { id: `staff_ready_${lead.id}`, title: '🍽️ Mark Ready' },
        { id: `staff_paid_${lead.id}`, title: '₹ Mark Paid' },
      ],
    }).catch(() => null);
  } else {
    await sendWhatsAppMessage({
      tenantId: tenant.id,
      to: senderPhone,
      type: 'text',
      message: `🎉 Order #${order.orderNumber} marked READY! Customer notified automatically.`,
    }).catch(() => null);
  }

  return { handled: true };
}

/**
 * Sweep unaccepted `pending` orders older than tenant's `escalationMinutes` (default 5 min)
 * and escalate to the next on-duty staff + notify owner.
 */
export async function runOrderDeskEscalationSweep(): Promise<{
  checked: number;
  escalated: number;
}> {
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const candidates = await db.lead
    .findMany({
      where: {
        deletedAt: null,
        status: 'new',
        createdAt: { gte: since },
      },
      select: {
        id: true,
        tenantId: true,
        title: true,
        name: true,
        phone: true,
        status: true,
        value: true,
        description: true,
        address: true,
        serviceType: true,
        tagsJson: true,
        lineItemsJson: true,
        notesJson: true,
        createdAt: true,
        updatedAt: true,
      },
      take: 100,
    })
    .catch(() => []);

  const tenantCache = new Map<string, { industry?: string | null; settingsJson?: string | null } | null>();
  let escalated = 0;

  for (const row of candidates) {
    if (!row.tenantId) continue;
    if (!isProductOrderLead(row)) continue;
    const order = extractOrderFromLead(row);
    if (order.status !== 'pending') continue;
    if (!order.staffAlertSentAt) continue;

    let tenantInfo = tenantCache.get(row.tenantId);
    if (tenantInfo === undefined) {
      tenantInfo = await db.tenant
        .findUnique({
          where: { id: row.tenantId },
          select: { industry: true, settingsJson: true },
        })
        .catch(() => null);
      tenantCache.set(row.tenantId, tenantInfo);
    }
    if (!tenantInfo) continue;

    let parsedSettings: Record<string, any> = {};
    try {
      parsedSettings = tenantInfo.settingsJson ? JSON.parse(tenantInfo.settingsJson) : {};
    } catch {}
    const deskCfg = parseOrderDeskSettings(parsedSettings, tenantInfo.industry);
    if (!deskCfg.modules.staffEscalation) continue;

    const elapsedMs = Date.now() - new Date(order.staffAlertSentAt).getTime();
    const limitMs = Math.max(1, deskCfg.escalationMinutes || 5) * 60 * 1000;
    const currentStep = order.escalationStep ?? 0;

    if (elapsedMs >= limitMs && currentStep < 3) {
      const res = await dispatchOrderAlertToStaff({
        tenantId: row.tenantId,
        leadId: row.id,
        stepIndex: currentStep + 1,
        escalateReason: `No staff accepted within ${deskCfg.escalationMinutes} mins.`,
      }).catch(() => ({ dispatched: false }));
      if (res.dispatched) escalated += 1;
    }
  }

  return { checked: candidates.length, escalated };
}
