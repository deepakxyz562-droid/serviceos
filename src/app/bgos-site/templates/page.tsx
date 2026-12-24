import { ArrowRight, Sparkles } from 'lucide-react';
import { BgosMarketingShell } from '@/components/bgos/bgos-marketing-shell';
import { BGOS_TEMPLATE_PACKS } from '@/lib/bgos-templates-seo';
import { buildBgosPageMetadata } from '@/lib/bgos-marketing-seo';

export const metadata = buildBgosPageMetadata({
  title: 'Free Local Business Marketing Templates — GBP, Reviews, WhatsApp & QR — BGOS',
  description:
    'Copy-paste templates for Google Business Profile posts, 5-star and 1-star review replies, counter QR standees, restaurants, salons, clinics, and festival promos.',
  path: '/templates',
});

export default function BgosTemplatesIndexPage() {
  return (
    <BgosMarketingShell activePath="/templates" pageName="BGOS Marketing Templates">
      <section className="mx-auto max-w-6xl px-4 py-14 sm:px-6">
        <div className="mx-auto max-w-3xl text-center">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-100 px-3 py-1 text-xs font-bold uppercase tracking-wide text-emerald-800">
            <Sparkles className="h-3.5 w-3.5" /> Free Copy-Paste Template Library
          </span>
          <h1 className="mt-3 text-3xl font-extrabold tracking-tight text-slate-900 sm:text-4xl">
            Free Templates for Google Posts, Review Replies &amp; WhatsApp
          </h1>
          <p className="mt-3 text-base text-slate-600">
            Proven templates built for local shops, clinics, restaurants, salons, and agencies—ready to copy free or automate inside BGOS.
          </p>
        </div>

        <div className="mt-10 grid gap-6 md:grid-cols-2 lg:grid-cols-3">
          {BGOS_TEMPLATE_PACKS.map((pack) => (
            <a
              key={pack.slug}
              href={`/templates/${pack.slug}`}
              className="group flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-6 shadow-sm transition-all hover:border-emerald-500 hover:shadow-md"
            >
              <div>
                <span className="inline-block rounded-full bg-emerald-50 px-3 py-1 text-xs font-bold text-emerald-700">
                  {pack.category} · {pack.snippets.length} Templates
                </span>
                <h2 className="mt-3 text-lg font-extrabold text-slate-900 group-hover:text-emerald-700">
                  {pack.title}
                </h2>
                <p className="mt-2 text-sm leading-relaxed text-slate-600">{pack.description}</p>
              </div>
              <div className="mt-5 inline-flex items-center gap-1.5 text-sm font-bold text-emerald-700">
                <span>Open Template Pack</span>
                <ArrowRight className="h-4 w-4" />
              </div>
            </a>
          ))}
        </div>
      </section>
    </BgosMarketingShell>
  );
}
