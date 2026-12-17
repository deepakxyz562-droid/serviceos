import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { BGOS_GUIDE_PAGES, findGuideBySlug } from '@/lib/bgos-marketing-pages';
import { BgosSeoDetailView } from '@/components/bgos/bgos-seo-subpage';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const entry = findGuideBySlug(slug);
  if (!entry) return { title: 'Guide — BGOS' };
  return { title: `${entry.title} — BGOS`, description: entry.subtitle };
}

export default async function BgosGuideDetailPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const entry = findGuideBySlug(slug);
  if (!entry) notFound();

  return (
    <BgosSeoDetailView
      entry={entry}
      backHref="/guides"
      backLabel="All Guides"
      related={BGOS_GUIDE_PAGES.filter((p) => p.slug !== slug)}
      relatedBasePath="/guides"
    />
  );
}
