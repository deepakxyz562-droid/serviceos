'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  Calendar,
  ChevronDown,
  Clock,
  ExternalLink,
  MapPin,
  MessageCircle,
  Phone,
  ShieldCheck,
  Sparkles,
  Star,
  X,
} from 'lucide-react';
import { formatCurrency } from '@/lib/currency';
import type { BgosPublicBusinessProfile } from '@/lib/bgos-public-business';
import { BgosBusinessChatWidget } from '@/components/bgos/bgos-business-chat-widget';
import { CounterCheckinCard } from '@/components/bgos/public-page/counter-checkin-card';
import { getAccentContrastColor, getInitials } from '@/components/bgos/public-page/profile-helpers';

function cleanPostSummary(raw: string): { headline: string; snippet: string } {
  let text = String(raw || '').trim();
  text = text.replace(/^here['’]s a high-converting social media post[^:\n]*:\s*/i, '');
  text = text.replace(/\*\*/g, '');
  const lines = text.split(/\n+/).map((l) => l.trim()).filter(Boolean);
  return {
    headline: lines[0] || 'Business Update',
    snippet: lines.slice(1).join(' ').slice(0, 150),
  };
}

interface ThemeConfig {
  bg: string;
  sectionAlt: string;
  cardBg: string;
  text: string;
  muted: string;
  border: string;
  fontClass: string;
  radius: string;
  btnRadius: string;
  defaultAccent: string;
  isDark: boolean;
}

const TEMPLATE_CONFIGS: Record<string, ThemeConfig> = {
  clean: {
    bg: 'bg-white',
    sectionAlt: 'bg-slate-50/80',
    cardBg: 'bg-white',
    text: 'text-slate-900',
    muted: 'text-slate-500',
    border: 'border-slate-200/80',
    fontClass: 'font-sans',
    radius: 'rounded-2xl',
    btnRadius: 'rounded-xl',
    defaultAccent: '#2563EB',
    isDark: false,
  },
  elegant: {
    bg: 'bg-[#FAF8F5]',
    sectionAlt: 'bg-[#F3EFE9]/70',
    cardBg: 'bg-white',
    text: 'text-stone-900',
    muted: 'text-stone-500',
    border: 'border-stone-200',
    fontClass: 'font-serif',
    radius: 'rounded-lg',
    btnRadius: 'rounded-md',
    defaultAccent: '#1C1917',
    isDark: false,
  },
  bold: {
    bg: 'bg-[#111111]',
    sectionAlt: 'bg-[#181818]',
    cardBg: 'bg-[#1E1E1E]',
    text: 'text-white',
    muted: 'text-neutral-400',
    border: 'border-white/10',
    fontClass: 'font-sans',
    radius: 'rounded-xl',
    btnRadius: 'rounded-md',
    defaultAccent: '#FACC15',
    isDark: true,
  },
  warm: {
    bg: 'bg-[#FFFBF4]',
    sectionAlt: 'bg-[#FEF3E2]/60',
    cardBg: 'bg-white',
    text: 'text-amber-950',
    muted: 'text-amber-900/65',
    border: 'border-amber-200/70',
    fontClass: 'font-sans',
    radius: 'rounded-3xl',
    btnRadius: 'rounded-full',
    defaultAccent: '#D97706',
    isDark: false,
  },
  direct: {
    bg: 'bg-slate-50',
    sectionAlt: 'bg-white',
    cardBg: 'bg-white',
    text: 'text-slate-900',
    muted: 'text-slate-600',
    border: 'border-slate-200',
    fontClass: 'font-sans',
    radius: 'rounded-xl',
    btnRadius: 'rounded-lg',
    defaultAccent: '#009F50',
    isDark: false,
  },
  gallery: {
    bg: 'bg-[#0B0D10]',
    sectionAlt: 'bg-[#12151A]',
    cardBg: 'bg-[#171B22]',
    text: 'text-white',
    muted: 'text-slate-400',
    border: 'border-white/10',
    fontClass: 'font-sans',
    radius: 'rounded-2xl',
    btnRadius: 'rounded-xl',
    defaultAccent: '#38BDF8',
    isDark: true,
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
  const theme = TEMPLATE_CONFIGS[tplKey] || TEMPLATE_CONFIGS.clean;
  const accent = profile.accentColor || profile.websiteAccentColor || theme.defaultAccent;
  const accentText = getAccentContrastColor(accent);

  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const [isCheckinMode, setIsCheckinMode] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const sp = new URLSearchParams(window.location.search);
    if (sp.get('mode') === 'checkin') setIsCheckinMode(true);
  }, []);

  const heroImg = profile.coverImage || profile.gallery?.[0]?.url || null;
  const telHref = profile.phone ? `tel:${profile.phone.replace(/[^+\d]/g, '')}` : null;
  const waHref = profile.whatsappDigits
    ? `https://wa.me/${profile.whatsappDigits}?text=${encodeURIComponent(`Hi ${profile.businessName}, I found your website and would like to inquire.`)}`
    : null;
  const bookHref = profile.bookingEnabled ? `https://${profile.slug}.bgos.site/book` : null;
  const mapsHref =
    profile.mapsUrl ||
    (profile.googlePlaceId
      ? `https://www.google.com/maps/place/?q=place_id:${encodeURIComponent(profile.googlePlaceId)}`
      : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${profile.businessName} ${profile.address || ''}`)}`);

  const services = (profile.services || []).slice(0, 9);
  const posts = (profile.activities || []).slice(0, 6);
  const photos = (profile.gallery || []).slice(0, 8);
  const reviews = (profile.reviews || []).slice(0, 6);
  const faqs = (profile.faqs || []).slice(0, 6);
  const mapQuery = encodeURIComponent(profile.address || profile.businessName);

  const actionCtas = (
    <div className="flex flex-wrap items-center gap-3 pt-1">
      {bookHref && (
        <a
          href={bookHref}
          className={`inline-flex items-center gap-2 ${theme.btnRadius} px-5 py-3 text-xs sm:text-sm font-extrabold shadow-sm transition-transform hover:scale-[1.01]`}
          style={{ backgroundColor: accent, color: accentText }}
        >
          <Calendar className="size-4" />
          Book Appointment
        </a>
      )}
      {telHref && (
        <a
          href={telHref}
          className={`inline-flex items-center gap-2 ${theme.btnRadius} px-5 py-3 text-xs sm:text-sm font-bold shadow-sm transition-opacity hover:opacity-90 ${
            bookHref
              ? `border ${theme.border} ${theme.cardBg} ${theme.text}`
              : ''
          }`}
          style={!bookHref ? { backgroundColor: accent, color: accentText } : undefined}
        >
          <Phone className="size-4" />
          Call {profile.phone}
        </a>
      )}
      {waHref && (
        <a
          href={waHref}
          target="_blank"
          rel="noopener noreferrer"
          className={`inline-flex items-center gap-2 ${theme.btnRadius} border ${theme.border} ${theme.cardBg} ${theme.text} px-4 py-3 text-xs sm:text-sm font-bold hover:opacity-90`}
        >
          <MessageCircle className="size-4 text-emerald-500" />
          WhatsApp
        </a>
      )}
      <a
        href={mapsHref}
        target="_blank"
        rel="noopener noreferrer"
        className={`inline-flex items-center gap-2 ${theme.btnRadius} border ${theme.border} ${theme.cardBg} ${theme.text} px-4 py-3 text-xs sm:text-sm font-semibold hover:opacity-90`}
      >
        <MapPin className="size-4" style={{ color: accent }} />
        Directions
      </a>
    </div>
  );

  const statusPills = (
    <div className="flex flex-wrap items-center gap-2">
      {profile.category && (
        <span
          className="inline-flex items-center gap-1 rounded-full px-3 py-1 text-[11px] font-bold tracking-wide"
          style={{ backgroundColor: `${accent}18`, color: theme.isDark ? accent : accent }}
        >
          {profile.category}
        </span>
      )}
      {profile.openNow !== null && (
        <span
          className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-bold ${
            profile.openNow
              ? 'bg-emerald-500/15 text-emerald-500'
              : 'bg-rose-500/15 text-rose-400'
          }`}
        >
          <span className={`h-1.5 w-1.5 rounded-full ${profile.openNow ? 'bg-emerald-500' : 'bg-rose-400'}`} />
          {profile.openNow ? 'Open Now' : 'Closed'}
        </span>
      )}
      {profile.isGoogleVerified && (
        <span className="inline-flex items-center gap-1 rounded-full bg-blue-500/10 px-2.5 py-1 text-[11px] font-semibold text-blue-500">
          <ShieldCheck className="size-3.5" />
          Google Verified
        </span>
      )}
    </div>
  );

  return (
    <div id="home" className={`min-h-screen pb-20 sm:pb-0 ${theme.bg} ${theme.text} ${theme.fontClass}`}>
      {/* Sticky Top Navbar */}
      <header className={`sticky top-0 z-30 border-b backdrop-blur-md ${theme.border} ${theme.isDark ? 'bg-black/85' : 'bg-white/90'}`}>
        <div className="mx-auto max-w-6xl px-4 h-16 flex items-center justify-between gap-4">
          <a href="#home" className="flex items-center gap-2.5 font-extrabold tracking-tight text-sm sm:text-base min-w-0">
            {profile.logoUrl ? (
              <img src={profile.logoUrl} alt={profile.businessName} className="h-9 w-9 rounded-full object-cover border border-black/10 shrink-0" />
            ) : (
              <span
                className="h-9 w-9 rounded-full flex items-center justify-center text-xs font-black shrink-0"
                style={{ backgroundColor: accent, color: accentText }}
              >
                {getInitials(profile.businessName)}
              </span>
            )}
            <span className={`truncate ${tplKey === 'bold' ? 'uppercase tracking-wider' : ''}`}>
              {profile.businessName}
            </span>
          </a>

          <nav className="hidden md:flex items-center gap-6 text-xs font-semibold opacity-80">
            <a href="#home" className="hover:opacity-100 transition-opacity">Home</a>
            {services.length > 0 && <a href="#services" className="hover:opacity-100 transition-opacity">Services</a>}
            {photos.length > 0 && <a href="#gallery" className="hover:opacity-100 transition-opacity">Gallery</a>}
            {reviews.length > 0 && <a href="#reviews" className="hover:opacity-100 transition-opacity">Reviews</a>}
            {posts.length > 0 && <a href="#blog" className="hover:opacity-100 transition-opacity">Updates</a>}
            <a href="#contact" className="hover:opacity-100 transition-opacity">Contact</a>
          </nav>

          {telHref ? (
            <a
              href={telHref}
              className={`inline-flex items-center gap-1.5 ${theme.btnRadius} px-3.5 py-2 text-xs font-extrabold shadow-xs shrink-0`}
              style={{ backgroundColor: accent, color: accentText }}
            >
              <Phone className="size-3.5" />
              <span className="hidden sm:inline">{profile.phone}</span>
              <span className="sm:hidden">Call</span>
            </a>
          ) : (
            <a
              href="#contact"
              className={`inline-flex items-center gap-1.5 ${theme.btnRadius} px-3.5 py-2 text-xs font-extrabold shadow-xs shrink-0`}
              style={{ backgroundColor: accent, color: accentText }}
            >
              Contact
            </a>
          )}
        </div>
      </header>

      {/* ── HERO SECTION: 6 DISTINCT TEMPLATE COMPOSITIONS ── */}
      {tplKey === 'bold' ? (
        <section className="relative overflow-hidden">
          {heroImg && <img src={heroImg} alt={profile.businessName} className="absolute inset-0 h-full w-full object-cover" />}
          <div className={`relative z-10 ${heroImg ? 'bg-gradient-to-r from-black/90 via-black/75 to-black/45' : 'bg-[#141414]'} text-white`}>
            <div className="mx-auto max-w-6xl px-4 py-16 sm:py-24 space-y-5">
              {statusPills}
              <h1 className="text-3xl sm:text-5xl font-black uppercase tracking-tight max-w-3xl leading-[1.08]">
                {profile.businessName}
              </h1>
              {profile.description && (
                <p className="text-sm sm:text-base text-neutral-200 max-w-2xl leading-relaxed">{profile.description}</p>
              )}
              {actionCtas}
            </div>
          </div>
        </section>
      ) : tplKey === 'elegant' ? (
        <section className={`border-b ${theme.border}`}>
          <div className="mx-auto max-w-4xl px-4 py-14 sm:py-20 text-center space-y-6">
            <div className="flex justify-center">{statusPills}</div>
            <h1 className="text-3xl sm:text-5xl font-semibold tracking-tight leading-tight">
              {profile.businessName}
            </h1>
            <div className="mx-auto h-px w-20" style={{ backgroundColor: accent }} />
            {profile.description && (
              <p className={`text-sm sm:text-base max-w-2xl mx-auto leading-relaxed ${theme.muted}`}>
                {profile.description}
              </p>
            )}
            <div className="flex justify-center">{actionCtas}</div>
            {heroImg && (
              <div className="pt-4">
                <img
                  src={heroImg}
                  alt={profile.businessName}
                  className="mx-auto max-h-[380px] w-full object-cover rounded-lg border border-stone-200 shadow-sm"
                />
              </div>
            )}
          </div>
        </section>
      ) : tplKey === 'warm' ? (
        <section className="mx-auto max-w-6xl px-4 py-12 sm:py-16">
          <div className={`grid grid-cols-1 lg:grid-cols-12 gap-8 items-center ${theme.cardBg} ${theme.radius} border ${theme.border} p-6 sm:p-10 shadow-sm`}>
            <div className="lg:col-span-7 space-y-5">
              {statusPills}
              <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight leading-tight">
                {profile.businessName}
              </h1>
              {profile.description && (
                <p className={`text-sm sm:text-base leading-relaxed ${theme.muted}`}>{profile.description}</p>
              )}
              {actionCtas}
            </div>
            <div className="lg:col-span-5 flex justify-center">
              {heroImg ? (
                <img
                  src={heroImg}
                  alt={profile.businessName}
                  className="h-64 w-64 sm:h-80 sm:w-80 rounded-full object-cover border-4 border-amber-100 shadow-md"
                />
              ) : (
                <div
                  className="h-56 w-56 rounded-full flex items-center justify-center text-4xl font-black"
                  style={{ backgroundColor: `${accent}20`, color: accent }}
                >
                  {getInitials(profile.businessName)}
                </div>
              )}
            </div>
          </div>
        </section>
      ) : tplKey === 'direct' ? (
        <section className="mx-auto max-w-6xl px-4 py-10 sm:py-14">
          <div className={`grid grid-cols-1 lg:grid-cols-12 gap-6 ${theme.cardBg} ${theme.radius} border ${theme.border} p-6 sm:p-8 shadow-sm`}>
            <div className="lg:col-span-7 space-y-4">
              {statusPills}
              <h1 className="text-2xl sm:text-4xl font-black tracking-tight">{profile.businessName}</h1>
              {profile.description && <p className={`text-sm leading-relaxed ${theme.muted}`}>{profile.description}</p>}
              {actionCtas}
            </div>
            <div className={`lg:col-span-5 ${theme.radius} border ${theme.border} bg-slate-50 p-5 space-y-3 text-xs`}>
              <div className="font-extrabold uppercase tracking-wide text-slate-500">Quick Info</div>
              {profile.phone && (
                <div className="flex items-center gap-2.5">
                  <Phone className="size-4 shrink-0" style={{ color: accent }} />
                  <a href={telHref || '#'} className="font-bold text-sm hover:underline">{profile.phone}</a>
                </div>
              )}
              {profile.address && (
                <div className="flex items-start gap-2.5">
                  <MapPin className="size-4 shrink-0 mt-0.5" style={{ color: accent }} />
                  <span className="text-slate-700 leading-snug">{profile.address}</span>
                </div>
              )}
              {profile.hours.length > 0 && (
                <div className="pt-2 border-t border-slate-200 space-y-1">
                  {profile.hours.slice(0, 4).map((h) => (
                    <div key={h.day} className="flex justify-between">
                      <span className="capitalize font-semibold">{h.day}</span>
                      <span className="text-slate-500">{h.isClosed ? 'Closed' : `${h.open} – ${h.close}`}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </section>
      ) : tplKey === 'gallery' ? (
        <section className="mx-auto max-w-6xl px-4 py-10 sm:py-14 space-y-6">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
            <div className="space-y-3">
              {statusPills}
              <h1 className="text-3xl sm:text-5xl font-black tracking-tight">{profile.businessName}</h1>
              {profile.description && <p className={`text-sm max-w-2xl ${theme.muted}`}>{profile.description}</p>}
            </div>
            <div className="shrink-0">{actionCtas}</div>
          </div>
          {photos.length > 0 && (
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              {photos.slice(0, 4).map((p, i) => (
                <button
                  key={i}
                  type="button"
                  onClick={() => setLightboxUrl(p.url)}
                  className={`overflow-hidden ${theme.radius} border ${theme.border} ${i === 0 ? 'col-span-2 row-span-2 aspect-[4/3]' : 'aspect-[4/3]'} group`}
                >
                  <img
                    src={p.url}
                    alt={p.caption || profile.businessName}
                    className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                  />
                </button>
              ))}
            </div>
          )}
        </section>
      ) : (
        /* Clean (Default Split Hero) */
        <section className="mx-auto max-w-6xl px-4 py-12 sm:py-20">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
            <div className="lg:col-span-7 space-y-5">
              {statusPills}
              <h1 className="text-3xl sm:text-5xl font-black tracking-tight leading-[1.1]">
                {profile.businessName}
              </h1>
              {profile.description && (
                <p className={`text-sm sm:text-base leading-relaxed max-w-xl ${theme.muted}`}>
                  {profile.description}
                </p>
              )}
              {actionCtas}
            </div>
            <div className="lg:col-span-5">
              {heroImg ? (
                <img
                  src={heroImg}
                  alt={profile.businessName}
                  className="w-full h-72 sm:h-88 object-cover rounded-2xl border border-slate-200 shadow-lg"
                />
              ) : (
                <div
                  className="w-full h-64 rounded-2xl flex items-center justify-center text-4xl font-black border border-slate-200"
                  style={{ backgroundColor: `${accent}12`, color: accent }}
                >
                  {getInitials(profile.businessName)}
                </div>
              )}
            </div>
          </div>
        </section>
      )}

      {/* Trust & Stats Strip */}
      <section style={{ backgroundColor: accent, color: accentText }}>
        <div className="mx-auto max-w-6xl px-4 py-5 grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="flex items-center gap-3">
            <Star className="size-6 shrink-0 fill-current" />
            <div>
              <div className="text-xl sm:text-2xl font-black leading-none">
                {profile.rating > 0 ? profile.rating.toFixed(1) : '5.0'} ★
              </div>
              <div className="text-xs font-semibold opacity-85 mt-1">Average Rating on Google</div>
            </div>
          </div>
          <div>
            <div className="text-xl sm:text-2xl font-black leading-none">
              {profile.reviewCount || reviews.length}
            </div>
            <div className="text-xs font-semibold opacity-85 mt-1">Verified Google Reviews</div>
          </div>
          <div>
            <div className="text-xl sm:text-2xl font-black leading-none truncate">
              {profile.phone || profile.city || 'Open'}
            </div>
            <div className="text-xs font-semibold opacity-85 mt-1">
              {profile.phone ? 'Direct Contact Line' : 'Service Location'}
            </div>
          </div>
        </div>
      </section>

      {/* Services & Pricing */}
      {services.length > 0 && (
        <section id="services" className={`scroll-mt-20 py-14 ${theme.sectionAlt} border-b ${theme.border}`}>
          <div className="mx-auto max-w-6xl px-4 space-y-6">
            <div className="flex items-center justify-between gap-4">
              <div>
                <h2 className={`text-2xl sm:text-3xl font-black tracking-tight ${tplKey === 'bold' ? 'uppercase' : ''}`}>
                  Our Services
                </h2>
                <p className={`text-xs sm:text-sm mt-1 ${theme.muted}`}>
                  Transparent offerings synced directly from {profile.businessName}
                </p>
              </div>
              {bookHref && (
                <a href={bookHref} className="text-xs font-bold hover:underline" style={{ color: accent }}>
                  Book online →
                </a>
              )}
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {services.map((svc) => (
                <div key={svc.id} className={`${theme.cardBg} ${theme.radius} border ${theme.border} p-5 flex flex-col justify-between gap-3 shadow-xs`}>
                  <div className="space-y-1.5">
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="text-sm font-bold leading-snug">{svc.name}</h3>
                      {svc.price != null && svc.price > 0 && (
                        <span className="text-xs font-extrabold shrink-0" style={{ color: accent }}>
                          {formatCurrency(svc.price, profile.currency)}
                        </span>
                      )}
                    </div>
                    {svc.description && (
                      <p className={`text-xs leading-relaxed line-clamp-3 ${theme.muted}`}>{svc.description}</p>
                    )}
                  </div>
                  <div className="flex items-center justify-between pt-2 border-t border-dashed border-current/10 text-[11px]">
                    <span className={theme.muted}>
                      {svc.duration ? `${svc.duration} mins` : svc.category || 'Service'}
                    </span>
                    <a
                      href={bookHref || telHref || '#contact'}
                      className="font-bold hover:underline"
                      style={{ color: accent }}
                    >
                      {svc.isInquiryOnly ? 'Inquire →' : 'Book →'}
                    </a>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* Gallery */}
      {photos.length > 0 && (
        <section id="gallery" className="scroll-mt-20 mx-auto max-w-6xl px-4 py-14 space-y-6">
          <div className="flex items-center justify-between">
            <h2 className={`text-2xl sm:text-3xl font-black tracking-tight ${tplKey === 'bold' ? 'uppercase' : ''}`}>
              Gallery
            </h2>
            <a href={mapsHref} target="_blank" rel="noopener noreferrer" className="text-xs font-bold inline-flex items-center gap-1" style={{ color: accent }}>
              View on Google Maps <ExternalLink className="size-3" />
            </a>
          </div>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            {photos.map((photo, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => setLightboxUrl(photo.url)}
                className={`aspect-[4/3] overflow-hidden ${theme.radius} border ${theme.border} group`}
              >
                <img
                  src={photo.url}
                  alt={photo.caption || profile.businessName}
                  className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                />
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Customer Reviews */}
      {reviews.length > 0 && (
        <section id="reviews" className={`scroll-mt-20 border-y py-14 ${theme.border} ${theme.sectionAlt}`}>
          <div className="mx-auto max-w-6xl px-4 space-y-6">
            <div className="flex items-center justify-between">
              <h2 className={`text-2xl sm:text-3xl font-black tracking-tight ${tplKey === 'bold' ? 'uppercase' : ''}`}>
                Customer Reviews
              </h2>
              {profile.reviewUrl && (
                <a href={profile.reviewUrl} target="_blank" rel="noopener noreferrer" className="text-xs font-bold" style={{ color: accent }}>
                  Write a review →
                </a>
              )}
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
              {reviews.map((rev) => (
                <div key={rev.id} className={`${theme.radius} border p-5 space-y-3 ${theme.border} ${theme.cardBg} shadow-xs`}>
                  <div className="flex items-center gap-1">
                    {Array.from({ length: 5 }).map((_, i) => (
                      <Star
                        key={i}
                        className={`size-4 ${i < rev.rating ? 'fill-amber-400 text-amber-400' : 'text-neutral-400/40'}`}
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

      {/* Blog / Updates Section (Synced from Published GBP / Social Posts) */}
      {posts.length > 0 && (
        <section id="blog" className="scroll-mt-20 mx-auto max-w-6xl px-4 py-14 space-y-6">
          <div className="flex items-center justify-between">
            <h2 className={`text-2xl sm:text-3xl font-black tracking-tight ${tplKey === 'bold' ? 'uppercase' : ''}`}>
              Latest Updates &amp; Blog
            </h2>
            <span className="text-xs font-bold inline-flex items-center gap-1" style={{ color: accent }}>
              <Sparkles className="size-3.5" /> Live Feed
            </span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {posts.map((post) => {
              const c = cleanPostSummary(post.fullContent || post.summary || post.title);
              return (
                <article
                  key={post.id}
                  className={`${theme.radius} overflow-hidden border flex flex-col transition-shadow hover:shadow-md ${theme.border} ${theme.cardBg}`}
                >
                  {post.imageUrl ? (
                    <img src={post.imageUrl} alt={c.headline} className="h-44 w-full object-cover" />
                  ) : (
                    <div
                      className="h-28 w-full flex items-center justify-center px-4 text-center text-xs font-extrabold uppercase tracking-wider"
                      style={{ backgroundColor: `${accent}15`, color: accent }}
                    >
                      {profile.businessName} · Update
                    </div>
                  )}
                  <div className="p-5 flex-1 flex flex-col justify-between gap-3">
                    <div className="space-y-2">
                      <h3 className="text-sm font-bold line-clamp-2 leading-snug">{c.headline}</h3>
                      {c.snippet && <p className={`text-xs line-clamp-3 leading-relaxed ${theme.muted}`}>{c.snippet}</p>}
                    </div>
                    <div className="flex items-center justify-between pt-3 border-t border-dashed border-current/10">
                      <span className={`text-[11px] ${theme.muted}`}>
                        {post.publishedAt ? new Date(post.publishedAt).toLocaleDateString() : 'Recent'}
                      </span>
                      <Link
                        href={`/blog/${encodeURIComponent(post.id)}`}
                        className="text-xs font-bold hover:underline"
                        style={{ color: accent }}
                      >
                        Read more →
                      </Link>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      )}

      {/* FAQs */}
      {faqs.length > 0 && (
        <section className={`border-t py-14 ${theme.border} ${theme.sectionAlt}`}>
          <div className="mx-auto max-w-4xl px-4 space-y-6">
            <h2 className={`text-2xl sm:text-3xl font-black tracking-tight text-center ${tplKey === 'bold' ? 'uppercase' : ''}`}>
              Frequently Asked Questions
            </h2>
            <div className="space-y-3">
              {faqs.map((faq, idx) => {
                const isOpen = openFaq === idx;
                return (
                  <div key={idx} className={`${theme.cardBg} ${theme.radius} border ${theme.border} overflow-hidden`}>
                    <button
                      type="button"
                      onClick={() => setOpenFaq(isOpen ? null : idx)}
                      className="w-full px-5 py-4 flex items-center justify-between gap-3 text-left text-sm font-bold"
                    >
                      <span>{faq.question}</span>
                      <ChevronDown className={`size-4 shrink-0 transition-transform ${isOpen ? 'rotate-180' : ''}`} />
                    </button>
                    {isOpen && (
                      <div className={`px-5 pb-4 text-xs sm:text-sm leading-relaxed ${theme.muted}`}>
                        {faq.answer}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </section>
      )}

      {/* Counter Loyalty & Rewards Section (All Templates) */}
      {profile.loyaltyConfig?.enabled && (
        <section id="rewards" className="scroll-mt-20 mx-auto max-w-6xl px-4 py-10">
          <CounterCheckinCard
            slug={profile.slug}
            businessName={profile.businessName}
            accent={accent}
            loyaltyConfig={profile.loyaltyConfig}
            instagramUrl={profile.socialLinks?.instagram || null}
            googleReviewUrl={profile.reviewUrl || (profile.slug ? `/r/${profile.slug}` : null)}
            isCheckinMode={isCheckinMode}
          />
        </section>
      )}

      {/* Contact Information + Opening Hours + Map */}
      <section id="contact" className="scroll-mt-20 mx-auto max-w-6xl px-4 py-14">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          <div className="lg:col-span-6 space-y-5">
            <h2 className={`text-2xl sm:text-3xl font-black tracking-tight ${tplKey === 'bold' ? 'uppercase' : ''}`}>
              Contact &amp; Hours
            </h2>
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
                          {!h.open
                            ? 'Closed'
                            : h.openTime && h.closeTime
                              ? `${h.openTime} – ${h.closeTime}`
                              : 'Open'}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>

          <div className={`lg:col-span-6 overflow-hidden ${theme.radius} border ${theme.border} h-72 sm:h-80 shadow-xs`}>
            <iframe
              title={`${profile.businessName} Map`}
              src={`https://maps.google.com/maps?q=${mapQuery}&t=&z=15&ie=UTF8&iwloc=&output=embed`}
              className="w-full h-full border-0"
              loading="lazy"
            />
          </div>
        </div>
      </section>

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

      {/* Mobile Sticky Bottom Call / Book Bar */}
      {(telHref || bookHref) && (
        <div className={`sm:hidden fixed bottom-0 inset-x-0 z-30 border-t ${theme.border} ${theme.isDark ? 'bg-black/95' : 'bg-white/95'} backdrop-blur px-3 py-2.5 flex gap-2`}>
          {telHref && (
            <a
              href={telHref}
              className={`flex-1 inline-flex items-center justify-center gap-1.5 ${theme.btnRadius} border ${theme.border} py-2.5 text-xs font-bold`}
            >
              <Phone className="size-3.5" />
              Call
            </a>
          )}
          {bookHref && (
            <a
              href={bookHref}
              className={`flex-1 inline-flex items-center justify-center gap-1.5 ${theme.btnRadius} py-2.5 text-xs font-extrabold`}
              style={{ backgroundColor: accent, color: accentText }}
            >
              <Calendar className="size-3.5" />
              Book Now
            </a>
          )}
        </div>
      )}

      {/* Gallery Lightbox */}
      {lightboxUrl && (
        <div
          className="fixed inset-0 z-50 bg-black/90 flex items-center justify-center p-4"
          onClick={() => setLightboxUrl(null)}
        >
          <button
            type="button"
            onClick={() => setLightboxUrl(null)}
            className="absolute top-4 right-4 rounded-full bg-white/10 p-2 text-white hover:bg-white/20"
            aria-label="Close image"
          >
            <X className="size-5" />
          </button>
          <img
            src={lightboxUrl}
            alt={profile.businessName}
            className="max-h-[85vh] max-w-full rounded-xl object-contain"
          />
        </div>
      )}

      {chatbotMeta && profile.pageVisibility.showChatbot && (
        <BgosBusinessChatWidget
          profile={profile}
          initialMeta={chatbotMeta}
        />
      )}
    </div>
  );
}
