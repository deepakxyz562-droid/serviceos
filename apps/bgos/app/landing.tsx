'use client';

import React, { useEffect, useState } from 'react';
import dynamic from 'next/dynamic';
import {
  ArrowRight,
  BarChart3,
  Building2,
  Check,
  CheckCircle2,
  Clock,
  CreditCard,
  Link2,
  MapPin,
  Menu,
  MessageSquare,
  Play,
  QrCode,
  Search,
  Share2,
  ShieldCheck,
  Sparkles,
  Star,
  TrendingUp,
  X,
  Zap,
} from 'lucide-react';
import s from './landing.module.css';

const PLAY_STORE_URL = 'https://play.google.com/store/apps/details?id=com.fieseros.bgos';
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

const AUDIT_PRESETS = [
  {
    biz: 'ShieldHire SOS App',
    city: 'Delhi',
    label: 'ShieldHire SOS • Delhi',
    score: 64,
    rankText: '#5 in Local Pack',
    ratingText: '4.3★ (68 reviews)',
    completeText: '74% Complete',
    missedText: '31% Calls Missed',
  },
  {
    biz: 'Dr. Mehta Dental Clinic',
    city: 'Mumbai',
    label: 'Dr. Mehta Dental • Mumbai',
    score: 72,
    rankText: '#4 in Local Pack',
    ratingText: '4.6★ (142 reviews)',
    completeText: '82% Complete',
    missedText: '22% Calls Missed',
  },
  {
    biz: 'The Roast Cafe & Bakery',
    city: 'Bengaluru',
    label: 'The Roast Cafe • BLR',
    score: 68,
    rankText: '#5 in Local Pack',
    ratingText: '4.4★ (118 reviews)',
    completeText: '78% Complete',
    missedText: '26% Calls Missed',
  },
  {
    biz: 'SpeedX Auto Detailing',
    city: 'Pune',
    label: 'SpeedX Auto • Pune',
    score: 61,
    rankText: '#7 in Local Pack',
    ratingText: '4.2★ (54 reviews)',
    completeText: '69% Complete',
    missedText: '35% Calls Missed',
  },
] as const;

type AgentKey = 'reviews' | 'geogrid' | 'offers' | 'whatsapp' | 'competitors' | 'linkinbio';

const AGENTS: Array<{
  key: AgentKey;
  tabLabel: string;
  tag: string;
  headline: string;
  subcopy: string;
  checklist: Array<{ bold: string; text: string }>;
}> = [
  {
    key: 'reviews',
    tabLabel: 'AI Review Responder',
    tag: 'REPUTATION AUTOPILOT',
    headline: 'Reply to Every Google Review in 12 Seconds with Local SEO Keywords',
    subcopy:
      'Google boosts storefronts that respond quickly and consistently. BGOS writes warm, human replies tailored to every review while naturally reinforcing your services and neighborhood.',
    checklist: [
      { bold: 'Auto-Replies 24/7:', text: 'Instant customized responses for 4★ and 5★ Google reviews in seconds.' },
      { bold: 'Low-Rating WhatsApp Alert:', text: 'Private escalation for 1–3★ reviews before complaints cost more customers.' },
      { bold: 'QR Review Standee & Funnel:', text: 'Turn walk-in customers into verified Google reviews via 1-tap QR standees.' },
    ],
  },
  {
    key: 'geogrid',
    tabLabel: '3×3 Geo-Grid Tracker',
    tag: 'GEO-GRID MAP TRACKER',
    headline: 'See Your Exact #1–#3 Map Rankings Across Every Street',
    subcopy:
      'Your Google Maps rank changes every 500 meters. BGOS scans a live neighborhood grid and tunes your categories, service areas, and local keywords to expand your #1 visibility zone.',
    checklist: [
      { bold: 'Live 3×3 & 5×5 Geo-Grid Heatmap:', text: 'Pinpoint exact streets where competitors currently outrank your listing.' },
      { bold: 'Auto Category & Service Tuning:', text: 'AI recommends high-converting secondary Google Business categories.' },
      { bold: 'Instant Booking Short Link:', text: 'Pair Maps traffic with your hosted micro-site at bgos.site/your-business.' },
    ],
  },
  {
    key: 'offers',
    tabLabel: 'Posts & Offer Autopilot',
    tag: 'CONTENT & OFFER AUTOPILOT',
    headline: 'Publish High-Converting Google Posts & Posters Every Week',
    subcopy:
      'Active Google Business Profiles earn 2.7x more customer actions. BGOS designs branded festival posters, weekly offers, and geo-tagged storefront updates automatically.',
    checklist: [
      { bold: 'AI Offer & Poster Studio:', text: 'Generates persuasive local promo creatives with Call Now or Book CTAs.' },
      { bold: 'Regional Festival Calendar:', text: 'Pre-scheduled templates for Diwali, Eid, New Year, and weekend specials.' },
      { bold: 'Geo-Tagged Photo Rhythm:', text: 'Keeps your Google storefront media gallery fresh without manual effort.' },
    ],
  },
  {
    key: 'whatsapp',
    tabLabel: 'Missed-Call Rescue',
    tag: 'MISSED-CALL WHATSAPP RESCUE',
    headline: 'Never Lose a Caller to a Competitor During Rush Hours',
    subcopy:
      'When your front desk is busy or closed, BGOS triggers a polite automated WhatsApp response within seconds—capturing inquiries and confirming appointments 24/7.',
    checklist: [
      { bold: 'Instant WhatsApp Text-Back:', text: 'Engages callers before they dial the next local listing on Maps.' },
      { bold: '24/7 AI Sales Concierge:', text: 'Answers pricing questions and collects booking details in English or Hindi.' },
      { bold: 'Repeat & Comeback Campaigns:', text: 'Segment CRM customers by group to send targeted festive & comeback offers.' },
    ],
  },
  {
    key: 'competitors',
    tabLabel: 'Competitor Spy',
    tag: 'COMPETITOR SPY AGENT',
    headline: 'Monitor Nearby Rivals 24/7 and Stay #1 in Your Local Pack',
    subcopy:
      'BGOS continuously benchmarks the top local competitors in your category—alerting you whenever rivals gain review velocity or update keywords so you always stay ahead.',
    checklist: [
      { bold: 'Live Local Leaderboard:', text: 'Compare ratings, total reviews, and response speeds against nearby listings.' },
      { bold: 'Hidden Category Discovery:', text: 'Uncover the exact primary & secondary GBP categories helping rivals rank.' },
      { bold: '1-Click Counter Actions:', text: 'Generate fresh posts and review sprints automatically when a rival surges.' },
    ],
  },
  {
    key: 'linkinbio',
    tabLabel: 'Link in Bio + UPI',
    tag: 'FREE BIO CARD • LINKTREE ALTERNATIVE',
    headline: 'One Smart Link in Bio for Links, 0% Fee UPI Pay & VIP Capture',
    subcopy:
      'Replace paid link-in-bio tools with a centered bgos.site/yourname Bio Card featuring wallpapers, drag-and-drop links, App Store & Threads icons, direct UPI QR pay, and click attribution.',
    checklist: [
      { bold: 'Centered Bio Card & Wallpapers:', text: 'Free Link Card with per-link ⋮ share menu, drag-and-drop order, and PNG QR download.' },
      { bold: 'Direct UPI Pay + 1-Tap VIP Capture:', text: 'Collect GPay/PhonePe payments with 0% commission and save VIP WhatsApp/email subscribers to CRM.' },
      { bold: '14-Day Views vs. Clicks & CTR:', text: 'Track per-link CTR % and separate Instagram (?src=ig), WhatsApp (?src=wa), YouTube & Google Maps clicks.' },
    ],
  },
];

