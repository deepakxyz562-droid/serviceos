import { NextResponse } from 'next/server';

export const revalidate = 3600;

/**
 * Host-aware robots.txt for https://bgos.site (rewritten by src/proxy.ts).
 */
export async function GET() {
  const body = [
    'User-Agent: *',
    'Allow: /',
    'Disallow: /api/',
    'Disallow: /app/',
    'Disallow: /b/',
    'Disallow: /login',
    'Disallow: /open',
    'Disallow: /auth',
    'Disallow: /checkout',
    'Disallow: /pay',
    'Disallow: /portal/',
    'Disallow: /accept-invite',
    'Disallow: /*/book',
    '',
    'Host: https://bgos.site',
    'Sitemap: https://bgos.site/sitemap.xml',
    'Sitemap: https://bgos.site/sitemap-pages.xml',
    'Sitemap: https://bgos.site/sitemap-businesses.xml',
    '',
  ].join('\n');

  return new NextResponse(body, {
    status: 200,
    headers: {
      'Content-Type': 'text/plain; charset=UTF-8',
      'Cache-Control': 'public, max-age=14400, must-revalidate',
    },
  });
}
