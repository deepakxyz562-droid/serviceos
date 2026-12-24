'use client';

import React, { useMemo, useState } from 'react';
import { ArrowRight, BookOpen, Search } from 'lucide-react';
import type { BgosDictionaryTerm } from '@/lib/bgos-dictionary';

const CATEGORIES = [
  'All Terms',
  'Google Maps SEO',
  'Reviews & Reputation',
  'Link-in-Bio & Web',
  'WhatsApp & Loyalty',
  'AI Search & MCP',
] as const;

export function BgosDictionaryBrowser({ terms }: { terms: BgosDictionaryTerm[] }) {
  const [query, setQuery] = useState('');
  const [activeCategory, setActiveCategory] = useState<(typeof CATEGORIES)[number]>('All Terms');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return terms.filter((item) => {
      if (activeCategory !== 'All Terms' && item.category !== activeCategory) {
        return false;
      }
      if (!q) return true;
      return (
        item.term.toLowerCase().includes(q) ||
        item.shortDefinition.toLowerCase().includes(q) ||
        item.whyItMatters.toLowerCase().includes(q) ||
        item.howBgosHelps.toLowerCase().includes(q)
      );
    });
  }, [terms, query, activeCategory]);

  return (
    <div>
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search terms like Geo-Grid, Schema, Loyalty QR, NAP, MCP..."
            className="w-full rounded-xl border border-slate-300 bg-slate-50 py-2.5 pl-10 pr-4 text-sm text-slate-900 focus:border-emerald-500 focus:bg-white focus:outline-none"
          />
        </div>

        <div className="mt-4 flex flex-wrap gap-2">
          {CATEGORIES.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setActiveCategory(cat)}
              className={`rounded-full border px-3.5 py-1.5 text-xs font-bold transition-colors ${
                activeCategory === cat
                  ? 'border-emerald-600 bg-emerald-600 text-white'
                  : 'border-slate-200 bg-slate-50 text-slate-700 hover:border-emerald-400'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>
      </div>

      <div className="mt-8 grid gap-5 md:grid-cols-2">
        {filtered.map((item) => (
          <article
            key={item.id}
            id={item.id}
            className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-6 shadow-sm"
          >
            <div>
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wide text-emerald-700">
                <BookOpen className="h-3 w-3" /> {item.category}
              </span>
              <h2 className="mt-2.5 text-xl font-extrabold text-slate-900">{item.term}</h2>
              <p className="mt-2 text-sm leading-relaxed text-slate-700">{item.shortDefinition}</p>

              <div className="mt-4 space-y-2 rounded-xl bg-slate-50 p-3.5 text-xs leading-relaxed text-slate-600">
                <p>
                  <strong className="text-slate-900">Why it matters:</strong> {item.whyItMatters}
                </p>
                <p>
                  <strong className="text-emerald-800">How BGOS automates it:</strong> {item.howBgosHelps}
                </p>
              </div>
            </div>

            {item.relatedHref && item.relatedLabel ? (
              <div className="mt-4 pt-2">
                <a
                  href={item.relatedHref}
                  className="inline-flex items-center gap-1 text-xs font-bold text-emerald-700 hover:underline"
                >
                  <span>{item.relatedLabel}</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </a>
              </div>
            ) : null}
          </article>
        ))}
      </div>

      {filtered.length === 0 ? (
        <div className="mt-8 rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-600">
          No matching glossary terms found. Try clearing your filter or search query.
        </div>
      ) : null}
    </div>
  );
}
