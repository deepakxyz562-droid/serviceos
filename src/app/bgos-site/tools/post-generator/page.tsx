import { BgosMarketingShell } from '@/components/bgos/bgos-marketing-shell';
import { GbpPostGeneratorTool } from '@/components/bgos/bgos-p0-tools-client';
import { buildBgosPageMetadata } from '@/lib/bgos-marketing-seo';

export const metadata = buildBgosPageMetadata({
  title: 'Free Google Business Profile Post Generator — BGOS',
  description:
    'Create high-converting Google Business Profile posts, offer updates, CTA buttons, and photo prompts tailored to any category and city free.',
  path: '/tools/post-generator',
});

export default function BgosGbpPostGeneratorPage() {
  return (
    <BgosMarketingShell activePath="/tools" pageName="GBP Post Generator">
      <section className="mx-auto max-w-5xl px-4 py-12 sm:px-6">
        <a href="/tools" className="text-xs font-bold uppercase tracking-wide text-emerald-700 hover:underline">
          ← All 10 Free Tools
        </a>
        <h1 className="mt-3 text-3xl font-extrabold tracking-tight text-slate-900 sm:text-4xl">
          Free Google Business Post &amp; Offer Generator
        </h1>
        <p className="mt-2 max-w-2xl text-base text-slate-600">
          Generate 3 local-SEO friendly GBP updates, seasonal promos, and image creative prompts tailored to your business trade in seconds.
        </p>
        <div className="mt-8">
          <GbpPostGeneratorTool />
        </div>
      </section>
    </BgosMarketingShell>
  );
}
