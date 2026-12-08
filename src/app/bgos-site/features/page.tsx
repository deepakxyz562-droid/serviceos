import { BgosMarketingShell } from '@/components/bgos/bgos-marketing-shell';
import { buildBgosPlayStoreTrialUrl } from '@/lib/bgos-landing-locale';
import { buildBgosPageMetadata } from '@/lib/bgos-marketing-seo';

export const metadata = buildBgosPageMetadata({
  title: 'AI Growth Agents, Free Link in Bio & Storefront Features — BGOS',
  description:
    'Automate Google Maps ranking, 12-second review replies, missed-call SMS & WhatsApp rescue, and launch your free bgos.site/yourname Link in Bio card with 0% fee pay links, VIP alerts & analytics.',
  path: '/features',
});

const CAPABILITIES = [
  {
    title: 'Google Maps 3×3 & 5×5 Geo-Grid Ranker',
    body: 'Track neighborhood-level map pack rankings around your storefront, audit profile gaps, and spot local competitors gaining ground.',
  },
  {
    title: '12-Second AI Review Autopilot',
    body: 'Automatically reply to 4 and 5 star Google reviews in a natural brand voice, or hold sensitive replies for 1-tap owner approval.',
  },
  {
    title: 'Weekly Google Business Profile Posts & Offers',
    body: 'Keep your Google Business listing active with scheduled updates, service highlights, and seasonal offers synced via official Google OAuth.',
  },
  {
    title: 'Smart Link-in-Bio Hub & Booking Page (bgos.site/yourname)',
    body: 'Launch a Bio Card with wallpapers, drag-and-drop links, App Store/Threads/Spotify icons, 0% fee payment links & UPI QR, 1-Tap VIP alerts, QR export, and CTR analytics.',
  },
  {
    title: 'Missed-Call SMS & WhatsApp Rescue + Inbox',
    body: 'Capture enquiries 24/7 with an AI sales receptionist, QR review collectors, and automated SMS or WhatsApp follow-ups.',
  },
  {
    title: 'AI Poster & Visual Marketing Studio',
    body: 'Generate festival greetings, discount posters, and service graphics sized for Google Business, Instagram, and WhatsApp.',
  },
];

export default function BgosFeaturesPage() {
  return (
    <BgosMarketingShell activePath="/features" pageName="AI Agents & Features">
      <section className="mx-auto max-w-6xl px-4 py-14 sm:px-6">
        <div className="mx-auto max-w-3xl text-center">
          <span className="inline-block rounded-full bg-emerald-100 px-3 py-1 text-xs font-bold uppercase tracking-wide text-emerald-800">
            5 AI Growth Agents
          </span>
          <h1 className="mt-3 text-3xl font-extrabold tracking-tight text-slate-900 sm:text-4xl">
            Everything Your Local Business Needs to Grow on Autopilot
          </h1>
          <p className="mt-3 text-base text-slate-600">
            BGOS connects safely through official Google OAuth APIs to turn local searches and WhatsApp messages into confirmed customers.
          </p>
        </div>

        <div className="mt-12 grid gap-6 md:grid-cols-2 lg:grid-cols-3">
          {CAPABILITIES.map((cap) => (
            <article key={cap.title} className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
              <h2 className="text-lg font-bold text-slate-900">{cap.title}</h2>
              <p className="mt-2 text-sm leading-relaxed text-slate-600">{cap.body}</p>
            </article>
          ))}
        </div>

        <div className="mt-12 rounded-2xl bg-slate-900 p-8 text-center text-white">
          <h2 className="text-2xl font-bold">Ready to test BGOS on your own storefront?</h2>
          <p className="mt-2 text-sm text-slate-300">
            Run a free live Google Growth Audit or launch your bgos.site business page in minutes.
          </p>
          <div className="mt-6 flex flex-wrap justify-center gap-3">
            <a
              href={buildBgosPlayStoreTrialUrl({ plan: 'growth', source: 'features_page' })}
              target="_blank"
              rel="noopener noreferrer"
              className="rounded-full bg-[#009F50] px-6 py-2.5 text-sm font-semibold text-white hover:bg-emerald-600"
            >
              Start 7-Day Free Trial
            </a>
            <a
              href="/link-in-bio"
              className="rounded-full border border-slate-600 px-6 py-2.5 text-sm font-semibold text-white hover:bg-slate-800"
            >
              Explore Link in Bio
            </a>
            <a
              href="/pricing"
              className="rounded-full border border-slate-600 px-6 py-2.5 text-sm font-semibold text-white hover:bg-slate-800"
            >
              Compare Plans
            </a>
          </div>
        </div>
      </section>
    </BgosMarketingShell>
  );
}
