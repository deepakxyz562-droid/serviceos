import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import { db } from '@/lib/db';
import { parsePaymentSettings } from '@/app/api/settings/payment-integrations/route';
import { activateBgosSubscription } from '@/lib/bgos-entitlement';
import { logBillingEvent } from '@/lib/billing-events';
import { cache } from '@/lib/cache';
import {
  dispatchExternalPaymentWebhook,
  isExternalBridgeProduct,
} from '@/lib/payments/external-bridge';
import { normalizeCheckoutProduct } from '@/lib/payments/redirect-url';

function verifyRazorpayWebhookSig(rawBody: string, signature: string | null, secret: string): boolean {
  if (!signature || !secret) return false;
  const expectedSig = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  const receivedBuf = Buffer.from(signature, 'utf8');
  return expectedBuf.length === receivedBuf.length && crypto.timingSafeEqual(expectedBuf, receivedBuf);
}

/**
 * POST /api/payments/webhook/razorpay
 *
 * Automated webhook listener for Razorpay payment events.
 * Transitions invoices to 'paid' AND activates BGOS subscriptions upon capture/order/payment_link.
 */
export async function POST(request: NextRequest) {
  try {
    const rawBody = await request.text();
    const signature = request.headers.get('x-razorpay-signature');

    if (!rawBody) {
      return NextResponse.json({ error: 'Empty body' }, { status: 400 });
    }

    const event = JSON.parse(rawBody);
    const eventType = event?.event;

    // 0. Razorpay Recurring Subscription Webhook Events (Monthly / Yearly Auto-Pay)
    if (
      eventType === 'subscription.authenticated' ||
      eventType === 'subscription.activated' ||
      eventType === 'subscription.charged' ||
      eventType === 'subscription.pending' ||
      eventType === 'subscription.paused' ||
      eventType === 'subscription.completed' ||
      eventType === 'subscription.halted' ||
      eventType === 'subscription.cancelled'
    ) {
      const globalSecret = process.env.RAZORPAY_WEBHOOK_SECRET || process.env.RAZORPAY_KEY_SECRET;
      if (!globalSecret || !verifyRazorpayWebhookSig(rawBody, signature, globalSecret)) {
        console.warn('[razorpay-webhook] Subscription webhook signature verification failed');
        return NextResponse.json({ error: 'Invalid signature' }, { status: 401 });
      }

      const subEntity = event.payload?.subscription?.entity;
      const paymentEntity = event.payload?.payment?.entity;
      const mergedNotes = {
        ...(subEntity?.notes || {}),
        ...(paymentEntity?.notes || {}),
      };

      const subId = subEntity?.id ? String(subEntity.id) : null;
      let tenantId = mergedNotes.tenantId ? String(mergedNotes.tenantId) : '';
      let existingSub = subId
        ? await db.subscription
            .findFirst({ where: { paypalSubscriptionId: subId }, orderBy: { createdAt: 'desc' } })
            .catch(() => null)
        : null;
      if (!tenantId && existingSub?.tenantId) tenantId = existingSub.tenantId;

      if (!tenantId && subId) {
        const prodSub = await db.productSubscription
          .findFirst({ where: { providerSubscriptionId: subId } })
          .catch(() => null);
        if (prodSub?.workspaceId) {
          const pw = await db.productWorkspace
            .findFirst({ where: { workspaceId: prodSub.workspaceId }, select: { tenantId: true } })
            .catch(() => null);
          if (pw?.tenantId) tenantId = pw.tenantId;
        }
      }

      if (!tenantId) {
        return NextResponse.json({ status: 'ignored', reason: 'tenant_not_found' });
      }

      // Guard against stale/superseded subscriptions overwriting or cancelling a newer active plan
      const latestTenantSub =
        existingSub ||
        (await db.subscription
          .findFirst({ where: { tenantId }, orderBy: { createdAt: 'desc' } })
          .catch(() => null));
      const activeSubIdOnTenant =
        latestTenantSub?.status === 'active' && latestTenantSub?.paypalSubscriptionId
          ? String(latestTenantSub.paypalSubscriptionId)
          : null;
      const isSupersededSub = Boolean(
        activeSubIdOnTenant && subId && activeSubIdOnTenant !== subId,
      );

      if (
        eventType === 'subscription.halted' ||
        eventType === 'subscription.cancelled' ||
        eventType === 'subscription.paused' ||
        eventType === 'subscription.completed'
      ) {
        if (isSupersededSub) {
          return NextResponse.json({ status: 'ignored', reason: 'superseded_subscription' });
        }
      }

      if (eventType === 'subscription.pending') {
        if (!isSupersededSub) {
          await logBillingEvent({
            tenantId,
            subscriptionId: latestTenantSub?.id ?? null,
            type: 'fail',
            status: 'pending',
            paymentProvider: 'razorpay',
            description: `Razorpay auto-pay pending retry (${subId || 'unknown'})`,
            metadata: { razorpaySubscriptionId: subId, eventType },
          }).catch(() => {});
          try {
            cache.invalidateByPrefix(`subscription:${tenantId}`);
          } catch {}
        }
        return NextResponse.json({ status: 'ok', event: eventType });
      }

      if (
        eventType === 'subscription.authenticated' ||
        eventType === 'subscription.activated' ||
        eventType === 'subscription.charged'
      ) {
        if (isSupersededSub && latestTenantSub?.startDate) {
          const subCreatedMs = Number(subEntity?.created_at || 0) * 1000;
          const activeStartMs = new Date(latestTenantSub.startDate).getTime();
          if (subCreatedMs > 0 && subCreatedMs + 60_000 < activeStartMs) {
            // Stale older subscription attempted a renewal after upgrade — cancel it and ignore
            const keyId = process.env.RAZORPAY_KEY_ID;
            const keySecret = process.env.RAZORPAY_KEY_SECRET;
            if (keyId && keySecret && subId) {
              const { cancelRazorpaySubscription } = await import('@/lib/razorpay-subscriptions');
              await cancelRazorpaySubscription(keyId, keySecret, subId, false).catch(() => {});
            }
            return NextResponse.json({ status: 'ignored', reason: 'superseded_subscription' });
          }
        }

        // Skip duplicate activation work when subscription.authenticated fires without paymentId
        // for a subscription that verify-payment already marked active
        if (
          eventType === 'subscription.authenticated' &&
          !paymentEntity?.id &&
          latestTenantSub?.status === 'active' &&
          latestTenantSub?.paypalSubscriptionId === subId
        ) {
          return NextResponse.json({ status: 'ok', event: eventType, alreadyActive: true });
        }

        const planCode = String(mergedNotes.planCode || mergedNotes.plan || existingSub?.plan || 'starter');
        const billingCycle =
          mergedNotes.billingCycle === 'yearly' || existingSub?.billingCycle === 'yearly'
            ? 'yearly'
            : 'monthly';
        const isIntroOffer = mergedNotes.introOffer === 'true';
        const parsedIntroMonths = Number(mergedNotes.introMonths);
        const introMonths =
          isIntroOffer && Number.isFinite(parsedIntroMonths) && parsedIntroMonths >= 1
            ? Math.floor(parsedIntroMonths)
            : undefined;
        const nowSec = Math.floor(Date.now() / 1000);
        const startAtSec = Number(subEntity?.start_at || 0);
        const currentEndSec = Number(subEntity?.current_end || 0);
        const periodEnd =
          isIntroOffer && eventType !== 'subscription.charged' && startAtSec > nowSec + 3600
            ? new Date(startAtSec * 1000)
            : currentEndSec > nowSec
              ? new Date(currentEndSec * 1000)
              : undefined;
        const amountPaise = Number(
          paymentEntity?.amount ||
            (isIntroOffer && eventType !== 'subscription.charged'
              ? mergedNotes.introAmountPaise
              : 0) ||
            0,
        );

        await activateBgosSubscription({
          tenantId,
          planCode,
          provider: 'razorpay',
          billingCycle,
          ...(isIntroOffer && introMonths && eventType !== 'subscription.charged'
            ? { periodMonths: introMonths, isIntroOffer: true }
            : {}),
          ...(periodEnd ? { periodEnd } : {}),
          currency: paymentEntity?.currency || 'INR',
          amount: amountPaise > 0 ? Math.round(amountPaise / 100) : undefined,
          providerSubscriptionId: subId,
          providerOrderId: paymentEntity?.order_id ? String(paymentEntity.order_id) : null,
          providerPaymentId: paymentEntity?.id ? String(paymentEntity.id) : null,
          payerEmail: paymentEntity?.email || null,
          description: `Razorpay auto-pay (${eventType}) for ${planCode.toUpperCase()} (${billingCycle})`,
        });

        try {
          const t = await db.tenant.findUnique({ where: { id: tenantId }, select: { settingsJson: true } });
          const s = t?.settingsJson ? JSON.parse(t.settingsJson) : {};
          if (s.autoPayCancelled) {
            s.autoPayCancelled = false;
            await db.tenant.update({ where: { id: tenantId }, data: { settingsJson: JSON.stringify(s) } });
          }
        } catch {}

        return NextResponse.json({ status: 'ok', event: eventType, activated: true });
      }

      if (
        eventType === 'subscription.halted' ||
        eventType === 'subscription.cancelled' ||
        eventType === 'subscription.paused' ||
        eventType === 'subscription.completed'
      ) {
        const nextStatus =
          eventType === 'subscription.cancelled'
            ? 'cancelled'
            : eventType === 'subscription.completed'
              ? 'expired'
              : eventType === 'subscription.paused'
                ? 'suspended'
                : 'past_due';
        if (existingSub) {
          await db.subscription
            .update({ where: { id: existingSub.id }, data: { status: nextStatus } })
            .catch(() => {});
        }
        await db.tenant
          .update({ where: { id: tenantId }, data: { planStatus: nextStatus } })
          .catch(() => {});
        try {
          const pws = await db.productWorkspace.findMany({
            where: { tenantId, product: 'bgos' },
            select: { workspaceId: true },
          });
          for (const pw of pws) {
            await db.productSubscription
              .update({ where: { workspaceId: pw.workspaceId }, data: { status: nextStatus } })
              .catch(() => {});
          }
        } catch {}

        await logBillingEvent({
          tenantId,
          subscriptionId: existingSub?.id ?? null,
          type: eventType === 'subscription.cancelled' ? 'cancel' : 'fail',
          status: eventType === 'subscription.cancelled' ? 'success' : 'failed',
          paymentProvider: 'razorpay',
          description: `Razorpay subscription ${eventType} (${subId || 'unknown'})`,
          metadata: { razorpaySubscriptionId: subId, eventType },
        }).catch(() => {});

        try {
          cache.invalidateByPrefix(`subscription:${tenantId}`);
        } catch {}
      }

      return NextResponse.json({ status: 'ok', event: eventType });
    }

    if (
      eventType === 'payment.captured' ||
      eventType === 'order.paid' ||
      eventType === 'payment_link.paid'
    ) {
      const paymentEntity = event.payload?.payment?.entity;
      const orderEntity = event.payload?.order?.entity;
      const paymentLinkEntity = event.payload?.payment_link?.entity;

      const mergedNotes = {
        ...(paymentLinkEntity?.notes || {}),
        ...(orderEntity?.notes || {}),
        ...(paymentEntity?.notes || {}),
      };

      const invoiceId = mergedNotes.invoiceId;
      const tenantId = mergedNotes.tenantId;
      const paymentId = paymentEntity?.id || 'unknown';
      const orderId = orderEntity?.id || paymentEntity?.order_id || paymentLinkEntity?.id || null;
      const paymentMethod = paymentEntity?.method || 'online';
      const noteProduct = normalizeCheckoutProduct(mergedNotes.product || mergedNotes.platform);

      // 0b. External Product Bridge Payment (e.g. WaiterX) — idempotent backup if browser closed early
      if (isExternalBridgeProduct(noteProduct)) {
        const globalSecret = process.env.RAZORPAY_WEBHOOK_SECRET || process.env.RAZORPAY_KEY_SECRET;
        if (!globalSecret || !verifyRazorpayWebhookSig(rawBody, signature, globalSecret)) {
          console.warn('[razorpay-webhook] External bridge webhook signature verification failed');
          return NextResponse.json({ error: 'Invalid signature' }, { status: 401 });
        }

        const externalOrderId = String(mergedNotes.orderId || '').trim();
        const amountPaise = Number(paymentEntity?.amount || orderEntity?.amount || paymentLinkEntity?.amount || 0);
        const currency = String(paymentEntity?.currency || orderEntity?.currency || 'INR').toUpperCase();

        if (externalOrderId && paymentId !== 'unknown' && orderId && amountPaise > 0) {
          const dispatchRes = await dispatchExternalPaymentWebhook({
            product: noteProduct,
            orderId: externalOrderId,
            amountPaise,
            currency,
            razorpayOrderId: String(orderId),
            razorpayPaymentId: String(paymentId),
          });
          return NextResponse.json({
            status: 'ok',
            product: noteProduct,
            orderId: externalOrderId,
            webhookSent: dispatchRes.sent,
            alreadySent: dispatchRes.alreadySent,
          });
        }
        return NextResponse.json({ status: 'ignored', reason: 'missing_external_order_metadata' });
      }

      // 1. BGOS SaaS Subscription Activation (Razorpay INR)
      const isBgosPayment =
        (!mergedNotes.product || noteProduct === 'bgos') &&
        (mergedNotes.platform === 'bgos' ||
          mergedNotes.product === 'bgos' ||
          (!invoiceId && Boolean(mergedNotes.planCode || mergedNotes.plan)));

      if (isBgosPayment && tenantId) {
        const globalSecret = process.env.RAZORPAY_WEBHOOK_SECRET || process.env.RAZORPAY_KEY_SECRET;
        if (!globalSecret || !verifyRazorpayWebhookSig(rawBody, signature, globalSecret)) {
          console.warn('[razorpay-webhook] BGOS webhook signature verification failed');
          return NextResponse.json({ error: 'Invalid signature' }, { status: 401 });
        }

        const planCode = String(mergedNotes.planCode || mergedNotes.plan || 'starter');
        const billingCycle = mergedNotes.billingCycle === 'yearly' ? 'yearly' : 'monthly';
        const amountPaise = Number(paymentEntity?.amount || orderEntity?.amount || 0);
        const isIntroOffer = mergedNotes.introOffer === 'true';
        const parsedIntroMonths = Number(mergedNotes.introMonths);
        const periodMonths =
          isIntroOffer && Number.isFinite(parsedIntroMonths) && parsedIntroMonths >= 1
            ? Math.floor(parsedIntroMonths)
            : undefined;

        await activateBgosSubscription({
          tenantId: String(tenantId),
          planCode,
          provider: 'razorpay',
          billingCycle,
          ...(periodMonths ? { periodMonths, isIntroOffer: true } : {}),
          currency: paymentEntity?.currency || 'INR',
          amount: amountPaise > 0 ? Math.round(amountPaise / 100) : undefined,
          providerOrderId: orderId ? String(orderId) : null,
          providerPaymentId: paymentId !== 'unknown' ? String(paymentId) : null,
          payerEmail: paymentEntity?.email || null,
          description: isIntroOffer && periodMonths
            ? `Razorpay webhook activated ${planCode.toUpperCase()} (${periodMonths}mo intro offer)`
            : `Razorpay webhook activated ${planCode.toUpperCase()} (${billingCycle})`,
        });

        return NextResponse.json({ status: 'ok', activated: true });
      }

      // 2. CRM Tenant Invoice Payment
      if (invoiceId) {
        if (!tenantId || !signature) {
          console.warn('[razorpay-webhook] CRM invoice webhook missing tenantId or signature');
          return NextResponse.json({ error: 'Signature verification required' }, { status: 401 });
        }

        const tenant = await db.tenant.findUnique({
          where: { id: tenantId },
          select: { settingsJson: true },
        });
        const settings = parsePaymentSettings(tenant?.settingsJson);
        const secret =
          settings.razorpay?.webhookSecret ||
          settings.razorpay?.keySecret ||
          process.env.RAZORPAY_WEBHOOK_SECRET ||
          process.env.RAZORPAY_KEY_SECRET;

        if (!secret || !verifyRazorpayWebhookSig(rawBody, signature, secret)) {
          console.warn('[razorpay-webhook] CRM invoice signature verification failed');
          return NextResponse.json({ error: 'Invalid signature' }, { status: 401 });
        }

        const invoice = await db.invoice.findFirst({
          where: { id: invoiceId, tenantId },
          select: { id: true, status: true, notes: true },
        });

        if (invoice && invoice.status !== 'paid') {
          const paidNote = `[Automated Payment Verified via Razorpay ${paymentMethod.toUpperCase()} (ID: ${paymentId}) on ${new Date().toLocaleString()}]`;
          const updatedNotes = invoice.notes ? `${invoice.notes}\n${paidNote}` : paidNote;

          await db.invoice.update({
            where: { id: invoice.id },
            data: {
              status: 'paid',
              paidAt: new Date(),
              notes: updatedNotes,
            },
          });
        }
      }

      // 3. WhatsApp Commerce Playbook Order Payment (GptformCommerceOrder)
      const commerceOrderId = mergedNotes.commerceOrderId ? String(mergedNotes.commerceOrderId).trim() : '';
      if (commerceOrderId && tenantId) {
        const tenant = await db.tenant
          .findUnique({
            where: { id: tenantId },
            select: { settingsJson: true },
          })
          .catch(() => null);
        const settings = parsePaymentSettings(tenant?.settingsJson);
        const secret =
          settings.razorpay?.webhookSecret ||
          settings.razorpay?.keySecret ||
          process.env.RAZORPAY_WEBHOOK_SECRET ||
          process.env.RAZORPAY_KEY_SECRET;

        if (!secret || !signature || !verifyRazorpayWebhookSig(rawBody, signature, secret)) {
          console.warn('[razorpay-webhook] WhatsApp commerce order signature verification failed');
          return NextResponse.json({ error: 'Invalid signature' }, { status: 401 });
        }

        const existingOrder = await (db as any).gptformCommerceOrder
          ?.findUnique?.({
            where: { id: commerceOrderId },
            select: { id: true, paymentStatus: true, total: true, customerPhone: true },
          })
          ?.catch(() => null);

        if (existingOrder && existingOrder.paymentStatus !== 'PAID') {
          const amountPaise = Number(
            paymentEntity?.amount || orderEntity?.amount || paymentLinkEntity?.amount || 0,
          );
          const paidAmount = amountPaise > 0 ? amountPaise / 100 : Number(existingOrder.total || 0);

          await (db as any).gptformCommerceOrder
            ?.update?.({
              where: { id: commerceOrderId },
              data: {
                paymentStatus: 'PAID',
                status: 'PAID',
                paidAmount,
                paymentMethod: String(paymentMethod || 'ONLINE').toUpperCase(),
                paymentRef: String(paymentId),
              },
            })
            ?.catch(() => {});

          if (existingOrder.customerPhone) {
            const { sendWhatsAppMessage } = await import('@/lib/whatsapp-send');
            await sendWhatsAppMessage({
              tenantId: String(tenantId),
              to: String(existingOrder.customerPhone),
              type: 'text',
              message: `✅ *Payment Received!* Reference: ${paymentId}. Your order #ORD-${commerceOrderId.slice(-6).toUpperCase()} is now confirmed and paid.`,
            }).catch(() => {});
          }
        }
      }
    }

    return NextResponse.json({ status: 'ok' });
  } catch (error) {
    console.error('[razorpay-webhook] Error:', error);
    return NextResponse.json({ error: 'Webhook processing error' }, { status: 500 });
  }
}
