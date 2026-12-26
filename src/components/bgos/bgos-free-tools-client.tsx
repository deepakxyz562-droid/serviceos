'use client';

import React, { useEffect, useState } from 'react';
import {
  Check,
  Code2,
  Copy,
  Download,
  ExternalLink,
  Loader2,
  MapPin,
  Printer,
  QrCode,
  Search,
  Share2,
  Sparkles,
} from 'lucide-react';
import type { PublicAuditResponse } from '@/app/api/bgos/public-audit/route';
import type { PublicPlaceSuggestion } from '@/app/api/bgos/public-places-suggest/route';
import { buildBgosPlayStoreTrialUrl } from '@/lib/bgos-landing-locale';
import { InstantQrSvg, useQrPngDataUrl } from './instant-qr-code';

function ToolConversionCallout({ title, subtitle }: { title: string; subtitle: string }) {
  const [webTrialHref, setWebTrialHref] = useState('https://bgos.site/app?product=bgos&auth=register&utm_source=free_tools');
  useEffect(() => {
    try {
      const sp = new URLSearchParams(window.location.search);
      const next = new URLSearchParams({ product: 'bgos', auth: 'register' });
      next.set('utm_source', sp.get('utm_source') || 'free_tools');
      if (sp.get('utm_medium')) next.set('utm_medium', sp.get('utm_medium')!);
      if (sp.get('listingId')) next.set('listingId', sp.get('listingId')!);
      if (sp.get('business')) next.set('business', sp.get('business')!);
      setWebTrialHref(`https://bgos.site/app?${next.toString()}`);
    } catch {
      // keep default
    }
  }, []);

  return (
    <div className="mt-8 rounded-2xl bg-slate-900 p-6 text-white sm:flex sm:items-center sm:justify-between sm:gap-6">
      <div>
        <div className="text-xs font-bold uppercase tracking-wider text-emerald-400">
          BGOS Autopilot
        </div>
        <h3 className="mt-1 text-lg font-extrabold">{title}</h3>
        <p className="mt-1 text-sm text-slate-300">{subtitle}</p>
      </div>
      <div className="mt-4 flex shrink-0 flex-wrap items-center gap-2.5 sm:mt-0">
        <a
          href={webTrialHref}
          className="inline-flex items-center justify-center rounded-full bg-[#009F50] px-5 py-2.5 text-sm font-bold text-white hover:bg-emerald-600"
        >
          Start 7-Day Free Trial →
        </a>
        <a
          href={buildBgosPlayStoreTrialUrl({ plan: 'growth', source: 'free_tools_cta' })}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center justify-center rounded-full border border-slate-600 px-4 py-2.5 text-xs font-semibold text-slate-200 hover:border-slate-400 hover:text-white"
        >
          Get Mobile App
        </a>
      </div>
    </div>
  );
}

/**
 * 1. Free Google Review Link & QR Standee Generator
 */
export function ReviewLinkGeneratorTool() {
  const [businessName, setBusinessName] = useState('');
  const [city, setCity] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<PublicAuditResponse | null>(null);
  const [copied, setCopied] = useState(false);

  const reviewLink =
    result?.reviewLink ||
    (result?.placeId ? `https://search.google.com/local/writereview?placeid=${encodeURIComponent(result.placeId)}` : '');
  const previewQrTarget = reviewLink || 'https://bgos.site/tools/review-link-generator';
  const qrUrl = useQrPngDataUrl(previewQrTarget, 480);

  const handleFind = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!businessName.trim()) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/bgos/public-audit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ businessName: businessName.trim(), city: city.trim(), mode: 'audit' }),
      });
      const json = (await res.json()) as PublicAuditResponse & { error?: string };
      if (!res.ok) {
        setError(json.error || 'Could not look up business.');
        return;
      }
      setResult(json);
    } catch {
      setError('Network error while searching Google Places.');
    } finally {
      setLoading(false);
    }
  };

  const handleCopy = async () => {
    if (!reviewLink || typeof navigator === 'undefined') return;
    await navigator.clipboard.writeText(reviewLink).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="space-y-6">
      <form onSubmit={handleFind} className="grid gap-3 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:grid-cols-3">
        <div>
          <label htmlFor="rl-biz" className="block text-xs font-bold uppercase tracking-wide text-slate-600">
            Business Name
          </label>
          <input
            id="rl-biz"
            required
            type="text"
            value={businessName}
            onChange={(e) => setBusinessName(e.target.value)}
            placeholder="e.g. SmileCare Dental"
            className="mt-1.5 w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none"
          />
        </div>
        <div>
          <label htmlFor="rl-city" className="block text-xs font-bold uppercase tracking-wide text-slate-600">
            City / Locality
          </label>
          <input
            id="rl-city"
            type="text"
            value={city}
            onChange={(e) => setCity(e.target.value)}
            placeholder="e.g. Noida, Austin"
            className="mt-1.5 w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none"
          />
        </div>
        <div className="flex items-end">
          <button
            type="submit"
            disabled={loading}
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#009F50] px-4 py-2.5 text-sm font-bold text-white hover:bg-emerald-700 disabled:opacity-60"
          >
            {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <QrCode className="h-4 w-4" />}
            <span>{loading ? 'Searching Google...' : 'Generate Link & QR'}</span>
          </button>
        </div>
      </form>

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-700">
          {error}
        </div>
      )}

      {result && (
        <div className="grid gap-6 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm md:grid-cols-[1.2fr_0.8fr]">
          <div className="space-y-4">
            <div className="inline-flex items-center gap-2 rounded-full bg-emerald-50 px-3 py-1 text-xs font-bold text-emerald-700">
              {result.isLivePlacesData ? 'Verified Google Place ID Match' : 'Google Places Key Required for Live Place ID'}
            </div>
            <div>
              <h2 className="text-xl font-extrabold text-slate-900">{result.biz}</h2>
              {result.address && <p className="mt-1 text-sm text-slate-600">{result.address}</p>}
              {result.rating != null && (
                <p className="mt-1 text-sm font-semibold text-amber-600">
                  {result.rating.toFixed(1)} ★ ({result.reviewCount ?? 0} Google reviews)
                </p>
              )}
            </div>

            {reviewLink ? (
              <div className="space-y-2">
                <label className="block text-xs font-bold uppercase tracking-wide text-slate-500">
                  Direct Google Review URL
                </label>
                <div className="flex flex-wrap gap-2">
                  <input
                    readOnly
                    value={reviewLink}
                    className="min-w-0 flex-1 rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-xs font-mono text-slate-800"
                  />
                  <button
                    type="button"
                    onClick={() => void handleCopy()}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-bold text-slate-800 hover:bg-slate-50"
                  >
                    {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                    <span>{copied ? 'Copied' : 'Copy Link'}</span>
                  </button>
                  <a
                    href={reviewLink}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-bold text-white hover:bg-slate-800"
                  >
                    <span>Test Link</span>
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                </div>
              </div>
            ) : (
              <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
                Could not resolve an exact Google Place ID for that query. Try adding your full street or city name.
              </p>
            )}
          </div>

          <div className="flex flex-col items-center justify-center rounded-2xl border border-slate-200 bg-slate-50 p-5 text-center">
            <InstantQrSvg
              value={previewQrTarget}
              alt={`Google review QR for ${result.biz}`}
              className="h-44 w-44 rounded-xl border border-slate-200 bg-white p-2"
            />
            {qrUrl ? (
              <a
                href={qrUrl}
                download={`${result.biz.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-review-qr.png`}
                className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-[#009F50] px-4 py-2 text-xs font-bold text-white hover:bg-emerald-700"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Download QR PNG</span>
              </a>
            ) : null}
          </div>
        </div>
      )}

      {!result && (
        <div className="grid gap-5 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:grid-cols-3">
          <div className="space-y-2 sm:col-span-2">
            <div className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-bold text-emerald-700">
              Sample Instant QR Preview
            </div>
            <h3 className="text-lg font-extrabold text-slate-900">
              Generate Your Direct 5-Star Google Review QR in Seconds
            </h3>
            <p className="text-sm text-slate-600">
              Enter your Google Business name and city above to replace this sample QR with your live Google Place ID review link (`search.google.com/local/writereview?placeid=...`).
            </p>
          </div>
          <div className="flex flex-col items-center justify-center rounded-2xl border border-slate-200 bg-slate-50 p-5 text-center">
            <InstantQrSvg
              value={previewQrTarget}
              alt="Sample Google Review QR Code"
              className="h-40 w-40 rounded-xl border border-slate-200 bg-white p-2"
            />
            <span className="mt-2 text-[11px] font-semibold text-slate-500">
              Instant Vector QR Ready
            </span>
          </div>
        </div>
      )}

      <ToolConversionCallout
        title="Reply to Every New Review in 12 Seconds Automatically"
        subtitle="Connect your Google Business Profile to BGOS for automated English & Hindi review replies + printable counter standees."
      />
    </div>
  );
}

