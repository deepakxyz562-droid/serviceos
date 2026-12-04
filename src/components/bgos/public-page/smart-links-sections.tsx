'use client';

import React, { useState } from 'react';
import {
  AtSign,
  Bookmark,
  Calendar,
  Check,
  CreditCard,
  ExternalLink,
  FileText,
  Gift,
  Globe,
  Instagram,
  LayoutGrid,
  Link2,
  Mail,
  MapPin,
  MessageCircle,
  MoreVertical,
  Music,
  Phone,
  Play,
  Send,
  Share2,
  ShoppingBag,
  Smartphone,
  Sparkles,
  Star,
  Utensils,
  Youtube,
} from 'lucide-react';
import { MobileSheetShell } from './public-business-modals';
import { UpiPayWidget } from './upi-pay-widget';
import type {
  BgosButtonStyle,
  BgosCustomLink,
  BgosCustomLinkIcon,
  BgosMediaEmbed,
  BgosPagePaymentConfig,
  BgosPageTheme,
  BgosPageWallpaper,
} from '../../../../shared/bgos-contracts';

export interface BgosThemeTokens {
  isDark: boolean;
  pageBgClass: string;
  headerBgClass: string;
  cardBgClass: string;
  subCardBgClass: string;
  headingTextClass: string;
  bodyTextClass: string;
  mutedTextClass: string;
  borderClass: string;
  isLinkHub: boolean;
  isBioCard: boolean;
}

const WALLPAPER_CLASSES: Record<BgosPageWallpaper, string> = {
  default: '',
  lavender_aura: 'bg-[radial-gradient(circle_at_top_left,_#f3e8ff_0%,_#faf5ff_42%,_#e0e7ff_100%)] text-slate-900',
  emerald_glow: 'bg-[radial-gradient(circle_at_top,_#d1fae5_0%,_#f8fafc_50%,_#ccfbf1_100%)] text-slate-900',
  sunset_blush: 'bg-[radial-gradient(circle_at_top_right,_#ffe4e6_0%,_#fff7ed_52%,_#fef3c7_100%)] text-slate-900',
  midnight_glass: 'bg-[radial-gradient(circle_at_top,_#1e1b4b_0%,_#090d16_58%,_#020617_100%)] text-slate-100',
};

export function getBgosThemeTokens(
  theme?: BgosPageTheme | null,
  isFreeLinkMode?: boolean,
  wallpaper?: BgosPageWallpaper | null,
): BgosThemeTokens {
  const effective: BgosPageTheme = isFreeLinkMode
    ? theme === 'bio_card' || theme === 'link_hub'
      ? theme
      : 'classic'
    : theme || 'classic';
  const wp: BgosPageWallpaper = wallpaper || 'default';
  const isMidnight = wp === 'midnight_glass' || effective === 'dark_luxe';
  const isBioCard = effective === 'bio_card';

  if (isMidnight) {
    return {
      isDark: true,
      pageBgClass: wp === 'midnight_glass' ? WALLPAPER_CLASSES.midnight_glass : 'bg-slate-950 text-slate-100',
      headerBgClass: 'border-slate-800/90 bg-slate-950/90 text-slate-100',
      cardBgClass: isBioCard
        ? 'border-white/15 bg-slate-900/80 text-slate-100 backdrop-blur-md'
        : 'border-slate-800 bg-slate-900/95 text-slate-100',
      subCardBgClass: 'border-slate-800 bg-slate-800/80 text-slate-100',
      headingTextClass: 'text-white',
      bodyTextClass: 'text-slate-300',
      mutedTextClass: 'text-slate-400',
      borderClass: 'border-slate-800',
      isLinkHub: false,
      isBioCard,
    };
  }
  if (effective === 'minimal_warm') {
    return {
      isDark: false,
      pageBgClass: wp !== 'default' ? WALLPAPER_CLASSES[wp] : 'bg-[#faf7f2] text-stone-900',
      headerBgClass: 'border-stone-200/80 bg-[#faf7f2]/95 text-stone-900',
      cardBgClass: 'border-stone-200/90 bg-white text-stone-900',
      subCardBgClass: 'border-stone-200 bg-stone-50/90 text-stone-800',
      headingTextClass: 'text-stone-950',
      bodyTextClass: 'text-stone-700',
      mutedTextClass: 'text-stone-500',
      borderClass: 'border-stone-200',
      isLinkHub: false,
      isBioCard: false,
    };
  }
  if (isBioCard) {
    return {
      isDark: false,
      pageBgClass:
        wp !== 'default'
          ? WALLPAPER_CLASSES[wp]
          : WALLPAPER_CLASSES.lavender_aura,
      headerBgClass: 'border-white/60 bg-white/80 text-slate-900',
      cardBgClass: 'border-white/80 bg-white/85 text-slate-900 backdrop-blur-md shadow-xl',
      subCardBgClass: 'border-slate-200/80 bg-white text-slate-900 shadow-2xs',
      headingTextClass: 'text-slate-950',
      bodyTextClass: 'text-slate-700',
      mutedTextClass: 'text-slate-500',
      borderClass: 'border-slate-200/80',
      isLinkHub: true,
      isBioCard: true,
    };
  }
  return {
    isDark: false,
    pageBgClass: wp !== 'default' ? WALLPAPER_CLASSES[wp] : 'bg-slate-50/90 text-slate-900',
    headerBgClass: 'border-slate-200/80 bg-white/95 text-slate-900',
    cardBgClass: 'border-slate-200/90 bg-white text-slate-900',
    subCardBgClass: 'border-slate-200/80 bg-slate-50/75 text-slate-800',
    headingTextClass: 'text-slate-950',
    bodyTextClass: 'text-slate-700',
    mutedTextClass: 'text-slate-500',
    borderClass: 'border-slate-200',
    isLinkHub: effective === 'link_hub',
    isBioCard: false,
  };
}

