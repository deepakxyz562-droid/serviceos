import { BgosMarketingShell } from '@/components/bgos/bgos-marketing-shell';
import { WhatsAppLinkGeneratorTool } from '@/components/bgos/bgos-growth-hub-tools';
import { buildBgosPageMetadata } from '@/lib/bgos-marketing-seo';

export const metadata = buildBgosPageMetadata({
  title: 'Free WhatsApp Link & Pre-Filled Chat QR Generator — BGOS',
  description:
    'Create a validated wa.me WhatsApp chat link, pre-filled customer greeting, HTML website button, and downloadable QR code PNG free without signing up.',
  path: '/tools/whatsapp-link-generator',
});

export default function BgosWhatsAppLinkGeneratorPage() {
  return (
    <BgosMarketingShell activePath="/tools" pageName="WhatsApp Link Generator">
      <section className="mx-auto max-w-5xl px-4 py-12 sm:px-6">
        <a href="/tools" className="text-xs font-bold uppercase tracking-wide text-emerald-700 hover:underline">
          ← All Free Growth Hub Tools
        </a>
        <h1 className="mt-3 text-3xl font-extrabold tracking-tight text-slate-900 sm:text-4xl">
          Free WhatsApp Link &amp; QR Code Generator
        </h1>
        <p className="mt-2 max-w-2xl text-base text-slate-600">
          Turn website visitors, Instagram bio taps, and printed flyers into instant pre-filled WhatsApp conversations.
        </p>
        <div className="mt-8">
          <WhatsAppLinkGeneratorTool />
        </div>
      </section>
    </BgosMarketingShell>
  );
}
