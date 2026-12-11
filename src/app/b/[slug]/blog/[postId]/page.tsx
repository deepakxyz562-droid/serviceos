import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Phone } from 'lucide-react';
import { getBgosPublicBusinessProfile } from '@/lib/bgos-public-business';

export const dynamic = 'force-dynamic';

type RouteProps = {
  params: Promise<{ slug: string; postId: string }>;
};

function cleanPostCopy(raw: string): { headline: string; body: string[]; hashtags: string[] } {
  let text = String(raw || '').trim();
  // Strip common AI social-post preambles
  text = text.replace(/^here['’]s a high-converting social media post[^:\n]*:\s*/i, '');
  text = text.replace(/\*\*/g, '');

  const lines = text
    .split(/\n+/)
    .map((l) => l.trim())
    .filter(Boolean);

  const hashtags: string[] = [];
  const bodyLines: string[] = [];
  for (const line of lines) {
    if (/^(#\S+\s*)+$/.test(line)) {
      hashtags.push(...line.split(/\s+/).filter((t) => t.startsWith('#')));
    } else {
      bodyLines.push(line);
    }
  }

  const headline = bodyLines[0] || 'Business Update';
  const body = bodyLines.slice(1);
  return { headline, body, hashtags };
}

export async function generateMetadata({ params }: RouteProps): Promise<Metadata> {
  const { slug, postId } = await params;
  const profile = await getBgosPublicBusinessProfile(slug);
  if (!profile) return { title: 'Post Not Found' };
  const post = (profile.activities || []).find((a) => a.id === postId);
  if (!post) return { title: profile.businessName };
  const cleaned = cleanPostCopy(post.fullContent || post.summary || post.title);
  return {
    title: `${cleaned.headline.slice(0, 60)} | ${profile.businessName}`,
    description: cleaned.body.join(' ').slice(0, 155) || profile.seoDescription,
  };
}

export default async function BgosBlogPostDetailPage({ params }: RouteProps) {
  const { slug, postId } = await params;
  const profile = await getBgosPublicBusinessProfile(slug);
  if (!profile) notFound();

  const posts = profile.activities || [];
  const post = posts.find((a) => a.id === postId);
  if (!post) notFound();

  const otherPosts = posts.filter((a) => a.id !== postId).slice(0, 3);
  const template = (profile.websiteTemplate || 'clean').toLowerCase();
  const isBold = template === 'bold';
  const accent = profile.websiteAccentColor || (isBold ? '#FACC15' : profile.accentColor || '#2563EB');
  const accentText = isBold ? '#111827' : '#FFFFFF';
  const cleaned = cleanPostCopy(post.fullContent || post.summary || post.title);
  const telHref = profile.phone ? `tel:${profile.phone.replace(/[^+\d]/g, '')}` : null;

  return (
    <div className={isBold ? 'min-h-screen bg-[#141414] text-white' : 'min-h-screen bg-slate-50 text-slate-900'}>
      {/* Top Navbar */}
      <header
        className={`sticky top-0 z-30 border-b backdrop-blur ${
          isBold ? 'bg-[#141414]/95 border-white/10' : 'bg-white/95 border-slate-200'
        }`}
      >
        <div className="mx-auto max-w-6xl px-4 h-16 flex items-center justify-between gap-4">
          <Link href="/" className="flex items-center gap-2.5 font-extrabold tracking-tight text-sm sm:text-base">
            {profile.logoUrl ? (
              <img src={profile.logoUrl} alt={profile.businessName} className="h-8 w-8 rounded-full object-cover" />
            ) : null}
            <span className="uppercase">{profile.businessName}</span>
          </Link>

          <nav className="hidden md:flex items-center gap-6 text-xs font-semibold opacity-85">
            <Link href="/" className="hover:opacity-100">Home</Link>
            <Link href="/#reviews" className="hover:opacity-100">Reviews</Link>
            <Link href="/#blog" className="hover:opacity-100">Blog</Link>
            <Link href="/#gallery" className="hover:opacity-100">Gallery</Link>
            <Link href="/#contact" className="hover:opacity-100">Contact</Link>
          </nav>

          {telHref && (
            <a
              href={telHref}
              className="inline-flex items-center gap-1.5 rounded-md px-3.5 py-2 text-xs font-extrabold shadow-sm"
              style={{ backgroundColor: accent, color: accentText }}
            >
              <Phone className="size-3.5" />
              {profile.phone}
            </a>
          )}
        </div>
      </header>

      {/* Article */}
      <main className="mx-auto max-w-3xl px-4 py-12 text-center space-y-6">
        {post.imageUrl && (
          <div className="mx-auto max-w-sm overflow-hidden rounded-xl border border-black/10 shadow-md">
            <img src={post.imageUrl} alt={cleaned.headline} className="w-full h-auto object-cover" />
          </div>
        )}

        {post.publishedAt && (
          <p className={`text-xs ${isBold ? 'text-neutral-400' : 'text-slate-500'}`}>
            Posted on: {new Date(post.publishedAt).toLocaleString()}
          </p>
        )}

        <h1 className="text-2xl sm:text-4xl font-black tracking-tight uppercase leading-tight">
          {cleaned.headline}
        </h1>

        <div className={`space-y-4 text-sm sm:text-base leading-relaxed ${isBold ? 'text-neutral-300' : 'text-slate-700'}`}>
          {cleaned.body.map((para, idx) => (
            <p key={idx}>{para}</p>
          ))}
        </div>

        {cleaned.hashtags.length > 0 && (
          <p className={`text-xs font-medium ${isBold ? 'text-neutral-400' : 'text-slate-500'}`}>
            {cleaned.hashtags.join(' ')}
          </p>
        )}

        {telHref && (
          <div className="pt-2">
            <a
              href={telHref}
              className="inline-flex items-center gap-2 rounded-md px-6 py-3 text-xs font-extrabold uppercase tracking-wide shadow"
              style={{ backgroundColor: accent, color: accentText }}
            >
              CALL US {profile.phone}
            </a>
          </div>
        )}
      </main>

      {/* Related Posts */}
      {otherPosts.length > 0 && (
        <section className={`border-t py-14 ${isBold ? 'border-white/10 bg-[#181818]' : 'border-slate-200 bg-white'}`}>
          <div className="mx-auto max-w-6xl px-4 space-y-8">
            <h2 className="text-center text-2xl sm:text-3xl font-black uppercase tracking-tight">
              You May Also Like These Posts
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              {otherPosts.map((item) => {
                const c = cleanPostCopy(item.fullContent || item.summary || item.title);
                return (
                  <article
                    key={item.id}
                    className={`rounded-xl overflow-hidden border flex flex-col ${
                      isBold ? 'bg-[#202020] border-white/10' : 'bg-slate-50 border-slate-200'
                    }`}
                  >
                    {item.imageUrl && (
                      <img src={item.imageUrl} alt={c.headline} className="h-44 w-full object-cover" />
                    )}
                    <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                      <div className="space-y-2">
                        <h3 className="text-sm font-bold line-clamp-2">{c.headline}</h3>
                        {c.body[0] && (
                          <p className={`text-xs line-clamp-2 ${isBold ? 'text-neutral-400' : 'text-slate-600'}`}>
                            {c.body[0]}
                          </p>
                        )}
                      </div>
                      <div className="space-y-1.5 pt-2">
                        {item.publishedAt && (
                          <p className={`text-[11px] ${isBold ? 'text-neutral-500' : 'text-slate-400'}`}>
                            Posted on: {new Date(item.publishedAt).toLocaleDateString()}
                          </p>
                        )}
                        <Link
                          href={`/blog/${encodeURIComponent(item.id)}`}
                          className="inline-block text-xs font-bold underline"
                          style={{ color: accent }}
                        >
                          Read more
                        </Link>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
            <div className="text-center">
              <Link
                href="/#blog"
                className="inline-block rounded-md border px-5 py-2.5 text-xs font-extrabold uppercase tracking-wide"
                style={{ borderColor: accent, color: accent }}
              >
                Show More Posts
              </Link>
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
