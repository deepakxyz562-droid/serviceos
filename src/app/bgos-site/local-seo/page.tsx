import { ArrowRight, Globe, MapPin } from 'lucide-react';
import { BgosMarketingShell } from '@/components/bgos/bgos-marketing-shell';
import {
  BGOS_LOCATION_SEO_PAGES,
  getCitiesForCountry,
} from '@/lib/bgos-locations-seo';
import { buildBgosPageMetadata } from '@/lib/bgos-marketing-seo';

export const metadata = buildBgosPageMetadata({
  title: 'Local SEO Guides for India, Australia & USA Cities — BGOS',
  description:
    'Explore city-specific Google Business Profile ranking guides, WhatsApp & SMS conversion tips, and live Map Pack audit links across India, Australia, and the United States.',
  path: '/local-seo',
});

const COUNTRIES = BGOS_LOCATION_SEO_PAGES.filter((p) => !p.citySlug);

export default function BgosLocalSeoHubPage() {
  return (
    <BgosMarketingShell activePath="/local-seo" pageName="Local SEO by Country & City">
      <section className="mx-auto max-w-6xl px-4 py-14 sm:px-6">
        <div className="mx-auto max-w-3xl text-center">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-100 px-3 py-1 text-xs font-bold uppercase tracking-wide text-emerald-800">
            <Globe className="h-3.5 w-3.5" /> India · Australia · USA
          </span>
          <h1 className="mt-3 text-3xl font-extrabold tracking-tight text-slate-900 sm:text-4xl">
            Regional &amp; City-Level Google Maps SEO Playbooks
          </h1>
          <p className="mt-3 text-base text-slate-600">
            Discover hyper-local ranking strategies, preferred customer messaging workflows, and metro guides across 3 priority growth markets.
          </p>
        </div>

        <div className="mt-12 space-y-10">
          {COUNTRIES.map((country) => {
            const cities = getCitiesForCountry(country.countrySlug);
            return (
              <div
                key={country.countrySlug}
                className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm"
              >
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
                  <div>
                    <h2 className="text-2xl font-extrabold text-slate-900">
                      Local SEO in {country.countryName}
                    </h2>
                    <p className="mt-1 text-sm text-slate-600">{country.paymentAndMessagingTip}</p>
                  </div>
                  <a
                    href={`/local-seo/${country.countrySlug}`}
                    className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-4 py-2 text-xs font-bold text-emerald-800 hover:bg-emerald-100"
                  >
                    <span>Explore {country.countryName} Guide</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </a>
                </div>

                <div className="mt-5 grid gap-3 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
                  {cities.map((city) => (
                    <a
                      key={city.citySlug}
                      href={`/local-seo/${city.countrySlug}/${city.citySlug}`}
                      className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm font-bold text-slate-800 hover:border-emerald-500 hover:bg-emerald-50/50 hover:text-emerald-800"
                    >
                      <span className="inline-flex items-center gap-1.5">
                        <MapPin className="h-3.5 w-3.5 text-emerald-600" />
                        <span>{city.cityName}</span>
                      </span>
                      <ArrowRight className="h-3.5 w-3.5 text-slate-400" />
                    </a>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </BgosMarketingShell>
  );
}
