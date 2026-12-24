import { BgosMarketingShell } from '@/components/bgos/bgos-marketing-shell';
import { LocalKeywordGeneratorTool } from '@/components/bgos/bgos-growth-hub-release2';
import { buildBgosPageMetadata } from '@/lib/bgos-marketing-seo';

export const metadata = buildBgosPageMetadata({
  title: 'Free Local SEO Keyword Generator — Service + City Phrases — BGOS',
  description:
    'Generate high-intent local Map Pack keywords, pricing search queries, and neighborhood phrases for your Google Business Profile and website free.',
  path: '/tools/local-keyword-generator',
});

export default function BgosLocalKeywordGeneratorPage() {
  return (
    <BgosMarketingShell activePath="/tools" pageName="Local SEO Keyword Generator">
      <section className="mx-auto max-w-5xl px-4 py-12 sm:px-6">
        <a href="/tools" className="text-xs font-bold uppercase tracking-wide text-emerald-700 hover:underline">
          ← All Free Growth Hub Tools
        </a>
        <h1 className="mt-3 text-3xl font-extrabold tracking-tight text-slate-900 sm:text-4xl">
          Free Local SEO Keyword &amp; Search Intent Generator
        </h1>
        <p className="mt-2 max-w-2xl text-base text-slate-600">
          Discover the exact local Map Pack, pricing, and trust phrases customers search before calling nearby businesses.
        </p>
        <div className="mt-8">
          <LocalKeywordGeneratorTool />
        </div>
      </section>
    </BgosMarketingShell>
  );
}
