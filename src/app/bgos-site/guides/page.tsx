import type { Metadata } from 'next';
import { BGOS_GUIDE_PAGES } from '@/lib/bgos-marketing-pages';
import { BgosSeoIndexView } from '@/components/bgos/bgos-seo-subpage';

export const metadata: Metadata = {
  title: 'BGOS Guides & Resources — Google Maps SEO, Reviews & MCP',
  description:
    'Step-by-step guides for replying to Google reviews, checking local rank, and connecting AI assistants via BGOS MCP.',
};

export default function BgosGuidesIndexPage() {
  return (
    <BgosSeoIndexView
      badge="Guides & Resources"
      title="BGOS Local SEO, Review & AI Integration Guides"
      subtitle="Actionable playbooks for Google Business Profile growth, WhatsApp automation, and Social Media MCP."
      items={BGOS_GUIDE_PAGES}
      basePath="/guides"
    />
  );
}
