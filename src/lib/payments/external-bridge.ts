import crypto from 'crypto';
import { db } from '@/lib/db';
import { normalizeCheckoutProduct } from './redirect-url';

export interface ExternalBridgeTarget {
  product: string;
  webhookUrl: string;
  bridgeSecret: string;
}

export interface ExternalPaymentWebhookPayload {
  event: 'payment.verified';
  status: 'paid';
  product: string;
  orderId: string;
  amount: number;
  currency: string;
  razorpayOrderId: string;
  razorpayPaymentId: string;
}

export interface ExternalBridgeDispatchResult {
  handled: boolean;
  sent: boolean;
  alreadySent: boolean;
  httpStatus?: number;
  error?: string;
}

const deliveredMemoryKeys = new Set<string>();
const inFlightDispatches = new Map<string, Promise<ExternalBridgeDispatchResult>>();

export function getExternalBridgeTarget(product?: string | null): ExternalBridgeTarget | null {
  const normalized = normalizeCheckoutProduct(product);
  if (normalized === 'waiterx') {
    const webhookUrl = (
      process.env.WAITERX_WEBHOOK_URL || 'https://api.saariv.com/webhooks/fieseros-payment'
    ).trim();
    const bridgeSecret = (
      process.env.WAITERX_BRIDGE_SECRET ||
      process.env.FIESEROS_BRIDGE_SECRET ||
      ''
    ).trim();
    return {
      product: 'waiterx',
      webhookUrl,
      bridgeSecret,
    };
  }
  return null;
}

export function isExternalBridgeProduct(product?: string | null): boolean {
  return getExternalBridgeTarget(product) !== null;
}

export function signExternalBridgeBody(rawBody: string, secret: string): string {
  return crypto.createHmac('sha256', secret).update(rawBody, 'utf8').digest('hex');
}

/**
 * Fetches authoritative Razorpay payment/order details (amount in paise, currency, notes)
 * so external bridge webhooks never rely on untrusted client-submitted amounts.
 */
export async function fetchRazorpayEntityDetails(params: {
  keyId: string;
  keySecret: string;
  paymentId?: string | null;
  orderId?: string | null;
  paymentLinkId?: string | null;
}): Promise<{
  amountPaise: number | null;
  currency: string | null;
  razorpayOrderId: string | null;
  notes: Record<string, string>;
}> {
  const authHeader = `Basic ${Buffer.from(`${params.keyId}:${params.keySecret}`).toString('base64')}`;
  let amountPaise: number | null = null;
  let currency: string | null = null;
  let razorpayOrderId: string | null = params.orderId || null;
  const mergedNotes: Record<string, string> = {};

  const urls = [
    params.paymentId
      ? `https://api.razorpay.com/v1/payments/${encodeURIComponent(params.paymentId)}`
      : null,
    params.orderId
      ? `https://api.razorpay.com/v1/orders/${encodeURIComponent(params.orderId)}`
      : null,
    params.paymentLinkId
      ? `https://api.razorpay.com/v1/payment_links/${encodeURIComponent(params.paymentLinkId)}`
      : null,
  ].filter(Boolean) as string[];

  for (const url of urls) {
    try {
      const res = await fetch(url, {
        headers: { Authorization: authHeader },
        signal: AbortSignal.timeout(5000),
      });
      if (!res.ok) continue;
      const entity = (await res.json().catch(() => ({}))) as Record<string, any>;
      if (amountPaise === null && typeof entity?.amount === 'number' && entity.amount > 0) {
        amountPaise = Math.round(entity.amount);
      }
      if (!currency && typeof entity?.currency === 'string' && entity.currency.trim()) {
        currency = entity.currency.trim().toUpperCase();
      }
      if (!razorpayOrderId && typeof entity?.order_id === 'string' && entity.order_id.trim()) {
        razorpayOrderId = entity.order_id.trim();
      }
      if (entity?.notes && typeof entity.notes === 'object') {
        for (const [k, v] of Object.entries(entity.notes as Record<string, unknown>)) {
          if (v !== undefined && v !== null && !mergedNotes[k]) {
            mergedNotes[k] = String(v);
          }
        }
      }
    } catch {
      // Continue trying remaining Razorpay endpoints
    }
  }

  return { amountPaise, currency, razorpayOrderId, notes: mergedNotes };
}

/**
 * Dispatches a signed webhook notification to an external product backend (e.g. WaiterX)
 * at most once per `(product, razorpayPaymentId)`. Repeats are ignored safely.
 */