function getButtonShapeClass(buttonStyle?: BgosButtonStyle | null): string {
  switch (buttonStyle) {
    case 'pill':
      return 'rounded-full';
    case 'outline':
      return 'rounded-2xl border-2';
    case 'soft':
      return 'rounded-2xl';
    default:
      return 'rounded-2xl';
  }
}

export function renderLinkIcon(icon?: BgosCustomLinkIcon, className = 'h-4 w-4') {
  switch (icon) {
    case 'whatsapp':
      return <MessageCircle className={className} />;
    case 'phone':
      return <Phone className={className} />;
    case 'calendar':
      return <Calendar className={className} />;
    case 'shopping_bag':
      return <ShoppingBag className={className} />;
    case 'gift':
      return <Gift className={className} />;
    case 'file_text':
      return <FileText className={className} />;
    case 'video':
      return <Play className={className} />;
    case 'map_pin':
      return <MapPin className={className} />;
    case 'sparkles':
      return <Sparkles className={className} />;
    case 'credit_card':
      return <CreditCard className={className} />;
    case 'star':
      return <Star className={className} />;
    case 'globe':
      return <Globe className={className} />;
    case 'mail':
      return <Mail className={className} />;
    case 'utensils':
      return <Utensils className={className} />;
    case 'app_store':
      return <Smartphone className={className} />;
    case 'play_store':
      return <Play className={className} />;
    case 'app_gallery':
      return <LayoutGrid className={className} />;
    case 'spotify':
      return <Music className={className} />;
    case 'threads':
      return <AtSign className={className} />;
    case 'pinterest':
      return <Bookmark className={className} />;
    case 'instagram':
      return <Instagram className={className} />;
    case 'youtube':
      return <Youtube className={className} />;
    default:
      return <Link2 className={className} />;
  }
}

const SOCIAL_META: Record<string, { label: string; short: string; colorClass: string }> = {
  instagram: { label: 'Instagram', short: 'IG', colorClass: 'text-pink-600' },
  youtube: { label: 'YouTube', short: 'YT', colorClass: 'text-red-600' },
  facebook: { label: 'Facebook', short: 'FB', colorClass: 'text-blue-600' },
  linkedin: { label: 'LinkedIn', short: 'IN', colorClass: 'text-sky-700' },
  twitter: { label: 'X / Twitter', short: 'X', colorClass: 'text-slate-700' },
  threads: { label: 'Threads', short: 'TH', colorClass: 'text-slate-900' },
  spotify: { label: 'Spotify', short: 'SP', colorClass: 'text-emerald-600' },
  pinterest: { label: 'Pinterest', short: 'PI', colorClass: 'text-rose-600' },
};

