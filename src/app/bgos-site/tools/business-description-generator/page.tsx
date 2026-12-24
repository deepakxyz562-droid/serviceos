import { BgosMarketingShell } from '@/components/bgos/bgos-marketing-shell';
import { BusinessDescriptionGeneratorTool } from '@/components/bgos/bgos-growth-hub-release2';
import { buildBgosPageMetadata } from '@/lib/bgos-marketing-seo';

export const metadata = buildBgosPageMetadata({
  title: 'Free Google Business Profile Description Generator — BGOS',
  description:
    'Create 3 ready-to-paste 750-character Google Business Profile descriptions optimized for local search intent and customer trust free.',
  path: '/tools/business-description-generator',
});

export default function BgosBusinessDescriptionGeneratorPage() {
  return (
    <BgosMarketingShell activePath="/tools" pageName="GBP Description Generator">
      <section className="mx-auto max-w-5xl px-4 py-12 sm:px-6">
        <a href="/tools" className="text-xs font-bold uppercase tracking-wide text-emerald-700 hover:underline">
          ← All Free Growth Hub Tools
        </a>
        <h1 className="mt-3 text-3xl font-extrabold tracking-tight text-slate-900 sm:text-4xl">
          Free Google Business Profile Description Generator
        </h1>
        <p className="mt-2 max-w-2xl text-base text-slate-600">
          Write concise, conversion-ready Google Business descriptions under Google&apos;s 750-character limit tailored to your trade and city.
        </p>
        <div className="mt-8">
          <BusinessDescriptionGeneratorTool />
        </div>
      </section>
    </BgosMarketingShell>
  );
}
