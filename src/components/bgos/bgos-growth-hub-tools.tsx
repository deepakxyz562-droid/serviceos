'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  Calendar,
  Check,
  Copy,
  Download,
  ExternalLink,
  MessageCircle,
  Search,
  Sparkles,
  Star,
} from 'lucide-react';
import {
  buildValidatedWhatsAppLink,
  calculateReviewsNeededForTarget,
  type FestivalCalendarEntry,
} from '@/lib/bgos-growth-tools';
import { trackBgosConversionEvent } from './bgos-p0-tools-client';

function GrowthBanner({ title, subtitle }: { title: string; subtitle: string }) {
  return (
    <div className="mt-8 rounded-2xl bg-slate-900 p-6 text-white sm:flex sm:items-center sm:justify-between sm:gap-6">
      <div>
        <div className="text-xs font-bold uppercase tracking-wider text-emerald-400">
          BGOS Growth Hub
        </div>
        <h3 className="mt-1 text-lg font-extrabold">{title}</h3>
        <p className="mt-1 text-sm text-slate-300">{subtitle}</p>
      </div>
      <a
        href="/app?product=bgos&auth=register&utm_source=growth_hub"
        onClick={() => trackBgosConversionEvent({ event: 'cta_click', toolSlug: 'growth-hub-banner' })}
        className="mt-4 inline-flex shrink-0 items-center justify-center rounded-full bg-[#009F50] px-5 py-2.5 text-sm font-bold text-white hover:bg-emerald-600 sm:mt-0"
      >
        Start 7-Day Free Trial →
      </a>
    </div>
  );
}

/**
 * Release 1 Tool 1: Google Rating Calculator ("How many 5-star reviews do you need?")
 */
