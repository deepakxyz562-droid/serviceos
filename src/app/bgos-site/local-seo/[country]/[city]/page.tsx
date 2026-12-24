import { notFound } from 'next/navigation';
import { ArrowRight, Check, MapPin } from 'lucide-react';
import { BgosMarketingShell } from '@/components/bgos/bgos-marketing-shell';
import {
  BGOS_LOCATION_SEO_PAGES,
  evaluateLocationQuality,
  findCityLocationSeo,
} from '@/lib/bgos-locations-seo';
import { buildBgosPlayStoreTrialUrl } from '@/lib/bgos-landing-locale';
import { buildBgosPageMetadata } from '@/lib/bgos-marketing-seo';

export async function generateStaticParams() {
  return BGOS_LOCATION_SEO_PAGES.filter((p) => Boolean(p.citySlug)).map((p) => ({
    country: p.countrySlug,
    city: p.citySlug!,
  }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ country: string; city: string }>;
}) {
  const { country, city } = await params;
  const page = findCityLocationSeo(country, city);
  if (!page) {
    return buildBgosPageMetadata({
      title: 'City Not Found — BGOS',
      description: 'City-level Local SEO guide.',
      path: `/local-seo/${country}/${city}`,
      noIndex: true,
    });
  }
  const quality = evaluateLocationQuality(page);
  return buildBgosPageMetadata({
    title: page.targetTitle,
    description: page.metaDescription,
    path: `/local-seo/${page.countrySlug}/${page.citySlug}`,
    noIndex: !quality.indexable,
  });
}

export default async function BgosCityLocationPage({
  params,
}: {
  params: Promise<{ country: string; city: string }>;
}) {
  const { country, city } = await params;
  const page = findCityLocationSeo(country, city);
  if (!page || !page.cityName) notFound();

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
      pageName={`Local SEO in ${page.cityName}`}
      extraSchemas={[faqSchema]}
    >
      <article className="mx-auto max-w-5xl px-4 py-12 sm:px-6">
        <div className="flex flex-wrap items-center gap-2 text-xs font-bold uppercase tracking-wide text-emerald-700">
          <a href="/local-seo" className="hover:underline">Local SEO</a>
          <span>/</span>
          <a href={`/local-seo/${page.countrySlug}`} className="hover:underline">
            {page.countryName}
          </a>
          <span>/</span>
          <span className="text-slate-500">{page.cityName}</span>
        </div>

        <h1 className="mt-4 text-3xl font-extrabold tracking-tight text-slate-900 sm:text-5xl">
          Google Business Profile &amp; Local SEO in {page.cityName}
        </h1>
        <p className="mt-4 max-w-3xl text-lg leading-relaxed text-slate-600">
          {page.metaDescription}
        </p>

        <div className="mt-6 flex flex-wrap gap-3">
          <a
            href="/tools/gbp-audit"
            className="inline-flex items-center gap-2 rounded-full bg-[#009F50] px-6 py-3 text-sm font-bold text-white shadow-sm hover:bg-emerald-700"
          >
            <span>Audit Your {page.cityName} Listing Free</span>
            <ArrowRight className="h-4 w-4" />
          </a>
          <a
            href={buildBgosPlayStoreTrialUrl({ plan: 'growth', source: `city_${page.citySlug}` })}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-2 rounded-full border border-slate-300 bg-white px-6 py-3 text-sm font-bold text-slate-800 hover:bg-slate-50"
          >
            <span>Start 7-Day Free Trial</span>
          </a>
        </div>

        <div className="mt-6 rounded-xl border border-emerald-200 bg-emerald-50/70 px-4 py-3 text-sm font-semibold text-emerald-900">
          {page.paymentAndMessagingTip}
        </div>

        <div className="mt-8 grid gap-6 md:grid-cols-2">
          <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
            <h2 className="text-lg font-extrabold text-slate-900">
              {page.cityName} Search &amp; Neighborhood Signals
            </h2>
            <ul className="mt-4 space-y-3 text-sm text-slate-700">
              {page.localInsights.map((ins, i) => (
                <li key={i} className="flex items-start gap-2.5">
                  <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                  <span>{ins}</span>
                </li>
              ))}
            </ul>
          </section>

          <section className="rounded-2xl border border-emerald-200 bg-white p-6 shadow-sm">
            <h2 className="text-lg font-extrabold text-slate-900">
              How {page.cityName} Storefronts Win Top-3 Ranks
            </h2>
            <ul className="mt-4 space-y-3 text-sm text-slate-700">
              {page.workflows.map((wf, i) => (
                <li key={i} className="flex items-start gap-2.5">
                  <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                  <span>{wf}</span>
                </li>
              ))}
            </ul>
          </section>
        </div>

        <div className="mt-10 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <h2 className="text-lg font-extrabold text-slate-900">
            Key {page.cityName} Suburbs &amp; Commercial Corridors
          </h2>
          <div className="mt-3 flex flex-wrap gap-2">
            {page.suburbsOrDistricts.map((suburb) => (
              <span
                key={suburb}
                className="rounded-lg bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-700"
              >
                {suburb}
              </span>
            ))}
          </div>

          <h3 className="mt-6 text-sm font-extrabold uppercase tracking-wide text-slate-700">
            Top Local Industries in {page.cityName}
          </h3>
          <div className="mt-2.5 flex flex-wrap gap-2.5">
            {page.topIndustries.map((ind) => (
              <a
                key={ind.slug}
                href={`/industries/${ind.slug}`}
                className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-3.5 py-1.5 text-xs font-bold text-emerald-800 hover:bg-emerald-100"
              >
                <span>{ind.label}</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </a>
            ))}
          </div>
        </div>

        <section className="mt-10 space-y-4">
          <h2 className="text-2xl font-extrabold text-slate-900">
            {page.cityName} Local SEO FAQs
          </h2>
          {page.faqs.map((faq) => (
            <div key={faq.q} className="rounded-2xl border border-slate-200 bg-white p-5">
              <h3 className="text-base font-bold text-slate-900">{faq.q}</h3>
              <p className="mt-2 text-sm text-slate-600">{faq.a}</p>
            </div>
          ))}
        </section>
      </article>
    </BgosMarketingShell>
  );
}
