import { BgosMarketingShell } from '@/components/bgos/bgos-marketing-shell';
import { WebsiteSeoCheckerTool } from '@/components/bgos/bgos-p0-tools-client';
import { buildBgosPageMetadata } from '@/lib/bgos-marketing-seo';

export const metadata = buildBgosPageMetadata({
  title: 'Free Website SEO Checker & AI Crawler Analyzer — BGOS',
  description:
    'Analyze any website URL for HTTPS, SEO title, meta description, H1 headings, canonical URL, LocalBusiness JSON-LD schema, robots.txt AI crawler access, and speed.',
  path: '/tools/seo-checker',
});

export default function BgosWebsiteSeoCheckerPage() {
  return (
    <BgosMarketingShell activePath="/tools" pageName="Website SEO Checker">
      <section className="mx-auto max-w-5xl px-4 py-12 sm:px-6">
        <a href="/tools" className="text-xs font-bold uppercase tracking-wide text-emerald-700 hover:underline">
          ← All 10 Free Tools
        </a>
        <h1 className="mt-3 text-3xl font-extrabold tracking-tight text-slate-900 sm:text-4xl">
          Free Website SEO &amp; AI Visibility Checker
        </h1>
        <p className="mt-2 max-w-2xl text-base text-slate-600">
          Inspect any local business website for on-page tags, canonical setup, LocalBusiness JSON-LD schema, robots.txt crawler rules, and technical gaps.
        </p>
        <div className="mt-8">
          <WebsiteSeoCheckerTool />
        </div>
      </section>
    </BgosMarketingShell>
  );
}
