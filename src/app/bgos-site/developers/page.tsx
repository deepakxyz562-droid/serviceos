import type { Metadata } from 'next';
import { BGOS_GUIDE_PAGES, findGuideBySlug } from '@/lib/bgos-marketing-pages';
import { BgosSeoDetailView } from '@/components/bgos/bgos-seo-subpage';

export const metadata: Metadata = {
  title: 'BGOS Developers — Social Media MCP & REST API',
  description:
    'Connect Claude, ChatGPT, Cursor, Hermes, Muse, and Grok to BGOS Social Media MCP and REST API.',
};

export default function BgosDevelopersPage() {
  const entry = findGuideBySlug('developers')!;
  return (
    <BgosSeoDetailView
      entry={entry}
      backHref="/guides"
      backLabel="All Guides"
      related={BGOS_GUIDE_PAGES.filter((p) => p.slug !== 'developers')}
      relatedBasePath="/guides"
    />
  );
}
