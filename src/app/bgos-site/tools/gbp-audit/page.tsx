import { BgosMarketingShell } from '@/components/bgos/bgos-marketing-shell';
import { FreeGbpAuditTool } from '@/components/bgos/bgos-free-tools-client';
import { BgosToolAccountCta } from '@/components/bgos/bgos-tool-account-cta';
import { buildBgosPageMetadata } from '@/lib/bgos-marketing-seo';

export const metadata = buildBgosPageMetadata({
  title: 'Free Google Business Profile Score Audit — BGOS',
  description:
    'Check your Google Maps rating, review volume, hours, photos, and local 3-pack gaps in seconds using live Google Places data.',
  path: '/tools/gbp-audit',
});

export default function BgosFreeAuditToolPage() {
  return (
    <BgosMarketingShell activePath="/tools" pageName="Free GBP Audit">
      <section className="mx-auto max-w-5xl px-4 py-12 sm:px-6">
        <a href="/tools" className="text-xs font-bold uppercase tracking-wide text-emerald-700 hover:underline">
          ← All Free Tools
        </a>
        <h1 className="mt-3 text-3xl font-extrabold tracking-tight text-slate-900 sm:text-4xl">
          Free Google Business Profile Score Audit
        </h1>
        <p className="mt-2 max-w-2xl text-base text-slate-600">
          Evaluate your Google Maps completeness score, review trust signals, photo freshness, and restaurant menu eligibility without logging in.
        </p>
        <div className="mt-8">
          <FreeGbpAuditTool />
        </div>
        <BgosToolAccountCta toolName="GBP Audit" />
      </section>
    </BgosMarketingShell>
  );
}
