import React from 'react';
import Link from 'next/link';
import type { BgosSeoPageEntry } from '@/lib/bgos-marketing-pages';

export function BgosSeoDetailView({
  entry,
  backHref,
  backLabel,
  related,
  relatedBasePath,
}: {
  entry: BgosSeoPageEntry;
  backHref: string;
  backLabel: string;
  related?: BgosSeoPageEntry[];
  relatedBasePath?: string;
}) {
  return (
    <main className="min-h-screen bg-slate-50 text-slate-900">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-5 py-4">
          <Link href="/" className="text-lg font-extrabold tracking-tight text-slate-900">
            BGOS <span className="text-emerald-600">AI</span>
          </Link>
          <div className="flex items-center gap-3 text-sm font-semibold">
            <Link href={backHref} className="text-slate-600 hover:text-slate-900">
              {backLabel}
            </Link>
            <Link
              href="/app?product=bgos&auth=register"
              className="rounded-xl bg-emerald-600 px-4 py-2 text-white hover:bg-emerald-700"
            >
              Start Free
            </Link>
          </div>
        </div>
      </header>

      <section className="mx-auto max-w-4xl px-5 py-14 space-y-8">
        <div className="space-y-4">
          <span className="inline-flex rounded-full bg-emerald-50 px-3 py-1 text-xs font-bold text-emerald-700 border border-emerald-200">
            {entry.badge}
          </span>
          <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-slate-900">
            {entry.title}
          </h1>
          <p className="text-base sm:text-lg text-slate-600 leading-relaxed">{entry.subtitle}</p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-6 sm:p-8 shadow-xs space-y-4">
          <h2 className="text-lg font-bold text-slate-900">Why Local Businesses Choose BGOS</h2>
          <ul className="space-y-3">
            {entry.highlights.map((item, idx) => (
              <li key={idx} className="flex items-start gap-3 text-sm sm:text-base text-slate-700">
                <span className="mt-1 inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-xs font-bold text-emerald-700">
                  ✓
                </span>
                <span>{item}</span>
              </li>
            ))}
          </ul>

          <div className="pt-4 flex flex-wrap gap-3">
            <Link
              href={entry.ctaHref}
              className="rounded-xl bg-emerald-600 px-5 py-3 text-sm font-bold text-white hover:bg-emerald-700"
            >
              {entry.ctaLabel}
            </Link>
            <Link
              href="/pricing"
              className="rounded-xl border border-slate-300 bg-white px-5 py-3 text-sm font-bold text-slate-700 hover:bg-slate-50"
            >
              View Plans
            </Link>
          </div>
        </div>

        {entry.comparisonMatrix && entry.comparisonMatrix.length > 0 && (
          <div className="rounded-2xl border border-slate-200 bg-white p-6 sm:p-8 shadow-xs space-y-4">
            <h2 className="text-lg font-bold text-slate-900">
              Side-by-Side Capability Comparison: BGOS vs {entry.competitorName || 'Alternative'}
            </h2>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-xs uppercase tracking-wider text-slate-500">
                    <th className="py-3 pr-4">Capability</th>
                    <th className="py-3 px-4 text-emerald-700">BGOS (bgos.site)</th>
                    <th className="py-3 pl-4">{entry.competitorName || 'Competitor'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {entry.comparisonMatrix.map((row) => (
                    <tr key={row.capability}>
                      <td className="py-3 pr-4 font-semibold text-slate-900">{row.capability}</td>
                      <td className="py-3 px-4 text-emerald-800 font-medium">{row.bgos}</td>
                      <td className="py-3 pl-4 text-slate-600">{row.competitor}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {entry.honestCaveat && (
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs leading-relaxed text-slate-600">
                <strong className="text-slate-900">Honest Buying Guidance:</strong> {entry.honestCaveat}
              </div>
            )}
          </div>
        )}

        {related && related.length > 0 && relatedBasePath && (
          <div className="space-y-4 pt-4">
            <h3 className="text-base font-bold text-slate-900">Explore More</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {related.slice(0, 6).map((item) => (
                <Link
                  key={item.slug}
                  href={`${relatedBasePath}/${item.slug}`}
                  className="rounded-xl border border-slate-200 bg-white p-4 hover:border-emerald-400 transition-colors"
                >
                  <div className="text-xs font-bold text-emerald-700">{item.badge}</div>
                  <div className="mt-1 font-bold text-slate-900 text-sm">{item.title}</div>
                </Link>
              ))}
            </div>
          </div>
        )}
      </section>
    </main>
  );
}

export function BgosSeoIndexView({
  title,
  subtitle,
  badge,
  items,
  basePath,
}: {
  title: string;
  subtitle: string;
  badge: string;
  items: BgosSeoPageEntry[];
  basePath: string;
}) {
  return (
    <main className="min-h-screen bg-slate-50 text-slate-900">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-5 py-4">
          <Link href="/" className="text-lg font-extrabold tracking-tight text-slate-900">
            BGOS <span className="text-emerald-600">AI</span>
          </Link>
          <div className="flex items-center gap-3 text-sm font-semibold">
            <Link href="/" className="text-slate-600 hover:text-slate-900">
              Home
            </Link>
            <Link
              href="/app?product=bgos&auth=register"
              className="rounded-xl bg-emerald-600 px-4 py-2 text-white hover:bg-emerald-700"
            >
              Start Free
            </Link>
          </div>
        </div>
      </header>

      <section className="mx-auto max-w-5xl px-5 py-14 space-y-8">
        <div className="space-y-3 max-w-3xl">
          <span className="inline-flex rounded-full bg-emerald-50 px-3 py-1 text-xs font-bold text-emerald-700 border border-emerald-200">
            {badge}
          </span>
          <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-slate-900">
            {title}
          </h1>
          <p className="text-base text-slate-600">{subtitle}</p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {items.map((item) => (
            <Link
              key={item.slug}
              href={`${basePath}/${item.slug}`}
              className="rounded-2xl border border-slate-200 bg-white p-5 hover:border-emerald-400 transition-colors flex flex-col justify-between gap-4"
            >
              <div className="space-y-2">
                <span className="text-xs font-bold text-emerald-700">{item.badge}</span>
                <h2 className="text-base font-bold text-slate-900">{item.title}</h2>
                <p className="text-xs text-slate-600 leading-relaxed">{item.subtitle}</p>
              </div>
              <span className="text-xs font-bold text-emerald-700">Read more →</span>
            </Link>
          ))}
        </div>
      </section>
    </main>
  );
}
