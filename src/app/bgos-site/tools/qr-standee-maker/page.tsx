import { BgosMarketingShell } from '@/components/bgos/bgos-marketing-shell';
import { PrintableQrStandeeMakerTool } from '@/components/bgos/bgos-growth-hub-release2';
import { buildBgosPageMetadata } from '@/lib/bgos-marketing-seo';

export const metadata = buildBgosPageMetadata({
  title: 'Free Printable Google Review QR Standee Maker — BGOS',
  description:
    'Design and print a tabletop counter QR standee for your Google review link or bgos.site loyalty check-in page with zero signup.',
  path: '/tools/qr-standee-maker',
});

export default function BgosQrStandeeMakerPage() {
  return (
    <BgosMarketingShell activePath="/tools" pageName="Printable Review QR Standee Maker">
      <section className="mx-auto max-w-5xl px-4 py-12 sm:px-6">
        <a href="/tools" className="text-xs font-bold uppercase tracking-wide text-emerald-700 hover:underline print:hidden">
          ← All Free Growth Hub Tools
        </a>
        <h1 className="mt-3 text-3xl font-extrabold tracking-tight text-slate-900 sm:text-4xl print:hidden">
          Free Printable Google Review QR Standee Maker
        </h1>
        <p className="mt-2 max-w-2xl text-base text-slate-600 print:hidden">
          Customize your shop name, headline, and brand color, then print your tabletop review poster or download the QR PNG.
        </p>
        <div className="mt-8">
          <PrintableQrStandeeMakerTool />
        </div>
      </section>
    </BgosMarketingShell>
  );
}
