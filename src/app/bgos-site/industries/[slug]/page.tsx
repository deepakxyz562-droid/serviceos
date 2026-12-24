import { notFound } from 'next/navigation';
import { ArrowRight, Check, Layers, MessageSquareHeart, Sparkles } from 'lucide-react';
import { BgosMarketingShell } from '@/components/bgos/bgos-marketing-shell';
import {
  BGOS_INDUSTRY_SEO_PAGES,
  evaluateIndustryQuality,
  findIndustrySeoBySlug,
} from '@/lib/bgos-industries-seo';
import { buildBgosPlayStoreTrialUrl } from '@/lib/bgos-landing-locale';
import { buildBgosPageMetadata } from '@/lib/bgos-marketing-seo';

export async function generateStaticParams() {
  return BGOS_INDUSTRY_SEO_PAGES.map((item) => ({ slug: item.slug }));
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const industry = findIndustrySeoBySlug(slug);
  if (!industry) {
    return buildBgosPageMetadata({
      title: 'Industry Not Found — BGOS',
      description: 'Local SEO & AI growth workflows for local businesses.',
      path: `/industries/${slug}`,
      noIndex: true,
    });
  }
  const quality = evaluateIndustryQuality(industry);
  return buildBgosPageMetadata({
    title: industry.targetTitle,
    description: industry.metaDescription,
    path: `/industries/${industry.slug}`,
    noIndex: !quality.indexable,
  });
}

