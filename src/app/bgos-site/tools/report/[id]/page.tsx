import { BgosMarketingShell } from '@/components/bgos/bgos-marketing-shell';
import { BgosShareReportActions } from '@/components/bgos/bgos-report-actions';
import { loadSharedBusinessReport } from '@/lib/bgos-public-report';
import { buildBgosPageMetadata } from '@/lib/bgos-marketing-seo';

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return buildBgosPageMetadata({
    title: `Business Growth Report — Powered by BGOS`,
    description: 'Shareable Google Business Profile & Local SEO audit summary powered by BGOS.',
    path: `/tools/report/${id}`,
    noIndex: true,
  });
}

export default async function BgosSharedReportPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const loaded = await loadSharedBusinessReport(id);

  if (loaded.status !== 'ok') {
    return (
      <BgosMarketingShell activePath="/tools" pageName="Shared Report">
        <section className="mx-auto max-w-3xl px-4 py-16 text-center sm:px-6">
          <h1 className="text-2xl font-extrabold text-slate-900">
            {loaded.status === 'expired'
              ? 'This Shared Growth Report Has Expired'
              : 'Shared Growth Report Not Found'}
          </h1>
          <p className="mt-2 text-sm text-slate-600">
            Run a fresh live Google Business Profile audit anytime for free—takes 10 seconds with zero signup.
          </p>
          <a
            href="/tools/gbp-audit"
            className="mt-6 inline-flex rounded-full bg-[#009F50] px-6 py-3 text-sm font-bold text-white hover:bg-emerald-700"
          >
            Run New Free GBP Audit →
          </a>
        </section>
      </BgosMarketingShell>
    );
  }

  const { report } = loaded;
  const reportUrl = `https://bgos.site/tools/report/${report.id}`;

  return (
    <BgosMarketingShell activePath="/tools" pageName={`${report.biz} Growth Report`}>
      <article className="mx-auto max-w-4xl px-4 py-12 sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-6">
          <div>
            <div className="flex flex-wrap items-center gap-2 text-xs font-bold uppercase tracking-wide text-emerald-700">
              <span className="rounded-full bg-emerald-100 px-3 py-0.5 text-emerald-800">
                {report.isLivePlacesData ? 'Live Google Places Snapshot' : 'Public Audit Summary'}
              </span>
              <span className="text-slate-400">
                Generated {report.createdAt.slice(0, 10)} · Expires {report.expiresAt.slice(0, 10)}
              </span>
            </div>
            <h1 className="mt-2 text-3xl font-black tracking-tight text-slate-900">
              {report.biz}
            </h1>
            <p className="mt-1 text-sm text-slate-600">
              {report.category ? `${report.category} · ` : ''}{report.address || report.city}
            </p>
          </div>

          <div className="flex flex-col items-end gap-3">
            <div className="rounded-2xl bg-slate-900 px-5 py-3 text-center text-white">
              <div className="text-3xl font-black text-emerald-400">{report.score}/100</div>
              <div className="text-xs text-slate-300">{report.rankText}</div>
            </div>
            <BgosShareReportActions reportUrl={reportUrl} />
          </div>
        </div>

        {/* Summary KPI Strip */}
        <div className="mt-6 grid gap-3 sm:grid-cols-4">
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="text-[11px] font-bold uppercase text-slate-400">Google Rating</div>
            <div className="mt-1 text-xl font-black text-slate-900">
              {report.rating !== null ? `${report.rating} ★` : 'Not listed'}
            </div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="text-[11px] font-bold uppercase text-slate-400">Total Reviews</div>
            <div className="mt-1 text-xl font-black text-slate-900">
              {report.reviewCount !== null ? report.reviewCount : '0'}
            </div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="text-[11px] font-bold uppercase text-slate-400">Listed Photos</div>
            <div className="mt-1 text-xl font-black text-slate-900">{report.photoCount}</div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="text-[11px] font-bold uppercase text-slate-400">Hours &amp; Website</div>
            <div className="mt-1 text-sm font-bold text-slate-800">
              {report.hasHours ? 'Hours Set' : 'Hours Missing'} ·{' '}
              {report.websiteUri ? 'Site Linked' : 'No Website'}
            </div>
          </div>
        </div>

        {/* Diagnostics */}
        {report.diagnostics.length > 0 && (
          <section className="mt-8">
            <h2 className="text-lg font-extrabold text-slate-900">Profile Findings &amp; Action Plan</h2>
            <div className="mt-4 grid gap-4 md:grid-cols-2">
              {report.diagnostics.map((item) => (
                <div key={item.title} className="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-bold text-slate-900">{item.title}</span>
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                        item.status === 'good'
                          ? 'bg-emerald-100 text-emerald-800'
                          : item.status === 'critical'
                            ? 'bg-rose-100 text-rose-700'
                            : 'bg-amber-100 text-amber-800'
                      }`}
                    >
                      {item.badge}
                    </span>
                  </div>
                  <p className="mt-2 text-xs leading-relaxed text-slate-600">{item.text}</p>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Competitor Sample */}
        {report.competitors.length > 0 && (
          <section className="mt-8">
            <h2 className="text-lg font-extrabold text-slate-900">Nearby Map Pack Benchmark</h2>
            <div className="mt-3 overflow-x-auto rounded-xl border border-slate-200 bg-white">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 uppercase text-slate-500">
                    <th className="p-3">#</th>
                    <th className="p-3">Business</th>
                    <th className="p-3">Rating</th>
                    <th className="p-3">Reviews</th>
                    <th className="p-3">Website</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {report.competitors.map((comp) => (
                    <tr key={`${comp.rank}-${comp.name}`}>
                      <td className="p-3 font-bold text-slate-500">#{comp.rank}</td>
                      <td className="p-3 font-bold text-slate-900">{comp.name}</td>
                      <td className="p-3">{comp.rating !== null ? `${comp.rating} ★` : '—'}</td>
                      <td className="p-3">{comp.reviewCount}</td>
                      <td className="p-3">{comp.hasWebsite ? 'Yes' : 'No'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {/* Conversion CTA & Discreet Attribution */}
        <div className="mt-10 rounded-2xl bg-slate-900 p-6 text-white sm:flex sm:items-center sm:justify-between sm:gap-6 print:hidden">
          <div>
            <div className="text-xs font-bold uppercase tracking-wider text-emerald-400">
              Automate Every Fix Shown Above
            </div>
            <h2 className="mt-1 text-lg font-extrabold">
              Save This Report &amp; Track Rankings Weekly in BGOS
            </h2>
            <p className="mt-1 text-sm text-slate-300">
              Connect Google Business Profile to unlock automated review replies, Geo-Grid rank monitoring, and WhatsApp lead rescue.
            </p>
          </div>
          <a
            href="/app?product=bgos&auth=register&utm_source=shared_report"
            className="mt-4 inline-flex shrink-0 rounded-full bg-[#009F50] px-5 py-2.5 text-sm font-bold text-white hover:bg-emerald-600 sm:mt-0"
          >
            Start 7-Day Free Trial →
          </a>
        </div>

        <footer className="mt-8 border-t border-slate-200 pt-4 text-center text-xs font-semibold text-slate-500">
          Business Growth Report — Powered by BGOS (bgos.site)
        </footer>
      </article>
    </BgosMarketingShell>
  );
}
