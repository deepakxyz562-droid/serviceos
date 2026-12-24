import { notFound } from 'next/navigation';
import { ArrowRight } from 'lucide-react';
import { BgosMarketingShell } from '@/components/bgos/bgos-marketing-shell';
import { CopyTemplateSnippetButton } from '@/components/bgos/bgos-templates-client';
import { BGOS_TEMPLATE_PACKS, findTemplatePackBySlug } from '@/lib/bgos-templates-seo';
import { buildBgosPageMetadata } from '@/lib/bgos-marketing-seo';

export async function generateStaticParams() {
  return BGOS_TEMPLATE_PACKS.map((pack) => ({ slug: pack.slug }));
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const pack = findTemplatePackBySlug(slug);
  if (!pack) {
    return buildBgosPageMetadata({
      title: 'Templates Not Found — BGOS',
      description: 'Free marketing templates for local businesses.',
      path: `/templates/${slug}`,
      noIndex: true,
    });
  }
  return buildBgosPageMetadata({
    title: `${pack.title} (Free Copy-Paste Scripts) — BGOS`,
    description: pack.description,
    path: `/templates/${pack.slug}`,
  });
}

export default async function BgosTemplatePackDetailPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const pack = findTemplatePackBySlug(slug);
  if (!pack) notFound();

  return (
    <BgosMarketingShell activePath="/templates" pageName={pack.title}>
      <article className="mx-auto max-w-5xl px-4 py-12 sm:px-6">
        <a href="/templates" className="text-xs font-bold uppercase tracking-wide text-emerald-700 hover:underline">
          ← All BGOS Template Packs
        </a>

        <div className="mt-4">
          <span className="inline-block rounded-full bg-emerald-100 px-3 py-1 text-xs font-bold uppercase tracking-wide text-emerald-800">
            {pack.category}
          </span>
          <h1 className="mt-3 text-3xl font-extrabold tracking-tight text-slate-900 sm:text-4xl">
            {pack.title}
          </h1>
          <p className="mt-2 max-w-3xl text-base text-slate-600">{pack.description}</p>
        </div>

        <div className="mt-5 flex flex-wrap gap-3">
          <a
            href={pack.relatedToolHref}
            className="inline-flex items-center gap-1.5 rounded-full bg-[#009F50] px-5 py-2.5 text-xs font-bold text-white hover:bg-emerald-700"
          >
            <span>{pack.relatedToolLabel}</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </a>
          {pack.relatedIndustryHref && pack.relatedIndustryLabel ? (
            <a
              href={pack.relatedIndustryHref}
              className="inline-flex items-center gap-1.5 rounded-full border border-slate-300 bg-white px-5 py-2.5 text-xs font-bold text-slate-800 hover:bg-slate-50"
            >
              <span>{pack.relatedIndustryLabel}</span>
            </a>
          ) : null}
        </div>

        <div className="mt-10 space-y-5">
          {pack.snippets.map((item) => (
            <div key={item.label} className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-lg font-extrabold text-slate-900">{item.label}</h2>
                  <p className="text-xs font-semibold text-emerald-700">Best for: {item.useCase}</p>
                </div>
                <CopyTemplateSnippetButton text={item.copyText} packSlug={pack.slug} />
              </div>
              <pre className="mt-4 whitespace-pre-wrap rounded-xl bg-slate-50 p-4 font-sans text-sm leading-relaxed text-slate-700">
                {item.copyText}
              </pre>
            </div>
          ))}
        </div>
      </article>
    </BgosMarketingShell>
  );
}
