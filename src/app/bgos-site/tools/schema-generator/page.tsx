import { BgosMarketingShell } from '@/components/bgos/bgos-marketing-shell';
import { FreeLocalSchemaGeneratorTool } from '@/components/bgos/bgos-free-tools-client';
import { buildBgosPageMetadata } from '@/lib/bgos-marketing-seo';

export const metadata = buildBgosPageMetadata({
  title: 'Free LocalBusiness & Restaurant Schema (JSON-LD) Generator — BGOS',
  description:
    'Generate valid JSON-LD structured data for local storefronts, clinics, salons, and restaurants to help Google and AI Search understand your business.',
  path: '/tools/schema-generator',
});

export default function BgosSchemaToolPage() {
  return (
    <BgosMarketingShell activePath="/tools" pageName="Local Schema Generator">
      <section className="mx-auto max-w-5xl px-4 py-12 sm:px-6">
        <a href="/tools" className="text-xs font-bold uppercase tracking-wide text-emerald-700 hover:underline">
          ← All Free Tools
        </a>
        <h1 className="mt-3 text-3xl font-extrabold tracking-tight text-slate-900 sm:text-4xl">
          Free LocalBusiness &amp; Restaurant Schema Generator
        </h1>
        <p className="mt-2 max-w-2xl text-base text-slate-600">
          Create clean JSON-LD markup for your storefront, clinic, or restaurant website to strengthen Google Search &amp; AI Overviews entity signals.
        </p>
        <div className="mt-8">
          <FreeLocalSchemaGeneratorTool />
        </div>
      </section>
    </BgosMarketingShell>
  );
}
