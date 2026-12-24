import { ArrowRight, Layers } from 'lucide-react';
import { BgosMarketingShell } from '@/components/bgos/bgos-marketing-shell';
import { BGOS_INDUSTRY_SEO_PAGES } from '@/lib/bgos-industries-seo';
import { buildBgosPageMetadata } from '@/lib/bgos-marketing-seo';

export const metadata = buildBgosPageMetadata({
  title: '30+ Local Business Industries Powered by BGOS AI',
  description:
    'Explore tailored Google Maps SEO playbooks, review reply examples, GBP category setups, and WhatsApp workflows for plumbers, dentists, restaurants, salons, coaching centers, and more.',
  path: '/industries',
});

const GROUPS = Array.from(new Set(BGOS_INDUSTRY_SEO_PAGES.map((p) => p.sectorGroup)));

export default function BgosIndustriesPage() {
  return (
    <BgosMarketingShell activePath="/industries" pageName="Industries">
      <section className="mx-auto max-w-6xl px-4 py-14 sm:px-6">
        <div className="mx-auto max-w-3xl text-center">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-100 px-3 py-1 text-xs font-bold uppercase tracking-wide text-emerald-800">
            <Layers className="h-3.5 w-3.5" /> {BGOS_INDUSTRY_SEO_PAGES.length} Industry Playbooks · 4,000+ GBP Categories Supported
          </span>
          <h1 className="mt-3 text-3xl font-extrabold tracking-tight text-slate-900 sm:text-4xl">
            Tailored Local SEO &amp; Growth Workflows for Every Trade
          </h1>
          <p className="mt-3 text-base text-slate-600">
            Pick your business category below to inspect winning Google Business categories, sample review replies, GBP post copy, and automated conversion workflows.
          </p>
        </div>

        <div className="mt-12 space-y-12">
          {GROUPS.map((group) => {
            const items = BGOS_INDUSTRY_SEO_PAGES.filter((p) => p.sectorGroup === group);
            return (
              <div key={group}>
                <h2 className="text-xl font-extrabold text-slate-900">{group}</h2>
                <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {items.map((item) => (
                    <a
                      key={item.slug}
                      href={`/industries/${item.slug}`}
                      className="group flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition-all hover:border-emerald-500 hover:shadow-md"
                    >
                      <div>
                        <span className="inline-block rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-bold text-emerald-700">
                          {item.primaryGbpCategory}
                        </span>
                        <h3 className="mt-2.5 text-lg font-bold text-slate-900 group-hover:text-emerald-700">
                          {item.name}
                        </h3>
                        <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
                          {item.recommendedWorkflow}
                        </p>
                      </div>
                      <div className="mt-4 inline-flex items-center gap-1 text-xs font-bold text-emerald-700">
                        <span>View Playbook</span>
                        <ArrowRight className="h-3.5 w-3.5" />
                      </div>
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
