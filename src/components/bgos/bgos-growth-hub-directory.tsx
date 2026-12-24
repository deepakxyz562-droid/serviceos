'use client';

import React, { useState } from 'react';
import {
  ArrowRight,
  BadgeCheck,
  BarChart3,
  Briefcase,
  Building2,
  Calendar,
  Code2,
  FileText,
  Globe,
  KeyRound,
  Layers,
  MapPin,
  Megaphone,
  MessageCircle,
  MessageSquareHeart,
  Printer,
  QrCode,
  Search,
  Smile,
  Sparkles,
  Star,
} from 'lucide-react';

type AudienceFilter = 'all' | 'owners' | 'agencies';

interface GrowthToolCard {
  href: string;
  pillar: 'gbp' | 'reputation' | 'ai_marketing' | 'utilities';
  title: string;
  desc: string;
  badge: string;
  bgosFeature: string;
  audiences: Array<'owners' | 'agencies'>;
  icon: React.ComponentType<{ className?: string }>;
}

const PILLARS: Array<{
  id: GrowthToolCard['pillar'];
  title: string;
  subtitle: string;
}> = [
  {
    id: 'gbp',
    title: '1. Free Google Business Profile & SEO Tools',
    subtitle: 'Audit profiles, check local rankings, inspect competitor gaps, and fix technical site tags.',
  },
  {
    id: 'reputation',
    title: '2. Free Review & Reputation Tools',
    subtitle: 'Calculate 5-star review goals, print counter QR standees, reply with AI, and spot review themes.',
  },
  {
    id: 'ai_marketing',
    title: '3. AI Marketing & Festival Content Generators',
    subtitle: 'Draft GBP updates, business descriptions, and seasonal campaigns across 242+ festival assets.',
  },
  {
    id: 'utilities',
    title: '4. Free Business Utilities & Markup Tools',
    subtitle: 'Create WhatsApp chat links, local keyword lists, embeddable badges, and JSON-LD schema.',
  },
];

