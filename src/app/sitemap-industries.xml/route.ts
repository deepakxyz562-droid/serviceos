import { buildIndustriesSitemap, serializeUrlSet } from '@/lib/sitemap-builder';
import { serveXmlResponse } from '@/app/sitemap-helpers';

export const revalidate = 3600;

/**
 * Menu-wise sitemap for industry software pages, marketplace hub, and city/industry browse pages.
 */
export async function GET() {
  const entries = await buildIndustriesSitemap();
  return serveXmlResponse(serializeUrlSet(entries));
}
