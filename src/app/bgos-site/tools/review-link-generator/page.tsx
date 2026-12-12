import { BgosMarketingShell } from '@/components/bgos/bgos-marketing-shell';
import { ReviewLinkGeneratorTool } from '@/components/bgos/bgos-free-tools-client';
import { buildBgosPageMetadata } from '@/lib/bgos-marketing-seo';

export const metadata = buildBgosPageMetadata({
  title: 'Free Google Review Link & QR Code Generator — BGOS',
  description:
    'Look up your Google Place ID, copy your direct 5-star Google review link, and download a printable QR PNG for counter standees free.',
  path: '/tools/review-link-generator',
});

export default function BgosReviewLinkToolPage() {
  return (
    <BgosMarketingShell activePath="/tools" pageName="Google Review Link & QR Generator">
      <section className="mx-auto max-w-5xl px-4 py-12 sm:px-6">
        <a href="/tools" className="text-xs font-bold uppercase tracking-wide text-emerald-700 hover:underline">
          ← All Free Tools
        </a>
        <h1 className="mt-3 text-3xl font-extrabold tracking-tight text-slate-900 sm:text-4xl">
          Free Google Review Link &amp; QR Generator
        </h1>
        <p className="mt-2 max-w-2xl text-base text-slate-600">
          Search your Google Business listing to generate a direct review link (`writereview?placeid=`) and downloadable PNG QR code for receipts, WhatsApp, and counter standees.
        </p>
        <div className="mt-8">
          <ReviewLinkGeneratorTool />
        </div>
      </section>
    </BgosMarketingShell>
  );
}
