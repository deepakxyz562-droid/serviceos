import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getAuthUser } from '@/lib/auth';
import { sendWhatsAppMessage } from '@/lib/whatsapp-send';
import { resolveCountryCode } from '@/lib/bgos-business-sanitizers';
import {
  buildOrderCustomerWhatsappMessage,
  buildWaMeUrl,
  computeOrderDeskEodSummary,
  extractOrderFromLead,
  formatOrderNumber,
  isProductOrderLead,
  mapOrderStatusToLeadStatus,
  VALID_ORDER_STATUSES,
} from '@/lib/bgos-orders';
import {
  evaluateDeskAvailability,
  getBusinessModeUiCopy,
  parseOrderDeskSettings,
} from '@/lib/bgos-business-mode';
import { adjustBgosInventoryStock, parseBgosProducts } from '@/lib/bgos-store-catalog';
import { dispatchOrderAlertToStaff } from '@/lib/whatsapp/order-desk-dispatch';
import type { BgosOrderPaymentStatus, BgosOrderStatus } from '../../../../../shared/bgos-contracts';

function safeParseArray(raw: string | null | undefined): unknown[] {
  try {
    const parsed = JSON.parse(raw || '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function safeParseObj(raw: string | null | undefined): Record<string, any> {
  try {
    const parsed = JSON.parse(raw || '{}');
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function isSameLocalDay(isoDate: string): boolean {
  try {
    const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' });
    return fmt.format(new Date(isoDate)) === fmt.format(new Date());
  } catch {
    return isoDate.slice(0, 10) === new Date().toISOString().slice(0, 10);
  }
}

export async function GET(request: NextRequest) {
  const user = await getAuthUser(request);
  if (!user?.tenantId || user.role === 'customer') {
    return NextResponse.json({ error: 'Workspace authentication required' }, { status: 401 });
  }

  try {
    const [tenant, waProvider, rows] = await Promise.all([
      db.tenant.findUnique({
        where: { id: user.tenantId },
        select: {
          id: true,
          name: true,
          currency: true,
          country: true,
          address: true,
          phone: true,
          industry: true,
          settingsJson: true,
        },
      }),
      db.communicationProvider
        .findFirst({
          where: { tenantId: user.tenantId, channel: 'whatsapp', isActive: true },
          select: { id: true },
        })
        .catch(() => null),
      db.lead.findMany({
        where: {
          tenantId: user.tenantId,
          deletedAt: null,
        },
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
        orderBy: { createdAt: 'desc' },
        take: 250,
      }),
    ]);

    if (!tenant) {
      return NextResponse.json({ error: 'Tenant not found' }, { status: 404 });
    }

    const currency = tenant.currency || (tenant.country === 'IN' ? 'INR' : 'USD');
    const tenantCountry = resolveCountryCode({
      country: tenant.country,
      address: tenant.address,
      phone: tenant.phone,
    });
    const orders = rows
      .filter((r) => isProductOrderLead(r))
      .map((r) => extractOrderFromLead(r, currency, tenantCountry));

    const pendingCount = orders.filter((o) => o.status === 'pending').length;
    const activeCount = orders.filter(
      (o) => o.status === 'pending' || o.status === 'confirmed' || o.status === 'ready',
    ).length;
    const unpaidCount = orders.filter(
      (o) => o.status !== 'cancelled' && o.paymentStatus !== 'paid',
    ).length;

    const settings = safeParseObj(tenant.settingsJson);
    const products = parseBgosProducts(settings);
    const orderDeskSettings = parseOrderDeskSettings(settings, tenant.industry);
    const uiCopy = getBusinessModeUiCopy(orderDeskSettings.mode);
    const availability = evaluateDeskAvailability(orderDeskSettings);

    const todayOrders = orders.filter((o) => isSameLocalDay(o.createdAt));
    const todaySummary = computeOrderDeskEodSummary(todayOrders, products);

    return NextResponse.json({
      orders,
      pendingCount,
      activeCount,
      unpaidCount,
      todaySales: todaySummary.totalSales,
      lowStockCount: todaySummary.lowStockItems.length,
      topItemName: todaySummary.topItems[0]?.name || null,
      currency,
      whatsappConnected: Boolean(waProvider?.id),
      orderDeskSettings,
      uiCopy,
      availability,
    });
  } catch (err) {
    console.error('[bgos/orders] GET failed:', err);
    return NextResponse.json({ error: 'Failed to load orders' }, { status: 500 });
  }
}

export async function PATCH(request: NextRequest) {
  const user = await getAuthUser(request);
  if (!user?.tenantId || user.role === 'customer') {
    return NextResponse.json({ error: 'Workspace authentication required' }, { status: 401 });
  }

  try {
    const body = await request.json().catch(() => ({}));
    const orderId = typeof body?.orderId === 'string' ? body.orderId.trim() : '';
    const nextStatus =
      typeof body?.status === 'string' && body.status.trim()
        ? (body.status.trim() as BgosOrderStatus)
        : undefined;
    const paymentStatus =
      body?.paymentStatus === 'paid' ||
      body?.paymentStatus === 'unpaid' ||
      body?.paymentStatus === 'detection_pending'
        ? (body.paymentStatus as BgosOrderPaymentStatus)
        : undefined;
    const paymentMethod =
      typeof body?.paymentMethod === 'string' && body.paymentMethod.trim()
        ? body.paymentMethod.trim().slice(0, 30)
        : undefined;
    const paymentRef =
      typeof body?.paymentRef === 'string' && body.paymentRef.trim()
        ? body.paymentRef.trim().slice(0, 80)
        : undefined;
    const escalateNext = body?.escalateToNextStaff === true;
    const notifyWhatsapp = body?.notifyCustomerWhatsapp === true;
    const customMessage =
      typeof body?.customMessage === 'string' ? body.customMessage.trim() : undefined;

    if (!orderId) {
      return NextResponse.json({ error: 'orderId is required' }, { status: 400 });
    }
    if (nextStatus && !(VALID_ORDER_STATUSES as readonly string[]).includes(nextStatus)) {
      return NextResponse.json({ error: 'Valid order status is required' }, { status: 400 });
    }
    if (!nextStatus && !paymentStatus && !escalateNext) {
      return NextResponse.json(
        { error: 'status, paymentStatus, or escalateToNextStaff is required' },
        { status: 400 },
      );
    }

    const [tenant, existingLead] = await Promise.all([
      db.tenant.findUnique({
        where: { id: user.tenantId },
        select: { id: true, name: true, currency: true, country: true, address: true, phone: true },
      }),
      db.lead.findFirst({
        where: { id: orderId, tenantId: user.tenantId, deletedAt: null },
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

    if (!tenant || !existingLead) {
      return NextResponse.json({ error: 'Order not found' }, { status: 404 });
    }

    const currency = tenant.currency || (tenant.country === 'IN' ? 'INR' : 'USD');
    const tenantCountry = resolveCountryCode({
      country: tenant.country,
      address: tenant.address,
      phone: tenant.phone,
    });
    const prevOrder = extractOrderFromLead(existingLead, currency, tenantCountry);

    if (escalateNext) {
      const escRes = await dispatchOrderAlertToStaff({
        tenantId: tenant.id,
        leadId: existingLead.id,
        stepIndex: (prevOrder.escalationStep ?? 0) + 1,
        escalateReason: 'Manually forwarded from Order Desk.',
      });
      return NextResponse.json({ ok: true, escalated: escRes });
    }

    const effectiveStatus = nextStatus || prevOrder.status;
    const prevTags = safeParseArray(existingLead.tagsJson).filter(
      (t): t is string => typeof t === 'string' && !t.startsWith('order_status:'),
    );
    if (!prevTags.includes('product_order')) prevTags.push('product_order');
    prevTags.push(`order_status:${effectiveStatus}`);

    const prevNotes = safeParseArray(existingLead.notesJson);
    if (nextStatus) {
      prevNotes.push({
        at: new Date().toISOString(),
        by: user.id,
        type: 'order_status',
        orderStatus: nextStatus,
        text: `Order status changed to ${nextStatus}.`,
      });
    }
    if (paymentStatus) {
      prevNotes.push({
        at: new Date().toISOString(),
        by: user.id,
        type: 'order_payment',
        paymentStatus,
        ...(paymentMethod ? { paymentMethod } : {}),
        ...(paymentRef ? { paymentRef } : {}),
        ...(paymentStatus === 'paid' ? { markedPaidAt: new Date().toISOString() } : {}),
        text:
          paymentStatus === 'paid'
            ? `Payment marked PAID (${(paymentMethod || 'UPI').toUpperCase()}${paymentRef ? ` · Ref: ${paymentRef}` : ''}).`
            : `Payment status updated to ${paymentStatus}.`,
      });
    }

    const nextLeadStatus = mapOrderStatusToLeadStatus(effectiveStatus);
    const updatedRow = await db.lead.update({
      where: { id: existingLead.id },
      data: {
        status: nextLeadStatus,
        tagsJson: JSON.stringify(Array.from(new Set(prevTags))),
        notesJson: JSON.stringify(prevNotes),
        ...(effectiveStatus === 'completed' ? { convertedAt: new Date() } : {}),
      },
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
    });

    // Restore stock when a non-cancelled order is cancelled
    if (nextStatus === 'cancelled' && prevOrder.status !== 'cancelled' && prevOrder.items.length > 0) {
      void adjustBgosInventoryStock({
        tenantId: user.tenantId,
        direction: 'restore',
        items: prevOrder.items.map((it) => ({
          productId: it.productId,
          variantId: it.variantId,
          variantLabel: it.variantLabel,
          name: it.name,
          quantity: it.quantity,
        })),
      }).catch(() => null);
    }

    const updatedOrder = extractOrderFromLead(updatedRow, currency, tenantCountry);
    const customerMessage = buildOrderCustomerWhatsappMessage({
      businessName: tenant.name,
      orderNumber: formatOrderNumber(updatedOrder.id),
      customerName: updatedOrder.customerName,
      items: updatedOrder.items,
      fulfillment: updatedOrder.fulfillment,
      status: effectiveStatus,
      totalAmount: updatedOrder.totalAmount,
      currency,
      customMessage,
    });
    const whatsappFallbackUrl = buildWaMeUrl(updatedOrder.customerPhone, customerMessage, tenantCountry);

    let whatsappSent = false;
    let whatsappError: string | undefined;

    if (notifyWhatsapp && updatedOrder.customerPhone && (nextStatus || customMessage)) {
      try {
        const sendRes = await sendWhatsAppMessage({
          tenantId: user.tenantId,
          to: updatedOrder.customerPhone,
          message: customerMessage,
        });
        whatsappSent = Boolean(sendRes.success && !sendRes.simulated);
        if (!whatsappSent) {
          whatsappError = sendRes.error || 'WhatsApp Business API is not connected';
        }
      } catch (waErr) {
        whatsappError = waErr instanceof Error ? waErr.message : 'Could not send WhatsApp update';
      }
    }

    return NextResponse.json({
      ok: true,
      order: { ...updatedOrder, whatsappUrl: whatsappFallbackUrl },
      whatsappSent,
      whatsappError,
      whatsappFallbackUrl,
    });
  } catch (err) {
    console.error('[bgos/orders] PATCH failed:', err);
    return NextResponse.json({ error: 'Failed to update order status' }, { status: 500 });
  }
}