export function GoogleRatingCalculatorTool() {
  const [businessName, setBusinessName] = useState('Sunrise Cafe');
  const [currentRating, setCurrentRating] = useState('4.1');
  const [currentCount, setCurrentCount] = useState('84');
  const [targetRating, setTargetRating] = useState('4.6');
  const [copied, setCopied] = useState(false);

  const calc = useMemo(
    () =>
      calculateReviewsNeededForTarget({
        currentRating: Number(currentRating),
        currentCount: Number(currentCount),
        targetRating: Number(targetRating),
      }),
    [currentRating, currentCount, targetRating],
  );

  const progressPct = useMemo(() => {
    const cur = Number(currentRating) || 0;
    const tgt = Number(targetRating) || 5;
    if (tgt <= 1) return 100;
    return Math.max(8, Math.min(100, Math.round((cur / tgt) * 100)));
  }, [currentRating, targetRating]);

  async function copyGoalCard() {
    const text = `${businessName ? `${businessName} — ` : ''}${calc.goalSummaryText}\nCalculated free with BGOS: https://bgos.site/tools/google-rating-calculator`;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      trackBgosConversionEvent({ event: 'free_tool_used', toolSlug: 'google-rating-calculator' });
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore
    }
  }

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="space-y-4">
          <div>
            <label htmlFor="rc-biz" className="block text-xs font-bold uppercase tracking-wide text-slate-600">
              Business Name (For Shareable Goal Card)
            </label>
            <input
              id="rc-biz"
              value={businessName}
              onChange={(e) => setBusinessName(e.target.value)}
              placeholder="Your shop or client name"
              className="mt-1 w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900"
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label htmlFor="rc-cur" className="block text-xs font-bold uppercase tracking-wide text-slate-600">
                Current Rating
              </label>
              <input
                id="rc-cur"
                type="number"
                step="0.1"
                min="1"
                max="5"
                value={currentRating}
                onChange={(e) => setCurrentRating(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2.5 text-sm font-bold text-slate-900"
              />
            </div>
            <div>
              <label htmlFor="rc-count" className="block text-xs font-bold uppercase tracking-wide text-slate-600">
                Total Reviews
              </label>
              <input
                id="rc-count"
                type="number"
                min="1"
                value={currentCount}
                onChange={(e) => setCurrentCount(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2.5 text-sm font-bold text-slate-900"
              />
            </div>
            <div>
              <label htmlFor="rc-target" className="block text-xs font-bold uppercase tracking-wide text-slate-600">
                Target Rating
              </label>
              <input
                id="rc-target"
                type="number"
                step="0.1"
                min="1.1"
                max="4.9"
                value={targetRating}
                onChange={(e) => setTargetRating(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2.5 text-sm font-bold text-slate-900"
              />
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            {[
              { label: '4.1 ★ (84) → 4.6 ★', cur: '4.1', cnt: '84', tgt: '4.6' },
              { label: '3.9 ★ (50) → 4.5 ★', cur: '3.9', cnt: '50', tgt: '4.5' },
              { label: '4.4 ★ (120) → 4.8 ★', cur: '4.4', cnt: '120', tgt: '4.8' },
            ].map((preset) => (
              <button
                key={preset.label}
                type="button"
                onClick={() => {
                  setCurrentRating(preset.cur);
                  setCurrentCount(preset.cnt);
                  setTargetRating(preset.tgt);
                  trackBgosConversionEvent({ event: 'free_tool_used', toolSlug: 'google-rating-calculator' });
                }}
                className="rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-xs font-semibold text-slate-700 hover:border-emerald-500 hover:bg-emerald-50"
              >
                {preset.label}
              </button>
            ))}
          </div>

          <p className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs leading-relaxed text-slate-600">
            <strong>Accuracy Note:</strong> This calculator provides a mathematical estimate based on your supplied inputs. Google&apos;s displayed score may differ due to proprietary rounding, review weighting, or filtered reviews.
          </p>
        </div>

        <div className="flex flex-col justify-between rounded-2xl bg-slate-900 p-6 text-white">
          {!calc.valid ? (
            <div className="text-sm font-semibold text-rose-300">{calc.error}</div>
          ) : (
            <>
              <div>
                <div className="flex items-center justify-between gap-2 text-xs font-bold uppercase tracking-wider text-emerald-400">
                  <span>{businessName || 'Your Business'} Review Target</span>
                  <Star className="h-4 w-4 fill-amber-400 text-amber-400" />
                </div>

                {calc.impossibleExactFive ? (
                  <div className="mt-4 rounded-xl bg-amber-500/15 p-4 text-sm text-amber-200">
                    {calc.goalSummaryText}
                  </div>
                ) : calc.alreadyAtOrAbove ? (
                  <div className="mt-4 rounded-xl bg-emerald-500/15 p-4 text-sm text-emerald-200">
                    {calc.goalSummaryText}
                  </div>
                ) : (
                  <div className="mt-4">
                    <div className="text-4xl font-black text-emerald-400 sm:text-5xl">
                      +{calc.fiveStarReviewsNeeded}
                    </div>
                    <div className="mt-1 text-sm font-bold text-slate-200">
                      estimated consecutive 5-star reviews needed
                    </div>
                    <p className="mt-2 text-xs text-slate-400">
                      Brings total reviews from {calc.currentCount} to {calc.projectedTotalReviews} (~{calc.projectedRatingAfterFiveStars}★ projected).
                    </p>
                  </div>
                )}

                <div className="mt-5">
                  <div className="flex justify-between text-xs font-semibold text-slate-300">
                    <span>Current: {calc.currentRating.toFixed(1)}★</span>
                    <span>Goal: {calc.targetRating.toFixed(1)}★</span>
                  </div>
                  <div className="mt-1.5 h-2.5 w-full overflow-hidden rounded-full bg-slate-800">
                    <div
                      className="h-full rounded-full bg-emerald-400 transition-all"
                      style={{ width: `${progressPct}%` }}
                    />
                  </div>
                </div>

                <div className="mt-5 rounded-xl border border-slate-800 bg-slate-950/70 p-3.5 text-xs text-slate-300">
                  <strong>Risk Simulator:</strong> Just one 1-star review today would drop your score to{' '}
                  <span className="font-bold text-rose-300">{calc.ratingAfterOneBadReview}★</span>. Steady positive review velocity keeps a protective buffer.
                </div>
              </div>

              <div className="mt-5 flex flex-wrap items-center gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => void copyGoalCard()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-400"
                >
                  {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  <span>{copied ? 'Goal Card Copied!' : 'Copy Shareable Goal'}</span>
                </button>
                <a
                  href="/tools/qr-standee-maker"
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 px-4 py-2 text-xs font-bold text-slate-200 hover:border-slate-500"
                >
                  <Sparkles className="h-3.5 w-3.5 text-emerald-400" />
                  <span>Print Review Standee →</span>
                </a>
              </div>
            </>
          )}
        </div>
      </div>

      <GrowthBanner
        title="Collect 5-Star Reviews Automatically With Counter QRs & WhatsApp Invites"
        subtitle="Turn walk-in checkouts into steady weekly reviews without manual chasing—plus 12s AI review replies built in."
      />
    </div>
  );
}

/**
 * Release 1 Tool 2: Free WhatsApp Link & Pre-Filled Message QR Generator
 */
export function WhatsAppLinkGeneratorTool() {
  const [countryCode, setCountryCode] = useState('91');
  const [phone, setPhone] = useState('9876543210');
  const [message, setMessage] = useState('Hi! I saw your business on Google and want pricing & availability.');
  const [buttonLabel, setButtonLabel] = useState('Chat on WhatsApp');
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const result = useMemo(
    () => buildValidatedWhatsAppLink({ countryCode, phone, message, buttonLabel }),
    [countryCode, phone, message, buttonLabel],
  );

  useEffect(() => {
    if (!result.valid || !result.waMeUrl) {
      setQrDataUrl('');
      return;
    }
    let active = true;
    import('qrcode')
      .then(({ default: QRCode }) =>
        QRCode.toDataURL(result.waMeUrl, {
          width: 440,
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
  }, [result.valid, result.waMeUrl]);

  async function copyVal(val: string, key: string) {
    try {
      await navigator.clipboard.writeText(val);
      setCopiedKey(key);
      trackBgosConversionEvent({ event: 'free_tool_used', toolSlug: 'whatsapp-link-generator' });
      setTimeout(() => setCopiedKey(null), 1600);
    } catch {
      // ignore
    }
  }

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="space-y-4">
          <div className="grid grid-cols-3 gap-3">
            <div>
              <label htmlFor="wa-cc" className="block text-xs font-bold uppercase tracking-wide text-slate-600">
                Country Code
              </label>
              <input
                id="wa-cc"
                value={countryCode}
                onChange={(e) => setCountryCode(e.target.value)}
                placeholder="91, 61, 1"
                className="mt-1 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2.5 text-sm font-bold text-slate-900"
              />
            </div>
            <div className="col-span-2">
              <label htmlFor="wa-phone" className="block text-xs font-bold uppercase tracking-wide text-slate-600">
                WhatsApp Phone Number
              </label>
              <input
                id="wa-phone"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="9876543210"
                className="mt-1 w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900"
              />
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            {[
              { label: 'India (+91)', cc: '91' },
              { label: 'Australia (+61)', cc: '61' },
              { label: 'USA (+1)', cc: '1' },
              { label: 'UK (+44)', cc: '44' },
            ].map((c) => (
              <button
                key={c.cc}
                type="button"
                onClick={() => setCountryCode(c.cc)}
                className={`rounded-full border px-3 py-1 text-xs font-semibold ${
                  countryCode.replace(/\D+/g, '') === c.cc
                    ? 'border-emerald-600 bg-emerald-50 text-emerald-800'
                    : 'border-slate-200 bg-slate-50 text-slate-600'
                }`}
              >
                {c.label}
              </button>
            ))}
          </div>

          <div>
            <label htmlFor="wa-msg" className="block text-xs font-bold uppercase tracking-wide text-slate-600">
              Pre-Filled Customer Message
            </label>
            <textarea
              id="wa-msg"
              rows={3}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900"
            />
          </div>

          <div>
            <label htmlFor="wa-btn" className="block text-xs font-bold uppercase tracking-wide text-slate-600">
              Website Button Label
            </label>
            <input
              id="wa-btn"
              value={buttonLabel}
              onChange={(e) => setButtonLabel(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2 text-sm text-slate-900"
            />
          </div>

          {!result.valid && (
            <p className="rounded-xl bg-rose-50 px-3.5 py-2 text-xs font-semibold text-rose-700">
              {result.error}
            </p>
          )}
        </div>

        <div className="space-y-4 rounded-2xl border border-slate-200 bg-slate-50 p-5">
          {result.valid ? (
            <>
              <div>
                <div className="text-xs font-bold uppercase tracking-wide text-slate-500">
                  Direct WhatsApp Link
                </div>
                <div className="mt-1.5 flex items-center gap-2 rounded-xl border border-slate-200 bg-white p-2.5">
                  <code className="flex-1 truncate text-xs font-semibold text-slate-800">{result.waMeUrl}</code>
                  <button
                    type="button"
                    onClick={() => void copyVal(result.waMeUrl, 'url')}
                    className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-bold text-white"
                  >
                    {copiedKey === 'url' ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                    <span>{copiedKey === 'url' ? 'Copied' : 'Copy'}</span>
                  </button>
                </div>
              </div>

              <div className="flex flex-col items-center rounded-xl border border-slate-200 bg-white p-4 text-center">
                {qrDataUrl ? (
                  <img
                    src={qrDataUrl}
                    alt="WhatsApp chat QR code"
                    width={168}
                    height={168}
                    className="h-40 w-40 rounded-lg border border-slate-100"
                  />
                ) : null}
                <div className="mt-3 flex flex-wrap justify-center gap-2">
                  {qrDataUrl ? (
                    <a
                      href={qrDataUrl}
                      download={`whatsapp-qr-${result.e164Digits}.png`}
                      onClick={() => trackBgosConversionEvent({ event: 'free_tool_used', toolSlug: 'whatsapp-link-generator' })}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[#009F50] px-4 py-2 text-xs font-bold text-white hover:bg-emerald-700"
                    >
                      <Download className="h-3.5 w-3.5" />
                      <span>Download QR PNG</span>
                    </a>
                  ) : null}
                  <a
                    href={result.waMeUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-slate-800 hover:bg-slate-50"
                  >
                    <MessageCircle className="h-3.5 w-3.5 text-emerald-600" />
                    <span>Test Link</span>
                    <ExternalLink className="h-3 w-3" />
                  </a>
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between text-xs font-bold uppercase tracking-wide text-slate-500">
                  <span>HTML Button Snippet</span>
                  <button
                    type="button"
                    onClick={() => void copyVal(result.widgetHtmlSnippet, 'html')}
                    className="text-emerald-700 hover:underline"
                  >
                    {copiedKey === 'html' ? 'Copied HTML!' : 'Copy HTML'}
                  </button>
                </div>
                <pre className="mt-1.5 overflow-x-auto rounded-xl bg-slate-900 p-3 text-[11px] text-emerald-200">
                  <code>{result.widgetHtmlSnippet}</code>
                </pre>
              </div>
            </>
          ) : (
            <div className="flex h-full items-center justify-center text-sm text-slate-500">
              Enter a valid country code and WhatsApp number to generate your link &amp; QR.
            </div>
          )}
        </div>
      </div>

      <GrowthBanner
        title="Upgrade From Static Links to 24/7 WhatsApp Order & Booking Automation"
        subtitle="Inside BGOS, incoming WhatsApp 'Hi' messages automatically show your live catalog, take orders, and collect 0% fee UPI payments."
      />
    </div>
  );
}

/**
 * Release 1 Tool 3: 365-Day Festival Marketing Calendar (backed by shared/festival-catalog.ts)
 */
export function FestivalCalendarBrowserTool({
  entries,
}: {
  entries: FestivalCalendarEntry[];
}) {
  const [regionFilter, setRegionFilter] = useState<'all' | FestivalCalendarEntry['regionTag']>('all');
  const [industry, setIndustry] = useState('Bakery & Cake Shop');
  const [searchTerm, setSearchTerm] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return entries.filter((item) => {
      if (regionFilter !== 'all' && item.regionTag !== regionFilter) return false;
      if (!q) return true;
      return (
        item.label.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q) ||
        item.monthLabel.toLowerCase().includes(q)
      );
    });
  }, [entries, regionFilter, searchTerm]);

  function buildCampaignCaption(entry: FestivalCalendarEntry): string {
    const trade = industry.trim() || 'our store';
    return `${entry.emoji} Celebrate ${entry.label} with our ${trade} team! Book ahead for festive specials, family gift packs, and priority ${entry.label} slots—message us directly on WhatsApp or visit our bgos.site storefront today.`;
  }

  async function copyCaption(entry: FestivalCalendarEntry) {
    try {
      await navigator.clipboard.writeText(buildCampaignCaption(entry));
      setCopiedId(entry.festivalKey);
      trackBgosConversionEvent({ event: 'free_tool_used', toolSlug: 'festival-marketing-calendar' });
      setTimeout(() => setCopiedId(null), 1600);
    } catch {
      // ignore
    }
  }

  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="grid gap-4 md:grid-cols-3">
          <div>
            <label htmlFor="fc-ind" className="block text-xs font-bold uppercase tracking-wide text-slate-600">
              Your Business / Trade
            </label>
            <input
              id="fc-ind"
              value={industry}
              onChange={(e) => setIndustry(e.target.value)}
              placeholder="e.g. Salon, Bakery, Jewellery, Dental"
              className="mt-1 w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2 text-sm text-slate-900"
            />
          </div>
          <div>
            <label htmlFor="fc-q" className="block text-xs font-bold uppercase tracking-wide text-slate-600">
              Filter by Festival or Month
            </label>
            <div className="relative mt-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                id="fc-q"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Diwali, Holi, October, Eid..."
                className="w-full rounded-xl border border-slate-300 bg-slate-50 py-2 pl-9 pr-3 text-sm text-slate-900"
              />
            </div>
          </div>
          <div>
            <span className="block text-xs font-bold uppercase tracking-wide text-slate-600">
              Region Scope
            </span>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {(['all', 'India & Global', 'India Regional', 'Global Celebration'] as const).map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => setRegionFilter(r)}
                  className={`rounded-full border px-2.5 py-1 text-[11px] font-bold ${
                    regionFilter === r
                      ? 'border-emerald-600 bg-emerald-600 text-white'
                      : 'border-slate-200 bg-slate-50 text-slate-700'
                  }`}
                >
                  {r === 'all' ? 'All' : r}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
        {filtered.map((entry) => {
          const caption = buildCampaignCaption(entry);
          return (
            <article
              key={entry.festivalKey}
              className="flex flex-col justify-between overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"
            >
              <div>
                {entry.previewImageUrl ? (
                  <div className="relative h-36 w-full overflow-hidden bg-slate-900">
                    <img
                      src={entry.previewImageUrl}
                      alt={entry.label}
                      loading="lazy"
                      className="h-full w-full object-cover opacity-90"
                    />
                    <span className="absolute right-3 top-3 rounded-full bg-slate-950/80 px-2.5 py-0.5 text-[11px] font-bold text-emerald-300">
                      {entry.assetCount} curated creatives
                    </span>
                  </div>
                ) : null}
                <div className="p-5">
                  <div className="flex items-center justify-between gap-2 text-xs font-bold text-emerald-700">
                    <span className="inline-flex items-center gap-1">
                      <Calendar className="h-3.5 w-3.5" /> {entry.monthLabel}
                    </span>
                    <span className="text-slate-400">{entry.regionTag}</span>
                  </div>
                  <h2 className="mt-2 text-lg font-extrabold text-slate-900">
                    {entry.emoji} {entry.label}
                  </h2>
                  <p className="mt-1 text-xs text-slate-500">{entry.timingLabel} · {entry.description}</p>
                  <div className="mt-3 rounded-xl bg-slate-50 p-3 text-xs leading-relaxed text-slate-700">
                    {caption}
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 border-t border-slate-100 px-5 py-3">
                <button
                  type="button"
                  onClick={() => void copyCaption(entry)}
                  className="inline-flex items-center gap-1 text-xs font-bold text-emerald-700 hover:underline"
                >
                  {copiedId === entry.festivalKey ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  <span>{copiedId === entry.festivalKey ? 'Copied!' : 'Copy Post Idea'}</span>
                </button>
                <a
                  href="/tools/post-generator"
                  className="text-xs font-semibold text-slate-600 hover:text-slate-900"
                >
                  Customize Offer →
                </a>
              </div>
            </article>
          );
        })}
      </div>

      <GrowthBanner
        title="Schedule All 242+ Curated Festival Creatives Across GBP, Instagram & WhatsApp"
        subtitle="Connect BGOS once to auto-publish branded festive posters with your logo and phone overlay weeks in advance."
      />
    </div>
  );
}