const INDUSTRIES = [
  {
    name: 'Dental & Clinics',
    image: '/bgos/landing/dental.webp',
    badge: '+68% Map Views',
    desc: 'Auto-reply to patient reviews in 12s, fill chair slots, and convert nearby searches 24/7.',
    sampleBusiness: 'SmileCare Dental Clinic',
    sampleCity: 'Noida',
  },
  {
    name: 'Salons & Spas',
    image: '/bgos/landing/salon.webp',
    badge: '4.9★ Avg Rating',
    desc: 'Publish bridal & weekend grooming offers directly on Google Maps and WhatsApp.',
    sampleBusiness: 'Aura Studio & Salon',
    sampleCity: 'Delhi',
  },
  {
    name: 'Restaurants & Cafes',
    image: '/bgos/landing/cafe.webp',
    badge: '3.2x Direction Clicks',
    desc: 'Showcase chef specials, reply to diner reviews fast, and drive walk-ins with QR standees.',
    sampleBusiness: 'The Roast Cafe & Bakery',
    sampleCity: 'Bengaluru',
  },
  {
    name: 'Tradies & Auto Repair',
    image: '/bgos/landing/plumbing.webp',
    badge: '0 Lost Emergency Calls',
    desc: 'Instant WhatsApp follow-up on missed calls and automated job photo sync for top 3 rank.',
    sampleBusiness: 'ProFix Home & Auto',
    sampleCity: 'Pune',
  },
  {
    name: 'Farmhouses & Real Estate',
    image: '/bgos/landing/property.webp',
    badge: '+64% Direct Leads',
    desc: 'Accept direct bookings on bgos.site/your-brand with zero OTA commission fees.',
    sampleBusiness: 'Delhi Farm Kanvi',
    sampleCity: 'New Delhi',
  },
  {
    name: 'Gyms & Wellness',
    image: '/bgos/landing/fitness.webp',
    badge: '+54% Trial Bookings',
    desc: 'Convert local fitness & yoga searches into booked trial passes and repeat renewals.',
    sampleBusiness: 'Apex Fitness Club',
    sampleCity: 'Hyderabad',
  },
] as const;

const FAQS = [
  {
    q: '1. Is BGOS 100% safe and compliant with Google Business Profile policies?',
    a: 'Yes. BGOS connects strictly via official Google OAuth APIs and follows Google Business Profile guidelines. You keep full ownership of your listing and can pause or adjust any AI agent anytime.',
  },
  {
    q: '2. Can I approve AI review replies and posts before they go live?',
    a: 'Yes. Run Full Autopilot (auto-publishes replies to 4★ and 5★ reviews while routing 1–3★ alerts to WhatsApp) or Approval Mode where drafts wait for your 1-tap review.',
  },
  {
    q: '3. How do Missed-Call Rescue & WhatsApp Campaigns work?',
    a: 'BGOS helps capture missed inquiries via instant WhatsApp booking flows, lets you organize leads & customers into targeted CRM groups, and tracks repeat comeback campaigns in one dashboard.',
  },
  {
    q: '4. How quickly will I see improvements in my Google Maps ranking?',
    a: 'Most storefronts see higher profile engagement and review response consistency within the first 7–14 days, and measurable Top-3 Local Map Pack gains over 3 to 6 weeks.',
  },
  {
    q: '5. Can I manage BGOS from Android, web, and across multiple branches?',
    a: 'Yes. Manage 1 storefront or multi-location teams from the BGOS Android app on Google Play and our unified web studio dashboard using a single login.',
  },
  {
    q: '6. Can I use BGOS as a free Link in Bio / Linktree alternative?',
    a: 'Yes. Every BGOS Free Forever workspace gives you an instant Bio Card and Link Hub at bgos.site/yourname with wallpapers, drag-and-drop unlimited links, App Store and social icons, per-link share actions, and QR export with no card required.',
  },
  {
    q: '7. Can customers pay me via UPI and join VIP updates from my bio link?',
    a: 'Yes. Starter plans (₹499/mo) and above unlock Direct UPI QR & GPay/PhonePe/Paytm buttons with 0% BGOS platform fees plus 1-Tap VIP WhatsApp/email signup that writes straight into your CRM.',
  },
  {
    q: '8. How do I track Instagram, WhatsApp, and Google Maps link clicks separately?',
    a: 'Inside Business Page Studio under QR & Sharing, copy one-click tagged URLs (?src=ig, ?src=wa, ?src=gbp, ?src=youtube) and view daily Views vs. Clicks trends plus per-link CTR %.',
  },
] as const;

function buildDiagnostics(biz: string, city: string, rankText: string, ratingText: string, completeText: string, missedText: string, score: number) {
  return [
    {
      title: 'Review Velocity & Replies',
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
      fixLabel: 'Activate WhatsApp Rescue',
      fixNote: 'Deploys instant booking short link & WhatsApp responder.',
    },
  ];
}

