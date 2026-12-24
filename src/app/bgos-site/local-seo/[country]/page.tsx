import { notFound } from 'next/navigation';
import { ArrowRight, Check, MapPin } from 'lucide-react';
import { BgosMarketingShell } from '@/components/bgos/bgos-marketing-shell';
import {
  BGOS_LOCATION_SEO_PAGES,
  evaluateLocationQuality,
  findCountryLocationSeo,
  getCitiesForCountry,
} from '@/lib/bgos-locations-seo';
import { buildBgosPageMetadata } from '@/lib/bgos-marketing-seo';

export async function generateStaticParams() {
  return BGOS_LOCATION_SEO_PAGES.filter((p) => !p.citySlug).map((p) => ({
    country: p.countrySlug,
  }));
}

export async function generateMetadata({ params }: { params: Promise<{ country: string }> }) {
  const { country } = await params;
  const page = findCountryLocationSeo(country);
  if (!page) {
    return buildBgosPageMetadata({
      title: 'Location Not Found — BGOS',
      description: 'Local SEO guides by country and city.',
      path: `/local-seo/${country}`,
      noIndex: true,
    });
  }
  const quality = evaluateLocationQuality(page);
  return buildBgosPageMetadata({
    title: page.targetTitle,
    description: page.metaDescription,
    path: `/local-seo/${page.countrySlug}`,
    noIndex: !quality.indexable,
  });
}

export default async function BgosCountryLocationPage({
  params,
}: {
  params: Promise<{ country: string }>;
}) {
  const { country } = await params;
  const page = findCountryLocationSeo(country);
  if (!page) notFound();

  const cities = getCitiesForCountry(page.countrySlug);
  const faqSchema = {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: page.faqs.map((faq) => ({
      '@type': 'Question',
      name: faq.q,
      acceptedAnswer: { '@type': 'Answer', text: faq.a },
    })),
  };

  return (
    <BgosMarketingShell
      activePath="/local-seo"
      pageName={`Local SEO ${page.countryName}`}
      extraSchemas={[faqSchema]}
    >
      <article className="mx-auto max-w-5xl px-4 py-12 sm:px-6">
        <a href="/local-seo" className="text-xs font-bold uppercase tracking-wide text-emerald-700 hover:underline">
          ← All Regions (India, Australia &amp; USA)
        </a>

        <h1 className="mt-4 text-3xl font-extrabold tracking-tight text-slate-900 sm:text-5xl">
          Local SEO &amp; Google Maps Growth in {page.countryName}
        </h1>
        <p className="mt-4 max-w-3xl text-lg leading-relaxed text-slate-600">
          {page.metaDescription}
        </p>

        <div className="mt-5 rounded-xl border border-emerald-200 bg-emerald-50/70 px-4 py-3 text-sm font-semibold text-emerald-900">
          {page.paymentAndMessagingTip}
        </div>

        <div className="mt-8 grid gap-6 md:grid-cols-2">
          <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
            <h2 className="text-lg font-extrabold text-slate-900">
              How Local Buyers Search in {page.countryName}
            </h2>
            <ul className="mt-4 space-y-3 text-sm text-slate-700">
              {page.localInsights.map((ins, i) => (
                <li key={i} className="flex items-start gap-2.5">
                  <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                  <span>{ins}</span>
                </li>
              ))}
            </ul>
          </div>

          <div className="rounded-2xl border border-emerald-200 bg-white p-6 shadow-sm">
            <h2 className="text-lg font-extrabold text-slate-900">BGOS Growth Engine Workflow</h2>
            <ul className="mt-4 space-y-3 text-sm text-slate-700">
              {page.workflows.map((wf, i) => (
                <li key={i} className="flex items-start gap-2.5">
                  <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                  <span>{wf}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>

        <div className="mt-10">
          <h2 className="text-2xl font-extrabold text-slate-900">
            Major {page.countryName} City Guides ({cities.length})
          </h2>
          <div className="mt-4 grid gap-3 sm:grid-cols-2 md:grid-cols-3">
            {cities.map((c) => (
              <a
                key={c.citySlug}
                href={`/local-seo/${c.countrySlug}/${c.citySlug}`}
                className="flex items-center justify-between rounded-xl border border-slate-200 bg-white p-4 font-bold text-slate-900 hover:border-emerald-500"
              >
                <span>Local SEO in {c.cityName}</span>
                <ArrowRight className="h-4 w-4 text-emerald-600" />
              </a>
            ))}
          </div>
        </div>

        <div className="mt-10">
          <h2 className="text-xl font-extrabold text-slate-900">High-Demand Industries</h2>
          <div className="mt-4 flex flex-wrap gap-2.5">
            {page.topIndustries.map((ind) => (
              <a
                key={ind.slug}
                href={`/industries/${ind.slug}`}
                className="rounded-full border border-slate-200 bg-white px-4 py-2 text-xs font-bold text-slate-800 hover:border-emerald-500"
              >
                {ind.label} →
              </a>
            ))}
          </div>
        </div>

        <div className="mt-10 space-y-4">
          <h2 className="text-2xl font-extrabold text-slate-900">
            {page.countryName} Local SEO FAQs
          </h2>
          {page.faqs.map((faq) => (
            <div key={faq.q} className="rounded-2xl border border-slate-200 bg-white p-5">
              <h3 className="text-base font-bold text-slate-900">{faq.q}</h3>
              <p className="mt-2 text-sm text-slate-600">{faq.a}</p>
            </div>
          ))}
        </div>
      </article>
    </BgosMarketingShell>
  );
}
