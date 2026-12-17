import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { BGOS_COMPARISON_PAGES, findComparisonBySlug } from '@/lib/bgos-marketing-pages';
import { BgosSeoDetailView } from '@/components/bgos/bgos-seo-subpage';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const entry = findComparisonBySlug(slug);
  if (!entry) return { title: 'Comparison — BGOS' };
  return { title: `${entry.title} — BGOS`, description: entry.subtitle };
}

export default async function BgosComparisonDetailPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const entry = findComparisonBySlug(slug);
  if (!entry) notFound();

  return (
    <BgosSeoDetailView
      entry={entry}
      backHref="/comparisons"
      backLabel="All Comparisons"
      related={BGOS_COMPARISON_PAGES.filter((p) => p.slug !== slug)}
      relatedBasePath="/comparisons"
    />
  );
}
