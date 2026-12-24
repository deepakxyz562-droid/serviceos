import { ArrowRight, BadgeCheck, Code2, Layers, MapPin, MessageSquareHeart, QrCode, Search } from 'lucide-react';
import { BgosMarketingShell } from '@/components/bgos/bgos-marketing-shell';
import { buildBgosPageMetadata } from '@/lib/bgos-marketing-seo';

export const metadata = buildBgosPageMetadata({
  title: 'Free Local SEO Tools Ready From Your Browser — BGOS',
  description:
    '7 free no-login Google Business Profile tools: AI Review Reply Generator, GBP Category Finder, Embeddable Rating Widget, Review QR Generator, Live GBP Score Audit, Map Pack Rank Checker, and Schema Generator.',
  path: '/tools',
});

const TOOLS = [
  {
    href: '/tools/review-link-generator',
    title: 'Google Review Link & QR Standee Generator',
    desc: 'Find your Google Place ID in seconds, copy your direct 5-star review link, and download a print-ready PNG QR code.',
    badge: 'Zero Login · Instant QR',
    icon: QrCode,
  },
  {
    href: '/tools/gbp-audit',
    title: 'Free Google Business Profile Score Audit',
    desc: 'Check real Google Maps rating, review volume, hours, photo count, and nearby 3-pack benchmark gaps.',
    badge: 'Live Google Places',
    icon: Search,
  },
  {
    href: '/tools/local-rank-checker',
    title: 'Google Map Pack Quick Rank Checker',
    desc: 'Look up where your listing ranks for any keyword + city and see the top competing listings beside you.',
    badge: 'Top 20 Scan',
    icon: MapPin,
  },
  {
    href: '/tools/review-reply-generator',
    title: 'AI Google Review Response Generator',
    desc: 'Generate 3 natural, keyword-aware owner replies for 5-star praise or sensitive feedback in English and Hinglish.',
    badge: 'AI Review Replies',
    icon: MessageSquareHeart,
  },
  {
    href: '/tools/category-finder',
    title: 'GBP Primary & Secondary Category Finder',
    desc: 'Discover ideal Google Business categories, map keywords, and ready-to-paste descriptions across 4,000+ trades.',
    badge: '4,000+ Categories',
    icon: Layers,
  },
  {
    href: '/tools/review-badge-widget',
    title: 'Embeddable Review & Booking Badge',
    desc: 'Copy a lightweight HTML rating badge for WordPress, Shopify, or custom websites wired to your bgos.site handle.',
    badge: 'Copy-Paste Embed',
    icon: BadgeCheck,
  },
  {
    href: '/tools/schema-generator',
    title: 'LocalBusiness & Restaurant Schema Generator',
    desc: 'Generate valid JSON-LD structured data for Google Search & AI Overviews in 30 seconds.',
    badge: 'Copy-Paste JSON-LD',
    icon: Code2,
  },
] as const;

export default function BgosToolsHubPage() {
  return (
    <BgosMarketingShell activePath="/tools" pageName="Free Local SEO Tools">
      <section className="mx-auto max-w-6xl px-4 py-14 sm:px-6">
        <div className="mx-auto max-w-3xl text-center">
          <span className="inline-block rounded-full bg-emerald-100 px-3 py-1 text-xs font-bold uppercase tracking-wide text-emerald-800">
            7 Free Browser Tools · No Signup Required
          </span>
          <h1 className="mt-3 text-3xl font-extrabold tracking-tight text-slate-900 sm:text-4xl">
            Free Local SEO Tools Ready From Your Browser
          </h1>
          <p className="mt-3 text-base text-slate-600">
            Diagnose your Google Business Profile, craft AI review replies, pick winning categories, embed rating badges, and build schema markup for free.
          </p>
        </div>

        <div className="mt-10 grid gap-6 md:grid-cols-2 lg:grid-cols-3">
          {TOOLS.map((tool) => {
            const Icon = tool.icon;
            return (
              <a
                key={tool.href}
                href={tool.href}
                className="group flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-6 shadow-sm transition-all hover:border-emerald-500 hover:shadow-md"
              >
                <div>
                  <div className="flex items-center justify-between gap-3">
                    <span className="rounded-full bg-emerald-50 px-3 py-1 text-xs font-bold text-emerald-700">
                      {tool.badge}
                    </span>
                    <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
                      <Icon className="h-5 w-5" />
                    </span>
                  </div>
                  <h2 className="mt-4 text-xl font-bold text-slate-900 group-hover:text-emerald-700">
                    {tool.title}
                  </h2>
                  <p className="mt-2 text-sm leading-relaxed text-slate-600">{tool.desc}</p>
                </div>
                <div className="mt-5 inline-flex items-center gap-1.5 text-sm font-bold text-emerald-700">
                  <span>Open Free Tool</span>
                  <ArrowRight className="h-4 w-4" />
                </div>
              </a>
            );
          })}
        </div>
      </section>
    </BgosMarketingShell>
  );
}
