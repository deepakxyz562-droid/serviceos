import { NextRequest, NextResponse } from 'next/server';
import Razorpay from 'razorpay';
import { getAuthUser, getProductAppUrl } from '@/lib/auth';
import { createRazorpaySubscription } from '@/lib/razorpay-subscriptions';
import { getBgosLaunchOffer, isTenantEligibleForIntroOffer } from '@/lib/bgos-launch-offer';
import {
  getExternalProductUiMeta,
  normalizeCheckoutProduct,
} from '@/lib/payments/redirect-url';

export const dynamic = 'force-dynamic';

/**
 * POST /api/create-order
 *
 * Creates a Razorpay Order for Standard Checkout.
 * Amount must be in the smallest currency sub-unit (paise for INR).
 * Minimum amount: 100 paise (₹1.00).
 */
export async function POST(request: NextRequest) {
  try {
    const keyId = process.env.RAZORPAY_KEY_ID;
    const keySecret = process.env.RAZORPAY_KEY_SECRET;

    const body = await request.json().catch(() => ({}));
    let amount = Number(body.amount);

    if (!keyId || !keySecret) {
      if (process.env.NODE_ENV !== 'production' || body?.sandbox) {
        return NextResponse.json({
          order_id: `order_sandbox_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
          amount: amount || 49900,
          currency: 'INR',
          key_id: 'rzp_test_sandbox',
          receipt: `rcpt_${Date.now()}`,
          isSandbox: true,
          payment_link_url: null,
          notice: 'Razorpay Sandbox Mode: test checkout active',
        });
      }
      return NextResponse.json(
        { error: 'Razorpay credentials are not configured on the server' },
        { status: 401 }
      );
    }

    // If amount is not provided or NaN, validate
    if (isNaN(amount) || amount < 100) {
      return NextResponse.json(
        { error: 'Invalid amount. Minimum amount is 100 paise (₹1.00)' },
        { status: 400 }
      );
    }

    // Ensure amount is integer paise
    amount = Math.round(amount);

    const authUser = await getAuthUser(request).catch(() => null);
    const currency = (body.currency || 'INR').toUpperCase();
    const receipt = body.receipt || `rcpt_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const rawProduct =
      typeof body.product === 'string' && body.product.trim()
        ? body.product.trim()
        : typeof body.notes?.product === 'string' && body.notes.product.trim()
          ? body.notes.product.trim()
          : '';
    const resolvedProduct = normalizeCheckoutProduct(rawProduct);
    const externalOrderId = String(body.orderId || body.notes?.orderId || '').trim();
    const externalMeta = getExternalProductUiMeta(resolvedProduct);
    const rawRedirectUrl =
      typeof body.redirectUrl === 'string' && body.redirectUrl.trim()
        ? body.redirectUrl.trim()
        : typeof body.notes?.redirectUrl === 'string'
          ? body.notes.redirectUrl.trim()
          : '';

    const notes: Record<string, any> = {
      ...(body.notes || {}),
      ...(rawProduct ? { product: resolvedProduct } : {}),
      planCode: body.planCode || body.plan || body.notes?.planCode || '',
      ...(externalOrderId ? { orderId: externalOrderId } : {}),
      ...(authUser?.tenantId && !body.notes?.tenantId && !externalMeta
        ? { tenantId: authUser.tenantId }
        : {}),
    };

    const normalizedPlanCode = String(notes.planCode || '').toLowerCase();
    const billingCycle = notes.billingCycle === 'yearly' || body.billingCycle === 'yearly' ? 'yearly' : 'monthly';

    let isIntroOffer = false;
    let introMonths = 0;
    let introLabel = '';
    let ongoingAmountPaise = amount;
    if (
      !externalMeta &&
      normalizedPlanCode === 'starter' &&
      billingCycle === 'monthly' &&
      (resolvedProduct === 'bgos' || body.product === 'bgos')
    ) {
      const launchOffer = await getBgosLaunchOffer();
      const wantsIntro = body.introOffer === true || body.introOffer === '1' || notes.introOffer === 'true';
      const introEligible = authUser?.tenantId
        ? await isTenantEligibleForIntroOffer(authUser.tenantId)
        : true;
      ongoingAmountPaise = launchOffer.effectiveStarterMonthlyInr * 100;
      if (wantsIntro && launchOffer.introActiveNow && introEligible) {
        isIntroOffer = true;
        introMonths = launchOffer.introMonths;
        introLabel = `BGOS Starter (${launchOffer.introLabel})`;
        amount = launchOffer.introPriceInr * 100;
        notes.introOffer = 'true';
        notes.introMonths = String(launchOffer.introMonths);
        notes.introAmountPaise = String(amount);
        notes.ongoingAmountPaise = String(ongoingAmountPaise);
      } else {
        amount = ongoingAmountPaise;
      }
    }

    const shouldUseRecurringSubscription =
      !externalMeta &&
      body.recurring !== false &&
      currency === 'INR' &&
      amount >= 10000 && // exclude ₹1 verification micro-payments
      ['starter', 'growth', 'business'].includes(normalizedPlanCode) &&
      (notes.product === 'bgos' || body.product === 'bgos' || body.recurring === true);

    if (shouldUseRecurringSubscription) {
      try {
        const sub = await createRazorpaySubscription({
          keyId,
          keySecret,
          planCode: normalizedPlanCode,
          planName: normalizedPlanCode.charAt(0).toUpperCase() + normalizedPlanCode.slice(1),
          billingCycle,
          amountPaise: isIntroOffer ? ongoingAmountPaise : amount,
          tenantId: authUser?.tenantId || notes.tenantId,
          customerEmail: authUser?.email || undefined,
          notes: {
            ...Object.fromEntries(Object.entries(notes).map(([k, v]) => [k, String(v ?? '')])),
            platform: 'bgos',
          },
          ...(isIntroOffer
            ? {
                introAmountPaise: amount,
                introMonths,
                introLabel,
              }
            : {}),
        });
        return NextResponse.json({
          subscription_id: sub.subscriptionId,
          plan_id: sub.planId,
          short_url: sub.shortUrl,
          payment_link_url: sub.shortUrl,
          amount: sub.amountPaise,
          recurringAmount: sub.recurringAmountPaise,
          currency: 'INR',
          key_id: keyId,
          isRecurring: true,
          isIntroOffer,
          ...(isIntroOffer ? { introMonths } : {}),
        });
      } catch (subErr: any) {
        console.warn('[create-order] Subscription auto-pay creation failed, falling back to order:', subErr?.message || subErr);
      }
    }

    const auth = Buffer.from(`${keyId}:${keySecret}`).toString('base64');
    const orderRes = await fetch('https://api.razorpay.com/v1/orders', {
      method: 'POST',
      headers: {
        Authorization: `Basic ${auth}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        amount,
        currency,
        receipt,
        notes,
      }),
    });

    const order = await orderRes.json().catch(() => ({}));

    if (!orderRes.ok) {
      const errDescription = order?.error?.description || 'Razorpay order creation failed';
      const isTestCreds = (keyId && keyId.startsWith('rzp_test_')) || process.env.NODE_ENV !== 'production' || body.sandbox;
      if (isTestCreds && (orderRes.status === 401 || orderRes.status === 400 || /authentication failed/i.test(errDescription))) {
        console.warn('[create-order] Razorpay test credentials rejected by API; providing sandbox order for development/testing:', errDescription);
        return NextResponse.json({
          order_id: `order_sandbox_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
          amount,
          currency,
          key_id: keyId,
          receipt,
          isSandbox: true,
          notice: 'Razorpay Sandbox Mode: test checkout active',
        });
      }
      return NextResponse.json({ error: errDescription }, { status: orderRes.status });
    }

    // Generate a Razorpay Hosted Payment Link for 100% reliable mobile failover (works without JS / iframes)
    let paymentLinkUrl: string | null = null;
    try {
      const appUrl = getProductAppUrl(
        request,
        resolvedProduct === 'bgos' ? 'bgos' : undefined
      );
      const callbackParams = new URLSearchParams({
        plan: String(notes.planCode || 'starter'),
        billingCycle,
        status: 'success',
      });
      if (isIntroOffer) {
        callbackParams.set('introOffer', '1');
        callbackParams.set('introMonths', String(introMonths));
      }
      if (resolvedProduct !== 'bgos') {
        callbackParams.set('product', resolvedProduct);
        callbackParams.set('amount', (amount / 100).toFixed(2));
      }
      if (externalOrderId) callbackParams.set('orderId', externalOrderId);
      if (rawRedirectUrl) callbackParams.set('redirectUrl', rawRedirectUrl);

      const linkDescription = externalMeta
        ? `${externalMeta.brandName} Order${externalOrderId ? ` ${externalOrderId}` : ''}`
        : isIntroOffer
          ? `BGOS STARTER Intro Offer (${introMonths} mo)`
          : `BGOS ${notes.planCode ? String(notes.planCode).toUpperCase() : 'Subscription'} Plan`;

      const plinkRes = await fetch('https://api.razorpay.com/v1/payment_links', {
        method: 'POST',
        headers: {
          Authorization: `Basic ${auth}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          amount,
          currency,
          description: linkDescription,
          notes,
          callback_url: `${appUrl}/checkout/razorpay?${callbackParams.toString()}`,
          callback_method: 'get',
        }),
      });
      if (plinkRes.ok) {
        const plinkData = await plinkRes.json().catch(() => ({}));
        paymentLinkUrl = plinkData?.short_url || null;
      }
    } catch (plinkErr) {
      console.warn('[create-order] Payment link generation non-fatal error:', plinkErr);
    }

    return NextResponse.json({
      order_id: order.id,
      amount: order.amount,
      currency: order.currency,
      key_id: keyId,
      receipt: order.receipt,
      isRecurring: false,
      autoPayFallback: shouldUseRecurringSubscription,
      payment_link_url: paymentLinkUrl,
    });
  } catch (error: any) {
    console.error('[create-order] Error creating Razorpay order:', error);
    const statusCode = error?.statusCode || 500;
    const message = error?.error?.description || error?.message || 'Failed to create Razorpay order';
    return NextResponse.json({ error: message }, { status: statusCode });
  }
}
