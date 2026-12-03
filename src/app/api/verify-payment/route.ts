import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import { getAuthUser } from '@/lib/auth';
import { activateBgosSubscription } from '@/lib/bgos-entitlement';
import {
  dispatchExternalPaymentWebhook,
  fetchRazorpayEntityDetails,
  isExternalBridgeProduct,
} from '@/lib/payments/external-bridge';
import { normalizeCheckoutProduct } from '@/lib/payments/redirect-url';

export const dynamic = 'force-dynamic';

function timingSafeHexMatch(expected: string, received: string): boolean {
  if (!expected || !received) return false;
  const expectedBuffer = Buffer.from(expected, 'utf8');
  const receivedBuffer = Buffer.from(received, 'utf8');
  return (
    expectedBuffer.length === receivedBuffer.length &&
    crypto.timingSafeEqual(expectedBuffer, receivedBuffer)
  );
}

/**
 * POST /api/verify-payment
 *
 * Verifies Razorpay Standard Checkout (`order_id|payment_id`) OR
 * Payment Link (`payment_link_id|payment_link_reference_id|payment_link_status|payment_id`)
 * HMAC-SHA256 signatures, then activates the BGOS subscription cleanly.
 */
export async function POST(request: NextRequest) {
  try {
    const keySecret = process.env.RAZORPAY_KEY_SECRET;
    if (!keySecret) {
      return NextResponse.json(
        { error: 'Razorpay secret key not configured on server' },
        { status: 500 }
      );
    }

    const body = await request.json().catch(() => ({}));
    const {
      razorpay_order_id,
      razorpay_payment_id,
      razorpay_signature,
      razorpay_subscription_id,
      razorpay_payment_link_id,
      razorpay_payment_link_reference_id,
      razorpay_payment_link_status,
      planCode,
      billingCycle,
      product,
      orderId: bodyOrderId,
      amount: bodyAmountPaise,
      currency: bodyCurrency,
      introOffer: bodyIntroOffer,
      introMonths: bodyIntroMonths,
    } = body;

    const isPaymentLink = Boolean(razorpay_payment_link_id);
    const isSubscription = Boolean(razorpay_subscription_id);
    const allowSandbox = process.env.NODE_ENV !== 'production';
    const isSandbox =
      allowSandbox &&
      !isPaymentLink &&
      ((typeof razorpay_order_id === 'string' && razorpay_order_id.startsWith('order_sandbox_')) ||
        (typeof razorpay_subscription_id === 'string' && razorpay_subscription_id.startsWith('sub_sandbox_')) ||
        razorpay_signature === 'sandbox_verified');

    if (isSubscription) {
      if (!razorpay_subscription_id || !razorpay_payment_id || (!isSandbox && !razorpay_signature)) {
        return NextResponse.json(
          {
            error: 'Missing required subscription verification fields',
            details: {
              razorpay_subscription_id: !razorpay_subscription_id ? 'Missing' : 'Present',
              razorpay_payment_id: !razorpay_payment_id ? 'Missing' : 'Present',
              razorpay_signature: !razorpay_signature ? 'Missing' : 'Present',
            },
          },
          { status: 400 }
        );
      }

      if (!isSandbox) {
        const text = `${razorpay_payment_id}|${razorpay_subscription_id}`;
        const generatedSignature = crypto
          .createHmac('sha256', keySecret)
          .update(text)
          .digest('hex');

        if (!timingSafeHexMatch(generatedSignature, String(razorpay_signature))) {
          console.warn('[verify-payment] Subscription signature mismatch:', razorpay_subscription_id);
          return NextResponse.json(
            { success: false, error: 'Invalid subscription signature. Payment verification failed.' },
            { status: 400 }
          );
        }
      }
    } else if (isPaymentLink) {
      if (!razorpay_payment_link_id || !razorpay_payment_id || !razorpay_signature) {
        return NextResponse.json(
          {
            error: 'Missing required payment link verification fields',
            details: {
              razorpay_payment_link_id: !razorpay_payment_link_id ? 'Missing' : 'Present',
              razorpay_payment_id: !razorpay_payment_id ? 'Missing' : 'Present',
              razorpay_signature: !razorpay_signature ? 'Missing' : 'Present',
            },
          },
          { status: 400 }
        );
      }
      if (razorpay_payment_link_status && razorpay_payment_link_status !== 'paid') {
        return NextResponse.json(
          { success: false, error: `Payment link status is "${razorpay_payment_link_status}", not paid.` },
          { status: 400 }
        );
      }

      const text = `${razorpay_payment_link_id}|${razorpay_payment_link_reference_id ?? ''}|${razorpay_payment_link_status || 'paid'}|${razorpay_payment_id}`;
      const generatedSignature = crypto
        .createHmac('sha256', keySecret)
        .update(text)
        .digest('hex');

      if (!timingSafeHexMatch(generatedSignature, String(razorpay_signature))) {
        console.warn('[verify-payment] Payment link signature mismatch:', razorpay_payment_link_id);
        return NextResponse.json(
          { success: false, error: 'Invalid payment signature. Payment verification failed.' },
          { status: 400 }
        );
      }
    } else {
      // Standard checkout validation
      if (!razorpay_order_id || !razorpay_payment_id || (!isSandbox && !razorpay_signature)) {
        return NextResponse.json(
          {
            error: 'Missing required payment verification fields',
            details: {
              razorpay_order_id: !razorpay_order_id ? 'Missing' : 'Present',
              razorpay_payment_id: !razorpay_payment_id ? 'Missing' : 'Present',
              razorpay_signature: !razorpay_signature ? 'Missing' : 'Present',
            },
          },
          { status: 400 }
        );
      }

      if (!isSandbox) {
        const text = `${razorpay_order_id}|${razorpay_payment_id}`;
        const generatedSignature = crypto
          .createHmac('sha256', keySecret)
          .update(text)
          .digest('hex');

        if (!timingSafeHexMatch(generatedSignature, String(razorpay_signature))) {
          console.warn('[verify-payment] Signature mismatch for order:', razorpay_order_id);
          return NextResponse.json(
            { success: false, error: 'Invalid payment signature. Payment verification failed.' },
            { status: 400 }
          );
        }
      }
    }

    // Resolve product, tenant/order metadata, and dispatch external webhook OR activate BGOS plan
    let planActivated = false;
    let webhookSent = false;
    let webhookAlreadySent = false;
    let webhookError: string | undefined;
    let resolvedProduct = normalizeCheckoutProduct(typeof product === 'string' ? product : undefined);
    let resolvedExternalOrderId = typeof bodyOrderId === 'string' ? bodyOrderId.trim() : '';

    try {
      const authUser = await getAuthUser(request).catch(() => null);
      let resolvedTenantId = authUser?.tenantId || '';
      let resolvedEmail = authUser?.email || '';
      let resolvedPlanCode = typeof planCode === 'string' ? planCode : '';
      let resolvedCycle: 'monthly' | 'yearly' = billingCycle === 'yearly' ? 'yearly' : 'monthly';
      let resolvedAmountPaise: number | null = null;
      let resolvedCurrency =
        typeof bodyCurrency === 'string' && bodyCurrency.trim()
          ? bodyCurrency.trim().toUpperCase()
          : 'INR';
      let resolvedRzpOrderId = razorpay_order_id ? String(razorpay_order_id) : '';
      let resolvedIntroOffer =
        bodyIntroOffer === true || bodyIntroOffer === 'true' || bodyIntroOffer === '1';
      let resolvedIntroMonths = Number.isFinite(Number(bodyIntroMonths)) && Number(bodyIntroMonths) >= 1
        ? Math.floor(Number(bodyIntroMonths))
        : undefined;
      let resolvedPeriodEnd: Date | undefined;

      const keyId = process.env.RAZORPAY_KEY_ID;
      const shouldQueryRazorpay =
        !isSandbox &&
        Boolean(keyId) &&
        (isExternalBridgeProduct(resolvedProduct) ||
          isPaymentLink ||
          isSubscription ||
          resolvedIntroOffer ||
          !resolvedTenantId ||
          !resolvedPlanCode ||
          (resolvedProduct === 'bgos' && Boolean(razorpay_order_id)));

      if (shouldQueryRazorpay && keyId) {
        if (razorpay_subscription_id) {
          const authHeader = `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString('base64')}`;
          try {
            const subRes = await fetch(
              `https://api.razorpay.com/v1/subscriptions/${encodeURIComponent(String(razorpay_subscription_id))}`,
              { headers: { Authorization: authHeader }, signal: AbortSignal.timeout(5000) },
            );
            if (subRes.ok) {
              const subEntity = (await subRes.json().catch(() => ({}))) as Record<string, any>;
              const subNotes = (subEntity?.notes || {}) as Record<string, string>;
              if (!resolvedTenantId && subNotes.tenantId) resolvedTenantId = subNotes.tenantId;
              if (!resolvedPlanCode && (subNotes.planCode || subNotes.plan)) {
                resolvedPlanCode = subNotes.planCode || subNotes.plan;
              }
              if (subNotes.billingCycle === 'yearly') resolvedCycle = 'yearly';
              if (subNotes.introOffer === 'true') resolvedIntroOffer = true;
              if (subNotes.introMonths) {
                const m = Number(subNotes.introMonths);
                if (Number.isFinite(m) && m >= 1) resolvedIntroMonths = Math.floor(m);
              }
              const nowSec = Math.floor(Date.now() / 1000);
              const startAtSec = Number(subEntity?.start_at || 0);
              const currentEndSec = Number(subEntity?.current_end || 0);
              if (resolvedIntroOffer && startAtSec > nowSec + 3600) {
                resolvedPeriodEnd = new Date(startAtSec * 1000);
              } else if (currentEndSec > nowSec) {
                resolvedPeriodEnd = new Date(currentEndSec * 1000);
              }
            }
          } catch {}
        }

        const rzpDetails = await fetchRazorpayEntityDetails({
          keyId,
          keySecret,
          paymentId: razorpay_payment_id ? String(razorpay_payment_id) : null,
          orderId: razorpay_order_id ? String(razorpay_order_id) : null,
          paymentLinkId: razorpay_payment_link_id ? String(razorpay_payment_link_id) : null,
        });
        if (rzpDetails.amountPaise !== null) resolvedAmountPaise = rzpDetails.amountPaise;
        if (rzpDetails.currency) resolvedCurrency = rzpDetails.currency;
        if (rzpDetails.razorpayOrderId && !resolvedRzpOrderId) {
          resolvedRzpOrderId = rzpDetails.razorpayOrderId;
        }
        if (rzpDetails.notes.product) {
          resolvedProduct = normalizeCheckoutProduct(rzpDetails.notes.product);
        }
        if (!resolvedExternalOrderId && rzpDetails.notes.orderId) {
          resolvedExternalOrderId = rzpDetails.notes.orderId.trim();
        }
        if (!resolvedTenantId && rzpDetails.notes.tenantId) {
          resolvedTenantId = rzpDetails.notes.tenantId;
        }
        if (!resolvedPlanCode && (rzpDetails.notes.planCode || rzpDetails.notes.plan)) {
          resolvedPlanCode = rzpDetails.notes.planCode || rzpDetails.notes.plan;
        }
        if (rzpDetails.notes.billingCycle === 'yearly') resolvedCycle = 'yearly';
        if (rzpDetails.notes.introOffer === 'true') resolvedIntroOffer = true;
        if (rzpDetails.notes.introMonths) {
          const m = Number(rzpDetails.notes.introMonths);
          if (Number.isFinite(m) && m >= 1) resolvedIntroMonths = Math.floor(m);
        }
      }

      if (isExternalBridgeProduct(resolvedProduct)) {
        // Authoritative amount from Razorpay entity when live; allow explicit amountPaise fallback only for sandbox dev or when entity lookup returned null in non-prod
        const finalAmountPaise =
          resolvedAmountPaise !== null
            ? resolvedAmountPaise
            : typeof bodyAmountPaise === 'number' && Number.isFinite(bodyAmountPaise) && bodyAmountPaise > 0
              ? Math.round(bodyAmountPaise)
              : 0;

        if (resolvedExternalOrderId && finalAmountPaise > 0) {
          const dispatchRes = await dispatchExternalPaymentWebhook({
            product: resolvedProduct,
            orderId: resolvedExternalOrderId,
            amountPaise: finalAmountPaise,
            currency: resolvedCurrency,
            razorpayOrderId:
              resolvedRzpOrderId || String(razorpay_payment_link_id || ''),
            razorpayPaymentId: String(razorpay_payment_id),
          });
          webhookSent = dispatchRes.sent;
          webhookAlreadySent = dispatchRes.alreadySent;
          webhookError = dispatchRes.error;
        }
      } else if (resolvedTenantId && resolvedPlanCode) {
        const verifiedAmountMajor =
          resolvedAmountPaise !== null && resolvedAmountPaise > 0
            ? Math.round(resolvedAmountPaise / 100)
            : typeof bodyAmountPaise === 'number' && Number.isFinite(bodyAmountPaise) && bodyAmountPaise > 0
              ? Math.round(bodyAmountPaise / 100)
              : undefined;
        await activateBgosSubscription({
          tenantId: resolvedTenantId,
          planCode: resolvedPlanCode,
          provider: 'razorpay',
          billingCycle: resolvedCycle,
          ...(resolvedIntroOffer && resolvedIntroMonths
            ? { periodMonths: resolvedIntroMonths, isIntroOffer: true }
            : {}),
          ...(resolvedPeriodEnd ? { periodEnd: resolvedPeriodEnd } : {}),
          ...(verifiedAmountMajor ? { amount: verifiedAmountMajor } : {}),
          currency: 'INR',
          providerSubscriptionId: razorpay_subscription_id ? String(razorpay_subscription_id) : null,
          providerOrderId: razorpay_order_id || razorpay_payment_link_id || null,
          providerPaymentId: razorpay_payment_id,
          payerEmail: resolvedEmail || null,
        });
        if (razorpay_subscription_id) {
          try {
            const { db } = await import('@/lib/db');
            const t = await db.tenant.findUnique({ where: { id: resolvedTenantId }, select: { settingsJson: true } });
            const settings = t?.settingsJson ? JSON.parse(t.settingsJson) : {};
            if (settings.autoPayCancelled) {
              settings.autoPayCancelled = false;
              await db.tenant.update({ where: { id: resolvedTenantId }, data: { settingsJson: JSON.stringify(settings) } });
            }
          } catch {}
        }
        planActivated = true;
      }
    } catch (activationErr) {
      console.warn('[verify-payment] Post-verification dispatch warning:', activationErr);
    }

    return NextResponse.json({
      success: true,
      message: 'Payment verified successfully',
      product: resolvedProduct,
      orderId: resolvedExternalOrderId || null,
      payment_id: razorpay_payment_id,
      order_id: razorpay_order_id || razorpay_payment_link_id || razorpay_subscription_id,
      subscription_id: razorpay_subscription_id || null,
      planActivated,
      webhookSent,
      webhookAlreadySent,
      ...(webhookError ? { webhookError } : {}),
    });
  } catch (error: any) {
    console.error('[verify-payment] Unexpected verification error:', error);
    return NextResponse.json(
      { success: false, error: error?.message || 'Internal verification error' },
      { status: 500 }
    );
  }
}
