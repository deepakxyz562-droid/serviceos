'use client';

import React, { useMemo, useState } from 'react';
import {
  Check,
  Code2,
  Copy,
  Layers,
  Loader2,
  MessageSquareHeart,
  Search,
  Sparkles,
  Star,
} from 'lucide-react';
import type { PublicAuditResponse } from '@/app/api/bgos/public-audit/route';
import {
  UNIVERSAL_VERTICALS,
  normalizeCategoryContext,
} from '@/lib/designs/category-taxonomy';
import { buildBgosPlayStoreTrialUrl } from '@/lib/bgos-landing-locale';

function GrowthToolCta({ title, subtitle }: { title: string; subtitle: string }) {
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
          href="/app?product=bgos&auth=register&utm_source=free_tools"
          className="inline-flex items-center justify-center rounded-full bg-[#009F50] px-5 py-2.5 text-sm font-bold text-white hover:bg-emerald-600"
        >
          Start 7-Day Free Trial →
        </a>
        <a
          href={buildBgosPlayStoreTrialUrl({ plan: 'growth', source: 'growth_tools_cta' })}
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

const REVIEW_PRESETS = [
  {
    label: '5★ Happy Diner',
    rating: 5,
    businessName: 'Tandoor House',
    category: 'North Indian Restaurant',
    city: 'Patna',
    reviewText: 'Amazing butter chicken and quick table service! The garlic naan was super fresh.',
  },
  {
    label: '5★ Clinic Patient',
    rating: 5,
    businessName: 'SmileCraft Dental',
    category: 'Dental Clinic',
    city: 'Pune',
    reviewText: 'Painless root canal treatment and very hygienic clinic. Dr. Sharma explained every step clearly.',
  },
  {
    label: '2★ Delayed Delivery',
    rating: 2,
    businessName: 'Metro Bakehouse',
    category: 'Bakery & Cake Shop',
    city: 'Bengaluru',
    reviewText: 'Cake tasted good, but delivery arrived 40 minutes late for our birthday party.',
  },
] as const;

export function ReviewReplyGeneratorTool() {
  const [businessName, setBusinessName] = useState('SmileCraft Dental');
  const [category, setCategory] = useState('Dental Clinic');
  const [city, setCity] = useState('Pune');
  const [rating, setRating] = useState(5);
  const [tone, setTone] = useState<'professional' | 'hinglish' | 'recovery' | 'concise'>('professional');
  const [reviewText, setReviewText] = useState(
    'Painless root canal treatment and very hygienic clinic. Dr. Sharma explained every step clearly.',
  );
  const [loading, setLoading] = useState(false);
  const [replies, setReplies] = useState<string[]>([
    "Thank you so much for your 5-star review of SmileCraft Dental in Pune! We're thrilled you had a comfortable, painless root canal experience and truly appreciate your trust in our dental clinic.",
  ]);
  const [copiedIdx, setCopiedIdx] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function handleGenerate(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/bgos/public-review-reply', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          businessName,
          category,
          city,
          rating,
          tone,
          reviewText,
        }),
      });
      const data = (await res.json()) as { replies?: string[]; error?: string };
      if (!res.ok) throw new Error(data.error || 'Could not generate replies right now.');
      setReplies(data.replies || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to generate replies.');
    } finally {
      setLoading(false);
    }
  }

  async function copyReply(text: string, idx: number) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedIdx(idx);
      setTimeout(() => setCopiedIdx(null), 1800);
    } catch {
      // ignore clipboard error
    }
  }

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 pb-4">
        <span className="text-xs font-bold uppercase tracking-wide text-slate-500">
          Try a sample review:
        </span>
        {REVIEW_PRESETS.map((preset) => (
          <button
            key={preset.label}
            type="button"
            onClick={() => {
              setRating(preset.rating);
              setBusinessName(preset.businessName);
              setCategory(preset.category);
              setCity(preset.city);
              setReviewText(preset.reviewText);
              setTone(preset.rating <= 3 ? 'recovery' : 'professional');
            }}
            className="rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-xs font-semibold text-slate-700 hover:border-emerald-400 hover:bg-emerald-50"
          >
            {preset.label}
          </button>
        ))}
      </div>

      <form onSubmit={handleGenerate} className="mt-5 grid gap-5 lg:grid-cols-2">
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="rr-biz" className="block text-xs font-bold uppercase tracking-wide text-slate-600">
                Business Name
              </label>
              <input
                id="rr-biz"
                value={businessName}
                onChange={(e) => setBusinessName(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900"
              />
            </div>
            <div>
              <label htmlFor="rr-city" className="block text-xs font-bold uppercase tracking-wide text-slate-600">
                City / Neighborhood
              </label>
              <input
                id="rr-city"
                value={city}
                onChange={(e) => setCity(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900"
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="rr-cat" className="block text-xs font-bold uppercase tracking-wide text-slate-600">
                Service / GBP Category
              </label>
              <input
                id="rr-cat"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900"
              />
            </div>
            <div>
              <label htmlFor="rr-tone" className="block text-xs font-bold uppercase tracking-wide text-slate-600">
                Reply Tone
              </label>
              <select
                id="rr-tone"
                value={tone}
                onChange={(e) => setTone(e.target.value as typeof tone)}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900"
              >
                <option value="professional">Warm &amp; SEO Friendly</option>
                <option value="hinglish">Hinglish Friendly</option>
                <option value="concise">Short &amp; Crisp</option>
                <option value="recovery">Calm Low-Star Recovery</option>
              </select>
            </div>
          </div>

          <div>
            <span className="block text-xs font-bold uppercase tracking-wide text-slate-600">
              Star Rating
            </span>
            <div className="mt-1.5 flex gap-2">
              {[5, 4, 3, 2, 1].map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => {
                    setRating(n);
                    if (n <= 3) setTone('recovery');
                  }}
                  className={`inline-flex items-center gap-1 rounded-xl border px-3 py-1.5 text-xs font-bold ${
                    rating === n
                      ? 'border-emerald-600 bg-emerald-50 text-emerald-800'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  <span>{n}</span>
                  <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />
                </button>
              ))}
            </div>
          </div>

          <div>
            <label htmlFor="rr-text" className="block text-xs font-bold uppercase tracking-wide text-slate-600">
              Customer Review Text
            </label>
            <textarea
              id="rr-text"
              rows={4}
              value={reviewText}
              onChange={(e) => setReviewText(e.target.value)}
              placeholder="Paste the Google review you received..."
              className="mt-1 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2.5 text-sm text-slate-900"
            />
          </div>

          {error && (
            <p className="rounded-xl bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={loading}
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#009F50] px-5 py-3 text-sm font-bold text-white shadow-sm hover:bg-emerald-700 disabled:opacity-60"
          >
            {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
            <span>{loading ? 'Writing 3 Natural Replies...' : 'Generate 3 AI Review Replies'}</span>
          </button>
        </div>

        <div className="space-y-3 rounded-2xl border border-slate-200 bg-slate-50 p-4">
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-emerald-700">
              <MessageSquareHeart className="h-4 w-4" /> Generated Owner Replies
            </span>
            <span className="text-xs text-slate-500">{replies.length} options</span>
          </div>

          {replies.map((reply, idx) => (
            <div key={idx} className="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold uppercase tracking-wide text-slate-400">
                  Option {idx + 1}
                </span>
                <button
                  type="button"
                  onClick={() => void copyReply(reply, idx)}
                  className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-bold text-slate-700 hover:bg-emerald-50 hover:text-emerald-700"
                >
                  {copiedIdx === idx ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                  <span>{copiedIdx === idx ? 'Copied' : 'Copy'}</span>
                </button>
              </div>
              <p className="mt-2 text-sm leading-relaxed text-slate-700">{reply}</p>
            </div>
          ))}
        </div>
      </form>

      <GrowthToolCta
        title="Automate Review Replies in 12 Seconds"
        subtitle="Connect Google Business Profile once—BGOS replies to 4–5 star reviews automatically and alerts you privately for low ratings."
      />
    </div>
  );
}

const SECONDARY_CATEGORY_GUIDE: Record<string, string[]> = {
  building_materials_hardware: [
    'Hardware store',
    'Plywood supplier',
    'Lumber store',
    'Paint store',
    'Building materials supplier',
  ],
  food_sweets_confectionery: [
    'Restaurant',
    'Bakery',
    'Indian sweets shop',
    'Cake shop',
    'Takeout restaurant',
  ],
  beauty_personal_care: [
    'Beauty salon',
    'Hair salon',
    'Make-up artist',
    'Facial spa',
    'Nail salon',
  ],
  health_medical_wellness: [
    'Medical clinic',
    'Dental clinic',
    'Diagnostic center',
    'Physiotherapy center',
    'Pharmacy',
  ],
  it_software_digital: [
    'Software company',
    'Digital marketing agency',
    'Website designer',
    'Computer support and services',
    'IT consultant',
  ],
};

export function GbpCategoryFinderTool() {
  const [query, setQuery] = useState('Dental Clinic');
  const [city, setCity] = useState('Pune');
  const [competitorQuery, setCompetitorQuery] = useState('');
  const [auditLoading, setAuditLoading] = useState(false);
  const [competitorAudit, setCompetitorAudit] = useState<PublicAuditResponse | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const analysis = useMemo(() => {
    const clean = query.trim() || 'Local Business';
    const ctx = normalizeCategoryContext(clean);
    const vertical = UNIVERSAL_VERTICALS[ctx.verticalKey];
    const extraCats =
      SECONDARY_CATEGORY_GUIDE[ctx.verticalKey] || [
        `${ctx.detectedSubject} service`,
        `Local ${ctx.detectedSubject.toLowerCase()} supplier`,
        vertical?.label || 'Local business center',
      ];
    const primary = clean.charAt(0).toUpperCase() + clean.slice(1);
    const citySuffix = city.trim() ? ` in ${city.trim()}` : ' near me';
    const keywords = [
      `best ${clean.toLowerCase()}${citySuffix}`,
      `top rated ${clean.toLowerCase()}${citySuffix}`,
      `${clean.toLowerCase()} price & booking`,
      `verified ${clean.toLowerCase()} reviews`,
      ...ctx.searchKeywords.slice(0, 2),
    ];
    const serviceDescription = `${primary}${city.trim() ? ` in ${city.trim()}` : ''}: ${
      vertical?.defaultOfferCopy.subtitle ||
      'Trusted local service with transparent pricing, fast WhatsApp booking, and verified customer reviews.'
    }`.slice(0, 240);

    return {
      primary,
      verticalLabel: ctx.verticalLabel,
      secondary: extraCats.filter((c) => c.toLowerCase() !== primary.toLowerCase()).slice(0, 5),
      keywords,
      serviceDescription,
      verticalExamples: vertical?.keywords.slice(0, 8) || [],
    };
  }, [query, city]);

  async function inspectCompetitor(e: React.FormEvent) {
    e.preventDefault();
    if (!competitorQuery.trim()) return;
    setAuditLoading(true);
    try {
      const res = await fetch('/api/bgos/public-audit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          businessName: competitorQuery.trim(),
          city: city.trim() || 'India',
        }),
      });
      if (res.ok) {
        const data = (await res.json()) as PublicAuditResponse;
        setCompetitorAudit(data);
        if (data.category) setQuery(data.category);
      }
    } finally {
      setAuditLoading(false);
    }
  }

  async function copyText(val: string, key: string) {
    try {
      await navigator.clipboard.writeText(val);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1600);
    } catch {
      // ignore
    }
  }

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
      <div className="grid gap-4 md:grid-cols-3">
        <div className="md:col-span-2">
          <label htmlFor="cf-query" className="block text-xs font-bold uppercase tracking-wide text-slate-600">
            Enter Any Trade, Service or Category (Supports All 4,000+ GBP Categories)
          </label>
          <input
            id="cf-query"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="e.g. Plywood dealer, Coaching institute, Cake shop, AC repair..."
            className="mt-1.5 w-full rounded-xl border border-slate-300 bg-slate-50 px-4 py-2.5 text-sm text-slate-900"
          />
        </div>
        <div>
          <label htmlFor="cf-city" className="block text-xs font-bold uppercase tracking-wide text-slate-600">
            Target City
          </label>
          <input
            id="cf-city"
            value={city}
            onChange={(e) => setCity(e.target.value)}
            placeholder="e.g. Pune, Patna, Austin"
            className="mt-1.5 w-full rounded-xl border border-slate-300 bg-slate-50 px-4 py-2.5 text-sm text-slate-900"
          />
        </div>
      </div>

      <div className="mt-3 flex flex-wrap gap-2">
        {['Dental Clinic', 'Plywood & Hardware', 'Cake & Bakery Shop', 'Coaching Center', 'Beauty Salon', 'Solar Installer'].map(
          (sample) => (
            <button
              key={sample}
              type="button"
              onClick={() => setQuery(sample)}
              className="rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-xs font-semibold text-slate-700 hover:border-emerald-400 hover:bg-emerald-50"
            >
              {sample}
            </button>
          ),
        )}
      </div>

      <div className="mt-6 grid gap-5 lg:grid-cols-2">
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50/60 p-5">
          <div className="text-xs font-bold uppercase tracking-wider text-emerald-800">
            Recommended Primary &amp; Secondary Categories
          </div>
          <div className="mt-3 rounded-xl border border-emerald-200 bg-white p-4">
            <div className="text-[11px] font-bold uppercase text-slate-400">Primary GBP Category</div>
            <div className="mt-1 flex items-center justify-between gap-2">
              <span className="text-lg font-extrabold text-slate-900">{analysis.primary}</span>
              <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-bold text-emerald-800">
                {analysis.verticalLabel}
              </span>
            </div>
          </div>

          <div className="mt-4">
            <div className="text-xs font-bold uppercase tracking-wide text-slate-700">
              Suggested Secondary Categories
            </div>
            <div className="mt-2 flex flex-wrap gap-2">
              {analysis.secondary.map((sec) => (
                <button
                  key={sec}
                  type="button"
                  onClick={() => void copyText(sec, sec)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:border-emerald-500"
                >
                  <Layers className="h-3.5 w-3.5 text-emerald-600" />
                  <span>{sec}</span>
                  {copiedKey === sec ? <Check className="h-3 w-3 text-emerald-600" /> : null}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="space-y-4 rounded-2xl border border-slate-200 bg-slate-50 p-5">
          <div>
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wide text-slate-700">
                Ready-to-Paste GBP Description ({analysis.serviceDescription.length} chars)
              </span>
              <button
                type="button"
                onClick={() => void copyText(analysis.serviceDescription, 'desc')}
                className="inline-flex items-center gap-1 text-xs font-bold text-emerald-700 hover:underline"
              >
                {copiedKey === 'desc' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                <span>{copiedKey === 'desc' ? 'Copied' : 'Copy Description'}</span>
              </button>
            </div>
            <p className="mt-2 rounded-xl border border-slate-200 bg-white p-3.5 text-sm leading-relaxed text-slate-700">
              {analysis.serviceDescription}
            </p>
          </div>

          <div>
            <div className="text-xs font-bold uppercase tracking-wide text-slate-700">
              High-Intent Local Search Keywords
            </div>
            <div className="mt-2 flex flex-wrap gap-2">
              {analysis.keywords.map((kw) => (
                <span
                  key={kw}
                  className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700"
                >
                  {kw}
                </span>
              ))}
            </div>
          </div>
        </div>
      </div>

      <form onSubmit={inspectCompetitor} className="mt-6 rounded-xl border border-slate-200 bg-slate-50 p-4">
        <div className="text-xs font-bold uppercase tracking-wide text-slate-700">
          Competitor Category Lookup (Live Google Places)
        </div>
        <div className="mt-2 flex flex-col gap-2 sm:flex-row">
          <input
            value={competitorQuery}
            onChange={(e) => setCompetitorQuery(e.target.value)}
            placeholder="Enter a top-ranking rival business name in your city..."
            className="flex-1 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900"
          />
          <button
            type="submit"
            disabled={auditLoading}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-2 text-sm font-bold text-white hover:bg-slate-800 disabled:opacity-60"
          >
            {auditLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
            <span>Check Listing Category</span>
          </button>
        </div>
        {competitorAudit?.category ? (
          <div className="mt-3 text-xs font-semibold text-emerald-800">
            Detected primary Google category for {competitorAudit.businessName}:{' '}
            <span className="rounded bg-emerald-100 px-2 py-0.5 font-bold">{competitorAudit.category}</span>
          </div>
        ) : null}
      </form>

      <GrowthToolCta
        title="Sync Optimal GBP Categories, Services & Posts Automatically"
        subtitle="BGOS AI profiles all 4,000+ Google categories dynamically to generate industry-tailored posts, keywords, and booking flows."
      />
    </div>
  );
}

export function ReviewBadgeWidgetTool() {
  const [businessName, setBusinessName] = useState('Sunrise Dental Clinic');
  const [slug, setSlug] = useState('sunrise-dental');
  const [rating, setRating] = useState('4.9');
  const [reviewCount, setReviewCount] = useState('142');
  const [ctaLabel, setCtaLabel] = useState('Book Appointment / Check-in');
  const [theme, setTheme] = useState<'emerald' | 'dark' | 'minimal'>('emerald');
  const [copied, setCopied] = useState(false);

  const safeSlug = useMemo(
    () =>
      (slug || 'your-business')
        .toLowerCase()
        .replace(/[^a-z0-9-]+/g, '-')
        .replace(/^-|-$/g, '') || 'your-business',
    [slug],
  );

  const embedCode = useMemo(() => {
    const bg = theme === 'dark' ? '#0f172a' : theme === 'emerald' ? '#ecfdf5' : '#ffffff';
    const border = theme === 'dark' ? '#1e293b' : theme === 'emerald' ? '#a7f3d0' : '#e2e8f0';
    const text = theme === 'dark' ? '#f8fafc' : '#0f172a';
    const sub = theme === 'dark' ? '#94a3b8' : '#475569';
    const pageUrl = `https://bgos.site/${safeSlug}`;

    return `<!-- BGOS Verified Rating & Check-in Widget -->
<div style="display:inline-flex;flex-direction:column;gap:8px;padding:14px 18px;border-radius:14px;background:${bg};border:1px solid ${border};font-family:system-ui,-apple-system,sans-serif;max-width:300px;">
  <div style="display:flex;align-items:center;gap:8px;color:${text};font-weight:800;font-size:15px;">
    <span>★ ${rating}</span>
    <span>${businessName}</span>
  </div>
  <div style="color:${sub};font-size:12px;">Based on ${reviewCount}+ verified customer reviews</div>
  <a href="${pageUrl}" target="_blank" rel="noopener" style="display:inline-block;padding:8px 12px;border-radius:999px;background:#009F50;color:#ffffff;font-weight:700;font-size:12px;text-decoration:none;text-align:center;">
    ${ctaLabel} →
  </a>
  <a href="https://bgos.site/tools/review-badge-widget" target="_blank" rel="noopener" style="color:${sub};font-size:11px;text-decoration:none;text-align:center;">
    Verified Reviews &amp; Loyalty Powered by BGOS
  </a>
</div>`;
  }, [businessName, safeSlug, rating, reviewCount, ctaLabel, theme]);

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(embedCode);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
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
              <label htmlFor="wb-name" className="block text-xs font-bold uppercase tracking-wide text-slate-600">
                Business Name
              </label>
              <input
                id="wb-name"
                value={businessName}
                onChange={(e) => setBusinessName(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900"
              />
            </div>
            <div>
              <label htmlFor="wb-slug" className="block text-xs font-bold uppercase tracking-wide text-slate-600">
                BGOS Handle (bgos.site/handle)
              </label>
              <input
                id="wb-slug"
                value={slug}
                onChange={(e) => setSlug(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900"
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="wb-rating" className="block text-xs font-bold uppercase tracking-wide text-slate-600">
                Average Rating
              </label>
              <input
                id="wb-rating"
                value={rating}
                onChange={(e) => setRating(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900"
              />
            </div>
            <div>
              <label htmlFor="wb-count" className="block text-xs font-bold uppercase tracking-wide text-slate-600">
                Review Count
              </label>
              <input
                id="wb-count"
                value={reviewCount}
                onChange={(e) => setReviewCount(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900"
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="wb-cta" className="block text-xs font-bold uppercase tracking-wide text-slate-600">
                Button Label
              </label>
              <input
                id="wb-cta"
                value={ctaLabel}
                onChange={(e) => setCtaLabel(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900"
              />
            </div>
            <div>
              <label htmlFor="wb-theme" className="block text-xs font-bold uppercase tracking-wide text-slate-600">
                Widget Theme
              </label>
              <select
                id="wb-theme"
                value={theme}
                onChange={(e) => setTheme(e.target.value as typeof theme)}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900"
              >
                <option value="emerald">Emerald Trust</option>
                <option value="dark">Dark Slate</option>
                <option value="minimal">Clean White</option>
              </select>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-50 p-5">
            <div className="mb-3 text-xs font-bold uppercase tracking-wide text-slate-500">
              Live Widget Preview
            </div>
            <div
              className={`inline-flex max-w-[300px] flex-col gap-2 rounded-2xl border p-4 shadow-xs ${
                theme === 'dark'
                  ? 'border-slate-800 bg-slate-900 text-white'
                  : theme === 'emerald'
                    ? 'border-emerald-200 bg-emerald-50 text-slate-900'
                    : 'border-slate-200 bg-white text-slate-900'
              }`}
            >
              <div className="flex items-center gap-2 text-sm font-extrabold">
                <span className="text-amber-500">★ {rating}</span>
                <span>{businessName}</span>
              </div>
              <div className={theme === 'dark' ? 'text-xs text-slate-400' : 'text-xs text-slate-600'}>
                Based on {reviewCount}+ verified customer reviews
              </div>
              <a
                href={`https://bgos.site/${safeSlug}`}
                target="_blank"
                rel="noopener noreferrer"
                className="rounded-full bg-[#009F50] px-4 py-2 text-center text-xs font-bold text-white"
              >
                {ctaLabel} →
              </a>
              <span className={theme === 'dark' ? 'text-center text-[11px] text-slate-400' : 'text-center text-[11px] text-slate-500'}>
                Verified Reviews &amp; Loyalty Powered by BGOS
              </span>
            </div>
          </div>
        </div>

        <div className="flex flex-col justify-between rounded-2xl bg-slate-900 p-4 text-slate-100">
          <div className="flex items-center justify-between pb-3">
            <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-emerald-400">
              <Code2 className="h-4 w-4" /> WordPress / Shopify / HTML Embed
            </span>
            <button
              type="button"
              onClick={() => void handleCopy()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-bold text-white hover:bg-slate-700"
            >
              {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
              <span>{copied ? 'Copied!' : 'Copy Embed Code'}</span>
            </button>
          </div>
          <pre className="flex-1 overflow-x-auto rounded-xl bg-slate-950 p-4 text-xs leading-relaxed text-emerald-200">
            <code>{embedCode}</code>
          </pre>
        </div>
      </div>

      <GrowthToolCta
        title="Claim Your Free bgos.site/yourname Storefront & Counter QR"
        subtitle="Connect your widget directly to a live booking page, WhatsApp order desk, and digital loyalty stamp card."
      />
    </div>
  );
}
