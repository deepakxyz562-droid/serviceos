'use client';

import { useEffect, useState } from 'react';
import {
  BGOS_REGION_STORAGE_KEY,
  buildBgosPlayStoreTrialUrl,
  detectClientBgosLandingRegion,
  getBgosLandingPlans,
  type BgosLandingRegion,
} from '@/lib/bgos-landing-locale';

export function BgosPricingClient({
  initialRegion,
  hasExplicitRegion = false,
}: {
  initialRegion: BgosLandingRegion;
  hasExplicitRegion?: boolean;
}) {
  const [region, setRegion] = useState<BgosLandingRegion>(initialRegion);
  const [annualBilling, setAnnualBilling] = useState(false);

  const selectRegion = (next: BgosLandingRegion, persist = true) => {
    setRegion(next);
    if (persist) {
      try {
        window.localStorage.setItem(BGOS_REGION_STORAGE_KEY, next);
      } catch {
        // Ignore storage errors
      }
    }
  };

  useEffect(() => {
    if (hasExplicitRegion) return;
    let active = true;
    try {
      const saved = window.localStorage.getItem(BGOS_REGION_STORAGE_KEY);
      if (saved === 'india' || saved === 'international') {
        setRegion(saved);
        return;
      }
    } catch {
      // Ignore storage errors
    }

    const tzHint = detectClientBgosLandingRegion();
    if (tzHint && tzHint !== initialRegion) {
      setRegion(tzHint);
      return;
    }

    fetch('/api/bgos/launch-offer', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!active || !data?.region) return;
        const apiRegion: BgosLandingRegion =
          data.region === 'international' ? 'international' : 'india';
        if (apiRegion !== initialRegion) setRegion(apiRegion);
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, [hasExplicitRegion, initialRegion]);

  const plans = getBgosLandingPlans(region, annualBilling);
  const isIntl = region === 'international';

  return (
    <section className="mx-auto max-w-6xl px-4 py-14 sm:px-6">
      <div className="mx-auto max-w-2xl text-center">
        <span className="inline-block rounded-full bg-emerald-100 px-3 py-1 text-xs font-bold uppercase tracking-wide text-emerald-800">
          {isIntl ? 'Transparent USD Pricing' : 'Transparent INR Pricing'}
        </span>
        <h1 className="mt-3 text-3xl font-extrabold tracking-tight text-slate-900 sm:text-4xl">
          Start Free. Upgrade As Your Business Grows.
        </h1>
        <p className="mt-3 text-base text-slate-600">
          Every plan includes an instant hosted business website at bgos.site/yourname and official Google Business Profile sync.{' '}
          {isIntl ? 'Get 2 months free with annual billing.' : 'Save 20% with annual billing.'}
        </p>

        <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
          <div className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white p-1 shadow-xs">
            <button
              type="button"
              onClick={() => setAnnualBilling(false)}
              className={`rounded-full px-4 py-1.5 text-xs font-bold transition-colors ${
                !annualBilling ? 'bg-slate-900 text-white' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Monthly
            </button>
            <button
              type="button"
              onClick={() => setAnnualBilling(true)}
              className={`inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-bold transition-colors ${
                annualBilling ? 'bg-slate-900 text-white' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <span>Annual</span>
              <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-extrabold text-emerald-800">
                {isIntl ? '2 Months Free' : 'Save 20%'}
              </span>
            </button>
          </div>

          <div
            className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white p-1 shadow-xs"
            role="group"
            aria-label="Region and currency"
          >
            <button
              type="button"
              onClick={() => selectRegion('india', true)}
              className={`rounded-full px-3.5 py-1.5 text-xs font-bold transition-colors ${
                region === 'india' ? 'bg-[#009F50] text-white' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              🇮🇳 India (₹)
            </button>
            <button
              type="button"
              onClick={() => selectRegion('international', true)}
              className={`rounded-full px-3.5 py-1.5 text-xs font-bold transition-colors ${
                region === 'international'
                  ? 'bg-[#009F50] text-white'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              🌐 Global ($)
            </button>
          </div>
        </div>
      </div>

      <div className="mt-12 grid gap-6 md:grid-cols-2 lg:grid-cols-4">
        {plans.map((plan) => (
          <article
            key={plan.key}
            className={`flex flex-col justify-between rounded-2xl border p-6 shadow-sm ${
              plan.featured
                ? 'border-emerald-500 bg-white ring-2 ring-emerald-500/20'
                : 'border-slate-200 bg-white'
            }`}
          >
            <div>
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-lg font-bold text-slate-900">{plan.name}</h2>
                <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700">
                  {plan.tag}
                </span>
              </div>
              <div className="mt-4 flex items-baseline gap-1">
                <span className="text-3xl font-extrabold text-slate-900">{plan.price}</span>
                <span className="text-sm text-slate-500">/ month</span>
              </div>
              <p className="mt-1 text-xs text-slate-500">{plan.note}</p>

              <ul className="mt-6 space-y-2.5 text-sm text-slate-700">
                {plan.features.map((feat) => (
                  <li key={feat} className="flex items-start gap-2">
                    <span className="mt-0.5 font-bold text-emerald-600">✓</span>
                    <span>{feat}</span>
                  </li>
                ))}
              </ul>
            </div>

            <a
              href={buildBgosPlayStoreTrialUrl({ plan: plan.key, source: 'pricing_page', region })}
              target="_blank"
              rel="noopener noreferrer"
              className={`mt-8 block w-full rounded-xl px-4 py-2.5 text-center text-sm font-semibold transition-colors ${
                plan.featured
                  ? 'bg-[#009F50] text-white hover:bg-emerald-700'
                  : 'bg-slate-900 text-white hover:bg-slate-800'
              }`}
            >
              {plan.cta}
            </a>
          </article>
        ))}
      </div>

      <div className="mt-10 flex flex-col gap-4 rounded-2xl border border-emerald-200 bg-emerald-50/70 p-6 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-base font-bold text-slate-900">
            {isIntl
              ? 'Looking for a free Linktree alternative for your business?'
              : 'Looking for a free Linktree alternative in India?'}
          </h2>
          <p className="mt-1 text-xs text-slate-600 sm:text-sm">
            {isIntl
              ? 'Keep your Bio Card, wallpapers, unlimited links, and PNG QR free forever on BGOS, or upgrade from $16/mo for 0% fee payment links & VIP capture.'
              : 'Keep your Bio Card, wallpapers, unlimited links, and PNG QR free forever on BGOS, or upgrade from ₹499/mo for zero-fee UPI QR & VIP capture.'}
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap gap-2.5">
          <a
            href="/link-in-bio"
            className="rounded-full border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50"
          >
            Link in Bio Guide
          </a>
          <a
            href="/linktree-alternative"
            className="rounded-full bg-[#009F50] px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
          >
            BGOS vs. Linktree →
          </a>
        </div>
      </div>
    </section>
  );
}
