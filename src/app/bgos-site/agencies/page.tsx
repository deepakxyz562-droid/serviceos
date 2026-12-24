import { ArrowRight, BarChart3, Building2, Check, Layers, QrCode, Sparkles } from 'lucide-react';
import { BgosMarketingShell } from '@/components/bgos/bgos-marketing-shell';
import { PartnerLeadForm } from '@/components/bgos/bgos-partner-client';
import { buildBgosPageMetadata } from '@/lib/bgos-marketing-seo';

export const metadata = buildBgosPageMetadata({
  title: 'BGOS for Local SEO & Marketing Agencies — Multi-Location AI Autopilot',
  description:
    'Scale Google Maps rankings, 12-second AI review replies, Geo-Grid reports, bgos.site client pages, and WhatsApp lead capture across 10–100+ client locations.',
  path: '/agencies',
});

const AGENCY_PILLARS = [
  {
    icon: BarChart3,
    title: 'Instant Client Pitch Audits',
    desc: 'Run live Google Business Profile audits & Map Pack checks during sales calls to close retainers in 5 minutes.',
  },
  {
    icon: Sparkles,
    title: '12-Second Bilingual Review Autopilot',
    desc: 'Deliver instant 4–5 star replies and hold 1–3 star escalations for client approval across every location.',
  },
  {
    icon: Layers,
    title: 'Multi-Workspace Agency Switching',
    desc: 'Manage dentists, salons, bakeries, plyshops, and coaching centers with category-adaptive AI playbooks.',
  },
  {
    icon: QrCode,
    title: 'Included Client Bio Cards & Counter QRs',
    desc: 'Hand every retainer client a bgos.site/[brand] mini-site + Smart Stamp Loyalty QR out of the box.',
  },
] as const;

export default function BgosAgenciesPage() {
  return (
    <BgosMarketingShell activePath="/agencies" pageName="BGOS for Agencies">
      <section className="mx-auto max-w-6xl px-4 py-14 sm:px-6">
        <div className="mx-auto max-w-3xl text-center">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-100 px-3 py-1 text-xs font-bold uppercase tracking-wide text-emerald-800">
            <Building2 className="h-3.5 w-3.5" /> Solutions for Agencies
          </span>
          <h1 className="mt-3 text-3xl font-extrabold tracking-tight text-slate-900 sm:text-5xl">
            Deliver 10x More Local Growth Per Client Without Scaling Headcount
          </h1>
          <p className="mt-4 text-base text-slate-600 sm:text-lg">
            Combine Local SEO automation, Geo-Grid rank snapshots, AI review replies, Link-in-Bio client pages, and WhatsApp lead rescue in one agency-ready OS.
          </p>
          <div className="mt-6 flex flex-wrap justify-center gap-3">
            <a
              href="/tools/gbp-audit"
              className="inline-flex items-center gap-2 rounded-full bg-[#009F50] px-6 py-3 text-sm font-bold text-white shadow-sm hover:bg-emerald-700"
            >
              <span>Run Prospect GBP Audit Free</span>
              <ArrowRight className="h-4 w-4" />
            </a>
            <a
              href="/pricing"
              className="inline-flex items-center gap-2 rounded-full border border-slate-300 bg-white px-6 py-3 text-sm font-bold text-slate-800 hover:bg-slate-50"
            >
              <span>Compare Agency Plans</span>
            </a>
          </div>
        </div>

        <div className="mt-12 grid gap-6 md:grid-cols-2">
          {AGENCY_PILLARS.map((item) => {
            const Icon = item.icon;
            return (
              <div key={item.title} className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
                <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
                  <Icon className="h-5 w-5" />
                </span>
                <h2 className="mt-4 text-lg font-extrabold text-slate-900">{item.title}</h2>
                <p className="mt-2 text-sm leading-relaxed text-slate-600">{item.desc}</p>
              </div>
            );
          })}
        </div>

        <div className="mt-12 grid gap-8 lg:grid-cols-2 lg:items-center">
          <div className="rounded-2xl bg-slate-900 p-7 text-white">
            <div className="text-xs font-bold uppercase tracking-wider text-emerald-400">
              Why Agencies Switch to BGOS
            </div>
            <h2 className="mt-2 text-2xl font-extrabold">Replace 5 Separate Subscriptions</h2>
            <ul className="mt-5 space-y-3 text-sm text-slate-200">
              {[
                'No extra charge for client Link-in-Bio / micro-sites at bgos.site',
                'MCP-ready API integrations via /ai-assistants (Claude, ChatGPT, Cursor)',
                'Automatic support for all 4,000+ Google Business Profile categories',
                'Earn 30% recurring commission or wholesale multi-location volume pricing',
              ].map((point) => (
                <li key={point} className="flex items-start gap-2.5">
                  <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
                  <span>{point}</span>
                </li>
              ))}
            </ul>
          </div>

          <PartnerLeadForm
            kind="agency"
            heading="Request Agency Onboarding & Bulk Location Pricing"
            submitLabel="Get Agency Partner Pack"
          />
        </div>
      </section>
    </BgosMarketingShell>
  );
}
