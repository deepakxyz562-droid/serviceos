import { ArrowRight } from 'lucide-react';
import { BgosMarketingShell } from '@/components/bgos/bgos-marketing-shell';
import { BGOS_BLOG_ARTICLES } from '@/lib/bgos-blog';
import { buildBgosPageMetadata } from '@/lib/bgos-marketing-seo';

export const metadata = buildBgosPageMetadata({
  title: 'Local SEO Playbook & Growth Guides — BGOS Blog',
  description:
    'Practical guides on Google Maps Top-3 rankings, 12-second review replies, geo-grid tracking, and Google Food Menu optimization for local businesses.',
  path: '/blog',
});

export default function BgosBlogIndexPage() {
  return (
    <BgosMarketingShell activePath="/blog" pageName="Local SEO Resources">
      <section className="mx-auto max-w-6xl px-4 py-14 sm:px-6">
        <div className="mx-auto max-w-3xl text-center">
          <span className="inline-block rounded-full bg-emerald-100 px-3 py-1 text-xs font-bold uppercase tracking-wide text-emerald-800">
            BGOS Local SEO Playbook
          </span>
          <h1 className="mt-3 text-3xl font-extrabold tracking-tight text-slate-900 sm:text-4xl">
            Actionable Google Maps &amp; Local Growth Guides
          </h1>
          <p className="mt-3 text-base text-slate-600">
            Learn how local businesses climb into the Top-3 Map Pack, reply faster to customer reviews, and convert local searchers.
          </p>
        </div>

        <div className="mt-10 grid gap-6 md:grid-cols-3">
          {BGOS_BLOG_ARTICLES.map((post) => (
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
                  <h2 className="text-lg font-bold leading-snug text-slate-900">{post.title}</h2>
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
      </section>
    </BgosMarketingShell>
  );
}
