import { serializeUrlSet } from '@/lib/sitemap-builder';
import { buildBgosPagesSitemapEntries } from '@/lib/bgos-sitemap';
import { serveXmlResponse } from '@/app/sitemap-helpers';

export const revalidate = 3600;

/**
 * Menu-wise core pages sitemap for https://bgos.site/sitemap-pages.xml.
 */
export async function GET() {
  const xml = serializeUrlSet(buildBgosPagesSitemapEntries());
  return serveXmlResponse(xml, 'public, s-maxage=3600, stale-while-revalidate=1800');
}
