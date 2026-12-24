import { headers } from 'next/headers';
import { BgosMarketingShell } from '@/components/bgos/bgos-marketing-shell';
import { BgosHandleClaimWidget } from '@/components/bgos/bgos-handle-claim-widget';
import {
  buildBgosPlayStoreTrialUrl,
  resolveBgosLandingRegionFromRequestAsync,
} from '@/lib/bgos-landing-locale';
import { buildBgosPageMetadata } from '@/lib/bgos-marketing-seo';

export const metadata = buildBgosPageMetadata({
  title: 'Free Link in Bio with Direct Pay Links, UPI QR & Analytics — BGOS',
  description:
    'Create a free Link in Bio at bgos.site/yourname with Bio Card wallpapers, drag-and-drop links, App Store & social icons, 0% fee pay links & UPI QR, 1-Tap VIP alerts, and CTR analytics.',
  path: '/link-in-bio',
});

export default async function BgosLinkInBioPage({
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
  const starterLabel = isIntl ? '$16/mo' : '₹499/mo';
  const playUrl = buildBgosPlayStoreTrialUrl({ plan: 'free', source: 'link_in_bio', region });

  const LINK_IN_BIO_FEATURES = [
    {
      tag: 'DESIGN & THEMES',
      title: 'Centered Bio Card & Brand Wallpapers',
      body: 'Launch a clean, mobile-first Bio Card with soft gradient or dark themes, wallpapers, circular avatar header, and pill buttons — no designer or code required.',
    },
    {
      tag: 'DRAG & DROP',
      title: 'Re-Order Links + 18 Social & App Icons',
      body: 'Add unlimited links with App Store, Google Play, Huawei AppGallery, Instagram, Threads, YouTube, Spotify, Pinterest, WhatsApp, and Store icons, plus a ⋮ copy/share button on every link.',
    },
    {
      tag: 'DIRECT PAYMENTS',
      title: isIntl ? 'Built-In 0% Fee Direct Pay Links' : 'Built-In UPI QR & App Intent Buttons',
      body: isIntl
        ? 'Accept direct payments via Stripe, Apple Pay, Google Pay, or custom checkout links right inside your bio card with 0% BGOS commission.'
        : 'Collect direct payments via GPay, PhonePe, Paytm, BHIM, or Razorpay links right inside your bio card — settled directly to your UPI ID with zero BGOS commission.',
    },
    {
      tag: 'AUDIENCE CAPTURE',
      title: '1-Tap VIP & Offer Alerts Signup',
      body: isIntl
        ? 'Turn Instagram and YouTube visitors into repeat buyers with a single-field SMS, WhatsApp, or email signup bar that syncs straight into your BGOS CRM.'
        : 'Turn Instagram and YouTube visitors into repeat buyers with a single-field WhatsApp number or email signup bar that syncs straight into your BGOS CRM.',
    },
    {
      tag: 'ANALYTICS & CTR',
      title: 'Views vs. Clicks Chart & Per-Link CTR %',
      body: 'See daily Views vs. Clicks trends, click-through percentages per link, call vs. messaging conversions, and breakdown by traffic source.',
    },
    {
      tag: 'SOCIAL BIO SETUP',
      title: 'Tagged Links for Instagram, Messaging & Maps',
      body: 'Copy ready-to-paste attribution links (?src=ig, ?src=wa, ?src=gbp, ?src=youtube) from the Bio Setup Guide so Analytics tracks every channel accurately.',
    },
  ];

  const SETUP_STEPS = [
    {
      step: '01',
      title: 'Claim bgos.site/yourname Free',
      body: 'Sign up in seconds with no credit card required and choose your clean short link or subdomain.',
    },
    {
      step: '02',
      title: isIntl ? 'Add Links, Socials & Pay Link' : 'Add Links, Socials & UPI ID',
      body: isIntl
        ? 'Drag and drop links for your store, bookings, menus, App Store downloads, social profiles, and direct pay links.'
        : 'Drag and drop links for your store, bookings, menus, App Store downloads, social profiles, and UPI QR.',
    },
    {
      step: '03',
      title: 'Pick Bio Card Theme & Wallpaper',
      body: 'Style your centered Bio Card, toggle custom sections, and preview live mobile rendering before publishing.',
    },
    {
      step: '04',
      title: 'Paste in Instagram, Messaging & Google Bio',
      body: 'Use your tagged ?src= links across Instagram Reels/Stories, WhatsApp, YouTube, and Google Business Profile.',
    },
  ];

  const FAQS = [
    {
      q: 'What is included in a BGOS Link in Bio page?',
      a: 'Every BGOS account includes a hosted bgos.site/yourname link page with customizable themes including Bio Card and wallpapers, unlimited links with drag-and-drop ordering, per-link share buttons, QR code export, and hero social icons.',
    },
    {
      q: isIntl
        ? 'Can customers pay directly from my link in bio?'
        : 'Can customers pay me via UPI directly from my link in bio?',
      a: isIntl
        ? `Yes. On BGOS Starter (${starterLabel}) and above, you can enable direct payment links (Stripe, Apple Pay, Google Pay, or card checkout) inside your bio page with 0% BGOS platform cut.`
        : `Yes. On BGOS Starter (${starterLabel}) and above, you can enable a Direct UPI QR & GPay/PhonePe/Paytm payment modal or external payment URL inside your bio page so payments go directly to your bank via UPI.`,
    },
    {
      q: 'How do I track clicks from Instagram vs. messaging vs. Google Maps?',
      a: 'Inside Studio under QR & Sharing, BGOS provides one-click platform links with ?src=ig, ?src=wa, ?src=gbp, and ?src=youtube alongside a daily Views vs. Clicks chart and per-link CTR percentage.',
    },
  ];

  const softwareSchema = {
    '@context': 'https://schema.org',
    '@type': 'SoftwareApplication',
    name: 'BGOS Link in Bio Builder',
    applicationCategory: 'BusinessApplication',
    operatingSystem: 'Web, Android',
    url: 'https://bgos.site/link-in-bio',
    offers: {
      '@type': 'Offer',
      price: '0',
      priceCurrency: isIntl ? 'USD' : 'INR',
    },
    description: isIntl
      ? 'Free Link in Bio builder for creators, salons, clinics, cafes, and local businesses with Bio Card themes, 0% fee payment links, VIP capture, and click analytics.'
      : 'Free Link in Bio builder for creators, salons, clinics, cafes, and local businesses with Bio Card themes, UPI QR payments, VIP capture, and click analytics.',
  };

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
      activePath="/link-in-bio"
      pageName="Link in Bio"
      extraSchemas={[softwareSchema, faqSchema]}
    >
      <section className="mx-auto max-w-6xl px-4 py-14 sm:px-6">
        <div className="mx-auto max-w-3xl text-center">
          <span className="inline-block rounded-full bg-emerald-100 px-3 py-1 text-xs font-bold uppercase tracking-wide text-emerald-800">
            Free Link in Bio • bgos.site/yourname
          </span>
          <h1 className="mt-3 text-3xl font-extrabold tracking-tight text-slate-900 sm:text-5xl">
            {isIntl
              ? 'One Link in Bio for Your Content, Direct Pay, Bookings & Audience'
              : 'One Link in Bio for Your Content, UPI Pay, Bookings & Audience'}
          </h1>
          <p className="mt-4 text-base text-slate-600 sm:text-lg">
            Share everything from Instagram, WhatsApp, YouTube, Threads, and Google Maps on a fast Bio Card built for creators and local businesses — no Google Business Profile required.
          </p>
          <div className="mt-7">
            <BgosHandleClaimWidget />
          </div>
          <div className="mt-4 flex flex-wrap justify-center gap-3">
            <a
              href={playUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="rounded-full border border-emerald-300 bg-emerald-50 px-5 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
            >
              Or Download App →
            </a>
            <a
              href="/linktree-alternative"
              className="rounded-full border border-slate-300 bg-white px-5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-100"
            >
              Compare BGOS vs. Linktree
            </a>
          </div>
        </div>

        <div className="mt-14 grid gap-6 md:grid-cols-2 lg:grid-cols-3">
          {LINK_IN_BIO_FEATURES.map((feat) => (
            <article key={feat.title} className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
              <span className="inline-block rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-bold tracking-wide text-emerald-700">
                {feat.tag}
              </span>
              <h2 className="mt-3 text-lg font-bold text-slate-900">{feat.title}</h2>
              <p className="mt-2 text-sm leading-relaxed text-slate-600">{feat.body}</p>
            </article>
          ))}
        </div>

        <div className="mt-14 rounded-3xl border border-slate-200 bg-white p-8 shadow-sm">
          <div className="mx-auto max-w-2xl text-center">
            <h2 className="text-2xl font-extrabold text-slate-900">
              How to Set Up Your BGOS Link in Bio in 2 Minutes
            </h2>
            <p className="mt-2 text-sm text-slate-600">
              Update your page once — every bio across Instagram, WhatsApp, YouTube, and Google Maps stays fresh.
            </p>
          </div>
          <div className="mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {SETUP_STEPS.map((s) => (
              <div key={s.step} className="rounded-2xl border border-slate-100 bg-slate-50 p-5">
                <div className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-100 text-xs font-extrabold text-emerald-800">
                  {s.step}
                </div>
                <h3 className="mt-3 text-base font-bold text-slate-900">{s.title}</h3>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-600">{s.body}</p>
              </div>
            ))}
          </div>
        </div>

        <div className="mt-14">
          <h2 className="text-center text-2xl font-extrabold text-slate-900">
            Link in Bio Frequently Asked Questions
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

        <div className="mt-14 rounded-2xl bg-slate-900 p-8 text-center text-white">
          <h2 className="text-2xl font-bold">Start Free at bgos.site/yourname</h2>
          <p className="mt-2 text-sm text-slate-300">
            Keep a Free Link Card forever, or unlock{' '}
            {isIntl ? '0% Fee Pay Links' : 'UPI Pay'}, 1-Tap VIP Capture, AI Reviews &amp; Maps Autopilot from {starterLabel}.
          </p>
          <div className="mt-6 flex flex-wrap justify-center gap-3">
            <a
              href={playUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="rounded-full bg-[#009F50] px-6 py-2.5 text-sm font-semibold text-white hover:bg-emerald-600"
            >
              Create Free Link Card
            </a>
            <a
              href="/pricing"
              className="rounded-full border border-slate-600 px-6 py-2.5 text-sm font-semibold text-white hover:bg-slate-800"
            >
              See Pricing Plans
            </a>
          </div>
        </div>
      </section>
    </BgosMarketingShell>
  );
}
