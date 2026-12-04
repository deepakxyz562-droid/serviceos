import { serializeUrlSet } from '@/lib/sitemap-builder';
import { buildBgosFullSitemapEntries } from '@/lib/bgos-sitemap';
import { serveXmlResponse } from '@/app/sitemap-helpers';

export const revalidate = 3600;

/**
 * Host-aware /sitemap.xml for https://bgos.site (rewritten by src/proxy.ts).
 * Emits all BGOS menu pages and verified published BGOS storefronts directly in <urlset>.
 */
export async function GET() {
  const entries = await buildBgosFullSitemapEntries();
  return serveXmlResponse(
    serializeUrlSet(entries),
    'public, s-maxage=3600, stale-while-revalidate=1800',
  );
}
