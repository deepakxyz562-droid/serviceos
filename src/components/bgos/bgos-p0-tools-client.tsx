'use client';

import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Copy,
  Check,
  Globe,
  Loader2,
  Megaphone,
  Smile,
  Sparkles,
} from 'lucide-react';

export function trackBgosConversionEvent(params: {
  event: 'free_tool_used' | 'cta_click' | 'seo_page_view';
  toolSlug?: string;
  path?: string;
}) {
  try {
    const sp = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
    void fetch('/api/bgos/public-track', {
      method: 'POST',
      keepalive: true,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        event: params.event,
        toolSlug: params.toolSlug,
        path: params.path || (typeof window !== 'undefined' ? window.location.pathname : '/'),
        ref: sp?.get('ref') || undefined,
      }),
    });
  } catch {
    // telemetry is strictly non-blocking
  }
}

export function WebsiteSeoCheckerTool() {
  const [url, setUrl] = useState('https://bgos.site');
  const [businessName, setBusinessName] = useState('');
  const [city, setCity] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [report, setReport] = useState<{
    url: string;
    score: number;
    wordCount: number;
    checks: Array<{ id: string; label: string; passed: boolean; detail: string; fix: string }>;
    coreWebVitals?: { performanceScore?: number | null; lcpMs?: number | null; cls?: number | null } | null;
  } | null>(null);

  async function handleScan(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    trackBgosConversionEvent({ event: 'free_tool_used', toolSlug: 'seo-checker' });
    try {
      const res = await fetch('/api/bgos/public-website-seo', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url, businessName, city }),
      });
      const data = (await res.json()) as {
        error?: string;
        url?: string;
        score?: number;
        wordCount?: number;
        checks?: Array<{ id: string; label: string; passed: boolean; detail: string; fix: string }>;
        coreWebVitals?: { performanceScore?: number | null; lcpMs?: number | null; cls?: number | null } | null;
      };
      if (!res.ok) throw new Error(data.error || 'Could not scan website.');
      setReport({
        url: data.url || url,
        score: data.score ?? 0,
        wordCount: data.wordCount ?? 0,
        checks: data.checks || [],
        coreWebVitals: data.coreWebVitals,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to scan URL.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
      <form onSubmit={handleScan} className="grid gap-3 md:grid-cols-4">
        <div className="md:col-span-2">
          <label htmlFor="seo-url" className="block text-xs font-bold uppercase tracking-wide text-slate-600">
            Website URL
          </label>
          <input
            id="seo-url"
            required
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="https://yourbusiness.com"
            className="mt-1 w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900"
          />
        </div>
        <div>
          <label htmlFor="seo-biz" className="block text-xs font-bold uppercase tracking-wide text-slate-600">
            Business Name (Optional)
          </label>
          <input
            id="seo-biz"
            value={businessName}
            onChange={(e) => setBusinessName(e.target.value)}
            placeholder="For NAP check"
            className="mt-1 w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900"
          />
        </div>
        <div className="flex items-end">
          <button
            type="submit"
            disabled={loading}
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#009F50] px-4 py-2.5 text-sm font-bold text-white hover:bg-emerald-700 disabled:opacity-60"
          >
            {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Globe className="h-4 w-4" />}
            <span>{loading ? 'Auditing...' : 'Run SEO Audit'}</span>
          </button>
        </div>
      </form>

      {error && (
        <p className="mt-4 rounded-xl bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-700">{error}</p>
      )}

      {report && (
        <div className="mt-6 space-y-5">
          <div className="grid gap-4 rounded-2xl bg-slate-900 p-5 text-white sm:grid-cols-3">
            <div>
              <div className="text-xs font-bold uppercase tracking-wider text-slate-400">
                Technical SEO Score
              </div>
              <div className="mt-1 text-3xl font-black text-emerald-400">{report.score}/100</div>
            </div>
            <div>
              <div className="text-xs font-bold uppercase tracking-wider text-slate-400">
                Visible Page Words
              </div>
              <div className="mt-1 text-2xl font-extrabold">{report.wordCount} words</div>
            </div>
            <div>
              <div className="text-xs font-bold uppercase tracking-wider text-slate-400">
                PageSpeed Performance
              </div>
              <div className="mt-1 text-2xl font-extrabold">
                {typeof report.coreWebVitals?.performanceScore === 'number'
                  ? `${report.coreWebVitals.performanceScore}/100`
                  : 'Checked On-Page'}
              </div>
            </div>
          </div>

          <div className="space-y-2.5">
            {report.checks.map((c) => (
              <div
                key={c.id}
                className={`rounded-xl border p-4 ${
                  c.passed ? 'border-emerald-200 bg-emerald-50/40' : 'border-amber-200 bg-amber-50/50'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-2.5">
                    {c.passed ? (
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                    ) : (
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                    )}
                    <div>
                      <div className="text-sm font-bold text-slate-900">{c.label}</div>
                      <div className="mt-0.5 text-xs text-slate-600">{c.detail}</div>
                      {!c.passed && (
                        <div className="mt-1.5 text-xs font-semibold text-amber-900">Fix: {c.fix}</div>
                      )}
                    </div>
                  </div>
                  <span
                    className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                      c.passed ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'
                    }`}
                  >
                    {c.passed ? 'Passed' : 'Improve'}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export function GbpPostGeneratorTool() {
  const [businessName, setBusinessName] = useState('Glow Studio Salon');
  const [category, setCategory] = useState('Beauty Salon');
  const [city, setCity] = useState('Delhi');
  const [offer, setOffer] = useState('20% off Keratin & Bridal Prep Packages This Weekend');
  const [postType, setPostType] = useState<'whats_new' | 'offer' | 'event'>('offer');
  const [loading, setLoading] = useState(false);
  const [copiedIdx, setCopiedIdx] = useState<number | null>(null);
  const [posts, setPosts] = useState<
    Array<{ format: string; ctaType: string; body: string; imagePrompt: string }>
  >([
    {
      format: 'Weekend Special Offer',
      ctaType: 'BOOK',
      body: '20% off Keratin & Bridal Prep Packages This Weekend at Glow Studio Salon in Delhi! Looking for trusted beauty salon specialists with transparent pricing and easy WhatsApp booking? Reserve your slot today.',
      imagePrompt: 'Warm editorial studio photo of luxury hair salon styling and keratin care, bright clean counter.',
    },
  ]);

  async function handleGenerate(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    trackBgosConversionEvent({ event: 'free_tool_used', toolSlug: 'post-generator' });
    try {
      const res = await fetch('/api/bgos/public-gbp-post', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ businessName, category, city, offer, postType }),
      });
      if (res.ok) {
        const data = (await res.json()) as {
          posts?: Array<{ format: string; ctaType: string; body: string; imagePrompt: string }>;
        };
        if (data.posts?.length) setPosts(data.posts);
      }
    } finally {
      setLoading(false);
    }
  }

  async function copy(text: string, idx: number) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedIdx(idx);
      setTimeout(() => setCopiedIdx(null), 1600);
    } catch {
      // ignore
    }
  }

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
      <form onSubmit={handleGenerate} className="grid gap-4 lg:grid-cols-2">
        <div className="space-y-3.5">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="gp-biz" className="block text-xs font-bold uppercase tracking-wide text-slate-600">
                Business Name
              </label>
              <input
                id="gp-biz"
                value={businessName}
                onChange={(e) => setBusinessName(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900"
              />
            </div>
            <div>
              <label htmlFor="gp-city" className="block text-xs font-bold uppercase tracking-wide text-slate-600">
                City
              </label>
              <input
                id="gp-city"
                value={city}
                onChange={(e) => setCity(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900"
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="gp-cat" className="block text-xs font-bold uppercase tracking-wide text-slate-600">
                Business Category
              </label>
              <input
                id="gp-cat"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900"
              />
            </div>
            <div>
              <label htmlFor="gp-type" className="block text-xs font-bold uppercase tracking-wide text-slate-600">
                GBP Post Format
              </label>
              <select
                id="gp-type"
                value={postType}
                onChange={(e) => setPostType(e.target.value as typeof postType)}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900"
              >
                <option value="offer">Special Offer / Promo</option>
                <option value="whats_new">What&apos;s New / Showcase</option>
                <option value="event">Weekend / Seasonal Event</option>
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="gp-offer" className="block text-xs font-bold uppercase tracking-wide text-slate-600">
              Key Highlight / Offer / Service
            </label>
            <input
              id="gp-offer"
              value={offer}
              onChange={(e) => setOffer(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900"
            />
          </div>

          <button
            type="submit"
            disabled={loading}
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#009F50] px-5 py-3 text-sm font-bold text-white hover:bg-emerald-700 disabled:opacity-60"
          >
            {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Megaphone className="h-4 w-4" />}
            <span>{loading ? 'Generating 3 GBP Posts...' : 'Generate 3 GBP & Social Posts'}</span>
          </button>
        </div>

        <div className="space-y-3 rounded-2xl border border-slate-200 bg-slate-50 p-4">
          {posts.map((post, idx) => (
            <div key={idx} className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="flex items-center justify-between gap-2">
                <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-bold text-emerald-800">
                  {post.format} · CTA: {post.ctaType}
                </span>
                <button
                  type="button"
                  onClick={() => void copy(post.body, idx)}
                  className="inline-flex items-center gap-1 rounded bg-slate-100 px-2.5 py-1 text-xs font-bold text-slate-700 hover:bg-emerald-50"
                >
                  {copiedIdx === idx ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                  <span>{copiedIdx === idx ? 'Copied' : 'Copy Post'}</span>
                </button>
              </div>
              <p className="mt-2 text-sm leading-relaxed text-slate-700">{post.body}</p>
              <p className="mt-2 text-[11px] text-slate-500">
                <strong>Suggested Photo Idea:</strong> {post.imagePrompt}
              </p>
            </div>
          ))}
        </div>
      </form>
    </div>
  );
}

const POS_WORDS = ['great', 'amazing', 'fast', 'clean', 'friendly', 'best', 'fresh', 'polite', 'hygienic', 'helpful', 'painless', 'recommend', 'love', 'awesome', 'excellent', 'worth'];
const NEG_WORDS = ['late', 'delay', 'rude', 'slow', 'dirty', 'expensive', 'overcharged', 'cold', 'bad', 'worst', 'wait', 'waited', 'poor', 'broken', 'cancel', 'ignored'];

export function ReviewSentimentAnalyzerTool() {
  const [rawReviews, setRawReviews] = useState(
    [
      'Amazing butter chicken and super friendly staff, loved the fast service!',
      'Food was fresh and worth every rupee, clean dining area.',
      'Delivery arrived 35 minutes late on Sunday night and soup was cold.',
      'Great ambiance, though weekend waiting time was a bit slow.',
    ].join('\n'),
  );

  const analysis = useMemo(() => {
    const lines = rawReviews
      .split(/\n+/)
      .map((l) => l.trim())
      .filter((l) => l.length > 4);

    let positive = 0;
    let neutral = 0;
    let negative = 0;
    const praiseThemes = new Map<string, number>();
    const riskThemes = new Map<string, number>();

    for (const line of lines) {
      const lower = line.toLowerCase();
      let posHits = 0;
      let negHits = 0;
      for (const w of POS_WORDS) {
        if (lower.includes(w)) {
          posHits += 1;
          praiseThemes.set(w, (praiseThemes.get(w) || 0) + 1);
        }
      }
      for (const w of NEG_WORDS) {
        if (lower.includes(w)) {
          negHits += 1;
          riskThemes.set(w, (riskThemes.get(w) || 0) + 1);
        }
      }
      if (posHits > negHits) positive += 1;
      else if (negHits > posHits) negative += 1;
      else neutral += 1;
    }

    const total = Math.max(lines.length, 1);
    const sentimentScore = Math.round(((positive * 100 + neutral * 55) / total));

    return {
      total: lines.length,
      positive,
      neutral,
      negative,
      sentimentScore,
      topPraise: [...praiseThemes.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([w]) => w),
      topRisks: [...riskThemes.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([w]) => w),
    };
  }, [rawReviews]);

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
      <div className="grid gap-6 lg:grid-cols-2">
        <div>
          <label htmlFor="rsa-input" className="block text-xs font-bold uppercase tracking-wide text-slate-600">
            Paste Recent Customer Reviews (1 per line)
          </label>
          <textarea
            id="rsa-input"
            rows={8}
            value={rawReviews}
            onChange={(e) => setRawReviews(e.target.value)}
            onBlur={() => trackBgosConversionEvent({ event: 'free_tool_used', toolSlug: 'review-sentiment-analyzer' })}
            className="mt-1.5 w-full rounded-xl border border-slate-300 bg-slate-50 p-3.5 text-sm text-slate-900"
          />
          <p className="mt-2 text-xs text-slate-500">
            Runs 100% locally in your browser with zero customer PII stored.
          </p>
        </div>

        <div className="space-y-4 rounded-2xl border border-slate-200 bg-slate-50 p-5">
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-emerald-700">
              <Smile className="h-4 w-4" /> Reputation Scorecard ({analysis.total} Reviews)
            </span>
            <span className="rounded-full bg-slate-900 px-3 py-1 text-xs font-extrabold text-emerald-400">
              Health: {analysis.sentimentScore}%
            </span>
          </div>

          <div className="grid grid-cols-3 gap-2.5 text-center">
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3">
              <div className="text-xl font-black text-emerald-700">{analysis.positive}</div>
              <div className="text-[11px] font-bold text-emerald-800">Positive</div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-3">
              <div className="text-xl font-black text-slate-700">{analysis.neutral}</div>
              <div className="text-[11px] font-bold text-slate-600">Mixed</div>
            </div>
            <div className="rounded-xl border border-rose-200 bg-rose-50 p-3">
              <div className="text-xl font-black text-rose-700">{analysis.negative}</div>
              <div className="text-[11px] font-bold text-rose-800">Needs Recovery</div>
            </div>
          </div>

          <div>
            <div className="text-xs font-bold uppercase tracking-wide text-slate-700">Top Praise Signals</div>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {(analysis.topPraise.length ? analysis.topPraise : ['none detected']).map((w) => (
                <span key={w} className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-semibold text-emerald-800">
                  {w}
                </span>
              ))}
            </div>
          </div>

          <div>
            <div className="text-xs font-bold uppercase tracking-wide text-slate-700">Top Friction Signals to Fix</div>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {(analysis.topRisks.length ? analysis.topRisks : ['zero risk words found']).map((w) => (
                <span key={w} className="rounded-full bg-rose-100 px-2.5 py-0.5 text-xs font-semibold text-rose-800">
                  {w}
                </span>
              ))}
            </div>
          </div>

          <a
            href="/tools/review-reply-generator"
            className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-700 hover:underline"
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span>Draft Owner Replies for These Reviews →</span>
          </a>
        </div>
      </div>
    </div>
  );
}
