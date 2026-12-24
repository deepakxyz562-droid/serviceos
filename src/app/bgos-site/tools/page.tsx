import { BgosMarketingShell } from '@/components/bgos/bgos-marketing-shell';
import { BgosGrowthHubDirectory } from '@/components/bgos/bgos-growth-hub-directory';
import { buildBgosPageMetadata } from '@/lib/bgos-marketing-seo';

export const metadata = buildBgosPageMetadata({
  title: 'BGOS Growth Hub — 17 Free Local SEO, Review, WhatsApp & Festival Tools',
  description:
    'Check Google visibility, calculate 5-star review goals, create WhatsApp & QR links, browse 242+ festival creatives, generate AI posts, and export shareable audit reports free.',
  path: '/tools',
});

export default function BgosToolsHubPage() {
  return (
    <BgosMarketingShell activePath="/tools" pageName="BGOS Growth Hub">
      <section className="mx-auto max-w-6xl px-4 py-14 sm:px-6">
        <div className="mx-auto max-w-3xl text-center">
          <span className="inline-block rounded-full bg-emerald-100 px-3 py-1 text-xs font-bold uppercase tracking-wide text-emerald-800">
            BGOS Growth Hub · 17 Free Browser Tools · No Signup Required
          </span>
          <h1 className="mt-3 text-3xl font-extrabold tracking-tight text-slate-900 sm:text-5xl">
            Free Tools for Local Business Growth
          </h1>
          <p className="mt-3 text-base text-slate-600 sm:text-lg">
            Check your Google visibility, improve your reviews, generate festival &amp; marketing content, and export client-ready growth reports in seconds.
          </p>
        </div>

        <div className="mt-10">
          <BgosGrowthHubDirectory />
        </div>
      </section>
    </BgosMarketingShell>
  );
}
