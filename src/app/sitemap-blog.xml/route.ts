import { buildBlogSitemap, serializeUrlSet } from '@/lib/sitemap-builder';
import { serveXmlResponse } from '@/app/sitemap-helpers';

export const revalidate = 3600;

/**
 * Menu-wise sitemap for /blog and all blog articles.
 */
export async function GET() {
  const entries = await buildBlogSitemap();
  return serveXmlResponse(serializeUrlSet(entries));
}
