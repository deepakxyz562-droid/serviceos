import { serializeXmlSitemapIndex } from '@/lib/sitemap-builder';
import { getBgosSitemapIndexEntries } from '@/lib/bgos-sitemap';
import { serveXmlResponse } from '@/app/sitemap-helpers';

export const revalidate = 3600;

/**
 * Host-aware /sitemap.xml index for https://bgos.site (rewritten by src/proxy.ts).
 */
export async function GET() {
  const xml = serializeXmlSitemapIndex(getBgosSitemapIndexEntries());
  return serveXmlResponse(xml, 'public, s-maxage=3600, stale-while-revalidate=1800');
}