const ALL_HUB_TOOLS: GrowthToolCard[] = [
  {
    href: '/tools/gbp-audit',
    pillar: 'gbp',
    title: 'Google Business Profile Audit & Shareable Report',
    desc: 'Run a live Google Places completeness audit and export a shareable branded report link or PDF.',
    badge: 'Flagship · Shareable Report',
    bgosFeature: 'Growth Score & Autopilot Optimization',
    audiences: ['owners', 'agencies'],
    icon: Search,
  },
  {
    href: '/tools/local-rank-checker',
    pillar: 'gbp',
    title: 'Google Maps Rank Checker',
    desc: 'Check where your storefront appears for any service keyword + city alongside nearby rivals.',
    badge: 'Top 20 Scan',
    bgosFeature: '3×3 & 5×5 Geo-Grid Rank Tracking',
    audiences: ['owners', 'agencies'],
    icon: MapPin,
  },
  {
    href: '/tools/competitor-gap-analyzer',
    pillar: 'gbp',
    title: 'Local Competitor Gap Analyzer',
    desc: 'Compare review counts, star ratings, categories, and website links side-by-side against top 3 locals.',
    badge: 'Benchmark Gaps',
    bgosFeature: 'Competitor Intelligence & Action Feed',
    audiences: ['owners', 'agencies'],
    icon: BarChart3,
  },
  {
    href: '/tools/category-finder',
    pillar: 'gbp',
    title: 'GBP Category & Keyword Finder',
    desc: 'Discover sharp primary & secondary Google categories across all 4,000+ trades or inspect a rival listing.',
    badge: '4,000+ Categories',
    bgosFeature: 'Adaptive Category AI Playbooks',
    audiences: ['owners', 'agencies'],
    icon: Layers,
  },
  {
    href: '/tools/seo-checker',
    pillar: 'gbp',
    title: 'Website SEO & AI Crawler Checker',
    desc: 'Inspect HTTPS, SEO titles, meta descriptions, JSON-LD schema, robots.txt AI access, and page speed.',
    badge: 'Technical Audit',
    bgosFeature: 'Auto-Hosted SEO Storefront & Fix Tasks',
    audiences: ['owners', 'agencies'],
    icon: Globe,
  },
  {
    href: '/tools/google-rating-calculator',
    pillar: 'reputation',
    title: 'Google Rating Calculator',
    desc: 'Calculate exact 5-star reviews estimated to reach 4.6★ or 4.9★ with a 1★ risk simulator.',
    badge: 'Viral Calculator',
    bgosFeature: '5/Day Review Invites & Loyalty Nudges',
    audiences: ['owners', 'agencies'],
    icon: Star,
  },
  {
    href: '/tools/review-reply-generator',
    pillar: 'reputation',
    title: 'AI Review Reply Generator',
    desc: 'Create 3 natural owner responses in Warm, Hinglish, Concise, or Calm Low-Star Recovery tones.',
    badge: 'EN + Hinglish',
    bgosFeature: '12-Second Review Autopilot + 1–3★ Hold',
    audiences: ['owners', 'agencies'],
    icon: MessageSquareHeart,
  },
  {
    href: '/tools/qr-standee-maker',
    pillar: 'reputation',
    title: 'Printable Review QR Standee Maker',
    desc: 'Customize a tabletop counter QR poster with your shop name and print an A5 counter sheet free.',
    badge: 'Print A5 Poster',
    bgosFeature: 'Smart Counter Loyalty Stamp Card QR',
    audiences: ['owners'],
    icon: Printer,
  },
  {
    href: '/tools/review-link-generator',
    pillar: 'reputation',
    title: 'Google Review Link & QR Generator',
    desc: 'Look up your Google Place ID cleanly and download a clean PNG QR code for receipts and WhatsApp.',
    badge: 'Direct Place ID',
    bgosFeature: 'Automated Post-Visit Review Invites',
    audiences: ['owners', 'agencies'],
    icon: QrCode,
  },
  {
    href: '/tools/review-sentiment-analyzer',
    pillar: 'reputation',
    title: 'Review Sentiment Analyzer',
    desc: 'Paste customer reviews locally in your browser to highlight recurring praise themes and complaints.',
    badge: 'Privacy-Safe Local',
    bgosFeature: 'Reputation Insights & Recovery Queue',
    audiences: ['owners', 'agencies'],
    icon: Smile,
  },
  {
    href: '/tools/festival-marketing-calendar',
    pillar: 'ai_marketing',
    title: '365-Day Festival Marketing Calendar',
    desc: 'Browse 242+ curated Indian & global festival visuals and copy seasonal post ideas tailored to your trade.',
    badge: '242 Curated Visuals',
    bgosFeature: '1-Click Festival Campaign Publishing',
    audiences: ['owners', 'agencies'],
    icon: Calendar,
  },
  {
    href: '/tools/post-generator',
    pillar: 'ai_marketing',
    title: 'AI Google Business Post Generator',
    desc: 'Generate 3 GBP updates (Offer, Showcase, Event) with CTA tags and photo prompts.',
    badge: 'Instant GBP Copy',
    bgosFeature: '30-Day Autonomous Content Calendar',
    audiences: ['owners', 'agencies'],
    icon: Megaphone,
  },
  {
    href: '/tools/business-description-generator',
    pillar: 'ai_marketing',
    title: 'GBP Business Description Generator',
    desc: 'Craft 3 keyword-balanced business descriptions under Google’s 750-character limit.',
    badge: '≤750 Chars Ready',
    bgosFeature: 'Profile Optimization & AI Copy Sync',
    audiences: ['owners', 'agencies'],
    icon: FileText,
  },
  {
    href: '/tools/whatsapp-link-generator',
    pillar: 'utilities',
    title: 'WhatsApp Link & Pre-Filled QR Generator',
    desc: 'Validate international phone numbers, pre-fill greetings, and export QR PNGs or HTML chat buttons.',
    badge: 'E.164 Validated',
    bgosFeature: '24/7 WhatsApp Order & Booking Desk',
    audiences: ['owners'],
    icon: MessageCircle,
  },
  {
    href: '/tools/local-keyword-generator',
    pillar: 'utilities',
    title: 'Local SEO Keyword Generator',
    desc: 'Generate grouped service + neighborhood search terms for GBP descriptions, posts, and ad groups.',
    badge: 'Intent Grouped',
    bgosFeature: 'AI Keyword Planner & Geo-Grid Tracking',
    audiences: ['owners', 'agencies'],
    icon: KeyRound,
  },
  {
    href: '/tools/review-badge-widget',
    pillar: 'utilities',
    title: 'Embeddable Review & Booking Badge',
    desc: 'Build a lightweight WordPress/Shopify rating card wired to your bgos.site booking page.',
    badge: 'Copy-Paste HTML',
    bgosFeature: 'Hosted bgos.site Bio Card Storefront',
    audiences: ['owners', 'agencies'],
    icon: BadgeCheck,
  },
  {
    href: '/tools/schema-generator',
    pillar: 'utilities',
    title: 'LocalBusiness Schema Generator',
    desc: 'Generate valid JSON-LD structured markup for Google Search and AI Overviews in 30 seconds.',
    badge: 'Copy-Paste JSON-LD',
    bgosFeature: 'Auto Schema on Every bgos.site Page',
    audiences: ['agencies', 'owners'],
    icon: Code2,
  },
];

