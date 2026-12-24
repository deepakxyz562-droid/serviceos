import { BgosMarketingShell } from '@/components/bgos/bgos-marketing-shell';
import { CompetitorGapAnalyzerTool } from '@/components/bgos/bgos-growth-hub-release3';
import { buildBgosPageMetadata } from '@/lib/bgos-marketing-seo';

export const metadata = buildBgosPageMetadata({
  title: 'Free Local Competitor Gap Analyzer — Google Maps Benchmark — BGOS',
  description:
    'Compare your Google Business Profile side-by-side against top local Map Pack competitors on rating, review count, category, and website signals free.',
  path: '/tools/competitor-gap-analyzer',
});

export default function BgosCompetitorGapAnalyzerPage() {
  return (
    <BgosMarketingShell activePath="/tools" pageName="Competitor Gap Analyzer">
      <section className="mx-auto max-w-5xl px-4 py-12 sm:px-6">
        <a href="/tools" className="text-xs font-bold uppercase tracking-wide text-emerald-700 hover:underline">
          ← All Free Growth Hub Tools
        </a>
        <h1 className="mt-3 text-3xl font-extrabold tracking-tight text-slate-900 sm:text-4xl">
          Free Local Competitor Gap Analyzer
        </h1>
        <p className="mt-2 max-w-2xl text-base text-slate-600">
          See exactly how many reviews, stars, categories, and website advantages the top local listings hold over yours.
        </p>
        <div className="mt-8">
          <CompetitorGapAnalyzerTool />
        </div>
      </section>
    </BgosMarketingShell>
  );
}
