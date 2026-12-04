'use client';

import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import {
  Calendar,
  Check,
  Copy,
  CreditCard,
  ExternalLink,
  FileText,
  Gift,
  Globe,
  Link2,
  Mail,
  MapPin,
  MessageCircle,
  Phone,
  Play,
  ShoppingBag,
  Sparkles,
  Star,
  Utensils,
} from 'lucide-react';
import { MobileSheetShell } from './public-business-modals';
import type {
  BgosButtonStyle,
  BgosCustomLink,
  BgosCustomLinkIcon,
  BgosMediaEmbed,
  BgosPagePaymentConfig,
  BgosPageTheme,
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
}

export function getBgosThemeTokens(
  theme?: BgosPageTheme | null,
  isFreeLinkMode?: boolean,
): BgosThemeTokens {
  const effective: BgosPageTheme = isFreeLinkMode ? 'classic' : (theme || 'classic');
  if (effective === 'dark_luxe') {
    return {
      isDark: true,
      pageBgClass: 'bg-slate-950 text-slate-100',
      headerBgClass: 'border-slate-800/90 bg-slate-950/90 text-slate-100',
      cardBgClass: 'border-slate-800 bg-slate-900/95 text-slate-100',
      subCardBgClass: 'border-slate-800 bg-slate-800/75 text-slate-100',
      headingTextClass: 'text-white',
      bodyTextClass: 'text-slate-300',
      mutedTextClass: 'text-slate-400',
      borderClass: 'border-slate-800',
      isLinkHub: false,
    };
  }
  if (effective === 'minimal_warm') {
    return {
      isDark: false,
      pageBgClass: 'bg-[#faf7f2] text-stone-900',
      headerBgClass: 'border-stone-200/80 bg-[#faf7f2]/95 text-stone-900',
      cardBgClass: 'border-stone-200/90 bg-white text-stone-900',
      subCardBgClass: 'border-stone-200 bg-stone-50/90 text-stone-800',
      headingTextClass: 'text-stone-950',
      bodyTextClass: 'text-stone-700',
      mutedTextClass: 'text-stone-500',
      borderClass: 'border-stone-200',
      isLinkHub: false,
    };
  }
  return {
    isDark: false,
    pageBgClass: 'bg-slate-50/90 text-slate-900',
    headerBgClass: 'border-slate-200/80 bg-white/95 text-slate-900',
    cardBgClass: 'border-slate-200/90 bg-white text-slate-900',
    subCardBgClass: 'border-slate-200/80 bg-slate-50/75 text-slate-800',
    headingTextClass: 'text-slate-950',
    bodyTextClass: 'text-slate-700',
    mutedTextClass: 'text-slate-500',
    borderClass: 'border-slate-200',
    isLinkHub: effective === 'link_hub',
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
};

export function HeroSocialIconStrip({
  socialEntries,
  email,
  website,
  isDark,
  onTrackSocialClick,
}: {
  socialEntries: Array<[string, string]>;
  email?: string | null;
  website?: string | null;
  isDark?: boolean;
  onTrackSocialClick?: () => void;
}) {
  if (socialEntries.length === 0 && !email && !website) return null;

  const pillClass = isDark
    ? 'inline-flex h-9 items-center gap-1.5 rounded-full border border-slate-700 bg-slate-800/80 px-3 text-xs font-semibold text-slate-200 hover:bg-slate-800 transition-colors'
    : 'inline-flex h-9 items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 shadow-2xs transition-colors';

  return (
    <div className="mt-3.5 flex flex-wrap items-center gap-2">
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
  onLinkClick,
}: {
  links: BgosCustomLink[];
  accent: string;
  accentText: string;
  buttonStyle?: BgosButtonStyle;
  tokens: BgosThemeTokens;
  onLinkClick: (link: BgosCustomLink) => void;
}) {
  if (!links || links.length === 0) return null;
  const shapeClass = getButtonShapeClass(buttonStyle);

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

      <div className="mt-3.5 space-y-2.5">
        {links.map((link) => {
          const isFeatured = Boolean(link.featured);
          const isExternal = /^https?:\/\//i.test(link.url);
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
            <a
              key={link.id}
              href={link.url}
              target={isExternal ? '_blank' : undefined}
              rel={isExternal ? 'noopener noreferrer' : undefined}
              onClick={() => onLinkClick(link)}
              style={styleObj}
              className={`group flex min-h-[54px] w-full items-center justify-between gap-3 border px-4 py-3 transition-all active:scale-[0.99] ${shapeClass} ${
                isFeatured && buttonStyle !== 'outline'
                  ? 'shadow-sm hover:opacity-95'
                  : `${tokens.subCardBgClass} hover:shadow-xs`
              }`}
            >
              <div className="flex min-w-0 items-center gap-3">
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
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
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
              </div>
              <ExternalLink className="h-4 w-4 shrink-0 opacity-75 transition-transform group-hover:translate-x-0.5" />
            </a>
          );
        })}
      </div>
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
  const [amountInput, setAmountInput] = useState(
    paymentConfig.suggestedAmount ? String(paymentConfig.suggestedAmount) : '',
  );
  const [qrUrl, setQrUrl] = useState('');
  const [copiedUpi, setCopiedUpi] = useState(false);

  const numericAmount = Number(amountInput);
  const hasValidAmount = Number.isFinite(numericAmount) && numericAmount > 0;

  const upiDeepLink = paymentConfig.upiId
    ? (() => {
        const params = new URLSearchParams({
          pa: paymentConfig.upiId,
          pn: businessName,
          cu: 'INR',
        });
        if (hasValidAmount) params.set('am', numericAmount.toFixed(2));
        if (paymentConfig.note) params.set('tn', paymentConfig.note);
        return `upi://pay?${params.toString()}`;
      })()
    : null;

  useEffect(() => {
    if (!open || !upiDeepLink) {
      setQrUrl('');
      return;
    }
    let cancelled = false;
    QRCode.toDataURL(upiDeepLink, { width: 320, margin: 2 })
      .then((url) => {
        if (!cancelled) setQrUrl(url);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [open, upiDeepLink]);

  const handleCopyUpi = async () => {
    if (!paymentConfig.upiId || typeof navigator === 'undefined') return;
    try {
      await navigator.clipboard.writeText(paymentConfig.upiId);
      setCopiedUpi(true);
      setTimeout(() => setCopiedUpi(false), 1800);
    } catch {}
  };

  return (
    <MobileSheetShell
      open={open}
      title={paymentConfig.label || `Pay ${businessName}`}
      subtitle={paymentConfig.note || 'Instant UPI & online payment'}
      onClose={onClose}
      closeLabel="Close payment sheet"
      maxWidthClass="sm:max-w-md"
    >
      <div className="space-y-4">
        {paymentConfig.upiId && (
          <div className="space-y-3 rounded-2xl border border-slate-200 bg-slate-50 p-4 text-center">
            {qrUrl && (
              <div className="mx-auto inline-block rounded-2xl border border-slate-200 bg-white p-3 shadow-xs">
                <img
                  src={qrUrl}
                  alt={`UPI QR for ${businessName}`}
                  className="h-44 w-44 object-contain"
                />
              </div>
            )}

            <div className="text-left">
              <label className="mb-1 block text-xs font-semibold text-slate-600">
                Amount in ₹ (optional)
              </label>
              <input
                type="number"
                min="0"
                step="1"
                value={amountInput}
                onChange={(e) => setAmountInput(e.target.value)}
                placeholder="Enter amount (or scan open QR)"
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-slate-400 focus:outline-none"
              />
            </div>

            <div className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs">
              <span className="truncate font-mono font-semibold text-slate-800">
                {paymentConfig.upiId}
              </span>
              <button
                type="button"
                onClick={handleCopyUpi}
                className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-slate-100 px-2.5 py-1 text-[11px] font-bold text-slate-700 hover:bg-slate-200"
              >
                {copiedUpi ? (
                  <>
                    <Check className="h-3 w-3 text-emerald-600" />
                    Copied
                  </>
                ) : (
                  <>
                    <Copy className="h-3 w-3" />
                    Copy UPI ID
                  </>
                )}
              </button>
            </div>

            {upiDeepLink && (
              <a
                href={upiDeepLink}
                className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold shadow-sm transition-opacity hover:opacity-95"
                style={{ backgroundColor: accent, color: accentText }}
              >
                <CreditCard className="h-4 w-4" />
                Pay via GPay / PhonePe / Paytm
              </a>
            )}
          </div>
        )}

        {paymentConfig.paymentUrl && (
          <a
            href={paymentConfig.paymentUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-bold text-slate-900 hover:bg-slate-50"
          >
            <ExternalLink className="h-4 w-4" />
            Open Payment Link
          </a>
        )}
      </div>
    </MobileSheetShell>
  );
}
