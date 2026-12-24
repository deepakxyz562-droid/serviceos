'use client';

import React, { useMemo, useState } from 'react';
import { Check, Copy, DollarSign, Loader2, Send, Sparkles } from 'lucide-react';

export function AffiliateProgramWorkbench() {
  const [referrals, setReferrals] = useState(20);
  const [planPrice, setPlanPrice] = useState(29);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [company, setCompany] = useState('');
  const [preferredHandle, setPreferredHandle] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{
    refCode: string;
    referralUrl: string;
    auditReferralUrl: string;
    message: string;
  } | null>(null);
  const [copiedUrl, setCopiedUrl] = useState<string | null>(null);

  const monthlyEarnings = useMemo(() => Math.round(referrals * planPrice * 0.3), [referrals, planPrice]);
  const annualEarnings = monthlyEarnings * 12;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/bgos/partner-apply', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          kind: 'affiliate',
          name,
          email,
          company,
          preferredHandle,
        }),
      });
      const data = (await res.json()) as {
        refCode?: string;
        referralUrl?: string;
        auditReferralUrl?: string;
        message?: string;
        error?: string;
      };
      if (!res.ok) throw new Error(data.error || 'Unable to generate partner link.');
      setResult({
        refCode: data.refCode || 'partner',
        referralUrl: data.referralUrl || 'https://bgos.site/',
        auditReferralUrl: data.auditReferralUrl || 'https://bgos.site/tools/gbp-audit',
        message: data.message || 'Partner link ready!',
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong.');
    } finally {
      setLoading(false);
    }
  }

  async function copy(val: string) {
    try {
      await navigator.clipboard.writeText(val);
      setCopiedUrl(val);
      setTimeout(() => setCopiedUrl(null), 1600);
    } catch {
      // ignore
    }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      {/* Commission Calculator */}
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 text-xs font-bold uppercase tracking-wide text-emerald-700">
          <DollarSign className="h-3.5 w-3.5" /> 30% Recurring Commission Calculator
        </div>
        <h2 className="mt-3 text-xl font-extrabold text-slate-900">
          Estimate Your Recurring Monthly Payout
        </h2>
        <p className="mt-1 text-sm text-slate-600">
          Earn 30% every month for as long as the business or agency stays on BGOS.
        </p>

        <div className="mt-6 space-y-5">
          <div>
            <div className="flex justify-between text-sm font-bold text-slate-800">
              <span>Active Paying Businesses Referred</span>
              <span className="text-emerald-700">{referrals} accounts</span>
            </div>
            <input
              type="range"
              min={5}
              max={200}
              step={5}
              value={referrals}
              onChange={(e) => setReferrals(Number(e.target.value))}
              className="mt-2 w-full accent-emerald-600"
            />
          </div>

          <div>
            <span className="block text-sm font-bold text-slate-800">Average Plan Tier</span>
            <div className="mt-2 grid grid-cols-3 gap-2">
              {[
                { label: 'Starter ($19)', price: 19 },
                { label: 'Growth ($29)', price: 29 },
                { label: 'Agency ($79)', price: 79 },
              ].map((tier) => (
                <button
                  key={tier.price}
                  type="button"
                  onClick={() => setPlanPrice(tier.price)}
                  className={`rounded-xl border px-3 py-2 text-xs font-bold ${
                    planPrice === tier.price
                      ? 'border-emerald-600 bg-emerald-50 text-emerald-800'
                      : 'border-slate-200 bg-slate-50 text-slate-700'
                  }`}
                >
                  {tier.label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 rounded-2xl bg-slate-900 p-5 text-white">
            <div>
              <div className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                Monthly Recurring
              </div>
              <div className="mt-1 text-3xl font-extrabold text-emerald-400">
                ${monthlyEarnings.toLocaleString()}/mo
              </div>
            </div>
            <div>
              <div className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                Annual Run Rate
              </div>
              <div className="mt-1 text-3xl font-extrabold text-white">
                ${annualEarnings.toLocaleString()}/yr
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Partner Link Generator */}
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 text-xs font-bold uppercase tracking-wide text-emerald-700">
          <Sparkles className="h-3.5 w-3.5" /> Instant Partner Registration
        </div>
        <h2 className="mt-3 text-xl font-extrabold text-slate-900">
          Create Your Custom BGOS Partner Link
        </h2>

        <form onSubmit={handleSubmit} className="mt-4 space-y-3.5">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="af-name" className="block text-xs font-bold uppercase tracking-wide text-slate-600">
                Full Name
              </label>
              <input
                id="af-name"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Your name"
                className="mt-1 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900"
              />
            </div>
            <div>
              <label htmlFor="af-email" className="block text-xs font-bold uppercase tracking-wide text-slate-600">
                Work Email
              </label>
              <input
                id="af-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@agency.com"
                className="mt-1 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900"
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="af-company" className="block text-xs font-bold uppercase tracking-wide text-slate-600">
                Channel / Agency Name
              </label>
              <input
                id="af-company"
                value={company}
                onChange={(e) => setCompany(e.target.value)}
                placeholder="e.g. RankLocal Media"
                className="mt-1 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900"
              />
            </div>
            <div>
              <label htmlFor="af-handle" className="block text-xs font-bold uppercase tracking-wide text-slate-600">
                Preferred Ref Code
              </label>
              <input
                id="af-handle"
                value={preferredHandle}
                onChange={(e) => setPreferredHandle(e.target.value)}
                placeholder="e.g. ranklocal"
                className="mt-1 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900"
              />
            </div>
          </div>

          {error && (
            <p className="rounded-xl bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">{error}</p>
          )}

          <button
            type="submit"
            disabled={loading}
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#009F50] px-5 py-3 text-sm font-bold text-white hover:bg-emerald-700 disabled:opacity-60"
          >
            {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
            <span>{loading ? 'Creating Partner Link...' : 'Get My Affiliate Links'}</span>
          </button>
        </form>

        {result && (
          <div className="mt-5 space-y-2.5 rounded-xl border border-emerald-200 bg-emerald-50 p-4">
            <div className="text-xs font-extrabold uppercase tracking-wide text-emerald-800">
              ✓ {result.message}
            </div>
            {[
              { label: 'Homepage Referral Link', value: result.referralUrl },
              { label: 'Free GBP Audit Funnel Link (Highest Converting)', value: result.auditReferralUrl },
            ].map((item) => (
              <div key={item.label} className="rounded-lg border border-emerald-200 bg-white p-2.5">
                <div className="text-[11px] font-bold text-slate-500">{item.label}</div>
                <div className="mt-1 flex items-center justify-between gap-2">
                  <code className="truncate text-xs font-semibold text-slate-800">{item.value}</code>
                  <button
                    type="button"
                    onClick={() => void copy(item.value)}
                    className="inline-flex shrink-0 items-center gap-1 rounded bg-slate-100 px-2 py-1 text-xs font-bold text-slate-700 hover:bg-emerald-100"
                  >
                    {copiedUrl === item.value ? <Check className="h-3 w-3 text-emerald-700" /> : <Copy className="h-3 w-3" />}
                    <span>{copiedUrl === item.value ? 'Copied' : 'Copy'}</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

export function PartnerLeadForm({
  kind,
  heading,
  submitLabel,
}: {
  kind: 'agency' | 'freelancer';
  heading: string;
  submitLabel: string;
}) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [company, setCompany] = useState('');
  const [clientsManaged, setClientsManaged] = useState('5–20 clients');
  const [loading, setLoading] = useState(false);
  const [doneMessage, setDoneMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/bgos/partner-apply', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ kind, name, email, company, clientsManaged }),
      });
      const data = (await res.json()) as { message?: string; error?: string };
      if (!res.ok) throw new Error(data.error || 'Submission failed.');
      setDoneMessage(data.message || 'Thank you! Our partner team will reach out shortly.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to submit right now.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
      <h2 className="text-xl font-extrabold text-slate-900">{heading}</h2>
      <form onSubmit={handleSubmit} className="mt-4 grid gap-3 sm:grid-cols-2">
        <input
          required
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Your full name"
          className="rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900"
        />
        <input
          required
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="Work email address"
          className="rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900"
        />
        <input
          value={company}
          onChange={(e) => setCompany(e.target.value)}
          placeholder={kind === 'agency' ? 'Agency name' : 'Portfolio or freelance brand'}
          className="rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900"
        />
        <select
          value={clientsManaged}
          onChange={(e) => setClientsManaged(e.target.value)}
          className="rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900"
        >
          <option value="1–5 clients">1–5 local clients</option>
          <option value="5–20 clients">5–20 local clients</option>
          <option value="20–50 clients">20–50 local clients</option>
          <option value="50+ clients">50+ multi-location clients</option>
        </select>

        {error && (
          <p className="sm:col-span-2 rounded-xl bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">
            {error}
          </p>
        )}
        {doneMessage && (
          <p className="sm:col-span-2 rounded-xl bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-800">
            ✓ {doneMessage}
          </p>
        )}

        <div className="sm:col-span-2">
          <button
            type="submit"
            disabled={loading}
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#009F50] px-5 py-3 text-sm font-bold text-white hover:bg-emerald-700 disabled:opacity-60"
          >
            {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
            <span>{submitLabel}</span>
          </button>
        </div>
      </form>
    </div>
  );
}
