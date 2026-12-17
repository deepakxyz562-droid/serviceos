import type { Metadata } from 'next';
import { BGOS_GUIDE_PAGES, findGuideBySlug } from '@/lib/bgos-marketing-pages';
import { BgosSeoDetailView } from '@/components/bgos/bgos-seo-subpage';

export const metadata: Metadata = {
  title: 'BGOS AI Assistants — Connect Claude, ChatGPT, Cursor & Grok',
  description:
    'Schedule and publish social media and Google Business posts directly from AI assistants using BGOS Social Media MCP.',
};

export default function BgosAiAssistantsPage() {
  const entry = findGuideBySlug('ai-assistants')!;
  return (
    <BgosSeoDetailView
      entry={entry}
      backHref="/guides"
      backLabel="All Guides"
      related={BGOS_GUIDE_PAGES.filter((p) => p.slug !== 'ai-assistants')}
      relatedBasePath="/guides"
    />
  );
}
