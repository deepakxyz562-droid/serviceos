import { BgosMarketingShell } from '@/components/bgos/bgos-marketing-shell';
import { FestivalCalendarBrowserTool } from '@/components/bgos/bgos-growth-hub-tools';
import { buildFestivalMarketingCalendarEntries } from '@/lib/bgos-growth-tools';
import { buildBgosPageMetadata } from '@/lib/bgos-marketing-seo';

export const metadata = buildBgosPageMetadata({
  title: 'Free 365-Day Festival Marketing Calendar & Post Ideas — BGOS',
  description:
    'Plan local offers and social posts all year across Diwali, Holi, Eid, Christmas, New Year, and seasonal celebrations with 242+ curated festival visuals.',
  path: '/tools/festival-marketing-calendar',
});

export default function BgosFestivalCalendarPage() {
  const entries = buildFestivalMarketingCalendarEntries();
  const totalAssets = entries.reduce((sum, item) => sum + item.assetCount, 0);

  return (
    <BgosMarketingShell activePath="/tools" pageName="Festival Marketing Calendar">
      <section className="mx-auto max-w-6xl px-4 py-12 sm:px-6">
        <a href="/tools" className="text-xs font-bold uppercase tracking-wide text-emerald-700 hover:underline">
          ← All Free Growth Hub Tools
        </a>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <span className="rounded-full bg-emerald-100 px-3 py-1 text-xs font-bold uppercase tracking-wide text-emerald-800">
            {entries.length} Celebrations · {totalAssets} Curated Festival Creatives
          </span>
        </div>
        <h1 className="mt-3 text-3xl font-extrabold tracking-tight text-slate-900 sm:text-4xl">
          365-Day Local Business Festival Marketing Calendar
        </h1>
        <p className="mt-2 max-w-3xl text-base text-slate-600">
          Pick your business type, browse upcoming Indian &amp; global celebrations, and copy tailored seasonal campaign captions in one click.
        </p>
        <div className="mt-8">
          <FestivalCalendarBrowserTool entries={entries} />
        </div>
      </section>
    </BgosMarketingShell>
  );
}