export async function dispatchExternalPaymentWebhook(input: {
  product: string;
  orderId: string;
  amountPaise: number;
  currency?: string | null;
  razorpayOrderId: string;
  razorpayPaymentId: string;
}): Promise<ExternalBridgeDispatchResult> {
  const target = getExternalBridgeTarget(input.product);
  if (!target) {
    return { handled: false, sent: false, alreadySent: false };
  }

  const dedupeKey = `${target.product}:${input.razorpayPaymentId}`;
  if (deliveredMemoryKeys.has(dedupeKey)) {
    return { handled: true, sent: false, alreadySent: true };
  }

  const existingPromise = inFlightDispatches.get(dedupeKey);
  if (existingPromise) {
    return existingPromise;
  }

  const workPromise = (async (): Promise<ExternalBridgeDispatchResult> => {
    const cleanOrderId = input.orderId.trim();
    const cleanPaymentId = input.razorpayPaymentId.trim();
    const cleanRzpOrderId = input.razorpayOrderId.trim();
    const cleanCurrency = (input.currency || 'INR').trim().toUpperCase();
    const cleanAmount = Math.round(Number(input.amountPaise));

    if (!cleanOrderId || !cleanPaymentId || !cleanRzpOrderId || !Number.isFinite(cleanAmount) || cleanAmount <= 0) {
      return {
        handled: true,
        sent: false,
        alreadySent: false,
        error: 'Incomplete payment metadata for external webhook dispatch',
      };
    }

    if (!target.bridgeSecret) {
      return {
        handled: true,
        sent: false,
        alreadySent: false,
        error: `Missing bridge secret env var for product "${target.product}"`,
      };
    }

    const deliveryModel = (db as any).externalPaymentBridgeDelivery;
    let deliveryId: string | null = null;
    let claimedInDb = false;

    if (deliveryModel?.create) {
      try {
        const row = await deliveryModel.create({
          data: {
            product: target.product,
            externalOrderId: cleanOrderId,
            providerOrderId: cleanRzpOrderId,
            providerPaymentId: cleanPaymentId,
            amountPaise: cleanAmount,
            currency: cleanCurrency,
            webhookUrl: target.webhookUrl,
            status: 'sending',
          },
          select: { id: true },
        });
        deliveryId = row?.id || null;
        claimedInDb = true;
      } catch (err: any) {
        if (err?.code === 'P2002') {
          const existing = await deliveryModel
            .findUnique({
              where: {
                product_providerPaymentId: {
                  product: target.product,
                  providerPaymentId: cleanPaymentId,
                },
              },
              select: { id: true, status: true },
            })
            .catch(() => null);

          if (!existing || existing.status === 'sent' || existing.status === 'sending') {
            if (existing?.status === 'sent') {
              deliveredMemoryKeys.add(dedupeKey);
            }
            return { handled: true, sent: false, alreadySent: true };
          }

          // Previous attempt failed — atomically re-claim before retrying
          const reclaim = await deliveryModel
            .updateMany({
              where: { id: existing.id, status: 'failed' },
              data: { status: 'sending', attempts: { increment: 1 } },
            })
            .catch(() => ({ count: 0 }));

          if (!reclaim?.count) {
            return { handled: true, sent: false, alreadySent: true };
          }
          deliveryId = existing.id;
          claimedInDb = true;
        }
      }
    }

    const payload: ExternalPaymentWebhookPayload = {
      event: 'payment.verified',
      status: 'paid',
      product: target.product,
      orderId: cleanOrderId,
      amount: cleanAmount,
      currency: cleanCurrency,
      razorpayOrderId: cleanRzpOrderId,
      razorpayPaymentId: cleanPaymentId,
    };
    const rawBody = JSON.stringify(payload);
    const signature = signExternalBridgeBody(rawBody, target.bridgeSecret);

    try {
      const res = await fetch(target.webhookUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-fieseros-signature': signature,
        },
        body: rawBody,
        signal: AbortSignal.timeout(8000),
      });

      if (res.ok) {
        deliveredMemoryKeys.add(dedupeKey);
        if (claimedInDb && deliveryId && deliveryModel?.update) {
          await deliveryModel
            .update({
              where: { id: deliveryId },
              data: { status: 'sent', httpStatus: res.status, sentAt: new Date(), lastError: null },
            })
            .catch(() => {});
        }
        return { handled: true, sent: true, alreadySent: false, httpStatus: res.status };
      }

      const errBody = await res.text().catch(() => '');
      const errMsg = `HTTP ${res.status}${errBody ? `: ${errBody.slice(0, 200)}` : ''}`;
      if (claimedInDb && deliveryId && deliveryModel?.update) {
        await deliveryModel
          .update({
            where: { id: deliveryId },
            data: { status: 'failed', httpStatus: res.status, lastError: errMsg },
          })
          .catch(() => {});
      }
      return { handled: true, sent: false, alreadySent: false, httpStatus: res.status, error: errMsg };
    } catch (err: unknown) {
      const errMsg = err instanceof Error ? err.message : 'External webhook request failed';
      if (claimedInDb && deliveryId && deliveryModel?.update) {
        await deliveryModel
          .update({
            where: { id: deliveryId },
            data: { status: 'failed', lastError: errMsg },
          })
          .catch(() => {});
      }
      return { handled: true, sent: false, alreadySent: false, error: errMsg };
    }
  })();

  inFlightDispatches.set(dedupeKey, workPromise);
  try {
    return await workPromise;
  } finally {
    inFlightDispatches.delete(dedupeKey);
  }
}

export function __resetExternalBridgeMemoryForTest() {
  deliveredMemoryKeys.clear();
  inFlightDispatches.clear();
}