export default async function BgosIndustryDetailPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const industry = findIndustrySeoBySlug(slug);
  if (!industry) notFound();

  const softwareSchema = {
    '@context': 'https://schema.org',
    '@type': 'SoftwareApplication',
    name: `BGOS for ${industry.name}`,
    applicationCategory: 'BusinessApplication',
    operatingSystem: 'Web, Android, iOS',
    description: industry.metaDescription,
  };

  const faqSchema = {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: industry.faqs.map((faq) => ({
      '@type': 'Question',
      name: faq.q,
      acceptedAnswer: {
        '@type': 'Answer',
        text: faq.a,
      },
    })),
  };

  const related = BGOS_INDUSTRY_SEO_PAGES.filter(
    (p) => p.slug !== industry.slug && p.sectorGroup === industry.sectorGroup,
  ).slice(0, 4);

  return (
    <BgosMarketingShell
      activePath="/industries"
      pageName={industry.name}
      extraSchemas={[softwareSchema, faqSchema]}
    >
      <article className="mx-auto max-w-5xl px-4 py-12 sm:px-6">
        <a href="/industries" className="text-xs font-bold uppercase tracking-wide text-emerald-700 hover:underline">
          ← All 30 Local Business Industries
        </a>

        <div className="mt-4 flex flex-wrap items-center gap-2">
          <span className="rounded-full bg-emerald-100 px-3 py-1 text-xs font-bold uppercase tracking-wide text-emerald-800">
            {industry.sectorGroup}
          </span>
          <span className="rounded-full border border-slate-200 bg-white px-3 py-1 text-xs font-semibold text-slate-600">
            Primary GBP Category: {industry.primaryGbpCategory}
          </span>
        </div>

        <h1 className="mt-4 text-3xl font-extrabold tracking-tight text-slate-900 sm:text-5xl">
          Google Maps SEO &amp; AI Growth for {industry.name}
        </h1>
        <p className="mt-4 max-w-3xl text-lg leading-relaxed text-slate-600">
          {industry.metaDescription}
        </p>

        <div className="mt-6 flex flex-wrap gap-3">
          <a
            href="/tools/gbp-audit"
            className="inline-flex items-center gap-2 rounded-full bg-[#009F50] px-6 py-3 text-sm font-bold text-white shadow-sm hover:bg-emerald-700"
          >
            <span>Run Free GBP Audit</span>
            <ArrowRight className="h-4 w-4" />
          </a>
          <a
            href={buildBgosPlayStoreTrialUrl({ plan: 'growth', source: `industry_${industry.slug}` })}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-2 rounded-full border border-slate-300 bg-white px-6 py-3 text-sm font-bold text-slate-800 hover:bg-slate-50"
          >
            <span>Start 7-Day Free Trial</span>
          </a>
        </div>

        {/* Recommended Categories & Workflow */}
        <div className="mt-10 rounded-2xl border border-emerald-200 bg-emerald-50/60 p-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-emerald-800">
              <Layers className="h-4 w-4" /> Recommended Google Business Profile Setup
            </span>
            <a href="/tools/category-finder" className="text-xs font-bold text-emerald-700 hover:underline">
              Explore Category Finder →
            </a>
          </div>
          <div className="mt-4 grid gap-4 md:grid-cols-2">
            <div className="rounded-xl bg-white p-4">
              <div className="text-[11px] font-bold uppercase text-slate-400">Primary + Secondary Categories</div>
              <div className="mt-1 text-base font-extrabold text-slate-900">
                {industry.primaryGbpCategory}
              </div>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {industry.secondaryGbpCategories.map((cat) => (
                  <span key={cat} className="rounded-md bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-700">
                    + {cat}
                  </span>
                ))}
              </div>
            </div>
            <div className="rounded-xl bg-white p-4">
              <div className="text-[11px] font-bold uppercase text-slate-400">Recommended BGOS Conversion Flow</div>
              <div className="mt-1 text-base font-extrabold text-emerald-800">
                {industry.recommendedWorkflow}
              </div>
              <p className="mt-1.5 text-xs text-slate-600">
                Adapts automatically inside BGOS web, mobile app, and WhatsApp Growth Concierge.
              </p>
            </div>
          </div>
        </div>

        {/* Problems vs BGOS Workflows */}
        <div className="mt-10 grid gap-6 md:grid-cols-2">
          <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
            <h2 className="text-lg font-extrabold text-slate-900">
              Why {industry.name} Lose Local Map Leads
            </h2>
            <ul className="mt-4 space-y-3 text-sm leading-relaxed text-slate-700">
              {industry.problems.map((prob, i) => (
                <li key={i} className="flex items-start gap-2.5">
                  <span className="mt-0.5 font-bold text-rose-600">✕</span>
                  <span>{prob}</span>
                </li>
              ))}
            </ul>
          </section>

          <section className="rounded-2xl border border-emerald-200 bg-white p-6 shadow-sm">
            <h2 className="text-lg font-extrabold text-slate-900">
              How BGOS Automates Growth on Autopilot
            </h2>
            <ul className="mt-4 space-y-3 text-sm leading-relaxed text-slate-700">
              {industry.workflows.map((wf, i) => (
                <li key={i} className="flex items-start gap-2.5">
                  <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                  <span>{wf}</span>
                </li>
              ))}
            </ul>
          </section>
        </div>

        {/* Ready-to-Use Examples */}
        <div className="mt-10 grid gap-6 md:grid-cols-2">
          <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
            <div className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-emerald-700">
              <MessageSquareHeart className="h-4 w-4" /> Sample AI Google Review Reply
            </div>
            <p className="mt-3 rounded-xl bg-slate-50 p-4 text-sm italic leading-relaxed text-slate-700">
              &ldquo;{industry.sampleReviewReply}&rdquo;
            </p>
            <a href="/tools/review-reply-generator" className="mt-3 inline-block text-xs font-bold text-emerald-700 hover:underline">
              Try Free AI Review Reply Generator →
            </a>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
            <div className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-emerald-700">
              <Sparkles className="h-4 w-4" /> Sample Weekly Google Business Post
            </div>
            <p className="mt-3 rounded-xl bg-slate-50 p-4 text-sm leading-relaxed text-slate-700">
              {industry.sampleGbpPost}
            </p>
            <a href="/tools/post-generator" className="mt-3 inline-block text-xs font-bold text-emerald-700 hover:underline">
              Create Custom GBP Posts Free →
            </a>
          </div>
        </div>

        {/* FAQs */}
        <section className="mt-12">
          <h2 className="text-2xl font-extrabold text-slate-900">
            Frequently Asked Questions for {industry.name}
          </h2>
          <div className="mt-5 space-y-4">
            {industry.faqs.map((faq) => (
              <div key={faq.q} className="rounded-2xl border border-slate-200 bg-white p-5">
                <h3 className="text-base font-bold text-slate-900">{faq.q}</h3>
                <p className="mt-2 text-sm leading-relaxed text-slate-600">{faq.a}</p>
              </div>
            ))}
          </div>
        </section>

        {/* Internal Cross-Links */}
        <div className="mt-12 rounded-2xl bg-slate-900 p-6 text-white">
          <div className="text-xs font-bold uppercase tracking-wider text-emerald-400">
            Free Tools &amp; Local Guides
          </div>
          <div className="mt-4 flex flex-wrap gap-2.5 text-xs font-semibold">
            <a href="/tools/seo-checker" className="rounded-full bg-slate-800 px-3.5 py-1.5 hover:bg-slate-700">
              Website SEO Checker
            </a>
            <a href="/tools/local-rank-checker" className="rounded-full bg-slate-800 px-3.5 py-1.5 hover:bg-slate-700">
              Map Rank Checker
            </a>
            <a href="/tools/review-link-generator" className="rounded-full bg-slate-800 px-3.5 py-1.5 hover:bg-slate-700">
              Review QR Generator
            </a>
            <a href="/tools/google-rating-calculator" className="rounded-full bg-slate-800 px-3.5 py-1.5 hover:bg-slate-700">
              Google Rating Calculator
            </a>
            <a href="/tools/festival-marketing-calendar" className="rounded-full bg-slate-800 px-3.5 py-1.5 hover:bg-slate-700">
              365-Day Festival Calendar
            </a>
            <a href="/templates" className="rounded-full bg-slate-800 px-3.5 py-1.5 hover:bg-slate-700">
              Marketing Templates
            </a>
            <a href="/local-seo/india" className="rounded-full bg-slate-800 px-3.5 py-1.5 hover:bg-slate-700">
              Local SEO India
            </a>
            <a href="/local-seo/australia" className="rounded-full bg-slate-800 px-3.5 py-1.5 hover:bg-slate-700">
              Local SEO Australia
            </a>
            <a href="/local-seo/usa" className="rounded-full bg-slate-800 px-3.5 py-1.5 hover:bg-slate-700">
              Local SEO USA
            </a>
          </div>
        </div>

        {related.length > 0 && (
          <div className="mt-10">
            <h2 className="text-lg font-extrabold text-slate-900">Related Local Trades</h2>
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              {related.map((rel) => (
                <a
                  key={rel.slug}
                  href={`/industries/${rel.slug}`}
                  className="rounded-xl border border-slate-200 bg-white p-4 hover:border-emerald-500"
                >
                  <div className="text-xs font-bold text-emerald-700">{rel.primaryGbpCategory}</div>
                  <div className="mt-1 text-sm font-extrabold text-slate-900">{rel.name}</div>
                </a>
              ))}
            </div>
          </div>
        )}
      </article>
    </BgosMarketingShell>
  );
}
