'use client';

import React, { useState } from 'react';
import { ArrowRight, Menu, QrCode, X } from 'lucide-react';

export function BgosSiteLogo({ height = 50 }: { height?: number }) {
  const [imgError, setImgError] = useState(false);
  const width = Math.round((height * 1020) / 454);

  if (imgError) {
    return (
      <span className="inline-flex items-center gap-2 text-xl font-black tracking-tight text-[#1a2b3c]">
        <img
          src="/bgos/icon-squircle.png?v=20261202"
          alt=""
          width={36}
          height={36}
          className="h-9 w-9 rounded-lg object-contain"
        />
        <span>BGOS</span>
      </span>
    );
  }

  return (
    <img
      src="/bgos/brand-lockup-header.png?v=20261202"
      alt="BGOS — Grow your local business"
      width={width}
      height={height}
      onError={() => setImgError(true)}
      style={{ height, width: 'auto', objectFit: 'contain', display: 'block' }}
    />
  );
}

interface BgosSiteHeaderProps {
  activePath?: string;
  isLanding?: boolean;
  trialHref?: string;
  onOpenQrModal?: () => void;
  onMobileOpenChange?: (open: boolean) => void;
}

export function BgosSiteHeader({
  activePath = '/',
  isLanding = false,
  trialHref = '/app?product=bgos&auth=register&utm_source=bgos_header',
  onOpenQrModal,
  onMobileOpenChange,
}: BgosSiteHeaderProps) {
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const setDrawerOpen = (next: boolean) => {
    setMobileNavOpen(next);
    onMobileOpenChange?.(next);
  };

  const auditHref = isLanding ? '#audit' : '/tools/gbp-audit';
  const pricingHref = isLanding ? '#pricing' : '/pricing';

  const navItems: Array<{ href: string; label: string; badge?: string; matchPrefix?: string }> = [
    { href: auditHref, label: 'Live Audit', badge: 'Free', matchPrefix: '/tools/gbp-audit' },
    { href: '/tools', label: 'Free Tools', matchPrefix: '/tools' },
    { href: '/industries', label: 'Industries', matchPrefix: '/industries' },
    { href: '/templates', label: 'Templates', matchPrefix: '/templates' },
    { href: '/agencies', label: 'Agencies', matchPrefix: '/agencies' },
    { href: '/ai-assistants', label: 'MCP', matchPrefix: '/ai-assistants' },
    { href: '/blog', label: 'Resources', matchPrefix: '/blog' },
    { href: pricingHref, label: 'Pricing', matchPrefix: '/pricing' },
  ];

  const isItemActive = (item: (typeof navItems)[number]) => {
    if (isLanding) return false;
    if (item.matchPrefix === '/tools' && activePath.startsWith('/tools/gbp-audit')) return false;
    if (item.matchPrefix && activePath.startsWith(item.matchPrefix)) return true;
    return activePath === item.href;
  };

  return (
    <>
      <div className="sticky top-0 z-50 border-b border-slate-200 bg-white/95 shadow-2xs backdrop-blur-md print:hidden">
        <div
          className="h-1 w-full border-b border-slate-900/10"
          style={{
            background: 'repeating-linear-gradient(90deg, #00a854 0 24px, #e6f7ee 24px 48px)',
          }}
          aria-hidden="true"
        />
        <header className="mx-auto flex h-[74px] max-w-[1240px] items-center justify-between gap-3 px-4 sm:px-6">
          <a href="/" aria-label="BGOS Home" className="inline-flex shrink-0 items-center py-1 no-underline">
            <BgosSiteLogo height={50} />
          </a>

          <nav aria-label="Main Navigation" className="hidden items-center gap-1 lg:flex">
            {navItems.map((item) => {
              const active = isItemActive(item);
              const isHashAnchor = item.href.startsWith('#');
              return (
                <a
                  key={item.label}
                  href={item.href}
                  onClick={
                    isHashAnchor
                      ? (e) => {
                          const target = document.getElementById(item.href.slice(1));
                          if (target) {
                            e.preventDefault();
                            target.scrollIntoView({ behavior: 'smooth', block: 'start' });
                            window.history.replaceState(null, '', item.href);
                          }
                        }
                      : undefined
                  }
                  className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-xl px-2.5 py-2 text-[13.5px] font-semibold transition-colors ${
                    active
                      ? 'bg-emerald-50 text-[#007339]'
                      : 'text-slate-700 hover:bg-slate-100 hover:text-[#00a854]'
                  }`}
                >
                  <span>{item.label}</span>
                  {item.badge ? (
                    <span className="rounded-full border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wide text-[#007339]">
                      {item.badge}
                    </span>
                  ) : null}
                </a>
              );
            })}
          </nav>

          <div className="flex shrink-0 items-center gap-2.5">
            <a
              href="/app?product=bgos&auth=login"
              className="hidden rounded-xl px-3.5 py-2 text-[13.5px] font-bold text-[#1a2b3c] hover:bg-slate-100 sm:inline-flex"
            >
              Log In
            </a>
            <a
              href={trialHref}
              target={trialHref.startsWith('http') ? '_blank' : undefined}
              rel={trialHref.startsWith('http') ? 'noopener noreferrer' : undefined}
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full bg-[#00a854] px-4 py-2 text-[13.5px] font-bold text-white shadow-sm transition-colors hover:bg-[#008e47]"
            >
              <span>Start Free Trial</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </a>
            <button
              type="button"
              className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 lg:hidden"
              aria-expanded={mobileNavOpen}
              aria-label={mobileNavOpen ? 'Close mobile navigation' : 'Open mobile navigation'}
              onClick={() => setDrawerOpen(!mobileNavOpen)}
            >
              {mobileNavOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
          </div>
        </header>
      </div>

      {mobileNavOpen && (
        <>
          <div
            className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-xs lg:hidden"
            aria-hidden="true"
            onClick={() => setDrawerOpen(false)}
          />
          <nav
            className="fixed inset-x-3 top-20 z-50 max-h-[82vh] overflow-y-auto rounded-2xl border border-slate-200 bg-white p-4 shadow-xl lg:hidden"
            aria-label="Mobile Navigation"
          >
            <div className="space-y-1">
              {[
                { href: auditHref, label: 'Free Google Score Audit' },
                { href: '/tools', label: 'BGOS Growth Hub (17 Free Tools)' },
                { href: '/industries', label: '30+ Industry Marketing Playbooks' },
                { href: '/templates', label: 'Copy-Paste Marketing Templates' },
                { href: '/local-seo', label: 'India · Australia · USA Local SEO' },
                { href: '/agencies', label: 'For Agencies & Freelancers' },
                { href: '/affiliate', label: '30% Affiliate Program' },
                { href: '/link-in-bio', label: 'Free Link in Bio Card' },
                { href: '/ai-assistants', label: 'BGOS MCP & AI Assistants' },
                { href: '/blog', label: 'Local SEO Blog & Research' },
                { href: pricingHref, label: 'Pricing Plans' },
                { href: '/contact-us', label: 'Contact Us' },
              ].map((link) => (
                <a
                  key={link.href}
                  href={link.href}
                  onClick={() => setDrawerOpen(false)}
                  className="flex items-center justify-between rounded-xl px-3.5 py-2.5 text-sm font-semibold text-slate-800 hover:bg-emerald-50 hover:text-emerald-800"
                >
                  <span>{link.label}</span>
                  <ArrowRight className="h-4 w-4 text-slate-400" />
                </a>
              ))}
            </div>

            <div className="mt-4 space-y-2 border-t border-slate-100 pt-4">
              <a
                href={trialHref}
                target={trialHref.startsWith('http') ? '_blank' : undefined}
                rel={trialHref.startsWith('http') ? 'noopener noreferrer' : undefined}
                onClick={() => setDrawerOpen(false)}
                className="flex w-full items-center justify-center rounded-xl bg-[#00a854] px-4 py-3 text-sm font-bold text-white"
              >
                Start Free Trial →
              </a>
              <div className="grid grid-cols-2 gap-2">
                <a
                  href="/app?product=bgos&auth=login"
                  onClick={() => setDrawerOpen(false)}
                  className="flex items-center justify-center rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs font-bold text-slate-800"
                >
                  Log In
                </a>
                {onOpenQrModal ? (
                  <button
                    type="button"
                    onClick={() => {
                      setDrawerOpen(false);
                      onOpenQrModal();
                    }}
                    className="flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs font-bold text-slate-800"
                  >
                    <QrCode className="h-3.5 w-3.5 text-emerald-600" />
                    <span>Scan App QR</span>
                  </button>
                ) : (
                  <a
                    href="/app?product=bgos&auth=register"
                    onClick={() => setDrawerOpen(false)}
                    className="flex items-center justify-center rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs font-bold text-slate-800"
                  >
                    Open Web App
                  </a>
                )}
              </div>
            </div>
          </nav>
        </>
      )}
    </>
  );
}

interface BgosSiteFooterProps {
  tagline?: string;
  onOpenQrModal?: () => void;
  qrLabel?: string;
}

export function BgosSiteFooter({
  tagline = 'Business Growth Operating System for local businesses: Google Maps SEO, 12-second AI review autopilot, WhatsApp lead rescue, and instant bgos.site business pages.',
  onOpenQrModal,
  qrLabel = 'Scan Mobile App QR',
}: BgosSiteFooterProps) {
  return (
    <footer className="border-t border-slate-200 bg-white text-slate-600 print:hidden">
      <div className="mx-auto max-w-[1240px] px-4 py-12 sm:px-6">
        <div className="grid gap-8 border-b border-slate-200 pb-9 sm:grid-cols-2 lg:grid-cols-[1.35fr_repeat(5,minmax(0,1fr))]">
          <div>
            <a href="/" aria-label="BGOS — Grow Your Local Business" className="inline-block">
              <BgosSiteLogo height={56} />
            </a>
            <p className="mt-3 max-w-xs text-[13px] leading-relaxed text-slate-500">{tagline}</p>
          </div>

          <div>
            <div className="mb-3 text-[11.5px] font-extrabold uppercase tracking-wider text-[#1a2b3c]">
              Agents
            </div>
            <div className="flex flex-col gap-2 text-[13px] text-slate-600">
              <a href="/features/local-agent" className="hover:text-[#00a854]">Local Agent</a>
              <a href="/features/social-agent" className="hover:text-[#00a854]">Social Agent</a>
              <a href="/features/web-agent" className="hover:text-[#00a854]">Website Agent</a>
              <a href="/features/ads-agent" className="hover:text-[#00a854]">Ads Agent</a>
              <a href="/features/growth-manager" className="hover:text-[#00a854]">Growth Manager</a>
              <a href="/features/bgos-ai-assistant" className="hover:text-[#00a854]">BGOS AI Assistant</a>
              <a href="/features/reel-builder" className="hover:text-[#00a854]">Reel Builder</a>
              <a href="/pricing" className="hover:text-[#00a854]">Plans</a>
            </div>
          </div>

          <div>
            <div className="mb-3 text-[11.5px] font-extrabold uppercase tracking-wider text-[#1a2b3c]">
              Features &amp; Industries
            </div>
            <div className="flex flex-col gap-2 text-[13px] text-slate-600">
              <a href="/industries" className="font-semibold text-[#007339] hover:text-[#00a854]">30+ Industry Pages</a>
              <a href="/industries/restaurants" className="hover:text-[#00a854]">Restaurants &amp; Cafes</a>
              <a href="/industries/dentists" className="hover:text-[#00a854]">Dental Clinics</a>
              <a href="/industries/salons" className="hover:text-[#00a854]">Salons &amp; Spas</a>
              <a href="/industries/plumbers" className="hover:text-[#00a854]">Plumbers &amp; Trades</a>
              <a href="/features/reviews" className="hover:text-[#00a854]">Reviews answered</a>
              <a href="/features/content-studio" className="hover:text-[#00a854]">Content studio</a>
              <a href="/link-in-bio" className="hover:text-[#00a854]">BGOS Link in Bio</a>
            </div>
          </div>

          <div>
            <div className="mb-3 text-[11.5px] font-extrabold uppercase tracking-wider text-[#1a2b3c]">
              Compare
            </div>
            <div className="flex flex-col gap-2 text-[13px] text-slate-600">
              <a href="/comparisons" className="hover:text-[#00a854]">All comparisons</a>
              <a href="/comparisons/bgos-vs-localo" className="hover:text-[#00a854]">BGOS vs Localo</a>
              <a href="/comparisons/bgos-vs-whitespark" className="hover:text-[#00a854]">BGOS vs Whitespark</a>
              <a href="/comparisons/bgos-vs-birdeye" className="hover:text-[#00a854]">BGOS vs Birdeye</a>
              <a href="/comparisons/bgos-vs-brightlocal" className="hover:text-[#00a854]">BGOS vs BrightLocal</a>
              <a href="/comparisons/bgos-vs-semrush-gbp-ai-agent" className="hover:text-[#00a854]">BGOS vs Semrush</a>
              <a href="/comparisons/bgos-vs-merchynt-paige" className="hover:text-[#00a854]">BGOS vs Paige</a>
              <a href="/linktree-alternative" className="hover:text-[#00a854]">BGOS vs Linktree</a>
            </div>
          </div>

          <div>
            <div className="mb-3 text-[11.5px] font-extrabold uppercase tracking-wider text-[#1a2b3c]">
              Growth Hub
            </div>
            <div className="flex flex-col gap-2 text-[13px] text-slate-600">
              <a href="/tools" className="font-semibold text-[#007339] hover:text-[#00a854]">All 17 Free Tools</a>
              <a href="/tools/gbp-audit" className="hover:text-[#00a854]">Shareable GBP Audit</a>
              <a href="/tools/google-rating-calculator" className="hover:text-[#00a854]">Google Rating Calculator</a>
              <a href="/tools/whatsapp-link-generator" className="hover:text-[#00a854]">WhatsApp Link Generator</a>
              <a href="/tools/festival-marketing-calendar" className="hover:text-[#00a854]">Festival Calendar (242+)</a>
              <a href="/tools/qr-standee-maker" className="hover:text-[#00a854]">Printable QR Standee</a>
              <a href="/templates" className="hover:text-[#00a854]">Marketing Templates</a>
              <a href="/local-seo" className="hover:text-[#00a854]">India · AU · USA Local SEO</a>
              <a href="/marketing-dictionary" className="hover:text-[#00a854]">Marketing Dictionary</a>
              <a href="/blog" className="hover:text-[#00a854]">Blog &amp; Research</a>
            </div>
          </div>

          <div>
            <div className="mb-3 text-[11.5px] font-extrabold uppercase tracking-wider text-[#1a2b3c]">
              Partners &amp; Company
            </div>
            <div className="flex flex-col gap-2 text-[13px] text-slate-600">
              <a href="/agencies" className="hover:text-[#00a854]">For Agencies</a>
              <a href="/freelancers" className="hover:text-[#00a854]">For Freelancers</a>
              <a href="/affiliate" className="hover:text-[#00a854]">30% Affiliate Program</a>
              <a href="/ai-assistants" className="hover:text-[#00a854]">AI Assistants (MCP)</a>
              <a href="/developers" className="hover:text-[#00a854]">Developers &amp; API</a>
              <a href="/about" className="hover:text-[#00a854]">About &amp; Team</a>
              <a href="/contact-us" className="hover:text-[#00a854]">Contact</a>
              <a href="/terms-of-service" className="hover:text-[#00a854]">Terms</a>
              <a href="/privacy-policy" className="hover:text-[#00a854]">Privacy</a>
              {onOpenQrModal ? (
                <button
                  type="button"
                  onClick={onOpenQrModal}
                  className="text-left hover:text-[#00a854]"
                >
                  {qrLabel}
                </button>
              ) : null}
            </div>
          </div>
        </div>

        <div className="flex flex-col items-start justify-between gap-3 pt-6 text-xs text-slate-500 sm:flex-row sm:items-center">
          <span>© {new Date().getFullYear()} BGOS (bgos.site) • A Fieseros Platform. All rights reserved.</span>
          <div className="inline-flex items-center gap-2 font-bold text-[#1a2b3c]">
            <span className="h-2 w-2 rounded-full bg-[#00a854]" />
            <span>Google Business API Sync: Operational</span>
          </div>
        </div>
      </div>
    </footer>
  );
}
