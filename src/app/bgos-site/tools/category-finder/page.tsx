import { BgosMarketingShell } from '@/components/bgos/bgos-marketing-shell';
import { GbpCategoryFinderTool } from '@/components/bgos/bgos-growth-tools-client';
import { buildBgosPageMetadata } from '@/lib/bgos-marketing-seo';

export const metadata = buildBgosPageMetadata({
  title: 'Free Google Business Profile Category & Keyword Finder — BGOS',
  description:
    'Find primary and secondary Google Business Profile categories, high-intent map keywords, and competitor categories across 4,000+ trades.',
  path: '/tools/category-finder',
});

export default function BgosCategoryFinderPage() {
  return (
    <BgosMarketingShell activePath="/tools" pageName="GBP Category Finder">
      <section className="mx-auto max-w-5xl px-4 py-12 sm:px-6">
        <a href="/tools" className="text-xs font-bold uppercase tracking-wide text-emerald-700 hover:underline">
          ← All Free Tools
        </a>
        <h1 className="mt-3 text-3xl font-extrabold tracking-tight text-slate-900 sm:text-4xl">
          Free Google Business Category &amp; Keyword Finder
        </h1>
        <p className="mt-2 max-w-2xl text-base text-slate-600">
          Pick the sharpest primary and secondary GBP categories, extract ready-to-paste service descriptions, or inspect a top competitor&apos;s Google category.
        </p>
        <div className="mt-8">
          <GbpCategoryFinderTool />
        </div>
      </section>
    </BgosMarketingShell>
  );
}