export function BgosGrowthHubDirectory() {
  const [audience, setAudience] = useState<AudienceFilter>('all');

  return (
    <div className="space-y-12">
      {/* Spotlight Trio */}
      <div className="grid gap-4 rounded-3xl border border-emerald-200 bg-gradient-to-br from-emerald-50 via-white to-teal-50 p-6 md:grid-cols-3">
        {[
          {
            href: '/tools/gbp-audit',
            eyebrow: 'Most Popular Audit',
            title: 'Shareable GBP Audit Report',
            desc: 'Diagnose any listing live and export a clean client-ready report URL or PDF.',
          },
          {
            href: '/tools/google-rating-calculator',
            eyebrow: 'Viral Milestone Calculator',
            title: 'How Many 5★ Reviews Needed?',
            desc: 'Find the exact 5-star review count estimated to hit 4.6★ or 4.8★.',
          },
          {
            href: '/tools/festival-marketing-calendar',
            eyebrow: '365-Day Seasonal Hub',
            title: 'Festival Marketing Calendar',
            desc: 'Explore 242+ festival assets and copy seasonal campaign captions in 1 click.',
          },
        ].map((spot) => (
          <a
            key={spot.href}
            href={spot.href}
            className="flex flex-col justify-between rounded-2xl border border-emerald-200/80 bg-white p-5 shadow-2xs transition-all hover:border-emerald-500 hover:shadow-md"
          >
            <div>
              <span className="inline-flex items-center gap-1 text-[11px] font-bold uppercase tracking-wider text-emerald-700">
                <Sparkles className="h-3 w-3" /> {spot.eyebrow}
              </span>
              <h2 className="mt-1.5 text-lg font-extrabold text-slate-900">{spot.title}</h2>
              <p className="mt-1 text-xs leading-relaxed text-slate-600">{spot.desc}</p>
            </div>
            <div className="mt-3 inline-flex items-center gap-1 text-xs font-bold text-emerald-700">
              <span>Launch Tool</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </div>
          </a>
        ))}
      </div>

      {/* Audience Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-4">
        <div className="text-sm font-bold text-slate-800">
          Tailor the Growth Hub ({ALL_HUB_TOOLS.length} Free Tools):
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setAudience('all')}
            className={`rounded-full border px-4 py-1.5 text-xs font-bold ${
              audience === 'all'
                ? 'border-emerald-600 bg-emerald-600 text-white'
                : 'border-slate-200 bg-slate-50 text-slate-700'
            }`}
          >
            All {ALL_HUB_TOOLS.length} Tools
          </button>
          <button
            type="button"
            onClick={() => setAudience('owners')}
            className={`inline-flex items-center gap-1.5 rounded-full border px-4 py-1.5 text-xs font-bold ${
              audience === 'owners'
                ? 'border-emerald-600 bg-emerald-600 text-white'
                : 'border-slate-200 bg-slate-50 text-slate-700'
            }`}
          >
            <Briefcase className="h-3.5 w-3.5" /> Small Business Owners
          </button>
          <button
            type="button"
            onClick={() => setAudience('agencies')}
            className={`inline-flex items-center gap-1.5 rounded-full border px-4 py-1.5 text-xs font-bold ${
              audience === 'agencies'
                ? 'border-emerald-600 bg-emerald-600 text-white'
                : 'border-slate-200 bg-slate-50 text-slate-700'
            }`}
          >
            <Building2 className="h-3.5 w-3.5" /> Agencies &amp; Freelancers
          </button>
        </div>
      </div>

      {/* 4 Structured Tool Pillars */}
      {PILLARS.map((pillar) => {
        const items = ALL_HUB_TOOLS.filter(
          (t) =>
            t.pillar === pillar.id &&
            (audience === 'all' || t.audiences.includes(audience)),
        );
        if (items.length === 0) return null;

        return (
          <section key={pillar.id}>
            <div className="mb-5">
              <h2 className="text-2xl font-extrabold text-slate-900">{pillar.title}</h2>
              <p className="mt-1 text-sm text-slate-600">{pillar.subtitle}</p>
            </div>

            <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
              {items.map((tool) => {
                const Icon = tool.icon;
                return (
                  <a
                    key={tool.href}
                    href={tool.href}
                    className="group flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-6 shadow-sm transition-all hover:border-emerald-500 hover:shadow-md"
                  >
                    <div>
                      <div className="flex items-center justify-between gap-3">
                        <span className="rounded-full bg-emerald-50 px-3 py-1 text-[11px] font-bold text-emerald-700">
                          {tool.badge}
                        </span>
                        <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
                          <Icon className="h-5 w-5" />
                        </span>
                      </div>
                      <h3 className="mt-4 text-lg font-bold text-slate-900 group-hover:text-emerald-700">
                        {tool.title}
                      </h3>
                      <p className="mt-2 text-xs leading-relaxed text-slate-600">{tool.desc}</p>
                    </div>
                    <div className="mt-4 border-t border-slate-100 pt-3">
                      <div className="text-[11px] text-slate-400">
                        Connects to: <strong className="text-slate-600">{tool.bgosFeature}</strong>
                      </div>
                      <div className="mt-1.5 inline-flex items-center gap-1 text-xs font-bold text-emerald-700">
                        <span>Open Free Tool</span>
                        <ArrowRight className="h-3.5 w-3.5" />
                      </div>
                    </div>
                  </a>
                );
              })}
            </div>
          </section>
        );
      })}

      {/* Connected Templates & Industry Resource Hubs */}
      <section className="rounded-3xl bg-slate-900 p-8 text-white">
        <div className="grid gap-8 lg:grid-cols-2">
          <div>
            <div className="text-xs font-bold uppercase tracking-wider text-emerald-400">
              Templates &amp; Industry Libraries
            </div>
            <h2 className="mt-2 text-2xl font-extrabold">
              Go Further With Ready-to-Copy Templates &amp; Guides
            </h2>
            <p className="mt-2 text-sm text-slate-300">
              Pair any free tool above with curated GBP post templates, 30 trade playbooks, and regional guides for India, Australia, and the USA.
            </p>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            {[
              { href: '/templates', label: '8 Copy-Paste Template Packs' },
              { href: '/industries', label: '30+ Local Industry Playbooks' },
              { href: '/local-seo', label: 'India · Australia · USA Guides' },
              { href: '/marketing-dictionary', label: '24-Term Local SEO Dictionary' },
              { href: '/agencies', label: 'For Agencies (White-Label Pitch)' },
              { href: '/affiliate', label: 'Earn 30% Recurring Affiliate' },
            ].map((nav) => (
              <a
                key={nav.href}
                href={nav.href}
                className="flex items-center justify-between rounded-xl border border-slate-700 bg-slate-800/70 px-4 py-3 text-xs font-bold text-white hover:border-emerald-400"
              >
                <span>{nav.label}</span>
                <ArrowRight className="h-3.5 w-3.5 text-emerald-400" />
              </a>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}
