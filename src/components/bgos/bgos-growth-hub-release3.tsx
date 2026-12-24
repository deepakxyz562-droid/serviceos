'use client';

import React, { useState } from 'react';
import { BarChart3, CheckCircle2, Loader2, XCircle } from 'lucide-react';
import type { PublicAuditResponse } from '@/app/api/bgos/public-audit/route';
import { trackBgosConversionEvent } from './bgos-p0-tools-client';

/**
 * Release 3: Competitor Gap Analyzer reusing live /api/bgos/public-audit signals.
 */
export function CompetitorGapAnalyzerTool() {
  const [businessName, setBusinessName] = useState('');
  const [keyword, setKeyword] = useState('');
  const [city, setCity] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<PublicAuditResponse | null>(null);

  async function handleAnalyze(e: React.FormEvent) {
    e.preventDefault();
    if (!businessName.trim() || !city.trim()) return;
    setLoading(true);
    setError(null);
    trackBgosConversionEvent({ event: 'free_tool_used', toolSlug: 'competitor-gap-analyzer' });
    try {
      const res = await fetch('/api/bgos/public-audit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          businessName: businessName.trim(),
          keyword: keyword.trim() || undefined,
          city: city.trim(),
          mode: 'rank',
        }),
      });
      const json = (await res.json()) as PublicAuditResponse & { error?: string };
      if (!res.ok) throw new Error(json.error || 'Could not analyze competitors.');
      setData(json);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to fetch competitor data.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="space-y-6">
      <form onSubmit={handleAnalyze} className="grid gap-3 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:grid-cols-4">
        <div>
          <label htmlFor="cg-biz" className="block text-xs font-bold uppercase tracking-wide text-slate-600">
            Your Business Name
          </label>
          <input
            id="cg-biz"
            required
            value={businessName}
            onChange={(e) => setBusinessName(e.target.value)}
            placeholder="e.g. SmileCraft Dental"
            className="mt-1 w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900"
          />
        </div>
        <div>
          <label htmlFor="cg-kw" className="block text-xs font-bold uppercase tracking-wide text-slate-600">
            Category / Keyword
          </label>
          <input
            id="cg-kw"
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
            placeholder="e.g. Dental clinic"
            className="mt-1 w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900"
          />
        </div>
        <div>
          <label htmlFor="cg-city" className="block text-xs font-bold uppercase tracking-wide text-slate-600">
            Target City
          </label>
          <input
            id="cg-city"
            required
            value={city}
            onChange={(e) => setCity(e.target.value)}
            placeholder="e.g. Pune, Sydney, Austin"
            className="mt-1 w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900"
          />
        </div>
        <div className="flex items-end">
          <button
            type="submit"
            disabled={loading}
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#009F50] px-4 py-2.5 text-sm font-bold text-white hover:bg-emerald-700 disabled:opacity-60"
          >
            {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <BarChart3 className="h-4 w-4" />}
            <span>{loading ? 'Comparing...' : 'Analyze Gaps'}</span>
          </button>
        </div>
      </form>

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-700">
          {error}
        </div>
      )}

      {data && (
        <div className="space-y-6 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="grid gap-4 sm:grid-cols-4">
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
              <div className="text-[11px] font-bold uppercase text-slate-500">Your Review Count</div>
              <div className="mt-1 text-2xl font-black text-slate-900">{data.reviewCount ?? 0}</div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
              <div className="text-[11px] font-bold uppercase text-slate-500">Top-3 Avg Reviews</div>
              <div className="mt-1 text-2xl font-black text-emerald-700">
                {data.benchmarks?.top3AverageReviews ?? '—'}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
              <div className="text-[11px] font-bold uppercase text-slate-500">Top-3 Avg Rating</div>
              <div className="mt-1 text-2xl font-black text-slate-900">
                {data.benchmarks?.top3AverageRating ? `${data.benchmarks.top3AverageRating} ★` : '—'}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
              <div className="text-[11px] font-bold uppercase text-slate-500">Review Gap vs Top 3</div>
              <div className="mt-1 text-2xl font-black text-rose-700">
                {typeof data.benchmarks?.reviewCountDifference === 'number'
                  ? data.benchmarks.reviewCountDifference > 0
                    ? `-${data.benchmarks.reviewCountDifference}`
                    : `+${Math.abs(data.benchmarks.reviewCountDifference)}`
                  : '—'}
              </div>
            </div>
          </div>

          <div className="overflow-x-auto rounded-xl border border-slate-200">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 uppercase text-slate-500">
                  <th className="p-3">Map Rank</th>
                  <th className="p-3">Competitor Listing</th>
                  <th className="p-3">Category</th>
                  <th className="p-3">Rating</th>
                  <th className="p-3">Reviews</th>
                  <th className="p-3">Website</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(data.competitors || []).slice(0, 10).map((comp) => (
                  <tr key={`${comp.rank}-${comp.name}`}>
                    <td className="p-3 font-bold text-slate-500">#{comp.rank}</td>
                    <td className="p-3 font-bold text-slate-900">{comp.name}</td>
                    <td className="p-3 text-slate-600">{comp.category || '—'}</td>
                    <td className="p-3 font-semibold">{comp.rating !== null ? `${comp.rating} ★` : '—'}</td>
                    <td className="p-3 font-semibold">{comp.reviewCount}</td>
                    <td className="p-3">
                      {comp.hasWebsite ? (
                        <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                      ) : (
                        <XCircle className="h-4 w-4 text-slate-300" />
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 text-xs">
            <span className="font-semibold text-emerald-950">
              Want to close that review gap faster? Estimate the exact 5-star review target next.
            </span>
            <a
              href="/tools/google-rating-calculator"
              className="rounded-lg bg-[#009F50] px-3.5 py-1.5 font-bold text-white hover:bg-emerald-700"
            >
              Open Google Rating Calculator →
            </a>
          </div>
        </div>
      )}
    </div>
  );
}
