import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';

export const dynamic = 'force-dynamic';

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS });
}

function normalizeHost(raw: string): string {
  try {
    const withProto = raw.includes('://') ? raw : `https://${raw}`;
    return new URL(withProto).hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return raw.trim().toLowerCase().replace(/^www\./, '');
  }
}

function isOriginAllowed(request: NextRequest, allowedDomains: string[]): boolean {
  if (!Array.isArray(allowedDomains) || allowedDomains.length === 0) return true;
  const origin = request.headers.get('origin') || request.headers.get('referer') || '';
  if (!origin) return true;
  const host = normalizeHost(origin);
  return allowedDomains.some((d) => normalizeHost(d) === host);
}

/**
 * GET /api/public/widget/audit?agencySlug=...
 * Returns public widget configuration + embeddable script snippet for agency lead-gen.
 */
export async function GET(request: NextRequest) {
  try {
    const agencySlug = String(request.nextUrl.searchParams.get('agencySlug') || '').trim();
    if (!agencySlug) {
      return NextResponse.json({ error: 'agencySlug is required' }, { status: 400, headers: CORS_HEADERS });
    }

    const tenant = await db.tenant.findFirst({
      where: { OR: [{ slug: agencySlug }, { publicSlug: agencySlug }] },
      select: { id: true, name: true, slug: true, publicSlug: true, settingsJson: true },
    });

    if (!tenant) {
      return NextResponse.json({ error: 'Agency not found' }, { status: 404, headers: CORS_HEADERS });
    }

    let settings: Record<string, any> = {};
    try {
      settings = JSON.parse(tenant.settingsJson || '{}');
    } catch {}

    const widgetCfg = settings.auditWidget || {};
    const slug = tenant.publicSlug || tenant.slug;
    const allowedDomains: string[] = Array.isArray(widgetCfg.allowedDomains) ? widgetCfg.allowedDomains : [];
    const ctaText = typeof widgetCfg.ctaText === 'string' && widgetCfg.ctaText.trim()
      ? widgetCfg.ctaText.trim()
      : 'Get a full audit';
    const ctaUrl = typeof widgetCfg.ctaUrl === 'string' && widgetCfg.ctaUrl.trim()
      ? widgetCfg.ctaUrl.trim()
      : `https://bgos.site/${slug}`;
    const hideBranding = Boolean(widgetCfg.hideBranding);

    const embedSnippet = `<div id="bgos-audit-widget" data-agency="${slug}"></div>\n<script>\n(function(){\n  var el=document.getElementById("bgos-audit-widget");\n  if(!el)return;\n  el.innerHTML='<form id="bgos-audit-form" style="max-width:420px;font-family:sans-serif;display:grid;gap:8px">'+\n    '<input name="businessName" placeholder="Business Name" required style="padding:10px;border:1px solid #cbd5e1;border-radius:8px"/>'+\n    '<input name="keyword" placeholder="Primary Service / Keyword" required style="padding:10px;border:1px solid #cbd5e1;border-radius:8px"/>'+\n    '<input name="email" type="email" placeholder="Your Email (for full audit)" style="padding:10px;border:1px solid #cbd5e1;border-radius:8px"/>'+\n    '<button type="submit" style="padding:10px 14px;background:#2563eb;color:#fff;border:0;border-radius:8px;font-weight:700;cursor:pointer">${ctaText.replace(/'/g, "\\'")}</button>'+\n    '<div id="bgos-audit-result" style="font-size:13px;color:#0f172a"></div></form>';\n  document.getElementById("bgos-audit-form").onsubmit=function(e){\n    e.preventDefault();\n    var fd=new FormData(e.target);\n    fetch("https://bgos.site/api/public/widget/audit",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({agencySlug:"${slug}",businessName:fd.get("businessName"),keyword:fd.get("keyword"),email:fd.get("email")})})\n      .then(function(r){return r.json()}).then(function(d){document.getElementById("bgos-audit-result").textContent=d.summary||d.error||"Audit ready";});\n  };\n})();\n</script>`;

    return NextResponse.json(
      {
        agencySlug: slug,
        agencyName: tenant.name,
        allowedDomains,
        ctaText,
        ctaUrl,
        hideBranding,
        embedSnippet,
      },
      { headers: CORS_HEADERS },
    );
  } catch (err) {
    console.error('[api/public/widget/audit] GET error:', err);
    return NextResponse.json({ error: 'Failed to load audit widget config' }, { status: 500, headers: CORS_HEADERS });
  }
}

