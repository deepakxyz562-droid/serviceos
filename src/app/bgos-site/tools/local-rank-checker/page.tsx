import { BgosMarketingShell } from '@/components/bgos/bgos-marketing-shell';
import { FreeLocalRankCheckerTool } from '@/components/bgos/bgos-free-tools-client';
import { BgosToolAccountCta } from '@/components/bgos/bgos-tool-account-cta';
import { buildBgosPageMetadata } from '@/lib/bgos-marketing-seo';

export const metadata = buildBgosPageMetadata({
  title: 'Free Google Map Pack Quick Rank Checker — BGOS',
  description:
    'Check your Google Maps ranking for any keyword + city against the top nearby local competitors in seconds.',
  path: '/tools/local-rank-checker',
});

export default function BgosLocalRankToolPage() {
  return (
    <BgosMarketingShell activePath="/tools" pageName="Local Map Pack Rank Checker">
      <section className="mx-auto max-w-5xl px-4 py-12 sm:px-6">
        <a href="/tools" className="text-xs font-bold uppercase tracking-wide text-emerald-700 hover:underline">
          ← All Free Tools
        </a>
        <h1 className="mt-3 text-3xl font-extrabold tracking-tight text-slate-900 sm:text-4xl">
          Free Google Map Pack Quick Rank Checker
        </h1>
        <p className="mt-2 max-w-2xl text-base text-slate-600">
          Enter your business name, target search keyword, and city to inspect your live Map Pack position and top local competitors.
        </p>
        <div className="mt-8">
          <FreeLocalRankCheckerTool />
        </div>
        <BgosToolAccountCta toolName="Local Rank Checker" />
      </section>
    </BgosMarketingShell>
  );
}
