import type { Metadata } from 'next';
import { BgosMarketingShell } from '@/components/bgos/bgos-marketing-shell';
import { buildBgosPageMetadata } from '@/lib/bgos-marketing-seo';

export const metadata: Metadata = buildBgosPageMetadata({
  title: 'Terms of Service — BGOS (bgos.site)',
  description:
    'Terms of Service governing use of BGOS (Business Growth Operating System) at bgos.site, including Google Business Profile sync, AI tools, WhatsApp lead tools, and subscriptions.',
  path: '/terms-of-service',
});

export default function BgosTermsOfServicePage() {
  return (
    <BgosMarketingShell activePath="/terms-of-service" pageName="Terms of Service">
      <div className="mx-auto max-w-4xl px-4 py-12 sm:px-6">
        <div className="border-b border-slate-200 pb-6">
          <span className="inline-block rounded-full bg-emerald-50 px-3 py-1 text-xs font-bold uppercase tracking-wide text-emerald-800">
            BGOS Legal
          </span>
          <h1 className="mt-3 text-3xl font-extrabold tracking-tight text-slate-900 sm:text-4xl">
            BGOS Terms of Service
          </h1>
          <p className="mt-2 text-sm text-slate-500">
            Effective Date: December 2026 · Platform: BGOS (bgos.site)
          </p>
        </div>

        <div className="mt-8 space-y-8 text-sm leading-relaxed text-slate-700">
          <section className="space-y-2">
            <h2 className="text-lg font-bold text-slate-900">1. Acceptance of Terms</h2>
            <p>
              By accessing or using BGOS (&ldquo;Business Growth OS&rdquo;, available at{' '}
              <strong>https://bgos.site</strong> and its mobile applications), you agree to be
              bound by these Terms of Service and our{' '}
              <a href="/privacy-policy" className="font-semibold text-emerald-700 underline">
                Privacy Policy
              </a>
              . If you represent a business or agency, you confirm you are authorized to accept
              these Terms on its behalf.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-lg font-bold text-slate-900">2. BGOS Services &amp; Capabilities</h2>
            <p>
              BGOS provides local business visibility software, including free SEO and QR utilities,
              instant business pages at <code className="rounded bg-slate-100 px-1.5 py-0.5">bgos.site/yourname</code>,
              Google Business Profile management and AI review response drafts, social post creation,
              and WhatsApp customer workflows.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-lg font-bold text-slate-900">3. Plans, Free Trial &amp; Billing</h2>
            <p>
              BGOS offers a Free Forever Bio Card tier as well as paid plans (Starter, Growth, and
              Business) with a 7-day free trial for eligible new workspaces. Promotional introductory
              offers (such as the ₹111/month 3-month starter intro offer in India, renewing at the
              regular ₹499/month Starter rate) apply according to the terms displayed at checkout.
              Subscriptions auto-renew unless cancelled prior to the renewal date in Settings →
              Billing or via Apple App Store / Google Play where purchased.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-lg font-bold text-slate-900">4. Google Business Profile &amp; Third-Party APIs</h2>
            <p>
              Connecting your Google Business Profile, Instagram, Facebook, or WhatsApp Business
              account authorizes BGOS solely to read and update listing data, posts, messages, and
              review responses on your behalf. BGOS does not guarantee specific Google Maps ranking
              positions or manipulate customer reviews; review prompts must comply with Google
              Business Profile and Meta policies.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-lg font-bold text-slate-900">5. Acceptable Use &amp; Business Content</h2>
            <p>
              You retain ownership of all business profiles, logos, photos, review replies, and
              customer records you upload. You agree not to send unsolicited spam messages, post
              unlawful content, or impersonate another business.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-lg font-bold text-slate-900">6. Limitation of Liability &amp; Contact</h2>
            <p>
              To the maximum extent permitted by law, BGOS is provided &ldquo;as is&rdquo; and
              liability is limited to the fees paid by you in the preceding 12 months. For billing
              or legal inquiries, email{' '}
              <a href="mailto:support@bgos.site" className="font-semibold text-emerald-700 underline">
                support@bgos.site
              </a>{' '}
              or reach us via the{' '}
              <a href="/contact-us" className="font-semibold text-emerald-700 underline">
                BGOS Contact Page
              </a>
              .
            </p>
          </section>
        </div>
      </div>
    </BgosMarketingShell>
  );
}
