'use client';

import React, { Suspense, useEffect, useState } from 'react';
import Script from 'next/script';
import { useSearchParams } from 'next/navigation';
import { CheckCircle2, ShieldCheck, Zap, AlertCircle, ArrowLeft, Loader2, RefreshCw, ExternalLink } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  buildSafeExternalRedirectUrl,
  getExternalProductUiMeta,
  normalizeCheckoutProduct,
} from '@/lib/payments/redirect-url';

const PLAN_INFO: Record<string, { name: string; priceInr: number; desc: string; features: string[] }> = {
  starter: {
    name: 'Starter Plan',
    priceInr: 499,
    desc: 'For solo shops and emerging local businesses',
    features: [
      'Unlimited intake & booking forms',
      'AI chatbot & shared customer inbox',
      'Appointment calendar & booking',
      'Up to 1,000 active customer contacts',
    ],
  },
  growth: {
    name: 'Growth Plan',
    priceInr: 1499,
    desc: 'Dominates Google Local 3-Pack & review collection',
    features: [
      'Everything in Starter',
      'Google SEO Maps rank boost & local audit',
      '1-Tap WhatsApp Google Review requests',
      'Printable Countertop QR Standees',
      'Automated marketing broadcasts & SMS',
      'Up to 10,000 customer contacts',
    ],
  },
  business: {
    name: 'Business Plan',
    priceInr: 3999,
    desc: 'Multi-location operations & high-growth enterprises',
    features: [
      'Everything in Growth',
      '2,500 monthly B2B lead search credits',
      'Multi-team staff permissions & routing',
      'Executive 4-tier growth analytics',
      'Up to 100,000 customer contacts',
    ],
  },
};

function loadRazorpayScript(): Promise<boolean> {
  return new Promise((resolve) => {
    if (typeof window === 'undefined') return resolve(false);
    if ((window as any).Razorpay) return resolve(true);

    let resolved = false;
    const finish = (ok: boolean) => {
      if (!resolved) {
        resolved = true;
        clearInterval(checkInterval);
        clearTimeout(timeout);
        resolve(ok);
      }
    };

    // Fast polling in case script is executing
    const checkInterval = setInterval(() => {
      if ((window as any).Razorpay) finish(true);
    }, 50);

    const timeout = setTimeout(() => {
      finish(Boolean((window as any).Razorpay));
    }, 2500);

    const existing = document.querySelector<HTMLScriptElement>(
      'script[src*="checkout.razorpay.com"]'
    );
    if (!existing) {
      const script = document.createElement('script');
      script.src = 'https://checkout.razorpay.com/v1/checkout.js';
      script.async = true;
      script.onload = () => finish(true);
      script.onerror = () => finish(false);
      document.body.appendChild(script);
    }
  });
}

