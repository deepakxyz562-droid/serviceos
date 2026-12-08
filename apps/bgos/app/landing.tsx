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
import {
  BGOS_PLAY_STORE_URL,
  BGOS_REGION_STORAGE_KEY,
  buildBgosPlayStoreTrialUrl,
  detectClientBgosLandingRegion,
  getBgosLandingCopy,
  getBgosLandingPlans,
  type BgosAgentKey,
  type BgosAuditPreset,
  type BgosLandingRegion,
} from '@/lib/bgos-landing-locale';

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

export default function Landing({
  initialRegion = 'india',
  hasExplicitRegion = false,
}: {
  initialRegion?: BgosLandingRegion;
  hasExplicitRegion?: boolean;
}) {
  const [region, setRegion] = useState<BgosLandingRegion>(initialRegion);
  const copy = getBgosLandingCopy(region);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [showStickyBar, setShowStickyBar] = useState(false);
  const [loadChatEmbed, setLoadChatEmbed] = useState(false);

  // Modals
  const [demoModalOpen, setDemoModalOpen] = useState(false);
  const [qrModalOpen, setQrModalOpen] = useState(false);
  const [qrDataUrl, setQrDataUrl] = useState('');

  // Growth Audit State
  const initialPreset = copy.auditPresets[0];
  const [auditDirty, setAuditDirty] = useState(false);
  const [auditBiz, setAuditBiz] = useState<string>(initialPreset.biz);
  const [auditCity, setAuditCity] = useState<string>(initialPreset.city);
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
    biz: initialPreset.biz,
    city: initialPreset.city,
    score: initialPreset.score,
    rankText: initialPreset.rankText,
    ratingText: initialPreset.ratingText,
    completeText: initialPreset.completeText,
    missedText: initialPreset.missedText,
  });

  // Agents, Pricing, FAQ State
  const [activeAgent, setActiveAgent] = useState<BgosAgentKey>('reviews');
  const [annualBilling, setAnnualBilling] = useState(false);
  const [openFaqIdx, setOpenFaqIdx] = useState<number | null>(0);

  const selectRegion = (nextRegion: BgosLandingRegion, persist = true) => {
    setRegion(nextRegion);
    if (persist) {
      try {
        window.localStorage.setItem(BGOS_REGION_STORAGE_KEY, nextRegion);
      } catch {
        // Ignore storage errors
      }
    }
    if (!auditDirty) {
      const nextPreset = getBgosLandingCopy(nextRegion).auditPresets[0];
      setAuditBiz(nextPreset.biz);
      setAuditCity(nextPreset.city);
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

  // Refine region on client from saved preference, timezone, or GeoIP endpoint when not explicitly forced
  useEffect(() => {
    if (hasExplicitRegion) return;
    let active = true;

    try {
      const saved = window.localStorage.getItem(BGOS_REGION_STORAGE_KEY);
      if (saved === 'india' || saved === 'international') {
        selectRegion(saved, false);
        return;
      }
    } catch {
      // Ignore storage errors
    }

    const tzHint = detectClientBgosLandingRegion();
    if (tzHint && tzHint !== initialRegion) {
      selectRegion(tzHint, false);
      return;
    }

    fetch('/api/bgos/launch-offer', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!active || !data?.region) return;
        const apiRegion: BgosLandingRegion =
          data.region === 'international' ? 'international' : 'india';
        if (apiRegion !== initialRegion) {
          selectRegion(apiRegion, false);
        }
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, [hasExplicitRegion]);

  // Defer sticky scroll listener + idle chat embed initialization
  useEffect(() => {
    const onScroll = () => setShowStickyBar(window.scrollY > 440);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMobileNavOpen(false);
        setDemoModalOpen(false);
        setQrModalOpen(false);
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
  const anyModalOpen = demoModalOpen || qrModalOpen;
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

  const runAuditSimulation = (rawBiz: string, rawCity: string, preset?: BgosAuditPreset) => {
    setAuditDirty(true);
    const biz = rawBiz.trim() || 'My Local Business';
    const city = rawCity.trim() || copy.auditDefaultCity;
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

  const trialHref = (plan = 'growth', source = 'landing_cta') =>
    buildBgosPlayStoreTrialUrl({ plan, source, region });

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
  const currentAgent = copy.agents.find((a) => a.key === activeAgent) ?? copy.agents[0];
  const plans = getBgosLandingPlans(region, annualBilling);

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
                  <strong>Grow Your Local Business.</strong> {copy.heroSub}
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
                    <span>Watch 60s Demo</span>
                  </button>
                </div>

                <div className={s.heroTrust}>
                  <Check size={14} color="#00a854" />
                  <span>No credit card required • 7-day free Pro access on Google Play</span>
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

                  {/* Anchored cleanly BELOW the KPI boxes so +48 New stays 100% readable */}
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
                  {copy.howItWorksStep2Desc}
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
                  <span>{auditRunning ? 'Scanning...' : 'Run Free Audit →'}</span>
                </button>
              </form>

              <div className={s.auditPresets}>
                <span className={s.presetLabel}>Sample listings:</span>
                {copy.auditPresets.map((preset) => (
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
                      <div className={s.auditSolutionTitle}>Run a Real Live Scan with Google OAuth in 30 Seconds</div>
                      <div className={s.auditSolutionSub}>
                        Connect {auditState.biz} to inspect live search impressions, category gaps, and automated review replies.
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
                {copy.agents.map((agent) => {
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
                <a
                  href={trialHref('growth', `agent_${currentAgent.key}`)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={s.primaryBtn}
                  style={{ textDecoration: 'none' }}
                >
                  <span>Activate {currentAgent.tabLabel}</span>
                  <ArrowRight size={16} />
                </a>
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
                      <span>Local Competitor Leaderboard</span>
                      <span className={s.agentStatusPill}>You: #1</span>
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                      <div className={s.compRowYou}>
                        <div>
                          <div style={{ fontWeight: 800 }}>#1 {copy.heroStorefront.name.split(' & ')[0]} (You)</div>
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
                    {copy.linkInBioSectionDesc}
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
                    <div style={{ fontSize: 14, fontWeight: 800, color: '#1a2b3c' }}>{copy.linkInBioPaymentTitle}</div>
                    <div className={s.metricLabel}>{copy.linkInBioPaymentSub}</div>
                  </div>
                </div>

                <div className={s.metricCard}>
                  <div className={s.metricIconWrap} style={{ background: '#e0f2fe', color: '#0369a1' }}>
                    <Share2 size={18} />
                  </div>
                  <div>
                    <div style={{ fontSize: 14, fontWeight: 800, color: '#1a2b3c' }}>1-Tap VIP Alerts</div>
                    <div className={s.metricLabel}>{copy.linkInBioVipSub}</div>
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
              {copy.industries.map((ind) => (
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
                    <span>{copy.compareAgencyCost}</span>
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
                      <b>5 AI Agents + bgos.site</b> unified in one web &amp; mobile workspace.
                    </span>
                  </li>
                </ul>
              </div>
            </div>
          </div>
        </section>

        {/* ── 6. PRICING SECTION (MONTHLY / ANNUAL + REGION TOGGLE) ─────────── */}
        <section id="pricing" className={s.section}>
          <div className={s.container}>
            <div className={s.sectionHeader}>
              <div className={s.badge}>{copy.pricingBadge}</div>
              <h2>Start Free. Upgrade As You Grow.</h2>
              <p>No credit card required to start. Switch plans or cancel anytime in 1 click.</p>

              <div
                className={s.billingToggleWrap}
                style={{ flexWrap: 'wrap', gap: 12 }}
              >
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

                <div className={s.billingToggle} role="group" aria-label="Pricing region and currency">
                  <button
                    type="button"
                    className={region === 'india' ? s.billingBtnActive : s.billingBtn}
                    onClick={() => selectRegion('india', true)}
                  >
                    🇮🇳 India (₹)
                  </button>
                  <button
                    type="button"
                    className={region === 'international' ? s.billingBtnActive : s.billingBtn}
                    onClick={() => selectRegion('international', true)}
                  >
                    🌐 Global ($)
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

        {/* ── 7. FAQ ACCORDION ──────────────────────────────────────────────── */}
        <section id="faq" className={s.sectionAlt}>
          <div className={s.container}>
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
                <a
                  href={trialHref('growth', 'bottom_banner')}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={s.ctaTrialBtn}
                  style={{ textDecoration: 'none' }}
                >
                  Start Free Trial →
                </a>
                <a
                  href={trialHref('growth', 'bottom_play_badge')}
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
                {copy.footerTagline}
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
