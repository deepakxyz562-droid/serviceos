import type { Metadata } from 'next';
import Link from 'next/link';
import { BgosMarketingShell } from '@/components/bgos/bgos-marketing-shell';
import { buildBgosPageMetadata } from '@/lib/bgos-marketing-seo';

export const metadata: Metadata = {
  ...buildBgosPageMetadata({
    title: 'Page Not Found — BGOS (bgos.site)',
    description: 'Explore BGOS local SEO software, free Google Business Profile tools, and growth resources.',
    path: '/',
  }),
  robots: { index: false, follow: true },
};

export default function BgosSiteFallbackNotFoundPage() {
  return (
    <BgosMarketingShell activePath="/" pageName="Page Not Found">
      <section className="mx-auto max-w-3xl px-4 py-20 text-center sm:px-6">
        <span className="inline-block rounded-full bg-emerald-100 px-3 py-1 text-xs font-bold uppercase tracking-wide text-emerald-800">
          BGOS · Page Not Found
        </span>
        <h1 className="mt-4 text-3xl font-extrabold tracking-tight text-slate-900 sm:text-4xl">
          We couldn&apos;t find that BGOS page
        </h1>
        <p className="mx-auto mt-3 max-w-xl text-sm text-slate-600 sm:text-base">
          Try visiting our homepage, pricing plans, or free Google Business Profile growth tools.
        </p>
        <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
          <Link
            href="/"
            className="rounded-full bg-[#009F50] px-5 py-2.5 text-sm font-bold text-white hover:bg-emerald-700"
          >
            Back to BGOS Home
          </Link>
          <Link
            href="/tools"
            className="rounded-full border border-slate-300 bg-white px-5 py-2.5 text-sm font-bold text-slate-800 hover:bg-slate-50"
          >
            Explore 17 Free Tools
          </Link>
        </div>
      </section>
    </BgosMarketingShell>
  );
}
