import { ArrowRight, Briefcase, Check, QrCode, Search, Sparkles } from 'lucide-react';
import { BgosMarketingShell } from '@/components/bgos/bgos-marketing-shell';
import { PartnerLeadForm } from '@/components/bgos/bgos-partner-client';
import { buildBgosPageMetadata } from '@/lib/bgos-marketing-seo';

export const metadata = buildBgosPageMetadata({
  title: 'BGOS for Freelancers & Local SEO Consultants — Win Retainers Fast',
  description:
    'Audit local businesses in 15 seconds, pitch live improvement gaps, deliver bgos.site storefronts + QR standees, and automate GBP updates for monthly retainers.',
  path: '/freelancers',
});

export default function BgosFreelancersPage() {
  return (
    <BgosMarketingShell activePath="/freelancers" pageName="BGOS for Freelancers">
      <section className="mx-auto max-w-6xl px-4 py-14 sm:px-6">
        <div className="mx-auto max-w-3xl text-center">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-100 px-3 py-1 text-xs font-bold uppercase tracking-wide text-emerald-800">
            <Briefcase className="h-3.5 w-3.5" /> Solutions for Freelancers
          </span>
          <h1 className="mt-3 text-3xl font-extrabold tracking-tight text-slate-900 sm:text-5xl">
            Turn Local Prospects Into Paying Monthly Retainers in One Meeting
          </h1>
          <p className="mt-4 text-base text-slate-600 sm:text-lg">
            Walk into any clinic, restaurant, salon, or tuition center with a live rank score, ready-to-scan Review QR, and instant bgos.site bio storefront.
          </p>
          <div className="mt-6 flex flex-wrap justify-center gap-3">
            <a
              href="/tools/local-rank-checker"
              className="inline-flex items-center gap-2 rounded-full bg-[#009F50] px-6 py-3 text-sm font-bold text-white shadow-sm hover:bg-emerald-700"
            >
              <span>Check Prospect Map Rank Free</span>
              <ArrowRight className="h-4 w-4" />
            </a>
            <a
              href="/affiliate"
              className="inline-flex items-center gap-2 rounded-full border border-slate-300 bg-white px-6 py-3 text-sm font-bold text-slate-800 hover:bg-slate-50"
            >
              <span>Join 30% Affiliate Program</span>
            </a>
          </div>
        </div>

        <div className="mt-12 grid gap-6 md:grid-cols-3">
          {[
            {
              icon: Search,
              title: '1. Audit Before You Pitch',
              desc: 'Use our free GBP Audit, Category Finder, and Rank Checker right in your browser to highlight real competitor gaps.',
            },
            {
              icon: QrCode,
              title: '2. Hand Them a Tangible Asset Day 1',
              desc: 'Launch their bgos.site/[shop] Bio Card, 0% UPI pay link, and printable Counter Loyalty QR during onboarding.',
            },
            {
              icon: Sparkles,
              title: '3. Automate Weekly Proof',
              desc: 'Keep posts, review replies, and WhatsApp lead follow-ups running continuously from web or mobile.',
            },
          ].map((step) => {
            const Icon = step.icon;
            return (
              <div key={step.title} className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
                <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
                  <Icon className="h-5 w-5" />
                </span>
                <h2 className="mt-4 text-lg font-extrabold text-slate-900">{step.title}</h2>
                <p className="mt-2 text-sm leading-relaxed text-slate-600">{step.desc}</p>
              </div>
            );
          })}
        </div>

        <div className="mt-12 grid gap-8 lg:grid-cols-2 lg:items-center">
          <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-7">
            <h2 className="text-2xl font-extrabold text-slate-900">
              Built for Solo Consultants &amp; Digital Creators
            </h2>
            <ul className="mt-5 space-y-3 text-sm text-slate-700">
              {[
                'Zero coding or WordPress maintenance needed for client mini-sites',
                'Supports both Google-connected storefronts and GBP-free Link-in-Bio creators',
                'Stack 30% recurring affiliate payouts on top of your monthly service fee',
                'Manage everything on iOS, Android, or desktop',
              ].map((line) => (
                <li key={line} className="flex items-start gap-2.5">
                  <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
                  <span>{line}</span>
                </li>
              ))}
            </ul>
          </div>

          <PartnerLeadForm
            kind="freelancer"
            heading="Get the Freelancer Pitch Kit & Partner Code"
            submitLabel="Request Freelancer Kit"
          />
        </div>
      </section>
    </BgosMarketingShell>
  );
}
