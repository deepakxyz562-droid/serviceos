'use client';

import React, { useEffect, useState } from 'react';
import dynamic from 'next/dynamic';
import {
  ArrowRight,
  BarChart3,
  BookOpen,
  Building2,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Clock,
  Code2,
  CreditCard,
  ExternalLink,
  Link2,
  Mail,
  MapPin,
  Menu,
  MessageSquare,
  Play,
  QrCode,
  Search,
  Send,
  Share2,
  ShieldCheck,
  Sparkles,
  Star,
  TrendingUp,
  UtensilsCrossed,
  X,
  Zap,
} from 'lucide-react';
import s from './landing.module.css';
import {
  BGOS_DOWNLOAD_URL,
  BGOS_IOS_APP_STORE_URL,
  BGOS_PLAY_STORE_URL,
  buildBgosPlayStoreTrialUrl,
  buildBgosStoreTrialUrl,
  detectClientBgosLandingRegion,
  getBgosLandingCopy,
  getBgosLandingPlans,
  type BgosAgentKey,
  type BgosAuditPreset,
  type BgosLandingRegion,
} from '@/lib/bgos-landing-locale';
import { detectMobilePlatform, type MobilePlatform } from '@/lib/bgos/open-handoff';
import { BGOS_BLOG_ARTICLES } from '@/lib/bgos-blog';
import { BgosHandleClaimWidget } from '@/components/bgos/bgos-handle-claim-widget';
import type { PublicAuditResponse } from '@/app/api/bgos/public-audit/route';

const PLAY_STORE_URL = BGOS_PLAY_STORE_URL;
const RING_CIRCUMFERENCE = 251.2;

const NativeAgentChatEmbed = dynamic(
  () => import('@/components/public/native-agent-chat-embed').then((m) => ({ default: m.NativeAgentChatEmbed })),
  { ssr: false }
);

function GooglePlayIcon({ size = 20 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 512 512" fill="none" aria-hidden="true">
      <path d="M325.3 234.3L104.6 13l280.8 161.2-60.1 60.1z" fill="#4285F4" />
      <path d="M47 0C34 6.8 25.3 19.2 25.3 35.3v441.3c0 16.1 8.7 28.5 21.7 35.4l256.7-256L47 0z" fill="#34A853" />
      <path d="M405.4 186.2L325.3 234.3l60.1 60.1 20-11.6c23.6-13.6 23.6-35.8 0-49.4l-20-11.6z" fill="#FBBC04" />
      <path d="M325.3 277.7l-220.7 221.3 280.8-161.2-60.1-60.1z" fill="#EA4335" />
    </svg>
  );
}

function AppleStoreIcon({ size = 20 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M18.71 19.5c-.83 1.24-1.71 2.45-3.05 2.47-1.34.03-1.77-.79-3.29-.79-1.53 0-2 .77-3.27.82-1.31.05-2.3-1.32-3.14-2.53C4.25 17 2.94 12.45 4.7 9.39c.87-1.52 2.43-2.48 4.12-2.51 1.28-.02 2.5.87 3.29.87.78 0 2.26-1.07 3.81-.91.65.03 2.47.26 3.64 1.98-.09.06-2.17 1.28-2.15 3.81.03 3.02 2.65 4.03 2.68 4.04-.03.07-.42 1.44-1.38 2.83M15.97 6.33c.64-.78 1.08-1.86.96-2.94-.93.04-2.06.62-2.72 1.4-.58.68-1.1 1.79-.96 2.84 1.04.08 2.08-.52 2.72-1.3z" />
    </svg>
  );
}

function Logo({ height = 54 }: { height?: number }) {
  const [imgError, setImgError] = useState(false);
  const width = Math.round((height * 1020) / 454);
  if (imgError) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 900, fontSize: 22, color: '#1a2b3c', letterSpacing: -0.5 }}>
        <img
          src="/bgos/icon-squircle.png?v=20261202"
          alt=""
          width={36}
          height={36}
          style={{ width: 36, height: 36, objectFit: 'contain', display: 'block', borderRadius: 9 }}
        />
        <span>BGOS</span>
      </div>
    );
  }
  return (
    <img
      src="/bgos/brand-lockup-header.png?v=20261202"
      alt="BGOS — Grow your local business"
      width={width}
      height={height}
      onError={() => setImgError(true)}
      className={height <= 64 ? s.headerLogoImg : undefined}
      style={height > 64 ? { height, width: 'auto', objectFit: 'contain', display: 'block' } : undefined}
    />
  );
}

function buildPresetDiagnostics(
  biz: string,
  city: string,
  rankText: string,
  ratingText: string,
  completeText: string,
  missedText: string,
  score: number,
) {
  return [
    {
      title: 'Review Velocity & 12s Replies',
      badge: 'Critical Lag',
      status: 'critical' as const,
      text: `Current: ${ratingText} — slow manual owner replies limit Map Pack prominence.`,
      fixLabel: 'Enable 12s AI Reviews',
      fixNote: 'Review Agent auto-replies 24/7 with neighborhood keywords.',
    },
    {
      title: 'Profile Completeness & Media',
      badge: 'Under-Active',
      status: 'warning' as const,
      text: `Current: ${completeText} — missing weekly geo-tagged updates & service attributes.`,
      fixLabel: 'Auto-Schedule Media',
      fixNote: 'Poster Studio schedules weekly offers & geo-tagged photos.',
    },
    {
      title: 'Local 3-Pack Geo-Grid',
      badge: score >= 75 ? 'Close to Top 3' : 'Gap Found',
      status: score >= 75 ? ('good' as const) : ('warning' as const),
      text: `Current: ${rankText} — missing high-intent "${city}" near-me map searches.`,
      fixLabel: 'Optimize Categories',
      fixNote: 'Ranking Agent tunes secondary categories to expand radius.',
    },
    {
      title: 'Missed-Call & Booking Capture',
      badge: 'Action Needed',
      status: 'warning' as const,
      text: `Current: ${missedText} & no instant bgos.site/${biz.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'business'} funnel.`,
      fixLabel: 'Activate Bio & Rescue',
      fixNote: 'Deploys instant booking short link & missed-call responder.',
    },
  ];
}

const BROWSER_FREE_TOOLS = [
  {
    href: '/tools/review-link-generator',
    title: 'Google Review Link & QR Generator',
    desc: 'Search any business, get its direct 5★ review link & downloadable QR.',
    tag: 'Instant QR',
    icon: QrCode,
  },
  {
    href: '/tools/gbp-audit',
    title: 'Free Google Profile Score Audit',
    desc: 'Inspect live Google rating, opening hours, photos & ranking gaps.',
    tag: 'Live Places',
    icon: Search,
  },
  {
    href: '/tools/local-rank-checker',
    title: 'Google Map Pack Quick Rank Check',
    desc: 'Check where you rank for any keyword + city against local competitors.',
    tag: 'Top 20 Scan',
    icon: MapPin,
  },
  {
    href: '/tools/schema-generator',
    title: 'LocalBusiness Schema Generator',
    desc: 'Copy valid JSON-LD structured data for Google & AI Search.',
    tag: 'JSON-LD',
    icon: Code2,
  },
] as const;

const RESEARCH_SLIDES = [
  {
    eyebrow: 'LOCAL DISCOVERY STUDY',
    stat: '9/10',
    statSub: 'local buyers choose from Google Maps',
    title: '9 out of 10 High-Intent Local Searchers Click Listings Visible in Top-3 & Active Profiles',
    desc: 'Visibility changes every 500 meters across neighborhoods. Tracking a multi-point Geo-Grid reveals blind spots single-point rank checks hide.',
    cta: 'Read Full Research Study →',
    href: '/blog/study-top-3-google-maps-ranking-factors',
  },
  {
    eyebrow: 'REPUTATION & RESPONSE SPEED',
    stat: '12s',
    statSub: 'BGOS AI review reply benchmark',
    title: 'Consistent, Natural Review Replies Lift Customer Trust & Call Clicks',
    desc: 'Storefronts that reply quickly to reviews in their customer’s actual language build higher conversion confidence than dormant listings.',
    cta: 'Read Reputation Study →',
    href: '/blog/study-12-second-review-reply-call-conversion',
  },
  {
    eyebrow: 'RESTAURANT & LOCAL COMMERCE',
    stat: '0%',
    statSub: 'commission on direct bgos.site & UPI orders',
    title: 'Direct bgos.site Bio Cards & Counter Loyalty QRs Win Back 25% Marketplace Margins',
    desc: 'Businesses that pair Google Business menus or Link-in-Bio cards with smart checkout stamp QRs turn one-time visitors into repeat customers.',
    cta: 'Read Commerce Margin Study →',
    href: '/blog/study-direct-bio-links-vs-aggregator-commissions',
  },
  {
    eyebrow: 'AI SEARCH & LLMS',
    stat: 'JSON-LD',
    statSub: 'structured signals for AI Overviews & ChatGPT',
    title: 'How Google AI Overviews & ChatGPT Select Local Storefronts to Recommend',
    desc: 'Learn how LocalBusiness schema, consistent NAP records, and llms.txt summaries put your storefront on AI shortlists.',
    cta: 'Read AI Search Study →',
    href: '/blog/study-ai-overviews-chatgpt-local-entity-signals',
  },
] as const;

const AGENT_GROUP_DEFAULT: Record<'seo' | 'reputation' | 'conversion', BgosAgentKey> = {
  seo: 'geogrid',
  reputation: 'reviews',
  conversion: 'whatsapp',
};

