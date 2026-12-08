import { headers } from 'next/headers';
import { BgosMarketingShell } from '@/components/bgos/bgos-marketing-shell';
import {
  buildBgosPlayStoreTrialUrl,
  resolveBgosLandingRegionFromRequestAsync,
} from '@/lib/bgos-landing-locale';
import { buildBgosPageMetadata } from '@/lib/bgos-marketing-seo';

export const metadata = buildBgosPageMetadata({
  title: 'Free Linktree Alternative for Local Businesses & Creators — BGOS',
  description:
    'Compare BGOS vs. Linktree: start free with Bio Card, wallpapers, unlimited links & QR code, plus direct 0% fee pay links & UPI Pay, messaging booking, VIP capture & Google Maps SEO.',
  path: '/linktree-alternative',
});

export default async function BgosLinktreeAlternativePage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [params, hdrs] = await Promise.all([
    searchParams ?? Promise.resolve({} as Record<string, string | string[] | undefined>),
    headers().catch(() => null),
  ]);
  const { region } = await resolveBgosLandingRegionFromRequestAsync({
    searchRegion: params.region,
    headers: hdrs,
  });
  const isIntl = region === 'international';
  const freeLabel = isIntl ? '$0' : '₹0';
  const starterLabel = isIntl ? '$16/mo' : '₹499/mo';
  const playUrl = buildBgosPlayStoreTrialUrl({ plan: 'free', source: 'linktree_alt', region });

  const COMPARISON_ROWS = [
    {
      feature: 'Custom Bio URL + QR Code',
      linktree: 'Included (linktr.ee/you)',
      bgosFree: 'bgos.site/yourname + PNG QR',
      bgosStarter: 'Short link + subdomain + QR standees',
    },
    {
      feature: 'Unlimited Links + Per-Link ⋮ Share',
      linktree: 'Included',
      bgosFree: 'Included + App Store / Threads / Spotify icons',
      bgosStarter: 'Included + Featured pills & badges',
    },
    {
      feature: 'Bio Card Layout & Backdrop Wallpapers',
      linktree: 'Custom themes gated on paid Pro',
      bgosFree: 'Bio Card + Lavender / Sunset / Midnight wallpapers',
      bgosStarter: 'All 5 themes + full brand theme controls',
    },
    {
      feature: isIntl ? 'Direct Pay Links (Apple / Google Pay & Cards)' : 'Direct UPI QR / GPay / PhonePe Pay',
      linktree: 'Commerce plans take transaction & platform fees',
      bgosFree: 'Basic Link Card & external links',
      bgosStarter: isIntl
        ? '0% BGOS-fee Apple/Google Pay & Stripe links'
        : 'Direct UPI Pay button & QR (0% BGOS fee)',
    },
    {
      feature: isIntl ? '1-Tap SMS, WhatsApp & Email VIP Capture' : '1-Tap WhatsApp & Email VIP Capture',
      linktree: 'Mailchimp/Kit integrations only on Pro',
      bgosFree: 'Preview in studio',
      bgosStarter: 'Built-in CRM lead & VIP tag capture',
    },
    {
      feature: 'Views vs. Clicks + Per-Link CTR %',
      linktree: 'Detailed insights paid on Pro',
      bgosFree: 'Page clicks & basic metrics',
      bgosStarter: '14-day chart + CTR % + ?src= attribution',
    },
    {
      feature: 'Google Maps SEO, AI Reviews & Booking',
      linktree: 'Not included',
      bgosFree: 'Live Maps Growth Audit score',
      bgosStarter: 'Appointment booking, 3×3 Geo-Grid & AI chat',
    },
  ];

  const FAQS = [
    {
      q: 'Why choose BGOS as a Linktree alternative?',
      a: isIntl
        ? 'Traditional link-in-bio tools stop at a list of external URLs and charge extra for custom design, commerce, or email capture. BGOS gives creators and storefronts a free Bio Card with wallpapers and QR, plus 0% BGOS-fee payment links, 1-Tap VIP alerts CRM, SMS/WhatsApp workflows, and Google Maps SEO starting at $16/mo.'
        : 'Traditional link-in-bio tools stop at a list of external URLs and charge USD subscriptions for custom design or email capture. BGOS gives creators and storefronts a free Bio Card with wallpapers and QR, plus Indian UPI Pay links, 1-Tap VIP alerts CRM, WhatsApp workflows, and Google Maps SEO under one INR plan.',
    },
    {
      q: 'Is BGOS free forever if I only need a link-in-bio page?',
      a: 'Yes. BGOS Free Forever includes an active Bio Card and Link Hub at bgos.site/yourname with custom links, hero social icons, wallpapers, per-link share actions, and QR export with no credit card required.',
    },
    {
      q: isIntl
        ? 'Does BGOS charge transaction fees on bio link payments?'
        : 'Does BGOS charge transaction fees on UPI payments?',
      a: isIntl
        ? 'No. BGOS charges 0% platform commission on direct Stripe, Apple Pay, Google Pay, or checkout payment buttons inside your bio page.'
        : 'No. Your UPI ID generates a standard NPCI UPI deep link and QR code directly to your bank via GPay, PhonePe, Paytm, or BHIM with 0% BGOS platform cut.',
    },
  ];

  const faqSchema = {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: FAQS.map((item) => ({
      '@type': 'Question',
      name: item.q,
      acceptedAnswer: {
        '@type': 'Answer',
        text: item.a,
      },
    })),
  };

  return (
    <BgosMarketingShell
      activePath="/linktree-alternative"
      pageName="Linktree Alternative"
      extraSchemas={[faqSchema]}
    >
      <section className="mx-auto max-w-6xl px-4 py-14 sm:px-6">
        <div className="mx-auto max-w-3xl text-center">
          <span className="inline-block rounded-full bg-emerald-100 px-3 py-1 text-xs font-bold uppercase tracking-wide text-emerald-800">
            BGOS vs. Linktree
          </span>
          <h1 className="mt-3 text-3xl font-extrabold tracking-tight text-slate-900 sm:text-5xl">
            The Free Linktree Alternative Built to Convert Customers — Not Just Clicks
          </h1>
          <p className="mt-4 text-base text-slate-600 sm:text-lg">
            Start free with our centered Bio Card and wallpapers, then unlock{' '}
            {isIntl ? '0% fee payment links, VIP capture' : 'zero-fee UPI QR payments, VIP WhatsApp capture'}, and Google Business Profile automation from {starterLabel}.
          </p>
          <div className="mt-7 flex flex-wrap justify-center gap-3">
            <a
              href={playUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="rounded-full bg-[#009F50] px-6 py-3 text-sm font-semibold text-white shadow-sm hover:bg-emerald-700"
            >
              Switch to BGOS Free →
            </a>
            <a
              href="/link-in-bio"
              className="rounded-full border border-slate-300 bg-white px-6 py-3 text-sm font-semibold text-slate-800 hover:bg-slate-100"
            >
              Explore Link in Bio Features
            </a>
          </div>
        </div>

        <div className="mt-12 overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm">
          <table className="w-full min-w-[680px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50">
                <th className="px-5 py-4 font-bold text-slate-900">Capability</th>
                <th className="px-5 py-4 font-bold text-slate-500">Typical Linktree Plan</th>
                <th className="px-5 py-4 font-bold text-emerald-800">BGOS Free Card ({freeLabel})</th>
                <th className="px-5 py-4 font-bold text-[#007339]">BGOS Starter ({starterLabel})</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {COMPARISON_ROWS.map((row) => (
                <tr key={row.feature} className="hover:bg-slate-50/70">
                  <td className="px-5 py-3.5 font-semibold text-slate-900">{row.feature}</td>
                  <td className="px-5 py-3.5 text-slate-600">{row.linktree}</td>
                  <td className="px-5 py-3.5 font-medium text-emerald-800">{row.bgosFree}</td>
                  <td className="px-5 py-3.5 font-semibold text-slate-900">{row.bgosStarter}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="mt-14 grid gap-6 md:grid-cols-3">
          <article className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
            <h2 className="text-lg font-bold text-slate-900">No Separate Store Needed</h2>
            <p className="mt-2 text-sm leading-relaxed text-slate-600">
              {isIntl
                ? 'Accept service bookings, product orders, and instant Apple/Google Pay or Stripe payments inside a single fast mobile link instead of paying for external storefront tools.'
                : 'Accept service bookings, product orders, and instant UPI payments inside a single fast mobile link instead of paying for external storefront tools.'}
            </p>
          </article>
          <article className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
            <h2 className="text-lg font-bold text-slate-900">Own Your Audience in CRM</h2>
            <p className="mt-2 text-sm leading-relaxed text-slate-600">
              Every 1-Tap VIP subscriber or quote inquiry lands directly in your BGOS Contacts list ready for WhatsApp follow-ups and seasonal offers.
            </p>
          </article>
          <article className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
            <h2 className="text-lg font-bold text-slate-900">Built for Local Discovery Too</h2>
            <p className="mt-2 text-sm leading-relaxed text-slate-600">
              Pair your Instagram bio link with live Google Maps rank tracking, 12-second AI review replies, and verified storefront reviews on one page.
            </p>
          </article>
        </div>

        <div className="mt-14">
          <h2 className="text-center text-2xl font-extrabold text-slate-900">
            Linktree vs. BGOS Questions
          </h2>
          <div className="mx-auto mt-6 max-w-3xl space-y-3">
            {FAQS.map((item) => (
              <div key={item.q} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
                <h3 className="text-sm font-bold text-slate-900">{item.q}</h3>
                <p className="mt-1.5 text-sm leading-relaxed text-slate-600">{item.a}</p>
              </div>
            ))}
          </div>
        </div>
      </section>
    </BgosMarketingShell>
  );
}
