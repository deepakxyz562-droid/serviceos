import { BgosMarketingShell } from '@/components/bgos/bgos-marketing-shell';
import { GoogleRatingCalculatorTool } from '@/components/bgos/bgos-growth-hub-tools';
import { buildBgosPageMetadata } from '@/lib/bgos-marketing-seo';

export const metadata = buildBgosPageMetadata({
  title: 'Free Google Rating Calculator — How Many 5-Star Reviews Do You Need?',
  description:
    'Enter your current Google star rating, total reviews, and target score to estimate how many 5-star reviews you need—with risk simulator and shareable goal card.',
  path: '/tools/google-rating-calculator',
});

export default function BgosGoogleRatingCalculatorPage() {
  return (
    <BgosMarketingShell activePath="/tools" pageName="Google Rating Calculator">
      <section className="mx-auto max-w-5xl px-4 py-12 sm:px-6">
        <a href="/tools" className="text-xs font-bold uppercase tracking-wide text-emerald-700 hover:underline">
          ← All Free Growth Hub Tools
        </a>
        <h1 className="mt-3 text-3xl font-extrabold tracking-tight text-slate-900 sm:text-4xl">
          Free Google Rating &amp; 5-Star Review Calculator
        </h1>
        <p className="mt-2 max-w-2xl text-base text-slate-600">
          See how many new 5-star Google reviews are estimated to reach 4.5★, 4.7★, or 4.9★—and share the milestone card with your team or clients.
        </p>
        <div className="mt-8">
          <GoogleRatingCalculatorTool />
        </div>
      </section>
    </BgosMarketingShell>
  );
}