/**
 * POST /api/public/widget/audit
 * Runs a lightweight GBP visibility check for a prospect and captures them as a Lead for the agency.
 */
export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}));
    const agencySlug = String(body.agencySlug || '').trim();
    const businessName = String(body.businessName || '').trim();
    const keyword = String(body.keyword || '').trim();
    const city = String(body.city || '').trim();
    const email = String(body.email || '').trim();
    const phone = String(body.phone || '').trim();

    if (!agencySlug || !businessName || !keyword) {
      return NextResponse.json(
        { error: 'agencySlug, businessName, and keyword are required' },
        { status: 400, headers: CORS_HEADERS },
      );
    }

    const tenant = await db.tenant.findFirst({
      where: { OR: [{ slug: agencySlug }, { publicSlug: agencySlug }] },
      select: { id: true, name: true, slug: true, publicSlug: true, settingsJson: true },
    });

    if (!tenant) {
      return NextResponse.json({ error: 'Agency not found' }, { status: 404, headers: CORS_HEADERS });
    }

    let settings: Record<string, any> = {};
    try {
      settings = JSON.parse(tenant.settingsJson || '{}');
    } catch {}

    const allowedDomains: string[] = Array.isArray(settings.auditWidget?.allowedDomains)
      ? settings.auditWidget.allowedDomains
      : [];
    if (!isOriginAllowed(request, allowedDomains)) {
      return NextResponse.json({ error: 'Domain not authorized for this widget' }, { status: 403, headers: CORS_HEADERS });
    }

    // Optional live Google Places rank check when GOOGLE_MAPS_API_KEY is configured
    let estimatedRank: number | null = null;
    let totalCompetitors = 0;
    const mapsKey = process.env.GOOGLE_MAPS_API_KEY || process.env.GOOGLE_PLACES_API_KEY || '';
    if (mapsKey) {
      try {
        const query = [keyword, city].filter(Boolean).join(' in ');
        const placesRes = await fetch('https://places.googleapis.com/v1/places:searchText', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Goog-Api-Key': mapsKey,
            'X-Goog-FieldMask': 'places.id,places.displayName,places.rating,places.userRatingCount',
          },
          body: JSON.stringify({ textQuery: query, maxResultCount: 20 }),
        });
        if (placesRes.ok) {
          const placesData = (await placesRes.json()) as { places?: Array<{ displayName?: { text?: string } }> };
          const list = Array.isArray(placesData.places) ? placesData.places : [];
          totalCompetitors = list.length;
          const needle = businessName.toLowerCase();
          const idx = list.findIndex((p) => (p.displayName?.text || '').toLowerCase().includes(needle));
          if (idx >= 0) estimatedRank = idx + 1;
        }
      } catch {}
    }

    // Capture prospect into agency Leads CRM when contact info is provided
    let leadId: string | null = null;
    if ((email || phone) && typeof db.lead?.create === 'function') {
      const created = await db.lead
        .create({
          data: {
            tenantId: tenant.id,
            name: businessName,
            email: email || null,
            phone: phone || null,
            source: 'audit_widget',
            status: 'new',
            notes: `Free Audit Widget — Keyword: "${keyword}"${city ? `, City: "${city}"` : ''}${estimatedRank ? `, Rank: #${estimatedRank}` : ''}`,
          },
          select: { id: true },
        })
        .catch(() => null);
      leadId = created?.id || null;
    }

    const ctaUrl =
      (typeof settings.auditWidget?.ctaUrl === 'string' && settings.auditWidget.ctaUrl.trim()) ||
      `https://bgos.site/${tenant.publicSlug || tenant.slug}`;
    const summary = estimatedRank
      ? `${businessName} currently ranks #${estimatedRank} out of ${totalCompetitors} local listings for "${keyword}".`
      : `${businessName} did not appear in the top ${totalCompetitors || 20} results for "${keyword}" — high opportunity to optimize.`;

    return NextResponse.json(
      {
        success: true,
        businessName,
        keyword,
        estimatedRank,
        totalCompetitors,
        leadCaptured: Boolean(leadId),
        ctaUrl,
        summary,
      },
      { headers: CORS_HEADERS },
    );
  } catch (err) {
    console.error('[api/public/widget/audit] POST error:', err);
    return NextResponse.json({ error: 'Audit request failed' }, { status: 500, headers: CORS_HEADERS });
  }
}
