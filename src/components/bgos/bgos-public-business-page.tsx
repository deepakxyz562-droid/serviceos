'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import QRCode from 'qrcode';
import {
  AlertCircle,
  Calendar,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Copy,
  CreditCard,
  ExternalLink,
  FileText,
  Globe,
  ImageIcon,
  Loader2,
  Mail,
  MapPin,
  MessageCircle,
  MessageSquare,
  Minus,
  Navigation,
  Phone,
  Plus,
  QrCode,
  Send,
  Share2,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Star,
  Tag,
  Truck,
  UserPlus,
} from 'lucide-react';
import { formatCurrency } from '@/lib/currency';
import type {
  BgosPublicActivity,
  BgosPublicBusinessProfile,
  BgosPublicService,
} from '@/lib/bgos-public-business';
import { BgosBusinessChatWidget } from '@/components/bgos/bgos-business-chat-widget';
import { LocaloWebsiteView } from '@/components/bgos/public-page/localo-website-view';
import { buildBusinessFaviconUrl } from '@/lib/bgos/business-favicon-meta';
import {
  buildWhatsappBagText,
  computeProductBagSummary,
  formatReadableTime,
  formatReviewDate,
  getAccentContrastColor,
  getInitials,
  getProfileSectionNavItems,
  getSafeAccent,
  getTodayHoursSummary,
  getTodayIsoInTz,
  getTodayWeekday,
  isExternalValidUrl,
  resolveCleanWhatsappDigits,
  resolveHeroBannerImage,
  toPlainParagraphs,
} from '@/components/bgos/public-page/profile-helpers';
import {
  ActivityDetailsModal,
  BookingModal,
  OrderBagModal,
  PhotoLightboxModal,
  ShareQrModal,
  type BookingSlotOption,
} from '@/components/bgos/public-page/public-business-modals';
import {
  CustomLinksSection,
  HeroSocialIconStrip,
  MediaEmbedsSection,
  UpiPaymentModal,
  VipSignupSection,
  getBgosThemeTokens,
} from '@/components/bgos/public-page/smart-links-sections';
import { CounterCheckinCard } from '@/components/bgos/public-page/counter-checkin-card';
import { parseUpiDeepLink } from '@/lib/upi-qr';
import { GOOGLE_AI_MODE_SOURCE, isGoogleAiModeSource } from '@/lib/google-ai-mode';
import type { BgosCustomLink, BgosPagePaymentConfig } from '../../../shared/bgos-contracts';

interface BgosPublicBusinessPageProps {
  profile: BgosPublicBusinessProfile;
  chatbotMeta?: import('@/lib/bgos-business-chatbot').PublicBusinessChatbotMeta | null;
}

