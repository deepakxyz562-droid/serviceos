import { BgosMarketingShell } from '@/components/bgos/bgos-marketing-shell';
import { WhatsAppLinkGeneratorTool } from '@/components/bgos/bgos-growth-hub-tools';
import { BgosToolAccountCta } from '@/components/bgos/bgos-tool-account-cta';
import { buildBgosPageMetadata } from '@/lib/bgos-marketing-seo';

export const metadata = buildBgosPageMetadata({
  title: 'Free WhatsApp Link Generator — Create wa.me Chat Link in Seconds | BGOS',
  description:
    'Create a validated wa.me WhatsApp chat link, pre-filled customer greeting, HTML website button, and downloadable QR code PNG free without signing up.',
  path: '/tools/whatsapp-link-generator',
});

const WHATSAPP_TOOL_FAQS = [
  {
    q: 'How does the free WhatsApp link generator work?',
    a: 'Enter your WhatsApp phone number with country code and an optional pre-filled message. The tool instantly creates a valid https://wa.me/ link and downloadable QR code.',
  },
  {
    q: 'Do I need a WhatsApp Business API account to use a wa.me link?',
    a: 'No. Standard wa.me links work with both personal WhatsApp and the free WhatsApp Business app on iOS, Android, and WhatsApp Web.',
  },
  {
    q: 'Where can I use my WhatsApp chat link and QR code?',
    a: 'Add your wa.me link to your Google Business Profile, Instagram bio, website contact button, or print the QR code on invoices, storefronts, and flyers.',
  },
];

export default function BgosWhatsAppLinkGeneratorPage() {
  const faqSchema = {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: WHATSAPP_TOOL_FAQS.map((item) => ({
      '@type': 'Question',
      name: item.q,
      acceptedAnswer: { '@type': 'Answer', text: item.a },
    })),
  };

  return (
    <BgosMarketingShell activePath="/tools" pageName="WhatsApp Link Generator">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(faqSchema) }}
      />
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
        <BgosToolAccountCta toolName="WhatsApp Link Generator" />
        <div className="mt-12 border-t border-slate-200 pt-8">
          <h2 className="text-xl font-bold text-slate-900">Frequently Asked Questions</h2>
          <div className="mt-4 grid gap-4 sm:grid-cols-3">
            {WHATSAPP_TOOL_FAQS.map((item) => (
              <div key={item.q} className="rounded-xl border border-slate-200 bg-white p-4">
                <h3 className="text-sm font-semibold text-slate-900">{item.q}</h3>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-600">{item.a}</p>
              </div>
            ))}
          </div>
        </div>
      </section>
    </BgosMarketingShell>
  );
}
