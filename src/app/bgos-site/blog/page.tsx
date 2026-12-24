import { ArrowRight } from 'lucide-react';
import { BgosMarketingShell } from '@/components/bgos/bgos-marketing-shell';
import {
  BGOS_BLOG_ARTICLES,
  getBgosFeatureSeriesArticles,
  getBgosResearchStudyArticles,
  getBgosWhatsNewArticles,
} from '@/lib/bgos-blog';
import { buildBgosPageMetadata } from '@/lib/bgos-marketing-seo';

export const metadata = buildBgosPageMetadata({
  title: 'Local SEO Playbook, Research Studies & Feature Guides — BGOS Blog',
  description:
    'Original local SEO research studies, daily BGOS feature playbooks, product release updates, and practical guides on Google Maps Top-3 rankings and review replies.',
  path: '/blog',
});

export default function BgosBlogIndexPage() {
  const whatsNewPosts = getBgosWhatsNewArticles();
  const researchStudies = getBgosResearchStudyArticles();
  const seriesPosts = getBgosFeatureSeriesArticles();
  const evergreenPosts = BGOS_BLOG_ARTICLES.filter(
    (p) => !p.isWhatsNew && !p.isResearchStudy && typeof p.seriesDay !== 'number',
  );

  return (
    <BgosMarketingShell activePath="/blog" pageName="Local SEO Resources">
      <section className="mx-auto max-w-6xl px-4 py-14 sm:px-6">
        <div className="mx-auto max-w-3xl text-center">
          <span className="inline-block rounded-full bg-emerald-100 px-3 py-1 text-xs font-bold uppercase tracking-wide text-emerald-800">
            BGOS Local Growth Playbook
          </span>
          <h1 className="mt-3 text-3xl font-extrabold tracking-tight text-slate-900 sm:text-4xl">
            Product Updates, Feature Playbooks &amp; Google Maps Guides
          </h1>
          <p className="mt-3 text-base text-slate-600">
            Step-by-step walkthroughs for every BGOS feature—plus release updates and strategies to win the Top-3 Map Pack.
          </p>
        </div>

        {whatsNewPosts.length > 0 ? (
          <div className="mt-10 space-y-4">
            {whatsNewPosts.map((post) => (
              <article
                key={post.slug}
                className="overflow-hidden rounded-2xl border border-emerald-200 bg-gradient-to-br from-slate-900 to-slate-800 p-6 text-white shadow-sm sm:p-8"
              >
                <div className="flex flex-wrap items-center gap-2 text-xs font-bold uppercase tracking-wider text-emerald-400">
                  <span className="rounded-full bg-emerald-500/20 px-2.5 py-0.5">{post.accentLabel}</span>
                  <span>{post.readTime}</span>
                  <span>· {post.publishedAt}</span>
                </div>
                <h2 className="mt-3 text-2xl font-extrabold tracking-tight sm:text-3xl">{post.title}</h2>
                <p className="mt-2 max-w-3xl text-sm leading-relaxed text-slate-300">{post.excerpt}</p>
                <div className="mt-5">
                  <a
                    href={`/blog/${post.slug}`}
                    className="inline-flex items-center gap-1.5 rounded-full bg-[#009F50] px-5 py-2 text-sm font-bold text-white hover:bg-emerald-600"
                  >
                    <span>Read Release Digest</span>
                    <ArrowRight className="h-4 w-4" />
                  </a>
                </div>
              </article>
            ))}
          </div>
        ) : null}

        {researchStudies.length > 0 ? (
          <div className="mt-14">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="text-2xl font-extrabold text-slate-900">
                Exclusive Local SEO &amp; Commerce Research Studies
              </h2>
              <a href="/marketing-dictionary" className="text-xs font-bold text-emerald-700 hover:underline">
                Explore Marketing Dictionary →
              </a>
            </div>
            <div className="mt-6 grid gap-6 md:grid-cols-2">
              {researchStudies.map((post) => (
                <article
                  key={post.slug}
                  className="flex flex-col justify-between overflow-hidden rounded-2xl border border-emerald-200 bg-white p-6 shadow-sm"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="rounded-full bg-emerald-100 px-3 py-1 text-xs font-bold text-emerald-800">
                        {post.accentLabel} · {post.readTime}
                      </span>
                      {post.studyStat ? (
                        <span className="text-xl font-black text-emerald-700">{post.studyStat}</span>
                      ) : null}
                    </div>
                    <h3 className="mt-3 text-lg font-extrabold leading-snug text-slate-900">
                      {post.title}
                    </h3>
                    <p className="mt-2 text-sm leading-relaxed text-slate-600">{post.excerpt}</p>
                  </div>
                  <div className="mt-4 pt-2">
                    <a
                      href={`/blog/${post.slug}`}
                      className="inline-flex items-center gap-1.5 text-sm font-bold text-emerald-700 hover:underline"
                    >
                      <span>Read Full Research Study</span>
                      <ArrowRight className="h-4 w-4" />
                    </a>
                  </div>
                </article>
              ))}
            </div>
          </div>
        ) : null}

        {seriesPosts.length > 0 ? (
          <div className="mt-14">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="text-2xl font-extrabold text-slate-900">
                Meet BGOS: 10-Day Feature Playbook
              </h2>
              <span className="text-xs font-bold uppercase tracking-wide text-emerald-700">
                1 Feature Per Day
              </span>
            </div>
            <div className="mt-6 grid gap-6 md:grid-cols-2 lg:grid-cols-3">
              {seriesPosts.map((post) => (
                <article
                  key={post.slug}
                  className="flex flex-col justify-between overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"
                >
                  <div>
                    <div className="bg-slate-900 p-5 text-white">
                      <div className="text-[11px] font-bold uppercase tracking-wider text-emerald-400">
                        {post.category} · {post.readTime}
                      </div>
                      <div className="mt-2 text-lg font-extrabold">{post.accentLabel}</div>
                    </div>
                    <div className="p-5">
                      <h3 className="text-lg font-bold leading-snug text-slate-900">{post.title}</h3>
                      <p className="mt-2 text-sm leading-relaxed text-slate-600">{post.excerpt}</p>
                    </div>
                  </div>
                  <div className="px-5 pb-5">
                    <a
                      href={`/blog/${post.slug}`}
                      className="inline-flex items-center gap-1.5 text-sm font-bold text-emerald-700 hover:underline"
                    >
                      <span>Read Playbook</span>
                      <ArrowRight className="h-4 w-4" />
                    </a>
                  </div>
                </article>
              ))}
            </div>
          </div>
        ) : null}

        <div className="mt-14">
          <h2 className="text-2xl font-extrabold text-slate-900">Evergreen Local SEO Guides</h2>
          <div className="mt-6 grid gap-6 md:grid-cols-3">
            {evergreenPosts.map((post) => (
              <article
                key={post.slug}
                className="flex flex-col justify-between overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"
              >
                <div>
                  <div className="bg-slate-900 p-5 text-white">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-emerald-400">
                      {post.category} · {post.readTime}
                    </div>
                    <div className="mt-2 text-lg font-extrabold">{post.accentLabel}</div>
                  </div>
                  <div className="p-5">
                    <h3 className="text-lg font-bold leading-snug text-slate-900">{post.title}</h3>
                    <p className="mt-2 text-sm leading-relaxed text-slate-600">{post.excerpt}</p>
                  </div>
                </div>
                <div className="px-5 pb-5">
                  <a
                    href={`/blog/${post.slug}`}
                    className="inline-flex items-center gap-1.5 text-sm font-bold text-emerald-700 hover:underline"
                  >
                    <span>Read Guide</span>
                    <ArrowRight className="h-4 w-4" />
                  </a>
                </div>
              </article>
            ))}
          </div>
        </div>
      </section>
    </BgosMarketingShell>
  );
}
