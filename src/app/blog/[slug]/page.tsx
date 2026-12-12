import type { Metadata } from "next";
import { notFound } from "next/navigation";
import Link from "next/link";
import { ArrowLeft, Calendar, Clock, Tag } from "lucide-react";
import { CornerstoneLayout } from "@/components/seo/cornerstone-layout";
import { StructuredData } from "@/components/seo/structured-data";
import { BlogCard } from "@/components/blog/blog-card";
import { getPost, getAllSlugs, getRelatedPosts, blogPostUrl, formatBlogDate } from "@/lib/blog";
import { getCmsPostBySlug, extractMarkdownHeadings } from "@/lib/blog-cms";
import { getBlogPostingSchema } from "@/lib/seo/schemas";
import { MDXRemote } from "next-mdx-remote/rsc";
import remarkGfm from "remark-gfm";
import rehypeSlug from "rehype-slug";
import rehypeAutolinkHeadings from "rehype-autolink-headings";

/**
 * Pre-render all blog posts at build time for fastest delivery + full SEO.
 * New articles added as MDX files are picked up automatically on next build.
 */
export const dynamicParams = true;

export function generateStaticParams() {
  return getAllSlugs().map((slug) => ({ slug }));
}

/**
 * Per-post metadata — title, description, canonical, OG, Twitter, keywords.
 * This is what Google + social scrapers see for each article.
 */
export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const staticPost = getPost(slug);
  const cmsPost = staticPost ? null : await getCmsPostBySlug(slug);
  if (!staticPost && !cmsPost) return { title: "Article not found" };

  const title = staticPost ? staticPost.title : cmsPost!.title;
  const description = staticPost ? staticPost.description : cmsPost!.description;
  const date = staticPost ? staticPost.date : cmsPost!.publishedAt;
  const author = staticPost ? staticPost.author : cmsPost!.authorName;
  const category = staticPost ? staticPost.category : cmsPost!.category;
  const keywords = staticPost ? staticPost.keywords : [cmsPost!.category, "BGOS", "Google Business Profile"];

  const url = blogPostUrl(slug);
  return {
    title: `${title} | BGOS & Fieseros Blog`,
    description,
    keywords,
    alternates: { canonical: url },
    openGraph: {
      title,
      description,
      url,
      siteName: "Fieseros",
      type: "article",
      publishedTime: date,
      authors: [author],
      tags: [category],
      ...(staticPost?.coverImage ? { images: [{ url: staticPost.coverImage, width: 1200, height: 630, alt: title }] } : {}),
    },
    twitter: {
      card: staticPost?.coverImage ? "summary_large_image" : "summary",
      title,
      description,
      ...(staticPost?.coverImage ? { images: [staticPost.coverImage] } : {}),
    },
    robots: { index: true, follow: true },
  };
}