export function BgosPublicBusinessPage({ profile, chatbotMeta }: BgosPublicBusinessPageProps) {
  const accent = getSafeAccent(profile.accentColor);
  const accentText = getAccentContrastColor(accent);
  const shareUrl = profile.canonicalUrl;

  // Modals & drawers
  const [bookingOpen, setBookingOpen] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  const [triggerAvatarError, setTriggerAvatarError] = useState(false);
  const chatTriggerAvatarUrl = chatbotMeta?.avatarUrl || profile.logoUrl || null;
  const renderChatTriggerIcon = (iconSizeClass: string, avatarSizeClass: string) =>
    chatTriggerAvatarUrl && !triggerAvatarError ? (
      <img
        src={chatTriggerAvatarUrl}
        alt={chatbotMeta?.agentName || profile.businessName}
        onError={() => setTriggerAvatarError(true)}
        className={`${avatarSizeClass} rounded-full object-cover shrink-0 border border-slate-200`}
      />
    ) : (
      <MessageSquare className={iconSizeClass} style={{ color: accent }} />
    );
  const [shareOpen, setShareOpen] = useState(false);
  const [upiOpen, setUpiOpen] = useState(false);
  const [upiOverride, setUpiOverride] = useState<BgosPagePaymentConfig | null>(null);
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const [selectedActivity, setSelectedActivity] = useState<BgosPublicActivity | null>(null);
  const [showMapEmbed, setShowMapEmbed] = useState(false);
  const [openFaqIndex, setOpenFaqIndex] = useState<number | null>(0);
  const [expandedServiceIds, setExpandedServiceIds] = useState<Record<string, boolean>>({});
  const [expandedReviewIds, setExpandedReviewIds] = useState<Record<string, boolean>>({});
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [logoError, setLogoError] = useState(false);
  const [coverError, setCoverError] = useState(false);
  const [activeSection, setActiveSection] = useState<string>('overview');
  const [isCheckinMode, setIsCheckinMode] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const sp = new URLSearchParams(window.location.search);
    if (sp.get('mode') === 'checkin') {
      setIsCheckinMode(true);
    }
  }, []);

  const isFreeLinkMode = Boolean(profile.trialExpired);
  const tokens = useMemo(
    () => getBgosThemeTokens(profile.theme, isFreeLinkMode, profile.wallpaper),
    [profile.theme, isFreeLinkMode, profile.wallpaper],
  );

  const showCustomLinks = profile.pageVisibility?.showCustomLinks !== false;
  const showSocialLinks = profile.pageVisibility?.showSocialLinks !== false;
  const showMediaEmbeds = !isFreeLinkMode && profile.pageVisibility?.showMediaEmbeds !== false;
  const showPayments = !isFreeLinkMode && profile.pageVisibility?.showPayments !== false;
  const showAbout = !isFreeLinkMode && profile.pageVisibility?.showAbout !== false;
  const showServices = !isFreeLinkMode && profile.pageVisibility?.showServices !== false;
  const showProducts = !isFreeLinkMode && profile.pageVisibility?.showProducts !== false;
  const showPhotos = !isFreeLinkMode && profile.pageVisibility?.showPhotos !== false;
  const showReviews = !isFreeLinkMode && profile.pageVisibility?.showReviews !== false;
  const showFaqs = !isFreeLinkMode && profile.pageVisibility?.showFaqs !== false;
  const showInquiryForm = !isFreeLinkMode && profile.pageVisibility?.showInquiryForm !== false;
  const showVipSignup = !isFreeLinkMode && profile.pageVisibility?.showVipSignup !== false;
  const showHours = profile.pageVisibility?.showHours !== false;
  const showChatbot = !isFreeLinkMode && profile.pageVisibility?.showChatbot !== false;

  // Inline / quick inquiry state
  const [inqName, setInqName] = useState('');
  const [inqPhone, setInqPhone] = useState('');
  const [inqEmail, setInqEmail] = useState('');
  const [inqServiceId, setInqServiceId] = useState('');
  const [inqMessage, setInqMessage] = useState('');
  const [inqSubmitting, setInqSubmitting] = useState(false);
  const [inqSuccess, setInqSuccess] = useState<string | null>(null);
  const [inqError, setInqError] = useState<string | null>(null);

  // Appointment booking modal state
  const [selectedServiceId, setSelectedServiceId] = useState<string>(
    profile.services[0]?.id || '',
  );
  const [bookingDate, setBookingDate] = useState<string>(() =>
    getTodayIsoInTz(profile.timeZone),
  );
  const [slots, setSlots] = useState<BookingSlotOption[]>([]);
  const [slotsLoading, setSlotsLoading] = useState(false);
  const [selectedSlot, setSelectedSlot] = useState<string>('');
  const [bookName, setBookName] = useState('');
  const [bookPhone, setBookPhone] = useState('');
  const [bookEmail, setBookEmail] = useState('');
  const [bookNotes, setBookNotes] = useState('');
  const [bookSubmitting, setBookSubmitting] = useState(false);
  const [bookSuccess, setBookSuccess] = useState<string | null>(null);
  const [bookError, setBookError] = useState<string | null>(null);

  // Multi-item storefront bag & checkout modal state
  const [bag, setBag] = useState<Record<string, number>>({});
  const [bagOpen, setBagOpen] = useState(false);

  const bagSummary = useMemo(
    () => computeProductBagSummary(profile.products, bag),
    [bag, profile.products],
  );

  const adjustBagQty = useCallback((productId: string, delta: number) => {
    setBag((prev) => {
      const nextQty = Math.max(0, Math.min(99, (prev[productId] || 0) + delta));
      const next = { ...prev };
      if (nextQty === 0) {
        delete next[productId];
      } else {
        next[productId] = nextQty;
      }
      return next;
    });
  }, []);

  const todayWeekday = useMemo(() => getTodayWeekday(profile.timeZone), [profile.timeZone]);
  const todayHours = useMemo(
    () => getTodayHoursSummary(profile.hours, profile.openNow, profile.timeZone),
    [profile.hours, profile.openNow, profile.timeZone],
  );
  const heroBanner = useMemo(() => resolveHeroBannerImage(profile), [profile]);
  const descriptionParagraphs = useMemo(
    () => toPlainParagraphs(profile.description),
    [profile.description],
  );
  const locationLabel = useMemo(
    () => [profile.city, profile.state].filter(Boolean).join(', '),
    [profile.city, profile.state],
  );
  const aboutSummaryParagraphs = useMemo(() => {
    if (descriptionParagraphs.length > 0) return descriptionParagraphs;
    const categoryLabel = profile.category || 'local business';
    const areaLabel = locationLabel || 'the local area';
    return [
      `${profile.businessName} is a trusted ${categoryLabel.toLowerCase()} serving ${areaLabel}. Contact us directly via phone, WhatsApp, or quick inquiry for bookings and product details.`,
    ];
  }, [descriptionParagraphs, locationLabel, profile.businessName, profile.category]);

  const sectionNavItems = useMemo(
    () =>
      getProfileSectionNavItems({
        profile,
        isFreeLinkMode,
        showCustomLinks,
        showMediaEmbeds,
        showAbout,
        hasDescription: aboutSummaryParagraphs.length > 0,
        showServices,
        showProducts,
        showPhotos,
        showReviews,
        showFaqs,
        showInquiryForm,
      }),
    [
      profile,
      isFreeLinkMode,
      showCustomLinks,
      showMediaEmbeds,
      showAbout,
      aboutSummaryParagraphs.length,
      showServices,
      showProducts,
      showPhotos,
      showReviews,
      showFaqs,
      showInquiryForm,
    ],
  );

  const cleanWaDigits = useMemo(() => resolveCleanWhatsappDigits(profile), [profile]);

  const whatsappDirectUrl = useMemo(() => {
    if (!cleanWaDigits) return null;
    const text = `Hi ${profile.businessName}, I found your business page and would like to inquire.`;
    return `https://wa.me/${cleanWaDigits}?text=${encodeURIComponent(text)}`;
  }, [cleanWaDigits, profile.businessName]);

  const whatsappShareUrl = useMemo(() => {
    const shareText = `${profile.businessName}${locationLabel ? ` (${locationLabel})` : ''} — View services, hours, directions & book online:\n${shareUrl}`;
    return `https://wa.me/?text=${encodeURIComponent(shareText)}`;
  }, [profile.businessName, locationLabel, shareUrl]);

  const vcardUrl = useMemo(
    () => `/api/public/business/${encodeURIComponent(profile.slug)}/vcard`,
    [profile.slug],
  );

  const mapEmbedUrl = useMemo(() => {
    if (profile.latitude !== null && profile.longitude !== null) {
      return `https://maps.google.com/maps?q=${profile.latitude},${profile.longitude}&z=15&output=embed`;
    }
    const q = [profile.businessName, profile.address, profile.city, profile.state]
      .filter(Boolean)
      .join(', ');
    return q ? `https://maps.google.com/maps?q=${encodeURIComponent(q)}&z=15&output=embed` : null;
  }, [
    profile.latitude,
    profile.longitude,
    profile.businessName,
    profile.address,
    profile.city,
    profile.state,
  ]);

  const activeSocialEntries = useMemo(
    () =>
      Object.entries(profile.socialLinks || {}).filter(
        ([, url]) => typeof url === 'string' && /^https?:\/\//i.test(url),
      ),
    [profile.socialLinks],
  );

  // Suppress PWA install prompts / mini-infobars on merchant landing pages
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleBeforeInstall = (e: Event) => {
      e.preventDefault();
    };
    window.addEventListener('beforeinstallprompt', handleBeforeInstall);
    return () => window.removeEventListener('beforeinstallprompt', handleBeforeInstall);
  }, []);

  const trackEvent = useCallback(
    (
      eventType:
        | 'page_view'
        | 'custom_link'
        | 'whatsapp_click'
        | 'call_click'
        | 'book_open'
        | 'order_open'
        | 'directions_click'
        | 'chat_open'
        | 'upi_open'
        | 'inquiry_submit'
        | 'vip_signup'
        | 'qr_checkin'
        | 'share_click',
      linkId?: string,
    ) => {
      if (typeof window === 'undefined') return;
      try {
        const sp = new URLSearchParams(window.location.search);
        const src = sp.get('src') || sp.get('utm_source') || undefined;
        const payload = JSON.stringify({ eventType, linkId, src });
        const endpoint = `/api/public/business/${encodeURIComponent(profile.slug)}/event`;
        if (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
          const blob = new Blob([payload], { type: 'application/json' });
          navigator.sendBeacon(endpoint, blob);
        } else {
          void fetch(endpoint, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: payload,
            keepalive: true,
          });
        }
      } catch {
        // non-blocking analytics
      }
    },
    [profile.slug],
  );

  // Record anonymous page_view once per page visit + honor ?book=1 deep link
  const initialDeepLinkHandledRef = React.useRef(false);
  const [inboundUtmSource, setInboundUtmSource] = useState<string | undefined>(undefined);
  useEffect(() => {
    trackEvent('page_view');
    if (typeof window === 'undefined' || initialDeepLinkHandledRef.current) return;
    initialDeepLinkHandledRef.current = true;
    const sp = new URLSearchParams(window.location.search);
    const src = sp.get('utm_source') || sp.get('src') || undefined;
    if (src) setInboundUtmSource(src);
    const bookFlag = sp.get('book');
    if ((bookFlag === '1' || bookFlag === 'true') && profile.bookingEnabled) {
      const requestedSvc = sp.get('service');
      const matched = requestedSvc
        ? profile.services.find((s) => s.id === requestedSvc || s.slug === requestedSvc)
        : undefined;
      if (matched) setSelectedServiceId(matched.id);
      setBookSuccess(null);
      setBookError(null);
      setBookingOpen(true);
    }
  }, [profile.bookingEnabled, profile.services, trackEvent]);

  // Ensure document head icons and theme-color stay white-labeled to this business
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const seed = {
      slug: profile.slug,
      businessName: profile.businessName,
      logoUrl: profile.logoUrl,
      accentColor: profile.accentColor,
    };
    const faviconHref = buildBusinessFaviconUrl(seed, { size: 32 });
    const appleHref = buildBusinessFaviconUrl(seed, { size: 180, opaque: true });
    const saved: Array<{ el: Element; attr: string; prev: string | null }> = [];
    const created: Element[] = [];

    const syncTag = (
      selector: string,
      attrs: Record<string, string>,
      valueMap: Record<string, string>,
    ) => {
      let nodes = Array.from(document.head.querySelectorAll(selector));
      if (!nodes.length) {
        const el = document.createElement('link');
        Object.entries(attrs).forEach(([k, v]) => el.setAttribute(k, v));
        document.head.appendChild(el);
        created.push(el);
        nodes = [el];
      }
      nodes.forEach((el) => {
        Object.entries(valueMap).forEach(([attr, val]) => {
          saved.push({ el, attr, prev: el.getAttribute(attr) });
          el.setAttribute(attr, val);
        });
      });
    };

    syncTag('link[rel="icon"], link[rel="shortcut icon"]', { rel: 'icon' }, {
      href: faviconHref,
      type: 'image/png',
    });
    syncTag('link[rel="apple-touch-icon"]', { rel: 'apple-touch-icon' }, {
      href: appleHref,
      sizes: '180x180',
    });

    let themeMeta = document.head.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    let createdTheme = false;
    const prevTheme = themeMeta?.getAttribute('content') ?? null;
    if (!themeMeta) {
      themeMeta = document.createElement('meta');
      themeMeta.name = 'theme-color';
      document.head.appendChild(themeMeta);
      createdTheme = true;
    }
    themeMeta.setAttribute('content', accent);

    return () => {
      saved.forEach(({ el, attr, prev }) => {
        if (prev === null) el.removeAttribute(attr);
        else el.setAttribute(attr, prev);
      });
      created.forEach((el) => el.remove());
      if (createdTheme && themeMeta) themeMeta.remove();
      else if (themeMeta) {
        if (prevTheme === null) themeMeta.removeAttribute('content');
        else themeMeta.setAttribute('content', prevTheme);
      }
    };
  }, [profile.slug, profile.businessName, profile.logoUrl, profile.accentColor, accent]);

  // Track visible section in sticky jump nav
  useEffect(() => {
    if (typeof window === 'undefined' || typeof IntersectionObserver === 'undefined') return;
    const ids = sectionNavItems.map((item) => item.id);
    const elements = ids
      .map((id) => document.getElementById(id))
      .filter((el): el is HTMLElement => Boolean(el));
    if (elements.length === 0) return;

    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (visible[0]?.target?.id) {
          setActiveSection(visible[0].target.id);
        }
      },
      { rootMargin: '-120px 0px -60% 0px', threshold: 0.05 },
    );

    for (const el of elements) observer.observe(el);
    return () => observer.disconnect();
  }, [sectionNavItems]);

  // Load QR code whenever share sheet is opened
  useEffect(() => {
    if (!shareOpen || qrDataUrl) return;
    QRCode.toDataURL(shareUrl, {
      width: 320,
      margin: 2,
      color: { dark: '#0f172a', light: '#ffffff' },
    })
      .then((url) => setQrDataUrl(url))
      .catch(() => {});
  }, [shareOpen, qrDataUrl, shareUrl]);

  // Fetch available appointment slots when booking drawer is open
  useEffect(() => {
    if (!bookingOpen || !bookingDate || !profile.tenantId) return;
    let cancelled = false;
    setSlotsLoading(true);
    setSelectedSlot('');
    const qs = new URLSearchParams({
      tenantId: profile.tenantId,
      date: bookingDate,
      timezone: profile.timeZone,
    });
    if (selectedServiceId && !selectedServiceId.startsWith('seo-')) {
      qs.set('serviceId', selectedServiceId);
    }

    fetch(`/api/availability/slots?${qs.toString()}`)
      .then((r) => r.json())
      .then((data) => {
        if (cancelled) return;
        const list: BookingSlotOption[] = Array.isArray(data?.slots)
          ? data.slots.filter((s: BookingSlotOption) => s.available !== false)
          : [];
        setSlots(list);
        if (list.length > 0) {
          const first = list[0];
          setSelectedSlot(first.startTime || first.time || first.label || '');
        }
      })
      .catch(() => {
        if (!cancelled) setSlots([]);
      })
      .finally(() => {
        if (!cancelled) setSlotsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [bookingOpen, bookingDate, selectedServiceId, profile.tenantId, profile.timeZone]);

  const copyValue = useCallback(async (value: string, key: string) => {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((curr) => (curr === key ? null : curr)), 2200);
    } catch {
      // Fallback ignored
    }
  }, []);

  const handleTriggerShare = useCallback(async () => {
    trackEvent('share_click');
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: profile.businessName,
          text:
            profile.tagline ||
            `Connect with ${profile.businessName}${locationLabel ? ` in ${locationLabel}` : ''}`,
          url: shareUrl,
        });
        return;
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') return;
      }
    }
    setShareOpen(true);
  }, [profile.businessName, profile.tagline, locationLabel, shareUrl, trackEvent]);

  const scrollToSection = useCallback((sectionId: string) => {
    setActiveSection(sectionId);
    const el = document.getElementById(sectionId);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, []);

  const scrollToInquiry = useCallback((message?: string) => {
    if (message) {
      setInqMessage(message);
    }
    const el = document.getElementById('bgos-inquiry-section');
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      const textarea = el.querySelector('textarea') || el.querySelector('input');
      if (textarea) textarea.focus();
    }
  }, []);

  const openBookingModal = useCallback((serviceId?: string) => {
    trackEvent('book_open');
    if (serviceId) setSelectedServiceId(serviceId);
    setBookSuccess(null);
    setBookError(null);
    setBookingOpen(true);
  }, [trackEvent]);

  const openPayModal = useCallback(
    (override?: BgosPagePaymentConfig | null) => {
      trackEvent('upi_open');
      setUpiOverride(override ?? null);
      setUpiOpen(true);
    },
    [trackEvent],
  );

  const handleOpenUpiCustomLink = useCallback(
    (link: BgosCustomLink) => {
      const parsed = parseUpiDeepLink(link.url);
      if (!parsed) return;
      openPayModal({
        enabled: true,
        label: link.title || 'Pay Now / UPI',
        upiId: parsed.upiId,
        note: parsed.note || link.subtitle,
        suggestedAmount: parsed.amount ?? null,
      });
    },
    [openPayModal],
  );

  const openActionForService = useCallback(
    (svc: BgosPublicService) => {
      if (profile.bookingEnabled) {
        openBookingModal(svc.id);
      } else {
        setInqServiceId(svc.id);
        scrollToInquiry(`Hi, I would like a quote for ${svc.name}.`);
      }
    },
    [openBookingModal, profile.bookingEnabled, scrollToInquiry],
  );

  const handleInquirySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setInqError(null);
    setInqSuccess(null);
    setInqSubmitting(true);
    try {
      const matchedSvc = profile.services.find((s) => s.id === inqServiceId);
      const res = await fetch(
        `/api/public/business/${encodeURIComponent(profile.slug)}/inquiry`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: inqName.trim(),
            phone: inqPhone.trim(),
            email: inqEmail.trim() || undefined,
            serviceId:
              matchedSvc && !matchedSvc.id.startsWith('seo-') ? matchedSvc.id : undefined,
            serviceName: matchedSvc?.name || undefined,
            message: inqMessage.trim() || undefined,
            utmSource: inboundUtmSource,
          }),
        },
      );
      const data = await res.json();
      if (!res.ok) {
        setInqError(data?.error || 'Could not send request. Please try again.');
        return;
      }
      setInqSuccess(data.message || 'Thank you! We received your request.');
      setInqName('');
      setInqPhone('');
      setInqEmail('');
      setInqMessage('');
    } catch {
      setInqError('Network error while sending request. Please try again.');
    } finally {
      setInqSubmitting(false);
    }
  };

  const handleBookingSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBookError(null);
    setBookSuccess(null);

    const matchedSvc = profile.services.find((s) => s.id === selectedServiceId);

    // Fallback cleanly to callback inquiry if owner has not configured calendar slots
    if (slots.length === 0 && !selectedSlot) {
      setBookSubmitting(true);
      try {
        const res = await fetch(
          `/api/public/business/${encodeURIComponent(profile.slug)}/inquiry`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              name: bookName.trim(),
              phone: bookPhone.trim(),
              email: bookEmail.trim() || undefined,
              serviceId:
                matchedSvc && !matchedSvc.id.startsWith('seo-') ? matchedSvc.id : undefined,
              serviceName: matchedSvc?.name || undefined,
              utmSource: inboundUtmSource,
              message: [
                `Requested date: ${bookingDate}`,
                bookNotes.trim() || null,
              ]
                .filter(Boolean)
                .join('\n'),
            }),
          },
        );
        const data = await res.json();
        if (!res.ok) {
          setBookError(data?.error || 'Unable to submit booking request.');
          return;
        }
        setBookSuccess(
          data.message ||
            'Booking request received! The business will confirm your time shortly.',
        );
      } catch {
        setBookError('Network error while confirming request.');
      } finally {
        setBookSubmitting(false);
      }
      return;
    }

    const effectiveEmail =
      bookEmail.trim() || `${bookPhone.replace(/[^0-9]/g, '') || 'guest'}@guest.bgos.local`;

    setBookSubmitting(true);
    try {
      const res = await fetch('/api/public/scheduling/book', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tenantId: profile.tenantId,
          tenantSlug: profile.slug,
          source: isGoogleAiModeSource(inboundUtmSource)
            ? GOOGLE_AI_MODE_SOURCE
            : 'bgos_business_page',
          utmSource: inboundUtmSource,
          date: bookingDate,
          time: selectedSlot || '10:00',
          timezone: profile.timeZone,
          serviceName: matchedSvc?.name || 'Appointment',
          price: matchedSvc?.price ?? 0,
          currency: profile.currency,
          customer: {
            name: bookName.trim(),
            phone: bookPhone.trim(),
            email: effectiveEmail,
            notes: bookNotes.trim(),
          },
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setBookError(data?.error || 'Unable to complete booking. Try another slot.');
        return;
      }
      setBookSuccess(
        `Appointment confirmed for ${bookingDate} at ${selectedSlot || 'scheduled time'}!`,
      );
    } catch {
      setBookError('Network error while scheduling appointment.');
    } finally {
      setBookSubmitting(false);
    }
  };

  const bottomPaddingClass = bagSummary.count > 0 ? 'pb-40 sm:pb-14' : 'pb-24 sm:pb-14';
  const mainContainerWidth = tokens.isBioCard
    ? 'max-w-lg'
    : isFreeLinkMode || tokens.isLinkHub
      ? 'max-w-2xl'
      : 'max-w-5xl';

  const websiteTpl = (profile.websiteTemplate || '').toLowerCase();
  if (!isFreeLinkMode && ['clean', 'elegant', 'bold', 'warm', 'direct', 'gallery'].includes(websiteTpl)) {
    return <LocaloWebsiteView profile={profile} chatbotMeta={chatbotMeta} />;
  }

  return (
    <div className={`min-h-screen transition-colors ${tokens.pageBgClass} ${bottomPaddingClass}`}>
      {/* Sticky App Header + Quick Section Jump Bar (hidden in minimal Bio Card mode) */}
      {!tokens.isBioCard && (
        <header className={`sticky top-0 z-30 border-b backdrop-blur-md ${tokens.headerBgClass}`}>
        <div className={`mx-auto flex ${mainContainerWidth} items-center justify-between gap-2 px-3.5 py-2.5 sm:gap-2.5 sm:px-6`}>
          <button
            type="button"
            onClick={() => scrollToSection('overview')}
            className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
          >
            {profile.logoUrl && !logoError ? (
              <img
                src={profile.logoUrl}
                alt={profile.businessName}
                onError={() => setLogoError(true)}
                className="h-9 w-9 shrink-0 rounded-xl border border-slate-200 bg-white object-contain p-0.5"
              />
            ) : (
              <div
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-xs font-bold shadow-xs"
                style={{ backgroundColor: accent, color: accentText }}
              >
                {getInitials(profile.businessName)}
              </div>
            )}
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <p className={`truncate text-sm font-bold leading-tight ${tokens.headingTextClass}`}>
                  {profile.businessName}
                </p>
                {profile.isGoogleVerified && (
                  <ShieldCheck
                    className="h-3.5 w-3.5 shrink-0 text-emerald-600"
                    aria-label="Google Verified"
                  />
                )}
              </div>
              <p className={`truncate text-[11px] ${tokens.mutedTextClass}`}>
                {todayHours.statusLabel
                  ? `${todayHours.statusLabel}${todayHours.detailLabel ? ` · ${todayHours.detailLabel}` : ''}`
                  : locationLabel || profile.category}
              </p>
            </div>
          </button>

          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            {profile.phone && (
              <a
                href={`tel:${profile.phone}`}
                onClick={() => trackEvent('call_click')}
                aria-label={`Call ${profile.businessName}`}
                className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 sm:hidden"
              >
                <Phone className="h-4 w-4" />
              </a>
            )}
            <a
              href={vcardUrl}
              className="hidden sm:inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors"
            >
              <UserPlus className="h-3.5 w-3.5" />
              Save Contact
            </a>
            <button
              type="button"
              onClick={() => {
                trackEvent('share_click');
                setShareOpen(true);
              }}
              aria-label="Open QR code and share options"
              className="inline-flex h-9 items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors"
            >
              <QrCode className="h-4 w-4" />
              <span className="hidden sm:inline">QR</span>
            </button>
            <button
              type="button"
              onClick={handleTriggerShare}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl px-3 text-xs font-semibold shadow-xs transition-opacity hover:opacity-90"
              style={{ backgroundColor: accent, color: accentText }}
            >
              <Share2 className="h-3.5 w-3.5" />
              <span>Share</span>
            </button>
          </div>
        </div>

        {/* Scrollable Section Jump Pills */}
        {sectionNavItems.length > 1 && (
          <nav
            aria-label="Page sections"
            className={`mx-auto flex ${mainContainerWidth} items-center gap-1.5 overflow-x-auto border-t ${tokens.borderClass} px-3.5 py-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:px-6`}
          >
            {sectionNavItems.map((item) => {
              const isActive = activeSection === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => scrollToSection(item.id)}
                  className={`shrink-0 rounded-full px-3 py-1 text-xs font-semibold transition-colors ${
                    isActive
                      ? 'shadow-xs'
                      : tokens.isDark
                        ? 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                        : 'bg-slate-100/80 text-slate-600 hover:bg-slate-200/70 hover:text-slate-900'
                  }`}
                  style={
                    isActive
                      ? { backgroundColor: accent, color: accentText }
                      : undefined
                  }
                >
                  {item.label}
                </button>
              );
            })}
          </nav>
        )}
      </header>
      )}

      {/* Main Content Container */}
      <main className={`mx-auto ${mainContainerWidth} px-3.5 ${tokens.isBioCard ? 'pt-6 sm:pt-10' : 'pt-3.5 sm:px-6 sm:pt-6'}`}>
        {tokens.isBioCard ? (
          <section
            id="overview"
            className={`scroll-mt-16 overflow-hidden rounded-[2rem] border p-5 sm:p-7 ${tokens.cardBgClass}`}
          >
            {/* Minimal Linktree-style top controls */}
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setShareOpen(true)}
                aria-label="Open page QR code"
                className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-slate-200/80 bg-white/80 text-slate-800 shadow-2xs hover:bg-white transition-colors"
              >
                <QrCode className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={handleTriggerShare}
                aria-label={`Share ${profile.businessName}`}
                className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-slate-200/80 bg-white/80 text-slate-800 shadow-2xs hover:bg-white transition-colors"
              >
                <Share2 className="h-4 w-4" />
              </button>
            </div>

            {/* Centered Circular Avatar + Name + Short Bio */}
            <div className="mt-2 flex flex-col items-center text-center">
              {profile.logoUrl && !logoError ? (
                <div className="h-20 w-20 overflow-hidden rounded-full border-2 border-white bg-white shadow-md">
                  <img
                    src={profile.logoUrl}
                    alt={`${profile.businessName} logo`}
                    onError={() => setLogoError(true)}
                    className="h-full w-full object-contain p-1"
                  />
                </div>
              ) : (
                <div
                  className="flex h-20 w-20 items-center justify-center rounded-full border-2 border-white text-2xl font-extrabold shadow-md"
                  style={{ backgroundColor: accent, color: accentText }}
                >
                  {getInitials(profile.businessName)}
                </div>
              )}

              <div className="mt-3.5 flex items-center justify-center gap-1.5">
                <h1 className={`text-xl font-extrabold tracking-tight sm:text-2xl ${tokens.headingTextClass}`}>
                  {profile.businessName}
                </h1>
                {profile.isGoogleVerified && (
                  <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-600" aria-label="Google Verified" />
                )}
              </div>

              {profile.tagline && (
                <p className={`mt-1 max-w-sm text-sm leading-relaxed ${tokens.bodyTextClass}`}>
                  {profile.tagline}
                </p>
              )}

              {showSocialLinks && (
                <HeroSocialIconStrip
                  socialEntries={activeSocialEntries}
                  email={profile.email}
                  website={profile.website}
                  isDark={tokens.isDark}
                  centered
                  onTrackSocialClick={() => trackEvent('custom_link')}
                />
              )}
            </div>

            {/* Direct Business Action Pills (Booking / WhatsApp / Call / Pay UPI) */}
            <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
              {!isFreeLinkMode && profile.bookingEnabled && (
                <button
                  type="button"
                  onClick={() => openBookingModal()}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full px-4 py-2 text-xs font-bold shadow-xs hover:opacity-95"
                  style={{ backgroundColor: accent, color: accentText }}
                >
                  <Calendar className="h-3.5 w-3.5" />
                  Book Now
                </button>
              )}
              {whatsappDirectUrl && (
                <a
                  href={whatsappDirectUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => trackEvent('whatsapp_click')}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full bg-emerald-600 px-4 py-2 text-xs font-bold text-white shadow-xs hover:bg-emerald-700"
                >
                  <MessageCircle className="h-3.5 w-3.5" />
                  WhatsApp
                </a>
              )}
              {showPayments && profile.paymentConfig?.enabled && (
                <button
                  type="button"
                  onClick={() => openPayModal()}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full border border-indigo-200 bg-indigo-50 px-4 py-2 text-xs font-bold text-indigo-900 hover:bg-indigo-100"
                >
                  <CreditCard className="h-3.5 w-3.5 text-indigo-700" />
                  {profile.paymentConfig.label || 'Pay Now / UPI'}
                </button>
              )}
              {profile.phone && (
                <a
                  href={`tel:${profile.phone}`}
                  onClick={() => trackEvent('call_click')}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full border border-slate-200 bg-white px-4 py-2 text-xs font-bold text-slate-800 hover:bg-slate-50"
                >
                  <Phone className="h-3.5 w-3.5 text-slate-600" />
                  Call
                </a>
              )}
            </div>

            {/* Stacked Linktree-style Links inside the Card */}
            {showCustomLinks && (profile.customLinks?.length || 0) > 0 && (
              <div className="mt-5">
                <CustomLinksSection
                  links={profile.customLinks || []}
                  accent={accent}
                  accentText={accentText}
                  buttonStyle={profile.buttonStyle}
                  tokens={tokens}
                  embeddedInCard
                  onLinkClick={(link) => trackEvent('custom_link', link.id)}
                  onUpiLinkClick={handleOpenUpiCustomLink}
                />
              </div>
            )}

            {/* Minimal Privacy / Utility Links Footer */}
            <div className={`mt-6 flex flex-wrap items-center justify-center gap-2 text-[11px] ${tokens.mutedTextClass}`}>
              <a href={vcardUrl} className="hover:underline">
                Save Contact
              </a>
              {profile.mapsUrl && (
                <>
                  <span>·</span>
                  <a href={profile.mapsUrl} target="_blank" rel="noopener noreferrer" className="hover:underline">
                    Directions
                  </a>
                </>
              )}
              {!isFreeLinkMode && profile.reviewUrl && (
                <>
                  <span>·</span>
                  <a href={profile.reviewUrl} target="_blank" rel="noopener noreferrer" className="hover:underline">
                    Reviews
                  </a>
                </>
              )}
            </div>

            {isFreeLinkMode && (
              <div className="mt-5 flex flex-col items-center gap-1.5 text-center">
                <a
                  href="https://bgos.site?utm_source=bio_card&utm_medium=free_link_card"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-full bg-white px-4 py-1.5 text-xs font-bold text-slate-900 shadow-sm ring-1 ring-slate-200 hover:bg-slate-50"
                >
                  <span>{profile.slug}.bgos.site</span>
                </a>
                <span className={`text-[11px] font-medium ${tokens.mutedTextClass}`}>
                  Get your own BGOS Business Page
                </span>
              </div>
            )}
          </section>
        ) : (
        /* Hero Profile Card */
        <section
          id="overview"
          className={`scroll-mt-32 overflow-hidden rounded-3xl border shadow-sm ${tokens.cardBgClass}`}
        >
          {/* Cover Banner (promotes gallery[0] if owner has not set coverImage; simplified gradient in free link mode) */}
          <div
            className={`relative w-full ${isFreeLinkMode ? 'h-24 sm:h-28' : 'h-44 sm:h-60'}`}
            style={{
              background:
                !isFreeLinkMode && heroBanner.url && !coverError
                  ? undefined
                  : `linear-gradient(135deg, ${accent}24 0%, ${accent}55 55%, #0f172a28 100%)`,
            }}
          >
            {!isFreeLinkMode && heroBanner.url && !coverError && (
              <img
                src={heroBanner.url}
                alt={`${profile.businessName} cover`}
                onError={() => setCoverError(true)}
                className="h-full w-full object-cover"
              />
            )}
            <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-slate-950/65 via-slate-950/15 to-transparent" />

            {showPhotos && profile.gallery.length > 0 && (
              <button
                type="button"
                onClick={() => setLightboxIndex(0)}
                className="absolute bottom-3 right-3 z-10 inline-flex items-center gap-1.5 rounded-full bg-slate-950/75 px-3 py-1.5 text-xs font-semibold text-white backdrop-blur-xs transition hover:bg-slate-950/90"
              >
                <ImageIcon className="h-3.5 w-3.5" />
                <span>
                  {profile.gallery.length} {profile.gallery.length === 1 ? 'Photo' : 'Photos'}
                </span>
              </button>
            )}
          </div>

          <div className="px-4 pb-5 pt-3 sm:px-7 sm:pb-6 sm:pt-4">
            {/* Avatar + Name Row */}
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between sm:gap-5">
              <div className="flex flex-col gap-3 sm:min-w-0 sm:flex-1 sm:flex-row sm:items-start sm:gap-5">
                {profile.logoUrl && !logoError ? (
                  <div className="relative z-10 -mt-12 h-20 w-20 shrink-0 overflow-hidden rounded-2xl border-4 border-white bg-white shadow-md sm:-mt-14 sm:h-24 sm:w-24">
                    <img
                      src={profile.logoUrl}
                      alt={`${profile.businessName} logo`}
                      onError={() => setLogoError(true)}
                      className="h-full w-full object-contain p-1.5"
                    />
                  </div>
                ) : (
                  <div
                    className="relative z-10 -mt-12 flex h-20 w-20 shrink-0 items-center justify-center rounded-2xl border-4 border-white text-2xl font-bold shadow-md sm:-mt-14 sm:h-24 sm:w-24 sm:text-3xl"
                    style={{ backgroundColor: accent, color: accentText }}
                  >
                    {getInitials(profile.businessName)}
                  </div>
                )}

                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h1 className={`text-xl font-extrabold tracking-tight sm:text-2xl ${tokens.headingTextClass}`}>
                      {profile.businessName}
                    </h1>
                    {profile.isGoogleVerified && (
                      <span
                        title="Google Verified Business"
                        className="inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 ring-1 ring-emerald-200"
                      >
                        <ShieldCheck className="h-3.5 w-3.5" />
                        Google Verified
                      </span>
                    )}
                  </div>
                  <p className={`mt-1 text-xs font-medium sm:text-sm ${tokens.mutedTextClass}`}>
                    {profile.category}
                    {locationLabel ? ` · ${locationLabel}` : ''}
                  </p>
                </div>
              </div>

              {/* Primary Desktop Hero CTAs */}
              <div className="hidden shrink-0 sm:flex sm:flex-wrap sm:items-center sm:gap-2 sm:pt-0.5">
                {showChatbot && (
                  <button
                    type="button"
                    onClick={() => {
                      trackEvent('chat_open');
                      setChatOpen(true);
                    }}
                    className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm font-semibold text-slate-800 shadow-2xs transition hover:bg-slate-50"
                  >
                    {renderChatTriggerIcon('h-4 w-4', 'h-5 w-5')}
                    <span>Ask AI · Chat</span>
                  </button>
                )}
                {!isFreeLinkMode && (
                  profile.bookingEnabled ? (
                    <button
                      type="button"
                      onClick={() => openBookingModal()}
                      className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold shadow-sm transition-opacity hover:opacity-95"
                      style={{ backgroundColor: accent, color: accentText }}
                    >
                      <Calendar className="h-4 w-4" />
                      Book Appointment
                    </button>
                  ) : showInquiryForm ? (
                    <button
                      type="button"
                      onClick={() => scrollToInquiry()}
                      className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold shadow-sm transition-opacity hover:opacity-95"
                      style={{ backgroundColor: accent, color: accentText }}
                    >
                      <Send className="h-4 w-4" />
                      Request Callback
                    </button>
                  ) : null
                )}
                {whatsappDirectUrl && (
                  <a
                    href={whatsappDirectUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => trackEvent('whatsapp_click')}
                    className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-emerald-700 transition-colors"
                  >
                    <MessageCircle className="h-4 w-4" />
                    WhatsApp
                  </a>
                )}
              </div>
            </div>

            {profile.tagline && (
              <p className={`mt-3 text-sm leading-relaxed sm:text-base ${tokens.bodyTextClass}`}>
                {profile.tagline}
              </p>
            )}

            {/* Trust, Live Rating & Today Hours Pills */}
            <div className="mt-3 flex flex-wrap items-center gap-2">
              {profile.rating > 0 && profile.reviewCount > 0 && (
                <button
                  type="button"
                  onClick={() => scrollToSection('reviews')}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-amber-50 px-2.5 py-1.5 text-xs font-bold text-amber-900 ring-1 ring-amber-200/80 hover:bg-amber-100/80 transition-colors"
                >
                  <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-500" />
                  <span>{profile.rating.toFixed(1)}</span>
                  <span className="font-medium text-amber-800">
                    ({profile.reviewCount}{' '}
                    {profile.reviewCount === 1 ? 'review' : 'reviews'})
                  </span>
                </button>
              )}

              {todayHours.statusLabel && (
                <button
                  type="button"
                  onClick={() => scrollToSection('contact')}
                  className={`inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-xs font-semibold ring-1 transition-colors ${
                    todayHours.isOpen === true
                      ? 'bg-emerald-50 text-emerald-800 ring-emerald-200/80'
                      : todayHours.isOpen === false
                        ? 'bg-rose-50 text-rose-800 ring-rose-200/80'
                        : 'bg-slate-100 text-slate-700 ring-slate-200'
                  }`}
                >
                  <span
                    className={`h-2 w-2 rounded-full ${
                      todayHours.isOpen === true
                        ? 'bg-emerald-500'
                        : todayHours.isOpen === false
                          ? 'bg-rose-500'
                          : 'bg-slate-400'
                    }`}
                  />
                  <span>{todayHours.statusLabel}</span>
                  {todayHours.detailLabel && (
                    <span className="font-normal opacity-90">· {todayHours.detailLabel}</span>
                  )}
                </button>
              )}
            </div>

            {/* Mobile Primary Action Pair */}
            {!isFreeLinkMode && (
              <div className="mt-4 grid grid-cols-2 gap-2.5 sm:hidden">
                {profile.bookingEnabled ? (
                  <button
                    type="button"
                    onClick={() => openBookingModal()}
                    className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-2xl px-3.5 py-2.5 text-sm font-bold shadow-sm transition-opacity active:scale-[0.99]"
                    style={{ backgroundColor: accent, color: accentText }}
                  >
                    <Calendar className="h-4 w-4" />
                    Book Now
                  </button>
                ) : showInquiryForm ? (
                  <button
                    type="button"
                    onClick={() => scrollToInquiry()}
                    className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-2xl px-3.5 py-2.5 text-sm font-bold shadow-sm transition-opacity active:scale-[0.99]"
                    style={{ backgroundColor: accent, color: accentText }}
                  >
                    <Send className="h-4 w-4" />
                    Get Quote
                  </button>
                ) : profile.phone ? (
                  <a
                    href={`tel:${profile.phone}`}
                    onClick={() => trackEvent('call_click')}
                    className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-2xl border border-slate-200 bg-slate-900 px-3.5 py-2.5 text-sm font-bold text-white shadow-sm"
                  >
                    <Phone className="h-4 w-4" />
                    Call Now
                  </a>
                ) : null}

                {whatsappDirectUrl ? (
                  <a
                    href={whatsappDirectUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => trackEvent('whatsapp_click')}
                    className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-2xl bg-emerald-600 px-3.5 py-2.5 text-sm font-bold text-white shadow-sm hover:bg-emerald-700 active:scale-[0.99]"
                  >
                    <MessageCircle className="h-4 w-4" />
                    WhatsApp
                  </a>
                ) : profile.phone ? (
                  <a
                    href={`tel:${profile.phone}`}
                    onClick={() => trackEvent('call_click')}
                    className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-2xl border border-slate-200 bg-slate-900 px-3.5 py-2.5 text-sm font-bold text-white shadow-sm"
                  >
                    <Phone className="h-4 w-4" />
                    Call Now
                  </a>
                ) : (
                  <button
                    type="button"
                    onClick={() => scrollToInquiry()}
                    className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-2xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm font-bold text-slate-800"
                  >
                    <Send className="h-4 w-4" />
                    Message
                  </button>
                )}
              </div>
            )}

            {/* Free Link Card Mobile Primary Row */}
            {isFreeLinkMode && (
              <div className="mt-4 grid grid-cols-2 gap-2.5 sm:hidden">
                {whatsappDirectUrl && (
                  <a
                    href={whatsappDirectUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => trackEvent('whatsapp_click')}
                    className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-2xl bg-emerald-600 px-3.5 py-2.5 text-sm font-bold text-white shadow-sm"
                  >
                    <MessageCircle className="h-4 w-4" />
                    WhatsApp
                  </a>
                )}
                {profile.phone && (
                  <a
                    href={`tel:${profile.phone}`}
                    onClick={() => trackEvent('call_click')}
                    className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-2xl border border-slate-200 bg-slate-900 px-3.5 py-2.5 text-sm font-bold text-white shadow-sm"
                  >
                    <Phone className="h-4 w-4" />
                    Call Now
                  </a>
                )}
              </div>
            )}

            {/* Hero Social Icon Strip (Linktree-style direct social access) */}
            {showSocialLinks && (
              <HeroSocialIconStrip
                socialEntries={activeSocialEntries}
                email={profile.email}
                website={profile.website}
                isDark={tokens.isDark}
                onTrackSocialClick={() => trackEvent('custom_link')}
              />
            )}

            {/* Prominent Instant Pay / UPI Hero Action (Desktop + Mobile above the fold) */}
            {showPayments && profile.paymentConfig?.enabled && (
              <div className="mt-3.5">
                <button
                  type="button"
                  onClick={() => openPayModal()}
                  className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-2xl border border-indigo-200 bg-indigo-50 px-4 py-2.5 text-sm font-bold text-indigo-900 shadow-2xs transition-colors hover:bg-indigo-100 sm:w-auto"
                >
                  <CreditCard className="h-4 w-4 text-indigo-700" />
                  <span>{profile.paymentConfig.label || 'Pay Now / UPI'}</span>
                  {profile.paymentConfig.suggestedAmount && profile.paymentConfig.suggestedAmount > 0 ? (
                    <span className="rounded-lg bg-indigo-100 px-2 py-0.5 text-xs font-extrabold text-indigo-800">
                      {formatCurrency(profile.paymentConfig.suggestedAmount, profile.currency, { compact: true })}
                    </span>
                  ) : null}
                </button>
              </div>
            )}

            {/* Single-Row Scrollable Quick Action Strip */}
            <div className={`mt-4 flex items-center gap-2 overflow-x-auto border-t ${tokens.borderClass} pt-3.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden`}>
              {profile.phone && (
                <a
                  href={`tel:${profile.phone}`}
                  onClick={() => trackEvent('call_click')}
                  className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50/80 px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-100 transition-colors"
                >
                  <Phone className="h-3.5 w-3.5 text-slate-600" />
                  Call
                </a>
              )}

              {profile.mapsUrl && (
                <a
                  href={profile.mapsUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => trackEvent('directions_click')}
                  className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50/80 px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-100 transition-colors"
                >
                  <Navigation className="h-3.5 w-3.5 text-slate-600" />
                  Directions
                </a>
              )}

              {showChatbot && (
                <button
                  type="button"
                  onClick={() => {
                    trackEvent('chat_open');
                    setChatOpen(true);
                  }}
                  className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50/80 px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-100 transition-colors sm:hidden"
                >
                  {renderChatTriggerIcon('h-3.5 w-3.5', 'h-4 w-4')}
                  Ask AI
                </button>
              )}

              <a
                href={vcardUrl}
                className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50/80 px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-100 transition-colors"
              >
                <UserPlus className="h-3.5 w-3.5 text-slate-600" />
                Save Contact
              </a>

              {!isFreeLinkMode && profile.intakeFormSlug && (
                <Link
                  href={`/f/${encodeURIComponent(profile.intakeFormSlug)}`}
                  className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50/80 px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-100 transition-colors"
                >
                  <FileText className="h-3.5 w-3.5 text-slate-600" />
                  Quick Form
                </Link>
              )}

              <a
                href={whatsappShareUrl}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => trackEvent('share_click')}
                className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50/80 px-3 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 transition-colors"
              >
                <Share2 className="h-3.5 w-3.5 text-emerald-700" />
                Share
              </a>

              {!isFreeLinkMode && profile.reviewUrl && (
                <a
                  href={profile.reviewUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-xl border border-amber-200 bg-amber-50/80 px-3 py-2 text-xs font-semibold text-amber-900 hover:bg-amber-100 transition-colors"
                >
                  <Star className="h-3.5 w-3.5 text-amber-600" />
                  Review Us
                </a>
              )}
            </div>
          </div>
        </section>
        )}

        {/* Linktree-priority placement when Free Link Card mode OR Link Hub template is active */}
        {!tokens.isBioCard && (isFreeLinkMode || tokens.isLinkHub) && showCustomLinks && (profile.customLinks?.length || 0) > 0 && (
          <div className="mt-5">
            <CustomLinksSection
              links={profile.customLinks || []}
              accent={accent}
              accentText={accentText}
              buttonStyle={profile.buttonStyle}
              tokens={tokens}
              onLinkClick={(link) => trackEvent('custom_link', link.id)}
              onUpiLinkClick={handleOpenUpiCustomLink}
            />
          </div>
        )}

        {/* Mobile At-a-Glance Location & Hours Quick Cards (Avoids scrolling to bottom sidebar) */}
        {!tokens.isBioCard && (profile.address || todayHours.todayRangeLabel) && (
          <div className="mt-3.5 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:hidden">
            {todayHours.todayRangeLabel && (
              <button
                type="button"
                onClick={() => scrollToSection('contact')}
                className="flex items-center justify-between gap-3 rounded-2xl border border-slate-200/90 bg-white px-4 py-3 text-left shadow-2xs"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-700">
                    <Clock className="h-4 w-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                      Today ({todayWeekday || 'Hours'})
                    </p>
                    <p className="truncate text-xs font-bold text-slate-900">
                      {todayHours.todayRangeLabel}
                    </p>
                  </div>
                </div>
                <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" />
              </button>
            )}

            {(profile.address || locationLabel) && (
              <a
                href={profile.mapsUrl || '#contact'}
                target={profile.mapsUrl ? '_blank' : undefined}
                rel={profile.mapsUrl ? 'noopener noreferrer' : undefined}
                onClick={
                  profile.mapsUrl
                    ? undefined
                    : (e) => {
                        e.preventDefault();
                        scrollToSection('contact');
                      }
                }
                className="flex items-center justify-between gap-3 rounded-2xl border border-slate-200/90 bg-white px-4 py-3 text-left shadow-2xs"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-700">
                    <MapPin className="h-4 w-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                      Location
                    </p>
                    <p className="truncate text-xs font-bold text-slate-900">
                      {profile.address || locationLabel}
                    </p>
                  </div>
                </div>
                <Navigation className="h-4 w-4 shrink-0 text-slate-500" />
              </a>
            )}
          </div>
        )}

        {/* Counter QR Check-In Mode Banner */}
        {!isFreeLinkMode && isCheckinMode && profile.loyaltyConfig?.enabled && (
          <div className="mt-5">
            <CounterCheckinCard
              slug={profile.slug}
              businessName={profile.businessName}
              accent={accent}
              loyaltyConfig={profile.loyaltyConfig}
              instagramUrl={profile.socialLinks?.instagram || null}
              googleReviewUrl={profile.reviewUrl || (profile.slug ? `/r/${profile.slug}` : null)}
              isCheckinMode
              onCheckedIn={() => trackEvent('qr_checkin')}
            />
          </div>
        )}

        {/* Main Content Grid (single compact column in Free Link Card / Link Hub mode; 2-column grid in full hub) */}
        <div className={`mt-5 grid grid-cols-1 gap-5 lg:mt-6 ${isFreeLinkMode || tokens.isLinkHub ? '' : 'lg:grid-cols-12 lg:gap-6'}`}>
          {/* Primary Column */}
          {!isFreeLinkMode && (
            <div className={`space-y-5 lg:space-y-6 ${tokens.isLinkHub ? '' : 'lg:col-span-7'}`}>
              {!tokens.isLinkHub && showCustomLinks && (profile.customLinks?.length || 0) > 0 && (
                <CustomLinksSection
                  links={profile.customLinks || []}
                  accent={accent}
                  accentText={accentText}
                  buttonStyle={profile.buttonStyle}
                  tokens={tokens}
                  onLinkClick={(link) => trackEvent('custom_link', link.id)}
                  onUpiLinkClick={handleOpenUpiCustomLink}
                />
              )}

              {showMediaEmbeds && (profile.mediaEmbeds?.length || 0) > 0 && (
                <MediaEmbedsSection
                  embeds={profile.mediaEmbeds || []}
                  accent={accent}
                  tokens={tokens}
                />
              )}

              {/* About Us Section */}
              {showAbout && (
                <section
                  id="about"
                  className={`scroll-mt-32 rounded-2xl border p-4 shadow-sm sm:p-6 ${tokens.cardBgClass}`}
                >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p
                      className="text-[11px] font-bold uppercase tracking-wider"
                      style={{ color: accent }}
                    >
                      About Us
                    </p>
                    <h2 className="mt-0.5 text-base font-bold text-slate-900 sm:text-lg">
                      About {profile.businessName}
                    </h2>
                  </div>
                  {profile.isGoogleVerified && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 ring-1 ring-emerald-200/80">
                      <ShieldCheck className="h-3.5 w-3.5" />
                      Verified Profile
                    </span>
                  )}
                </div>
                <div className="mt-3 space-y-2.5 text-sm leading-relaxed text-slate-600">
                  {aboutSummaryParagraphs.map((paragraph, idx) => (
                    <p key={idx}>{paragraph}</p>
                  ))}
                </div>
                {profile.additionalCategories.length > 0 && (
                  <div className="mt-4 flex flex-wrap gap-1.5">
                    {profile.additionalCategories.map((cat) => (
                      <span
                        key={cat}
                        className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-600"
                      >
                        {cat}
                      </span>
                    ))}
                  </div>
                )}
              </section>
            )}

            {/* Products, Pickup & Delivery Storefront Section */}
            {showProducts &&
              (profile.products?.length > 0 ||
                profile.storeSettings?.foodOrderingEnabled ||
                profile.storeSettings?.deliveryEnabled) && (
                <section
                  id="products"
                  className="scroll-mt-32 rounded-2xl border border-slate-200/90 bg-white p-4 shadow-sm sm:p-6"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <ShoppingBag className="h-4 w-4 text-slate-600" />
                      <h2 className="text-base font-bold text-slate-900 sm:text-lg">
                        {profile.storeSettings?.foodOrderingEnabled
                          ? 'Menu & Products'
                          : 'Products'}
                      </h2>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {profile.storeSettings?.pickupEnabled && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 ring-1 ring-emerald-200/70">
                          Pickup
                        </span>
                      )}
                      {profile.storeSettings?.deliveryEnabled && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-blue-50 px-2.5 py-0.5 text-[11px] font-semibold text-blue-700 ring-1 ring-blue-200/70">
                          <Truck className="h-3 w-3" />
                          Delivery
                        </span>
                      )}
                      {profile.storeSettings?.foodOrderingEnabled && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-0.5 text-[11px] font-semibold text-amber-800 ring-1 ring-amber-200/70">
                          Food Ordering
                        </span>
                      )}
                      {bagSummary.count > 0 && (
                        <button
                          type="button"
                          onClick={() => setBagOpen(true)}
                          className="inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold shadow-xs transition-opacity hover:opacity-90"
                          style={{ backgroundColor: accent, color: accentText }}
                        >
                          <ShoppingBag className="h-3.5 w-3.5" />
                          Bag ({bagSummary.count})
                        </button>
                      )}
                    </div>
                  </div>

                  {profile.products?.length > 0 ? (
                    <>
                      <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
                        {profile.products.map((prod) => {
                          const qtyInBag = bag[prod.id] || 0;
                          return (
                            <div
                              key={prod.id}
                              className={`flex flex-col justify-between gap-3 rounded-2xl border p-3.5 transition-colors ${
                                qtyInBag > 0
                                  ? 'border-emerald-300 bg-emerald-50/40'
                                  : 'border-slate-200/80 bg-slate-50/45'
                              }`}
                            >
                              <div className="flex gap-3">
                                {prod.imageUrl ? (
                                  <img
                                    src={prod.imageUrl}
                                    alt={prod.name}
                                    className="h-18 w-18 shrink-0 rounded-xl border border-slate-200 bg-white object-cover"
                                  />
                                ) : null}
                                <div className="min-w-0 flex-1">
                                  <div className="flex items-center justify-between gap-1.5">
                                    <span className="truncate text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                                      {prod.category}
                                    </span>
                                    {prod.inStock === false && (
                                      <span className="shrink-0 rounded bg-rose-100 px-1.5 py-0.5 text-[10px] font-bold text-rose-700">
                                        Out of stock
                                      </span>
                                    )}
                                  </div>
                                  <h3 className="truncate text-sm font-bold text-slate-900">
                                    {prod.name}
                                  </h3>
                                  {prod.description ? (
                                    <p className="mt-0.5 line-clamp-2 text-xs leading-relaxed text-slate-600">
                                      {prod.description}
                                    </p>
                                  ) : null}
                                </div>
                              </div>

                              <div className="flex items-center justify-between gap-2 border-t border-slate-200/60 pt-2.5">
                                <span className="text-sm font-extrabold text-slate-900">
                                  {prod.price && prod.price > 0
                                    ? formatCurrency(prod.price, profile.currency, {
                                        compact: true,
                                      })
                                    : 'Price on inquiry'}
                                </span>
                                <div className="flex items-center gap-1.5">
                                  {cleanWaDigits && (
                                    <a
                                      href={`https://wa.me/${cleanWaDigits}?text=${encodeURIComponent(
                                        `Hi ${profile.businessName}, I would like to order "${prod.name}"${prod.price ? ` (${formatCurrency(prod.price, profile.currency)})` : ''}. Please confirm availability and delivery.`,
                                      )}`}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      aria-label={`Order ${prod.name} on WhatsApp`}
                                      className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 transition-colors"
                                      title="Order via WhatsApp"
                                    >
                                      <MessageCircle className="h-4 w-4" />
                                    </a>
                                  )}
                                  {prod.inStock === false ? null : qtyInBag > 0 ? (
                                    <div className="inline-flex items-center rounded-xl border border-emerald-300 bg-white shadow-2xs">
                                      <button
                                        type="button"
                                        onClick={() => adjustBagQty(prod.id, -1)}
                                        className="flex h-9 w-8 items-center justify-center text-slate-700 hover:bg-slate-50"
                                        aria-label={`Remove one ${prod.name}`}
                                      >
                                        <Minus className="h-3.5 w-3.5" />
                                      </button>
                                      <span className="min-w-[24px] text-center text-xs font-bold text-slate-900">
                                        {qtyInBag}
                                      </span>
                                      <button
                                        type="button"
                                        onClick={() => adjustBagQty(prod.id, 1)}
                                        className="flex h-9 w-8 items-center justify-center text-slate-700 hover:bg-slate-50"
                                        aria-label={`Add one ${prod.name}`}
                                      >
                                        <Plus className="h-3.5 w-3.5" />
                                      </button>
                                    </div>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => adjustBagQty(prod.id, 1)}
                                      className="inline-flex min-h-[36px] items-center gap-1 rounded-xl px-3.5 py-1.5 text-xs font-bold shadow-xs transition-opacity hover:opacity-90"
                                      style={{ backgroundColor: accent, color: accentText }}
                                    >
                                      <Plus className="h-3.5 w-3.5" />
                                      Add
                                    </button>
                                  )}
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>

                      {bagSummary.count > 0 && (
                        <div className="mt-4 hidden sm:flex sm:flex-wrap sm:items-center sm:justify-between sm:gap-3 rounded-xl border border-emerald-200 bg-emerald-50/90 p-3.5">
                          <div>
                            <p className="text-xs font-bold uppercase tracking-wide text-emerald-800">
                              Your Order Bag ({bagSummary.count}{' '}
                              {bagSummary.count === 1 ? 'item' : 'items'})
                            </p>
                            <p className="text-sm font-extrabold text-slate-900">
                              {bagSummary.subtotal > 0
                                ? `${formatCurrency(bagSummary.subtotal, profile.currency, { compact: true })}${bagSummary.hasUnpricedItems ? ' + quote items' : ''}`
                                : 'Quote on request'}
                            </p>
                          </div>
                          <div className="flex flex-wrap items-center gap-2">
                            {cleanWaDigits && (
                              <a
                                href={`https://wa.me/${cleanWaDigits}?text=${encodeURIComponent(
                                  buildWhatsappBagText({
                                    businessName: profile.businessName,
                                    currency: profile.currency,
                                    items: bagSummary.items,
                                    subtotal: bagSummary.subtotal,
                                  }),
                                )}`}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-white px-3 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-50"
                              >
                                <MessageCircle className="h-3.5 w-3.5" />
                                WhatsApp Bag
                              </a>
                            )}
                            <button
                              type="button"
                              onClick={() => setBagOpen(true)}
                              className="inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-bold shadow-sm hover:opacity-95"
                              style={{ backgroundColor: accent, color: accentText }}
                            >
                              <ShoppingBag className="h-3.5 w-3.5" />
                              {showPayments && profile.paymentConfig?.enabled
                                ? 'Review, Place Order & Pay'
                                : 'Review & Place Order'}
                            </button>
                          </div>
                        </div>
                      )}
                    </>
                  ) : (
                    <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200/70 bg-slate-50/60 px-4 py-3">
                      <p className="text-xs text-slate-600">
                        Available for{' '}
                        {[
                          profile.storeSettings?.pickupEnabled ? 'store pickup' : null,
                          profile.storeSettings?.deliveryEnabled ? 'local delivery' : null,
                          profile.storeSettings?.foodOrderingEnabled ? 'food ordering' : null,
                        ]
                          .filter(Boolean)
                          .join(' & ')}
                        . Send your order request below or message us directly.
                      </p>
                      {profile.storeSettings?.orderActionUrl ? (
                        <a
                          href={profile.storeSettings.orderActionUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-semibold"
                          style={{ backgroundColor: accent, color: accentText }}
                        >
                          Order Online
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      ) : null}
                    </div>
                  )}
                </section>
              )}

            {/* Services Section */}
            {showServices && profile.services.length > 0 && (
              <section
                id="services"
                className="scroll-mt-32 rounded-2xl border border-slate-200/90 bg-white p-4 shadow-sm sm:p-6"
              >
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-base font-bold text-slate-900 sm:text-lg">Services</h2>
                  <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-600">
                    {profile.services.length} available
                  </span>
                </div>

                <div className="mt-4 space-y-3">
                  {profile.services.map((svc) => {
                    const hasLongDesc = Boolean(svc.description && svc.description.length > 120);
                    const isExpanded = Boolean(expandedServiceIds[svc.id]);
                    return (
                      <div
                        key={svc.id}
                        className="flex flex-col justify-between gap-3 rounded-2xl border border-slate-200/80 bg-slate-50/45 p-4 sm:flex-row sm:items-center"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className="text-sm font-bold text-slate-900">{svc.name}</h3>
                            {svc.duration ? (
                              <span className="inline-flex items-center gap-1 rounded-md bg-white px-2 py-0.5 text-[11px] font-medium text-slate-600 ring-1 ring-slate-200">
                                <Clock className="h-3 w-3 text-slate-400" />
                                {svc.duration} min
                              </span>
                            ) : null}
                          </div>
                          {svc.description && (
                            <div className="mt-1">
                              <p
                                className={`text-xs leading-relaxed text-slate-600 ${
                                  isExpanded ? '' : 'line-clamp-2'
                                }`}
                              >
                                {svc.description}
                              </p>
                              {hasLongDesc && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setExpandedServiceIds((prev) => ({
                                      ...prev,
                                      [svc.id]: !prev[svc.id],
                                    }))
                                  }
                                  className="mt-1 text-[11px] font-semibold text-slate-700 underline decoration-slate-300 underline-offset-2"
                                >
                                  {isExpanded ? 'Show less' : 'Read more'}
                                </button>
                              )}
                            </div>
                          )}
                        </div>

                        <div className="flex shrink-0 items-center justify-between gap-3 border-t border-slate-200/50 pt-2.5 sm:flex-col sm:items-end sm:gap-1.5 sm:border-t-0 sm:pt-0">
                          <span className="text-sm font-extrabold text-slate-900">
                            {svc.isInquiryOnly || !svc.price || svc.price <= 0
                              ? 'Request Quote'
                              : formatCurrency(svc.price, profile.currency, { compact: true })}
                          </span>
                          <button
                            type="button"
                            onClick={() => openActionForService(svc)}
                            className="min-h-[38px] rounded-xl px-4 py-1.5 text-xs font-bold shadow-xs transition-opacity hover:opacity-90"
                            style={{ backgroundColor: accent, color: accentText }}
                          >
                            {profile.bookingEnabled ? 'Book Now' : 'Inquire'}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {profile.intakeFormSlug && (
                  <div className="mt-4 flex items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-slate-50 px-4 py-3">
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-slate-900">
                        Prefer filling a quick service form?
                      </p>
                      <p className="text-[11px] text-slate-500">
                        Share your exact requirements in under 60 seconds.
                      </p>
                    </div>
                    <Link
                      href={`/f/${encodeURIComponent(profile.intakeFormSlug)}`}
                      className="shrink-0 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-100"
                    >
                      Open Form
                    </Link>
                  </div>
                )}
              </section>
            )}

            {/* Activities, Events & Special Offers (Snap carousel on mobile, 2-col grid on sm+) */}
            {profile.activities && profile.activities.length > 0 && (
              <section
                id="activities"
                className="scroll-mt-32 rounded-2xl border border-slate-200/90 bg-white p-4 shadow-sm sm:p-6"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Sparkles className="h-4 w-4 text-amber-500" />
                    <h2 className="text-base font-bold text-slate-900 sm:text-lg">
                      Offers, Events &amp; Updates
                    </h2>
                  </div>
                  <span className="text-xs font-medium text-slate-500">
                    {profile.activities.length} active
                  </span>
                </div>

                <div className="mt-4 -mx-4 flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 pb-1 sm:mx-0 sm:grid sm:grid-cols-2 sm:overflow-visible sm:px-0 sm:pb-0">
                  {profile.activities.map((act) => {
                    const typeBadge =
                      act.type === 'offer'
                        ? { label: 'Special Offer', cls: 'bg-amber-50 text-amber-800 ring-amber-200/80' }
                        : act.type === 'event'
                          ? { label: 'Event', cls: 'bg-indigo-50 text-indigo-700 ring-indigo-200/80' }
                          : { label: 'Update', cls: 'bg-emerald-50 text-emerald-700 ring-emerald-200/80' };
                    const isOffer = act.type === 'offer' || act.actionType === 'ORDER';
                    const hasValidExternalUrl = isExternalValidUrl(act.actionUrl, profile.slug);
                    const ctaLabel =
                      act.actionType === 'BOOK'
                        ? 'Book Now'
                        : act.actionType === 'ORDER'
                          ? 'Order Now'
                          : act.actionType === 'CALL'
                            ? 'Call Now'
                            : act.type === 'offer'
                              ? 'Claim Offer'
                              : 'Learn More';

                    return (
                      <div
                        key={act.id}
                        className="flex w-[80vw] max-w-[310px] shrink-0 snap-start flex-col justify-between gap-3 rounded-2xl border border-slate-200/80 bg-slate-50/45 p-4 transition-shadow hover:shadow-xs sm:w-auto sm:max-w-none"
                      >
                        <div
                          className="cursor-pointer space-y-2 transition-opacity hover:opacity-95"
                          onClick={() => setSelectedActivity(act)}
                        >
                          {act.imageUrl ? (
                            <img
                              src={act.imageUrl}
                              alt={act.title}
                              className="h-36 w-full rounded-xl border border-slate-200 bg-white object-cover"
                            />
                          ) : null}
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10.5px] font-bold ring-1 ${typeBadge.cls}`}
                            >
                              <Tag className="h-2.5 w-2.5" />
                              {typeBadge.label}
                            </span>
                            {(act.startDate || act.endDate) && (
                              <span className="inline-flex items-center gap-1 rounded-full bg-white px-2 py-0.5 text-[10.5px] font-semibold text-slate-600 ring-1 ring-slate-200">
                                <Calendar className="h-2.5 w-2.5 text-slate-400" />
                                {act.startDate || 'Now'}
                                {act.endDate && act.endDate !== act.startDate
                                  ? ` → ${act.endDate}`
                                  : ''}
                              </span>
                            )}
                          </div>
                          <h3 className="line-clamp-2 text-sm font-bold text-slate-900">
                            {act.title}
                          </h3>
                          {act.summary ? (
                            <p className="line-clamp-3 text-xs leading-relaxed text-slate-600">
                              {act.summary}
                            </p>
                          ) : null}
                          <Link
                            href={`/blog/${encodeURIComponent(act.id)}`}
                            onClick={(e) => e.stopPropagation()}
                            className="inline-block text-xs font-bold hover:underline"
                            style={{ color: accent }}
                          >
                            Read full post →
                          </Link>
                        </div>

                        <div className="space-y-2 pt-1">
                          {act.couponCode ? (
                            <button
                              type="button"
                              onClick={() => void copyValue(act.couponCode!, `coupon_${act.id}`)}
                              className="flex w-full items-center justify-between rounded-xl border border-dashed border-amber-400 bg-amber-50/90 px-3 py-1.5 text-[11px] font-bold text-amber-900 hover:bg-amber-100/80"
                            >
                              <span>
                                Code: <span className="font-mono">{act.couponCode}</span>
                              </span>
                              <span className="inline-flex items-center gap-1">
                                {copiedKey === `coupon_${act.id}` ? (
                                  <>
                                    <Check className="h-3 w-3 text-emerald-700" />
                                    Copied
                                  </>
                                ) : (
                                  <>
                                    <Copy className="h-3 w-3" />
                                    Copy
                                  </>
                                )}
                              </span>
                            </button>
                          ) : null}

                          {act.actionType === 'CALL' && profile.phone ? (
                            <a
                              href={`tel:${profile.phone}`}
                              className="inline-flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold transition-opacity hover:opacity-90"
                              style={{ backgroundColor: accent, color: accentText }}
                            >
                              <Phone className="h-3.5 w-3.5" />
                              {ctaLabel}
                            </a>
                          ) : act.actionType === 'BOOK' && profile.bookingEnabled ? (
                            <button
                              type="button"
                              onClick={() => openBookingModal()}
                              className="inline-flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold transition-opacity hover:opacity-90"
                              style={{ backgroundColor: accent, color: accentText }}
                            >
                              <Calendar className="h-3.5 w-3.5" />
                              {ctaLabel}
                            </button>
                          ) : hasValidExternalUrl ? (
                            <a
                              href={act.actionUrl!}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold transition-opacity hover:opacity-90"
                              style={{ backgroundColor: accent, color: accentText }}
                            >
                              {ctaLabel}
                              <ExternalLink className="h-3 w-3" />
                            </a>
                          ) : isOffer ? (
                            <div className="flex gap-1.5">
                              {cleanWaDigits ? (
                                <a
                                  href={`https://wa.me/${cleanWaDigits}?text=${encodeURIComponent(
                                    `Hi ${profile.businessName}, I want to claim the offer: "${act.title}"${act.couponCode ? ` (Coupon: ${act.couponCode})` : ''}. Please share details and pricing.`,
                                  )}`}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-2 text-xs font-bold text-white hover:bg-emerald-700 transition-colors"
                                >
                                  <MessageCircle className="h-3.5 w-3.5" />
                                  <span>{ctaLabel}</span>
                                </a>
                              ) : profile.products?.length > 0 ? (
                                <button
                                  type="button"
                                  onClick={() => scrollToSection('products')}
                                  className="inline-flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold transition-opacity hover:opacity-90"
                                  style={{ backgroundColor: accent, color: accentText }}
                                >
                                  <ShoppingBag className="h-3.5 w-3.5" />
                                  <span>{ctaLabel}</span>
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setSelectedActivity(act)}
                                  className="inline-flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold transition-opacity hover:opacity-90"
                                  style={{ backgroundColor: accent, color: accentText }}
                                >
                                  {ctaLabel}
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => setSelectedActivity(act)}
                                className="inline-flex min-h-[40px] items-center justify-center rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors"
                              >
                                Details
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setSelectedActivity(act)}
                              className="inline-flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold transition-opacity hover:opacity-90"
                              style={{ backgroundColor: accent, color: accentText }}
                            >
                              {ctaLabel}
                            </button>
                          )}

                          {act.searchUrl && (
                            <a
                              href={act.searchUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex w-full items-center justify-center gap-1 pt-0.5 text-[11px] font-medium text-slate-500 hover:text-blue-600 transition-colors"
                            >
                              <Globe className="h-3 w-3 text-blue-500" />
                              <span>View on Google</span>
                              <ExternalLink className="h-2.5 w-2.5" />
                            </a>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            )}

            {/* Photos Gallery (Horizontal swipeable strip on mobile, 3-col grid on sm+) */}
            {showPhotos && profile.gallery.length > 0 && (
              <section
                id="photos"
                className="scroll-mt-32 rounded-2xl border border-slate-200/90 bg-white p-4 shadow-sm sm:p-6"
              >
                <div className="flex items-center justify-between gap-2">
                  <h2 className="flex items-center gap-2 text-base font-bold text-slate-900 sm:text-lg">
                    <ImageIcon className="h-4 w-4 text-slate-500" />
                    Photos
                  </h2>
                  <button
                    type="button"
                    onClick={() => setLightboxIndex(0)}
                    className="text-xs font-semibold text-slate-600 hover:text-slate-900"
                  >
                    View all ({profile.gallery.length})
                  </button>
                </div>

                <div className="mt-4 -mx-4 flex snap-x snap-mandatory gap-2.5 overflow-x-auto px-4 pb-1 sm:mx-0 sm:grid sm:grid-cols-3 sm:overflow-visible sm:px-0 sm:pb-0">
                  {profile.gallery.slice(0, 9).map((item, idx) => (
                    <button
                      key={`${item.url}-${idx}`}
                      type="button"
                      onClick={() => setLightboxIndex(idx)}
                      className="group relative aspect-[4/3] w-[68vw] max-w-[260px] shrink-0 snap-start overflow-hidden rounded-2xl border border-slate-200 bg-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500 sm:aspect-square sm:w-auto sm:max-w-none"
                    >
                      <img
                        src={item.url}
                        alt={item.caption || `${profile.businessName} photo ${idx + 1}`}
                        className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                      />
                    </button>
                  ))}
                </div>
              </section>
            )}

            {/* Verified Customer & Google Reviews (Summary + Swipeable cards on mobile) */}
            {showReviews && (profile.reviews.length > 0 || profile.reviewUrl) && (
              <section
                id="reviews"
                className="scroll-mt-32 rounded-2xl border border-slate-200/90 bg-white p-4 shadow-sm sm:p-6"
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    {profile.rating > 0 && profile.reviewCount > 0 && (
                      <div className="flex h-12 w-12 shrink-0 flex-col items-center justify-center rounded-2xl bg-amber-50 ring-1 ring-amber-200/80">
                        <span className="text-base font-extrabold text-amber-950 leading-none">
                          {profile.rating.toFixed(1)}
                        </span>
                        <Star className="mt-0.5 h-3 w-3 fill-amber-400 text-amber-500" />
                      </div>
                    )}
                    <div>
                      <h2 className="text-base font-bold text-slate-900 sm:text-lg">
                        Customer Reviews
                      </h2>
                      {profile.rating > 0 && profile.reviewCount > 0 ? (
                        <p className="mt-0.5 text-xs text-slate-500">
                          Based on {profile.reviewCount}{' '}
                          {profile.reviewCount === 1 ? 'review' : 'reviews'}
                        </p>
                      ) : null}
                    </div>
                  </div>
                  {profile.reviewUrl && (
                    <a
                      href={profile.reviewUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 transition-colors"
                    >
                      <Star className="h-3.5 w-3.5 text-amber-500" />
                      Write Review
                    </a>
                  )}
                </div>

                {profile.reviews.length > 0 ? (
                  <div className="mt-4 -mx-4 flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 pb-1 sm:mx-0 sm:block sm:space-y-3 sm:overflow-visible sm:px-0 sm:pb-0">
                    {profile.reviews.map((rev) => {
                      const dateLabel = formatReviewDate(rev.createdAt);
                      const isLong = Boolean(rev.comment && rev.comment.length > 180);
                      const isExpanded = Boolean(expandedReviewIds[rev.id]);
                      return (
                        <article
                          key={rev.id}
                          className="flex w-[84vw] max-w-[330px] shrink-0 snap-start flex-col justify-between rounded-2xl border border-slate-200/80 bg-slate-50/50 p-4 sm:w-auto sm:max-w-none"
                        >
                          <div>
                            <div className="flex items-start justify-between gap-2.5">
                              <div className="flex min-w-0 items-center gap-2.5">
                                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-slate-200 text-xs font-bold text-slate-700">
                                  {getInitials(rev.authorName)}
                                </div>
                                <div className="min-w-0">
                                  <p className="truncate text-sm font-bold text-slate-900">
                                    {rev.authorName}
                                  </p>
                                  {dateLabel && (
                                    <p className="text-[11px] text-slate-400">{dateLabel}</p>
                                  )}
                                </div>
                              </div>
                              <div className="flex shrink-0 items-center gap-0.5 pt-0.5 text-amber-500">
                                {Array.from({ length: 5 }).map((_, i) => (
                                  <Star
                                    key={i}
                                    className={`h-3.5 w-3.5 ${
                                      i < Math.round(rev.rating)
                                        ? 'fill-amber-400 text-amber-400'
                                        : 'text-slate-300'
                                    }`}
                                  />
                                ))}
                              </div>
                            </div>

                            {rev.comment && (
                              <div className="mt-2.5">
                                <p
                                  className={`text-xs leading-relaxed text-slate-600 sm:text-sm ${
                                    isExpanded ? '' : 'line-clamp-4 sm:line-clamp-none'
                                  }`}
                                >
                                  {rev.comment}
                                </p>
                                {isLong && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setExpandedReviewIds((prev) => ({
                                        ...prev,
                                        [rev.id]: !prev[rev.id],
                                      }))
                                    }
                                    className="mt-1 text-[11px] font-semibold text-slate-700 underline decoration-slate-300 sm:hidden"
                                  >
                                    {isExpanded ? 'Show less' : 'Read full review'}
                                  </button>
                                )}
                              </div>
                            )}
                          </div>

                          {rev.replyText && (
                            <div className="mt-3 rounded-xl border-l-2 border-emerald-500 bg-white p-2.5 text-xs text-slate-600">
                              <span className="font-semibold text-slate-800">Owner reply:</span>{' '}
                              {rev.replyText}
                            </div>
                          )}
                        </article>
                      );
                    })}
                  </div>
                ) : (
                  <p className="mt-3 text-xs text-slate-500">
                    Share your experience with {profile.businessName} on Google.
                  </p>
                )}
              </section>
            )}

            {/* Business FAQs */}
            {showFaqs && profile.faqs.length > 0 && (
              <section
                id="faqs"
                className="scroll-mt-32 rounded-2xl border border-slate-200/90 bg-white p-4 shadow-sm sm:p-6"
              >
                <h2 className="text-base font-bold text-slate-900 sm:text-lg">
                  Frequently Asked Questions
                </h2>
                <div className="mt-3 divide-y divide-slate-100">
                  {profile.faqs.map((faq, idx) => {
                    const isOpen = openFaqIndex === idx;
                    return (
                      <div key={idx} className="py-3 first:pt-1 last:pb-0">
                        <button
                          type="button"
                          onClick={() => setOpenFaqIndex(isOpen ? null : idx)}
                          className="flex min-h-[40px] w-full items-center justify-between gap-3 text-left text-sm font-semibold text-slate-900"
                        >
                          <span>{faq.question}</span>
                          <ChevronDown
                            className={`h-4 w-4 shrink-0 text-slate-400 transition-transform ${
                              isOpen ? 'rotate-180' : ''
                            }`}
                          />
                        </button>
                        {isOpen && (
                          <p className="mt-2 text-xs leading-relaxed text-slate-600 sm:text-sm">
                            {toPlainParagraphs(faq.answer).join(' ')}
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>
              </section>
            )}
          </div>
          )}

          {/* Right Sidebar: Quick Inquiry + Hours + Map + Share */}
          <aside className={`space-y-5 lg:space-y-6 ${isFreeLinkMode || tokens.isLinkHub ? '' : 'lg:col-span-5'}`}>
            {/* Loyalty Stamp Card (when not already shown at top in ?mode=checkin) */}
            {!isFreeLinkMode && !isCheckinMode && profile.loyaltyConfig?.enabled && (
              <CounterCheckinCard
                slug={profile.slug}
                businessName={profile.businessName}
                accent={accent}
                loyaltyConfig={profile.loyaltyConfig}
                instagramUrl={profile.socialLinks?.instagram || null}
                googleReviewUrl={profile.reviewUrl || (profile.slug ? `/r/${profile.slug}` : null)}
                onCheckedIn={() => trackEvent('qr_checkin')}
              />
            )}

            {/* 1-Tap VIP / Newsletter Offers Signup */}
            {showVipSignup && (
              <VipSignupSection
                slug={profile.slug}
                businessName={profile.businessName}
                accent={accent}
                accentText={accentText}
                tokens={tokens}
                onSuccess={() => trackEvent('vip_signup')}
              />
            )}

            {/* Instant Lead / Callback Form */}
            {showInquiryForm && (
              <section
                id="bgos-inquiry-section"
                className="scroll-mt-32 rounded-2xl border border-slate-200/90 bg-white p-4 shadow-sm sm:p-6"
              >
                <h2 className="text-base font-bold text-slate-900 sm:text-lg">
                  Request a Callback or Quote
                </h2>
                <p className="mt-1 text-xs text-slate-500">
                  Send a message directly to {profile.businessName}. No account required.
                </p>

                {inqSuccess ? (
                  <div className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">
                    <div className="flex items-start gap-2.5">
                      <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" />
                      <div>
                        <p className="font-semibold">Request Sent</p>
                        <p className="mt-1 text-xs text-emerald-800">{inqSuccess}</p>
                        <button
                          type="button"
                          onClick={() => setInqSuccess(null)}
                          className="mt-3 text-xs font-semibold text-emerald-700 underline"
                        >
                          Send another inquiry
                        </button>
                      </div>
                    </div>
                  </div>
                ) : (
                  <form onSubmit={handleInquirySubmit} className="mt-4 space-y-3">
                    {inqError && (
                      <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">
                        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                        <span>{inqError}</span>
                      </div>
                    )}

                    <div>
                      <label className="mb-1 block text-xs font-semibold text-slate-700">
                        Your Name *
                      </label>
                      <input
                        type="text"
                        required
                        value={inqName}
                        onChange={(e) => setInqName(e.target.value)}
                        placeholder="Full name"
                        className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-base text-slate-900 placeholder:text-slate-400 focus:border-slate-400 focus:outline-none sm:text-sm"
                      />
                    </div>

                    <div>
                      <label className="mb-1 block text-xs font-semibold text-slate-700">
                        Phone / WhatsApp Number *
                      </label>
                      <input
                        type="tel"
                        required
                        value={inqPhone}
                        onChange={(e) => setInqPhone(e.target.value)}
                        placeholder="+91 98765 43210"
                        className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-base text-slate-900 placeholder:text-slate-400 focus:border-slate-400 focus:outline-none sm:text-sm"
                      />
                    </div>

                    <div>
                      <label className="mb-1 block text-xs font-semibold text-slate-700">
                        Email (optional)
                      </label>
                      <input
                        type="email"
                        value={inqEmail}
                        onChange={(e) => setInqEmail(e.target.value)}
                        placeholder="you@example.com"
                        className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-base text-slate-900 placeholder:text-slate-400 focus:border-slate-400 focus:outline-none sm:text-sm"
                      />
                    </div>

                    {profile.services.length > 0 && (
                      <div>
                        <label className="mb-1 block text-xs font-semibold text-slate-700">
                          Service Needed
                        </label>
                        <select
                          value={inqServiceId}
                          onChange={(e) => setInqServiceId(e.target.value)}
                          className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-base text-slate-900 focus:border-slate-400 focus:outline-none sm:text-sm"
                        >
                          <option value="">General Inquiry</option>
                          {profile.services.map((s) => (
                            <option key={s.id} value={s.id}>
                              {s.name}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}

                    <div>
                      <label className="mb-1 block text-xs font-semibold text-slate-700">
                        How can we help?
                      </label>
                      <textarea
                        rows={3}
                        value={inqMessage}
                        onChange={(e) => setInqMessage(e.target.value)}
                        placeholder="Share details or preferred callback time..."
                        className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-base text-slate-900 placeholder:text-slate-400 focus:border-slate-400 focus:outline-none sm:text-sm"
                      />
                    </div>

                    <button
                      type="submit"
                      disabled={inqSubmitting}
                      className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold shadow-sm transition-opacity hover:opacity-95 disabled:opacity-60"
                      style={{ backgroundColor: accent, color: accentText }}
                    >
                      {inqSubmitting ? (
                        <>
                          <Loader2 className="h-4 w-4 animate-spin" />
                          Sending...
                        </>
                      ) : (
                        <>
                          <Send className="h-4 w-4" />
                          Send Inquiry
                        </>
                      )}
                    </button>
                  </form>
                )}
              </section>
            )}

            {/* Business Contact Info, Location & Map */}
            <section
              id="contact"
              className="scroll-mt-32 rounded-2xl border border-slate-200/90 bg-white p-4 shadow-sm sm:p-6"
            >
              <h2 className="text-base font-bold text-slate-900 sm:text-lg">
                Location &amp; Contact
              </h2>

              <div className="mt-3.5 space-y-3 text-sm">
                {profile.address && (
                  <div className="flex items-start justify-between gap-2 text-slate-700">
                    <div className="flex items-start gap-2.5">
                      <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
                      <div>
                        <p className="leading-snug">{profile.address}</p>
                        {locationLabel && (
                          <p className="text-xs text-slate-500">{locationLabel}</p>
                        )}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => void copyValue(profile.address!, 'address')}
                      aria-label="Copy address"
                      className="shrink-0 rounded-lg border border-slate-200 bg-slate-50 p-1.5 text-slate-500 hover:text-slate-800"
                    >
                      {copiedKey === 'address' ? (
                        <Check className="h-3.5 w-3.5 text-emerald-600" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                    </button>
                  </div>
                )}

                {profile.phone && (
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <Phone className="h-4 w-4 shrink-0 text-slate-400" />
                      <a
                        href={`tel:${profile.phone}`}
                        className="font-semibold text-slate-800 hover:underline"
                      >
                        {profile.phone}
                      </a>
                    </div>
                    <button
                      type="button"
                      onClick={() => void copyValue(profile.phone!, 'phone')}
                      aria-label="Copy phone number"
                      className="shrink-0 rounded-lg border border-slate-200 bg-slate-50 p-1.5 text-slate-500 hover:text-slate-800"
                    >
                      {copiedKey === 'phone' ? (
                        <Check className="h-3.5 w-3.5 text-emerald-600" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                    </button>
                  </div>
                )}

                {profile.email && (
                  <div className="flex items-center gap-2.5">
                    <Mail className="h-4 w-4 shrink-0 text-slate-400" />
                    <a
                      href={`mailto:${profile.email}`}
                      className="truncate text-slate-700 hover:underline"
                    >
                      {profile.email}
                    </a>
                  </div>
                )}

                {profile.website && (
                  <div className="flex items-center gap-2.5">
                    <Globe className="h-4 w-4 shrink-0 text-slate-400" />
                    <a
                      href={profile.website}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 truncate text-slate-700 hover:underline"
                    >
                      <span className="truncate">
                        {profile.website.replace(/^https?:\/\//i, '').replace(/\/$/, '')}
                      </span>
                      <ExternalLink className="h-3 w-3 shrink-0 text-slate-400" />
                    </a>
                  </div>
                )}
              </div>

              {/* Service Areas */}
              {profile.serviceAreas.length > 0 && (
                <div className="mt-4 border-t border-slate-100 pt-4">
                  <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Areas Served
                  </p>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {profile.serviceAreas.map((area) => (
                      <span
                        key={area}
                        className="rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700"
                      >
                        {area}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {/* Social Links */}
              {activeSocialEntries.length > 0 && (
                <div className="mt-4 border-t border-slate-100 pt-4">
                  <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Connect Online
                  </p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {activeSocialEntries.map(([network, url]) => (
                      <a
                        key={network}
                        href={url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium capitalize text-slate-700 hover:bg-slate-50"
                      >
                        {network}
                        <ExternalLink className="h-3 w-3 text-slate-400" />
                      </a>
                    ))}
                  </div>
                </div>
              )}

              {/* On-demand Google Map */}
              {mapEmbedUrl && (
                <div className="mt-4 border-t border-slate-100 pt-4">
                  {showMapEmbed ? (
                    <div className="overflow-hidden rounded-xl border border-slate-200">
                      <iframe
                        title={`${profile.businessName} Map`}
                        src={mapEmbedUrl}
                        className="h-52 w-full border-0"
                        loading="lazy"
                        referrerPolicy="no-referrer-when-downgrade"
                      />
                    </div>
                  ) : (
                    <div className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3">
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-slate-800">
                          Map &amp; Directions
                        </p>
                        <p className="truncate text-[11px] text-slate-500">
                          {profile.address || locationLabel}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setShowMapEmbed(true)}
                        className="shrink-0 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                      >
                        View Map
                      </button>
                    </div>
                  )}

                  {profile.mapsUrl && (
                    <a
                      href={profile.mapsUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="mt-2.5 inline-flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 transition-colors"
                    >
                      <Navigation className="h-3.5 w-3.5" />
                      Open in Google Maps
                    </a>
                  )}
                </div>
              )}
            </section>

            {/* Business Hours */}
            {showHours && profile.hours.length > 0 && (
              <section className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-sm sm:p-6">
                <h2 className="flex items-center gap-2 text-base font-bold text-slate-900 sm:text-lg">
                  <Clock className="h-4 w-4 text-slate-500" />
                  Business Hours
                </h2>
                <dl className="mt-3 divide-y divide-slate-100 text-xs sm:text-sm">
                  {profile.hours.map((row) => {
                    const isToday = row.day.toLowerCase() === todayWeekday.toLowerCase();
                    return (
                      <div
                        key={row.day}
                        className={`flex items-center justify-between py-2 ${
                          isToday ? 'font-semibold text-slate-900' : 'text-slate-600'
                        }`}
                      >
                        <dt className="flex items-center gap-1.5">
                          <span>{row.day}</span>
                          {isToday && (
                            <span
                              className="rounded px-1.5 py-0.5 text-[10px] font-semibold"
                              style={{ backgroundColor: accent, color: accentText }}
                            >
                              Today
                            </span>
                          )}
                        </dt>
                        <dd>
                          {row.open
                            ? `${formatReadableTime(row.openTime)} – ${formatReadableTime(
                                row.closeTime,
                              )}`
                            : 'Closed'}
                        </dd>
                      </div>
                    );
                  })}
                </dl>
              </section>
            )}

            {/* Quick Share Card */}
            {!tokens.isBioCard && (
            <section className={`rounded-2xl border p-4 shadow-sm sm:p-6 ${tokens.cardBgClass}`}>
              <h2 className={`text-sm font-bold ${tokens.headingTextClass}`}>Share This Business Card</h2>
              <p className={`mt-1 text-xs ${tokens.mutedTextClass}`}>
                Send to friends or customers on WhatsApp, SMS, or scan QR code.
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <a
                  href={whatsappShareUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => trackEvent('share_click')}
                  className="inline-flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
                >
                  <MessageCircle className="h-3.5 w-3.5" />
                  WhatsApp
                </a>
                <button
                  type="button"
                  onClick={() => void copyValue(shareUrl, 'shareUrl')}
                  className="inline-flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50"
                >
                  {copiedKey === 'shareUrl' ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-emerald-600" />
                      Copied
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" />
                      Copy Link
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    trackEvent('share_click');
                    setShareOpen(true);
                  }}
                  className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50"
                >
                  <QrCode className="h-3.5 w-3.5" />
                  QR
                </button>
              </div>
            </section>
            )}
          </aside>
        </div>

        {/* Option B Viral Growth Footer on Free Basic Link Card */}
        {isFreeLinkMode && !tokens.isBioCard && (
          <div className="mt-6 rounded-2xl border border-emerald-200/90 bg-gradient-to-r from-emerald-50 via-white to-teal-50 p-4 text-center shadow-xs">
            <p className="text-xs font-bold text-slate-900">
              Powered by <span className="text-emerald-700">BGOS</span> — One link. Your entire business.
            </p>
            <p className="mt-1 text-[11px] text-slate-600">
              Create your smart business page with links, WhatsApp CRM, booking &amp; AI chat.
            </p>
            <a
              href="https://bgos.site?utm_source=powered_by&utm_medium=free_link_card"
              target="_blank"
              rel="noopener noreferrer"
              className="mt-2.5 inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white shadow-xs hover:bg-emerald-700"
            >
              Get Your Free BGOS Page →
            </a>
          </div>
        )}

        {/* Minimal White-Label Footer */}
        <footer className={`mt-8 border-t ${tokens.borderClass} pt-6 text-center text-xs ${tokens.mutedTextClass}`}>
          <p className={`font-semibold ${tokens.headingTextClass}`}>{profile.businessName}</p>
          {profile.address && <p className="mt-1">{profile.address}</p>}
        </footer>
      </main>

      {/* Business AI Chat Widget (Floating desktop launcher + docked mobile trigger) */}
      {showChatbot && (
        <BgosBusinessChatWidget
          profile={profile}
          initialMeta={chatbotMeta}
          externalOpen={chatOpen}
          onExternalOpenChange={setChatOpen}
          hideMobileFloatingLauncher
          onRequestBook={() => openBookingModal()}
        />
      )}

      {/* Unified Mobile Bottom Dock (Bag bar + Call / WhatsApp / Book / Ask AI) */}
      <div className="fixed inset-x-0 bottom-0 z-30 sm:hidden">
        {!isFreeLinkMode && bagSummary.count > 0 && (
          <div className="mx-3 mb-2">
            <button
              type="button"
              onClick={() => {
                trackEvent('order_open');
                setBagOpen(true);
              }}
              className="flex w-full items-center justify-between gap-3 rounded-2xl px-4 py-2.5 text-xs font-bold shadow-lg"
              style={{ backgroundColor: accent, color: accentText }}
            >
              <span className="inline-flex items-center gap-2">
                <ShoppingBag className="h-4 w-4" />
                <span>
                  Review Bag ({bagSummary.count}{' '}
                  {bagSummary.count === 1 ? 'item' : 'items'})
                </span>
              </span>
              <span>
                {bagSummary.subtotal > 0
                  ? `${formatCurrency(bagSummary.subtotal, profile.currency, { compact: true })} →`
                  : 'Place Order →'}
              </span>
            </button>
          </div>
        )}

        <div className={`border-t ${tokens.headerBgClass} px-2.5 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] backdrop-blur-md`}>
          <div className="mx-auto flex max-w-md items-center gap-1.5">
            {profile.phone && (
              <a
                href={`tel:${profile.phone}`}
                onClick={() => trackEvent('call_click')}
                className="flex min-h-[48px] flex-1 flex-col items-center justify-center gap-0.5 rounded-xl border border-slate-200 bg-white py-1.5 text-[11px] font-semibold text-slate-800 active:bg-slate-50"
              >
                <Phone className="h-4 w-4 text-slate-700" />
                <span>Call</span>
              </a>
            )}

            {whatsappDirectUrl && (
              <a
                href={whatsappDirectUrl}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => trackEvent('whatsapp_click')}
                className="flex min-h-[48px] flex-1 flex-col items-center justify-center gap-0.5 rounded-xl bg-emerald-600 py-1.5 text-[11px] font-semibold text-white active:bg-emerald-700"
              >
                <MessageCircle className="h-4 w-4" />
                <span>WhatsApp</span>
              </a>
            )}

            {!isFreeLinkMode && (
              profile.bookingEnabled ? (
                <button
                  type="button"
                  onClick={() => openBookingModal()}
                  className="flex min-h-[48px] flex-[1.35] flex-col items-center justify-center gap-0.5 rounded-xl py-1.5 text-[11px] font-bold shadow-xs"
                  style={{ backgroundColor: accent, color: accentText }}
                >
                  <Calendar className="h-4 w-4" />
                  <span>Book Now</span>
                </button>
              ) : showInquiryForm ? (
                <button
                  type="button"
                  onClick={() => scrollToInquiry()}
                  className="flex min-h-[48px] flex-[1.35] flex-col items-center justify-center gap-0.5 rounded-xl py-1.5 text-[11px] font-bold shadow-xs"
                  style={{ backgroundColor: accent, color: accentText }}
                >
                  <Send className="h-4 w-4" />
                  <span>Inquire</span>
                </button>
              ) : null
            )}

            {showChatbot ? (
              <button
                type="button"
                onClick={() => {
                  trackEvent('chat_open');
                  setChatOpen(true);
                }}
                className="flex min-h-[48px] flex-1 flex-col items-center justify-center gap-0.5 rounded-xl border border-slate-200 bg-white py-1.5 text-[11px] font-semibold text-slate-800 active:bg-slate-50"
              >
                {renderChatTriggerIcon('h-4 w-4', 'h-5 w-5')}
                <span>Ask AI</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={handleTriggerShare}
                className="flex min-h-[48px] flex-1 flex-col items-center justify-center gap-0.5 rounded-xl border border-slate-200 bg-white py-1.5 text-[11px] font-semibold text-slate-800 active:bg-slate-50"
              >
                <Share2 className="h-4 w-4 text-slate-700" />
                <span>Share</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Modals & Interactive Sheets */}
      <ActivityDetailsModal
        activity={selectedActivity}
        profile={profile}
        accent={accent}
        cleanWaDigits={cleanWaDigits}
        onClose={() => setSelectedActivity(null)}
        onInquire={(msg) => scrollToInquiry(msg)}
      />

      <BookingModal
        open={bookingOpen}
        onClose={() => setBookingOpen(false)}
        profile={profile}
        accent={accent}
        accentText={accentText}
        selectedServiceId={selectedServiceId}
        onSelectServiceId={setSelectedServiceId}
        bookingDate={bookingDate}
        onChangeDate={setBookingDate}
        slots={slots}
        slotsLoading={slotsLoading}
        selectedSlot={selectedSlot}
        onSelectSlot={setSelectedSlot}
        bookName={bookName}
        onChangeBookName={setBookName}
        bookPhone={bookPhone}
        onChangeBookPhone={setBookPhone}
        bookEmail={bookEmail}
        onChangeBookEmail={setBookEmail}
        bookNotes={bookNotes}
        onChangeBookNotes={setBookNotes}
        bookSubmitting={bookSubmitting}
        bookSuccess={bookSuccess}
        bookError={bookError}
        showPayments={showPayments}
        onSubmit={handleBookingSubmit}
      />

      <ShareQrModal
        open={shareOpen}
        onClose={() => setShareOpen(false)}
        businessName={profile.businessName}
        slug={profile.slug}
        shareUrl={shareUrl}
        whatsappShareUrl={whatsappShareUrl}
        qrDataUrl={qrDataUrl}
        copiedUrl={copiedKey === 'shareUrl'}
        onCopyUrl={() => void copyValue(shareUrl, 'shareUrl')}
      />

      <OrderBagModal
        open={bagOpen}
        onClose={() => setBagOpen(false)}
        profile={profile}
        accent={accent}
        accentText={accentText}
        cleanWaDigits={cleanWaDigits}
        bagSummary={bagSummary}
        showPayments={showPayments}
        onAdjustQty={adjustBagQty}
        onClearBag={() => setBag({})}
      />

      <PhotoLightboxModal
        items={profile.gallery}
        activeIndex={lightboxIndex}
        businessName={profile.businessName}
        onClose={() => setLightboxIndex(null)}
        onChangeIndex={setLightboxIndex}
      />

      {(upiOverride || (showPayments && profile.paymentConfig?.enabled)) && (
        <UpiPaymentModal
          open={upiOpen}
          onClose={() => {
            setUpiOpen(false);
            setUpiOverride(null);
          }}
          businessName={profile.businessName}
          paymentConfig={(upiOverride || profile.paymentConfig)!}
          accent={accent}
          accentText={accentText}
        />
      )}
    </div>
  );
}
