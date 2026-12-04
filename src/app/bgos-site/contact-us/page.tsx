import { BgosMarketingShell } from '@/components/bgos/bgos-marketing-shell';
import { buildBgosPageMetadata } from '@/lib/bgos-marketing-seo';

export const metadata = buildBgosPageMetadata({
  title: 'Contact Us — BGOS Support & Onboarding',
  description:
    'Contact BGOS support at support@bgos.site for onboarding assistance, multi-location plans, Google Business Profile setup, or billing inquiries.',
  path: '/contact-us',
});

export default function BgosContactPage() {
  return (
    <BgosMarketingShell activePath="/contact-us" pageName="Contact Us">
      <section className="mx-auto max-w-4xl px-4 py-14 sm:px-6">
        <span className="inline-block rounded-full bg-emerald-100 px-3 py-1 text-xs font-bold uppercase tracking-wide text-emerald-800">
          Customer Support
        </span>
        <h1 className="mt-3 text-3xl font-extrabold tracking-tight text-slate-900 sm:text-4xl">
          Contact BGOS Support &amp; Sales
        </h1>
        <p className="mt-3 text-base text-slate-600">
          Need help connecting your Google Business Profile, migrating multi-location outlets, or setting up your bgos.site page? Reach our team directly.
        </p>

        <div className="mt-10 grid gap-6 sm:grid-cols-2">
          <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
            <h2 className="text-lg font-bold text-slate-900">Email Support</h2>
            <p className="mt-2 text-sm text-slate-600">
              For account, Google Business Profile sync, or billing questions:
            </p>
            <a
              href="mailto:support@bgos.site"
              className="mt-3 inline-block text-base font-bold text-emerald-700 hover:underline"
            >
              support@bgos.site
            </a>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
            <h2 className="text-lg font-bold text-slate-900">Live Onboarding &amp; Trial</h2>
            <p className="mt-2 text-sm text-slate-600">
              Start your 7-day free trial or run an instant Google Growth Audit on your business:
            </p>
            <a
              href="/?auth=login"
              className="mt-4 inline-flex rounded-full bg-[#009F50] px-5 py-2 text-sm font-semibold text-white hover:bg-emerald-700"
            >
              Launch BGOS Workspace
            </a>
          </div>
        </div>
      </section>
    </BgosMarketingShell>
  );
}
