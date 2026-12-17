import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { BGOS_FEATURE_PAGES, findFeatureBySlug } from '@/lib/bgos-marketing-pages';
import { BgosSeoDetailView } from '@/components/bgos/bgos-seo-subpage';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const entry = findFeatureBySlug(slug);
  if (!entry) return { title: 'Feature — BGOS' };
  return { title: `${entry.title} — BGOS`, description: entry.subtitle };
}

export default async function BgosFeatureDetailPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const entry = findFeatureBySlug(slug);
  if (!entry) notFound();

  return (
    <BgosSeoDetailView
      entry={entry}
      backHref="/features"
      backLabel="All Features"
      related={BGOS_FEATURE_PAGES.filter((p) => p.slug !== slug)}
      relatedBasePath="/features"
    />
  );
}