export default async function BlogPostPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const staticPost = getPost(slug);
  const cmsPost = staticPost ? null : await getCmsPostBySlug(slug);

  if (!staticPost && !cmsPost) {
    notFound();
  }

  const post = staticPost || {
    slug: cmsPost!.slug,
    title: cmsPost!.title,
    description: cmsPost!.description,
    category: cmsPost!.category,
    date: cmsPost!.publishedAt,
    readTime: cmsPost!.readTime,
    author: cmsPost!.authorName,
    keywords: [cmsPost!.category, "BGOS", "Google Business Profile"],
    coverImage: undefined,
    content: cmsPost!.content,
  };
  const tocHeadings = cmsPost ? extractMarkdownHeadings(cmsPost.content) : [];

  const url = blogPostUrl(slug);
  const related = getRelatedPosts(slug, post.category, 3);

  const blogPostingSchema = getBlogPostingSchema({
    title: post.title,
    description: post.description,
    url,
    ...(post.coverImage ? { image: `https://fieseros.com${post.coverImage}` } : {}),
    datePublished: post.date,
    authorName: post.author,
    keywords: post.keywords,
  });

  // NOTE: BreadcrumbList JSON-LD is emitted by the <Breadcrumbs> component
  // rendered inside <CornerstoneLayout> (see breadcrumbs.tsx). Do NOT also
  // pass a breadcrumb schema via additionalSchema — that produces duplicate
  // BreadcrumbList blocks (flagged in SEO-AUDIT-2).

  return (
    <CornerstoneLayout
      activePath="/blog"
      breadcrumbs={[
        { name: "Home", url: "/" },
        { name: "Blog", url: "/blog" },
        { name: post.title, url: `/blog/${slug}` },
      ]}
      additionalSchema={[blogPostingSchema]}
    >
      {/* Article header */}
      <header className="border-b bg-gradient-to-b from-emerald-50/50 to-background dark:from-emerald-950/20">
        <div className="mx-auto max-w-3xl px-4 sm:px-6 lg:px-8 py-12 lg:py-16">
          {/* Back to blog */}
          <Link
            href="/blog"
            className="inline-flex items-center gap-1.5 text-sm font-medium text-muted-foreground hover:text-emerald-600 dark:hover:text-emerald-400 mb-6"
          >
            <ArrowLeft className="h-4 w-4" />
            Back to blog
          </Link>

          {/* Category */}
          <div className="mb-3 flex items-center gap-2 text-xs">
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 py-0.5 font-semibold text-emerald-700 dark:text-emerald-300">
              <Tag className="h-3 w-3" />
              {post.category}
            </span>
          </div>

          {/* Title */}
          <h1 className="text-3xl sm:text-4xl lg:text-5xl font-bold tracking-tight text-foreground mb-4 leading-tight">
            {post.title}
          </h1>

          {/* Description */}
          <p className="text-lg text-muted-foreground leading-relaxed mb-6">
            {post.description}
          </p>

          {/* Meta row: date, reading time, author */}
          <div className="flex flex-wrap items-center gap-4 text-sm text-muted-foreground border-t pt-4">
            <span className="inline-flex items-center gap-1.5">
              <Calendar className="h-4 w-4" />
              {formatBlogDate(post.date)}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Clock className="h-4 w-4" />
              {post.readingMinutes} min read
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="font-medium text-foreground">{post.author}</span>
            </span>
          </div>
        </div>
      </header>

      {/* Article body — MDX rendered server-side */}
      <article id="top" className="mx-auto max-w-3xl px-4 sm:px-6 lg:px-8 py-12 lg:py-16">
        {cmsPost && tocHeadings.length > 0 && (
          <nav className="mb-8 rounded-2xl border bg-muted/30 p-5 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wide text-muted-foreground">Table of Contents</span>
              <a href="#top" className="text-xs font-semibold text-emerald-600 hover:underline">Back to Top</a>
            </div>
            <ul className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-sm">
              {tocHeadings.map((h) => (
                <li key={h.id}>
                  <a href={`#${h.id}`} className="text-foreground/85 hover:text-emerald-600 hover:underline">
                    {h.text}
                  </a>
                </li>
              ))}
            </ul>
          </nav>
        )}

        {cmsPost && cmsPost.keyFindings.length > 0 && (
          <div id="key-findings" className="mb-8 rounded-2xl border border-emerald-200 bg-emerald-50/70 dark:bg-emerald-950/20 p-6 space-y-3">
            <h2 className="text-base font-extrabold text-emerald-900 dark:text-emerald-200">Key Findings</h2>
            <ul className="space-y-2 text-sm text-emerald-950/90 dark:text-emerald-100 list-disc pl-5">
              {cmsPost.keyFindings.map((item, i) => (
                <li key={i}>{item}</li>
              ))}
            </ul>
          </div>
        )}

        <div className="blog-prose">
          <MDXRemote
            source={post.content}
            options={{
              mdxOptions: {
                remarkPlugins: [remarkGfm],
                rehypePlugins: [
                  rehypeSlug,
                  [rehypeAutolinkHeadings, { behavior: "wrap" }],
                ],
              },
            }}
          />
        </div>

        {cmsPost && cmsPost.faqs.length > 0 && (
          <section className="mt-12 space-y-4">
            <h2 className="text-2xl font-bold tracking-tight text-foreground">Frequently Asked Questions</h2>
            <div className="space-y-3">
              {cmsPost.faqs.map((faq, idx) => (
                <div key={idx} className="rounded-xl border bg-card p-5 space-y-1.5">
                  <h3 className="text-sm font-bold text-foreground">{faq.question}</h3>
                  <p className="text-sm text-muted-foreground leading-relaxed">{faq.answer}</p>
                </div>
              ))}
            </div>
          </section>
        )}

        {cmsPost && (
          <div className="mt-10 rounded-2xl border bg-muted/30 p-5 space-y-1">
            <p className="text-xs font-bold uppercase tracking-wide text-muted-foreground">About Author</p>
            <p className="text-sm font-bold text-foreground">{cmsPost.authorName}</p>
            <p className="text-xs font-semibold text-emerald-700">{cmsPost.authorRole}</p>
            <p className="text-xs text-muted-foreground pt-1 leading-relaxed">{cmsPost.authorBio}</p>
          </div>
        )}

        {/* Inline CTA after the article */}
        <div className="mt-12 rounded-2xl border bg-gradient-to-br from-emerald-50 to-teal-50 dark:from-emerald-950/30 dark:to-teal-950/20 p-6 sm:p-8">
          <h2 className="text-xl font-bold tracking-tight text-foreground mb-2">
            {cmsPost?.ctaTitle || 'Run your service business on BGOS & Fieseros'}
          </h2>
          <p className="text-sm text-muted-foreground mb-4">
            {cmsPost?.ctaDescription || 'Google Business optimization, AI reviews, geo-grid rank tracking, and automated follow-ups — one platform built for local growth.'}
          </p>
          <div className="flex flex-wrap gap-3">
            <Link
              href={cmsPost?.ctaButtonUrl || "/#signup"}
              className="inline-flex items-center justify-center rounded-lg bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white shadow hover:bg-emerald-700 transition-colors"
            >
              {cmsPost?.ctaButtonText || 'Start Free Trial'}
            </Link>
            <Link
              href="/best-field-service-software"
              className="inline-flex items-center justify-center rounded-lg border border-emerald-300 bg-background px-5 py-2.5 text-sm font-semibold text-emerald-700 hover:bg-emerald-50 dark:text-emerald-300 dark:hover:bg-emerald-950/30 transition-colors"
            >
              Compare Software
            </Link>
          </div>
        </div>
      </article>

      {/* Related articles */}
      {related.length > 0 && (
        <section className="border-t bg-muted/20">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-14 lg:py-20">
            <h2 className="text-2xl font-bold tracking-tight text-foreground mb-8">
              Related articles
            </h2>
            <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
              {related.map((p) => (
                <BlogCard key={p.slug} post={p} />
              ))}
            </div>
          </div>
        </section>
      )}
    </CornerstoneLayout>
  );
}
