'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  FileText,
  KeyRound,
  Loader2,
  Printer,
  QrCode,
  Search,
  Star,
} from 'lucide-react';
import type { PublicAuditResponse } from '@/app/api/bgos/public-audit/route';
import {
  generateGbpDescriptionsForBusiness,
  generateLocalKeywordsForTrade,
} from '@/lib/bgos-growth-tools';
import { trackBgosConversionEvent } from './bgos-p0-tools-client';

/**
 * Release 2 Tool 1: Google Business Profile Description Generator (750-char limit)
 */
export function BusinessDescriptionGeneratorTool() {
  const [businessName, setBusinessName] = useState('SmileCraft Dental Clinic');
  const [category, setCategory] = useState('Dental Clinic');
  const [city, setCity] = useState('Pune');
  const [usp, setUsp] = useState('gentle pain-free care, digital X-rays, and late evening slots');
  const [services, setServices] = useState('root canal, dental implants, aligners, and kids dentistry');
  const [copiedIdx, setCopiedIdx] = useState<number | null>(null);

  const variants = useMemo(
    () => generateGbpDescriptionsForBusiness({ businessName, category, city, usp, services }),
    [businessName, category, city, usp, services],
  );

  async function copy(text: string, idx: number) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedIdx(idx);
      trackBgosConversionEvent({ event: 'free_tool_used', toolSlug: 'business-description-generator' });
      setTimeout(() => setCopiedIdx(null), 1600);
    } catch {
      // ignore
    }
  }

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="bd-biz" className="block text-xs font-bold uppercase tracking-wide text-slate-600">
                Business Name
              </label>
              <input
                id="bd-biz"
                value={businessName}
                onChange={(e) => setBusinessName(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2.5 text-sm text-slate-900"
              />
            </div>
            <div>
              <label htmlFor="bd-city" className="block text-xs font-bold uppercase tracking-wide text-slate-600">
                City / Neighborhood
              </label>
              <input
                id="bd-city"
                value={city}
                onChange={(e) => setCity(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2.5 text-sm text-slate-900"
              />
            </div>
          </div>

          <div>
            <label htmlFor="bd-cat" className="block text-xs font-bold uppercase tracking-wide text-slate-600">
              Primary GBP Category
            </label>
            <input
              id="bd-cat"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2.5 text-sm text-slate-900"
            />
          </div>

          <div>
            <label htmlFor="bd-usp" className="block text-xs font-bold uppercase tracking-wide text-slate-600">
              Key Differentiators (USP)
            </label>
            <input
              id="bd-usp"
              value={usp}
              onChange={(e) => setUsp(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2.5 text-sm text-slate-900"
            />
          </div>

          <div>
            <label htmlFor="bd-svc" className="block text-xs font-bold uppercase tracking-wide text-slate-600">
              Core Services / Products
            </label>
            <textarea
              id="bd-svc"
              rows={3}
              value={services}
              onChange={(e) => setServices(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2.5 text-sm text-slate-900"
            />
          </div>
        </div>

        <div className="space-y-3 rounded-2xl border border-slate-200 bg-slate-50 p-4">
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-emerald-700">
              <FileText className="h-4 w-4" /> GBP Ready Descriptions (≤ 750 chars)
            </span>
          </div>

          {variants.map((item, idx) => (
            <div key={item.angle} className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-slate-500">
                  {item.angle} · {item.length}/750 chars
                </span>
                <button
                  type="button"
                  onClick={() => void copy(item.text, idx)}
                  className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-bold text-slate-700 hover:bg-emerald-50"
                >
                  {copiedIdx === idx ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                  <span>{copiedIdx === idx ? 'Copied' : 'Copy'}</span>
                </button>
              </div>
              <p className="mt-2 text-sm leading-relaxed text-slate-700">{item.text}</p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/**
 * Release 2 Tool 2: Local SEO Keyword Generator
 */
export function LocalKeywordGeneratorTool() {
  const [service, setService] = useState('Dentist');
  const [city, setCity] = useState('Mumbai');
  const [extraArea, setExtraArea] = useState('Bandra');
  const [copiedAll, setCopiedAll] = useState(false);

  const groups = useMemo(
    () => generateLocalKeywordsForTrade({ service, city, extraArea }),
    [service, city, extraArea],
  );

  const allKeywords = useMemo(
    () => groups.flatMap((g) => g.keywords),
    [groups],
  );

  async function copyAll() {
    try {
      await navigator.clipboard.writeText(allKeywords.join('\n'));
      setCopiedAll(true);
      trackBgosConversionEvent({ event: 'free_tool_used', toolSlug: 'local-keyword-generator' });
      setTimeout(() => setCopiedAll(false), 1600);
    } catch {
      // ignore
    }
  }

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm space-y-6">
      <div className="grid gap-4 md:grid-cols-3">
        <div>
          <label htmlFor="lk-svc" className="block text-xs font-bold uppercase tracking-wide text-slate-600">
            Service / Business Type
          </label>
          <input
            id="lk-svc"
            value={service}
            onChange={(e) => setService(e.target.value)}
            placeholder="e.g. Plumber, Cake shop, Salon"
            className="mt-1 w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900"
          />
        </div>
        <div>
          <label htmlFor="lk-city" className="block text-xs font-bold uppercase tracking-wide text-slate-600">
            City
          </label>
          <input
            id="lk-city"
            value={city}
            onChange={(e) => setCity(e.target.value)}
            placeholder="e.g. Mumbai, Sydney, Austin"
            className="mt-1 w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900"
          />
        </div>
        <div>
          <label htmlFor="lk-area" className="block text-xs font-bold uppercase tracking-wide text-slate-600">
            Neighborhood / Suburb (Optional)
          </label>
          <input
            id="lk-area"
            value={extraArea}
            onChange={(e) => setExtraArea(e.target.value)}
            placeholder="e.g. Bandra, Surry Hills"
            className="mt-1 w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900"
          />
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-emerald-700">
          <KeyRound className="h-4 w-4" /> {allKeywords.length} High-Intent Local Search Phrases
        </span>
        <button
          type="button"
          onClick={() => void copyAll()}
          className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white hover:bg-slate-800"
        >
          {copiedAll ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
          <span>{copiedAll ? 'Copied All Keywords!' : 'Copy All Keywords'}</span>
        </button>
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        {groups.map((grp) => (
          <div key={grp.group} className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
            <h2 className="text-sm font-extrabold text-slate-900">{grp.group}</h2>
            <ul className="mt-3 space-y-2">
              {grp.keywords.map((kw) => (
                <li
                  key={kw}
                  className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700"
                >
                  {kw}
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * Release 2 Tool 3: Printable Counter Google Review QR Standee Maker
 */
export function PrintableQrStandeeMakerTool() {
  const [businessName, setBusinessName] = useState('Sunrise Bakery & Cafe');
  const [headline, setHeadline] = useState('Loved Your Visit? Leave Us a Quick Google Review!');
  const [subtext, setSubtext] = useState('Open your phone camera, scan below, and tap 5 stars in 10 seconds.');
  const [reviewUrl, setReviewUrl] = useState('https://search.google.com/local/writereview?placeid=ChIJExamplePlaceId');
  const [lookupName, setLookupName] = useState('');
  const [lookupCity, setLookupCity] = useState('');
  const [lookupLoading, setLookupLoading] = useState(false);
  const [theme, setTheme] = useState<'emerald' | 'navy' | 'gold'>('emerald');
  const [qrDataUrl, setQrDataUrl] = useState('');

  useEffect(() => {
    const clean = reviewUrl.trim();
    if (!clean || (!clean.startsWith('https://') && !clean.startsWith('http://'))) {
      setQrDataUrl('');
      return;
    }
    let active = true;
    import('qrcode')
      .then(({ default: QRCode }) =>
        QRCode.toDataURL(clean, {
          width: 520,
          margin: 2,
          color: { dark: '#0f172a', light: '#ffffff' },
        }),
      )
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [reviewUrl]);

  async function findPlaceUrl(e: React.FormEvent) {
    e.preventDefault();
    if (!lookupName.trim()) return;
    setLookupLoading(true);
    try {
      const res = await fetch('/api/bgos/public-audit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          businessName: lookupName.trim(),
          city: lookupCity.trim(),
          mode: 'review_link',
        }),
      });
      if (res.ok) {
        const data = (await res.json()) as PublicAuditResponse;
        if (data.biz) setBusinessName(data.biz);
        if (data.reviewLink) setReviewUrl(data.reviewLink);
        else if (data.placeId) {
          setReviewUrl(`https://search.google.com/local/writereview?placeid=${encodeURIComponent(data.placeId)}`);
        }
        trackBgosConversionEvent({ event: 'free_tool_used', toolSlug: 'qr-standee-maker' });
      }
    } finally {
      setLookupLoading(false);
    }
  }

  const headerBg =
    theme === 'navy' ? 'bg-slate-900' : theme === 'gold' ? 'bg-amber-600' : 'bg-[#009F50]';

  return (
    <div className="space-y-6">
      <form onSubmit={findPlaceUrl} className="rounded-2xl border border-slate-200 bg-slate-50 p-4 print:hidden">
        <div className="text-xs font-bold uppercase tracking-wide text-slate-600">
          Optional: Auto-Fill Review Link From Google Maps
        </div>
        <div className="mt-2 grid gap-2.5 sm:grid-cols-3">
          <input
            value={lookupName}
            onChange={(e) => setLookupName(e.target.value)}
            placeholder="Search your business name..."
            className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
          />
          <input
            value={lookupCity}
            onChange={(e) => setLookupCity(e.target.value)}
            placeholder="City (e.g. Pune, Sydney)"
            className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
          />
          <button
            type="submit"
            disabled={lookupLoading}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-2 text-sm font-bold text-white hover:bg-slate-800 disabled:opacity-60"
          >
            {lookupLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
            <span>Fetch Google Review Link</span>
          </button>
        </div>
      </form>

      <div className="grid gap-6 lg:grid-cols-2">
        <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm print:hidden">
          <div>
            <label htmlFor="qs-biz" className="block text-xs font-bold uppercase tracking-wide text-slate-600">
              Shop / Clinic / Restaurant Name
            </label>
            <input
              id="qs-biz"
              value={businessName}
              onChange={(e) => setBusinessName(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2 text-sm font-bold text-slate-900"
            />
          </div>

          <div>
            <label htmlFor="qs-url" className="block text-xs font-bold uppercase tracking-wide text-slate-600">
              Destination URL (Google Review or bgos.site Check-In Link)
            </label>
            <input
              id="qs-url"
              value={reviewUrl}
              onChange={(e) => setReviewUrl(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2 text-xs text-slate-900"
            />
          </div>

          <div>
            <label htmlFor="qs-head" className="block text-xs font-bold uppercase tracking-wide text-slate-600">
              Counter Standee Headline
            </label>
            <input
              id="qs-head"
              value={headline}
              onChange={(e) => setHeadline(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2 text-sm text-slate-900"
            />
          </div>

          <div>
            <label htmlFor="qs-sub" className="block text-xs font-bold uppercase tracking-wide text-slate-600">
              Instruction Line
            </label>
            <input
              id="qs-sub"
              value={subtext}
              onChange={(e) => setSubtext(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2 text-sm text-slate-900"
            />
          </div>

          <div>
            <span className="block text-xs font-bold uppercase tracking-wide text-slate-600">Standee Accent Color</span>
            <div className="mt-1.5 flex gap-2">
              {(['emerald', 'navy', 'gold'] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setTheme(t)}
                  className={`rounded-full border px-3.5 py-1.5 text-xs font-bold capitalize ${
                    theme === t
                      ? 'border-emerald-600 bg-emerald-50 text-emerald-800'
                      : 'border-slate-200 bg-slate-50 text-slate-700'
                  }`}
                >
                  {t}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap gap-2.5 pt-2">
            <button
              type="button"
              onClick={() => {
                trackBgosConversionEvent({ event: 'free_tool_used', toolSlug: 'qr-standee-maker' });
                window.print();
              }}
              className="inline-flex items-center gap-2 rounded-xl bg-[#009F50] px-5 py-2.5 text-sm font-bold text-white hover:bg-emerald-700"
            >
              <Printer className="h-4 w-4" />
              <span>Print A5 Standee / Save PDF</span>
            </button>
            {qrDataUrl ? (
              <a
                href={qrDataUrl}
                download={`review-qr-${businessName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.png`}
                className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-bold text-slate-800 hover:bg-slate-50"
              >
                <Download className="h-4 w-4" />
                <span>Download QR PNG</span>
              </a>
            ) : null}
          </div>
        </div>

        {/* Live Printable Standee Preview */}
        <div className="flex items-center justify-center rounded-2xl border border-slate-200 bg-slate-100 p-6 print:border-none print:bg-white print:p-0">
          <div className="w-full max-w-[360px] overflow-hidden rounded-3xl border border-slate-200 bg-white text-center shadow-lg print:shadow-none">
            <div className={`${headerBg} px-6 py-5 text-white`}>
              <div className="text-xs font-bold uppercase tracking-widest opacity-90">Google Reviews</div>
              <div className="mt-1 text-xl font-black tracking-tight">{businessName}</div>
              <div className="mt-2 flex justify-center gap-1">
                {[1, 2, 3, 4, 5].map((s) => (
                  <Star key={s} className="h-4 w-4 fill-amber-300 text-amber-300" />
                ))}
              </div>
            </div>

            <div className="px-6 py-6">
              <h2 className="text-base font-extrabold leading-snug text-slate-900">{headline}</h2>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-500">{subtext}</p>

              <div className="mx-auto mt-5 flex h-48 w-48 items-center justify-center rounded-2xl border-2 border-slate-200 bg-white p-2">
                {qrDataUrl ? (
                  <img src={qrDataUrl} alt="Printable Google Review QR Standee" className="h-full w-full" />
                ) : (
                  <QrCode className="h-12 w-12 text-slate-300" />
                )}
              </div>

              <div className="mt-5 border-t border-slate-100 pt-3 text-[11px] font-semibold text-slate-400">
                Scan with Phone Camera · Powered by BGOS
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