export function HeroSocialIconStrip({
  socialEntries,
  email,
  website,
  isDark,
  centered,
  onTrackSocialClick,
}: {
  socialEntries: Array<[string, string]>;
  email?: string | null;
  website?: string | null;
  isDark?: boolean;
  centered?: boolean;
  onTrackSocialClick?: () => void;
}) {
  if (socialEntries.length === 0 && !email && !website) return null;

  const pillClass = isDark
    ? 'inline-flex h-9 items-center gap-1.5 rounded-full border border-slate-700 bg-slate-800/80 px-3 text-xs font-semibold text-slate-200 hover:bg-slate-800 transition-colors'
    : 'inline-flex h-9 items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 shadow-2xs transition-colors';

  return (
    <div className={`mt-3.5 flex flex-wrap items-center gap-2 ${centered ? 'justify-center' : ''}`}>
      {socialEntries.map(([network, url]) => {
        const key = network.toLowerCase();
        const meta = SOCIAL_META[key] || { label: network, short: network.slice(0, 2).toUpperCase(), colorClass: 'text-slate-600' };
        return (
          <a
            key={network}
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => onTrackSocialClick?.()}
            className={pillClass}
          >
            <span className={`text-[10px] font-extrabold ${isDark ? 'text-emerald-400' : meta.colorClass}`}>
              {meta.short}
            </span>
            <span>{meta.label}</span>
          </a>
        );
      })}
      {website && (
        <a
          href={website}
          target="_blank"
          rel="noopener noreferrer"
          onClick={() => onTrackSocialClick?.()}
          className={pillClass}
        >
          <Globe className="h-3.5 w-3.5 opacity-80" />
          <span>Website</span>
        </a>
      )}
      {email && (
        <a
          href={`mailto:${email}`}
          onClick={() => onTrackSocialClick?.()}
          className={pillClass}
        >
          <Mail className="h-3.5 w-3.5 opacity-80" />
          <span>Email</span>
        </a>
      )}
    </div>
  );
}

