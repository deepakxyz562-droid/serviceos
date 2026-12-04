import { serializeUrlSet } from '@/lib/sitemap-builder';
import { buildBgosBusinessesSitemapEntries } from '@/lib/bgos-sitemap';
import { serveXmlResponse } from '@/app/sitemap-helpers';

export const revalidate = 3600;

/**
 * Published BGOS business profile pages for https://bgos.site/sitemap-businesses.xml.
 */
export async function GET() {
  const entries = await buildBgosBusinessesSitemapEntries();
  return serveXmlResponse(
    serializeUrlSet(entries),
    'public, s-maxage=3600, stale-while-revalidate=1800',
  );
}
