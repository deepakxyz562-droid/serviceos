import { notFound } from 'next/navigation';
import { BgosMarketingShell } from '@/components/bgos/bgos-marketing-shell';
import {
  BGOS_BLOG_ARTICLES,
  getBgosBlogBySlug,
  getBgosFeatureSeriesArticleByDay,
} from '@/lib/bgos-blog';
import { buildBgosPlayStoreTrialUrl } from '@/lib/bgos-landing-locale';
import { buildBgosPageMetadata } from '@/lib/bgos-marketing-seo';

export async function generateStaticParams() {
  return BGOS_BLOG_ARTICLES.map((a) => ({ slug: a.slug }));
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const article = getBgosBlogBySlug(slug);
  if (!article) {
    return buildBgosPageMetadata({
      title: 'Guide Not Found — BGOS Blog',
      description: 'BGOS Local SEO guides.',
      path: `/blog/${slug}`,
    });
  }
  return buildBgosPageMetadata({
    title: `${article.title} — BGOS Blog`,
    description: article.excerpt,
    path: `/blog/${article.slug}`,
  });
}

export default async function BgosBlogArticlePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const article = getBgosBlogBySlug(slug);
  if (!article) notFound();

  const nextSeriesArticle =
    typeof article.seriesDay === 'number'
      ? getBgosFeatureSeriesArticleByDay(article.seriesDay + 1)
      : undefined;

  const articleSchema = {
    '@context': 'https://schema.org',
    '@type': 'Article',
    headline: article.title,
    description: article.excerpt,
    datePublished: article.publishedAt,
    publisher: {
      '@type': 'Organization',
      name: 'BGOS',
      url: 'https://bgos.site',
    },
  };

  return (
    <BgosMarketingShell
      activePath="/blog"
      pageName={article.title}
      extraSchemas={[articleSchema]}
    >
      <article className="mx-auto max-w-3xl px-4 py-12 sm:px-6">
        <a href="/blog" className="text-xs font-bold uppercase tracking-wide text-emerald-700 hover:underline">
          ← All BGOS Guides &amp; Updates
        </a>
        <div className="mt-4 flex flex-wrap items-center gap-2 text-xs font-bold uppercase tracking-wide text-slate-500">
          <span className="rounded-full bg-emerald-100 px-3 py-1 text-emerald-800">
            {article.seriesDay && article.seriesTotal
              ? `Meet BGOS ${article.seriesDay}/${article.seriesTotal}`
              : article.category}
          </span>
          <span>{article.readTime}</span>
          <span>· {article.publishedAt}</span>
        </div>

        <h1 className="mt-4 text-3xl font-extrabold tracking-tight text-slate-900 sm:text-4xl">
          {article.title}
        </h1>
        <p className="mt-4 text-lg leading-relaxed text-slate-600">{article.excerpt}</p>

        {article.whereToFind ? (
          <div className="mt-6 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-800">
            <span className="font-bold text-slate-900">Where to find it: </span>
            <span>{article.whereToFind}</span>
          </div>
        ) : null}

        {article.whatsNewSummary && article.whatsNewSummary.length > 0 ? (
          <div className="mt-8 rounded-2xl border border-sky-200 bg-sky-50/70 p-5">
            <h2 className="text-sm font-extrabold uppercase tracking-wide text-sky-900">
              In Short, What&apos;s New in BGOS
            </h2>
            <ul className="mt-3 space-y-2 text-sm text-slate-800">
              {article.whatsNewSummary.map((item) => (
                <li key={item} className="flex items-start gap-2">
                  <span className="font-bold text-sky-700">•</span>
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        <div className="mt-8 rounded-2xl border border-emerald-200 bg-emerald-50/70 p-5">
          <h2 className="text-sm font-extrabold uppercase tracking-wide text-emerald-900">
            Key Takeaways
          </h2>
          <ul className="mt-3 space-y-2 text-sm text-slate-800">
            {article.takeaways.map((point) => (
              <li key={point} className="flex items-start gap-2">
                <span className="font-bold text-emerald-700">✓</span>
                <span>{point}</span>
              </li>
            ))}
          </ul>
        </div>

        <div className="mt-8 space-y-7">
          {article.sections.map((section) => (
            <section key={section.heading} className="space-y-2.5">
              <h2 className="text-xl font-bold text-slate-900">{section.heading}</h2>
              <p className="text-base leading-relaxed text-slate-700">{section.body}</p>
              {section.whyWeBuiltIt ? (
                <p className="text-sm leading-relaxed text-slate-600">
                  <strong className="text-slate-900">Why we built it: </strong>
                  {section.whyWeBuiltIt}
                </p>
              ) : null}
              {section.whereToFind ? (
                <p className="text-xs font-semibold uppercase tracking-wide text-emerald-700">
                  Where to find it: {section.whereToFind}
                </p>
              ) : null}
            </section>
          ))}
        </div>

        {article.alsoNew && article.alsoNew.length > 0 ? (
          <div className="mt-8 rounded-2xl border border-slate-200 bg-slate-50 p-5">
            <h2 className="text-sm font-extrabold uppercase tracking-wide text-slate-900">
              Also New
            </h2>
            <ul className="mt-3 space-y-2 text-sm text-slate-700">
              {article.alsoNew.map((item) => (
                <li key={item} className="flex items-start gap-2">
                  <span className="font-bold text-emerald-700">+</span>
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        {nextSeriesArticle ? (
          <div className="mt-8 rounded-xl border border-emerald-200 bg-white p-4 shadow-sm">
            <div className="text-xs font-bold uppercase tracking-wide text-emerald-700">
              Next in the Meet BGOS Series
            </div>
            <a
              href={`/blog/${nextSeriesArticle.slug}`}
              className="mt-1 block text-base font-bold text-slate-900 hover:text-emerald-700 hover:underline"
            >
              {nextSeriesArticle.title} →
            </a>
          </div>
        ) : null}

        <div className="mt-12 rounded-2xl bg-slate-900 p-7 text-white">
          <h2 className="text-xl font-extrabold">Put This Playbook on Autopilot With BGOS</h2>
          <p className="mt-2 text-sm text-slate-300">
            Track neighborhood Geo-Grid rankings, automate 12-second review replies, and sync your Google listing free for 7 days.
          </p>
          <div className="mt-5 flex flex-wrap gap-3">
            <a
              href={buildBgosPlayStoreTrialUrl({ plan: 'growth', source: 'blog_article_cta' })}
              target="_blank"
              rel="noopener noreferrer"
              className="rounded-full bg-[#009F50] px-5 py-2.5 text-sm font-bold text-white hover:bg-emerald-600"
            >
              Start 7-Day Free Trial →
            </a>
            <a
              href="/tools"
              className="rounded-full border border-slate-600 px-5 py-2.5 text-sm font-bold text-white hover:bg-slate-800"
            >
              Try Free Browser Tools
            </a>
          </div>
        </div>
      </article>
    </BgosMarketingShell>
  );
}
