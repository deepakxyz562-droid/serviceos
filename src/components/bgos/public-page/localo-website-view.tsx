'use client';

import Link from 'next/link';
import { MapPin, Phone, Star, Clock, ExternalLink } from 'lucide-react';
import type { BgosPublicBusinessProfile } from '@/lib/bgos-public-business';
import { BgosBusinessChatWidget } from '@/components/bgos/bgos-business-chat-widget';

function cleanPostSummary(raw: string): { headline: string; snippet: string } {
  let text = String(raw || '').trim();
  text = text.replace(/^here['’]s a high-converting social media post[^:\n]*:\s*/i, '');
  text = text.replace(/\*\*/g, '');
  const lines = text.split(/\n+/).map((l) => l.trim()).filter(Boolean);
  return {
    headline: lines[0] || 'Business Update',
    snippet: lines.slice(1).join(' ').slice(0, 140),
  };
}

const TEMPLATE_STYLES: Record<
  string,
  { bg: string; cardBg: string; text: string; muted: string; border: string; fontClass: string; defaultAccent: string; accentText: string }
> = {
  bold: {
    bg: 'bg-[#141414]',
    cardBg: 'bg-[#1f1f1f]',
    text: 'text-white',
    muted: 'text-neutral-400',
    border: 'border-white/10',
    fontClass: 'font-sans',
    defaultAccent: '#FACC15',
    accentText: '#111827',
  },
  clean: {
    bg: 'bg-white',
    cardBg: 'bg-slate-50',
    text: 'text-slate-900',
    muted: 'text-slate-500',
    border: 'border-slate-200',
    fontClass: 'font-sans',
    defaultAccent: '#2563EB',
    accentText: '#FFFFFF',
  },
  elegant: {
    bg: 'bg-[#FAF8F5]',
    cardBg: 'bg-white',
    text: 'text-stone-900',
    muted: 'text-stone-500',
    border: 'border-stone-200',
    fontClass: 'font-serif',
    defaultAccent: '#1C1917',
    accentText: '#FFFFFF',
  },
  warm: {
    bg: 'bg-[#FFFBF5]',
    cardBg: 'bg-white',
    text: 'text-amber-950',
    muted: 'text-amber-800/70',
    border: 'border-amber-200/70',
    fontClass: 'font-sans',
    defaultAccent: '#D97706',
    accentText: '#FFFFFF',
  },
  direct: {
    bg: 'bg-slate-50',
    cardBg: 'bg-white',
    text: 'text-slate-900',
    muted: 'text-slate-600',
    border: 'border-slate-200',
    fontClass: 'font-sans',
    defaultAccent: '#009F50',
    accentText: '#FFFFFF',
  },
  gallery: {
    bg: 'bg-neutral-950',
    cardBg: 'bg-neutral-900',
    text: 'text-white',
    muted: 'text-neutral-400',
    border: 'border-white/10',
    fontClass: 'font-sans',
    defaultAccent: '#38BDF8',
    accentText: '#0F172A',
  },
};

export function LocaloWebsiteView({
  profile,
  chatbotMeta,
}: {
  profile: BgosPublicBusinessProfile;
  chatbotMeta?: any;
}) {
  const tplKey = (profile.websiteTemplate || 'clean').toLowerCase();
  const theme = TEMPLATE_STYLES[tplKey] || TEMPLATE_STYLES.clean;
  const accent = profile.websiteAccentColor || theme.defaultAccent;
  const accentText = theme.accentText;
  const isDark = tplKey === 'bold' || tplKey === 'gallery';

  const heroImg = profile.coverImage || profile.gallery?.[0]?.url || null;
  const telHref = profile.phone ? `tel:${profile.phone.replace(/[^+\d]/g, '')}` : null;
  const mapsHref =
    profile.mapsUrl ||
    (profile.googlePlaceId
      ? `https://www.google.com/maps/place/?q=place_id:${encodeURIComponent(profile.googlePlaceId)}`
      : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${profile.businessName} ${profile.address || ''}`)}`);
  const posts = (profile.activities || []).slice(0, 3);
  const photos = (profile.gallery || []).slice(0, 8);
  const reviews = (profile.reviews || []).slice(0, 3);
  const mapQuery = encodeURIComponent(profile.address || profile.businessName);

  return (
    <div id="home" className={`min-h-screen ${theme.bg} ${theme.text} ${theme.fontClass}`}>
      {/* Sticky Top Navbar */}
      <header className={`sticky top-0 z-30 border-b backdrop-blur ${theme.border} ${isDark ? 'bg-[#141414]/95' : 'bg-white/95'}`}>
        <div className="mx-auto max-w-6xl px-4 h-16 flex items-center justify-between gap-4">
          <a href="#home" className="flex items-center gap-2.5 font-extrabold tracking-tight text-sm sm:text-base">
            {profile.logoUrl ? (
              <img src={profile.logoUrl} alt={profile.businessName} className="h-8 w-8 rounded-full object-cover" />
            ) : null}
            <span className="uppercase">{profile.businessName}</span>
          </a>

          <nav className="hidden md:flex items-center gap-6 text-xs font-semibold opacity-85">
            <a href="#home" className="hover:opacity-100">Home</a>
            {reviews.length > 0 && <a href="#reviews" className="hover:opacity-100">Reviews</a>}
            {posts.length > 0 && <a href="#blog" className="hover:opacity-100">Blog</a>}
            {photos.length > 0 && <a href="#gallery" className="hover:opacity-100">Gallery</a>}
            <a href="#contact" className="hover:opacity-100">Contact</a>
          </nav>

          {telHref ? (
            <a
              href={telHref}
              className="inline-flex items-center gap-1.5 rounded-md px-3.5 py-2 text-xs font-extrabold shadow-sm"
              style={{ backgroundColor: accent, color: accentText }}
            >
              <Phone className="size-3.5" />
              {profile.phone}
            </a>
          ) : (
            <a
              href="#contact"
              className="inline-flex items-center gap-1.5 rounded-md px-3.5 py-2 text-xs font-extrabold shadow-sm"
              style={{ backgroundColor: accent, color: accentText }}
            >
              Contact Us
            </a>
          )}
        </div>
      </header>

      {/* Hero Section */}
      <section className="relative overflow-hidden">
        {heroImg && (
          <img
            src={heroImg}
            alt={profile.businessName}
            className="absolute inset-0 h-full w-full object-cover"
          />
        )}
        <div
          className={`relative z-10 ${
            heroImg
              ? 'bg-gradient-to-r from-black/85 via-black/65 to-black/35 text-white'
              : isDark
                ? 'bg-[#181818] text-white'
                : 'bg-slate-900 text-white'
          }`}
        >
          <div className="mx-auto max-w-6xl px-4 py-16 sm:py-24 space-y-5">
            <h1 className="text-3xl sm:text-5xl font-black uppercase tracking-tight max-w-2xl">
              {profile.businessName}
            </h1>
            {profile.description && (
              <p className="text-sm sm:text-base text-white/85 max-w-xl leading-relaxed">
                {profile.description}
              </p>
            )}
            <div className="flex flex-wrap gap-3 pt-2">
              {telHref && (
                <a
                  href={telHref}
                  className="inline-flex items-center gap-2 rounded-md px-5 py-2.5 text-xs font-extrabold uppercase tracking-wide shadow"
                  style={{ backgroundColor: accent, color: accentText }}
                >
                  CALL US {profile.phone}
                </a>
              )}
              <a
                href={mapsHref}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 rounded-md border border-white/50 bg-black/30 px-5 py-2.5 text-xs font-extrabold uppercase tracking-wide text-white hover:bg-black/50"
              >
                FIND US ON GOOGLE MAPS
              </a>
            </div>
          </div>
        </div>
      </section>

      {/* Accent Stats Strip */}
      <section style={{ backgroundColor: accent, color: accentText }}>
        <div className="mx-auto max-w-6xl px-4 py-5 grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <div className="text-xl sm:text-2xl font-black">
              {profile.rating > 0 ? profile.rating.toFixed(1) : '5.0'}
            </div>
            <div className="text-xs font-semibold opacity-85">Average rating on Google</div>
          </div>
          <div>
            <div className="text-xl sm:text-2xl font-black">
              {profile.reviewCount || reviews.length}
            </div>
            <div className="text-xs font-semibold opacity-85">Reviews on Google</div>
          </div>
          <div>
            <div className="text-xl sm:text-2xl font-black">
              {profile.phone || profile.city || 'Open'}
            </div>
            <div className="text-xs font-semibold opacity-85">
              {profile.phone ? 'Phone' : 'Location'}
            </div>
          </div>
        </div>
      </section>

      {/* Gallery */}
      {photos.length > 0 && (
        <section id="gallery" className="mx-auto max-w-6xl px-4 py-14 space-y-6">
          <div className="flex items-center justify-between">
            <h2 className="text-2xl sm:text-3xl font-black uppercase tracking-tight">Gallery</h2>
            <a href={mapsHref} target="_blank" rel="noopener noreferrer" className="text-xs font-bold inline-flex items-center gap-1" style={{ color: accent }}>
              Show more photos <ExternalLink className="size-3" />
            </a>
          </div>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            {photos.map((photo, idx) => (
              <div key={idx} className={`aspect-[4/3] overflow-hidden rounded-lg border ${theme.border}`}>
                <img src={photo.url} alt={photo.caption || profile.businessName} className="h-full w-full object-cover" />
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Customer Reviews */}
      {reviews.length > 0 && (
        <section id="reviews" className={`border-y py-14 ${theme.border} ${isDark ? 'bg-[#1a1a1a]' : 'bg-white'}`}>
          <div className="mx-auto max-w-6xl px-4 space-y-6">
            <div className="flex items-center justify-between">
              <h2 className="text-2xl sm:text-3xl font-black uppercase tracking-tight">Customer Reviews</h2>
              {profile.reviewUrl && (
                <a href={profile.reviewUrl} target="_blank" rel="noopener noreferrer" className="text-xs font-bold" style={{ color: accent }}>
                  Write a review →
                </a>
              )}
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
              {reviews.map((rev) => (
                <div key={rev.id} className={`rounded-xl border p-5 space-y-3 ${theme.border} ${theme.cardBg}`}>
                  <div className="flex items-center gap-1">
                    {Array.from({ length: 5 }).map((_, i) => (
                      <Star
                        key={i}
                        className={`size-4 ${i < rev.rating ? 'fill-amber-400 text-amber-400' : 'text-neutral-500/40'}`}
                      />
                    ))}
                  </div>
                  {rev.comment && <p className={`text-sm leading-relaxed ${theme.text}`}>{rev.comment}</p>}
                  <p className={`text-xs font-semibold ${theme.muted}`}>— {rev.authorName}</p>
                </div>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* Contact Information + Opening Hours + Map */}
      <section id="contact" className="mx-auto max-w-6xl px-4 py-14">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          <div className="lg:col-span-6 space-y-5">
            <h2 className="text-2xl sm:text-3xl font-black uppercase tracking-tight">Contact Information</h2>
            <div className="space-y-3 text-sm">
              {profile.phone && (
                <div className="flex items-center gap-3">
                  <Phone className="size-4 shrink-0" style={{ color: accent }} />
                  <a href={telHref || '#'} className="font-semibold hover:underline">{profile.phone}</a>
                </div>
              )}
              {profile.address && (
                <div className="flex items-start gap-3">
                  <MapPin className="size-4 shrink-0 mt-0.5" style={{ color: accent }} />
                  <span>{profile.address}</span>
                </div>
              )}
              {profile.hours.length > 0 && (
                <div className="flex items-start gap-3 pt-2">
                  <Clock className="size-4 shrink-0 mt-0.5" style={{ color: accent }} />
                  <div className="w-full max-w-sm space-y-1.5 text-xs">
                    {profile.hours.map((h) => (
                      <div key={h.day} className="flex items-center justify-between border-b border-dashed border-current/10 pb-1">
                        <span className="font-semibold capitalize">{h.day}</span>
                        <span className={theme.muted}>
                          {h.isClosed ? 'Closed' : `${h.open} – ${h.close}`}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>

          <div className={`lg:col-span-6 overflow-hidden rounded-xl border ${theme.border} h-72 sm:h-80`}>
            <iframe
              title={`${profile.businessName} Map`}
              src={`https://maps.google.com/maps?q=${mapQuery}&t=&z=15&ie=UTF8&iwloc=&output=embed`}
              className="w-full h-full border-0"
              loading="lazy"
            />
          </div>
        </div>
      </section>

      {/* Blog Section (Synced from Published GBP / Social Posts) */}
      {posts.length > 0 && (
        <section id="blog" className={`border-t py-14 ${theme.border} ${isDark ? 'bg-[#1a1a1a]' : 'bg-white'}`}>
          <div className="mx-auto max-w-6xl px-4 space-y-6">
            <div className="flex items-center justify-between">
              <h2 className="text-2xl sm:text-3xl font-black uppercase tracking-tight">Blog</h2>
              <span className="text-xs font-bold" style={{ color: accent }}>Latest updates</span>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              {posts.map((post) => {
                const c = cleanPostSummary(post.summary || post.title);
                return (
                  <article key={post.id} className={`rounded-xl overflow-hidden border flex flex-col ${theme.border} ${theme.cardBg}`}>
                    {post.imageUrl && (
                      <img src={post.imageUrl} alt={c.headline} className="h-44 w-full object-cover" />
                    )}
                    <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                      <div className="space-y-1.5">
                        <h3 className="text-sm font-bold line-clamp-2">{c.headline}</h3>
                        {c.snippet && <p className={`text-xs line-clamp-3 ${theme.muted}`}>{c.snippet}</p>}
                      </div>
                      <div className="space-y-1 pt-2">
                        {post.publishedAt && (
                          <p className={`text-[11px] ${theme.muted}`}>
                            Posted on: {new Date(post.publishedAt).toLocaleDateString()}
                          </p>
                        )}
                        <Link
                          href={`/blog/${encodeURIComponent(post.id)}`}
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
          </div>
        </section>
      )}

      {/* Footer */}
      <footer className={`border-t py-6 text-xs ${theme.border} ${theme.muted}`}>
        <div className="mx-auto max-w-6xl px-4 flex flex-wrap items-center justify-between gap-4">
          <span>© {new Date().getFullYear()} {profile.businessName}</span>
          {!profile.hideFieserosBranding && (
            <a href="https://bgos.site" target="_blank" rel="noopener noreferrer" className="hover:underline">
              Powered by BGOS
            </a>
          )}
        </div>
      </footer>

      {chatbotMeta && profile.pageVisibility.showChatbot && (
        <BgosBusinessChatWidget
          slug={chatbotMeta.slug}
          businessName={profile.businessName}
          accentColor={accent}
        />
      )}
    </div>
  );
}
