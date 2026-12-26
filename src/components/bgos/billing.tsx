'use client';

import React, { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, Check, Loader2, Sparkles } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { authFetch, detectClientDeviceLocale } from '@/lib/client-auth';
import { toast } from 'sonner';

type BgosEntitlement = {
  entitled: boolean;
  isTrial: boolean;
  isPaid: boolean;
  trialExpired: boolean;
  trialDaysLeft: number;
  status: string;
  plan: string;
  trialEndsAt: string | null;
  currentPeriodEnd: string | null;
};

type Billing = {
  subscription: {
    plan: string;
    status: string;
    trialEndsAt?: string | null;
    legacy: boolean;
    currentPeriodEnd: string | null;
    billingCycle?: 'monthly' | 'yearly';
    provider?: string | null;
    providerSubscriptionId?: string | null;
    autoPayEnabled?: boolean;
    autoPayCancelled?: boolean;
  };
  entitlement?: BgosEntitlement;
  defaultRegion?: 'india' | 'international';
  usage: {
    contacts: number;
    forms: number;
    usedLeadCredits: number;
    leadCreditLimit: number;
  };
  portalEnabled: boolean;
  launchOffer?: {
    enabled: boolean;
    isActiveNow: boolean;
    introActiveNow: boolean;
    introEligible: boolean;
    badgeText: string;
    headline: string;
    subheadline: string;
    usdHeadline?: string;
    usdSubheadline?: string;
    regularPriceInr: number;
    regularPriceUsd: number;
    trialDays: number;
    introPriceInr: number;
    introPriceUsd: number;
    introMonths: number;
    introLabel: string;
    ongoingPriceInr: number;
    ongoingPriceUsd: number;
    savingsPercentInr: number;
    popupTitle: string;
    popupSubtitle: string;
    showBanner: boolean;
    showPopupOnHome: boolean;
  };
  plans: {
    code: string;
    name: string;
    priceInr: number;
    regularPriceInr?: number;
    yearlyPriceInr?: number;
    priceUsd?: number;
    regularPriceUsd?: number;
    yearlyPriceUsd?: number;
    introOffer?: {
      priceInr: number;
      priceUsd: number;
      months: number;
      label: string;
    };
    features: string[];
    checkoutEnabled: boolean;
  }[];
  gateways?: {
    razorpay: boolean;
    creem: boolean;
  };
  customer?: {
    name?: string | null;
    email?: string | null;
    phone?: string | null;
  };
};

const USD_PRICES: Record<string, number> = {
  free: 0,
  starter: 16,
  growth: 29,
  business: 79,
};

