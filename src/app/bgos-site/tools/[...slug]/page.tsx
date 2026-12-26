import type { Metadata } from 'next';
import Link from 'next/link';
import { BgosMarketingShell } from '@/components/bgos/bgos-marketing-shell';
import { buildBgosPageMetadata } from '@/lib/bgos-marketing-seo';

export const metadata: Metadata = {
  ...buildBgosPageMetadata({
    title: 'Free Tool Not Found — BGOS Growth Hub',
    description: 'Explore all 17 free Google Business Profile, Review QR, and Local SEO tools on BGOS.',
    path: '/tools',
  }),
  robots: { index: false, follow: true },
};

export default function BgosUnknownToolPage() {
  return (
    <BgosMarketingShell activePath="/tools" pageName="Tool Not Found">
      <section className="mx-auto max-w-3xl px-4 py-20 text-center sm:px-6">
        <span className="inline-block rounded-full bg-emerald-100 px-3 py-1 text-xs font-bold uppercase tracking-wide text-emerald-800">
          BGOS Growth Hub · 404
        </span>
        <h1 className="mt-4 text-3xl font-extrabold tracking-tight text-slate-900 sm:text-4xl">
          That free tool link has moved or does not exist
        </h1>
        <p className="mx-auto mt-3 max-w-xl text-sm text-slate-600 sm:text-base">
          Browse all 17 free BGOS local SEO, Google Review Link &amp; QR generators, WhatsApp link makers, and audit tools below.
        </p>
        <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
          <Link
            href="/tools/review-link-generator"
            className="rounded-full bg-[#009F50] px-5 py-2.5 text-sm font-bold text-white hover:bg-emerald-700"
          >
            Open Review Link &amp; QR Generator
          </Link>
          <Link
            href="/tools"
            className="rounded-full border border-slate-300 bg-white px-5 py-2.5 text-sm font-bold text-slate-800 hover:bg-slate-50"
          >
            Browse All 17 Free Tools
          </Link>
        </div>
      </section>
    </BgosMarketingShell>
  );
}