export default function Landing() {
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [showStickyBar, setShowStickyBar] = useState(false);
  const [loadChatEmbed, setLoadChatEmbed] = useState(false);

  // Modals
  const [demoModalOpen, setDemoModalOpen] = useState(false);
  const [qrModalOpen, setQrModalOpen] = useState(false);
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [trialModal, setTrialModal] = useState<{ open: boolean; label: string; biz: string; plan: string }>({
    open: false,
    label: 'Start 7-Day Free Trial',
    biz: '',
    plan: 'growth',
  });
  const [trialEmail, setTrialEmail] = useState('');

  // Growth Audit State
  const [auditBiz, setAuditBiz] = useState<string>(AUDIT_PRESETS[0].biz);
  const [auditCity, setAuditCity] = useState<string>(AUDIT_PRESETS[0].city);
  const [auditRunning, setAuditRunning] = useState(false);
  const [auditState, setAuditState] = useState<{
    biz: string;
    city: string;
    score: number;
    rankText: string;
    ratingText: string;
    completeText: string;
    missedText: string;
  }>({
    biz: AUDIT_PRESETS[0].biz,
    city: AUDIT_PRESETS[0].city,
    score: AUDIT_PRESETS[0].score,
    rankText: AUDIT_PRESETS[0].rankText,
    ratingText: AUDIT_PRESETS[0].ratingText,
    completeText: AUDIT_PRESETS[0].completeText,
    missedText: AUDIT_PRESETS[0].missedText,
  });

  // Agents, Pricing, FAQ State
  const [activeAgent, setActiveAgent] = useState<AgentKey>('reviews');
  const [annualBilling, setAnnualBilling] = useState(false);
  const [openFaqIdx, setOpenFaqIdx] = useState<number | null>(0);

  // Defer sticky scroll listener + idle chat embed initialization
  useEffect(() => {
    const onScroll = () => setShowStickyBar(window.scrollY > 440);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMobileNavOpen(false);
        setDemoModalOpen(false);
        setQrModalOpen(false);
        setTrialModal((prev) => ({ ...prev, open: false }));
      }
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('keydown', onKeyDown);
    onScroll();

    const timer = window.setTimeout(() => setLoadChatEmbed(true), 2200);
    return () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('keydown', onKeyDown);
      window.clearTimeout(timer);
    };
  }, []);

  // Keep landing modals clear of the third-party fixed chat widget
  const anyModalOpen = demoModalOpen || qrModalOpen || trialModal.open;
  useEffect(() => {
    const widget = document.querySelector<HTMLElement>('.fieseros-widget-container');
    const frameModal = document.querySelector<HTMLElement>('.fieseros-iframe-modal');
    if (widget) widget.style.visibility = anyModalOpen ? 'hidden' : '';
    if (frameModal) frameModal.style.visibility = anyModalOpen ? 'hidden' : '';
  }, [anyModalOpen]);

  // Lazy-load qrcode library ONLY when user opens the QR modal
  useEffect(() => {
    if (!qrModalOpen || qrDataUrl) return;
    let active = true;
    import('qrcode')
      .then(({ default: QRCode }) =>
        QRCode.toDataURL(PLAY_STORE_URL, {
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
  }, [qrModalOpen, qrDataUrl]);

  const runAuditSimulation = (rawBiz: string, rawCity: string, preset?: (typeof AUDIT_PRESETS)[number]) => {
    const biz = rawBiz.trim() || 'My Local Business';
    const city = rawCity.trim() || 'India';
    setAuditBiz(biz);
    setAuditCity(city);
    setAuditRunning(true);

    window.setTimeout(() => {
      if (preset) {
        setAuditState({
          biz: preset.biz,
          city: preset.city,
          score: preset.score,
          rankText: preset.rankText,
          ratingText: preset.ratingText,
          completeText: preset.completeText,
          missedText: preset.missedText,
        });
      } else {
        const key = `${biz}${city}`.toLowerCase();
        let hash = 0;
        for (let i = 0; i < key.length; i++) {
          hash = key.charCodeAt(i) + ((hash << 5) - hash);
        }
        const score = 61 + (Math.abs(hash) % 24);
        const rank = 3 + (Math.abs(hash) % 5);
        const reviews = 48 + (Math.abs(hash) % 130);
        const complete = 68 + (Math.abs(hash) % 22);
        const missed = 18 + (Math.abs(hash) % 19);
        setAuditState({
          biz,
          city,
          score,
          rankText: `#${rank} in Local Pack`,
          ratingText: `4.3★ (${reviews} reviews)`,
          completeText: `${complete}% Complete`,
          missedText: `${missed}% Calls Missed`,
        });
      }
      setAuditRunning(false);
    }, 380);
  };

  const openTrial = (label: string, prefillBiz = '', plan = 'growth') => {
    setTrialModal({ open: true, label, biz: prefillBiz, plan });
  };

  const handleTrialSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const params = new URLSearchParams({ auth: 'signup', plan: trialModal.plan });
    if (trialModal.biz.trim()) params.set('business', trialModal.biz.trim());
    if (trialEmail.trim()) params.set('email', trialEmail.trim());
    window.location.href = `/?${params.toString()}`;
  };

  const gaugeOffset = RING_CIRCUMFERENCE - (RING_CIRCUMFERENCE * auditState.score) / 100;
  const gaugeColor = auditState.score >= 75 ? '#00a854' : auditState.score >= 65 ? '#f59e0b' : '#ef4444';
  const diagnostics = buildDiagnostics(
    auditState.biz,
    auditState.city,
    auditState.rankText,
    auditState.ratingText,
    auditState.completeText,
    auditState.missedText,
    auditState.score
  );
  const currentAgent = AGENTS.find((a) => a.key === activeAgent) ?? AGENTS[0];

  const plans = [
    {
      key: 'free',
      name: 'Free',
      tag: '1 Location',
      price: '₹0',
      note: 'Free forever • No card needed',
      features: [
        'Free Bio Card & Link in Bio (bgos.site/yourname)',
        'Unlimited links, wallpapers & per-link ⋮ share QR',
        'Google Maps Growth Audit score',
        '1 hosted intake form • QR review collector link',
      ],
      cta: 'Start Free',
      featured: false,
      onClick: () => openTrial('Free Forever Plan (₹0/mo)', '', 'free'),
    },
    {
      key: 'starter',
      name: 'Starter',
      tag: '1 Location',
      price: annualBilling ? '₹399' : '₹499',
      note: annualBilling ? 'Billed annually (Save ₹1,200/yr)' : 'Billed monthly',
      features: [
        'Direct UPI Pay & QR, 1-Tap VIP alerts & CTR analytics',
        'AI chatbot & shared inbox',
        'Unlimited forms & appointment booking',
        'GBP posts, SEO audit & 3×3 grid',
        '200 AI studio images/mo • 1,000 contacts',
      ],
      cta: 'Start 7-Day Free Trial',
      featured: false,
      onClick: () => openTrial('Starter Plan 7-Day Trial', '', 'starter'),
    },
    {
      key: 'growth',
      name: 'Growth',
      tag: 'Most Popular',
      price: annualBilling ? '₹1,199' : '₹1,499',
      note: annualBilling ? 'Up to 3 Locations • Billed annually (Save ₹3,600/yr)' : 'Up to 3 Locations • Billed monthly',
      features: [
        'Everything in Starter',
        '1-Tap WhatsApp Business reviews & chat',
        '12-Second AI review autopilot & alerts',
        'Weekly auto-published GBP offers',
        '600 AI studio images/mo • 10,000 contacts',
      ],
      cta: 'Start 7-Day Free Trial →',
      featured: true,
      onClick: () => openTrial('Growth Plan 7-Day Trial', '', 'growth'),
    },
    {
      key: 'business',
      name: 'Business',
      tag: 'Multi-Location',
      price: annualBilling ? '₹3,199' : '₹3,999',
      note: annualBilling ? 'Up to 25 Team Seats • Save ₹9,600/yr' : 'Up to 25 Team Seats • Billed monthly',
      features: [
        'Everything in Growth',
        'WhatsApp Repeat & Comeback Campaigns',
        '5×5 Live Geo-Grid & Competitor Spy',
        '2,500 lead credits • 100,000 contacts',
      ],
      cta: 'Start Business Trial',
      featured: false,
      onClick: () => openTrial('Business Plan 7-Day Trial', '', 'business'),
    },
  ];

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
            <a href="#how-it-works">How It Works</a>
            <a href="#audit">
              Live Audit <span className={s.navBadgeFree}>Free</span>
            </a>
            <a href="/link-in-bio">Link in Bio</a>
            <a href="/features">AI Agents</a>
            <a href="/industries">Industries</a>
            <a href="/pricing">Pricing</a>
            <a href="/contact-us">Contact Us</a>
          </nav>

          <div className={s.headerActions}>
            <a href="/?auth=login" className={s.loginBtn}>
              Log In
            </a>
            <button
              type="button"
              className={s.trialBtn}
              onClick={() => openTrial('Start 7-Day Free Trial')}
            >
              <span>Start Free Trial</span>
              <ArrowRight size={15} />
            </button>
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
            <a className={s.mobileNavLink} href="#how-it-works" onClick={() => setMobileNavOpen(false)}>
              <span>How It Works</span>
              <ArrowRight size={15} />
            </a>
            <a className={s.mobileNavLink} href="#audit" onClick={() => setMobileNavOpen(false)}>
              <span>Free Google Score Audit</span>
              <ArrowRight size={15} />
            </a>
            <a className={s.mobileNavLink} href="/link-in-bio" onClick={() => setMobileNavOpen(false)}>
              <span>Free Link in Bio Card</span>
              <ArrowRight size={15} />
            </a>
            <a className={s.mobileNavLink} href="/linktree-alternative" onClick={() => setMobileNavOpen(false)}>
              <span>BGOS vs. Linktree</span>
              <ArrowRight size={15} />
            </a>
            <a className={s.mobileNavLink} href="/features" onClick={() => setMobileNavOpen(false)}>
              <span>5 AI Growth Agents</span>
              <ArrowRight size={15} />
            </a>
            <a className={s.mobileNavLink} href="/industries" onClick={() => setMobileNavOpen(false)}>
              <span>Industries</span>
              <ArrowRight size={15} />
            </a>
            <a className={s.mobileNavLink} href="/pricing" onClick={() => setMobileNavOpen(false)}>
              <span>Pricing Plans</span>
              <ArrowRight size={15} />
            </a>
            <a className={s.mobileNavLink} href="/about" onClick={() => setMobileNavOpen(false)}>
              <span>About Us</span>
              <ArrowRight size={15} />
            </a>
            <a className={s.mobileNavLink} href="/contact-us" onClick={() => setMobileNavOpen(false)}>
              <span>Contact Us</span>
              <ArrowRight size={15} />
            </a>

            <div className={s.mobileDrawerCtaRow}>
              <button
                type="button"
                className={s.mobileDrawerPrimary}
                onClick={() => {
                  setMobileNavOpen(false);
                  openTrial('Start 7-Day Free Trial');
                }}
              >
                <span>Start Free Trial →</span>
              </button>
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
        {/* ── 1. HERO + STOREFRONT PREVIEW + METRICS STRIP ─────────────────── */}
        <section className={s.hero}>
          <div className={s.container}>
            <div className={s.heroInner}>
              <div className={s.heroCopy}>
                <div className={s.badge}>
                  <CheckCircle2 size={14} /> Official Google Business Profile AI Growth OS
                </div>
                <h1 className={s.heroTitle}>
                  Get Found. Win Customers.
                  <span className={s.heroHighlight}>Grow Automatically.</span>
                </h1>
                <p className={s.heroSub}>
                  <strong>Grow Your Local Business.</strong> BGOS connects directly to your Google Business Profile to reply to reviews in 12 seconds, climb into the Top-3 Map Pack, and rescue missed calls on WhatsApp.
                </p>

                <div className={s.heroCtaRow}>
                  <button
                    type="button"
                    className={s.primaryBtn}
                    onClick={() => openTrial('Start 7-Day Free Trial')}
                  >
                    <span>Start Free Trial</span>
                    <ArrowRight size={17} />
                  </button>
                  <button
                    type="button"
                    className={s.demoBtn}
                    onClick={() => setDemoModalOpen(true)}
                  >
                    <Play size={16} fill="#00a854" color="#00a854" />
                    <span>Watch 60s Demo</span>
                  </button>
                </div>

                <div className={s.heroTrust}>
                  <Check size={14} color="#00a854" />
                  <span>No credit card required • 7-day free Pro access</span>
                </div>
              </div>

              {/* Storefront Live Growth Card (Zero overlap with +48 KPI box) */}
              <div className={s.heroVisual}>
                <div className={s.storefrontWrap}>
                  <div className={s.floatPillCalls}>
                    <span className={s.floatPillIcon}>
                      <TrendingUp size={13} />
                    </span>
                    <div>
                      <div className={s.floatPillMain}>+42% Direct Calls</div>
                      <div className={s.floatPillSub}>Last 30 days on Maps</div>
                    </div>
                  </div>

                  <div className={s.floatPillRank}>
                    <span className={s.rankTag}>Top 3</span>
                    <span>Map Pack Rank #1</span>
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
                              <span>SmileCare Dental &amp; Implant</span>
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
                          &ldquo;Best dental clinic in Noida! Painless treatment and very polite doctors...&rdquo;
                        </p>
                      </div>
                    </div>
                  </div>

                  {/* Anchored cleanly BELOW the KPI boxes so +48 New stays 100% readable */}
                  <div className={s.whatsappFloatCard}>
                    <div className={s.whatsappHeader}>
                      <div className={s.whatsappBrand}>
                        <MessageSquare size={15} color="#4ade80" />
                        <div>
                          <div>BGOS WhatsApp AI</div>
                          <div className={s.whatsappStatus}>● Online 24/7</div>
                        </div>
                      </div>
                      <span className={s.whatsappRescuedPill}>Rescued</span>
                    </div>
                    <div className={s.whatsappCallBox}>
                      Missed call from <b>+91 98110-XXXXX</b> at 7:15 PM
                    </div>
                    <div className={s.whatsappSentBox}>
                      ✓ Sent WhatsApp booking link → Slot Booked!
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* 4-Card Social Proof Metrics Bar */}
            <div className={s.metricsBar}>
              <div className={s.metricsGrid}>
                <div className={s.metricCard}>
                  <div className={s.metricIconWrap} style={{ background: '#e6f7ee', color: '#007339' }}>
                    <Building2 size={20} />
                  </div>
                  <div>
                    <div className={s.metricValue}>10,000+</div>
                    <div className={s.metricLabel}>Local Businesses</div>
                  </div>
                </div>

                <div className={s.metricCard}>
                  <div className={s.metricIconWrap} style={{ background: '#fef3c7', color: '#d97706' }}>
                    <Star size={20} fill="#f59e0b" color="#f59e0b" />
                  </div>
                  <div>
                    <div className={s.metricValue}>4.9/5 Rating</div>
                    <div className={s.metricLabel}>2,400+ Reviews</div>
                  </div>
                </div>

                <div className={s.metricCard}>
                  <div className={s.metricIconWrap} style={{ background: '#e6f7ee', color: '#00a854' }}>
                    <Zap size={20} />
                  </div>
                  <div>
                    <div className={s.metricValue} style={{ color: '#008f47' }}>12 sec</div>
                    <div className={s.metricLabel}>Avg. AI Reply Time</div>
                  </div>
                </div>

                <div className={s.metricCard}>
                  <div className={s.metricIconWrap} style={{ background: '#e0f2fe', color: '#0284c7' }}>
                    <MapPin size={20} />
                  </div>
                  <div>
                    <div className={s.metricValue}>3.4x More</div>
                    <div className={s.metricLabel}>Google Map Actions</div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* ── 2. HOW IT WORKS (3-STEP AUTOPILOT FLOW) ───────────────────────── */}
        <section id="how-it-works" className={s.section}>
          <div className={s.container}>
            <div className={s.sectionHeader}>
              <div className={s.badge}>HOW BGOS WORKS</div>
              <h2>Connect Once. Grow on Autopilot.</h2>
              <p>Replace disconnected tools and slow agency spreadsheets with a 3-step autonomous local growth engine.</p>
            </div>

            <div className={s.stepsGrid}>
              <div className={s.stepCard}>
                <div className={s.stepNum}>01</div>
                <h3 className={s.stepTitle}>Connect Google Profile in 30s</h3>
                <p className={s.stepDesc}>
                  1-click official Google OAuth sync pulls your storefront profile, reviews, and neighborhood competition automatically.
                </p>
              </div>
              <div className={s.stepCard}>
                <div className={s.stepNum}>02</div>
                <h3 className={s.stepTitle}>Activate 5 AI Growth Agents</h3>
                <p className={s.stepDesc}>
                  AI replies to reviews in 12s, posts weekly offers, monitors your 3×3 geo-grid, and catches missed inquiries on WhatsApp.
                </p>
              </div>
              <div className={s.stepCard}>
                <div className={s.stepNum}>03</div>
                <h3 className={s.stepTitle}>Dominate Top-3 Map Pack</h3>
                <p className={s.stepDesc}>
                  Turn local searches into phone calls, WhatsApp conversations, and direct bookings on your bgos.site storefront.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* ── 3. LIVE GOOGLE MAPS GROWTH SCORE AUDIT ───────────────────────── */}
        <section id="audit" className={s.sectionAlt}>
          <div className={s.container}>
            <div className={s.sectionHeader}>
              <div className={s.badge}>
                <Search size={13} /> FREE 15-SECOND INSTANT AUDIT
              </div>
              <h2>Check Your Google Maps Growth Score</h2>
              <p>
                Businesses scoring <b>78%+</b> capture 3.4x more calls and direction clicks. Preview what our AI audit finds in seconds.
              </p>
            </div>

            <div className={s.auditCard}>
              <form
                className={s.auditForm}
                onSubmit={(e) => {
                  e.preventDefault();
                  runAuditSimulation(auditBiz, auditCity);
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
                    onChange={(e) => setAuditBiz(e.target.value)}
                    placeholder="e.g. SmileCare Dental"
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
                    onChange={(e) => setAuditCity(e.target.value)}
                    placeholder="e.g. Delhi, Mumbai"
                  />
                </div>
                <button type="submit" className={s.auditBtn} disabled={auditRunning}>
                  <Sparkles size={15} />
                  <span>{auditRunning ? 'Scanning...' : 'Run Free Audit →'}</span>
                </button>
              </form>

              <div className={s.auditPresets}>
                <span className={s.presetLabel}>Sample listings:</span>
                {AUDIT_PRESETS.map((preset) => (
                  <button
                    key={preset.biz}
                    type="button"
                    className={s.presetBtn}
                    onClick={() => runAuditSimulation(preset.biz, preset.city, preset)}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>

              {auditRunning ? (
                <div className={s.auditScanningBox}>
                  <div className={s.auditSpinner} />
                  <div className={s.auditScanningText}>Scanning local Map Pack &amp; review velocity...</div>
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
                        <div className={s.gaugeTitle}>
                          {auditState.biz} • {auditState.city}
                        </div>
                        <div className={s.gaugeRankSub}>Current Estimate: {auditState.rankText}</div>
                        <p className={s.gaugeSub}>
                          Top 3 neighborhood competitors average <b>86/100</b>. Connect your official Google Profile inside BGOS for a live API scan and 1-click fixes.
                        </p>
                      </div>
                    </div>

                    <div className={s.localPackCard}>
                      <div className={s.localPackHeader}>
                        <span>Local Map Pack Preview</span>
                        <span>3-Pack Benchmark</span>
                      </div>
                      <div className={s.localPackRowTop}>
                        <span>#1 Top Local Competitor</span>
                        <span>4.9★ (310+)</span>
                      </div>
                      <div className={s.localPackRowTop}>
                        <span>#2 Neighborhood Runner-Up</span>
                        <span>4.7★ (195+)</span>
                      </div>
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
                          <button
                            type="button"
                            className={s.diagFixBtn}
                            onClick={() => openTrial(`Auto-Fix: ${item.fixLabel}`, auditState.biz)}
                          >
                            Auto-Fix →
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>

                  <div className={s.auditSolutionBar}>
                    <div>
                      <div className={s.auditSolutionTitle}>Run a Real Live Scan with Google OAuth in 30 Seconds</div>
                      <div className={s.auditSolutionSub}>
                        Connect {auditState.biz} to inspect live search impressions, category gaps, and automated review replies.
                      </div>
                    </div>
                    <button
                      type="button"
                      className={s.auditSolutionBtn}
                      onClick={() => openTrial(`Connect Google Profile: ${auditState.biz}`, auditState.biz)}
                    >
                      Connect &amp; Fix Now →
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </section>

        {/* ── 4. 5 AUTONOMOUS AI AGENTS (SINGLE-ROW TABS) ───────────────────── */}
        <section id="features" className={s.section}>
          <div className={s.container}>
            <div className={s.sectionHeader}>
              <div className={s.badge}>FIVE AUTONOMOUS AI AGENTS</div>
              <h2>Five AI Growth Agents. Working 24/7.</h2>
              <p>Everything needed to rank higher on Google Maps, reply to reviews faster, and capture leads automatically.</p>
            </div>

            <div className={s.agentTabsWrap}>
              <div className={s.agentTabs} role="tablist" aria-label="BGOS AI Agents">
                {AGENTS.map((agent) => {
                  const isActive = agent.key === activeAgent;
                  return (
                    <button
                      key={agent.key}
                      type="button"
                      role="tab"
                      aria-selected={isActive}
                      className={`${s.agentTabBtn} ${isActive ? s.agentTabActive : ''}`}
                      onClick={() => setActiveAgent(agent.key)}
                    >
                      {agent.tabLabel}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className={s.agentShowcase}>
              <div>
                <div className={s.agentTag}>{currentAgent.tag}</div>
                <h3 className={s.agentTitle}>{currentAgent.headline}</h3>
                <p className={s.agentDesc}>{currentAgent.subcopy}</p>
                <ul className={s.agentChecklist}>
                  {currentAgent.checklist.map((item) => (
                    <li key={item.bold}>
                      <CheckCircle2 size={16} />
                      <span>
                        <b>{item.bold}</b> {item.text}
                      </span>
                    </li>
                  ))}
                </ul>
                <button
                  type="button"
                  className={s.primaryBtn}
                  onClick={() => openTrial(`Try ${currentAgent.tabLabel}`)}
                >
                  <span>Activate {currentAgent.tabLabel}</span>
                  <ArrowRight size={16} />
                </button>
              </div>

              {/* Dynamic Right Preview Panel */}
              <div className={s.agentRightCard}>
                {activeAgent === 'reviews' && (
                  <>
                    <div className={s.agentMockHeader}>
                      <span>Google Review Auto-Responder</span>
                      <span className={s.agentStatusPill}>100% Reply Rate</span>
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                      <div style={{ padding: 14, borderRadius: 14, background: '#f8fafc', border: '1px solid #e2e8f0' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, fontWeight: 700 }}>
                          <span>Rahul Sharma • ★★★★★</span>
                          <span style={{ color: '#64748b' }}>2 mins ago</span>
                        </div>
                        <p style={{ fontSize: 12.5, color: '#475569', marginTop: 6 }}>
                          &ldquo;Best dental clinic in Noida! Painless root canal and very polite doctors.&rdquo;
                        </p>
                      </div>
                      <div style={{ padding: 14, borderRadius: 14, background: '#e6f7ee', border: '1px solid #bbf0d0', marginLeft: 14 }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, fontWeight: 800, color: '#007339' }}>
                          <span>BGOS AI Replied (12s)</span>
                          <span>Published ✓</span>
                        </div>
                        <p style={{ fontSize: 12.5, color: '#1a2b3c', marginTop: 6 }}>
                          &ldquo;Thank you, Rahul! We&apos;re glad your root canal treatment at our Noida clinic felt comfortable and smooth.&rdquo;
                        </p>
                      </div>
                    </div>
                  </>
                )}

                {activeAgent === 'geogrid' && (
                  <>
                    <div className={s.agentMockHeader}>
                      <span>Live 3×3 Local Map Geo-Grid</span>
                      <span className={s.agentStatusPill}>88% Top-3 Share</span>
                    </div>
                    <div className={s.geoGridBox}>
                      <div className={s.geoCell}>#1</div>
                      <div className={s.geoCell}>#1</div>
                      <div className={s.geoCellMid}>#2</div>
                      <div className={s.geoCell}>#1</div>
                      <div className={s.geoCellCenter}>★ #1</div>
                      <div className={s.geoCellMid}>#2</div>
                      <div className={s.geoCellMid}>#3</div>
                      <div className={s.geoCell}>#1</div>
                      <div className={s.geoCellMid}>#2</div>
                    </div>
                    <div style={{ padding: 12, borderRadius: 12, background: '#f8fafc', border: '1px solid #e2e8f0', display: 'flex', justifyContent: 'space-between', fontSize: 12.5 }}>
                      <span>
                        <b>Keyword:</b> &ldquo;dental clinic near me&rdquo;
                      </span>
                      <span style={{ color: '#008f47', fontWeight: 800 }}>↑ +5 Spots</span>
                    </div>
                  </>
                )}

                {activeAgent === 'offers' && (
                  <>
                    <div className={s.agentMockHeader}>
                      <span>Scheduled Google Maps Offer</span>
                      <span className={s.agentStatusPill}>Auto-Posted</span>
                    </div>
                    <div className={s.offerBanner}>
                      <div className={s.gbpAwning} style={{ height: 14 }} />
                      <div style={{ padding: 16, background: '#f0fdf4' }}>
                        <span style={{ display: 'inline-block', fontSize: 10.5, fontWeight: 800, textTransform: 'uppercase', background: '#00a854', color: '#fff', padding: '3px 8px', borderRadius: 6 }}>
                          Limited Weekend Offer
                        </span>
                        <h4 style={{ fontSize: 15.5, fontWeight: 800, color: '#1a2b3c', marginTop: 8 }}>
                          Complimentary Checkup + 20% Off Cleaning
                        </h4>
                        <p style={{ fontSize: 12.5, color: '#475569', marginTop: 6 }}>
                          Auto-published to Google Business Profile &amp; your bgos.site link.
                        </p>
                        <div style={{ display: 'flex', justifyContent: 'space-between', paddingTop: 10, marginTop: 12, borderTop: '1px solid #dcfce7', fontSize: 12 }}>
                          <span style={{ color: '#64748b', fontWeight: 600 }}>1,640 Views • 34 Calls</span>
                          <span style={{ color: '#008f47', fontWeight: 800 }}>Book Online →</span>
                        </div>
                      </div>
                    </div>
                  </>
                )}

                {activeAgent === 'whatsapp' && (
                  <>
                    <div className={s.agentMockHeader}>
                      <span>WhatsApp Missed-Call Rescue</span>
                      <span style={{ fontSize: 11, fontWeight: 800, padding: '3px 9px', borderRadius: 999, background: '#fee2e2', color: '#be123c' }}>
                        Missed • 6:45 PM
                      </span>
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                      <div className={s.waBubbleOut}>
                        <div style={{ fontSize: 10.5, opacity: 0.85, fontWeight: 700, marginBottom: 3 }}>BGOS Auto-Reply (5s)</div>
                        &ldquo;Hi! Sorry we missed your call at SmileCare Dental. Reply 1 to book an appointment slot.&rdquo;
                      </div>
                      <div className={s.waBubbleIn}>
                        <div style={{ fontSize: 10.5, color: '#64748b', fontWeight: 700, marginBottom: 3 }}>Caller • 6:46 PM</div>
                        &ldquo;1 — Looking for a slot tomorrow at 11 AM.&rdquo;
                      </div>
                      <div className={s.waConfirmBox}>✓ Appointment Confirmed &amp; Logged to CRM</div>
                    </div>
                  </>
                )}

                {activeAgent === 'competitors' && (
                  <>
                    <div className={s.agentMockHeader}>
                      <span>Local Competitor Leaderboard</span>
                      <span className={s.agentStatusPill}>You: #1</span>
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                      <div className={s.compRowYou}>
                        <div>
                          <div style={{ fontWeight: 800 }}>#1 SmileCare Dental (You)</div>
                          <div style={{ fontSize: 11.5, color: '#007339', fontWeight: 600 }}>4.9★ • 318 reviews • 100% replied</div>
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
                          <div style={{ fontWeight: 700 }}>#3 Apex Dental Studio</div>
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
                      <span>bgos.site/fest-club (Bio Card)</span>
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
                      <div
                        style={{
                          width: 42,
                          height: 42,
                          borderRadius: 999,
                          background: '#5b21b6',
                          color: '#fff',
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          fontWeight: 800,
                          fontSize: 15,
                        }}
                      >
                        FC
                      </div>
                      <div style={{ fontSize: 14, fontWeight: 800, color: '#1a2b3c', marginTop: 6 }}>
                        Fest Club
                      </div>
                      <div style={{ fontSize: 11.5, color: '#64748b', marginBottom: 10 }}>
                        Be first. Be special. • Instagram / Threads
                      </div>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 7, textAlign: 'left' }}>
                        {[
                          'Fest Club on App Store',
                          'Pay Direct via UPI QR (0% Fee)',
                          '1-Tap VIP WhatsApp Updates',
                        ].map((row) => (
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
              </div>
            </div>

            {/* ── Link-in-Bio & Linktree Alternative SEO Spotlight ─────────── */}
            <div
              id="link-in-bio"
              style={{
                marginTop: 44,
                borderRadius: 24,
                border: '1px solid #cbd5e1',
                background: 'linear-gradient(135deg, #f8fafc 0%, #f0fdf4 100%)',
                padding: '28px 24px',
              }}
            >
              <div
                style={{
                  display: 'flex',
                  flexWrap: 'wrap',
                  alignItems: 'flex-end',
                  justifyContent: 'space-between',
                  gap: 16,
                  marginBottom: 20,
                }}
              >
                <div style={{ maxWidth: 660 }}>
                  <div className={s.badge}>FREE LINK IN BIO • LINKTREE ALTERNATIVE</div>
                  <h3 className={s.agentTitle} style={{ marginBottom: 6 }}>
                    One Free Bio Link at bgos.site/yourname — Built for Conversion
                  </h3>
                  <p style={{ fontSize: 14, color: '#475569', lineHeight: 1.55 }}>
                    Launch a centered Bio Card with wallpapers, drag-and-drop links, App Store &amp; social icons, direct UPI QR pay, and 1-Tap VIP capture in minutes.
                  </p>
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
                  <a href="/link-in-bio" className={s.demoBtn}>
                    <Link2 size={15} color="#00a854" />
                    <span>Explore Link in Bio</span>
                  </a>
                  <a href="/linktree-alternative" className={s.primaryBtn}>
                    <span>BGOS vs. Linktree</span>
                    <ArrowRight size={15} />
                  </a>
                </div>
              </div>

              <div className={s.metricsGrid}>
                <div className={s.metricCard}>
                  <div className={s.metricIconWrap} style={{ background: '#f3e8ff', color: '#6b21a8' }}>
                    <Link2 size={18} />
                  </div>
                  <div>
                    <div style={{ fontSize: 14, fontWeight: 800, color: '#1a2b3c' }}>Bio Card &amp; Wallpapers</div>
                    <div className={s.metricLabel}>Drag-drop links &amp; per-link ⋮ share</div>
                  </div>
                </div>

                <div className={s.metricCard}>
                  <div className={s.metricIconWrap} style={{ background: '#e6f7ee', color: '#007339' }}>
                    <CreditCard size={18} />
                  </div>
                  <div>
                    <div style={{ fontSize: 14, fontWeight: 800, color: '#1a2b3c' }}>0% Fee UPI QR Pay</div>
                    <div className={s.metricLabel}>GPay, PhonePe &amp; Paytm in 1 tap</div>
                  </div>
                </div>

                <div className={s.metricCard}>
                  <div className={s.metricIconWrap} style={{ background: '#e0f2fe', color: '#0369a1' }}>
                    <Share2 size={18} />
                  </div>
                  <div>
                    <div style={{ fontSize: 14, fontWeight: 800, color: '#1a2b3c' }}>1-Tap VIP Alerts</div>
                    <div className={s.metricLabel}>WhatsApp/email signup to CRM</div>
                  </div>
                </div>

                <div className={s.metricCard}>
                  <div className={s.metricIconWrap} style={{ background: '#fef3c7', color: '#b45309' }}>
                    <BarChart3 size={18} />
                  </div>
                  <div>
                    <div style={{ fontSize: 14, fontWeight: 800, color: '#1a2b3c' }}>Views, CTR &amp; ?src=</div>
                    <div className={s.metricLabel}>Track IG, WhatsApp &amp; Maps clicks</div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* ── 5. LOCAL PROOF INDUSTRIES & CHAOS VS AUTOPILOT ────────────────── */}
        <section id="industries" className={s.sectionAlt}>
          <div className={s.container}>
            <div className={s.sectionHeader}>
              <div className={s.badge}>BUILT FOR LOCAL STOREFRONTS</div>
              <h2>Tailored AI Playbooks for Your Industry</h2>
              <p>Click any industry below to preview a sample Google Maps Growth Score audit for your trade.</p>
            </div>

            <div className={s.industryGrid}>
              {INDUSTRIES.map((ind) => (
                <button
                  key={ind.name}
                  type="button"
                  className={s.industryCard}
                  onClick={() => {
                    runAuditSimulation(ind.sampleBusiness, ind.sampleCity);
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
                    <span className={s.industryActionHint}>Preview Google Audit →</span>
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
                    <span>Paying ₹20,000+/mo to agencies for slow, generic monthly posts.</span>
                  </li>
                  <li>
                    <X size={16} color="#e11d48" style={{ flexShrink: 0, marginTop: 2 }} />
                    <span>Missed evening calls go directly to higher-ranking nearby rivals.</span>
                  </li>
                  <li>
                    <X size={16} color="#e11d48" style={{ flexShrink: 0, marginTop: 2 }} />
                    <span>Juggling disconnected apps for rank checks, WhatsApp blasts, and forms.</span>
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
                      <b>Starts Free (₹0/mo)</b> — full autopilot engine at 1/10th agency cost.
                    </span>
                  </li>
                  <li>
                    <Check size={16} color="#00a854" style={{ flexShrink: 0, marginTop: 2 }} />
                    <span>
                      <b>WhatsApp Rescue &amp; CRM Groups</b> capture and re-engage customers fast.
                    </span>
                  </li>
                  <li>
                    <Check size={16} color="#00a854" style={{ flexShrink: 0, marginTop: 2 }} />
                    <span>
                      <b>5 AI Agents + bgos.site</b> unified in one web &amp; mobile workspace.
                    </span>
                  </li>
                </ul>
              </div>
            </div>
          </div>
        </section>

        {/* ── 6. PRICING SECTION (MONTHLY / ANNUAL TOGGLE) ──────────────────── */}
        <section id="pricing" className={s.section}>
          <div className={s.container}>
            <div className={s.sectionHeader}>
              <div className={s.badge}>TRANSPARENT INR PRICING</div>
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
                    <span className={s.saveBadge}>Save 20%</span>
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

                  <button
                    type="button"
                    className={plan.featured ? s.planBtnPrimary : s.planBtnSecondary}
                    onClick={plan.onClick}
                  >
                    {plan.cta}
                  </button>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* ── 7. FAQ ACCORDION ──────────────────────────────────────────────── */}
        <section id="faq" className={s.sectionAlt}>
          <div className={s.container}>
            <div className={s.sectionHeader}>
              <div className={s.badge}>COMMON QUESTIONS</div>
              <h2>Frequently Asked Questions</h2>
              <p>Everything you need to know about connecting Google Business Profile and automating growth.</p>
            </div>

            <div className={s.faqList}>
              {FAQS.map((item, idx) => {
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

        {/* ── 8. UNIFIED NAVY BOTTOM CONVERSION BANNER ──────────────────────── */}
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
                <button
                  type="button"
                  className={s.ctaTrialBtn}
                  onClick={() => openTrial('Start 7-Day Free Trial')}
                >
                  Start Free Trial →
                </button>
                <a
                  href={PLAY_STORE_URL}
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
              <p>
                <b>BGOS (Business Growth OS)</b> is the autonomous AI growth platform built for local storefronts to rank higher on Google Maps, automate 5-star reviews, and convert inquiries 24/7.
              </p>
            </div>

            <div>
              <div className={s.footerColTitle}>Product</div>
              <div className={s.footerLinks}>
                <a href="#how-it-works">How It Works</a>
                <a href="#audit">Live Growth Audit</a>
                <a href="/link-in-bio">Free Link in Bio</a>
                <a href="/linktree-alternative">BGOS vs. Linktree</a>
                <a href="/features">5 AI Agents</a>
                <a href="/pricing">Pricing</a>
                <button type="button" className={s.footerLinkBtn} onClick={() => setQrModalOpen(true)}>
                  Scan Android App QR
                </button>
              </div>
            </div>

            <div>
              <div className={s.footerColTitle}>Solutions</div>
              <div className={s.footerLinks}>
                <a href="/industries">Dental &amp; Clinics</a>
                <a href="/industries">Salons &amp; Spas</a>
                <a href="/industries">Restaurants &amp; Cafes</a>
                <a href="/industries">Auto, Home &amp; Gyms</a>
              </div>
            </div>

            <div>
              <div className={s.footerColTitle}>Company &amp; Legal</div>
              <div className={s.footerLinks}>
                <a href="/about">About Us</a>
                <a href="/contact-us">Contact Us</a>
                <a href="#faq">FAQ</a>
                <button type="button" className={s.footerLinkBtn} onClick={() => setDemoModalOpen(true)}>
                  Watch 60s Demo
                </button>
                <a href="/privacy-policy">Privacy Policy</a>
                <a href="/terms-of-service">Terms of Service</a>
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
      {showStickyBar && (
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
          <button
            type="button"
            className={s.trialBtn}
            style={{ padding: '8px 13px', fontSize: 12 }}
            onClick={() => openTrial('Mobile Sticky Trial')}
          >
            Start Free →
          </button>
        </div>
      )}

      {/* ── TRIAL / ONBOARDING MODAL ────────────────────────────────────────── */}
      {trialModal.open && (
        <div
          className={s.modalBackdrop}
          role="dialog"
          aria-modal="true"
          aria-labelledby="trial-modal-title"
          onClick={() => setTrialModal((prev) => ({ ...prev, open: false }))}
        >
          <div className={s.modalCard} onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              className={s.modalClose}
              aria-label="Close modal"
              onClick={() => setTrialModal((prev) => ({ ...prev, open: false }))}
            >
              <X size={16} />
            </button>

            <div className={s.modalHead}>
              <img src="/bgos/icon-squircle.png?v=20261202" alt="BGOS" width={46} height={46} style={{ borderRadius: 11 }} />
              <div>
                <span className={s.badge} style={{ marginBottom: 4 }}>
                  {trialModal.label}
                </span>
                <h3 id="trial-modal-title" className={s.modalTitle}>
                  Grow Your Local Business.
                </h3>
              </div>
            </div>

            <p className={s.modalSub}>
              Connect your storefront to sync your Google Business Profile and activate your 7-day free trial.
            </p>

            <form onSubmit={handleTrialSubmit}>
              <div className={s.formField}>
                <label htmlFor="modalBizInput" className={s.formLabel}>
                  Business Name
                </label>
                <input
                  id="modalBizInput"
                  type="text"
                  required
                  className={s.formInput}
                  value={trialModal.biz}
                  onChange={(e) => setTrialModal((prev) => ({ ...prev, biz: e.target.value }))}
                  placeholder="e.g. SmileCare Dental Clinic"
                />
              </div>
              <div className={s.formField}>
                <label htmlFor="modalEmailInput" className={s.formLabel}>
                  Business Email (for Google OAuth &amp; Workspace)
                </label>
                <input
                  id="modalEmailInput"
                  type="email"
                  className={s.formInput}
                  value={trialEmail}
                  onChange={(e) => setTrialEmail(e.target.value)}
                  placeholder="owner@business.com"
                />
              </div>

              <button type="submit" className={s.primaryBtn} style={{ width: '100%', marginTop: 6 }}>
                <span>Continue to Google Business Setup</span>
                <ArrowRight size={16} />
              </button>
            </form>

            <div style={{ textAlign: 'center', marginTop: 14, fontSize: 12.5, color: '#64748b' }}>
              Already have a workspace?{' '}
              <a href="/?auth=login" style={{ fontWeight: 800, color: '#008f47' }}>
                Log in here
              </a>
            </div>
          </div>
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
                <div className={s.demoStepTitle}>5 AI Agents Activate</div>
                <p className={s.demoStepDesc}>Replies to reviews in 12s, publishes weekly offers, and runs WhatsApp rescue.</p>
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
              <button
                type="button"
                className={s.trialBtn}
                onClick={() => {
                  setDemoModalOpen(false);
                  openTrial('60s Demo Free Trial');
                }}
              >
                <span>Start Free Trial Now →</span>
              </button>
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
              Point your phone camera at the QR code to get BGOS on Google Play.
            </p>
            <div className={s.qrModalFrame}>
              {qrDataUrl ? (
                <img src={qrDataUrl} alt="QR code for BGOS on Google Play" width={160} height={160} />
              ) : (
                <QrCode size={110} color="#1a2b3c" />
              )}
            </div>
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