function loadRazorpayScript(): Promise<boolean> {
  return new Promise((resolve) => {
    if (typeof window === 'undefined') return resolve(false);
    if ((window as any).Razorpay) return resolve(true);
    const existing = document.querySelector('script[src="https://checkout.razorpay.com/v1/checkout.js"]');
    if (existing) {
      existing.addEventListener('load', () => resolve(true));
      existing.addEventListener('error', () => resolve(false));
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.async = true;
    script.onload = () => resolve(true);
    script.onerror = () => resolve(false);
    document.body.appendChild(script);
  });
}

export function BgosBilling() {
  const [busy, setBusy] = useState(false);
  const [cancellingAutoPay, setCancellingAutoPay] = useState(false);
  const [billingCycle, setBillingCycle] = useState<'monthly' | 'yearly'>('monthly');
  const [error, setError] = useState('');
  const [region, setRegion] = useState<'india' | 'international'>(() => {
    const loc = detectClientDeviceLocale();
    if (loc.countryCode) {
      return loc.countryCode === 'IN' ? 'india' : 'international';
    }
    return 'india';
  });
  const regionInitializedRef = useRef(false);

  const query = useQuery({
    queryKey: ['bgos', 'billing'],
    queryFn: async (): Promise<Billing> => {
      const res = await authFetch('/api/bgos/billing');
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      return data;
    },
  });

  useEffect(() => {
    if (!regionInitializedRef.current && query.data?.defaultRegion) {
      regionInitializedRef.current = true;
      setRegion(query.data.defaultRegion);
    }
  }, [query.data?.defaultRegion]);

  const refetchBilling = query.refetch;
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const checkoutStatus = params.get('checkout');
    const creemStatus = params.get('creem');
    const razorpayStatus = params.get('razorpay');

    if (checkoutStatus === 'success' || creemStatus === 'success' || razorpayStatus === 'success') {
      toast.success('Payment received! Refreshing your subscription status…');
      void refetchBilling().then(() => {
        window.dispatchEvent(new Event('bgos:billing-updated'));
      });
      params.delete('checkout');
      params.delete('creem');
      params.delete('razorpay');
      params.delete('plan');
      const nextUrl = `${window.location.pathname}${params.toString() ? `?${params.toString()}` : ''}${window.location.hash}`;
      window.history.replaceState({}, '', nextUrl);
    } else if (checkoutStatus === 'cancelled' || creemStatus === 'cancelled') {
      toast.info('Checkout was cancelled.');
      params.delete('checkout');
      params.delete('creem');
      const nextUrl = `${window.location.pathname}${params.toString() ? `?${params.toString()}` : ''}${window.location.hash}`;
      window.history.replaceState({}, '', nextUrl);
    }
  }, [refetchBilling]);

  async function handleCancelAutoPay() {
    if (typeof window !== 'undefined') {
      const confirmed = window.confirm(
        'Turn off automatic renewal? Your current plan remains active until the end of this billing period.',
      );
      if (!confirmed) return;
    }
    setCancellingAutoPay(true);
    setError('');
    try {
      const res = await authFetch('/api/bgos/billing', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'cancel_autopay' }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Could not cancel auto-pay');
      toast.success(data.message || 'Auto-pay disabled.');
      await query.refetch();
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new Event('bgos:billing-updated'));
      }
    } catch (e: any) {
      toast.error(e?.message || 'Could not cancel auto-pay');
    } finally {
      setCancellingAutoPay(false);
    }
  }

  async function handleCheckout(planCode: string, useIntroOffer = false) {
    setBusy(true);
    setError('');

    try {
      const res = await authFetch('/api/bgos/billing', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          plan: planCode,
          billingCycle,
          ...(useIntroOffer ? { introOffer: true } : {}),
        }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Checkout initialization failed');

      // ── 1. Modal checkout flow (INR — Subscription Auto-Pay or Order fallback) ──
      if (data.gateway === 'razorpay' && (data.subscription_id || data.order_id)) {
        // If running on a domain other than fieseros.com (e.g. bgos.site) where Razorpay
        // website origin policy might block standard checkout, seamlessly route to hosted link
        if (
          typeof window !== 'undefined' &&
          window.location.hostname !== 'fieseros.com' &&
          window.location.hostname !== 'localhost' &&
          window.location.hostname !== '127.0.0.1' &&
          (data.short_url || data.payment_link_url)
        ) {
          window.location.assign(data.short_url || data.payment_link_url);
          return;
        }

        const scriptOk = await loadRazorpayScript();
        if (!scriptOk) {
          if (data.short_url || data.payment_link_url) {
            window.location.assign(data.short_url || data.payment_link_url);
            return;
          }
          throw new Error('Could not load secure checkout script.');
        }

        const customerPrefill = query.data?.customer;
        const options: Record<string, any> = {
          key: data.key_id || process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID || 'rzp_test_TuLATkapPzzHZc',
          name: 'BGOS / FieserOS',
          description: data.autoPayFallback
            ? `${data.planName || planCode} (One-Time Payment)`
            : `${data.planName || planCode} (${billingCycle === 'yearly' ? 'Yearly Auto-Pay' : 'Monthly Auto-Pay'})`,
          theme: { color: '#009F50' },
          ...(customerPrefill && (customerPrefill.name || customerPrefill.email || customerPrefill.phone)
            ? {
                prefill: {
                  name: customerPrefill.name || '',
                  email: customerPrefill.email || '',
                  contact: customerPrefill.phone || '',
                },
              }
            : {}),
          modal: {
            ondismiss: () => {
              setBusy(false);
              toast.info('Payment cancelled');
            },
          },
          handler: async (response: any) => {
            try {
              const verifyRes = await authFetch('/api/verify-payment', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  ...(response.razorpay_subscription_id
                    ? { razorpay_subscription_id: response.razorpay_subscription_id }
                    : {}),
                  ...(response.razorpay_order_id
                    ? { razorpay_order_id: response.razorpay_order_id }
                    : {}),
                  razorpay_payment_id: response.razorpay_payment_id,
                  razorpay_signature: response.razorpay_signature,
                  planCode,
                  billingCycle,
                  ...(data.isIntroOffer ? { introOffer: true, introMonths: data.introMonths } : {}),
                }),
              });
              const verifyData = await verifyRes.json();
              if (verifyRes.ok && verifyData.success) {
                toast.success(
                  data.autoPayFallback
                    ? 'Payment verified! Plan activated for this billing period (auto-pay fallback: one-time charge).'
                    : 'Payment verified! Plan & auto-pay activated successfully.',
                );
                await query.refetch();
                if (typeof window !== 'undefined') {
                  window.dispatchEvent(new Event('bgos:billing-updated'));
                }
              } else {
                toast.error(verifyData.error || 'Payment verification failed');
              }
            } catch (err: any) {
              toast.error(err?.message || 'Verification network error');
            } finally {
              setBusy(false);
            }
          },
        };

        if (data.subscription_id) {
          options.subscription_id = data.subscription_id;
        } else {
          options.amount = data.amount;
          options.currency = data.currency || 'INR';
          options.order_id = data.order_id;
        }

        const razorpayInstance = new (window as any).Razorpay(options);
        razorpayInstance.on('payment.failed', (resp: any) => {
          setBusy(false);
          if (data.payment_link_url) {
            window.location.assign(data.payment_link_url);
          } else {
            toast.error(resp?.error?.description || 'Payment could not be completed.');
          }
        });
        razorpayInstance.open();
        return;
      }

      // ── 2. Creem International Checkout redirect ───────────────────────────
      if (data.url) {
        window.location.assign(data.url);
        return;
      }

      // ── 3. Direct local dev activation response ────────────────────────────
      if (data.activated || data.success) {
        toast.success(data.message || 'Plan activated successfully!');
        await query.refetch();
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new Event('bgos:billing-updated'));
        }
        setBusy(false);
        return;
      }

      throw new Error('Unexpected billing response.');
    } catch (e: any) {
      setError(e.message);
      toast.error(e.message);
      setBusy(false);
    }
  }

  const sub = query.data?.subscription;
  const ent = query.data?.entitlement;
  const isTrial = ent ? ent.isTrial : sub?.status === 'trial';
  const trialExpired = ent ? ent.trialExpired : false;
  const isPaid = ent ? ent.isPaid : sub?.status === 'active' && sub?.plan !== 'free';
  const trialDaysLeft = ent
    ? ent.trialDaysLeft
    : sub?.trialEndsAt
      ? Math.max(0, Math.ceil((new Date(sub.trialEndsAt).getTime() - Date.now()) / (1000 * 60 * 60 * 24)))
      : 0;

  return (
    <div className="w-full space-y-6 p-4 sm:p-8">
      <header className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-muted-foreground">
            Workspace / Plan & usage
          </p>
          <h1 className="mt-2 text-2xl font-semibold tracking-tight">Room for your next stage.</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {region === 'india'
              ? 'Auto-pay subscriptions in INR (₹). UPI AutoPay, Cards & Netbanking accepted.'
              : 'Auto-pay subscriptions in USD ($). Global Cards, Apple Pay & Google Pay accepted.'}
          </p>
        </div>

        <div className="inline-flex items-center rounded-xl border bg-muted/40 p-1">
          <button
            type="button"
            onClick={() => setBillingCycle('monthly')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-all cursor-pointer ${
              billingCycle === 'monthly'
                ? 'bg-background text-foreground shadow-xs'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            Monthly Auto-Pay
          </button>
          <button
            type="button"
            onClick={() => setBillingCycle('yearly')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-all cursor-pointer ${
              billingCycle === 'yearly'
                ? 'bg-background text-foreground shadow-xs'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            Yearly (2 Months Free)
          </button>
        </div>
      </header>

      {query.isPending && <p role="status">Loading subscription…</p>}

      {(error || query.error) && (
        <div role="alert" className="rounded-xl border border-destructive/30 p-4 text-sm text-destructive">
          {error || query.error?.message}
          <Button variant="outline" className="ml-3" onClick={() => query.refetch()}>
            Retry
          </Button>
        </div>
      )}

      {query.data && (
        <>
          {trialExpired && (
            <div
              role="alert"
              className="flex items-start gap-3 rounded-2xl border border-rose-300 bg-rose-50 dark:bg-rose-950/40 dark:border-rose-900 p-4 text-sm text-rose-900 dark:text-rose-100"
            >
              <AlertTriangle className="size-5 text-rose-600 shrink-0 mt-0.5" />
              <div>
                <p className="font-bold">Your 7-day free trial has ended</p>
                <p className="text-xs mt-0.5 text-rose-800 dark:text-rose-200">
                  Choose a plan below and complete payment to unlock all BGOS features.
                </p>
              </div>
            </div>
          )}

          <section className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border bg-card p-6 shadow-sm">
            <div>
              <div className="flex items-center gap-2">
                <h2 className="font-semibold text-lg">Current plan: {sub?.plan?.toUpperCase()}</h2>
                {isTrial && (
                  <span className="rounded-full bg-amber-500/10 px-2.5 py-0.5 text-xs font-bold text-amber-600 border border-amber-500/30">
                    7-Day Trial · {trialDaysLeft} day{trialDaysLeft === 1 ? '' : 's'} remaining
                  </span>
                )}
                {trialExpired && (
                  <span className="rounded-full bg-rose-500/10 px-2.5 py-0.5 text-xs font-bold text-rose-600 border border-rose-500/30">
                    Trial Expired · Payment Required
                  </span>
                )}
                {isPaid && (
                  <span className="rounded-full bg-emerald-500/10 px-2.5 py-0.5 text-xs font-bold text-emerald-600 border border-emerald-500/30">
                    Active Paid Plan
                  </span>
                )}
                {isPaid && sub?.autoPayEnabled && (
                  <span className="rounded-full bg-sky-500/10 px-2.5 py-0.5 text-xs font-semibold text-sky-700 border border-sky-500/30">
                    Auto-Pay Active ({sub.billingCycle === 'yearly' ? 'Yearly' : 'Monthly'})
                  </span>
                )}
                {isPaid && sub?.autoPayCancelled && (
                  <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-600 border border-slate-200">
                    Auto-Pay Off
                  </span>
                )}
              </div>
              <p className="mt-2 text-sm text-muted-foreground">
                {sub?.status} · {query.data.usage.contacts} contacts · {query.data.usage.forms} active forms ·{' '}
                {query.data.usage.usedLeadCredits}/{query.data.usage.leadCreditLimit} lead credits used
              </p>
              {sub?.currentPeriodEnd && (
                <p className="mt-1 text-xs text-muted-foreground">
                  {sub?.autoPayEnabled
                    ? `Next auto-renewal on ${new Date(sub.currentPeriodEnd).toLocaleDateString()}`
                    : `Current period ends ${new Date(sub.currentPeriodEnd).toLocaleDateString()}`}
                </p>
              )}
            </div>

            {isPaid && sub?.autoPayEnabled && (
              <Button
                variant="outline"
                size="sm"
                disabled={cancellingAutoPay}
                onClick={handleCancelAutoPay}
                className="text-rose-600 border-rose-200 hover:bg-rose-50 hover:text-rose-700"
              >
                {cancellingAutoPay ? <Loader2 className="size-3.5 animate-spin mr-1.5" /> : null}
                Cancel Auto-Pay
              </Button>
            )}
          </section>

          {region === 'india' && query.data.launchOffer?.isActiveNow && (
            <div className="rounded-2xl border border-amber-300 bg-gradient-to-r from-amber-50 via-emerald-50/70 to-amber-50 dark:from-amber-950/40 dark:via-emerald-950/30 dark:to-amber-950/40 dark:border-amber-800/60 p-4 flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1 rounded-full bg-amber-500 px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-white">
                    <Sparkles className="size-3" />
                    {query.data.launchOffer.badgeText}
                  </span>
                  <span className="text-xs font-semibold text-muted-foreground line-through">
                    {region === 'india'
                      ? `Regular ₹${query.data.launchOffer.regularPriceInr}/mo`
                      : `Regular $${query.data.launchOffer.regularPriceUsd}/mo`}
                  </span>
                </div>
                <p className="text-base font-extrabold text-slate-900 dark:text-slate-100">
                  {region === 'india'
                    ? query.data.launchOffer.headline
                    : query.data.launchOffer.usdHeadline ||
                      `${query.data.launchOffer.trialDays} Days Free + $${query.data.launchOffer.ongoingPriceUsd}/mo Launch Price`}
                </p>
                <p className="text-xs text-slate-600 dark:text-slate-300">
                  {region === 'india'
                    ? query.data.launchOffer.subheadline
                    : query.data.launchOffer.usdSubheadline ||
                      `Regular $${query.data.launchOffer.regularPriceUsd}/mo · Lock in $${query.data.launchOffer.ongoingPriceUsd}/mo after trial`}
                </p>
              </div>
              {region === 'india' &&
                !isPaid &&
                query.data.launchOffer.introActiveNow &&
                query.data.launchOffer.introEligible && (
                  <Button
                    disabled={busy}
                    className="bg-[#009F50] hover:bg-[#008A45] text-white font-bold"
                    onClick={() => handleCheckout('starter', true)}
                  >
                    Claim ₹{query.data.launchOffer.introPriceInr} ({query.data.launchOffer.introMonths} Mo Intro)
                  </Button>
                )}
            </div>
          )}

          <section className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
            {query.data.plans.map((plan) => {
              const baseInrPrice = plan.priceInr;
              const inrPrice =
                billingCycle === 'yearly' ? (plan.yearlyPriceInr ?? baseInrPrice * 10) : baseInrPrice;
              const regularInrPrice =
                billingCycle === 'yearly'
                  ? (plan.regularPriceInr ?? baseInrPrice) * 10
                  : (plan.regularPriceInr ?? baseInrPrice);
              const baseUsdPrice = plan.priceUsd ?? USD_PRICES[plan.code] ?? Math.round(baseInrPrice / 50);
              const usdPrice =
                billingCycle === 'yearly' ? (plan.yearlyPriceUsd ?? baseUsdPrice * 10) : baseUsdPrice;
              const regularUsdPrice =
                billingCycle === 'yearly'
                  ? (plan.regularPriceUsd ?? baseUsdPrice) * 10
                  : (plan.regularPriceUsd ?? baseUsdPrice);
              const isCurrentPaid = isPaid && sub?.plan === plan.code;
              const hasIntroOnCard =
                region === 'india' &&
                billingCycle === 'monthly' &&
                Boolean(plan.introOffer) &&
                !isCurrentPaid;
              const showDiscountAnchor =
                region === 'india'
                  ? regularInrPrice > inrPrice
                  : regularUsdPrice > usdPrice;
              const cycleSuffix = billingCycle === 'yearly' ? 'year' : 'month';
              const shortCycle = billingCycle === 'yearly' ? 'yr' : 'mo';
              const isGatewayReady =
                region === 'india'
                  ? query.data.gateways?.razorpay !== false
                  : query.data.gateways?.creem !== false;

              return (
                <div key={plan.code} className="flex flex-col rounded-2xl border bg-card p-6 shadow-sm">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="font-semibold text-lg">{plan.name}</h2>
                    {hasIntroOnCard && plan.introOffer ? (
                      <span className="text-[10px] font-bold uppercase tracking-wider bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300 px-2 py-0.5 rounded-full">
                        {plan.introOffer.label}
                      </span>
                    ) : plan.code === 'growth' ? (
                      <span className="text-[10px] font-bold uppercase tracking-wider bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300 px-2 py-0.5 rounded-full">
                        Recommended
                      </span>
                    ) : null}
                  </div>

                  <div className="mt-5">
                    {showDiscountAnchor && (
                      <p className="text-xs font-semibold text-muted-foreground line-through">
                        {region === 'india'
                          ? `₹${regularInrPrice.toLocaleString('en-IN')} / ${cycleSuffix}`
                          : `$${regularUsdPrice} / ${cycleSuffix}`}
                      </p>
                    )}
                    <p className="text-3xl font-semibold tracking-tight">
                      {hasIntroOnCard && plan.introOffer ? (
                        <>
                          ₹{Math.round(plan.introOffer.priceInr / Math.max(1, plan.introOffer.months)).toLocaleString('en-IN')}
                          <span className="text-xs font-normal text-muted-foreground">
                            {' '}
                            / mo for {plan.introOffer.months} mos (₹{plan.introOffer.priceInr.toLocaleString('en-IN')})
                          </span>
                        </>
                      ) : region === 'india' ? (
                        <>
                          ₹{billingCycle === 'yearly' && plan.code !== 'free'
                            ? Math.round(inrPrice / 12).toLocaleString('en-IN')
                            : inrPrice.toLocaleString('en-IN')}
                          <span className="text-xs font-normal text-muted-foreground">
                            {billingCycle === 'yearly' && plan.code !== 'free'
                              ? ` / mo (₹${inrPrice.toLocaleString('en-IN')}/yr)`
                              : ` / ${cycleSuffix}`}
                          </span>
                        </>
                      ) : (
                        <>
                          ${usdPrice}
                          <span className="text-xs font-normal text-muted-foreground"> USD / {cycleSuffix}</span>
                        </>
                      )}
                    </p>
                  </div>

                  <p className="text-[11px] text-muted-foreground mt-1">
                    {hasIntroOnCard && plan.introOffer
                      ? `Then ₹${inrPrice.toLocaleString('en-IN')}/mo ongoing · Cancel anytime`
                      : region === 'india'
                        ? 'Auto-renews via UPI AutoPay or Card'
                        : 'Auto-renews via Card, Apple Pay or Google Pay'}
                  </p>

                  <ul className="my-6 flex-1 space-y-3">
                    {plan.features.map((feature) => (
                      <li key={feature} className="flex gap-2 text-sm">
                        <Check className="mt-0.5 size-4 shrink-0 text-emerald-600" />
                        <span>{feature}</span>
                      </li>
                    ))}
                  </ul>

                  <Button
                    disabled={busy || !plan.checkoutEnabled || !isGatewayReady || isCurrentPaid || plan.code === 'free'}
                    variant={plan.code === 'growth' || hasIntroOnCard ? 'default' : 'outline'}
                    className={
                      plan.code === 'growth' || hasIntroOnCard
                        ? 'bg-[#009F50] hover:bg-[#008A45] text-white font-bold'
                        : ''
                    }
                    onClick={() => handleCheckout(plan.code, hasIntroOnCard)}
                  >
                    {busy ? (
                      <Loader2 className="size-4 animate-spin" />
                    ) : isCurrentPaid ? (
                      'Current active plan'
                    ) : plan.code === 'free' ? (
                      sub?.plan === 'free' && !isTrial ? 'Current Free Plan' : 'Free Forever Tier'
                    ) : !isGatewayReady ? (
                      'Checkout unavailable'
                    ) : hasIntroOnCard && plan.introOffer ? (
                      `Start ${plan.introOffer.months} Mo Intro — ₹${plan.introOffer.priceInr}`
                    ) : (
                      `Subscribe — ${region === 'india' ? `₹${inrPrice.toLocaleString('en-IN')}/${shortCycle}` : `$${usdPrice}/${shortCycle}`}`
                    )}
                  </Button>
                </div>
              );
            })}
          </section>
        </>
      )}
    </div>
  );
}
