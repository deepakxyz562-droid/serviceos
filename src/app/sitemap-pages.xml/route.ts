import { buildPagesSitemap, serializeUrlSet } from '@/lib/sitemap-builder';
import { serveXmlResponse } from '@/app/sitemap-helpers';

export const revalidate = 3600;

/**
 * Menu-wise sitemap for core product, features, pricing, company, and contact pages.
 */
export async function GET() {
  const entries = await buildPagesSitemap();
  return serveXmlResponse(serializeUrlSet(entries));
}
