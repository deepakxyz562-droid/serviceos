import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';

export const dynamic = 'force-dynamic';

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Cache-Control': 'public, max-age=300',
};

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS });
}

function buildOpeningHours(settings: Record<string, any>): Array<Record<string, unknown>> {
  const hours = settings.businessHours;
  if (!hours || typeof hours !== 'object') return [];
  const specs: Array<Record<string, unknown>> = [];
  for (const [day, cfg] of Object.entries(hours)) {
    const c = cfg as Record<string, any> | null;
    if (!c || c.open === false || c.closed === true) continue;
    const opens = c.openTime || c.open || '09:00';
    const closes = c.closeTime || c.close || '18:00';
    specs.push({
      '@type': 'OpeningHoursSpecification',
      dayOfWeek: day.charAt(0).toUpperCase() + day.slice(1).toLowerCase(),
      opens,
      closes,
    });
  }
  return specs;
}

/**
 * GET /api/public/schema/[slug]
 * Live LocalBusiness JSON-LD endpoint for external websites (WordPress, Webflow, Shopify, custom HTML).
 * Automatically reflects updates to GBP hours, phone, address, services, and rating.
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ slug: string }> },
) {
  try {
    const { slug } = await params;
    const cleanSlug = decodeURIComponent(slug || '').trim();
    if (!cleanSlug) {
      return NextResponse.json({ error: 'Missing slug' }, { status: 400, headers: CORS_HEADERS });
    }

    const tenant = await db.tenant.findFirst({
      where: {
        OR: [{ slug: cleanSlug }, { publicSlug: cleanSlug }],
      },
      include: {
        brandProfile: true,
      },
    });

    if (!tenant) {
      return NextResponse.json({ error: 'Business not found' }, { status: 404, headers: CORS_HEADERS });
    }

    let settings: Record<string, any> = {};
    try {
      settings = JSON.parse(tenant.settingsJson || '{}');
    } catch {}

    let socialLinks: string[] = [];
    try {
      const parsedLinks = JSON.parse(tenant.socialLinksJson || '{}');
      socialLinks = Object.values(parsedLinks).filter(
        (v): v is string => typeof v === 'string' && v.startsWith('http'),
      );
    } catch {}

    const services = typeof db.service?.findMany === 'function'
      ? await db.service
          .findMany({
            where: { tenantId: tenant.id, isActive: true },
            select: { name: true, description: true, basePrice: true },
            take: 25,
          })
          .catch(() => [])
      : [];

    const businessName =
      settings.activeGbpTitle ||
      tenant.brandProfile?.businessName ||
      tenant.name;
    const websiteUrl =
      settings.locationWebsite ||
      tenant.website ||
      `https://bgos.site/${tenant.publicSlug || tenant.slug}`;

    const schema: Record<string, unknown> = {
      '@context': 'https://schema.org',
      '@type': 'LocalBusiness',
      '@id': `${websiteUrl.replace(/\/$/, '')}/#localbusiness`,
      name: businessName,
      description: settings.aboutBusiness || tenant.seoDescription || undefined,
      url: websiteUrl,
      telephone: settings.communicationPhone || tenant.phone || undefined,
      image: tenant.logo || undefined,
      address: (settings.activeGbpAddress || tenant.address || tenant.city)
        ? {
            '@type': 'PostalAddress',
            streetAddress: settings.activeGbpAddress || tenant.address || undefined,
            addressLocality: settings.activeGbpCity || tenant.city || undefined,
            addressCountry: tenant.country || undefined,
          }
        : undefined,
      openingHoursSpecification: buildOpeningHours(settings),
      sameAs: socialLinks.length > 0 ? socialLinks : undefined,
      ...(tenant.reviewCount > 0 && tenant.rating > 0
        ? {
            aggregateRating: {
              '@type': 'AggregateRating',
              ratingValue: Number(tenant.rating).toFixed(1),
              reviewCount: tenant.reviewCount,
            },
          }
        : {}),
      ...(services.length > 0
        ? {
            hasOfferCatalog: {
              '@type': 'OfferCatalog',
              name: 'Services',
              itemListElement: services.map((s) => ({
                '@type': 'Offer',
                itemOffered: {
                  '@type': 'Service',
                  name: s.name,
                  ...(s.description ? { description: s.description } : {}),
                },
              })),
            },
          }
        : {}),
    };

    const format = request.nextUrl.searchParams.get('format');
    if (format === 'snippet') {
      const endpointUrl = `https://bgos.site/api/public/schema/${encodeURIComponent(tenant.publicSlug || tenant.slug)}`;
      const snippet = `<script>\nfetch("${endpointUrl}")\n  .then(function(r){return r.json()})\n  .then(function(data){\n    var s=document.createElement("script");\n    s.type="application/ld+json";\n    s.textContent=JSON.stringify(data);\n    document.head.appendChild(s);\n  });\n</script>`;
      return NextResponse.json(
        { slug: tenant.publicSlug || tenant.slug, endpointUrl, snippet, schema },
        { headers: CORS_HEADERS },
      );
    }

    return NextResponse.json(schema, {
      headers: {
        ...CORS_HEADERS,
        'Content-Type': 'application/ld+json; charset=utf-8',
      },
    });
  } catch (err) {
    console.error('[api/public/schema] GET error:', err);
    return NextResponse.json({ error: 'Failed to generate schema' }, { status: 500, headers: CORS_HEADERS });
  }
}
