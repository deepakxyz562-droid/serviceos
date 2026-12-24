import { Award, Check, Sparkles } from 'lucide-react';
import { BgosMarketingShell } from '@/components/bgos/bgos-marketing-shell';
import { AffiliateProgramWorkbench } from '@/components/bgos/bgos-partner-client';
import { buildBgosPageMetadata } from '@/lib/bgos-marketing-seo';

export const metadata = buildBgosPageMetadata({
  title: 'BGOS Affiliate Program — Earn 30% Recurring Commission',
  description:
    'Join the BGOS Partner & Affiliate Program. Earn 30% recurring revenue referring local businesses, agencies, and Link-in-Bio creators.',
  path: '/affiliate',
});

export default function BgosAffiliatePage() {
  return (
    <BgosMarketingShell activePath="/affiliate" pageName="BGOS Affiliate Program">
      <section className="mx-auto max-w-6xl px-4 py-14 sm:px-6">
        <div className="mx-auto max-w-3xl text-center">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-100 px-3 py-1 text-xs font-bold uppercase tracking-wide text-emerald-800">
            <Award className="h-3.5 w-3.5" /> 30% Recurring Partner Program
          </span>
          <h1 className="mt-3 text-3xl font-extrabold tracking-tight text-slate-900 sm:text-5xl">
            Earn 30% Recurring Commission Sharing BGOS
          </h1>
          <p className="mt-4 text-base text-slate-600 sm:text-lg">
            Share our free Google Business Audit, Review QR Generator, or Link-in-Bio Claim tool—and earn recurring revenue every month a referred business upgrades.
          </p>
        </div>

        <div className="mt-10">
          <AffiliateProgramWorkbench />
        </div>

        <div className="mt-12 grid gap-6 md:grid-cols-3">
          {[
            {
              title: 'Free Tools Convert Warm Leads',
              desc: 'Link directly to /tools/gbp-audit?ref=yourcode or /link-in-bio so prospects experience value in 10 seconds before signing up.',
            },
            {
              title: 'Made for Global & Indian SMBs',
              desc: 'Works for Google Maps businesses AND non-GBP creators wanting a custom bgos.site/name storefront with 0% UPI links.',
            },
            {
              title: '30% Lifetime Monthly Share',
              desc: 'Earn recurring commissions as your clients stay subscribed on monthly or annual Starter, Growth, and Agency tiers.',
            },
          ].map((card) => (
            <div key={card.title} className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
              <div className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-emerald-700">
                <Sparkles className="h-3.5 w-3.5" /> Partner Benefit
              </div>
              <h2 className="mt-2 text-lg font-extrabold text-slate-900">{card.title}</h2>
              <p className="mt-2 text-sm leading-relaxed text-slate-600">{card.desc}</p>
            </div>
          ))}
        </div>

        <div className="mt-10 rounded-2xl border border-slate-200 bg-white p-6">
          <h2 className="text-lg font-extrabold text-slate-900">Who Thrives as a BGOS Partner?</h2>
          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4 text-sm text-slate-700">
            {[
              'Local SEO & Google Ads Agencies',
              'Web Designers & WordPress Builders',
              'YouTube, Reels & Business Educators',
              'POS, Billing & Retail Software Consultants',
            ].map((who) => (
              <div key={who} className="flex items-center gap-2 rounded-xl bg-slate-50 p-3">
                <Check className="h-4 w-4 shrink-0 text-emerald-600" />
                <span className="font-semibold">{who}</span>
              </div>
            ))}
          </div>
        </div>
      </section>
    </BgosMarketingShell>
  );
}