/**
 * 2. Free Google Business Profile Completeness & Rank Audit Tool
 */
export function FreeGbpAuditTool() {
  const [businessName, setBusinessName] = useState('');
  const [city, setCity] = useState('');
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<PublicAuditResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [shareLoading, setShareLoading] = useState(false);
  const [sharedReportUrl, setSharedReportUrl] = useState<string | null>(null);
  const [copiedShare, setCopiedShare] = useState(false);

  const handleCreateShareReport = async () => {
    if (!result) return;
    setShareLoading(true);
    try {
      const res = await fetch('/api/bgos/public-report', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          biz: result.biz,
          city: result.city,
          category: result.category,
          address: result.address,
          websiteUri: result.websiteUri,
          score: result.score,
          rankText: result.rankText,
          rating: result.rating,
          reviewCount: result.reviewCount,
          photoCount: result.photoCount,
          hasHours: result.hasHours,
          isLivePlacesData: result.isLivePlacesData,
          diagnostics: result.diagnostics,
          competitors: result.competitors,
        }),
      });
      if (res.ok) {
        const json = (await res.json()) as { reportUrl?: string };
        if (json.reportUrl) {
          setSharedReportUrl(json.reportUrl);
          try {
            await navigator.clipboard.writeText(json.reportUrl);
            setCopiedShare(true);
            setTimeout(() => setCopiedShare(false), 2000);
          } catch {
            // ignore clipboard
          }
        }
      }
    } finally {
      setShareLoading(false);
    }
  };

  const handleAudit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!businessName.trim()) return;
    setLoading(true);
    setError(null);
    setSharedReportUrl(null);
    try {
      const res = await fetch('/api/bgos/public-audit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ businessName: businessName.trim(), city: city.trim(), mode: 'audit' }),
      });
      const json = (await res.json()) as PublicAuditResponse & { error?: string };
      if (!res.ok) {
        setError(json.error || 'Audit failed.');
        return;
      }
      setResult(json);
    } catch {
      setError('Network error running audit.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <form onSubmit={handleAudit} className="grid gap-3 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:grid-cols-3">
        <div>
          <label htmlFor="aud-biz" className="block text-xs font-bold uppercase tracking-wide text-slate-600">
            Business Name
          </label>
          <input
            id="aud-biz"
            required
            type="text"
            value={businessName}
            onChange={(e) => setBusinessName(e.target.value)}
            placeholder="e.g. Spice Garden Bistro"
            className="mt-1.5 w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none"
          />
        </div>
        <div>
          <label htmlFor="aud-city" className="block text-xs font-bold uppercase tracking-wide text-slate-600">
            City / Area
          </label>
          <input
            id="aud-city"
            type="text"
            value={city}
            onChange={(e) => setCity(e.target.value)}
            placeholder="e.g. Mumbai, Chicago"
            className="mt-1.5 w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none"
          />
        </div>
        <div className="flex items-end">
          <button
            type="submit"
            disabled={loading}
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#009F50] px-4 py-2.5 text-sm font-bold text-white hover:bg-emerald-700 disabled:opacity-60"
          >
            {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
            <span>{loading ? 'Auditing...' : 'Run Live Audit'}</span>
          </button>
        </div>
      </form>

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-700">
          {error}
        </div>
      )}

      {result && (result.auditStatus === 'not_found' || result.auditStatus === 'api_error') && (
        <div className="rounded-2xl border border-amber-200 bg-amber-50 p-6 shadow-sm space-y-3">
          <div className="inline-flex rounded-full bg-amber-200 px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wide text-amber-950">
            {result.auditStatus === 'api_error' ? 'Lookup unavailable' : 'No exact listing match found'}
          </div>
          <h2 className="text-lg font-extrabold text-slate-900">
            {result.auditStatus === 'api_error'
              ? 'Google Places lookup is temporarily unavailable.'
              : `No matching Google Business Profile found for "${result.biz}"${result.city ? ` in ${result.city}` : ''}.`}
          </h2>
          <p className="text-sm text-amber-950/90">
            Double-check your exact Google Business listing title or choose one of the closest Places results below if applicable.
          </p>
          {result.candidates && result.candidates.length > 0 && (
            <div className="grid gap-2 pt-2 sm:grid-cols-2">
              {result.candidates.map((cand) => (
                <button
                  key={cand.placeId}
                  type="button"
                  onClick={async () => {
                    setBusinessName(cand.name);
                    setLoading(true);
                    try {
                      const res = await fetch('/api/bgos/public-audit', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({
                          businessName: cand.name,
                          city: city.trim(),
                          selectedPlaceId: cand.placeId,
                          mode: 'audit',
                        }),
                      });
                      const json = (await res.json()) as PublicAuditResponse;
                      if (res.ok) setResult(json);
                    } finally {
                      setLoading(false);
                    }
                  }}
                  className="rounded-xl border border-amber-300 bg-white p-3 text-left hover:border-emerald-500"
                >
                  <div className="text-xs font-bold text-slate-900">{cand.name}</div>
                  {cand.address ? <div className="mt-0.5 text-[11px] text-slate-500">{cand.address}</div> : null}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {result && result.auditStatus !== 'not_found' && result.auditStatus !== 'api_error' && (
        <div className="space-y-5 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-full bg-emerald-100 px-3 py-0.5 text-xs font-bold text-emerald-800">
                  {result.isLivePlacesData ? 'Live Google Places Audit' : 'Estimated Audit'}
                </span>
                {result.isFoodBusiness && (
                  <span className="rounded-full bg-amber-100 px-3 py-0.5 text-xs font-bold text-amber-800">
                    Restaurant / Food Menu Eligible
                  </span>
                )}
              </div>
              <h2 className="mt-2 text-2xl font-extrabold text-slate-900">{result.biz}</h2>
              <p className="text-sm text-slate-600">
                {result.category ? `${result.category} · ` : ''}{result.address || result.city}
              </p>
            </div>
            <div className="rounded-2xl bg-slate-900 px-5 py-3 text-center text-white">
              <div className="text-3xl font-black text-emerald-400">{result.score}/100</div>
              <div className="text-xs text-slate-300">{result.rankText}</div>
            </div>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            {result.diagnostics.map((item) => (
              <div key={item.title} className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-bold text-slate-900">{item.title}</span>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                      item.status === 'good'
                        ? 'bg-emerald-100 text-emerald-800'
                        : item.status === 'critical'
                          ? 'bg-rose-100 text-rose-700'
                          : 'bg-amber-100 text-amber-800'
                    }`}
                  >
                    {item.badge}
                  </span>
                </div>
                <p className="mt-2 text-xs leading-relaxed text-slate-600">{item.text}</p>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-4 print:hidden">
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                disabled={shareLoading}
                onClick={() => void handleCreateShareReport()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-60"
              >
                {shareLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Share2 className="h-3.5 w-3.5" />}
                <span>
                  {copiedShare
                    ? 'Shareable Report Link Copied!'
                    : sharedReportUrl
                      ? 'Copy Shareable Link'
                      : 'Create Shareable Report URL'}
                </span>
              </button>
              {sharedReportUrl ? (
                <a
                  href={sharedReportUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 rounded-xl border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-800 hover:bg-emerald-100"
                >
                  <span>Open Report</span>
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              ) : null}
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-slate-800 hover:bg-slate-50"
              >
                <Printer className="h-3.5 w-3.5" />
                <span>Print / Save PDF</span>
              </button>
            </div>
            <span className="text-[11px] font-semibold text-slate-400">
              Business Growth Report — Powered by BGOS
            </span>
          </div>
        </div>
      )}

      <ToolConversionCallout
        title="Fix All Profile Gaps in 1 Click Inside BGOS"
        subtitle="Sync Google Business OAuth for 3×3 & 5×5 Geo-Grid scanning, auto-optimized categories, and weekly AI updates."
      />
    </div>
  );
}

/**
 * 3. Free Google Map Pack Quick Rank Checker Tool
 */
const KEYWORD_SUGGESTION_GROUPS: Array<{ match: RegExp; chips: string[] }> = [
  { match: /caravan|rv|motorhome|auto|car|garage|mechanic/i, chips: ['caravan dealers', 'RV dealers', 'auto repair near me', 'car service'] },
  { match: /plumb/i, chips: ['plumber near me', 'emergency plumber', 'drain cleaning', 'water heater repair'] },
  { match: /electric/i, chips: ['electrician near me', 'licensed electrician', 'electrical repair'] },
  { match: /restaur|cafe|food|pizza|bakery|biryani|hotel/i, chips: ['best restaurant', 'family dining', 'cafe near me', 'takeaway food'] },
  { match: /salon|hair|spa|beauty|barber/i, chips: ['hair salon', 'beauty parlour', 'bridal makeup', 'barbershop'] },
  { match: /clinic|dental|dentist|doctor|medical|hospital/i, chips: ['dentist near me', 'dental clinic', 'family doctor', 'medical clinic'] },
];

export function FreeLocalRankCheckerTool() {
  const [businessName, setBusinessName] = useState('');
  const [keyword, setKeyword] = useState('');
  const [city, setCity] = useState('');
  const [country, setCountry] = useState('');
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<PublicAuditResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attribution, setAttribution] = useState<{ utmSource?: string; utmMedium?: string; listingId?: string }>({});
  const [selectedPlaceId, setSelectedPlaceId] = useState<string | undefined>(undefined);
  const [suggestions, setSuggestions] = useState<PublicPlaceSuggestion[]>([]);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [suggestLoading, setSuggestLoading] = useState(false);
  const [pickedChips, setPickedChips] = useState<string[] | null>(null);
  const skipNextSuggestRef = React.useRef(false);

  const runRankCheck = async (
    biz: string,
    kw: string,
    ct: string,
    ctry = country,
    selectedPlaceId?: string,
    locationChoice?: 'matched' | 'requested',
  ) => {
    if (!biz.trim() || !kw.trim()) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/bgos/public-audit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          businessName: biz.trim(),
          city: ct.trim(),
          country: ctry.trim(),
          keyword: kw.trim(),
          selectedPlaceId,
          locationChoice,
          mode: 'rank',
        }),
      });
      const json = (await res.json()) as PublicAuditResponse & { error?: string };
      if (!res.ok) {
        setError(json.error || 'Rank check failed.');
        return;
      }
      setResult(json);
    } catch {
      setError('Network error running rank check.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    try {
      const sp = new URLSearchParams(window.location.search);
      const qBiz = sp.get('business')?.trim() || '';
      const qKw = sp.get('keyword')?.trim() || '';
      const qCity = sp.get('city')?.trim() || '';
      const qCountry = sp.get('country')?.trim() || '';
      setAttribution({
        utmSource: sp.get('utm_source') || undefined,
        utmMedium: sp.get('utm_medium') || undefined,
        listingId: sp.get('listingId') || undefined,
      });
      if (qBiz) {
        skipNextSuggestRef.current = true;
        setBusinessName(qBiz);
      }
      if (qKw) setKeyword(qKw);
      if (qCity) setCity(qCity);
      if (qCountry) setCountry(qCountry);
      if (qBiz && qKw) {
        void runRankCheck(qBiz, qKw, qCity, qCountry);
      }
    } catch {
      // ignore invalid URL search
    }
  }, []);

  useEffect(() => {
    if (skipNextSuggestRef.current) {
      skipNextSuggestRef.current = false;
      return;
    }
    const q = businessName.trim();
    if (q.length < 3) {
      setSuggestions([]);
      setShowSuggestions(false);
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setSuggestLoading(true);
      try {
        const res = await fetch(`/api/bgos/public-places-suggest?q=${encodeURIComponent(q)}`, {
          signal: controller.signal,
        });
        if (!res.ok) return;
        const json = (await res.json()) as { suggestions?: PublicPlaceSuggestion[] };
        const items = Array.isArray(json.suggestions) ? json.suggestions : [];
        setSuggestions(items);
        setShowSuggestions(items.length > 0);
      } catch {
        // ignore abort/network error
      } finally {
        setSuggestLoading(false);
      }
    }, 350);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [businessName]);

  const handleSelectSuggestion = (item: PublicPlaceSuggestion) => {
    skipNextSuggestRef.current = true;
    setBusinessName(item.name);
    if (item.city) setCity(item.city);
    if (item.country) setCountry(item.country);
    setSelectedPlaceId(item.placeId);
    setPickedChips(item.suggestedKeywords.length > 0 ? item.suggestedKeywords : null);
    if (!keyword.trim() && item.suggestedKeywords[0]) {
      setKeyword(item.suggestedKeywords[0]);
    }
    setShowSuggestions(false);
  };

  const handleCheck = async (e: React.FormEvent) => {
    e.preventDefault();
    setShowSuggestions(false);
    await runRankCheck(businessName, keyword, city, country, selectedPlaceId);
  };

  const suggestedKeywords = (() => {
    if (result?.suggestedKeywords && result.suggestedKeywords.length > 0) {
      return result.suggestedKeywords;
    }
    if (pickedChips && pickedChips.length > 0) {
      return pickedChips;
    }
    const context = `${result?.category || ''} ${businessName} ${keyword}`;
    const found = KEYWORD_SUGGESTION_GROUPS.find((g) => g.match.test(context));
    const base = found?.chips || ['best services', 'top rated near me', 'local specialist'];
    const ct = city.trim();
    return base.map((c) => (ct && !c.includes('near me') ? `${c} in ${ct}` : c));
  })();

  const trialSignupHref = (() => {
    const next = new URLSearchParams({
      product: 'bgos',
      auth: 'register',
      utm_source: attribution.utmSource || 'local_seo_audit',
    });
    if (attribution.utmMedium) next.set('utm_medium', attribution.utmMedium);
    if (attribution.listingId) next.set('listingId', attribution.listingId);
    if (businessName.trim()) next.set('business', businessName.trim());
    if (result?.category) next.set('category', result.category);
    if (result?.city || city.trim()) next.set('city', result?.city || city.trim());
    if (result?.country || country.trim()) next.set('country', result?.country || country.trim());
    if (keyword.trim()) next.set('keyword', keyword.trim());
    return `https://bgos.site/app?${next.toString()}`;
  })();

  return (
    <div className="space-y-6">
      {/* Section 1: Search Experience */}
      <form onSubmit={handleCheck} className="space-y-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="grid gap-3 md:grid-cols-5">
          <div className="relative md:col-span-2">
            <label htmlFor="rk-biz" className="block text-xs font-bold uppercase tracking-wide text-slate-600">
              Business Name
            </label>
            <div className="relative mt-1.5">
              <input
                id="rk-biz"
                required
                type="text"
                autoComplete="off"
                value={businessName}
                onFocus={() => {
                  if (suggestions.length > 0) setShowSuggestions(true);
                }}
                onChange={(e) => {
                  setBusinessName(e.target.value);
                  setSelectedPlaceId(undefined);
                  setPickedChips(null);
                }}
                placeholder="Start typing your Google Business name..."
                className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2.5 pr-8 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none"
              />
              {suggestLoading ? (
                <Loader2 className="absolute right-2.5 top-3 h-4 w-4 animate-spin text-slate-400" />
              ) : null}
            </div>
            {showSuggestions && suggestions.length > 0 && (
              <div className="absolute left-0 right-0 z-30 mt-1 max-h-64 overflow-y-auto rounded-xl border border-slate-200 bg-white p-1.5 shadow-lg">
                <div className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  Select your Google Business listing
                </div>
                {suggestions.map((item) => (
                  <button
                    key={item.placeId}
                    type="button"
                    onClick={() => handleSelectSuggestion(item)}
                    className="w-full rounded-lg px-2.5 py-2 text-left hover:bg-emerald-50"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-slate-900">{item.name}</span>
                      {item.category ? (
                        <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-600">
                          {item.category}
                        </span>
                      ) : null}
                    </div>
                    {item.address ? (
                      <div className="mt-0.5 truncate text-[11px] text-slate-500">{item.address}</div>
                    ) : null}
                  </button>
                ))}
              </div>
            )}
          </div>
          <div>
            <label htmlFor="rk-kw" className="block text-xs font-bold uppercase tracking-wide text-slate-600">
              Target Keyword
            </label>
            <input
              id="rk-kw"
              required
              type="text"
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
              placeholder="e.g. software company"
              className="mt-1.5 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2.5 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none"
            />
          </div>
          <div>
            <label htmlFor="rk-city" className="block text-xs font-bold uppercase tracking-wide text-slate-600">
              City
            </label>
            <input
              id="rk-city"
              required
              type="text"
              value={city}
              onChange={(e) => setCity(e.target.value)}
              placeholder="e.g. Epping"
              className="mt-1.5 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2.5 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none"
            />
          </div>
          <div>
            <label htmlFor="rk-country" className="block text-xs font-bold uppercase tracking-wide text-slate-600">
              Country
            </label>
            <input
              id="rk-country"
              required
              type="text"
              value={country}
              onChange={(e) => setCountry(e.target.value)}
              placeholder="e.g. Australia"
              className="mt-1.5 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2.5 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-semibold text-slate-500">Try keyword:</span>
            {suggestedKeywords.map((chip) => (
              <button
                key={chip}
                type="button"
                onClick={() => {
                  setKeyword(chip);
                  if (businessName.trim()) {
                    void runRankCheck(businessName, chip, city, country);
                  }
                }}
                className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:border-emerald-400 hover:bg-emerald-50 hover:text-emerald-800"
              >
                {chip}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-3">
            <span className="text-[11px] text-slate-500">Free initial scan · No credit card required</span>
            <button
              type="submit"
              disabled={loading}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#009F50] px-5 py-2.5 text-sm font-bold text-white hover:bg-emerald-700 disabled:opacity-60"
            >
              {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <MapPin className="h-4 w-4" />}
              <span>{loading ? 'Scanning...' : 'Run Local Audit'}</span>
            </button>
          </div>
        </div>
      </form>

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-700">
          {error}
        </div>
      )}

      {result && result.auditStatus === 'location_mismatch' && result.locationMismatch && (
        <div className="rounded-2xl border border-amber-300 bg-amber-50 p-6 shadow-sm space-y-4">
          <div>
            <span className="rounded-full bg-amber-200 px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wide text-amber-950">
              Location mismatch detected
            </span>
            <h2 className="mt-2 text-lg font-extrabold text-slate-900">
              We found your business, but the location doesn&apos;t match your search.
            </h2>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-xl border border-emerald-200 bg-white p-4">
              <div className="text-[11px] font-bold uppercase tracking-wide text-emerald-700">Matched Business</div>
              <div className="mt-1 text-sm font-bold text-slate-900">{result.biz}</div>
              <div className="mt-0.5 text-xs text-slate-600">{result.locationMismatch.matchedLocation}</div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="text-[11px] font-bold uppercase tracking-wide text-slate-500">Requested Search Location</div>
              <div className="mt-1 text-sm font-bold text-slate-900">{keyword}</div>
              <div className="mt-0.5 text-xs text-slate-600">{result.locationMismatch.requestedLocation}</div>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => {
                const mc = result.locationMismatch!.matchedCity;
                const mctry = result.locationMismatch!.matchedCountry;
                if (mc) setCity(mc);
                if (mctry) setCountry(mctry);
                void runRankCheck(businessName, keyword, mc || city, mctry || country, result.placeId, 'matched');
              }}
              className="rounded-xl bg-[#009F50] px-4 py-2.5 text-xs font-bold text-white hover:bg-emerald-700"
            >
              Use matched business location ({result.locationMismatch.matchedLocation})
            </button>
            <button
              type="button"
              onClick={() =>
                void runRankCheck(businessName, keyword, city, country, result.placeId, 'requested')
              }
              className="rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-xs font-bold text-slate-700 hover:bg-slate-50"
            >
              Keep requested location ({result.locationMismatch.requestedLocation})
            </button>
          </div>
        </div>
      )}

      {result && result.auditStatus !== 'location_mismatch' && (
        <div className="space-y-6">
          {/* Candidate Disambiguation (if multiple matches) */}
          {result.auditStatus === 'multiple_matches' && result.candidates && result.candidates.length > 1 && (
            <div className="rounded-2xl border border-amber-200 bg-amber-50/80 p-5">
              <h3 className="text-sm font-bold text-amber-950">
                Multiple matching Google listings found — confirm your exact business:
              </h3>
              <div className="mt-3 grid gap-2 sm:grid-cols-2">
                {result.candidates.map((cand) => (
                  <button
                    key={cand.placeId}
                    type="button"
                    onClick={() => void runRankCheck(businessName, keyword, city, country, cand.placeId)}
                    className={`rounded-xl border p-3 text-left transition-colors ${
                      cand.placeId === result.placeId
                        ? 'border-emerald-600 bg-white ring-1 ring-emerald-600'
                        : 'border-amber-200 bg-white/80 hover:border-emerald-500'
                    }`}
                  >
                    <div className="text-xs font-bold text-slate-900">{cand.name}</div>
                    {cand.address ? <div className="mt-0.5 text-[11px] text-slate-500">{cand.address}</div> : null}
                    <div className="mt-1 text-[11px] font-semibold text-emerald-700">
                      {cand.rating != null ? `${cand.rating.toFixed(1)}★` : '—'} · {cand.reviewCount} reviews
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Honest Recovery Banner when Business Not Matched or API Unavailable */}
          {(result.auditStatus === 'not_found' || result.auditStatus === 'api_error') && (
            <div className="rounded-2xl border border-amber-200 bg-amber-50 px-5 py-4 text-xs text-amber-950">
              <div className="font-bold">
                {result.auditStatus === 'api_error'
                  ? 'Google Places lookup is temporarily unavailable.'
                  : `Could not uniquely match "${result.biz}"${result.city ? ` in ${result.city}` : ''} on Google Places.`}
              </div>
              <p className="mt-1 text-amber-900/90">
                Business not matched does not mean your business has no Google listing or ranks outside the top 20. Below are the live local search results returned for your keyword so you can benchmark nearby competitors.
              </p>
              {city.trim() ? (
                <button
                  type="button"
                  onClick={() => {
                    setCity('');
                    void runRankCheck(businessName, keyword, '', country);
                  }}
                  className="mt-2 inline-flex items-center rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-[11px] font-bold text-amber-900 hover:bg-amber-100"
                >
                  Retry search without city filter
                </button>
              ) : null}
            </div>
          )}

          {/* 1. Search Summary + 2. Business Verification + 3. Rank Overview */}
          <div className="space-y-5 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
            <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-4">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-full bg-emerald-100 px-3 py-0.5 text-xs font-bold text-emerald-800">
                    Query: &ldquo;{result.methodology?.queryUsed || result.keyword || keyword}&rdquo;
                  </span>
                  <span className="rounded-full bg-slate-900 px-2.5 py-0.5 text-[11px] font-bold text-emerald-300">
                    {result.placeId ? 'Business Profile Matched' : 'Competitor Snapshot Only'}
                  </span>
                  <span className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-[11px] font-semibold text-slate-600">
                    {result.inTargetSample ? 'Found in Target Search Sample' : 'Not Returned in Sampled Results'}
                  </span>
                </div>
                <h2 className="mt-2 text-xl font-extrabold text-slate-900">{result.biz}</h2>
                {result.address ? <p className="mt-1 text-xs text-slate-500">{result.address}</p> : null}
                <div className="mt-2 flex flex-wrap items-center gap-3 text-xs font-semibold text-slate-700">
                  <span>{result.ratingText}</span>
                  <span>·</span>
                  <span>{result.completeText}</span>
                  {result.googleMapsUri ? (
                    <>
                      <span>·</span>
                      <a
                        href={result.googleMapsUri}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-emerald-700 hover:underline"
                      >
                        Google Maps Attribution
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    </>
                  ) : null}
                </div>
              </div>

              <div className="rounded-xl bg-slate-900 px-5 py-3 text-center text-white">
                <div className="text-2xl font-black text-emerald-400">
                  {result.rank != null ? `#${result.rank}` : '—'}
                </div>
                <div className="text-[11px] text-slate-300">
                  {result.rank != null ? 'Observed Position in Sample' : 'Not Returned in Sample'}
                </div>
              </div>
            </div>

            {/* 4. Relevant Local Competitors */}
            <div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-bold uppercase tracking-wide text-slate-500">
                  Relevant Local Competitors (Places Snapshot)
                </h3>
                {result.benchmarks && result.benchmarks.excludedIrrelevantCount > 0 ? (
                  <span className="text-[11px] font-medium text-slate-500">
                    Filtered out {result.benchmarks.excludedIrrelevantCount} unrelated Places result
                    {result.benchmarks.excludedIrrelevantCount === 1 ? '' : 's'}
                  </span>
                ) : null}
              </div>
              {result.competitors.length === 0 ? (
                <p className="mt-2 text-sm text-slate-500">
                  No relevant competing listings were returned for this query. Try a broader category keyword or city.
                </p>
              ) : (
                <div className="mt-3 space-y-2.5">
                  {result.competitors.map((comp) => (
                    <div
                      key={`${comp.rank}-${comp.name}`}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-black text-emerald-700">#{comp.rank}</span>
                          <span className="font-bold text-slate-900">{comp.name}</span>
                          {comp.category ? (
                            <span className="rounded-full bg-white px-2 py-0.5 text-[10px] font-semibold text-slate-600 border border-slate-200">
                              {comp.category}
                            </span>
                          ) : null}
                          {comp.relevance ? (
                            <span
                              className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                                comp.relevance === 'relevant'
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : 'bg-slate-200 text-slate-700'
                              }`}
                            >
                              {comp.relevance === 'relevant' ? 'Relevant' : 'Related'}
                            </span>
                          ) : null}
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-3 text-xs font-semibold text-slate-600">
                        <span>{comp.rating != null ? `${comp.rating.toFixed(1)}★` : '—'} · {comp.reviewCount} reviews</span>
                        <span className={comp.hasWebsite ? 'text-emerald-700' : 'text-slate-400'}>
                          {comp.hasWebsite ? 'Website ✓' : 'No website'}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* 5. Performance Comparison */}
            <div className="space-y-3 border-t border-slate-200 pt-4">
              <h3 className="text-sm font-bold uppercase tracking-wide text-slate-500">
                Competitor Comparison (Relevant Sample: {result.benchmarks?.benchmarkSampleSize ?? 0})
              </h3>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                  <div className="text-[11px] font-bold uppercase tracking-wide text-slate-500">Your Rating</div>
                  <div className="mt-1 text-lg font-extrabold text-slate-900">
                    {result.rating != null ? `${result.rating.toFixed(1)} ★` : 'Not matched'}
                  </div>
                  <div className="text-[11px] text-slate-500">
                    {result.reviewCount != null ? `${result.reviewCount} reviews` : 'Refine listing to match'}
                  </div>
                </div>
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                  <div className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
                    Top {result.benchmarks?.benchmarkSampleSize || 3} Relevant Avg. Rating
                  </div>
                  <div className="mt-1 text-lg font-extrabold text-slate-900">
                    {result.benchmarks?.top3AverageRating != null
                      ? `${result.benchmarks.top3AverageRating.toFixed(1)} ★`
                      : '—'}
                  </div>
                  <div className="text-[11px] text-slate-500">
                    Based on {result.benchmarks?.benchmarkSampleSize ?? 0} relevant competitors
                  </div>
                </div>
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                  <div className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
                    Top {result.benchmarks?.benchmarkSampleSize || 3} Relevant Reviews
                  </div>
                  <div className="mt-1 text-lg font-extrabold text-slate-900">
                    {result.benchmarks?.top3AverageReviews != null
                      ? `${result.benchmarks.top3AverageReviews}`
                      : '—'}
                  </div>
                  <div className="text-[11px] text-slate-500">
                    {result.benchmarks?.reviewCountDifference && result.benchmarks.reviewCountDifference > 0
                      ? `${result.benchmarks.reviewCountDifference} fewer than relevant avg in sample`
                      : 'Average in relevant sample'}
                  </div>
                </div>
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                  <div className="text-[11px] font-bold uppercase tracking-wide text-slate-500">Websites in Sample</div>
                  <div className="mt-1 text-lg font-extrabold text-slate-900">
                    {result.benchmarks
                      ? `${result.benchmarks.competitorsWithWebsite}/${result.benchmarks.totalCompetitorsSampled}`
                      : '—'}
                  </div>
                  <div className="text-[11px] text-slate-500">Relevant competitors with website</div>
                </div>
              </div>
              {result.benchmarks?.reviewCountDifference && result.benchmarks.reviewCountDifference > 0 ? (
                <p className="rounded-xl bg-slate-50 px-3.5 py-2.5 text-xs text-slate-600 border border-slate-200">
                  Your business has {result.benchmarks.reviewCountDifference} fewer reviews than the average of the {result.benchmarks.benchmarkSampleSize} relevant competitors in this sample. Reviews alone do not determine Google Maps ranking, though steady customer feedback helps build trust.
                </p>
              ) : result.reviewCount != null && result.benchmarks?.top3AverageReviews != null ? (
                <p className="rounded-xl bg-emerald-50/70 px-3.5 py-2.5 text-xs text-emerald-900 border border-emerald-200">
                  Your review count ({result.reviewCount}) is stronger than the average ({result.benchmarks.top3AverageReviews}) of the {result.benchmarks.benchmarkSampleSize} relevant competitors in this sample. Your next opportunity is improving service coverage, regular Google updates, and website enquiry conversion.
                </p>
              ) : null}
            </div>

            {/* 3. Local Business Health Score (Transparent Assessed Coverage) */}
            {result.healthScore && result.healthScore.assessedWeight > 0 && (
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-bold uppercase tracking-wide text-slate-700">
                      Local Business Health Score
                    </h3>
                    <p className="text-[11px] text-slate-500">
                      Transparent audit score based on {result.healthScore.assessedWeight}/100 assessed signal weight (unassessed areas excluded).
                    </p>
                  </div>
                  <div className="rounded-xl bg-slate-900 px-3.5 py-1.5 text-center text-white">
                    <span className="text-lg font-black text-emerald-400">{result.healthScore.overallScore}</span>
                    <span className="text-xs text-slate-300">/100</span>
                  </div>
                </div>
                <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {result.healthScore.categories.map((cat) => (
                    <div key={cat.name} className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs">
                      <div className="flex items-center justify-between font-bold text-slate-800">
                        <span>{cat.name}</span>
                        <span className={cat.status === 'assessed' ? 'text-emerald-700' : 'text-slate-400'}>
                          {cat.status === 'assessed' && cat.earned != null ? `${cat.earned}/${cat.weight}` : 'Not assessed'}
                        </span>
                      </div>
                      <div className="mt-0.5 text-[10px] text-slate-500">{cat.note}</div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* 4. Competitor Intelligence — Review Bar Comparison */}
            {result.competitors.length > 0 && (
              <div className="border-t border-slate-200 pt-4 space-y-2.5">
                <h3 className="text-sm font-bold uppercase tracking-wide text-slate-500">
                  Competitor Intelligence — Review Volume Comparison
                </h3>
                {(() => {
                  const rows = [
                    ...(result.reviewCount != null
                      ? [{ name: `${result.biz} (You)`, count: result.reviewCount, isSelf: true }]
                      : []),
                    ...result.competitors.map((c) => ({
                      name: c.name,
                      count: c.reviewCount || 0,
                      isSelf: false,
                    })),
                  ];
                  const maxCount = Math.max(1, ...rows.map((r) => r.count));
                  return (
                    <div className="space-y-2">
                      {rows.map((row) => {
                        const pct = Math.max(4, Math.round((row.count / maxCount) * 100));
                        return (
                          <div key={row.name} className="space-y-1 text-xs">
                            <div className="flex items-center justify-between gap-2">
                              <span className={`truncate ${row.isSelf ? 'font-bold text-emerald-800' : 'font-medium text-slate-700'}`}>
                                {row.name}
                              </span>
                              <span className="shrink-0 font-bold text-slate-900">{row.count}</span>
                            </div>
                            <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
                              <div
                                className={`h-full rounded-full ${row.isSelf ? 'bg-emerald-600' : 'bg-slate-400'}`}
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  );
                })()}
              </div>
            )}

            {/* GBP Health Check & Categorized Keyword Visibility */}
            {Array.isArray(result.healthSignals) && result.healthSignals.length > 0 && (
              <div className="grid gap-4 border-t border-slate-200 pt-4 lg:grid-cols-2">
                <div>
                  <h3 className="text-sm font-bold uppercase tracking-wide text-slate-500">
                    Google Business Profile Health Check
                  </h3>
                  <div className="mt-3 space-y-2">
                    {result.healthSignals.map((sig) => (
                      <div
                        key={sig.label}
                        className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs"
                      >
                        <div>
                          <div className="font-bold text-slate-900">{sig.label}</div>
                          <div className="text-[11px] text-slate-500">{sig.detail}</div>
                        </div>
                        <span
                          className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                            sig.status === 'detected'
                              ? 'bg-emerald-100 text-emerald-800'
                              : sig.status === 'missing'
                                ? 'bg-amber-100 text-amber-800'
                                : 'bg-slate-200 text-slate-700'
                          }`}
                        >
                          {sig.status === 'detected' ? 'Good' : sig.status === 'missing' ? 'Not detected' : 'Not assessed'}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                <div>
                  <h3 className="text-sm font-bold uppercase tracking-wide text-slate-500">
                    Keyword Opportunity Discovery
                  </h3>
                  <div className="mt-3 space-y-2">
                    <div className="flex items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50/70 px-3.5 py-2.5 text-xs">
                      <div>
                        <span className="font-bold text-slate-900">{result.keyword || keyword}</span>
                        <span className="ml-2 rounded-full bg-white px-2 py-0.5 text-[10px] font-semibold text-emerald-800 border border-emerald-200">
                          Scanned
                        </span>
                      </div>
                      <span className="shrink-0 rounded-full bg-emerald-600 px-2.5 py-0.5 text-[10px] font-bold text-white">
                        {result.rank != null ? `Observed #${result.rank}` : 'Not in sample'}
                      </span>
                    </div>
                    {(result.categorizedKeywords && result.categorizedKeywords.length > 0
                      ? result.categorizedKeywords.map((ck) => ({ kw: ck.keyword, group: ck.group }))
                      : suggestedKeywords.map((kw) => ({ kw, group: 'Suggested' }))
                    )
                      .filter((item) => item.kw.toLowerCase() !== (result.keyword || keyword).toLowerCase())
                      .slice(0, 5)
                      .map((item) => (
                        <div
                          key={item.kw}
                          className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs"
                        >
                          <div className="min-w-0">
                            <span className="font-medium text-slate-700">{item.kw}</span>
                            <span className="ml-2 rounded-full bg-white px-2 py-0.5 text-[10px] font-semibold text-slate-500 border border-slate-200">
                              {item.group}
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setKeyword(item.kw);
                              void runRankCheck(businessName, item.kw, city, country, result.placeId);
                            }}
                            className="shrink-0 rounded-full border border-slate-300 bg-white px-2.5 py-0.5 text-[10px] font-bold text-slate-700 hover:border-emerald-500 hover:text-emerald-700"
                          >
                            Not scanned · Scan →
                          </button>
                        </div>
                      ))}
                  </div>
                </div>
              </div>
            )}

            {/* Website SEO & Conversion Audit */}
            {result.websiteAudit && (
              <div className="border-t border-slate-200 pt-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-bold uppercase tracking-wide text-slate-500">
                    Website SEO &amp; Conversion Audit
                  </h3>
                  {result.websiteAudit.url ? (
                    <span className="truncate text-[11px] font-medium text-slate-500 max-w-xs">
                      {result.websiteAudit.url}
                    </span>
                  ) : null}
                </div>
                {!result.websiteAudit.assessed ? (
                  <p className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-600">
                    {result.websiteAudit.note || 'Website live inspection was not assessed.'}
                  </p>
                ) : (
                  <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                    {[
                      { label: 'HTTPS Security', val: result.websiteAudit.https },
                      { label: 'Mobile Viewport', val: result.websiteAudit.mobileViewport },
                      { label: 'SEO Title Tag', val: result.websiteAudit.seoTitle },
                      { label: 'Meta Description', val: result.websiteAudit.metaDescription },
                      { label: 'LocalBusiness Schema', val: result.websiteAudit.localBusinessSchema },
                      { label: 'Contact Form', val: result.websiteAudit.contactForm },
                      { label: 'Click-to-Call (tel:)', val: result.websiteAudit.clickToCall },
                      { label: 'Quote / Booking CTA', val: result.websiteAudit.quoteCta },
                    ].map((chk) => (
                      <div
                        key={chk.label}
                        className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs"
                      >
                        <span className="font-semibold text-slate-800">{chk.label}</span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                            chk.val === true
                              ? 'bg-emerald-100 text-emerald-800'
                              : chk.val === false
                                ? 'bg-amber-100 text-amber-800'
                                : 'bg-slate-200 text-slate-600'
                          }`}
                        >
                          {chk.val === true ? 'Pass' : chk.val === false ? 'Not detected' : 'Not assessed'}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* 6. Geo-Grid Visibility (Locked 5x5 Preview — no fake rank numbers) */}
            <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-4 sm:flex sm:items-center sm:justify-between sm:gap-6">
              <div>
                <div className="text-[11px] font-bold uppercase tracking-wider text-emerald-700">
                  5×5 Neighborhood Geo-Grid Monitoring (BGOS)
                </div>
                <p className="mt-1 text-xs text-slate-600">
                  Single-point scans only reflect one search reference. BGOS monitors location-specific multi-pin neighborhood visibility across 25 GPS points so you see where nearby customers find you.
                </p>
              </div>
              <div className="mt-3 shrink-0 rounded-xl border border-slate-200 bg-white px-4 py-3 text-center sm:mt-0">
                <div className="grid grid-cols-5 gap-1">
                  {Array.from({ length: 25 }).map((_, idx) => (
                    <span
                      key={idx}
                      className={`h-2.5 w-2.5 rounded-sm ${
                        idx === 12 ? 'bg-emerald-600' : 'bg-slate-200'
                      }`}
                    />
                  ))}
                </div>
                <div className="mt-1.5 text-[10px] font-bold text-slate-600">25-Pin GPS Grid</div>
              </div>
            </div>

            {/* 7. AI Improvement Plan */}
            {Array.isArray(result.diagnostics) && result.diagnostics.length > 0 && (
              <div className="border-t border-slate-200 pt-4">
                <h3 className="text-sm font-bold uppercase tracking-wide text-slate-500">
                  Actionable Local SEO Recommendations
                </h3>
                <div className="mt-3 grid gap-3 sm:grid-cols-2">
                  {result.diagnostics.map((item) => (
                    <div
                      key={item.title}
                      className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-slate-900">{item.title}</span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                            item.status === 'critical'
                              ? 'bg-rose-100 text-rose-700'
                              : item.status === 'warning'
                                ? 'bg-amber-100 text-amber-800'
                                : item.status === 'unassessed'
                                  ? 'bg-slate-200 text-slate-700'
                                  : 'bg-emerald-100 text-emerald-800'
                          }`}
                        >
                          {item.badge}
                        </span>
                      </div>
                      <p className="mt-1.5 text-xs text-slate-600">{item.text}</p>
                      <div className="mt-2 text-[11px] font-semibold text-emerald-700">
                        BGOS Tool: {item.bgosFeature || item.fixLabel}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Methodology & Limitations Footer */}
            {result.methodology ? (
              <div className="border-t border-slate-200 pt-3 text-[11px] text-slate-500">
                <span className="font-semibold text-slate-700">Methodology:</span>{' '}
                {result.methodology.provider} · {result.methodology.searchType} ·{' '}
                {result.methodology.resultDepth} results sampled ·{' '}
                {new Date(result.methodology.searchedAt).toLocaleString()}
                <div className="mt-1">{result.methodology.limitations.join(' ')}</div>
              </div>
            ) : null}
          </div>
        </div>
      )}

      {/* 8. Audit-Tailored BGOS Upgrade */}
      <div className="rounded-2xl bg-slate-900 p-6 text-white sm:flex sm:items-center sm:justify-between sm:gap-6">
        <div>
          <div className="text-xs font-bold uppercase tracking-wider text-emerald-400">
            Powered by BGOS
          </div>
          <h3 className="mt-1 text-lg font-extrabold">
            Turn your local SEO insights into action.
          </h3>
          <p className="mt-1 text-sm text-slate-300">
            Manage your Google Business Profile, automate review replies, publish updates, and monitor local visibility from one dashboard.
          </p>
          <ul className="mt-3 grid gap-1.5 text-xs text-slate-200 sm:grid-cols-2">
            <li>✓ Automate review management</li>
            <li>✓ Schedule Google &amp; social posts</li>
            <li>✓ Track local keyword visibility</li>
            <li>✓ Manage customer enquiries</li>
          </ul>
        </div>
        <div className="mt-4 flex shrink-0 flex-wrap items-center gap-2.5 sm:mt-0">
          <a
            href={trialSignupHref}
            className="inline-flex items-center justify-center rounded-full bg-[#009F50] px-5 py-2.5 text-sm font-bold text-white hover:bg-emerald-600"
          >
            Start Your 7-Day Free Trial →
          </a>
          <a
            href={buildBgosPlayStoreTrialUrl({ plan: 'growth', source: 'free_tools_cta' })}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center justify-center rounded-full border border-slate-600 px-4 py-2.5 text-xs font-semibold text-slate-200 hover:border-slate-400 hover:text-white"
          >
            Get Mobile App
          </a>
        </div>
      </div>
    </div>
  );
}

/**
 * 4. Free LocalBusiness / Restaurant JSON-LD Schema Generator
 */
export function FreeLocalSchemaGeneratorTool() {
  const [name, setName] = useState('SmileCare Dental Studio');
  const [type, setType] = useState('LocalBusiness');
  const [url, setUrl] = useState('https://bgos.site/smilecare-dental');
  const [phone, setPhone] = useState('+91 98110 00000');
  const [street, setStreet] = useState('Sector 18 Market');
  const [city, setCity] = useState('Noida');
  const [country, setCountry] = useState('IN');
  const [copied, setCopied] = useState(false);

  const schemaObj = {
    '@context': 'https://schema.org',
    '@type': type,
    name: name.trim() || 'Local Business',
    url: url.trim() || undefined,
    telephone: phone.trim() || undefined,
    address: {
      '@type': 'PostalAddress',
      streetAddress: street.trim() || undefined,
      addressLocality: city.trim() || undefined,
      addressCountry: country.trim() || 'IN',
    },
  };

  const scriptOutput = `<script type="application/ld+json">\n${JSON.stringify(schemaObj, null, 2)}\n</script>`;

  const handleCopy = async () => {
    if (typeof navigator === 'undefined') return;
    await navigator.clipboard.writeText(scriptOutput).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="space-y-6">
      <div className="grid gap-6 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm lg:grid-cols-2">
        <div className="space-y-3">
          <div>
            <label htmlFor="sc-type" className="block text-xs font-bold uppercase tracking-wide text-slate-600">
              Schema Type
            </label>
            <select
              id="sc-type"
              value={type}
              onChange={(e) => setType(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2.5 text-sm text-slate-900"
            >
              <option value="LocalBusiness">LocalBusiness</option>
              <option value="Restaurant">Restaurant</option>
              <option value="CafeOrCoffeeShop">CafeOrCoffeeShop</option>
              <option value="Bakery">Bakery</option>
              <option value="Dentist">Dentist</option>
              <option value="BeautySalon">BeautySalon</option>
              <option value="AutoRepair">AutoRepair</option>
              <option value="ProfessionalService">ProfessionalService</option>
            </select>
          </div>
          <div>
            <label htmlFor="sc-name" className="block text-xs font-bold uppercase tracking-wide text-slate-600">
              Business Name
            </label>
            <input
              id="sc-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="sc-phone" className="block text-xs font-bold uppercase tracking-wide text-slate-600">
                Phone
              </label>
              <input
                id="sc-phone"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900"
              />
            </div>
            <div>
              <label htmlFor="sc-country" className="block text-xs font-bold uppercase tracking-wide text-slate-600">
                Country Code
              </label>
              <input
                id="sc-country"
                value={country}
                onChange={(e) => setCountry(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900"
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="sc-street" className="block text-xs font-bold uppercase tracking-wide text-slate-600">
                Street Address
              </label>
              <input
                id="sc-street"
                value={street}
                onChange={(e) => setStreet(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900"
              />
            </div>
            <div>
              <label htmlFor="sc-city" className="block text-xs font-bold uppercase tracking-wide text-slate-600">
                City
              </label>
              <input
                id="sc-city"
                value={city}
                onChange={(e) => setCity(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900"
              />
            </div>
          </div>
          <div>
            <label htmlFor="sc-url" className="block text-xs font-bold uppercase tracking-wide text-slate-600">
              Website / BGOS Page URL
            </label>
            <input
              id="sc-url"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900"
            />
          </div>
        </div>

        <div className="flex flex-col justify-between rounded-xl bg-slate-900 p-4 text-slate-100">
          <div className="flex items-center justify-between pb-3">
            <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-emerald-400">
              <Code2 className="h-4 w-4" /> Generated JSON-LD
            </span>
            <button
              type="button"
              onClick={() => void handleCopy()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-bold text-white hover:bg-slate-700"
            >
              {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
              <span>{copied ? 'Copied!' : 'Copy Tag'}</span>
            </button>
          </div>
          <pre className="flex-1 overflow-x-auto rounded-lg bg-slate-950 p-3 text-xs leading-relaxed text-emerald-200">
            <code>{scriptOutput}</code>
          </pre>
        </div>
      </div>

      <ToolConversionCallout
        title="BGOS Mini-Sites Ship With Built-In Schema Automatically"
        subtitle="Publish your free bgos.site/yourname business page with auto-updated FAQ, LocalBusiness, and review schema."
      />
    </div>
  );
}
