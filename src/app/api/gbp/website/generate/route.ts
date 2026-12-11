import { extractLocationRef } from '@/lib/social/adapters/googlebusiness';
import { NextRequest, NextResponse } from 'next/server';
import { getAuthUser } from '@/lib/auth';
import { db } from '@/lib/db';
import { prepareGoogleAccount } from '@/lib/social/google-account-helper';
import { logActivity } from '@/lib/activity-log';
import { cleanRepeatedServiceWords } from '@/lib/bgos-business-sanitizers';

export const dynamic = 'force-dynamic';

/**
 * POST /api/gbp/website/generate
 * 1-Click Google Business Website Generator:
 * Builds an SEO-optimized public business hub for the tenant and synchronizes
 * the resulting live URL to Google Business Profile (websiteUri) on Google Maps.
 */
export async function POST(request: NextRequest) {
  try {
    const user = await getAuthUser(request);
    if (!user || !user.tenantId) {
      return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
    }

    const body = await request.json().catch(() => ({}));
    if(!body||typeof body!=='object'||Array.isArray(body))return NextResponse.json({error:'Send a JSON object'},{status:400});
    const { syncToGoogle = true, template, accentColor } = body;
    const allowedTemplates = ['clean', 'elegant', 'bold', 'warm', 'direct', 'gallery', 'original'];
    const resolvedTemplate =
      typeof template === 'string' && allowedTemplates.includes(template.toLowerCase())
        ? template.toLowerCase()
        : undefined;
    const resolvedAccent =
      typeof accentColor === 'string' && /^#[0-9a-f]{6}$/i.test(accentColor.trim())
        ? accentColor.trim()
        : undefined;

    const tenant = await db.tenant.findUnique({
      where: { id: user.tenantId },
      include: {
        brandProfile: true,
        socialAccounts: {
          where: { platform: 'googlebusiness', isActive: true },
          take: 1,
        },
      },
    });

    if (!tenant) {
      return NextResponse.json({ error: 'Tenant not found' }, { status: 404 });
    }

    // Ensure slug is clean and publicProfileEnabled is true
    const slug = tenant.slug || tenant.name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    const websiteUrl = `https://${slug}.bgos.site`;

    const { getTenantSeoContext } = await import('@/lib/gbp/seo-context');
    const { revalidatePublicBusiness } = await import('@/lib/public-business');
    const { submitTenantUrlToIndexNow } = await import('@/lib/indexnow');

    const tenantMeta = await db.tenant
      .findUnique({
        where: { id: user.tenantId },
        select: {
          website: true,
          industry: true,
          city: true,
          seoTitle: true,
          seoDescription: true,
          faqsJson: true,
        },
      })
      .catch(() => null);
    const { isFieserosHostedUrl } = await import('@/lib/seo/presence-mode');
    const previousWebsiteUrl = tenantMeta?.website || null;

    // Detect if user already has an established custom website in tenant, booking settings, or Google Business Profile
    let existingCustomWebsite: string | null = null;
    if (tenantMeta?.website && !isFieserosHostedUrl(tenantMeta.website)) {
      existingCustomWebsite = tenantMeta.website.trim();
    } else if (tenant.website && !isFieserosHostedUrl(tenant.website)) {
      existingCustomWebsite = tenant.website.trim();
    } else {
      try {
        const parsedSettings = JSON.parse(tenant.settingsJson || '{}');
        const candidate = parsedSettings?.bookingPageConfig?.website;
        if (candidate && !isFieserosHostedUrl(candidate)) {
          existingCustomWebsite = candidate.trim();
        }
      } catch {}
    }

    const seoCtx = await getTenantSeoContext(user.tenantId).catch(() => null);
    const businessName = seoCtx?.businessName || tenant.brandProfile?.businessName || tenant.name;
    const category = seoCtx?.category || tenantMeta?.industry || 'Local Services';
    const city = seoCtx?.city || tenantMeta?.city || 'your area';
    const topKeywords = seoCtx?.priorityKeywords.slice(0, 4) || [];
    const topServices = seoCtx?.seoServices.slice(0, 4).map((s) => s.name) || [];

    const existingFaqs = (() => {
      try {
        const arr = JSON.parse(tenantMeta?.faqsJson || '[]');
        return Array.isArray(arr) ? arr : [];
      } catch {
        return [];
      }
    })();

    const enrichedFaqs =
      existingFaqs.length >= 2
        ? existingFaqs
        : [
            {
              question: cleanRepeatedServiceWords(
                `What ${category.toLowerCase()} services does ${businessName} provide in ${city}?`,
              ),
              answer: `${businessName} offers ${topServices.join(', ') || category} across ${city} with fast local support.`,
            },
            {
              question: `How can I contact ${businessName} for ${topKeywords[0] || category} in ${city}?`,
              answer: `Book directly through our official Google Business landing page or request a callback for ${topKeywords.slice(0, 2).join(' and ') || category} in ${city}.`,
            },
            ...(topKeywords[0]
              ? [
                  {
                    question: `Do you serve ${city} customers searching for ${topKeywords[0]}?`,
                    answer: `Yes, ${businessName} specializes in ${topKeywords.join(', ')} throughout ${city} and surrounding neighborhoods.`,
                  },
                ]
              : []),
          ];

    const richDescription =
      tenant.description && tenant.description.trim().length >= 120
        ? tenant.description
        : `${businessName} provides trusted ${category.toLowerCase()} in ${city}. Specializing in ${topServices.join(', ') || topKeywords.join(', ') || category}${topKeywords.length > 0 ? ` — including ${topKeywords.slice(0, 3).join(', ')}` : ''}. Book online or contact our team today.`;

    const seoTitle =
      tenantMeta?.seoTitle && tenantMeta.seoTitle.trim().length >= 25
        ? tenantMeta.seoTitle
        : `${businessName} — ${topKeywords[0] || category} in ${city}`.slice(0, 62);

    const seoDescription =
      tenantMeta?.seoDescription && tenantMeta.seoDescription.trim().length >= 80
        ? tenantMeta.seoDescription
        : `Looking for ${topKeywords.slice(0, 2).join(' or ') || category} in ${city}? Book ${businessName} for localized services, verified info, and quick contact.`.slice(0, 155);

    // Enable dedicated GBP landing page on tenant. Preserve custom website if already owned!
    await db.tenant.update({
      where: { id: user.tenantId },
      data: {
        slug,
        website: existingCustomWebsite || websiteUrl,
        publicProfileEnabled: true,
        claimed: true,
        description: richDescription.slice(0, 740),
        seoTitle,
        seoDescription,
        faqsJson: JSON.stringify(enrichedFaqs),
      },
    });

    revalidatePublicBusiness(slug);
    void submitTenantUrlToIndexNow({ slug, industry: tenantMeta?.industry || category, city });

    let syncedToGoogle = false;
    let googleNotice: string | null = null;

    if (syncToGoogle) {
      const googleAccount = await prepareGoogleAccount(user.tenantId);
      if (googleAccount?.accessToken && googleAccount.metadata) {
        try {
          const { locationId } = await extractLocationRef(googleAccount);
          if (locationId) {
            // First inspect if Google Business Profile already has an existing websiteUri
            let gbpLiveWebsite: string | null = null;
            try {
              const metaLoc = (googleAccount.metadata as any)?.locations?.find?.(
                (l: any) => String(l.locationId || l.id) === String(locationId)
              );
              if (metaLoc?.website && !isFieserosHostedUrl(metaLoc.website)) {
                gbpLiveWebsite = metaLoc.website.trim();
              } else {
                const readRes = await fetch(
                  `https://mybusinessbusinessinformation.googleapis.com/v1/locations/${encodeURIComponent(locationId)}?readMask=websiteUri`,
                  {
                    headers: { Authorization: `Bearer ${googleAccount.accessToken}` },
                    signal: AbortSignal.timeout(10000),
                  }
                );
                if (readRes.ok) {
                  const readData = await readRes.json().catch(() => ({}));
                  if (readData.websiteUri && !isFieserosHostedUrl(readData.websiteUri)) {
                    gbpLiveWebsite = readData.websiteUri.trim();
                  }
                }
              }
            } catch {}

            const finalCustomWebsite = existingCustomWebsite || gbpLiveWebsite;

            if (finalCustomWebsite) {
              // PRESERVE CUSTOM WEBSITE: Do NOT overwrite Google's primary websiteUri with bgos.site!
              // Instead, link BGOS page as an official Google Place Action (Booking / Appointment)
              try {
                const { syncGooglePlaceActionsForTenant } = await import('@/lib/gbp/place-actions-sync');
                await syncGooglePlaceActionsForTenant({
                  tenantId: user.tenantId,
                  includeAppointment: true,
                });
              } catch {}
              syncedToGoogle = false;
              googleNotice = `Your custom website (${finalCustomWebsite}) is preserved as primary on Google Maps. BGOS landing page was linked for online booking & 24/7 AI chat.`;
            } else {
              // No custom website exists anywhere -> safely link bgos.site as Google websiteUri
              const patchUrl = `https://mybusinessbusinessinformation.googleapis.com/v1/locations/${encodeURIComponent(locationId)}?updateMask=websiteUri`;
              const gRes = await fetch(patchUrl, {
                method: 'PATCH',
                headers: {
                  'Content-Type': 'application/json',
                  Authorization: `Bearer ${googleAccount.accessToken}`,
                },
                body: JSON.stringify({ websiteUri: websiteUrl }),
              });

              if (gRes.ok) {
                syncedToGoogle = true;
              } else {
                const errJson = await gRes.json().catch(() => ({}));
                console.warn('[api/gbp/website/generate] Google Business website update notice:', errJson);
                googleNotice = errJson.error?.message || 'Google Business Profile verification pending';
              }
            }
          }
        } catch (gErr: any) {
          console.warn('[api/gbp/website/generate] Google Business sync notice:', gErr.message);
          googleNotice = gErr.message;
        }
      }
    }

    // Record website in settings
    let settings: Record<string, any> = {};
    try {
      settings = JSON.parse(tenant.settingsJson || '{}');
    } catch {}

    settings.businessWebsite = {
      ...(settings.businessWebsite || {}),
      url: websiteUrl,
      previousWebsiteUrl,
      generatedAt: new Date().toISOString(),
      syncedToGoogle,
      status: syncedToGoogle ? 'published' : 'published_unverified',
      template: resolvedTemplate || settings.businessWebsite?.template || 'clean',
      ...(resolvedAccent ? { accentColor: resolvedAccent } : {}),
    };

    const publishedPosts = typeof db.socialPost?.findMany === 'function'
      ? await db.socialPost
          .findMany({
            where: { tenantId: user.tenantId, status: 'published' },
            orderBy: { publishedAt: 'desc' },
            take: 6,
            select: { id: true, content: true, mediaUrls: true, publishedAt: true },
          })
          .catch(() => [])
      : [];

    const blogPosts = publishedPosts.map((p: any) => {
      let media: string[] = [];
      try {
        const parsed = JSON.parse(p.mediaUrls || '[]');
        if (Array.isArray(parsed)) media = parsed.filter((u: unknown) => typeof u === 'string');
      } catch {}
      return {
        id: p.id,
        excerpt: String(p.content || '').slice(0, 180),
        imageUrl: media[0] || null,
        publishedAt: p.publishedAt || null,
      };
    });

    const schemaUrl = `https://bgos.site/api/public/schema/${encodeURIComponent(slug)}`;
    const schemaSnippet = `<script>\nfetch("${schemaUrl}")\n  .then(function(r){return r.json()})\n  .then(function(data){\n    var s=document.createElement("script");\n    s.type="application/ld+json";\n    s.textContent=JSON.stringify(data);\n    document.head.appendChild(s);\n  });\n</script>`;

    await db.tenant.update({
      where: { id: user.tenantId },
      data: { settingsJson: JSON.stringify(settings) },
    });

    await logActivity({
      tenantId: user.tenantId,
      actorId: user.id,
      actorType: 'user',
      action: 'gbp_website_generated',
      entityType: 'website',
      entityId: slug,
      description: `Generated Google Business website at ${websiteUrl}`,
      severity: 'info',
    }).catch(() => {});

    const finalMessage = existingCustomWebsite
      ? `Preserved your official website (${existingCustomWebsite}) on Google Maps. BGOS landing page enabled at ${websiteUrl} for online appointments & AI chat.`
      : syncedToGoogle
      ? `Business website enabled and linked to your Google Business Profile websiteUri!`
      : `Business website enabled at ${websiteUrl}! (Google Business Profile sync notice: ${googleNotice || 'Connect Google to auto-sync'})`;

    return NextResponse.json({
      success: true,
      websiteUrl,
      slug,
      template: settings.businessWebsite.template,
      accentColor: settings.businessWebsite.accentColor || null,
      blogPosts,
      schemaUrl,
      schemaSnippet,
      preservedCustomWebsite: existingCustomWebsite,
      syncedToGoogle,
      googleNotice,
      message: finalMessage,
    });
  } catch (error: any) {
    console.error('[api/gbp/website/generate] Error:', error);
    return NextResponse.json(
      { error: error?.message || 'Failed to generate website' },
      { status: 500 }
    );
  }
}
