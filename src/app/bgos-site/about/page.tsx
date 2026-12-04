import { BgosMarketingShell } from '@/components/bgos/bgos-marketing-shell';
import { buildBgosPageMetadata } from '@/lib/bgos-marketing-seo';

export const metadata = buildBgosPageMetadata({
  title: 'About Us — BGOS (Business Growth Operating System)',
  description:
    'BGOS is a Business Growth Operating System by Fieseros built to help local businesses rank higher on Google Maps, manage reviews, and automate customer bookings.',
  path: '/about',
});

export default function BgosAboutPage() {
  return (
    <BgosMarketingShell activePath="/about" pageName="About Us">
      <section className="mx-auto max-w-4xl px-4 py-14 sm:px-6">
        <span className="inline-block rounded-full bg-emerald-100 px-3 py-1 text-xs font-bold uppercase tracking-wide text-emerald-800">
          About BGOS
        </span>
        <h1 className="mt-3 text-3xl font-extrabold tracking-tight text-slate-900 sm:text-4xl">
          Helping Local Businesses Win Local Search &amp; Repeat Customers
        </h1>
        <p className="mt-4 text-base leading-relaxed text-slate-600">
          BGOS (Business Growth Operating System) is built by the Fieseros team so independent storefronts, clinics, salons, restaurants, and service businesses can run the same AI-powered local marketing workflows used by national brands — without complex agency retainers.
        </p>

        <div className="mt-10 grid gap-6 sm:grid-cols-2">
          <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
            <h2 className="text-lg font-bold text-slate-900">Official Google API Integration</h2>
            <p className="mt-2 text-sm leading-relaxed text-slate-600">
              BGOS connects strictly through verified Google OAuth APIs so owners stay in control of review approvals, profile updates, and storefront branding.
            </p>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
            <h2 className="text-lg font-bold text-slate-900">Instant Web Presence</h2>
            <p className="mt-2 text-sm leading-relaxed text-slate-600">
              Every workspace can publish a fast, mobile-friendly business page at bgos.site/yourname complete with booking links, QR codes, reviews, and store timings.
            </p>
          </div>
        </div>

        <div className="mt-10 flex flex-wrap gap-3">
          <a
            href="/features"
            className="rounded-full bg-[#009F50] px-6 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700"
          >
            Explore AI Agents
          </a>
          <a
            href="/contact-us"
            className="rounded-full border border-slate-300 bg-white px-6 py-2.5 text-sm font-semibold text-slate-800 hover:bg-slate-100"
          >
            Contact Our Team
          </a>
        </div>
      </section>
    </BgosMarketingShell>
  );
}
