import { NextRequest, NextResponse } from 'next/server';
import { getBgosPublicBusinessProfile } from '@/lib/bgos-public-business';
import {
  normalizeFaviconSize,
  renderBusinessFaviconImage,
} from '@/lib/bgos/business-favicon';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * GET /api/bgos/favicon/[slug]
 * Generates a white-label favicon or Apple touch icon from a subscriber business's logo
 * or a branded monogram fallback derived from its business name and accent color.
 */
export async function GET(
  request: NextRequest,
  context: { params: Promise<{ slug: string }> },
) {
  const { slug } = await context.params;
  const search = request.nextUrl.searchParams;
  const size = normalizeFaviconSize(search.get('size'));
  const opaque = search.get('opaque') === '1' || size === 180;
  const format = search.get('format') === 'svg' ? 'svg' : 'png';

  let profile = null;
  try {
    profile = await getBgosPublicBusinessProfile(slug);
  } catch {
    profile = null;
  }

  const isPublished = Boolean(profile && profile.pageVisibility.published !== false);
  const rendered = await renderBusinessFaviconImage({
    slug,
    businessName: isPublished ? profile?.businessName : null,
    logoUrl: isPublished ? profile?.logoUrl : null,
    accentColor: isPublished ? profile?.accentColor : '#059669',
    size,
    format,
    opaque,
  });

  return new NextResponse(new Uint8Array(rendered.body), {
    status: 200,
    headers: {
      'Content-Type': rendered.contentType,
      'Cache-Control': isPublished
        ? 'public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800'
        : 'public, max-age=300',
      'X-Robots-Tag': 'noindex',
      'X-Favicon-Source': rendered.source,
    },
  });
}
