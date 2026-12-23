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
  QrCode,
  Search,
  Sparkles,
} from 'lucide-react';
import type { PublicAuditResponse } from '@/app/api/bgos/public-audit/route';
import { buildBgosPlayStoreTrialUrl } from '@/lib/bgos-landing-locale';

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
  const [qrUrl, setQrUrl] = useState<string>('');
  const [copied, setCopied] = useState(false);

  const reviewLink =
    result?.reviewLink ||
    (result?.placeId ? `https://search.google.com/local/writereview?placeid=${encodeURIComponent(result.placeId)}` : '');

  useEffect(() => {
    if (!reviewLink) {
      setQrUrl('');
      return;
    }
    let active = true;
    import('qrcode')
      .then(({ default: QRCode }) =>
        QRCode.toDataURL(reviewLink, {
          width: 480,
          margin: 2,
          color: { dark: '#0f172a', light: '#ffffff' },
        }),
      )
      .then((url) => {
        if (active) setQrUrl(url);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [reviewLink]);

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
            {qrUrl ? (
              <>
                <img src={qrUrl} alt={`Google review QR for ${result.biz}`} className="h-44 w-44 rounded-xl border border-slate-200 bg-white p-2" />
                <a
                  href={qrUrl}
                  download={`${result.biz.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-review-qr.png`}
                  className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-[#009F50] px-4 py-2 text-xs font-bold text-white hover:bg-emerald-700"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Download QR PNG</span>
                </a>
              </>
            ) : (
              <div className="py-10 text-xs text-slate-500">
                QR code appears once a verified Place ID is found.
              </div>
            )}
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

  const handleAudit = async (e: React.FormEvent) => {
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

      {result && (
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
export function FreeLocalRankCheckerTool() {
  const [businessName, setBusinessName] = useState('');
  const [keyword, setKeyword] = useState('');
  const [city, setCity] = useState('');
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<PublicAuditResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  const runRankCheck = async (biz: string, kw: string, ct: string) => {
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
          keyword: kw.trim(),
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
      if (qBiz) setBusinessName(qBiz);
      if (qKw) setKeyword(qKw);
      if (qCity) setCity(qCity);
      if (qBiz && qKw) {
        void runRankCheck(qBiz, qKw, qCity);
      }
    } catch {
      // ignore invalid URL search
    }
  }, []);

  const handleCheck = async (e: React.FormEvent) => {
    e.preventDefault();
    await runRankCheck(businessName, keyword, city);
  };

  return (
    <div className="space-y-6">
      <form onSubmit={handleCheck} className="grid gap-3 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm md:grid-cols-4">
        <div>
          <label htmlFor="rk-biz" className="block text-xs font-bold uppercase tracking-wide text-slate-600">
            Business Name
          </label>
          <input
            id="rk-biz"
            required
            type="text"
            value={businessName}
            onChange={(e) => setBusinessName(e.target.value)}
            placeholder="e.g. Siftly"
            className="mt-1.5 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2.5 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none"
          />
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
            type="text"
            value={city}
            onChange={(e) => setCity(e.target.value)}
            placeholder="e.g. Patna"
            className="mt-1.5 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2.5 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none"
          />
        </div>
        <div className="flex items-end">
          <button
            type="submit"
            disabled={loading}
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#009F50] px-4 py-2.5 text-sm font-bold text-white hover:bg-emerald-700 disabled:opacity-60"
          >
            {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <MapPin className="h-4 w-4" />}
            <span>{loading ? 'Scanning...' : 'Check Rank'}</span>
          </button>
        </div>
      </form>

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-700">
          {error}
        </div>
      )}

      {result && (
        <div className="space-y-5 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          {!result.isLivePlacesData && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs font-medium text-amber-900">
              Could not match an exact Google Maps listing for &ldquo;{result.biz}&rdquo;{result.city ? ` in ${result.city}` : ''}. Showing an estimated preview — enter your exact Google Business name and city for live Map Pack data.
            </div>
          )}

          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-4">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-full bg-emerald-100 px-3 py-0.5 text-xs font-bold text-emerald-800">
                  Keyword: &ldquo;{result.keyword || keyword}&rdquo;
                </span>
                <span
                  className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                    result.isLivePlacesData
                      ? 'bg-slate-900 text-emerald-300'
                      : 'bg-amber-100 text-amber-800'
                  }`}
                >
                  {result.isLivePlacesData ? 'Live Google Maps' : 'Estimated Preview'}
                </span>
              </div>
              <h2 className="mt-2 text-xl font-extrabold text-slate-900">{result.biz}</h2>
              {result.address ? (
                <p className="mt-1 text-xs text-slate-500">{result.address}</p>
              ) : null}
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
                      View on Google Maps
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  </>
                ) : null}
              </div>
            </div>
            <div className="rounded-xl bg-slate-900 px-4 py-2.5 text-center text-white">
              <div className="text-2xl font-black text-emerald-400">
                {result.rank != null ? `#${result.rank}` : '20+'}
              </div>
              <div className="text-[11px] text-slate-300">Single-Point Map Position</div>
            </div>
          </div>

          <div>
            <h3 className="text-sm font-bold uppercase tracking-wide text-slate-500">
              Top Local Competitors for This Search
            </h3>
            {result.competitors.length === 0 ? (
              <p className="mt-2 text-sm text-slate-500">
                No competing listings found in this search radius. Try a broader category keyword or city.
              </p>
            ) : (
              <div className="mt-3 space-y-2.5">
                {result.competitors.map((comp) => (
                  <div
                    key={`${comp.rank}-${comp.name}`}
                    className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm"
                  >
                    <div className="min-w-0">
                      <span className="mr-2 font-black text-emerald-700">#{comp.rank}</span>
                      <span className="font-bold text-slate-900">{comp.name}</span>
                    </div>
                    <span className="shrink-0 text-xs font-semibold text-slate-600">
                      {comp.rating != null ? `${comp.rating.toFixed(1)}★` : '—'} · {comp.reviewCount} reviews
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {Array.isArray(result.diagnostics) && result.diagnostics.length > 0 && (
            <div className="border-t border-slate-200 pt-4">
              <h3 className="text-sm font-bold uppercase tracking-wide text-slate-500">
                Key Ranking Gaps &amp; Quick Wins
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
                              : 'bg-emerald-100 text-emerald-800'
                        }`}
                      >
                        {item.badge}
                      </span>
                    </div>
                    <p className="mt-1.5 text-xs text-slate-600">{item.text}</p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      <ToolConversionCallout
        title="Need a Full 3×3 or 5×5 Neighborhood Geo-Grid Heatmap?"
        subtitle="BGOS scans up to 25 GPS points across your city (top 60 listings per pin) with zero DataForSEO fees."
      />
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
