import type { Metadata } from 'next';
import { BgosMarketingShell } from '@/components/bgos/bgos-marketing-shell';
import { buildBgosPageMetadata } from '@/lib/bgos-marketing-seo';

export const metadata: Metadata = buildBgosPageMetadata({
  title: 'Privacy Policy — BGOS (bgos.site)',
  description:
    'Learn how BGOS (bgos.site) collects, uses, and protects your Google Business Profile, WhatsApp, and business account data.',
  path: '/privacy-policy',
});

export default function BgosPrivacyPolicyPage() {
  return (
    <BgosMarketingShell activePath="/privacy-policy" pageName="Privacy Policy">
      <div className="mx-auto max-w-4xl px-4 py-12 sm:px-6">
        <div className="border-b border-slate-200 pb-6">
          <span className="inline-block rounded-full bg-emerald-50 px-3 py-1 text-xs font-bold uppercase tracking-wide text-emerald-800">
            BGOS Privacy
          </span>
          <h1 className="mt-3 text-3xl font-extrabold tracking-tight text-slate-900 sm:text-4xl">
            BGOS Privacy Policy
          </h1>
          <p className="mt-2 text-sm text-slate-500">
            Effective Date: December 2026 · Domain: bgos.site
          </p>
        </div>

        <div className="mt-8 space-y-8 text-sm leading-relaxed text-slate-700">
          <section className="space-y-2">
            <h2 className="text-lg font-bold text-slate-900">1. Information We Collect</h2>
            <p>
              When you register for BGOS or connect your business profiles, we collect account details
              (name, email address, phone number), workspace business profile data (business name,
              address, category, hours, photos, and public page links), and connected channel tokens
              strictly required to operate the features you enable.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-lg font-bold text-slate-900">2. Google API Services User Data Policy</h2>
            <p>
              BGOS&apos;s use and transfer to any other app of information received from Google APIs
              adheres to the{' '}
              <a
                href="https://developers.google.com/terms/api-services-user-data-policy"
                target="_blank"
                rel="noopener noreferrer"
                className="font-semibold text-emerald-700 underline"
              >
                Google API Services User Data Policy
              </a>
              , including the Limited Use requirements. We only access your Google Business Profile
              locations, reviews, posts, and performance metrics to display analytics inside your
              workspace and publish replies/posts approved or configured by you.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-lg font-bold text-slate-900">3. How We Use &amp; Protect Data</h2>
            <p>
              Data is encrypted in transit (HTTPS/TLS) and isolated per tenant workspace. We do not
              sell personal data or customer lists to third parties. Public free-tool lookups on{' '}
              <code className="rounded bg-slate-100 px-1.5 py-0.5">/tools</code> compute metrics
              solely for your requested report without exposing private owner credentials.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-lg font-bold text-slate-900">4. Your Rights &amp; Data Deletion</h2>
            <p>
              You can disconnect Google/Meta integrations, export customer/lead records from Settings →
              Data Management, or request full account and workspace deletion at any time by
              emailing{' '}
              <a href="mailto:support@bgos.site" className="font-semibold text-emerald-700 underline">
                support@bgos.site
              </a>{' '}
              or contacting us at{' '}
              <a href="/contact-us" className="font-semibold text-emerald-700 underline">
                bgos.site/contact-us
              </a>
              .
            </p>
          </section>
        </div>
      </div>
    </BgosMarketingShell>
  );
}