export default function Landing({
  initialRegion = 'india',
  resolvedFromGeo = false,
  initialPlatform = 'desktop',
}: {
  initialRegion?: BgosLandingRegion;
  resolvedFromGeo?: boolean;
  initialPlatform?: MobilePlatform;
}) {
  const [region, setRegion] = useState<BgosLandingRegion>(initialRegion);
  const [platform, setPlatform] = useState<MobilePlatform>(initialPlatform);
  const copy = getBgosLandingCopy(region);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [showStickyBar, setShowStickyBar] = useState(false);
  const [loadChatEmbed, setLoadChatEmbed] = useState(false);
  const [chatWidgetOpen, setChatWidgetOpen] = useState(false);

  // Modals
  const [demoModalOpen, setDemoModalOpen] = useState(false);
  const [qrModalOpen, setQrModalOpen] = useState(false);
  const [qrDataUrl, setQrDataUrl] = useState('');

  // Growth Audit State (live Google Places API with safe preset fallback)
  const initialPreset = copy.auditPresets[0];
  const [auditDirty, setAuditDirty] = useState(false);
  const [auditBiz, setAuditBiz] = useState<string>(initialPreset.biz);
  const [auditCity, setAuditCity] = useState<string>(initialPreset.city);
  const [auditRunning, setAuditRunning] = useState(false);
  const [liveAudit, setLiveAudit] = useState<PublicAuditResponse | null>(null);
  const [auditState, setAuditState] = useState<{
    biz: string;
    city: string;
    score: number;
    rankText: string;
    ratingText: string;
    completeText: string;
    missedText: string;
  }>({
    biz: initialPreset.biz,
    city: initialPreset.city,
    score: initialPreset.score,
    rankText: initialPreset.rankText,
    ratingText: initialPreset.ratingText,
    completeText: initialPreset.completeText,
    missedText: initialPreset.missedText,
  });

  // Showcase, Research Carousel, Newsletter, Pricing, FAQ State
  const [agentFocus, setAgentFocus] = useState<'seo' | 'reputation' | 'conversion'>('seo');
  const [activeAgent, setActiveAgent] = useState<BgosAgentKey>('geogrid');
  const [researchIdx, setResearchIdx] = useState(0);
  const [newsletterEmail, setNewsletterEmail] = useState('');
  const [newsletterStatus, setNewsletterStatus] = useState<{
    loading: boolean;
    message?: string;
    error?: string;
  }>({ loading: false });
  const [annualBilling, setAnnualBilling] = useState(false);
  const [openFaqIdx, setOpenFaqIdx] = useState<number | null>(0);

  const applyDetectedRegion = (nextRegion: BgosLandingRegion) => {
    setRegion(nextRegion);
    if (!auditDirty) {
      const nextPreset = getBgosLandingCopy(nextRegion).auditPresets[0];
      setAuditBiz(nextPreset.biz);
      setAuditCity(nextPreset.city);
      setLiveAudit(null);
      setAuditState({
        biz: nextPreset.biz,
        city: nextPreset.city,
        score: nextPreset.score,
        rankText: nextPreset.rankText,
        ratingText: nextPreset.ratingText,
        completeText: nextPreset.completeText,
        missedText: nextPreset.missedText,
      });
    }
  };

  useEffect(() => {
    if (resolvedFromGeo) return;
    let active = true;

    const tzHint = detectClientBgosLandingRegion();
    if (tzHint && tzHint !== initialRegion) {
      applyDetectedRegion(tzHint);
      return;
    }

    let deviceTz = '';
    try {
      deviceTz = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
    } catch {
      deviceTz = '';
    }

    fetch('/api/bgos/launch-offer', {
      cache: 'no-store',
      headers: deviceTz ? { 'X-Device-Timezone': deviceTz } : undefined,
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!active || !data?.region) return;
        const apiRegion: BgosLandingRegion =
          data.region === 'international' ? 'international' : 'india';
        if (apiRegion !== initialRegion) {
          applyDetectedRegion(apiRegion);
        }
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, [resolvedFromGeo]);

  useEffect(() => {
    const onScroll = () => setShowStickyBar(window.scrollY > 440);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMobileNavOpen(false);
        setDemoModalOpen(false);
        setQrModalOpen(false);
      }
    };
    const onChatState = (e: Event) => {
      const detail = (e as CustomEvent<{ open?: boolean }>).detail;
      setChatWidgetOpen(Boolean(detail?.open));
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('fieseros-chat-state', onChatState);
    onScroll();

    const timer = window.setTimeout(() => setLoadChatEmbed(true), 2200);
    return () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('fieseros-chat-state', onChatState);
      window.clearTimeout(timer);
    };
  }, []);

  const anyModalOpen = demoModalOpen || qrModalOpen || mobileNavOpen;
  useEffect(() => {
    const widget = document.querySelector<HTMLElement>('.fieseros-widget-container');
    const frameModal = document.querySelector<HTMLElement>('.fieseros-iframe-modal');
    if (widget) widget.style.visibility = anyModalOpen ? 'hidden' : '';
    if (frameModal) frameModal.style.visibility = anyModalOpen ? 'hidden' : '';
  }, [anyModalOpen]);

  const stickyBarVisible = showStickyBar && !anyModalOpen && !chatWidgetOpen;
  useEffect(() => {
    const syncWidgetOffset = () => {
      if (stickyBarVisible && window.innerWidth <= 720) {
        document.documentElement.style.setProperty('--fieseros-widget-bottom', '88px');
      } else {
        document.documentElement.style.removeProperty('--fieseros-widget-bottom');
      }
    };
    syncWidgetOffset();
    window.addEventListener('resize', syncWidgetOffset, { passive: true });
    return () => {
      window.removeEventListener('resize', syncWidgetOffset);
      document.documentElement.style.removeProperty('--fieseros-widget-bottom');
    };
  }, [stickyBarVisible]);

  useEffect(() => {
    if (typeof navigator === 'undefined') return;
    const ua = navigator.userAgent || '';
    const isIpadDesktopMode =
      navigator.platform === 'MacIntel' && (navigator.maxTouchPoints || 0) > 1;
    const detected: MobilePlatform = isIpadDesktopMode
      ? 'ios'
      : detectMobilePlatform(ua);
    if (detected !== platform) {
      setPlatform(detected);
    }
  }, []);

  useEffect(() => {
    if (!qrModalOpen) return;
    let active = true;
    const qrTargetUrl =
      platform === 'ios'
        ? BGOS_IOS_APP_STORE_URL
        : platform === 'android'
          ? PLAY_STORE_URL
          : BGOS_DOWNLOAD_URL;
    import('qrcode')
      .then(({ default: QRCode }) =>
        QRCode.toDataURL(qrTargetUrl, {
          width: 170,
          margin: 1,
          color: { dark: '#1a2b3c', light: '#ffffff' },
        })
      )
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [qrModalOpen, platform]);

  const runLiveOrPresetAudit = async (rawBiz: string, rawCity: string, preset?: BgosAuditPreset) => {
    setAuditDirty(true);
    const biz = rawBiz.trim() || 'My Local Business';
    const city = rawCity.trim() || copy.auditDefaultCity;
    setAuditBiz(biz);
    setAuditCity(city);

    if (preset) {
      setLiveAudit(null);
      setAuditRunning(true);
      window.setTimeout(() => {
        setAuditState({
          biz: preset.biz,
          city: preset.city,
          score: preset.score,
          rankText: preset.rankText,
          ratingText: preset.ratingText,
          completeText: preset.completeText,
          missedText: preset.missedText,
        });
        setAuditRunning(false);
      }, 260);
      return;
    }

    setAuditRunning(true);
    try {
      const res = await fetch('/api/bgos/public-audit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ businessName: biz, city, mode: 'audit' }),
      });
      if (res.ok) {
        const data = (await res.json()) as PublicAuditResponse;
        setLiveAudit(data);
        setAuditState({
          biz: data.biz,
          city: data.city,
          score: data.score,
          rankText: data.rankText,
          ratingText: data.ratingText,
          completeText: data.completeText,
          missedText: data.missedText,
        });
        return;
      }
    } catch {
      // Fallback safely below
    } finally {
      setAuditRunning(false);
    }

    const fallbackPreset = copy.auditPresets[0];
    setLiveAudit(null);
    setAuditState({
      biz,
      city,
      score: fallbackPreset.score,
      rankText: fallbackPreset.rankText,
      ratingText: fallbackPreset.ratingText,
      completeText: fallbackPreset.completeText,
      missedText: fallbackPreset.missedText,
    });
  };

  const handleNewsletterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const email = newsletterEmail.trim();
    if (!email) return;
    setNewsletterStatus({ loading: true });
    try {
      const res = await fetch('/api/bgos/newsletter', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, region, source: 'bgos_landing_newsletter' }),
      });
      const json = (await res.json().catch(() => ({}))) as { message?: string; error?: string };
      if (!res.ok) {
        setNewsletterStatus({ loading: false, error: json.error || 'Could not subscribe.' });
        return;
      }
      setNewsletterStatus({ loading: false, message: json.message || 'Subscribed!' });
      setNewsletterEmail('');
    } catch {
      setNewsletterStatus({ loading: false, error: 'Network error. Please try again.' });
    }
  };

  const isIos = platform === 'ios';
  const isAndroid = platform === 'android';

  const trialHref = (plan = 'growth', source = 'landing_cta') =>
    buildBgosStoreTrialUrl({ platform, plan, source, region });

  const gaugeOffset = RING_CIRCUMFERENCE - (RING_CIRCUMFERENCE * auditState.score) / 100;
  const gaugeColor = auditState.score >= 75 ? '#00a854' : auditState.score >= 65 ? '#f59e0b' : '#ef4444';
  const diagnostics =
    liveAudit?.diagnostics ??
    buildPresetDiagnostics(
      auditState.biz,
      auditState.city,
      auditState.rankText,
      auditState.ratingText,
      auditState.completeText,
      auditState.missedText,
      auditState.score,
    );
  const currentAgent = copy.agents.find((a) => a.key === activeAgent) ?? copy.agents[0];
  const plans = getBgosLandingPlans(region, annualBilling);
  const currentSlide = RESEARCH_SLIDES[researchIdx] ?? RESEARCH_SLIDES[0];

  return (
    <div className={s.site}>
      {/* ── Sticky Header & Mobile Drawer ─────────────────────────────────── */}
      <div className={s.headerWrap}>
        <div className={s.headerAwningBar} aria-hidden="true" />
        <header className={s.header}>
          <a href="/" aria-label="BGOS Home" className={s.headerBrandLink}>
            <Logo height={54} />
          </a>

          <nav className={s.headerNav} aria-label="Main Navigation">
            <a href="#audit">
              Live Audit <span className={s.navBadgeFree}>Free</span>
            </a>
            <a href="#features">AI Features</a>
            <a href="/tools">Free Tools</a>
            <a href="/agencies">Agencies</a>
            <a href="/ai-assistants">MCP</a>
            <a href="/blog">Resources</a>
            <a href="#pricing">Pricing</a>
          </nav>

          <div className={s.headerActions}>
            <a href="/?auth=login" className={s.loginBtn}>
              Log In
            </a>
            <a
              href={trialHref('growth', 'header')}
              target="_blank"
              rel="noopener noreferrer"
              className={s.trialBtn}
              style={{ textDecoration: 'none' }}
            >
              <span>Start Free Trial</span>
              <ArrowRight size={15} />
            </a>
            <button
              type="button"
              className={s.mobileMenuBtn}
              aria-expanded={mobileNavOpen}
              aria-label={mobileNavOpen ? 'Close mobile navigation' : 'Open mobile navigation'}
              onClick={() => setMobileNavOpen((prev) => !prev)}
            >
              {mobileNavOpen ? <X size={20} /> : <Menu size={20} />}
            </button>
          </div>
        </header>
      </div>

      {mobileNavOpen && (
        <>
          <div className={s.mobileBackdrop} aria-hidden="true" onClick={() => setMobileNavOpen(false)} />
          <nav className={s.mobileDrawer} aria-label="Mobile Navigation">
            <a className={s.mobileNavLink} href="#audit" onClick={() => setMobileNavOpen(false)}>
              <span>Free Google Score Audit</span>
              <ArrowRight size={15} />
            </a>
            <a className={s.mobileNavLink} href="/tools" onClick={() => setMobileNavOpen(false)}>
              <span>7 Free Browser SEO Tools</span>
              <ArrowRight size={15} />
            </a>
            <a className={s.mobileNavLink} href="/agencies" onClick={() => setMobileNavOpen(false)}>
              <span>For Agencies &amp; Freelancers</span>
              <ArrowRight size={15} />
            </a>
            <a className={s.mobileNavLink} href="/affiliate" onClick={() => setMobileNavOpen(false)}>
              <span>30% Affiliate Program</span>
              <ArrowRight size={15} />
            </a>
            <a className={s.mobileNavLink} href="#features" onClick={() => setMobileNavOpen(false)}>
              <span>AI Growth Tools &amp; Food Menu</span>
              <ArrowRight size={15} />
            </a>
            <a className={s.mobileNavLink} href="/link-in-bio" onClick={() => setMobileNavOpen(false)}>
              <span>Free Link in Bio Card</span>
              <ArrowRight size={15} />
            </a>
            <a className={s.mobileNavLink} href="/blog" onClick={() => setMobileNavOpen(false)}>
              <span>Local SEO Blog &amp; Research</span>
              <ArrowRight size={15} />
            </a>
            <a className={s.mobileNavLink} href="/industries" onClick={() => setMobileNavOpen(false)}>
              <span>Industries</span>
              <ArrowRight size={15} />
            </a>
            <a className={s.mobileNavLink} href="#pricing" onClick={() => setMobileNavOpen(false)}>
              <span>Pricing Plans</span>
              <ArrowRight size={15} />
            </a>
            <a className={s.mobileNavLink} href="/contact-us" onClick={() => setMobileNavOpen(false)}>
              <span>Contact Us</span>
              <ArrowRight size={15} />
            </a>

            <div className={s.mobileDrawerCtaRow}>
              <a
                href={trialHref('growth', 'mobile_drawer')}
                target="_blank"
                rel="noopener noreferrer"
                className={s.mobileDrawerPrimary}
                style={{ textDecoration: 'none' }}
                onClick={() => setMobileNavOpen(false)}
              >
                <span>Start Free Trial →</span>
              </a>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                <a href="/?auth=login" className={s.mobileDrawerSecondary} onClick={() => setMobileNavOpen(false)}>
                  <span>Log In</span>
                </a>
                <button
                  type="button"
                  className={s.mobileDrawerSecondary}
                  onClick={() => {
                    setMobileNavOpen(false);
                    setQrModalOpen(true);
                  }}
                >
                  <QrCode size={15} />
                  <span>Scan App QR</span>
                </button>
              </div>
            </div>
          </nav>
        </>
      )}

      <main>
        {/* ── 1. HERO + SEARCH PACK SIMULATION ─────────────────────────────── */}
        <section className={s.hero}>
          <div className={s.container}>
            <div className={s.heroInner}>
              <div className={s.heroCopy}>
                <div className={s.badge}>
                  <CheckCircle2 size={14} /> Official Google Business Profile AI Growth OS
                </div>
                <h1 className={s.heroTitle}>
                  Rank Higher on Maps.
                  <span className={s.heroHighlight}>Grow Automatically.</span>
                </h1>
                <p className={s.heroSub}>
                  <strong>Built for local business owners.</strong> {copy.heroSub}
                </p>

                <div className={s.heroCtaRow}>
                  <a
                    href={trialHref('growth', 'hero')}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={s.primaryBtn}
                    style={{ textDecoration: 'none' }}
                  >
                    <span>Start Free Trial</span>
                    <ArrowRight size={17} />
                  </a>
                  <button
                    type="button"
                    className={s.demoBtn}
                    onClick={() => setDemoModalOpen(true)}
                  >
                    <Play size={16} fill="#00a854" color="#00a854" />
                    <span>See How It Works</span>
                  </button>
                </div>

                <div style={{ marginTop: 14 }}>
                  <BgosHandleClaimWidget compact />
                </div>

                <div className={s.heroTrust}>
                  <Check size={14} color="#00a854" />
                  <span>
                    {isIos
                      ? 'No credit card required • Free browser SEO tools + 7-day Pro trial on the App Store'
                      : isAndroid
                        ? 'No credit card required • Free browser SEO tools + 7-day Pro trial on Google Play'
                        : 'No credit card required • Free browser SEO tools + 7-day Pro trial on iOS & Android'}
                  </span>
                </div>
              </div>

              {/* Search Query + Map Pack Storefront Card + Rescue Flow */}
              <div className={s.heroVisual}>
                <div className={s.storefrontWrap}>
                  <div className={s.heroSearchMockBar}>
                    <div className={s.heroSearchMockQuery}>
                      <Search size={14} color="#00a854" />
                      <span>
                        {region === 'international'
                          ? 'best dental clinic near me'
                          : 'best dental clinic in noida'}
                      </span>
                    </div>
                    <span className={s.heroSearchMockPill}>#1 Map Pack</span>
                  </div>

                  <div className={s.floatPillCalls}>
                    <span className={s.floatPillIcon}>
                      <TrendingUp size={13} />
                    </span>
                    <div>
                      <div className={s.floatPillMain}>+42% Direct Calls</div>
                      <div className={s.floatPillSub}>Last 30 days on Maps</div>
                    </div>
                  </div>

                  <div className={s.storefrontCard}>
                    <div className={s.gbpAwning} aria-hidden="true" />
                    <div className={s.gbpAwningEdge} aria-hidden="true" />

                    <div className={s.storefrontBody}>
                      <div className={s.storefrontHeader}>
                        <div className={s.storefrontTitleGroup}>
                          <div className={s.storefrontAvatar}>
                            <Building2 size={20} />
                          </div>
                          <div>
                            <div className={s.storefrontNameRow}>
                              <span>{copy.heroStorefront.name}</span>
                              <ShieldCheck size={15} color="#0284c7" />
                            </div>
                            <div className={s.storefrontSub}>
                              4.9 ★ (318 reviews) • <span className={s.storefrontOpen}>Open Now</span>
                            </div>
                          </div>
                        </div>
                        <span className={s.scorePill}>94/100 Score</span>
                      </div>

                      <div className={s.kpiGrid}>
                        <div className={s.kpiCard}>
                          <div className={s.kpiLabel}>Map Search Views</div>
                          <div className={s.kpiVal}>14,820</div>
                          <div className={s.kpiDelta}>↑ +118% growth</div>
                        </div>
                        <div className={s.kpiCardEmerald}>
                          <div className={s.kpiLabel}>5★ Reviews This Mo</div>
                          <div className={s.kpiVal}>+48 New</div>
                          <div className={s.kpiDelta}>100% replied in &lt;12s</div>
                        </div>
                      </div>

                      <div className={s.reviewSnippetCard}>
                        <div className={s.reviewSnippetHeader}>
                          <span>Latest Google Review</span>
                          <span className={s.reviewReplyBadge}>AI Replied 12s</span>
                        </div>
                        <p className={s.reviewSnippetText}>
                          {copy.heroStorefront.reviewQuote}
                        </p>
                      </div>
                    </div>
                  </div>

                  <div className={s.whatsappFloatCard}>
                    <div className={s.whatsappHeader}>
                      <div className={s.whatsappBrand}>
                        <MessageSquare size={15} color="#4ade80" />
                        <div>
                          <div>{copy.heroStorefront.rescueTitle}</div>
                          <div className={s.whatsappStatus}>● Online 24/7</div>
                        </div>
                      </div>
                      <span className={s.whatsappRescuedPill}>Rescued</span>
                    </div>
                    <div className={s.whatsappCallBox}>
                      {copy.heroStorefront.missedCallText}
                    </div>
                    <div className={s.whatsappSentBox}>
                      {copy.heroStorefront.rescuedText}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* ── 2. DARK NAVY GLOBAL TRUST BAR ────────────────────────────────── */}
        <section className={s.navyProofBand} aria-label="BGOS Performance Highlights">
          <div className={s.container}>
            <div className={s.navyProofInner}>
              <div className={s.navyProofLead}>
                <div className={s.navyProofEyebrow}>AUTONOMOUS LOCAL GROWTH OS</div>
                <div className={s.navyProofHeading}>
                  Everything a busy local owner needs to rank Top-3 and convert calls without agency retainers.
                </div>
              </div>

              <div className={s.navyStatsRow}>
                <div className={s.navyStatItem}>
                  <div className={s.navyStatVal}>10,000+</div>
                  <div className={s.navyStatLabel}>Local Profiles Optimized</div>
                </div>
                <div className={s.navyStatItem}>
                  <div className={s.navyStatVal} style={{ color: '#4ade80' }}>12 sec</div>
                  <div className={s.navyStatLabel}>Avg. AI Review Reply</div>
                </div>
                <div className={s.navyStatItem}>
                  <div className={s.navyStatVal}>3.4×</div>
                  <div className={s.navyStatLabel}>Google Maps Call Actions</div>
                </div>
                <div className={s.navyStatItem}>
                  <div className={s.navyStatVal}>60+</div>
                  <div className={s.navyStatLabel}>Live Geo-Grid Scan Depth</div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* ── 3. OWNER PERSONA SPLIT (STOREFRONTS, RESTAURANTS, CREATORS) ───── */}
        <section className={s.section}>
          <div className={s.container}>
            <div className={s.sectionHeader}>
              <div className={s.badge}>BUILT FOR LOCAL BUSINESS OWNERS</div>
              <h2>Tailored Workflows for How Your Business Actually Operates</h2>
              <p>
                BGOS detects your Google business category automatically—giving clinics, salons, restaurants, and local brands the exact tools they need with zero agency clutter.
              </p>
            </div>

            <div className={s.personaTopGrid}>
              <div className={s.personaCard}>
                <div>
                  <span className={s.personaTag}>
                    <Building2 size={13} /> Clinics, Salons, Trades &amp; Local Services
                  </span>
                  <h3 className={s.personaCardTitle}>Google Maps Geo-Grid, AI Reviews &amp; Missed-Call Rescue</h3>
                  <p className={s.personaCardDesc}>
                    Track exact neighborhood rankings with 3×3 &amp; 5×5 Geo-Grids, optimize Google services in the 140–300 char sweet spot, auto-reply to reviews in 12s, and text back missed callers 24/7.
                  </p>
                </div>
                <div className={s.personaMiniPreview}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 700, color: '#1a2b3c', marginBottom: 6 }}>
                    <span>Map Pack Visibility Audit</span>
                    <span style={{ color: '#00a854' }}>88% Top-3</span>
                  </div>
                  <div style={{ fontSize: 12, color: '#64748b' }}>
                    ✓ Categories tuned · ✓ Services SEO · ✓ 100% Reviews Replied
                  </div>
                </div>
              </div>

              <div className={s.personaCard}>
                <div>
                  <span className={s.personaTag}>
                    <UtensilsCrossed size={13} /> Restaurants, Cafes, Bakeries &amp; Cloud Kitchens
                  </span>
                  <h3 className={s.personaCardTitle}>Category-Detected GBP Food Menu Manager + QR Menu</h3>
                  <p className={s.personaCardDesc}>
                    When BGOS detects a restaurant or cafe, it unlocks Google Food Menu sync (sections, dishes, prices, Veg/Vegan tags), Snap-a-Menu AI photo import, and a live table QR ordering menu on bgos.site.
                  </p>
                </div>
                <div className={s.personaMiniPreview}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 700, color: '#1a2b3c', marginBottom: 6 }}>
                    <span>Google Food Menu Sync</span>
                    <span style={{ color: '#00a854' }}>Dish Search Ready</span>
                  </div>
                  <div style={{ fontSize: 12, color: '#64748b' }}>
                    ✓ Photo-to-Menu AI Scan · ✓ Veg/Non-Veg Tags · ✓ Table QR Menu
                  </div>
                </div>
              </div>
            </div>

            <div className={s.personaWideCard}>
              <div style={{ maxWidth: 680 }}>
                <span className={s.personaTag}>
                  <Link2 size={13} /> Free Bio Card • 0% Commission Payments
                </span>
                <h3 className={s.personaCardTitle}>Instant Storefront &amp; Link in Bio at bgos.site/yourname</h3>
                <p className={s.personaCardDesc}>
                  {copy.linkInBioSectionDesc}
                </p>
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
                <a href="/link-in-bio" className={s.demoBtn}>
                  <span>Explore Link in Bio</span>
                </a>
                <a
                  href={trialHref('free', 'persona_bio')}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={s.primaryBtn}
                  style={{ textDecoration: 'none' }}
                >
                  <span>Claim Free Link</span>
                  <ArrowRight size={15} />
                </a>
              </div>
            </div>

            <div className={s.trustLogosStrip}>
              <span className={s.trustBadgePill}>
                <ShieldCheck size={15} color="#00a854" /> Official Google Business OAuth API
              </span>
              <span className={s.trustBadgePill}>
                {isIos ? (
                  <>
                    <AppleStoreIcon size={15} /> iOS App Live on App Store
                  </>
                ) : isAndroid ? (
                  <>
                    <GooglePlayIcon size={15} /> Android App Live on Google Play
                  </>
                ) : (
                  <>
                    <AppleStoreIcon size={14} /> <GooglePlayIcon size={14} /> Live on iOS &amp; Google Play
                  </>
                )}
              </span>
              <span className={s.trustBadgePill}>
                <Zap size={15} color="#00a854" /> 0% DataForSEO Fees (Live Google Places)
              </span>
              <span className={s.trustBadgePill}>
                <Star size={15} fill="#f59e0b" color="#f59e0b" /> Bilingual English &amp; Hindi AI
              </span>
            </div>
          </div>
        </section>

        {/* ── 4. LIVE GOOGLE PLACES GROWTH SCORE AUDIT ─────────────────────── */}
        <section id="audit" className={s.sectionAlt}>
          <div className={s.container}>
            <div className={s.sectionHeader}>
              <div className={s.badge}>
                <Search size={13} /> FREE LIVE GOOGLE PLACES AUDIT
              </div>
              <h2>Check Your Real Google Maps Growth Score</h2>
              <p>
                Enter your business name and city to inspect live Google Maps ratings, photo &amp; hours signals, local competitors, and ranking gaps in seconds.
              </p>
            </div>

            <div className={s.auditCard}>
              <form
                className={s.auditForm}
                onSubmit={(e) => {
                  e.preventDefault();
                  void runLiveOrPresetAudit(auditBiz, auditCity);
                }}
              >
                <div className={s.auditInputGroup}>
                  <label htmlFor="auditBizInput" className={s.auditLabel}>
                    Business Name
                  </label>
                  <input
                    id="auditBizInput"
                    type="text"
                    className={s.auditInput}
                    value={auditBiz}
                    onChange={(e) => {
                      setAuditDirty(true);
                      setAuditBiz(e.target.value);
                    }}
                    placeholder={`e.g. ${copy.auditPresets[0].biz}`}
                  />
                </div>
                <div className={s.auditInputGroup}>
                  <label htmlFor="auditCityInput" className={s.auditLabel}>
                    City / Area
                  </label>
                  <input
                    id="auditCityInput"
                    type="text"
                    className={s.auditInput}
                    value={auditCity}
                    onChange={(e) => {
                      setAuditDirty(true);
                      setAuditCity(e.target.value);
                    }}
                    placeholder={copy.auditCityPlaceholder}
                  />
                </div>
                <button type="submit" className={s.auditBtn} disabled={auditRunning}>
                  <Sparkles size={15} />
                  <span>{auditRunning ? 'Scanning Google...' : 'Run Free Audit →'}</span>
                </button>
              </form>

              <div className={s.auditPresets}>
                <span className={s.presetLabel}>Sample listings:</span>
                {copy.auditPresets.map((preset) => (
                  <button
                    key={preset.biz}
                    type="button"
                    className={s.presetBtn}
                    onClick={() => void runLiveOrPresetAudit(preset.biz, preset.city, preset)}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>

              {auditRunning ? (
                <div className={s.auditScanningBox}>
                  <div className={s.auditSpinner} />
                  <div className={s.auditScanningText}>Scanning Google Places &amp; nearby competitors...</div>
                  <div className={s.auditScanningSub}>
                    Evaluating {auditBiz} in {auditCity}
                  </div>
                </div>
              ) : (
                <div className={s.auditResultWrap}>
                  <div className={s.auditTopSplit}>
                    <div className={s.gaugeCard}>
                      <div className={s.gaugeSvgWrap}>
                        <svg className={s.gaugeSvg} viewBox="0 0 100 100" aria-hidden="true">
                          <circle className={s.gaugeBg} cx="50" cy="50" r="40" />
                          <circle
                            className={s.gaugeFill}
                            cx="50"
                            cy="50"
                            r="40"
                            stroke={gaugeColor}
                            strokeDasharray={RING_CIRCUMFERENCE}
                            strokeDashoffset={gaugeOffset}
                          />
                        </svg>
                        <div className={s.gaugeCenter}>
                          <span className={s.gaugeNum}>{auditState.score}</span>
                          <span className={s.gaugeDenom}>/ 100</span>
                        </div>
                      </div>
                      <div>
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 6 }}>
                          <span className={s.heroSearchMockPill}>
                            {liveAudit?.isLivePlacesData ? 'Live Google Places Data' : 'Sample Preview'}
                          </span>
                          {liveAudit?.isFoodBusiness && (
                            <span className={s.heroSearchMockPill}>Food Menu Manager Eligible</span>
                          )}
                        </div>
                        <div className={s.gaugeTitle}>
                          {auditState.biz} • {auditState.city}
                        </div>
                        <div className={s.gaugeRankSub}>Current Status: {auditState.rankText}</div>
                        <p className={s.gaugeSub}>
                          {liveAudit?.address
                            ? `${liveAudit.address}. Connect your official Google Profile inside BGOS for full 3×3 Geo-Grid scans and 1-click fixes.`
                            : 'Top 3 neighborhood competitors average 86/100. Connect your official Google Profile inside BGOS for live API scans and 1-click fixes.'}
                        </p>
                        {liveAudit?.reviewLink && (
                          <div style={{ marginTop: 8 }}>
                            <a
                              href={liveAudit.reviewLink}
                              target="_blank"
                              rel="noopener noreferrer"
                              style={{ fontSize: 12, fontWeight: 700, color: '#007339', textDecoration: 'underline', display: 'inline-flex', alignItems: 'center', gap: 4 }}
                            >
                              Open Direct Google Review Link <ExternalLink size={12} />
                            </a>
                          </div>
                        )}
                      </div>
                    </div>

                    <div className={s.localPackCard}>
                      <div className={s.localPackHeader}>
                        <span>{liveAudit?.isLivePlacesData ? 'Live Nearby Rivals' : 'Local Map Pack Preview'}</span>
                        <span>3-Pack Benchmark</span>
                      </div>
                      {(liveAudit?.competitors?.length ? liveAudit.competitors : [
                        { rank: 1, name: '#1 Top Local Competitor', rating: 4.9, reviewCount: 310 },
                        { rank: 2, name: '#2 Neighborhood Runner-Up', rating: 4.7, reviewCount: 195 },
                      ]).slice(0, 2).map((comp) => (
                        <div key={`${comp.rank}-${comp.name}`} className={s.localPackRowTop}>
                          <span>#{comp.rank} {comp.name}</span>
                          <span>
                            {comp.rating != null ? `${comp.rating.toFixed(1)}★` : '4.5★'} ({comp.reviewCount})
                          </span>
                        </div>
                      ))}
                      <div className={s.localPackRowUser}>
                        <span>{auditState.biz}</span>
                        <span className={s.localPackRankBadge}>
                          {auditState.rankText.split(' ')[0]} Your Listing
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className={s.diagGrid}>
                    {diagnostics.map((item) => (
                      <div key={item.title} className={s.diagCard}>
                        <div>
                          <div className={s.diagTop}>
                            <span className={s.diagTitle}>
                              <MapPin size={14} color="#00a854" />
                              {item.title}
                            </span>
                            <span
                              className={
                                item.status === 'critical'
                                  ? s.diagBadgeCrit
                                  : item.status === 'good'
                                    ? s.diagBadgeGood
                                    : s.diagBadgeWarn
                              }
                            >
                              {item.badge}
                            </span>
                          </div>
                          <p className={s.diagText} style={{ marginTop: 8 }}>
                            {item.text}
                          </p>
                        </div>
                        <div className={s.diagFixRow}>
                          <span className={s.diagFixNote}>{item.fixNote}</span>
                          <a
                            href={trialHref('growth', 'audit_autofix')}
                            target="_blank"
                            rel="noopener noreferrer"
                            className={s.diagFixBtn}
                            style={{ textDecoration: 'none' }}
                          >
                            Auto-Fix →
                          </a>
                        </div>
                      </div>
                    ))}
                  </div>

                  <div className={s.auditSolutionBar}>
                    <div>
                      <div className={s.auditSolutionTitle}>Unlock Live 3×3 &amp; 5×5 Geo-Grid + 12s AI Replies</div>
                      <div className={s.auditSolutionSub}>
                        Connect {auditState.biz} with official Google OAuth in 30 seconds to automate growth across Google Maps.
                      </div>
                    </div>
                    <a
                      href={trialHref('growth', 'audit_connect')}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={s.auditSolutionBtn}
                      style={{ textDecoration: 'none' }}
                    >
                      Connect &amp; Fix Now →
                    </a>
                  </div>
                </div>
              )}
            </div>
          </div>
        </section>

        {/* ── 5. WORK SMARTER: INTERACTIVE ACCORDION + MAP HEATMAP SHOWCASE ─── */}
        <section id="features" className={s.section}>
          <div className={s.container}>
            <div className={s.sectionHeader}>
              <div className={s.badge}>WORK SMARTER WITH AI-DRIVEN LOCAL SEO</div>
              <h2>One Workspace for Rankings, Reviews, Food Menus &amp; Leads</h2>
              <p>Click any workflow below to inspect how BGOS executes it across Google Maps, Web, and Mobile.</p>
            </div>

            <div className={s.agentTabsWrap}>
              <div className={s.agentTabs} role="tablist" aria-label="Workflow Focus">
                {[
                  { id: 'seo' as const, label: 'Rank & Map Pack' },
                  { id: 'reputation' as const, label: 'Reviews & Food Menu' },
                  { id: 'conversion' as const, label: 'Calls & Bio Card' },
                ].map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={agentFocus === tab.id}
                    className={`${s.agentTabBtn} ${agentFocus === tab.id ? s.agentTabActive : ''}`}
                    onClick={() => {
                      setAgentFocus(tab.id);
                      setActiveAgent(AGENT_GROUP_DEFAULT[tab.id]);
                    }}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            <div className={s.accordionShowcaseGrid}>
              {/* Left Accordion List */}
              <div className={s.accordionList}>
                {copy.agents.map((agent) => {
                  const isOpen = agent.key === activeAgent;
                  return (
                    <button
                      key={agent.key}
                      type="button"
                      className={isOpen ? s.accordionItemActive : s.accordionItem}
                      onClick={() => setActiveAgent(agent.key)}
                    >
                      <div className={s.accordionHead}>
                        <span>{agent.tabLabel}</span>
                        {isOpen ? <ChevronUp size={17} color="#00a854" /> : <ChevronDown size={17} color="#64748b" />}
                      </div>
                      {isOpen && (
                        <div className={s.accordionBody}>
                          <p>{agent.subcopy}</p>
                          <div style={{ marginTop: 10, fontWeight: 800, color: '#007339', fontSize: 13 }}>
                            {agent.checklist[0]?.bold} {agent.checklist[0]?.text}
                          </div>
                        </div>
                      )}
                    </button>
                  );
                })}
              </div>

              {/* Right Map / Interactive Product Preview */}
              <div className={s.agentRightCard}>
                {activeAgent === 'geogrid' && (
                  <>
                    <div className={s.agentMockHeader}>
                      <span>OpenStreetMap 3×3 Local Geo-Grid</span>
                      <span className={s.agentStatusPill}>88% Top-3 Share</span>
                    </div>
                    <div className={s.mapCanvasMock}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11.5, fontWeight: 700, color: '#1e293b', marginBottom: 8 }}>
                        <span>Keyword: &ldquo;dental clinic near me&rdquo;</span>
                        <span>3 km radius · Top 60</span>
                      </div>
                      <div className={s.mapPinGrid}>
                        <div className={s.mapPinGreen}>#1</div>
                        <div className={s.mapPinGreen}>#2</div>
                        <div className={s.mapPinAmber}>#5</div>
                        <div className={s.mapPinGreen}>#1</div>
                        <div className={s.mapPinGreen} style={{ boxShadow: '0 0 0 4px rgba(37, 99, 235, 0.4)' }}>★#1</div>
                        <div className={s.mapPinGreen}>#3</div>
                        <div className={s.mapPinAmber}>#6</div>
                        <div className={s.mapPinGreen}>#2</div>
                        <div className={s.mapPinRose}>#14</div>
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 10, fontSize: 11, color: '#334155', fontWeight: 700 }}>
                        <span>● #1–3 Top Pack</span>
                        <span>● #4–10 Mid</span>
                        <span>● #11+ Opportunity</span>
                      </div>
                    </div>
                  </>
                )}

                {activeAgent === 'reviews' && (
                  <>
                    <div className={s.agentMockHeader}>
                      <span>Google Review Auto-Responder</span>
                      <span className={s.agentStatusPill}>100% Reply Rate</span>
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                      <div style={{ padding: 14, borderRadius: 14, background: '#f8fafc', border: '1px solid #e2e8f0' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, fontWeight: 700 }}>
                          <span>{copy.agentMock.reviewerName} • ★★★★★</span>
                          <span style={{ color: '#64748b' }}>2 mins ago</span>
                        </div>
                        <p style={{ fontSize: 12.5, color: '#475569', marginTop: 6 }}>
                          {copy.agentMock.reviewSnippet}
                        </p>
                      </div>
                      <div style={{ padding: 14, borderRadius: 14, background: '#e6f7ee', border: '1px solid #bbf0d0', marginLeft: 14 }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, fontWeight: 800, color: '#007339' }}>
                          <span>BGOS AI Replied (12s)</span>
                          <span>Published ✓</span>
                        </div>
                        <p style={{ fontSize: 12.5, color: '#1a2b3c', marginTop: 6 }}>
                          {copy.agentMock.aiReplySnippet}
                        </p>
                      </div>
                    </div>
                  </>
                )}

                {activeAgent === 'offers' && (
                  <>
                    <div className={s.agentMockHeader}>
                      <span>GBP Food Menu &amp; Offer Autopilot</span>
                      <span className={s.agentStatusPill}>Synced to Google</span>
                    </div>
                    <div className={s.offerBanner}>
                      <div className={s.gbpAwning} style={{ height: 14 }} />
                      <div style={{ padding: 16, background: '#f0fdf4' }}>
                        <span style={{ display: 'inline-block', fontSize: 10.5, fontWeight: 800, textTransform: 'uppercase', background: '#00a854', color: '#fff', padding: '3px 8px', borderRadius: 6 }}>
                          Restaurant Food Menu + Promo
                        </span>
                        <h4 style={{ fontSize: 15.5, fontWeight: 800, color: '#1a2b3c', marginTop: 8 }}>
                          Snap Printed Menu Card → Sync Dishes &amp; Weekend Offers
                        </h4>
                        <p style={{ fontSize: 12.5, color: '#475569', marginTop: 6 }}>
                          Automatically updates Google Food Menus, weekly Maps posts, and your bgos.site QR digital menu.
                        </p>
                        <div style={{ display: 'flex', justifyContent: 'space-between', paddingTop: 10, marginTop: 12, borderTop: '1px solid #dcfce7', fontSize: 12 }}>
                          <span style={{ color: '#64748b', fontWeight: 600 }}>Veg / Non-Veg Tags Included</span>
                          <span style={{ color: '#008f47', fontWeight: 800 }}>Synced ✓</span>
                        </div>
                      </div>
                    </div>
                  </>
                )}

                {activeAgent === 'whatsapp' && (
                  <>
                    <div className={s.agentMockHeader}>
                      <span>{copy.agentMock.rescueHeader}</span>
                      <span style={{ fontSize: 11, fontWeight: 800, padding: '3px 9px', borderRadius: 999, background: '#fee2e2', color: '#be123c' }}>
                        Missed • 6:45 PM
                      </span>
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                      <div className={s.waBubbleOut}>
                        <div style={{ fontSize: 10.5, opacity: 0.85, fontWeight: 700, marginBottom: 3 }}>BGOS Auto-Reply (5s)</div>
                        {copy.agentMock.rescueAutoReply}
                      </div>
                      <div className={s.waBubbleIn}>
                        <div style={{ fontSize: 10.5, color: '#64748b', fontWeight: 700, marginBottom: 3 }}>Caller • 6:46 PM</div>
                        {copy.agentMock.rescueInbound}
                      </div>
                      <div className={s.waConfirmBox}>✓ Appointment Confirmed &amp; Logged to CRM</div>
                    </div>
                  </>
                )}

                {activeAgent === 'competitors' && (
                  <>
                    <div className={s.agentMockHeader}>
                      <span>Competitor Spy &amp; Profile Protection</span>
                      <span className={s.agentStatusPill}>You: #1</span>
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                      <div className={s.compRowYou}>
                        <div>
                          <div style={{ fontWeight: 800 }}>#1 {copy.heroStorefront.name.split(' & ')[0]} (You)</div>
                          <div style={{ fontSize: 11.5, color: '#007339', fontWeight: 600 }}>4.9★ • 318 reviews • Lock Guard On</div>
                        </div>
                        <span style={{ fontWeight: 800, color: '#007339' }}>94 Score</span>
                      </div>
                      <div className={s.compRow}>
                        <div>
                          <div style={{ fontWeight: 700 }}>#2 City Care Clinic</div>
                          <div style={{ fontSize: 11.5, color: '#64748b' }}>4.4★ • 190 reviews • 24% replied</div>
                        </div>
                        <span style={{ fontWeight: 700, color: '#64748b' }}>74 Score</span>
                      </div>
                      <div className={s.compRow}>
                        <div>
                          <div style={{ fontWeight: 700 }}>#3 Apex Studio</div>
                          <div style={{ fontSize: 11.5, color: '#64748b' }}>4.2★ • 112 reviews • 10% replied</div>
                        </div>
                        <span style={{ fontWeight: 700, color: '#64748b' }}>66 Score</span>
                      </div>
                    </div>
                  </>
                )}

                {activeAgent === 'linkinbio' && (
                  <>
                    <div className={s.agentMockHeader}>
                      <span>bgos.site/yourname (Bio Card)</span>
                      <span className={s.agentStatusPill}>Free Forever</span>
                    </div>
                    <div
                      style={{
                        borderRadius: 16,
                        padding: 16,
                        background: 'linear-gradient(155deg, #f5f3ff 0%, #eef2ff 55%, #ffffff 100%)',
                        border: '1px solid #e2e8f0',
                        textAlign: 'center',
                      }}
                    >
                      <div style={{ fontSize: 14, fontWeight: 800, color: '#1a2b3c', marginBottom: 8 }}>
                        Bio Card + 0% Commission Payments
                      </div>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 7, textAlign: 'left' }}>
                        {copy.agentMock.bioLinks.map((row) => (
                          <div
                            key={row}
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              borderRadius: 999,
                              background: '#ffffff',
                              border: '1px solid #e2e8f0',
                              padding: '8px 12px',
                              fontSize: 12,
                              fontWeight: 700,
                              color: '#1a2b3c',
                            }}
                          >
                            <span>{row}</span>
                            <Share2 size={12} color="#64748b" />
                          </div>
                        ))}
                      </div>
                      <div style={{ marginTop: 10, fontSize: 11, fontWeight: 700, color: '#007339' }}>
                        Tracked via ?src=ig • 14-day Views &amp; CTR %
                      </div>
                    </div>
                  </>
                )}

                <div style={{ marginTop: 14, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
                  <span style={{ fontSize: 12, color: '#64748b', fontWeight: 600 }}>
                    Included in Web &amp; Mobile App
                  </span>
                  <a
                    href={trialHref('growth', `showcase_${currentAgent.key}`)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={s.diagFixBtn}
                    style={{ textDecoration: 'none' }}
                  >
                    Try {currentAgent.tabLabel} →
                  </a>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* ── 6. FREE LOCAL SEO TOOLS READY FROM A BROWSER ─────────────────── */}
        <section id="free-tools" className={s.sectionAlt}>
          <div className={s.container}>
            <div className={s.freeToolsWrap}>
              <div>
                <div className={s.badge}>ZERO SIGNUP REQUIRED</div>
                <h2 style={{ fontSize: 'clamp(24px, 2.8vw, 34px)', fontWeight: 800, color: '#1a2b3c', lineHeight: 1.2 }}>
                  Free Local SEO Tools Ready From Your Browser
                </h2>
                <p style={{ fontSize: 15, color: '#475569', marginTop: 12, lineHeight: 1.6 }}>
                  Run instant checks on your Google Business Profile, generate customer review QR codes, or build valid schema markup without creating an account.
                </p>
                <div style={{ marginTop: 20 }}>
                  <a href="/tools" className={s.primaryBtn} style={{ textDecoration: 'none' }}>
                    <span>Explore All Free Tools</span>
                    <ArrowRight size={16} />
                  </a>
                </div>
              </div>

              <div className={s.freeToolsGrid}>
                {BROWSER_FREE_TOOLS.map((tool) => {
                  const Icon = tool.icon;
                  return (
                    <a key={tool.href} href={tool.href} className={s.freeToolCard}>
                      <div>
                        <span className={s.heroSearchMockPill}>{tool.tag}</span>
                        <h3 style={{ fontSize: 15, fontWeight: 800, color: '#1a2b3c', marginTop: 10 }}>
                          {tool.title}
                        </h3>
                        <p style={{ fontSize: 12.5, color: '#64748b', marginTop: 4, lineHeight: 1.45 }}>
                          {tool.desc}
                        </p>
                      </div>
                      <div
                        style={{
                          width: 34,
                          height: 34,
                          borderRadius: 10,
                          background: '#e6f7ee',
                          color: '#007339',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          flexShrink: 0,
                        }}
                      >
                        <Icon size={17} />
                      </div>
                    </a>
                  );
                })}
              </div>
            </div>
          </div>
        </section>

        {/* ── 7. EXCLUSIVE LOCAL SEO RESEARCH CAROUSEL ─────────────────────── */}
        <section className={s.section}>
          <div className={s.container}>
            <div className={s.sectionHeader}>
              <div className={s.badge}>LOCAL SEO RESEARCH</div>
              <h2>Insights From Real Storefront Growth Data</h2>
              <p>What actually moves local Map Pack rankings, customer calls, and dining reservations.</p>
            </div>

            <div className={s.researchCard}>
              <div>
                <div className={s.personaTag}>{currentSlide.eyebrow}</div>
                <h3 style={{ fontSize: 22, fontWeight: 800, color: '#1a2b3c', marginTop: 12, lineHeight: 1.3 }}>
                  {currentSlide.title}
                </h3>
                <p style={{ fontSize: 14.5, color: '#475569', marginTop: 10, lineHeight: 1.6 }}>
                  {currentSlide.desc}
                </p>
                <div style={{ marginTop: 18, display: 'flex', alignItems: 'center', gap: 12 }}>
                  <a href={currentSlide.href} className={s.primaryBtn} style={{ textDecoration: 'none' }}>
                    <span>{currentSlide.cta}</span>
                  </a>
                </div>
              </div>

              <div className={s.researchVisualBox}>
                <div className={s.researchBigNum}>{currentSlide.stat}</div>
                <div style={{ fontSize: 14, fontWeight: 700, color: '#e2e8f0', marginTop: 8 }}>
                  {currentSlide.statSub}
                </div>
                <div style={{ marginTop: 18, display: 'flex', justifyContent: 'center', gap: 10 }}>
                  <button
                    type="button"
                    aria-label="Previous research slide"
                    onClick={() => setResearchIdx((prev) => (prev - 1 + RESEARCH_SLIDES.length) % RESEARCH_SLIDES.length)}
                    style={{ width: 34, height: 34, borderRadius: 999, border: '1px solid rgba(255,255,255,0.25)', background: 'rgba(255,255,255,0.1)', color: '#fff', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}
                  >
                    <ChevronLeft size={16} />
                  </button>
                  {RESEARCH_SLIDES.map((sl, idx) => (
                    <button
                      key={sl.title}
                      type="button"
                      aria-label={`Slide ${idx + 1}`}
                      onClick={() => setResearchIdx(idx)}
                      style={{
                        width: idx === researchIdx ? 22 : 8,
                        height: 8,
                        alignSelf: 'center',
                        borderRadius: 999,
                        border: 'none',
                        background: idx === researchIdx ? '#4ade80' : 'rgba(255,255,255,0.35)',
                        cursor: 'pointer',
                        transition: 'all 0.2s ease',
                      }}
                    />
                  ))}
                  <button
                    type="button"
                    aria-label="Next research slide"
                    onClick={() => setResearchIdx((prev) => (prev + 1) % RESEARCH_SLIDES.length)}
                    style={{ width: 34, height: 34, borderRadius: 999, border: '1px solid rgba(255,255,255,0.25)', background: 'rgba(255,255,255,0.1)', color: '#fff', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}
                  >
                    <ChevronRight size={16} />
                  </button>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* ── 8. INDUSTRIES & CHAOS VS AUTOPILOT ───────────────────────────── */}
        <section id="industries" className={s.sectionAlt}>
          <div className={s.container}>
            <div className={s.sectionHeader}>
              <div className={s.badge}>BUILT FOR LOCAL STOREFRONTS</div>
              <h2>Tailored AI Playbooks for Your Industry</h2>
              <p>Click any industry below to preview a sample Google Maps Growth Score audit for your trade.</p>
            </div>

            <div className={s.industryGrid}>
              {copy.industries.map((ind) => (
                <button
                  key={ind.name}
                  type="button"
                  className={s.industryCard}
                  onClick={() => {
                    void runLiveOrPresetAudit(ind.sampleBusiness, ind.sampleCity);
                    document.getElementById('audit')?.scrollIntoView({ behavior: 'smooth' });
                  }}
                >
                  <img
                    src={ind.image}
                    alt={ind.name}
                    width={760}
                    height={760}
                    loading="lazy"
                    decoding="async"
                    className={s.industryImg}
                  />
                  <div className={s.industryScrim} />
                  <div className={s.industryContent}>
                    <span className={s.industryBadge}>{ind.badge}</span>
                    <h3 className={s.industryTitle}>{ind.name}</h3>
                    <p className={s.industryDesc}>{ind.desc}</p>
                    <span className={s.industryActionHint}>Run Google Audit →</span>
                  </div>
                </button>
              ))}
            </div>

            <div id="comparison" className={s.compareHeaderWrap}>
              <h3>Why Businesses Switch from Chaos to Autopilot</h3>
              <p>Replace 5+ disconnected tools and expensive retainers with one unified local growth OS.</p>
            </div>

            <div className={s.compareGrid}>
              <div className={s.compareVsBadge}>VS</div>

              <div className={s.compareColOld}>
                <div className={s.compareColHead}>
                  <div className={s.compareColTitleWrap}>
                    <span className={s.compareIconBad}>✕</span>
                    <h4>Manual Chaos (5+ Tools)</h4>
                  </div>
                </div>
                <ul className={s.compareList}>
                  <li>
                    <X size={16} color="#e11d48" style={{ flexShrink: 0, marginTop: 2 }} />
                    <span>Google reviews sit unanswered for weeks, dropping map visibility.</span>
                  </li>
                  <li>
                    <X size={16} color="#e11d48" style={{ flexShrink: 0, marginTop: 2 }} />
                    <span>{copy.compareAgencyCost}</span>
                  </li>
                  <li>
                    <X size={16} color="#e11d48" style={{ flexShrink: 0, marginTop: 2 }} />
                    <span>Missed evening calls go directly to higher-ranking nearby rivals.</span>
                  </li>
                  <li>
                    <X size={16} color="#e11d48" style={{ flexShrink: 0, marginTop: 2 }} />
                    <span>Juggling separate apps for rank checks, menus, WhatsApp &amp; Link in Bio.</span>
                  </li>
                </ul>
              </div>

              <div className={s.compareColNew}>
                <div className={s.compareColHead}>
                  <div className={s.compareColTitleWrap}>
                    <span className={s.compareIconGood}>✓</span>
                    <h4>BGOS Autopilot (Unified OS)</h4>
                  </div>
                  <span className={s.compareAllInOne}>All-In-One</span>
                </div>
                <ul className={s.compareList}>
                  <li>
                    <Check size={16} color="#00a854" style={{ flexShrink: 0, marginTop: 2 }} />
                    <span>
                      <b>12-Second AI Review Replies</b> enriched with local search keywords.
                    </span>
                  </li>
                  <li>
                    <Check size={16} color="#00a854" style={{ flexShrink: 0, marginTop: 2 }} />
                    <span>
                      <b>{copy.compareStartsFree}</b> — full autopilot engine at 1/10th agency cost.
                    </span>
                  </li>
                  <li>
                    <Check size={16} color="#00a854" style={{ flexShrink: 0, marginTop: 2 }} />
                    <span>
                      <b>{copy.compareMessaging}</b> capture and re-engage customers fast.
                    </span>
                  </li>
                  <li>
                    <Check size={16} color="#00a854" style={{ flexShrink: 0, marginTop: 2 }} />
                    <span>
                      <b>Geo-Grid, Restaurant Menus &amp; bgos.site</b> unified on Web &amp; Mobile.
                    </span>
                  </li>
                </ul>
              </div>
            </div>
          </div>
        </section>

        {/* ── 9. PRICING SECTION ────────────────────────────────────────────── */}
        <section id="pricing" className={s.section}>
          <div className={s.container}>
            <div className={s.sectionHeader}>
              <div className={s.badge}>{copy.pricingBadge}</div>
              <h2>Start Free. Upgrade As You Grow.</h2>
              <p>No credit card required to start. Switch plans or cancel anytime in 1 click.</p>

              <div className={s.billingToggleWrap}>
                <div className={s.billingToggle}>
                  <button
                    type="button"
                    className={!annualBilling ? s.billingBtnActive : s.billingBtn}
                    onClick={() => setAnnualBilling(false)}
                  >
                    Monthly
                  </button>
                  <button
                    type="button"
                    className={annualBilling ? s.billingBtnActive : s.billingBtn}
                    onClick={() => setAnnualBilling(true)}
                  >
                    <span>Annual</span>
                    <span className={s.saveBadge}>{copy.annualBadge}</span>
                  </button>
                </div>
              </div>
            </div>

            <div className={s.pricingGrid}>
              {plans.map((plan) => (
                <div key={plan.key} className={plan.featured ? s.planFeatured : s.planCard}>
                  {plan.featured && <div className={s.planTopBar} />}
                  <div>
                    <div className={s.planHeadRow}>
                      <span className={s.planName}>{plan.name}</span>
                      <span className={plan.featured ? s.planPopularPill : s.planLocPill}>{plan.tag}</span>
                    </div>
                    <div className={s.planPriceRow}>
                      <span className={s.planPrice}>{plan.price}</span>
                      <span className={s.planPeriod}>/ mo</span>
                    </div>
                    <p className={s.planNote}>{plan.note}</p>

                    <ul className={s.planFeatures}>
                      {plan.features.map((feat) => (
                        <li key={feat}>
                          <Check size={15} />
                          <span>{feat}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <a
                    href={trialHref(plan.key, 'pricing_card')}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={plan.featured ? s.planBtnPrimary : s.planBtnSecondary}
                    style={{ display: 'block', textDecoration: 'none' }}
                  >
                    {plan.cta}
                  </a>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* ── 10. MOST READ LOCAL SEO TIPS (BLOG CARDS) ────────────────────── */}
        <section className={s.sectionAlt}>
          <div className={s.container}>
            <div className={s.sectionHeader}>
              <div className={s.badge}>
                <BookOpen size={13} /> BGOS LOCAL SEO PLAYBOOK
              </div>
              <h2>Most Read Local Growth Guides</h2>
              <p>Step-by-step tactics for ranking higher on Google Maps, managing reviews, and filling more tables or chairs.</p>
            </div>

            <div className={s.blogGrid}>
              {BGOS_BLOG_ARTICLES.map((post) => (
                <article key={post.slug} className={s.blogCard}>
                  <div>
                    <div className={s.blogCardBanner}>
                      <span style={{ fontSize: 10.5, fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.07em', color: '#4ade80' }}>
                        {post.category} · {post.readTime}
                      </span>
                      <div style={{ fontSize: 18, fontWeight: 800, marginTop: 8 }}>
                        {post.accentLabel}
                      </div>
                    </div>
                    <div style={{ padding: '20px 20px 10px' }}>
                      <h3 style={{ fontSize: 16.5, fontWeight: 800, color: '#1a2b3c', lineHeight: 1.35 }}>
                        {post.title}
                      </h3>
                      <p style={{ fontSize: 13.5, color: '#475569', marginTop: 8, lineHeight: 1.55 }}>
                        {post.excerpt}
                      </p>
                    </div>
                  </div>
                  <div style={{ padding: '12px 20px 20px' }}>
                    <a
                      href={`/blog/${post.slug}`}
                      style={{ fontSize: 13.5, fontWeight: 800, color: '#007339', display: 'inline-flex', alignItems: 'center', gap: 5 }}
                    >
                      <span>Read Guide</span>
                      <ArrowRight size={14} />
                    </a>
                  </div>
                </article>
              ))}
            </div>

            <div style={{ textAlign: 'center', marginTop: 28 }}>
              <a href="/blog" className={s.demoBtn}>
                <span>See All Articles</span>
                <ArrowRight size={15} />
              </a>
            </div>
          </div>
        </section>

        {/* ── 11. WEEKLY NEWSLETTER + COMMUNITY SPLIT + FAQ ────────────────── */}
        <section id="faq" className={s.section}>
          <div className={s.container}>
            <div className={s.newsletterSplitGrid} style={{ marginBottom: 56 }}>
              <div className={s.newsletterCard}>
                <div>
                  <span className={s.personaTag}>
                    <Mail size={13} /> Weekly Local SEO Tips
                  </span>
                  <h3 style={{ fontSize: 20, fontWeight: 800, color: '#1a2b3c', marginTop: 10 }}>
                    Level Up Your Google Maps Traffic Weekly
                  </h3>
                  <p style={{ fontSize: 13.5, color: '#475569', marginTop: 6, lineHeight: 1.55 }}>
                    Join local business owners receiving one 2-minute actionable checklist every week—no spam, unsubscribe anytime.
                  </p>
                </div>

                <form onSubmit={handleNewsletterSubmit}>
                  <div className={s.newsletterFormRow}>
                    <input
                      type="email"
                      required
                      aria-label="Email address for weekly Local SEO tips"
                      placeholder="you@yourbusiness.com"
                      value={newsletterEmail}
                      onChange={(e) => setNewsletterEmail(e.target.value)}
                      className={s.newsletterInput}
                    />
                    <button
                      type="submit"
                      disabled={newsletterStatus.loading}
                      className={s.primaryBtn}
                      style={{ whiteSpace: 'nowrap' }}
                    >
                      <Send size={14} />
                      <span>{newsletterStatus.loading ? 'Joining...' : 'Subscribe'}</span>
                    </button>
                  </div>
                  {newsletterStatus.message && (
                    <p style={{ fontSize: 12.5, fontWeight: 700, color: '#007339', marginTop: 8 }}>
                      ✓ {newsletterStatus.message}
                    </p>
                  )}
                  {newsletterStatus.error && (
                    <p style={{ fontSize: 12.5, fontWeight: 700, color: '#be123c', marginTop: 8 }}>
                      {newsletterStatus.error}
                    </p>
                  )}
                </form>
              </div>

              <div className={s.newsletterCard} style={{ background: 'linear-gradient(135deg, #f8fafc 0%, #eef2ff 100%)' }}>
                <div>
                  <span className={s.personaTag}>
                    <Sparkles size={13} /> Direct Onboarding &amp; Support
                  </span>
                  <h3 style={{ fontSize: 20, fontWeight: 800, color: '#1a2b3c', marginTop: 10 }}>
                    Want Help Connecting Your Google Listing?
                  </h3>
                  <p style={{ fontSize: 13.5, color: '#475569', marginTop: 6, lineHeight: 1.55 }}>
                    Our onboarding specialists help clinics, salons, restaurants, and local brands sync GBP locations, menus, and review automation cleanly.
                  </p>
                </div>

                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
                  <a href="/contact-us" className={s.primaryBtn} style={{ textDecoration: 'none' }}>
                    <span>Contact BGOS Team</span>
                    <ArrowRight size={15} />
                  </a>
                  <button
                    type="button"
                    className={s.demoBtn}
                    onClick={() => setQrModalOpen(true)}
                  >
                    <QrCode size={15} color="#00a854" />
                    <span>Scan App QR</span>
                  </button>
                </div>
              </div>
            </div>

            <div className={s.sectionHeader}>
              <div className={s.badge}>COMMON QUESTIONS</div>
              <h2>Frequently Asked Questions</h2>
              <p>Everything you need to know about connecting Google Business Profile and automating growth.</p>
            </div>

            <div className={s.faqList}>
              {copy.faqs.map((item, idx) => {
                const isOpen = openFaqIdx === idx;
                return (
                  <div key={item.q} className={s.faqItem}>
                    <button
                      type="button"
                      className={s.faqButton}
                      aria-expanded={isOpen}
                      onClick={() => setOpenFaqIdx(isOpen ? null : idx)}
                    >
                      <span>{item.q}</span>
                      <span className={s.faqSymbol}>{isOpen ? '−' : '+'}</span>
                    </button>
                    {isOpen && <div className={s.faqAnswer}>{item.a}</div>}
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* ── 12. UNIFIED NAVY BOTTOM CONVERSION BANNER ─────────────────────── */}
        <section className={s.ctaBannerSection}>
          <div className={s.ctaBanner}>
            <div className={s.ctaBannerAwning} aria-hidden="true" />
            <div className={s.ctaBannerInner}>
              <div className={s.ctaBannerLeft}>
                <div className={s.ctaSquircleWrap}>
                  <img
                    src="/bgos/icon-squircle.png?v=20261202"
                    alt="BGOS App Icon"
                    width={64}
                    height={64}
                    loading="lazy"
                    style={{ width: 64, height: 64, objectFit: 'contain', display: 'block', borderRadius: 12 }}
                  />
                </div>
                <div>
                  <span className={s.ctaBannerTag}>BGOS • Business Growth OS</span>
                  <h2 className={s.ctaBannerTitle}>Ready to Put Your Local Growth on Autopilot?</h2>
                  <p className={s.ctaBannerSub}>
                    Connect your Google Business Profile in 30 seconds. Win more map views, 5-star reviews, and customer calls automatically.
                  </p>
                </div>
              </div>

              <div className={s.ctaBannerActions}>
                <a
                  href={trialHref('growth', 'bottom_banner')}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={s.ctaTrialBtn}
                  style={{ textDecoration: 'none' }}
                >
                  Start Free Trial →
                </a>
                {!isAndroid && (
                  <a
                    href={BGOS_IOS_APP_STORE_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={s.ctaPlayBtn}
                  >
                    <AppleStoreIcon size={18} />
                    <div style={{ textAlign: 'left', lineHeight: 1.15 }}>
                      <div className={s.ctaPlayEyebrow}>
                        Download on the
                      </div>
                      <div style={{ fontSize: 12.5, fontWeight: 800 }}>App Store</div>
                    </div>
                  </a>
                )}
                {!isIos && (
                  <a
                    href={buildBgosPlayStoreTrialUrl({ plan: 'growth', source: 'bottom_play_badge', region })}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={s.ctaPlayBtn}
                  >
                    <GooglePlayIcon size={18} />
                    <div style={{ textAlign: 'left', lineHeight: 1.15 }}>
                      <div className={s.ctaPlayEyebrow}>
                        Get it on
                      </div>
                      <div style={{ fontSize: 12.5, fontWeight: 800 }}>Google Play App</div>
                    </div>
                  </a>
                )}
              </div>
            </div>
          </div>
        </section>
      </main>

      {/* ── FOOTER ──────────────────────────────────────────────────────────── */}
      <footer className={s.footer}>
        <div className={s.container}>
          <div className={s.footerGrid}>
            <div className={s.footerBrand}>
              <a href="/" aria-label="BGOS — Grow Your Local Business">
                <Logo height={60} />
              </a>
              <p>{copy.footerTagline}</p>
            </div>

            <div>
              <div className={s.footerColTitle}>Agents</div>
              <div className={s.footerLinks}>
                <a href="/features/local-agent">Local Agent</a>
                <a href="/features/social-agent">Social Agent</a>
                <a href="/features/web-agent">Website Agent</a>
                <a href="/features/ads-agent">Ads Agent</a>
                <a href="/features/growth-manager">Growth Manager</a>
                <span style={{ fontSize: '12.5px', color: 'var(--navy-muted)', opacity: 0.75 }}>
                  Listings Agent (coming soon)
                </span>
                <a href="/features/bgos-ai-assistant">BGOS AI Assistant</a>
                <a href="/features/reel-builder">Reel Builder</a>
                <a href="/pricing">Plans</a>
              </div>
            </div>

            <div>
              <div className={s.footerColTitle}>Features</div>
              <div className={s.footerLinks}>
                <a href="/features/reviews">Reviews answered</a>
                <a href="/features/posts-and-frames">Posts and frames</a>
                <a href="/features/content-studio">Content studio</a>
                <a href="/features/social-inbox">Social inbox</a>
                <a href="/link-in-bio">BGOS site</a>
                <a href="/features/articles">Articles</a>
                <a href="/features/campaign-builder">Campaign builder</a>
                <a href="/features/ad-creatives">Ad creatives</a>
              </div>
            </div>

            <div>
              <div className={s.footerColTitle}>Compare</div>
              <div className={s.footerLinks}>
                <a href="/comparisons">All comparisons</a>
                <a href="/comparisons/best-ai-agent-for-google-business-profile">Best AI agents for GBP</a>
                <a href="/comparisons/bgos-vs-semrush-gbp-ai-agent">BGOS vs Semrush</a>
                <a href="/comparisons/bgos-vs-merchynt-paige">BGOS vs Paige</a>
                <a href="/comparisons/bgos-vs-localo">BGOS vs Localo</a>
                <a href="/comparisons/bgos-vs-birdeye">BGOS vs Birdeye</a>
                <a href="/comparisons/bgos-vs-yext">BGOS vs Yext</a>
                <a href="/comparisons/bgos-vs-moz-local">BGOS vs Moz Local</a>
                <a href="/comparisons/bgos-vs-brightlocal">BGOS vs BrightLocal</a>
                <a href="/comparisons/bgos-vs-google-business-profile-agency">BGOS vs an agency</a>
              </div>
            </div>

            <div>
              <div className={s.footerColTitle}>Resources</div>
              <div className={s.footerLinks}>
                <a href="/guides">All guides</a>
                <a href="/ai-assistants">AI assistants</a>
                <a href="/developers">Developers</a>
                <a href="/guides/reply-to-1-star-google-review">Reply to a 1-star review</a>
                <a href="/guides/check-local-rank-google-maps">Check your local rank</a>
                <a href="/tools">BGOS Growth Hub (17 free tools)</a>
                <a href="/tools/gbp-audit">Shareable GBP Audit</a>
                <a href="/tools/google-rating-calculator">Google Rating Calculator</a>
                <a href="/tools/whatsapp-link-generator">WhatsApp Link &amp; QR Generator</a>
                <a href="/tools/festival-marketing-calendar">365-Day Festival Calendar</a>
                <a href="/tools/qr-standee-maker">Printable Review QR Standee</a>
                <a href="/tools/competitor-gap-analyzer">Competitor Gap Analyzer</a>
                <a href="/templates">Copy-Paste Marketing Templates</a>
                <a href="/tools/seo-checker">Website SEO checker</a>
                <a href="/tools/post-generator">GBP post generator</a>
                <a href="/tools/review-sentiment-analyzer">Review sentiment analyzer</a>
                <a href="/tools/review-link-generator">Review link generator</a>
                <a href="/tools/review-reply-generator">AI review reply generator</a>
                <a href="/tools/category-finder">GBP category finder</a>
                <a href="/tools/review-badge-widget">Embeddable rating widget</a>
                <a href="/tools/local-rank-checker">Local rank checker</a>
                <a href="/industries">30+ industry guides</a>
                <a href="/local-seo">India · Australia · USA SEO</a>
                <a href="/marketing-dictionary">Marketing dictionary</a>
                <a href="/blog">Blog &amp; research studies</a>
              </div>
            </div>

            <div>
              <div className={s.footerColTitle}>Partners &amp; Company</div>
              <div className={s.footerLinks}>
                <a href="/agencies">For Agencies</a>
                <a href="/freelancers">For Freelancers</a>
                <a href="/affiliate">30% Affiliate Program</a>
                <a href="/about">About &amp; Team</a>
                <a href="/contact-us">Contact</a>
                <a href="/terms-of-service">Terms</a>
                <a href="/privacy-policy">Privacy</a>
                <a href="/cookie-policy">Cookies</a>
                <button type="button" className={s.footerLinkBtn} onClick={() => setQrModalOpen(true)}>
                  {isIos ? 'Scan iOS App QR' : isAndroid ? 'Scan Android App QR' : 'Scan Mobile App QR'}
                </button>
              </div>
            </div>
          </div>

          <div className={s.footerBottom}>
            <span>© {new Date().getFullYear()} BGOS (bgos.site) • A Fieseros Platform. All rights reserved.</span>
            <div className={s.footerOpsStatus}>
              <span className={s.opsDot} />
              <span>Google Business API Sync: Operational</span>
            </div>
          </div>
        </div>
      </footer>

      {/* ── MOBILE STICKY BAR ───────────────────────────────────────────────── */}
      {stickyBarVisible && (
        <div className={s.mobileStickyBar} role="region" aria-label="Quick start">
          <div style={{ display: 'flex', alignItems: 'center', gap: 9, minWidth: 0 }}>
            <img
              src="/bgos/icon-mark.png?v=20261202"
              alt="BGOS"
              width={32}
              height={32}
              style={{ width: 32, height: 32, borderRadius: 8, flexShrink: 0 }}
            />
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 12.5, fontWeight: 800, color: '#fff', lineHeight: 1.15 }}>BGOS Growth OS</div>
              <div style={{ fontSize: 10.5, color: '#94a3b8' }}>7-Day Free Pro Trial</div>
            </div>
          </div>
          <a
            href={trialHref('growth', 'mobile_sticky')}
            target="_blank"
            rel="noopener noreferrer"
            className={s.trialBtn}
            style={{ padding: '8px 13px', fontSize: 12, textDecoration: 'none' }}
          >
            Start Free →
          </a>
        </div>
      )}

      {/* ── WATCH 60s DEMO MODAL ────────────────────────────────────────────── */}
      {demoModalOpen && (
        <div
          className={s.modalBackdrop}
          role="dialog"
          aria-modal="true"
          aria-labelledby="demo-modal-title"
          onClick={() => setDemoModalOpen(false)}
        >
          <div className={s.modalCardWide} onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              className={s.modalClose}
              aria-label="Close demo"
              onClick={() => setDemoModalOpen(false)}
            >
              <X size={16} />
            </button>

            <div className={s.modalHead}>
              <img src="/bgos/icon-squircle.png?v=20261202" alt="BGOS" width={44} height={44} style={{ borderRadius: 11 }} />
              <div>
                <span className={s.badge} style={{ marginBottom: 4 }}>
                  60-Second Walkthrough
                </span>
                <h3 id="demo-modal-title" className={s.modalTitle}>
                  How BGOS Grows Your Local Business
                </h3>
              </div>
            </div>

            <div className={s.demoStepsGrid}>
              <div className={s.demoStepCard}>
                <div className={s.demoStepNum}>01. CONNECT (30s)</div>
                <div className={s.demoStepTitle}>Link Google Profile</div>
                <p className={s.demoStepDesc}>1-click Google OAuth scans your Map Pack signals and local rivals.</p>
              </div>
              <div className={s.demoStepCard}>
                <div className={s.demoStepNum}>02. AUTOMATE (24/7)</div>
                <div className={s.demoStepTitle}>AI Agents + Food Menu</div>
                <p className={s.demoStepDesc}>Replies to reviews in 12s, syncs restaurant menus, and runs missed-call rescue.</p>
              </div>
              <div className={s.demoStepHighlight}>
                <div className={s.demoStepNum}>03. GROW (+68%)</div>
                <div className={s.demoStepTitle}>Top-3 Maps Calls</div>
                <p className={s.demoStepDesc}>Track neighborhood geo-grid jumps and incoming bookings in real time.</p>
              </div>
            </div>

            <div className={s.modalFooterBar}>
              <span style={{ fontSize: 12.5, color: '#64748b', fontWeight: 600 }}>
                <Clock size={13} style={{ verticalAlign: 'middle', marginRight: 5 }} />
                Free 7-day Pro trial • No credit card needed
              </span>
              <a
                href={trialHref('growth', 'demo_modal')}
                target="_blank"
                rel="noopener noreferrer"
                className={s.trialBtn}
                style={{ textDecoration: 'none' }}
                onClick={() => setDemoModalOpen(false)}
              >
                <span>Start Free Trial Now →</span>
              </a>
            </div>
          </div>
        </div>
      )}

      {/* ── QR CODE INSTALL MODAL (LAZY-LOADED) ─────────────────────────────── */}
      {qrModalOpen && (
        <div
          className={s.modalBackdrop}
          role="dialog"
          aria-modal="true"
          aria-labelledby="bgos-qr-modal-title"
          onClick={() => setQrModalOpen(false)}
        >
          <div className={s.modalCard} style={{ textAlign: 'center' }} onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              className={s.modalClose}
              aria-label="Close QR dialog"
              onClick={() => setQrModalOpen(false)}
            >
              <X size={16} />
            </button>
            <img
              src="/bgos/icon-192.png?v=20261202"
              alt="BGOS App Icon"
              width={56}
              height={56}
              style={{ width: 56, height: 56, borderRadius: 14, margin: '0 auto 10px', display: 'block' }}
            />
            <h3 id="bgos-qr-modal-title" className={s.modalTitle}>
              Scan to Install BGOS
            </h3>
            <p className={s.modalSub} style={{ marginBottom: 8 }}>
              {isIos
                ? 'Point your iPhone camera at the QR code to get BGOS on the App Store.'
                : isAndroid
                  ? 'Point your phone camera at the QR code to get BGOS on Google Play.'
                  : 'Point your iPhone or Android camera at the QR code to open the right store automatically.'}
            </p>
            <div className={s.qrModalFrame}>
              {qrDataUrl ? (
                <img
                  src={qrDataUrl}
                  alt={isIos ? 'QR code for BGOS on App Store' : isAndroid ? 'QR code for BGOS on Google Play' : 'QR code to download BGOS'}
                  width={160}
                  height={160}
                />
              ) : (
                <QrCode size={110} color="#1a2b3c" />
              )}
            </div>
            {isIos ? (
              <a
                href={BGOS_IOS_APP_STORE_URL}
                target="_blank"
                rel="noopener noreferrer"
                className={s.primaryBtn}
                style={{ width: '100%' }}
              >
                <AppleStoreIcon size={18} />
                <span>Open Apple App Store</span>
              </a>
            ) : isAndroid ? (
              <a
                href={PLAY_STORE_URL}
                target="_blank"
                rel="noopener noreferrer"
                className={s.primaryBtn}
                style={{ width: '100%' }}
              >
                <GooglePlayIcon size={18} />
                <span>Open Google Play Store</span>
              </a>
            ) : (
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                <a
                  href={BGOS_IOS_APP_STORE_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={s.primaryBtn}
                  style={{ width: '100%', padding: '11px 12px', fontSize: 13 }}
                >
                  <AppleStoreIcon size={16} />
                  <span>App Store</span>
                </a>
                <a
                  href={PLAY_STORE_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={s.primaryBtn}
                  style={{ width: '100%', padding: '11px 12px', fontSize: 13 }}
                >
                  <GooglePlayIcon size={16} />
                  <span>Google Play</span>
                </a>
              </div>
            )}
            <div style={{ marginTop: 12 }}>
              <a href="/open?next=dashboard" style={{ fontSize: 12.5, fontWeight: 700, color: '#1a2b3c' }}>
                Already have the app? Open now →
              </a>
            </div>
          </div>
        </div>
      )}

      {loadChatEmbed && <NativeAgentChatEmbed agentSlug="bgos-ai" />}
    </div>
  );
}
