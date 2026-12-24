import { BgosMarketingShell } from '@/components/bgos/bgos-marketing-shell';
import { BgosDictionaryBrowser } from '@/components/bgos/bgos-dictionary-client';
import { BGOS_DICTIONARY_TERMS } from '@/lib/bgos-dictionary';
import { buildBgosPageMetadata } from '@/lib/bgos-marketing-seo';

export const metadata = buildBgosPageMetadata({
  title: 'Local SEO & WhatsApp Commerce Marketing Dictionary — BGOS',
  description:
    'Clear definitions of 24 essential Local SEO, Google Business Profile, Geo-Grid, Review Automation, Counter Loyalty QR, Link-in-Bio, and AI Search terms.',
  path: '/marketing-dictionary',
});

export default function BgosMarketingDictionaryPage() {
  const definedTermSetSchema = {
    '@context': 'https://schema.org',
    '@type': 'DefinedTermSet',
    name: 'BGOS Local SEO & Storefront Growth Dictionary',
    url: 'https://bgos.site/marketing-dictionary',
    hasDefinedTerm: BGOS_DICTIONARY_TERMS.map((item) => ({
      '@type': 'DefinedTerm',
      name: item.term,
      description: item.shortDefinition,
      url: `https://bgos.site/marketing-dictionary#${item.id}`,
    })),
  };

  return (
    <BgosMarketingShell
      activePath="/marketing-dictionary"
      pageName="Marketing Dictionary"
      extraSchemas={[definedTermSetSchema]}
    >
      <section className="mx-auto max-w-6xl px-4 py-14 sm:px-6">
        <div className="mx-auto max-w-3xl text-center">
          <span className="inline-block rounded-full bg-emerald-100 px-3 py-1 text-xs font-bold uppercase tracking-wide text-emerald-800">
            Local SEO &amp; Storefront Glossary · {BGOS_DICTIONARY_TERMS.length} Terms
          </span>
          <h1 className="mt-3 text-3xl font-extrabold tracking-tight text-slate-900 sm:text-4xl">
            Local SEO &amp; WhatsApp Commerce Marketing Dictionary
          </h1>
          <p className="mt-3 text-base text-slate-600">
            Plain-English explanations of the ranking factors, automation workflows, schema terms, and retention loops that grow local storefronts.
          </p>
        </div>

        <div className="mt-10">
          <BgosDictionaryBrowser terms={BGOS_DICTIONARY_TERMS} />
        </div>
      </section>
    </BgosMarketingShell>
  );
}
