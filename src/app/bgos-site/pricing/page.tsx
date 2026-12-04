import { BgosMarketingShell } from '@/components/bgos/bgos-marketing-shell';
import { buildBgosPageMetadata } from '@/lib/bgos-marketing-seo';

export const metadata = buildBgosPageMetadata({
  title: 'Pricing — BGOS | Free, Starter, Growth & Business Plans',
  description:
    'Explore BGOS Free Forever, Starter (₹499/mo), Growth (₹1,499/mo), and Business (₹3,999/mo) plans for Google Maps SEO, AI review replies, WhatsApp CRM, and instant bgos.site websites.',
  path: '/pricing',
});

const PLANS = [
  {
    name: 'Free Forever',
    price: '₹0',
    period: '/ month',
    tag: '1 Location',
    note: 'No credit card required',
    features: [
      'Free Bio Card & Link-in-Bio at bgos.site/yourname (wallpapers & QR)',
      'Unlimited links, App Store & social icons + per-link share',
      'Live Google Maps Growth Audit score',
      '1 hosted intake form & QR review collector short link',
    ],
    cta: 'Start Free',
  },
  {
    name: 'Starter',
    price: '₹499',
    period: '/ month',
    tag: '1 Location (₹399/mo annual)',
    note: '7-day free trial included',
    features: [
      'Direct UPI Pay & QR, 1-Tap VIP alerts & Views/Clicks CTR',
      'AI chatbot & unified customer inbox',
      'Unlimited intake forms & appointment booking',
      'Google Business Profile posts, SEO audit & 3×3 geo-grid',
      '200 AI studio images/mo & 1,000 contacts',
    ],
    cta: 'Start 7-Day Free Trial',
  },
  {
    name: 'Growth',
    price: '₹1,499',
    period: '/ month',
    tag: 'Most Popular • Up to 3 Locations',
    note: '₹1,199/mo billed annually',
    featured: true,
    features: [
      'Everything in Starter',
      '1-Tap WhatsApp Business review requests & chat',
      '12-second AI Google review autopilot & owner alerts',
      'Weekly auto-published Google Business offers',
      '600 AI studio images/mo & 10,000 contacts',
    ],
    cta: 'Start 7-Day Free Trial',
  },
  {
    name: 'Business',
    price: '₹3,999',
    period: '/ month',
    tag: 'Multi-Location • Up to 25 Team Seats',
    note: '₹3,199/mo billed annually',
    features: [
      'Everything in Growth',
      'WhatsApp repeat-visit & comeback campaigns',
      '5×5 Live Geo-Grid & competitor rank tracking',
      '2,500 lead credits & 100,000 contacts',
    ],
    cta: 'Start Business Trial',
  },
];

export default function BgosPricingPage() {
  const offerSchema = {
    '@context': 'https://schema.org',
    '@type': 'SoftwareApplication',
    name: 'BGOS Pricing Plans',
    applicationCategory: 'BusinessApplication',
    operatingSystem: 'Web, Android',
    url: 'https://bgos.site/pricing',
    offers: {
      '@type': 'AggregateOffer',
      priceCurrency: 'INR',
      lowPrice: '0',
      highPrice: '3999',
      offerCount: '4',
    },
  };

  return (
    <BgosMarketingShell
      activePath="/pricing"
      pageName="Pricing"
      extraSchemas={[offerSchema]}
    >
      <section className="mx-auto max-w-6xl px-4 py-14 sm:px-6">
        <div className="mx-auto max-w-2xl text-center">
          <span className="inline-block rounded-full bg-emerald-100 px-3 py-1 text-xs font-bold uppercase tracking-wide text-emerald-800">
            Transparent Pricing
          </span>
          <h1 className="mt-3 text-3xl font-extrabold tracking-tight text-slate-900 sm:text-4xl">
            Start Free. Upgrade As Your Business Grows.
          </h1>
          <p className="mt-3 text-base text-slate-600">
            Every plan includes an instant hosted business website at bgos.site/yourname and official Google Business Profile sync. Save 20% with annual billing.
          </p>
        </div>

        <div className="mt-12 grid gap-6 md:grid-cols-2 lg:grid-cols-4">
          {PLANS.map((plan) => (
            <article
              key={plan.name}
              className={`flex flex-col justify-between rounded-2xl border p-6 shadow-sm ${
                plan.featured
                  ? 'border-emerald-500 bg-white ring-2 ring-emerald-500/20'
                  : 'border-slate-200 bg-white'
              }`}
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-lg font-bold text-slate-900">{plan.name}</h2>
                  <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700">
                    {plan.tag}
                  </span>
                </div>
                <div className="mt-4 flex items-baseline gap-1">
                  <span className="text-3xl font-extrabold text-slate-900">{plan.price}</span>
                  <span className="text-sm text-slate-500">{plan.period}</span>
                </div>
                <p className="mt-1 text-xs text-slate-500">{plan.note}</p>

                <ul className="mt-6 space-y-2.5 text-sm text-slate-700">
                  {plan.features.map((feat) => (
                    <li key={feat} className="flex items-start gap-2">
                      <span className="mt-0.5 font-bold text-emerald-600">✓</span>
                      <span>{feat}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <a
                href="/?auth=login"
                className={`mt-8 block w-full rounded-xl px-4 py-2.5 text-center text-sm font-semibold transition-colors ${
                  plan.featured
                    ? 'bg-[#009F50] text-white hover:bg-emerald-700'
                    : 'bg-slate-900 text-white hover:bg-slate-800'
                }`}
              >
                {plan.cta}
              </a>
            </article>
          ))}
        </div>

        <div className="mt-10 rounded-2xl border border-emerald-200 bg-emerald-50/70 p-6 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              Looking for a free Linktree alternative in India?
            </h2>
            <p className="mt-1 text-xs sm:text-sm text-slate-600">
              Keep your Bio Card, wallpapers, unlimited links, and PNG QR free forever on BGOS, or upgrade from ₹499/mo for zero-fee UPI QR &amp; VIP capture.
            </p>
          </div>
          <div className="flex flex-wrap gap-2.5 shrink-0">
            <a
              href="/link-in-bio"
              className="rounded-full bg-white border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50"
            >
              Link in Bio Guide
            </a>
            <a
              href="/linktree-alternative"
              className="rounded-full bg-[#009F50] px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
            >
              BGOS vs. Linktree →
            </a>
          </div>
        </div>
      </section>
    </BgosMarketingShell>
  );
}
