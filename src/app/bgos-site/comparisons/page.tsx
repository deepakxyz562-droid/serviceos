import type { Metadata } from 'next';
import { BGOS_COMPARISON_PAGES } from '@/lib/bgos-marketing-pages';
import { BgosSeoIndexView } from '@/components/bgos/bgos-seo-subpage';

export const metadata: Metadata = {
  title: 'BGOS Comparisons — Compare Google Business & AI Growth Platforms',
  description:
    'See how BGOS compares to Semrush, Paige, Localo, Birdeye, Yext, Moz Local, BrightLocal, and traditional agencies.',
};

export default function BgosComparisonsIndexPage() {
  return (
    <BgosSeoIndexView
      badge="Compare BGOS"
      title="Compare BGOS with Other Local SEO & AI Platforms"
      subtitle="See how BGOS combines Google Business automation, WhatsApp AI Sales, Link-in-Bio, and multi-platform publishing in one workspace."
      items={BGOS_COMPARISON_PAGES}
      basePath="/comparisons"
    />
  );
}