export function CustomLinksSection({
  links,
  accent,
  accentText,
  buttonStyle,
  tokens,
  embeddedInCard,
  onLinkClick,
  onUpiLinkClick,
}: {
  links: BgosCustomLink[];
  accent: string;
  accentText: string;
  buttonStyle?: BgosButtonStyle;
  tokens: BgosThemeTokens;
  embeddedInCard?: boolean;
  onLinkClick: (link: BgosCustomLink) => void;
  onUpiLinkClick?: (link: BgosCustomLink) => void;
}) {
  const [copiedLinkId, setCopiedLinkId] = useState<string | null>(null);

  if (!links || links.length === 0) return null;
  const shapeClass = getButtonShapeClass(buttonStyle);
  const isCenteredBio = Boolean(tokens.isBioCard);

  const handleShareSingleLink = async (link: BgosCustomLink) => {
    const shareTarget = link.url.startsWith('/')
      ? `${typeof window !== 'undefined' ? window.location.origin : 'https://bgos.site'}${link.url}`
      : link.url;
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({ title: link.title, url: shareTarget });
        return;
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') return;
      }
    }
    try {
      await navigator.clipboard?.writeText(shareTarget);
      setCopiedLinkId(link.id);
      setTimeout(() => setCopiedLinkId((c) => (c === link.id ? null : c)), 1800);
    } catch {}
  };

  const listNode = (
    <div className={`${embeddedInCard ? '' : 'mt-3.5 '}space-y-2.5`}>
      {links.map((link) => {
        const isFeatured = Boolean(link.featured);
        const isExternal = /^https?:\/\//i.test(link.url);
        const isUpiIntent = /^upi:\/\/pay\?/i.test(link.url);
        const styleObj: React.CSSProperties | undefined = isFeatured
          ? buttonStyle === 'outline'
            ? { borderColor: accent }
            : { backgroundColor: accent, color: accentText, borderColor: accent }
          : buttonStyle === 'soft'
            ? { backgroundColor: `${accent}14`, borderColor: `${accent}30` }
            : buttonStyle === 'outline'
              ? { borderColor: `${accent}66` }
              : undefined;

        return (
          <div key={link.id} className="relative">
            <a
              href={link.url}
              target={isExternal ? '_blank' : undefined}
              rel={isExternal ? 'noopener noreferrer' : undefined}
              onClick={(e) => {
                if (isUpiIntent && onUpiLinkClick) {
                  e.preventDefault();
                  onLinkClick(link);
                  onUpiLinkClick(link);
                  return;
                }
                onLinkClick(link);
              }}
              style={styleObj}
              className={`group flex min-h-[54px] w-full items-center gap-3 border px-4 py-3 pr-11 transition-all active:scale-[0.99] ${shapeClass} ${
                isFeatured && buttonStyle !== 'outline'
                  ? 'shadow-sm hover:opacity-95'
                  : `${tokens.subCardBgClass} hover:shadow-xs`
              }`}
            >
              <div
                className={`flex h-9 w-9 shrink-0 items-center justify-center ${
                  buttonStyle === 'pill' ? 'rounded-full' : 'rounded-xl'
                } ${
                  isFeatured && buttonStyle !== 'outline'
                    ? 'bg-white/20 text-current'
                    : tokens.isDark
                      ? 'bg-slate-900 text-emerald-400'
                      : 'bg-white text-slate-700 ring-1 ring-slate-200/80'
                }`}
              >
                {renderLinkIcon(link.icon, 'h-4 w-4')}
              </div>
              <div className={`min-w-0 flex-1 ${isCenteredBio ? 'text-center' : ''}`}>
                <div className={`flex flex-wrap items-center gap-2 ${isCenteredBio ? 'justify-center' : ''}`}>
                  <span
                    className={`truncate text-sm font-bold ${
                      isFeatured && buttonStyle !== 'outline' ? '' : tokens.headingTextClass
                    }`}
                  >
                    {link.title}
                  </span>
                  {link.badge && (
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wide ${
                        isFeatured && buttonStyle !== 'outline'
                          ? 'bg-white/20 text-current'
                          : 'bg-amber-100 text-amber-800'
                      }`}
                    >
                      {link.badge}
                    </span>
                  )}
                </div>
                {link.subtitle && (
                  <p
                    className={`mt-0.5 line-clamp-1 text-xs ${
                      isFeatured && buttonStyle !== 'outline'
                        ? 'opacity-90'
                        : tokens.mutedTextClass
                    }`}
                  >
                    {link.subtitle}
                  </p>
                )}
              </div>
              {!isCenteredBio && (
                <ExternalLink className="h-3.5 w-3.5 shrink-0 opacity-60 transition-transform group-hover:translate-x-0.5" />
              )}
            </a>

            <button
              type="button"
              onClick={() => void handleShareSingleLink(link)}
              aria-label={`Copy or share ${link.title}`}
              title="Copy or share link"
              className={`absolute right-2.5 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full transition-colors ${
                isFeatured && buttonStyle !== 'outline'
                  ? 'text-current/80 hover:bg-white/20'
                  : 'text-slate-400 hover:bg-slate-100 hover:text-slate-700'
              }`}
            >
              {copiedLinkId === link.id ? (
                <Check className="h-3.5 w-3.5 text-emerald-500" />
              ) : (
                <MoreVertical className="h-4 w-4" />
              )}
            </button>
          </div>
        );
      })}
    </div>
  );

  if (embeddedInCard) {
    return <div id="links">{listNode}</div>;
  }

  return (
    <section
      id="links"
      className={`scroll-mt-32 border p-4 shadow-sm sm:p-6 ${shapeClass === 'rounded-full' ? 'rounded-3xl' : 'rounded-2xl'} ${tokens.cardBgClass}`}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Link2 className="h-4 w-4" style={{ color: accent }} />
          <h2 className={`text-base font-bold sm:text-lg ${tokens.headingTextClass}`}>
            Important Links
          </h2>
        </div>
        <span className={`text-xs font-medium ${tokens.mutedTextClass}`}>
          {links.length} {links.length === 1 ? 'link' : 'links'}
        </span>
      </div>
      {listNode}
    </section>
  );
}

export function VipSignupSection({
  slug,
  businessName,
  accent,
  accentText,
  tokens,
  onSuccess,
}: {
  slug: string;
  businessName: string;
  accent: string;
  accentText: string;
  tokens: BgosThemeTokens;
  onSuccess?: () => void;
}) {
  const [contactValue, setContactValue] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [doneMsg, setDoneMsg] = useState<string | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const raw = contactValue.trim();
    if (!raw) return;
    setErrMsg(null);
    const isEmail = raw.includes('@');
    const digits = raw.replace(/[^0-9]/g, '');
    if (!isEmail && (digits.length < 7 || digits.length > 15)) {
      setErrMsg('Enter a valid email address or WhatsApp number');
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch(`/api/public/business/${encodeURIComponent(slug)}/inquiry`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'vip_signup',
          ...(isEmail ? { email: raw } : { phone: raw }),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrMsg(data?.error || 'Could not subscribe right now.');
        return;
      }
      setDoneMsg(data?.message || `Subscribed to updates from ${businessName}!`);
      setContactValue('');
      onSuccess?.();
    } catch {
      setErrMsg('Network error — please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section className={`rounded-2xl border p-4 shadow-sm sm:p-5 ${tokens.cardBgClass}`}>
      <div className="flex items-start gap-2.5">
        <div
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl"
          style={{ backgroundColor: `${accent}18`, color: accent }}
        >
          <Sparkles className="h-4 w-4" />
        </div>
        <div className="min-w-0 flex-1">
          <h2 className={`text-sm font-bold sm:text-base ${tokens.headingTextClass}`}>
            Join {businessName} VIP Alerts
          </h2>
          <p className={`text-xs ${tokens.mutedTextClass}`}>
            Get new offers, updates &amp; priority drops via WhatsApp or email.
          </p>
        </div>
      </div>

      {doneMsg ? (
        <div className="mt-3 flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-xs font-semibold text-emerald-800">
          <Check className="h-4 w-4 shrink-0 text-emerald-600" />
          <span>{doneMsg}</span>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="mt-3 flex flex-col gap-2 sm:flex-row">
          <input
            type="text"
            value={contactValue}
            onChange={(e) => setContactValue(e.target.value)}
            placeholder="WhatsApp number or email"
            aria-label="WhatsApp number or email for VIP updates"
            className="min-h-[42px] flex-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-slate-400 focus:outline-none"
          />
          <button
            type="submit"
            disabled={submitting || !contactValue.trim()}
            className="inline-flex min-h-[42px] shrink-0 items-center justify-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold shadow-xs transition-opacity hover:opacity-95 disabled:opacity-60"
            style={{ backgroundColor: accent, color: accentText }}
          >
            <Send className="h-3.5 w-3.5" />
            <span>{submitting ? 'Joining...' : 'Join Free'}</span>
          </button>
        </form>
      )}
      {errMsg && <p className="mt-2 text-xs font-medium text-rose-600">{errMsg}</p>}
    </section>
  );
}

export function MediaEmbedsSection({
  embeds,
  accent,
  tokens,
}: {
  embeds: BgosMediaEmbed[];
  accent: string;
  tokens: BgosThemeTokens;
}) {
  if (!embeds || embeds.length === 0) return null;

  return (
    <section
      id="videos"
      className={`scroll-mt-32 rounded-2xl border p-4 shadow-sm sm:p-6 ${tokens.cardBgClass}`}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Play className="h-4 w-4" style={{ color: accent }} />
          <h2 className={`text-base font-bold sm:text-lg ${tokens.headingTextClass}`}>
            Videos &amp; Reels
          </h2>
        </div>
        <span className={`text-xs font-medium ${tokens.mutedTextClass}`}>
          {embeds.length} featured
        </span>
      </div>

      <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
        {embeds.map((item) => (
          <div
            key={item.id}
            className={`overflow-hidden rounded-2xl border ${tokens.subCardBgClass}`}
          >
            <div className="aspect-video w-full bg-slate-900">
              <iframe
                src={item.embedUrl}
                title={item.title}
                loading="lazy"
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                allowFullScreen
                className="h-full w-full border-0"
              />
            </div>
            <div className="flex items-center justify-between gap-2 px-3.5 py-2.5">
              <p className={`truncate text-xs font-bold ${tokens.headingTextClass}`}>
                {item.title}
              </p>
              <a
                href={item.url}
                target="_blank"
                rel="noopener noreferrer"
                className={`inline-flex shrink-0 items-center gap-1 text-[11px] font-semibold ${tokens.mutedTextClass} hover:underline`}
              >
                Open <ExternalLink className="h-3 w-3" />
              </a>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

export function UpiPaymentModal({
  open,
  onClose,
  businessName,
  paymentConfig,
  accent,
  accentText,
}: {
  open: boolean;
  onClose: () => void;
  businessName: string;
  paymentConfig: BgosPagePaymentConfig;
  accent: string;
  accentText: string;
}) {
  return (
    <MobileSheetShell
      open={open}
      title={paymentConfig.label || `Pay ${businessName}`}
      subtitle={paymentConfig.note || 'Instant UPI & online payment'}
      onClose={onClose}
      closeLabel="Close payment sheet"
      maxWidthClass="sm:max-w-md"
    >
      <UpiPayWidget
        businessName={businessName}
        upiId={paymentConfig.upiId}
        paymentUrl={paymentConfig.paymentUrl}
        note={paymentConfig.note}
        defaultAmount={paymentConfig.suggestedAmount ?? null}
        allowAmountEdit
        accent={accent}
        accentText={accentText}
      />
    </MobileSheetShell>
  );
}
