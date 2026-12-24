import type { ReactNode } from 'react';
import { buildBgosPlayStoreTrialUrl } from '@/lib/bgos-landing-locale';
import {
  getBgosBreadcrumbSchema,
  getBgosOrganizationSchema,
  getBgosWebSiteSchema,
} from '@/lib/bgos-marketing-seo';

interface BgosMarketingShellProps {
  activePath: string;
  pageName: string;
  children: ReactNode;
  extraSchemas?: Array<Record<string, unknown>>;
}

const NAV_ITEMS = [
  { href: '/', label: 'Home' },
  { href: '/features', label: 'AI Agents' },
  { href: '/tools', label: 'Free Tools' },
  { href: '/agencies', label: 'Agencies' },
  { href: '/ai-assistants', label: 'MCP' },
  { href: '/blog', label: 'Resources' },
  { href: '/pricing', label: 'Pricing' },
];

export function BgosMarketingShell({
  activePath,
  pageName,
  children,
  extraSchemas = [],
}: BgosMarketingShellProps) {
  const schemas = [
    getBgosOrganizationSchema(),
    getBgosWebSiteSchema(),
    getBgosBreadcrumbSchema([
      { name: 'BGOS', path: '/' },
      { name: pageName, path: activePath },
    ]),
    ...extraSchemas,
  ];

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(schemas).replace(/</g, '\\u003c') }}
      />

      <div className="h-1.5 w-full bg-gradient-to-r from-emerald-600 via-emerald-500 to-teal-500" />
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3.5 sm:px-6">
          <a href="/" className="flex items-center gap-2.5 text-slate-900 no-underline">
            <img
              src="/bgos/icon-192.png?v=20261202"
              alt="BGOS logo"
              width={34}
              height={34}
              className="h-8 w-8 rounded-lg"
            />
            <span className="text-lg font-extrabold tracking-tight text-slate-900">
              BGOS
            </span>
          </a>

          <nav aria-label="Main Navigation" className="hidden md:flex items-center gap-6 text-sm font-medium">
            {NAV_ITEMS.map((item) => (
              <a
                key={item.href}
                href={item.href}
                className={
                  item.href === activePath
                    ? 'text-emerald-700 font-semibold'
                    : 'text-slate-600 hover:text-slate-900 transition-colors'
                }
              >
                {item.label}
              </a>
            ))}
          </nav>

          <div className="flex items-center gap-3">
            <a
              href="/?auth=login"
              className="text-sm font-semibold text-slate-700 hover:text-slate-900"
            >
              Log In
            </a>
            <a
              href={buildBgosPlayStoreTrialUrl({ plan: 'growth', source: 'marketing_header' })}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center rounded-full bg-[#009F50] px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-emerald-700 transition-colors"
            >
              Start Free Trial
            </a>
          </div>
        </div>
      </header>

      <main className="flex-1">{children}</main>

      <footer className="border-t border-slate-200 bg-slate-900 text-slate-300">
        <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6">
          <div className="grid gap-8 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <a href="/" className="inline-flex items-center gap-2 text-white font-bold text-lg">
                <img
                  src="/bgos/icon-192.png?v=20261202"
                  alt="BGOS"
                  width={28}
                  height={28}
                  className="h-7 w-7 rounded-md"
                />
                <span>BGOS</span>
              </a>
              <p className="mt-3 text-sm leading-relaxed text-slate-400">
                Business Growth Operating System for local businesses: Google Maps SEO, 12-second AI review autopilot, WhatsApp lead rescue, and instant bgos.site business pages.
              </p>
            </div>

            <div>
              <div className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                Product
              </div>
              <ul className="mt-3 space-y-2 text-sm">
                <li><a href="/" className="hover:text-white">Home &amp; Live Growth Audit</a></li>
                <li><a href="/tools" className="hover:text-white">Free Local SEO Tools</a></li>
                <li><a href="/link-in-bio" className="hover:text-white">Free Link in Bio</a></li>
                <li><a href="/linktree-alternative" className="hover:text-white">BGOS vs. Linktree</a></li>
                <li><a href="/features" className="hover:text-white">AI Growth Agents</a></li>
                <li><a href="/pricing" className="hover:text-white">Pricing Plans</a></li>
              </ul>
            </div>

            <div>
              <div className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                Solutions &amp; Guides
              </div>
              <ul className="mt-3 space-y-2 text-sm">
                <li><a href="/agencies" className="hover:text-white">For Marketing Agencies</a></li>
                <li><a href="/freelancers" className="hover:text-white">For Freelancers</a></li>
                <li><a href="/affiliate" className="hover:text-white">30% Affiliate Program</a></li>
                <li><a href="/ai-assistants" className="hover:text-white">BGOS MCP &amp; AI Assistants</a></li>
                <li><a href="/industries" className="hover:text-white">30+ Local Industries</a></li>
                <li><a href="/templates" className="hover:text-white">Marketing Templates</a></li>
                <li><a href="/local-seo" className="hover:text-white">Local SEO (India · AU · USA)</a></li>
                <li><a href="/marketing-dictionary" className="hover:text-white">Marketing Dictionary</a></li>
                <li><a href="/blog" className="hover:text-white">Local SEO Blog &amp; Research</a></li>
              </ul>
            </div>

            <div>
              <div className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                Company &amp; Legal
              </div>
              <ul className="mt-3 space-y-2 text-sm">
                <li><a href="/about" className="hover:text-white">About Us</a></li>
                <li><a href="/contact-us" className="hover:text-white">Contact Us</a></li>
                <li><a href="/privacy-policy" className="hover:text-white">Privacy Policy</a></li>
                <li><a href="/terms-of-service" className="hover:text-white">Terms of Service</a></li>
              </ul>
            </div>
          </div>

          <div className="mt-10 flex flex-col items-start justify-between gap-3 border-t border-slate-800 pt-6 text-xs text-slate-400 sm:flex-row sm:items-center">
            <span>© {new Date().getFullYear()} BGOS (bgos.site) • A Fieseros Platform. All rights reserved.</span>
            <span>Support: support@bgos.site</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