function RazorpayCheckoutContent() {
  const searchParams = useSearchParams();
  const product = normalizeCheckoutProduct(searchParams.get('product'));
  const externalMeta = getExternalProductUiMeta(product);
  const isExternalProduct = Boolean(externalMeta);
  const externalOrderId = (searchParams.get('orderId') || '').trim();
  const rawRedirectUrl = (searchParams.get('redirectUrl') || '').trim();
  const planCode = (searchParams.get('plan') || (isExternalProduct ? 'order' : 'starter')).toLowerCase();
  const billingCycle = searchParams.get('billingCycle') === 'yearly' ? 'yearly' : 'monthly';
  const introOfferParam =
    searchParams.get('introOffer') === '1' || searchParams.get('introOffer') === 'true';
  const introMonthsParam = Number(searchParams.get('introMonths') || 0);
  const token = searchParams.get('token');
  const ticket = searchParams.get('ticket');
  const parsedAmount = Number(searchParams.get('amount'));
  const customAmount = Number.isFinite(parsedAmount) && parsedAmount > 0 ? parsedAmount : 0;

  const [launchOffer, setLaunchOffer] = useState<{
    isActiveNow?: boolean;
    introActiveNow?: boolean;
    introEligible?: boolean;
    regularPriceInr?: number;
    introPriceInr?: number;
    introMonths?: number;
    introLabel?: string;
    ongoingPriceInr?: number;
    effectiveStarterMonthlyInr?: number;
    badgeText?: string;
    trialDays?: number;
  } | null>(null);

  useEffect(() => {
    if (isExternalProduct || planCode !== 'starter') return;
    let cancelled = false;
    fetch('/api/bgos/launch-offer', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((json) => {
        if (!cancelled && json?.offer) setLaunchOffer(json.offer);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [isExternalProduct, planCode]);

  const successRedirectUrl = React.useMemo(
    () =>
      buildSafeExternalRedirectUrl({
        redirectUrl: rawRedirectUrl,
        product,
        orderId: externalOrderId,
        status: 'success',
      }),
    [rawRedirectUrl, product, externalOrderId],
  );

  const failedRedirectUrl = React.useMemo(
    () =>
      buildSafeExternalRedirectUrl({
        redirectUrl: rawRedirectUrl,
        product,
        orderId: externalOrderId,
        status: 'failed',
      }),
    [rawRedirectUrl, product, externalOrderId],
  );

  // Exchange 60s mobile handoff ticket for HTTP-only session cookie once (and await before authenticated calls)
  const handoffPromiseRef = React.useRef<Promise<void> | null>(null);
  const ensureTicketExchanged = React.useCallback(() => {
    if (isExternalProduct || !ticket || token) return Promise.resolve();
    if (!handoffPromiseRef.current) {
      handoffPromiseRef.current = fetch('/api/bgos/mobile-auth/handoff', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ticket }),
      })
        .then(() => undefined)
        .catch(() => undefined);
    }
    return handoffPromiseRef.current;
  }, [isExternalProduct, ticket, token]);

  useEffect(() => {
    void ensureTicketExchanged();
  }, [ensureTicketExchanged]);

  const isStarterIntro =
    !isExternalProduct &&
    planCode === 'starter' &&
    billingCycle === 'monthly' &&
    introOfferParam &&
    Boolean(launchOffer?.introActiveNow) &&
    launchOffer?.introEligible !== false;

  const resolvedIntroMonths = isStarterIntro
    ? (introMonthsParam >= 1 ? introMonthsParam : launchOffer?.introMonths || 3)
    : 0;

  const baseStarterMonthlyInr =
    !isExternalProduct && planCode === 'starter' && launchOffer?.effectiveStarterMonthlyInr
      ? launchOffer.effectiveStarterMonthlyInr
      : (PLAN_INFO[planCode]?.priceInr ?? 499);

  const plan = isExternalProduct && externalMeta
    ? {
        name: externalOrderId ? `Order ${externalOrderId}` : externalMeta.brandName,
        priceInr: customAmount > 0 ? customAmount : 1,
        desc: `${externalMeta.brandName} One-Time Payment`,
        features: [
          `Order Reference: ${externalOrderId || 'Standard Order'}`,
          'Instant payment confirmation via FieserOS',
          'Supports UPI, QR, Cards & Netbanking',
        ],
      }
    : PLAN_INFO[planCode]
      ? {
          ...PLAN_INFO[planCode],
          priceInr: planCode === 'starter' ? baseStarterMonthlyInr : PLAN_INFO[planCode].priceInr,
        }
      : {
          name: `${planCode.toUpperCase()} Plan`,
          priceInr: customAmount > 0 ? customAmount : 499,
          desc: 'BGOS / FieserOS Subscription Plan',
          features: ['Instant activation', 'Full system features included'],
        };

  const finalPriceInr =
    customAmount > 0
      ? customAmount
      : isStarterIntro && launchOffer?.introPriceInr
        ? launchOffer.introPriceInr
        : !isExternalProduct && billingCycle === 'yearly'
          ? plan.priceInr * 10
          : plan.priceInr;
  const amountPaise = Math.round(finalPriceInr * 100);
  const formattedPriceInr = finalPriceInr.toLocaleString('en-IN', {
    minimumFractionDigits: Number.isInteger(finalPriceInr) ? 0 : 2,
    maximumFractionDigits: 2,
  });

  const redirectToExternal = React.useCallback(
    (status: 'success' | 'failed') => {
      if (!isExternalProduct) return;
      const target = status === 'success' ? successRedirectUrl : failedRedirectUrl;
      if (!target) return;
      try {
        window.location.assign(target);
      } catch {}
    },
    [isExternalProduct, successRedirectUrl, failedRedirectUrl],
  );

  const [busy, setBusy] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [paymentSuccess, setPaymentSuccess] = useState<any>(null);
  const [paymentLinkUrl, setPaymentLinkUrl] = useState<string | null>(null);
  const [autoPayFallback, setAutoPayFallback] = useState(false);

  const authHeaders: Record<string, string> = React.useMemo(
    () => ({
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    }),
    [token],
  );

  // Detect Razorpay callback (?status=success) and ALWAYS verify signature server-side first
  useEffect(() => {
    if (searchParams.get('status') !== 'success') return;

    const paymentId =
      searchParams.get('razorpay_payment_id') || searchParams.get('payment_id') || '';
    const orderId =
      searchParams.get('razorpay_order_id') || searchParams.get('order_id') || '';
    const paymentLinkId = searchParams.get('razorpay_payment_link_id') || '';
    const paymentLinkRefId = searchParams.get('razorpay_payment_link_reference_id') ?? '';
    const paymentLinkStatus = searchParams.get('razorpay_payment_link_status') || '';
    const signature = searchParams.get('razorpay_signature') || '';

    if (!paymentId || !signature || (!orderId && !paymentLinkId)) {
      setError('Payment verification parameters are missing from the callback URL. Please complete checkout below.');
      return;
    }

    let cancelled = false;
    setVerifying(true);
    setError(null);

    void (async () => {
      await ensureTicketExchanged();
      if (cancelled) return;
      try {
        const res = await fetch('/api/verify-payment', {
          method: 'POST',
          headers: authHeaders,
          body: JSON.stringify({
            ...(orderId ? { razorpay_order_id: orderId } : {}),
            ...(paymentLinkId
              ? {
                  razorpay_payment_link_id: paymentLinkId,
                  razorpay_payment_link_reference_id: paymentLinkRefId,
                  razorpay_payment_link_status: paymentLinkStatus || 'paid',
                }
              : {}),
            razorpay_payment_id: paymentId,
            razorpay_signature: signature,
            planCode,
            billingCycle,
            product,
            ...(isStarterIntro ? { introOffer: true, introMonths: resolvedIntroMonths } : {}),
            ...(externalOrderId ? { orderId: externalOrderId } : {}),
            amount: amountPaise,
            currency: 'INR',
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (cancelled) return;
        if (res.ok && data.success) {
          setPaymentSuccess({
            razorpay_payment_id: paymentId,
            razorpay_order_id: data.order_id || orderId || paymentLinkId,
          });
          if (isExternalProduct && successRedirectUrl) {
            setTimeout(() => redirectToExternal('success'), 600);
          }
        } else {
          setError(data.error || 'Payment signature verification failed. Please retry.');
          if (isExternalProduct && failedRedirectUrl) {
            setTimeout(() => redirectToExternal('failed'), 1200);
          }
        }
      } catch (err: any) {
        if (!cancelled) {
          setError(err?.message || 'Unable to verify payment with the server.');
        }
      } finally {
        if (!cancelled) setVerifying(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [searchParams, authHeaders, planCode, billingCycle, product, externalOrderId, amountPaise, isExternalProduct, successRedirectUrl, failedRedirectUrl, redirectToExternal, ensureTicketExchanged]);

  const userPrefill = React.useMemo(() => {
    let email = searchParams.get('email') || '';
    let name = searchParams.get('name') || '';
    let phone = searchParams.get('phone') || '';
    if (token) {
      try {
        const parts = token.split('.');
        if (parts.length >= 2) {
          const payload = JSON.parse(atob(parts[1]));
          if (payload.email && !email) email = payload.email;
          if (payload.name && !name) name = payload.name;
        }
      } catch {}
    }
    return { name, email, phone };
  }, [token, searchParams]);

  async function startCheckout() {
    setBusy(true);
    setError(null);

    // Watchdog safety net: reset busy if mobile browser drops modal event
    const watchdog = setTimeout(() => {
      setBusy(false);
    }, 4500);

    try {
      await ensureTicketExchanged();
      // 1. Create Razorpay Subscription (monthly/yearly auto-pay) or Order fallback
      const orderRes = await fetch('/api/create-order', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          amount: amountPaise,
          currency: 'INR',
          planCode,
          billingCycle,
          product,
          ...(isStarterIntro ? { introOffer: true, introMonths: resolvedIntroMonths } : {}),
          ...(externalOrderId ? { orderId: externalOrderId } : {}),
          ...(rawRedirectUrl ? { redirectUrl: rawRedirectUrl } : {}),
          recurring: !isExternalProduct && !isStarterIntro,
          notes: {
            plan: planCode,
            planCode,
            billingCycle,
            product,
            ...(isStarterIntro
              ? { introOffer: 'true', introMonths: String(resolvedIntroMonths) }
              : {}),
            ...(externalOrderId ? { orderId: externalOrderId } : {}),
          },
        }),
      });

      const orderData = await orderRes.json();
      if (!orderRes.ok || (!orderData?.subscription_id && !orderData?.order_id)) {
        clearTimeout(watchdog);
        throw new Error(orderData?.error || 'Checkout initialization failed');
      }

      if (orderData.payment_link_url) {
        setPaymentLinkUrl(orderData.payment_link_url);
      }
      setAutoPayFallback(Boolean(orderData.autoPayFallback || (orderData.isRecurring === false && !orderData.subscription_id)));

      // Instant sandbox flow if test keys are used
      if (orderData.isSandbox) {
        clearTimeout(watchdog);
        setBusy(true);
        const simPaymentId = `pay_sandbox_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
        const verifyRes = await fetch('/api/verify-payment', {
          method: 'POST',
          headers: authHeaders,
          body: JSON.stringify({
            razorpay_order_id: orderData.order_id,
            razorpay_payment_id: simPaymentId,
            razorpay_signature: 'sandbox_verified',
            planCode,
            billingCycle,
            product,
            ...(isStarterIntro ? { introOffer: true, introMonths: resolvedIntroMonths } : {}),
            ...(externalOrderId ? { orderId: externalOrderId } : {}),
            amount: amountPaise,
            currency: 'INR',
          }),
        });
        const verifyData = await verifyRes.json();
        if (verifyRes.ok && verifyData.success) {
          setPaymentSuccess({
            razorpay_order_id: orderData.order_id,
            razorpay_payment_id: simPaymentId,
            isSandbox: true,
          });
          if (isExternalProduct && successRedirectUrl) {
            setTimeout(() => redirectToExternal('success'), 600);
          }
        } else {
          setError(verifyData.error || 'Verification failed');
          if (isExternalProduct && failedRedirectUrl) {
            setTimeout(() => redirectToExternal('failed'), 1200);
          }
        }
        setBusy(false);
        return;
      }

      // 2. Ensure Razorpay SDK is available
      const scriptReady = await loadRazorpayScript();
      if (!scriptReady || !(window as any).Razorpay) {
        if (orderData.payment_link_url) {
          clearTimeout(watchdog);
          window.location.href = orderData.payment_link_url;
          return;
        }
        clearTimeout(watchdog);
        throw new Error('Could not load secure checkout. Please retry.');
      }
      const keyId =
        orderData.key_id ||
        process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID ||
        'rzp_live_Tvlk7fEiubLEkh';

      const isSub = Boolean(orderData.subscription_id);
      const options: Record<string, any> = {
        key: keyId,
        name: externalMeta ? externalMeta.brandName : 'BGOS / FieserOS',
        description: externalMeta
          ? `${externalMeta.brandName}${externalOrderId ? ` · Order ${externalOrderId}` : ''} · ₹${formattedPriceInr}`
          : isSub
            ? `${plan.name} (${billingCycle === 'yearly' ? 'Yearly Auto-Pay' : 'Monthly Auto-Pay'}) · ₹${formattedPriceInr}`
            : `${plan.name} (One-Time Payment) · ₹${formattedPriceInr}`,
        theme: { color: '#009F50' },
        prefill: {
          name: userPrefill.name || '',
          email: userPrefill.email || '',
          contact: userPrefill.phone || '',
        },
        modal: {
          ondismiss: () => {
            clearTimeout(watchdog);
            setBusy(false);
          },
        },
        handler: async (resp: any) => {
          clearTimeout(watchdog);
          setBusy(true);
          try {
            const verifyRes = await fetch('/api/verify-payment', {
              method: 'POST',
              headers: authHeaders,
              body: JSON.stringify({
                ...(resp.razorpay_subscription_id
                  ? { razorpay_subscription_id: resp.razorpay_subscription_id }
                  : {}),
                ...(resp.razorpay_order_id
                  ? { razorpay_order_id: resp.razorpay_order_id }
                  : {}),
                razorpay_payment_id: resp.razorpay_payment_id,
                razorpay_signature: resp.razorpay_signature,
                planCode,
                billingCycle,
                product,
                ...(isStarterIntro ? { introOffer: true, introMonths: resolvedIntroMonths } : {}),
                ...(externalOrderId ? { orderId: externalOrderId } : {}),
                amount: amountPaise,
                currency: 'INR',
              }),
            });

            const verifyData = await verifyRes.json();
            if (verifyRes.ok && verifyData.success) {
              setPaymentSuccess({
                ...resp,
                razorpay_order_id: resp.razorpay_order_id || resp.razorpay_subscription_id,
              });
              if (isExternalProduct && successRedirectUrl) {
                setTimeout(() => redirectToExternal('success'), 600);
              }
            } else {
              setError(verifyData.error || 'Payment signature verification failed');
              if (isExternalProduct && failedRedirectUrl) {
                setTimeout(() => redirectToExternal('failed'), 1200);
              }
            }
          } catch (err: any) {
            setError(err?.message || 'Verification failed');
          } finally {
            setBusy(false);
          }
        },
      };

      if (orderData.subscription_id) {
        options.subscription_id = orderData.subscription_id;
      } else {
        options.amount = orderData.amount;
        options.currency = orderData.currency || 'INR';
        options.order_id = orderData.order_id;
      }

      const rzpInstance = new (window as any).Razorpay(options);
      rzpInstance.on('payment.failed', (resp: any) => {
        clearTimeout(watchdog);
        setBusy(false);
        const desc = resp?.error?.description || resp?.error?.reason || 'Payment was unsuccessful. Please retry or choose another method.';
        setError(desc);
        if (isExternalProduct && failedRedirectUrl) {
          setTimeout(() => redirectToExternal('failed'), 1200);
        }
      });
      rzpInstance.open();
    } catch (err: any) {
      clearTimeout(watchdog);
      setError(err?.message || 'Checkout failed');
      setBusy(false);
    }
  }

  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
      <div className="w-full max-w-lg bg-white rounded-2xl shadow-xl border border-slate-200 overflow-hidden">
        {/* Header */}
        <div className="bg-[#043B26] text-white p-6 text-center relative">
          <div className="w-12 h-12 mx-auto rounded-full bg-[#009F50]/30 border border-[#34D399]/40 flex items-center justify-center mb-3">
            <Zap className="size-6 text-[#34D399]" />
          </div>
          <h1 className="text-xl font-bold tracking-tight">
            {externalMeta ? externalMeta.checkoutTitle : 'BGOS Secure Checkout'}
          </h1>
          <p className="text-xs text-emerald-200 mt-1">
            {externalMeta ? externalMeta.subtitle : 'Auto-Pay Subscription · UPI AutoPay, Cards & Netbanking'}
          </p>
        </div>

        {/* Content Body */}
        <div className="p-6 space-y-5">
          {verifying ? (
            <div className="text-center space-y-3 py-8">
              <Loader2 className="size-10 mx-auto animate-spin text-[#009F50]" />
              <p className="text-base font-bold text-slate-900">Verifying Payment…</p>
              <p className="text-xs text-slate-500">
                {externalMeta
                  ? `Confirming payment signature for ${externalMeta.brandName}.`
                  : 'Confirming payment signature and activating your BGOS plan.'}
              </p>
            </div>
          ) : paymentSuccess ? (
            <div className="text-center space-y-4 py-4">
              <div className="w-16 h-16 mx-auto rounded-full bg-emerald-100 flex items-center justify-center text-emerald-600">
                <CheckCircle2 className="size-10" />
              </div>
              <div className="space-y-1">
                <h2 className="text-2xl font-black text-slate-900 tracking-tight">Payment Successful!</h2>
                <p className="text-sm text-slate-600">
                  {externalMeta ? (
                    <>
                      Your payment for <strong>{externalMeta.brandName}</strong>
                      {externalOrderId ? (
                        <>
                          {' '}
                          (Order <strong>{externalOrderId}</strong>)
                        </>
                      ) : null}{' '}
                      is confirmed.
                    </>
                  ) : (
                    <>
                      Your business has been upgraded to <strong>{plan.name}</strong>.
                    </>
                  )}
                </p>
              </div>

              <div className="bg-slate-50 rounded-xl p-4 border border-slate-200 text-left text-xs font-mono text-slate-700 space-y-1.5">
                {externalOrderId ? (
                  <div>
                    <span className="font-semibold text-slate-900">App Order ID:</span> {externalOrderId}
                  </div>
                ) : null}
                <div>
                  <span className="font-semibold text-slate-900">Payment ID:</span> {paymentSuccess.razorpay_payment_id}
                </div>
                <div>
                  <span className="font-semibold text-slate-900">Order ID:</span> {paymentSuccess.razorpay_order_id}
                </div>
                <div>
                  <span className="font-semibold text-slate-900">Amount Paid:</span> ₹{formattedPriceInr}
                </div>
              </div>

              <div className="pt-2">
                <Button
                  className="w-full bg-[#009F50] hover:bg-[#008A45] text-white font-bold h-12 text-base rounded-xl"
                  onClick={() => {
                    if (isExternalProduct) {
                      if (successRedirectUrl) {
                        redirectToExternal('success');
                      } else if (window.opener) {
                        window.close();
                      }
                      return;
                    }
                    try {
                      window.location.href = 'bgos://billing?status=success';
                    } catch {}
                    setTimeout(() => {
                      if (window.opener) {
                        window.close();
                      } else {
                        window.location.assign('/app?product=bgos&view=billing&razorpay=success');
                      }
                    }, 400);
                  }}
                >
                  {externalMeta ? externalMeta.returnLabel : 'Return to BGOS App'}
                </Button>
              </div>
            </div>
          ) : (
            <>
              {finalPriceInr === 1 && (
                <div className="rounded-xl bg-emerald-100 border border-emerald-300 p-2.5 text-center text-xs font-bold text-emerald-900">
                  ⚡ Live Gateway Verification Mode (₹1 Micro-Payment)
                </div>
              )}
              {/* Plan / Order Card */}
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3">
                {!isExternalProduct && planCode === 'starter' && launchOffer?.isActiveNow && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-amber-50 border border-amber-200 px-3 py-1.5 text-[11px] font-bold text-amber-900">
                    <span>{launchOffer.badgeText || 'LIMITED-TIME LAUNCH OFFER'}</span>
                    <span className="line-through text-amber-700/80">
                      Reg. ₹{launchOffer.regularPriceInr || 999}/mo
                    </span>
                  </div>
                )}
                <div className="flex justify-between items-baseline">
                  <div>
                    <h3 className="font-bold text-slate-900 text-lg">{plan.name}</h3>
                    <p className="text-xs text-muted-foreground">
                      {isStarterIntro
                        ? `${launchOffer?.introLabel || `${resolvedIntroMonths} Months Intro Offer`} · Then ₹${launchOffer?.ongoingPriceInr || 499}/mo`
                        : plan.desc}
                    </p>
                  </div>
                  <div className="text-right">
                    <span className="text-2xl font-black text-[#009F50]">
                      ₹{formattedPriceInr}
                    </span>
                    {!isExternalProduct ? (
                      <span className="text-xs text-muted-foreground">
                        {' '}
                        /{' '}
                        {isStarterIntro
                          ? `${resolvedIntroMonths} mo`
                          : billingCycle === 'yearly'
                            ? 'year'
                            : 'month'}
                      </span>
                    ) : null}
                  </div>
                </div>

                <div className="border-t border-slate-200 pt-3 space-y-2">
                  <p className="text-[11px] font-bold text-slate-700 uppercase tracking-wider">
                    {isExternalProduct ? 'Order Summary:' : 'Included with plan:'}
                  </p>
                  <ul className="space-y-1.5">
                    {plan.features.map((feat) => (
                      <li key={feat} className="flex items-center gap-2 text-xs text-slate-700">
                        <CheckCircle2 className="size-3.5 text-[#009F50] shrink-0" />
                        <span>{feat}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>

              {/* Supported Gateways list */}
              <div className="rounded-xl border border-emerald-100 bg-emerald-50/50 p-3.5 flex items-center justify-between text-xs text-emerald-900">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="size-5 text-[#009F50] shrink-0" />
                  <div>
                    <span className="font-bold">
                      {isExternalProduct
                        ? 'One-Time Instant Checkout'
                        : autoPayFallback
                          ? 'One-Time Payment (Auto-Pay Unavailable for This Order)'
                          : 'UPI AutoPay & Card Auto-Renewal'}
                    </span>
                    <p className="text-[11px] text-emerald-700">Google Pay, PhonePe, Paytm, RuPay, Visa, MC</p>
                  </div>
                </div>
                <span className="bg-white px-2 py-1 rounded text-[10px] font-bold text-emerald-800 border border-emerald-200">
                  Instant
                </span>
              </div>

              {error && (
                <div className="rounded-xl bg-red-50 border border-red-200 p-3 space-y-2 text-xs text-red-800">
                  <div className="flex items-start gap-2.5">
                    <AlertCircle className="size-4 text-red-600 shrink-0 mt-0.5" />
                    <div className="flex-1">
                      <span className="font-bold">Checkout Notice:</span> {error}
                    </div>
                  </div>
                  {paymentLinkUrl && (
                    <a
                      href={paymentLinkUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-center justify-center gap-1.5 w-full bg-[#009F50] text-white font-bold h-10 text-xs rounded-lg mt-1 hover:bg-[#008A45] transition-all shadow-sm"
                    >
                      <ExternalLink className="size-3.5" /> Open Direct Payment Page (UPI / Cards) ↗
                    </a>
                  )}
                  <Button
                    variant="outline"
                    className="w-full bg-white border-[#009F50] text-[#009F50] hover:bg-emerald-50 font-bold h-10 text-xs rounded-lg mt-1"
                    disabled={busy}
                    onClick={startCheckout}
                  >
                    <RefreshCw className="size-4 mr-2" /> Retry Payment
                  </Button>
                  {isExternalProduct && failedRedirectUrl ? (
                    <Button
                      variant="ghost"
                      className="w-full text-red-700 hover:bg-red-100 font-bold h-9 text-xs rounded-lg"
                      onClick={() => redirectToExternal('failed')}
                    >
                      {externalMeta?.returnLabel || 'Return to App'}
                    </Button>
                  ) : null}
                </div>
              )}

              {/* Primary Action Button */}
              <div className="space-y-2 pt-1">
                <Button
                  className="w-full bg-[#009F50] hover:bg-[#008A45] text-white font-bold h-12 text-base rounded-xl shadow-md transition-all"
                  disabled={busy}
                  onClick={startCheckout}
                >
                  {busy ? (
                    <>
                      <Loader2 className="size-5 animate-spin mr-2" />
                      Opening Secure Checkout…
                    </>
                  ) : (
                    `Complete Payment — ₹${formattedPriceInr}`
                  )}
                </Button>

                {paymentLinkUrl && (
                  <a
                    href={paymentLinkUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center justify-center gap-1.5 p-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-bold text-[#009F50] hover:bg-emerald-100 transition-all text-center mt-2 shadow-sm"
                  >
                    <ExternalLink className="size-3.5 shrink-0" />
                    <span>Pay via Direct Payment Page (UPI, QR & Cards) ↗</span>
                  </a>
                )}

                <p className="text-[11px] text-center text-muted-foreground flex items-center justify-center gap-1.5 pt-1">
                  <ShieldCheck className="size-3.5 text-slate-400" />
                  Secured by 256-bit Encrypted Payment Gateway
                </p>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

export default function RazorpayCheckoutPage() {
  return (
    <>
      <style>{`
        [aria-label="Cookie consent banner"],
        [aria-label*="Install"],
        [role="dialog"][aria-label*="Install"] {
          display: none !important;
        }
      `}</style>
      <Script src="https://checkout.razorpay.com/v1/checkout.js" strategy="afterInteractive" />
      <Suspense
        fallback={
          <div className="min-h-screen bg-slate-50 flex items-center justify-center">
            <Loader2 className="size-8 animate-spin text-[#009F50]" />
          </div>
        }
      >
        <RazorpayCheckoutContent />
      </Suspense>
    </>
  );
}
