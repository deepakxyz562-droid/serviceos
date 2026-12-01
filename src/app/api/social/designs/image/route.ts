import { NextRequest, NextResponse, after } from 'next/server';
import { getAuthUser } from '@/lib/auth';
import { db } from '@/lib/db';
import { runDesignJob } from '@/lib/designs/jobs';
import { isUnsafeReferenceHostname } from '@/lib/designs/image-provider';
import { extractTenantGeoAndSeoContext } from '@/lib/designs/seo-metadata';
import { requireBgosEntitled } from '@/lib/bgos-entitlement';
import { callAI } from '@/lib/ai-client';
import {
  AI_PHOTO_STYLE_PRESETS,
  IMAGE_PROVIDER_CHOICES,
  slugifySeoFilename,
  type AiPhotoStylePreset,
  type ImageProviderChoice,
} from '../../../../../../shared/image-review';

export const maxDuration = 120;

function scheduleDesignJob(id: string, source: string) {
  const exec = () =>
    Promise.resolve(runDesignJob(id)).catch((err) => {
      console.error(`[/api/social/designs/image ${source}] background runDesignJob error:`, err);
    });
  try {
    after(exec);
  } catch {
    void exec();
  }
}

const VALID_ASPECT_RATIOS = new Set(['1:1', '4:5', '9:16', '16:9']);

function sanitizeAndValidateReferenceUrls(raw: unknown): {
  urls: string[];
  error?: string;
} {
  if (raw === undefined || raw === null) return { urls: [] };
  if (!Array.isArray(raw)) {
    return { urls: [], error: 'referenceImageUrls must be an array of image URLs' };
  }
  const urls: string[] = [];
  for (const entry of raw.slice(0, 3)) {
    if (typeof entry !== 'string' || !entry.trim()) {
      return { urls: [], error: 'Each reference image URL must be a non-empty string' };
    }
    const trimmed = entry.trim();
    if (trimmed.startsWith('/uploads/')) {
      if (trimmed.includes('..')) {
        return { urls: [], error: 'Invalid local reference image path' };
      }
      urls.push(trimmed);
      continue;
    }
    try {
      const parsed = new URL(trimmed);
      if (parsed.pathname.startsWith('/uploads/')) {
        if (parsed.pathname.includes('..')) {
          return { urls: [], error: 'Invalid local reference image path' };
        }
        urls.push(parsed.pathname);
        continue;
      }
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        return { urls: [], error: 'Reference image URLs must use http, https, or /uploads/' };
      }
      if (parsed.username || parsed.password || isUnsafeReferenceHostname(parsed.hostname)) {
        return { urls: [], error: 'Unsafe reference image URL host is not allowed' };
      }
      urls.push(trimmed);
    } catch {
      return { urls: [], error: `Invalid reference image URL: ${trimmed}` };
    }
  }
  return { urls };
}

const STYLE_PRESET_PROMPTS: Record<AiPhotoStylePreset, string> = {
  real_photo: 'authentic candid commercial photography on natural location, realistic daylight, unedited real-world detail',
  product_studio: 'high-key clean commercial product showcase with crisp shadows, premium studio tabletop styling, tactile surface details',
  team_action: 'authentic local team and craftsman in action serving a customer, genuine expressions, tidy uniform and workspace',
  before_after: 'crisp wide-angle showcase highlighting spotless finished work, fresh craftsmanship and upgraded real-world result',
  lifestyle: 'warm welcoming customer lifestyle moment using the product or experiencing the space with golden natural ambiance',
  festive: 'tasteful celebratory seasonal hospitality lighting and subtle festive decor tailored naturally to the real business setting',
};

function normalizeStylePreset(raw: unknown): AiPhotoStylePreset | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim() as AiPhotoStylePreset;
  return AI_PHOTO_STYLE_PRESETS.some((preset) => preset.id === trimmed) ? trimmed : undefined;
}

function buildSeoFilenameHint(params: {
  businessName?: string;
  topic?: string;
  products?: string[];
  services?: string[];
  category?: string;
  city?: string | null;
  searchTerms?: string[];
}): string {
  const keywordLead =
    params.topic?.trim() ||
    params.searchTerms?.[0] ||
    params.services?.[0] ||
    params.products?.[0] ||
    params.category ||
    'showcase';
  const combined = `${params.businessName || ''} ${keywordLead}`.trim();
  return slugifySeoFilename(combined, params.city || null, 'jpg');
}

async function buildDynamicBusinessPrompt(params: {
  businessName?: string;
  category?: string;
  products?: string[];
  services?: string[];
  hasRefs: boolean;
  topic?: string;
  city?: string | null;
  searchTerms?: string[];
  stylePreset?: AiPhotoStylePreset;
}): Promise<string> {
  const name = params.businessName || 'our business';
  let category = params.category || 'local business';
  const offerings = [...(params.products || []), ...(params.services || [])]
    .filter(Boolean)
    .slice(0, 6)
    .join(', ');
  const styleHint = params.stylePreset ? STYLE_PRESET_PROMPTS[params.stylePreset] : '';
  const localSeoTerms = (params.searchTerms || []).filter(Boolean).slice(0, 4).join(', ');
  const cityLabel = params.city ? params.city.trim() : '';

  const isTechBusiness = /\b(fieseros|serviceos|bgos|bos|saas|crm|software|it company|technologies|app dev|web dev)\b/i.test(`${name} ${category}`);

  // Only auto-correct stale "IT company" if it's NOT a tech business and explicitly a physical retail or trade
  if (!isTechBusiness && /(it company|software)/i.test(category) && /\b(grocery|supermarket|kirana|provisions store|hardware store|bakery|cake shop|resort|clinic|salon)\b/i.test(name)) {
    if (/\b(grocery|supermarket|kirana|provisions)\b/i.test(name)) {
      category = 'Grocery & Supermarket';
    } else if (/(hardware|tool|pipe|sanitary)/i.test(name)) {
      category = 'Hardware & Tools';
    } else if (/(paint|color|decor)/i.test(name)) {
      category = 'Paint & Home Decor';
    } else if (/(bakery|cake|sweet|pastry)/i.test(name)) {
      category = 'Bakery & Sweets';
    } else if (/(pool|farmhouse|resort|villa)/i.test(name)) {
      category = 'Farmhouse & Resort';
    }
  }

  const lightingStyles = [
    'crisp natural morning daylight with soft natural reflections',
    'cinematic golden hour with warm amber architectural glow',
    'bright modern high-key commercial studio lighting',
    'atmospheric evening ambient with warm decorative fairy lights',
    'sun-drenched afternoon clarity with vibrant depth of field',
  ];
  const cameraAngles = [
    'wide-angle hero perspective capturing the entire welcoming environment',
    'eye-level dynamic medium shot focusing on authentic craftsmanship and quality',
    'crisp commercial angle highlighting clean premium offerings',
    'detailed macro close-up showcasing rich textures and immaculate finish',
    'spacious architectural perspective capturing pristine ambiance',
  ];
  const chosenLight = lightingStyles[Math.floor(Math.random() * lightingStyles.length)];
  const chosenAngle = cameraAngles[Math.floor(Math.random() * cameraAngles.length)];

  if (params.hasRefs) {
    return `Preserve the authentic physical property, architecture, product appearance, and branding from the reference photos for ${name} (${category}${cityLabel ? ` in ${cityLabel}` : ''}${offerings ? `, featuring ${offerings}` : ''}), upgraded with ${styleHint || chosenLight}, ${chosenAngle}, spotless presentation, and commercial magazine quality.`;
  }

  // 1. Try dynamic AI Art Director via callAI
  try {
    const aiRes = await callAI({
      messages: [
        {
          role: 'system',
          content:
            'You are an expert commercial advertising art director and photographer. Write a concise, 1-2 sentence commercial photography scene description for an image diffusion model. The scene MUST authentically represent the business trade, services, products, or modern operations. If the business is a software, SaaS, or tech platform (such as Fieseros / ServiceOS / IT company), depict sleek modern workstations with clean UI dashboards, cloud telemetry, or mobile field app interfaces in a bright contemporary tech studio. For physical trades, depict their authentic craft and storefront. Do NOT include text, slogans, letters, or logos in the image. Return ONLY the plain text scene description.',
        },
        {
          role: 'user',
          content: JSON.stringify({
            businessName: name,
            category,
            city: cityLabel || undefined,
            offerings,
            searchKeywords: localSeoTerms || undefined,
            styleDirection: styleHint || undefined,
            topic: params.topic || localSeoTerms || 'commercial showcase',
          }),
        },
      ],
      temperature: 0.3,
      timeoutMs: 6_000,
    });

    const aiPrompt = (aiRes.content || '').trim().replace(/^["']|["']$/g, '');
    if (aiPrompt.length > 25) {
      return `${aiPrompt}${styleHint ? ` Style: ${styleHint}.` : ''} Shot on 35mm lens, ${chosenLight}, ${chosenAngle}, immaculate commercial composition, vibrant authentic colors, hyper-realistic depth of field. ABSOLUTELY NO TEXT, NO LOGOS, NO WATERMARKS.`;
    }
  } catch (err) {
    console.warn('[buildDynamicBusinessPrompt] AI prompt generation fallback:', err instanceof Error ? err.message : err);
  }

  // 2. High-precision semantic category fallback for ANY business
  const blob = `${name} ${category} ${offerings} ${params.topic || ''}`.toLowerCase();

  // Software / Tech / SaaS / Platform (HIGH PRIORITY)
  if (isTechBusiness || /(software|developer|coding|web dev|cloud|saas|crm|fieseros|serviceos|bgos|field service|workflow automation|dispatch)/i.test(blob)) {
    const scenes = [
      `High-tech modern software engineering office at ${name}, showing sleek dual-monitor workstations displaying clean UI cloud analytics and workflow dashboards, ergonomic desk, natural daylight, ${chosenLight}, ${chosenAngle}.`,
      `Modern tech workspace at ${name} showcasing a contemporary smartphone displaying intuitive business dispatch and field management interface, minimalist studio backdrop, ${chosenLight}.`,
      `Collaborative tech product team working around interactive smart boards in a bright contemporary tech studio at ${name}, clean glass architecture, high-energy startup atmosphere, ${chosenLight}.`,
      `Sleek laptop open on an executive oak desk at ${name} displaying real-time operational graphs and metrics, wireless keyboard, soft morning daylight, commercial photography.`
    ];
    return scenes[Math.floor(Math.random() * scenes.length)];
  }

  // Grocery / Supermarket / Kirana / Fresh Produce (Only for actual food grocery stores)
  if (!isTechBusiness && /\b(grocery|supermarket|kirana|sabzi mandi|vegetable store|fruit market|fresh produce|provisions store)\b/i.test(blob)) {
    const scenes = [
      `Vibrant and bountiful fresh produce market aisle at ${name}, colorful rows of crisp apples, oranges, leafy greens, and farm-fresh vegetables neatly arranged under ${chosenLight}, ${chosenAngle}.`,
      `Modern, spotless supermarket grocery store interior at ${name}, fully stocked wooden and chrome shelves with premium packaged foods, organic spices, and daily essentials, warm inviting shopping ambiance, ${chosenLight}.`,
      `Pristine gourmet market display counter at ${name}, featuring freshly packed dry fruits, organic grains, artisanal goods, and vibrant harvest displays in rustic wicker baskets, ${chosenLight}.`,
      `Welcoming modern retail grocery storefront and entrance display at ${name}, sparkling clean glass entrance, polished floors, and bountiful seasonal merchandise displays, commercial magazine photography.`
    ];
    return scenes[Math.floor(Math.random() * scenes.length)];
  }

  // Cake / Bakery / Sweet Shop / Confectionery
  if (/(cake|bakery|pastry|dessert|mithai|sweet|cupcake|baker|patisserie|confection)/i.test(blob)) {
    const scenes = [
      `Artisanal designer celebration cake with pristine handcrafted fondant frosting, delicate floral accents, and rich layered detail at ${name}, displayed on a marble pedestal with ${chosenLight}, ${chosenAngle}.`,
      `Gourmet bakery showcase at ${name} with freshly baked pastries, artisanal breads, and decadent confectionery treats, warm inviting patisserie atmosphere, ${chosenLight}.`,
      `Close-up celebration cake slice revealing exquisite moist sponge layers, luscious cream, and fresh berry garnishes at ${name}, editorial culinary photography, ${chosenLight}.`,
      `Festive dessert counter with assorted handcrafted sweets and celebration cakes elegantly arranged with golden cake toppers at ${name}, commercial bakery quality.`
    ];
    return scenes[Math.floor(Math.random() * scenes.length)];
  }

  // Hardware / Tools / Building Supplies
  if (/(hardware|tool|fastener|plumbing|electrical supply|plywood|sanitary|pipe|machinery)/i.test(blob)) {
    const scenes = [
      `Modern, meticulously organized hardware superstore aisle at ${name}, showcasing premium power tools, heavy-duty hand tools, and brass fixtures arranged neatly with ${chosenLight}, ${chosenAngle}.`,
      `Professional craftsman workspace featuring high-grade precision tools, calipers, wrenches, and hardware accessories from ${name}, clean industrial aesthetic, crisp sharpness.`,
      `Bright and spacious hardware storefront display at ${name} featuring branded drill sets, durable construction equipment, and professional safety gear, commercial photography.`,
      `Organized wall rack of polished chrome hand tools and industrial fasteners at ${name}, sharp commercial product composition with crisp reflections, ${chosenLight}.`
    ];
    return scenes[Math.floor(Math.random() * scenes.length)];
  }

  // Paint / Wall Finishes / Home Decor
  if (/(paint|color|wall finish|coating|texture|primer|asian paints|berger|nerolac|decor)/i.test(blob)) {
    const scenes = [
      `Vibrant luxury paint studio showroom at ${name}, featuring designer wall color swatch palettes, premium paint cans neatly displayed, and textured wall samples with ${chosenLight}, ${chosenAngle}.`,
      `Stunning modern living room accent wall showcasing rich velvety matte wall finish from ${name}, designer interior styling with elegant furniture, ${chosenLight}.`,
      `Artistic display of colorful paint swatches, wooden brushes with rich color drips, and high-gloss architectural coatings at ${name}, high-resolution studio photography.`,
      `Professional paint color consultation desk at ${name} with fan decks, color matching cards, and premium interior paint buckets, inviting commercial interior.`
    ];
    return scenes[Math.floor(Math.random() * scenes.length)];
  }

  // Pool / Farmhouse / Resort / Hospitality
  if (/(pool|swimming pool|farmhouse|resort|villa|cottage|homestay|retreat|staycation|banquet|lawn)/i.test(blob)) {
    const scenes = [
      `Crystal-clear luxury swimming pool with turquoise water ripples, premium poolside deck loungers, and lush green tropical trees at ${name}, ${chosenLight}, ${chosenAngle}.`,
      `Spacious scenic farmhouse estate at ${name} with sprawling manicured green lawn, private pavilion gazebo, and serene open sky, ${chosenLight}, wide-angle perspective.`,
      `Enchanting evening celebration setup at ${name} poolside, illuminated with warm string lights, elegant outdoor seating, and calm water reflections, resort luxury.`,
      `Private villa poolside patio at ${name} with refreshing shaded daybeds, clean architectural stone deck, and tranquil garden backdrop, travel magazine quality.`
    ];
    return scenes[Math.floor(Math.random() * scenes.length)];
  }

  // Restaurant / Cafe / Dining / Food
  if (/(restaurant|cafe|coffee|dining|bistro|kitchen|culinary|food)/i.test(blob)) {
    const scenes = [
      `Artfully plated gourmet signature dish at ${name}, steaming culinary perfection on a ceramic plate, styled on a rustic wooden dining table with ${chosenLight}, ${chosenAngle}.`,
      `Warm and inviting modern cafe dining area at ${name}, espresso machine with rich crema, artisanal pastries, and warm ambient pendant lighting, ${chosenLight}.`,
      `Vibrant chef pass counter at ${name} with beautifully garnished culinary creations, fresh herbs, and sparkling restaurant atmosphere.`
    ];
    return scenes[Math.floor(Math.random() * scenes.length)];
  }

  // Fashion / Apparel / Saree / Boutique
  if (/(fashion|saree|boutique|clothing|apparel|garment|textile|ethnic)/i.test(blob)) {
    const scenes = [
      `Upscale fashion boutique showroom at ${name}, showcasing designer ethnic collections and silk fabrics neatly hung on golden racks, with ${chosenLight}, ${chosenAngle}.`,
      `Editorial showcase of rich handcrafted textiles, intricate zari embroidery, and luxurious fabric drape at ${name}, high-end fashion catalog aesthetic.`
    ];
    return scenes[Math.floor(Math.random() * scenes.length)];
  }

  // Clinic / Health / Wellness / Salon
  if (/(clinic|dental|hospital|doctor|health|wellness|spa|salon|beauty)/i.test(blob)) {
    const scenes = [
      `Pristine, ultra-clean modern clinic consultation suite at ${name}, soothing ambient lighting, ergonomic design, welcoming health environment, ${chosenLight}, ${chosenAngle}.`,
      `Luxurious wellness and beauty studio reception at ${name}, modern floral accents, natural wood textures, and calming serene spa ambiance.`
    ];
    return scenes[Math.floor(Math.random() * scenes.length)];
  }

  // Universal Dynamic Fallback for ANY other industry
  const genericScenes = [
    `Photorealistic commercial showcase for ${name} (${category}) highlighting ${offerings || 'premium quality services'}, authentic inviting atmosphere, ${chosenLight}, ${chosenAngle}.`,
    `Modern pristine storefront and customer service area at ${name} (${category}), spotless commercial presentation with bright inviting ambiance, ${chosenLight}.`,
    `Professional behind-the-scenes showcase of ${name} team delivering expert ${offerings || category} service with highest standards, crisp clarity and warm depth of field.`,
    `Signature product and service feature display at ${name} (${category}), styled for high-converting commercial advertising with sharp detail and ${chosenLight}.`
  ];
  return genericScenes[Math.floor(Math.random() * genericScenes.length)];
}

function parseCompletedJobResult(raw: unknown): Record<string, unknown> | null {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    if ('__pendingMeta' in parsed && !('url' in parsed)) return null;
    return parsed as Record<string, unknown>;
  } catch {
    return null;
  }
}

export async function POST(request: NextRequest) {
  const user = await getAuthUser(request);
  if (!user?.tenantId) return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
  const gate = await requireBgosEntitled(user);
  if (!gate.ok) return gate.response;
  try {
    const body = await request.json().catch(() => ({}));
    if (!/^[-a-zA-Z0-9]{16,80}$/.test(body.requestId || '')) {
      return NextResponse.json({ error: 'Provide a unique request ID' }, { status: 400 });
    }

    const { urls: referenceImageUrls, error: refUrlError } = sanitizeAndValidateReferenceUrls(
      body.referenceImageUrls,
    );
    if (refUrlError) {
      return NextResponse.json({ error: refUrlError }, { status: 400 });
    }

    const autoFromBusiness = Boolean(body.autoFromBusiness);
    const stylePreset = normalizeStylePreset(body.stylePreset);
    const isGbpPhoto = body.isGbpPhoto !== false && !body.isPoster;
    const aspectRatio =
      typeof body.aspectRatio === 'string' && VALID_ASPECT_RATIOS.has(body.aspectRatio)
        ? (body.aspectRatio as '1:1' | '4:5' | '9:16' | '16:9')
        : undefined;

    const provider: ImageProviderChoice =
      typeof body.provider === 'string' &&
      (IMAGE_PROVIDER_CHOICES as readonly string[]).includes(body.provider)
        ? (body.provider as ImageProviderChoice)
        : 'cloudflare';

    // Resolve business visual context
    let category = typeof body.category === 'string' ? body.category.trim() : undefined;
    let businessName = typeof body.businessName === 'string' ? body.businessName.trim() : undefined;
    let website = typeof body.website === 'string' ? body.website.trim() : undefined;
    let products = Array.isArray(body.products) ? body.products : undefined;
    let services = Array.isArray(body.services) ? body.services : undefined;

    const seoCtx = await extractTenantGeoAndSeoContext(user.tenantId, {
      overrideBusinessName: businessName,
      overrideCategory: category,
    }).catch(() => null);

    if (seoCtx) {
      if (!businessName && seoCtx.businessName && seoCtx.businessName !== 'Our Business') {
        businessName = seoCtx.businessName;
      }
      if (!category && seoCtx.category) {
        category = seoCtx.category;
      }
      if ((!services || services.length === 0) && seoCtx.services.length > 0) {
        services = seoCtx.services;
      }
    }

    // Fallback: query database for tenant brand profile if context not supplied by client
    if (!category || !products || !businessName) {
      try {
        const [brandProfile, tenant] = await Promise.all([
          db.brandProfile?.findUnique?.({ where: { tenantId: user.tenantId } }).catch(() => null) ?? null,
          db.tenant
            ?.findUnique?.({
              where: { id: user.tenantId },
              select: { name: true, industry: true, settingsJson: true },
            })
            .catch(() => null) ?? null,
        ]);
        if (brandProfile) {
          if (!businessName && brandProfile.businessName) businessName = brandProfile.businessName;
          if (!category && brandProfile.industry) category = brandProfile.industry;
          if (!website && brandProfile.website) website = brandProfile.website;
          if (!products && brandProfile.products) {
            try { products = JSON.parse(brandProfile.products); } catch {}
          }
          if (!services && brandProfile.services) {
            try { services = JSON.parse(brandProfile.services); } catch {}
          }
        }
        if (tenant) {
          if (!businessName && tenant.name) businessName = tenant.name;
          if (!category && tenant.industry) category = tenant.industry;
          if (tenant.settingsJson) {
            try {
              const parsed = JSON.parse(tenant.settingsJson);
              if (parsed?.activeGbpTitle) businessName = parsed.activeGbpTitle;
              if (parsed?.activeGbpCategory && !/corporate|holding|community centre/i.test(parsed.activeGbpCategory)) {
                category = parsed.activeGbpCategory;
              }
              if ((!products || products.length === 0) && Array.isArray(parsed?.activeGbpProducts) && parsed.activeGbpProducts.length > 0) {
                products = parsed.activeGbpProducts;
              }
              if ((!services || services.length === 0) && Array.isArray(parsed?.activeGbpServices) && parsed.activeGbpServices.length > 0) {
                services = parsed.activeGbpServices;
              }
              const items = parsed?.brandBrain?.sellingItems;
              if ((!products || products.length === 0) && Array.isArray(items) && items.length > 0) {
                products = items
                  .map((it: any) => (typeof it?.name === 'string' ? it.name.trim() : ''))
                  .filter(Boolean);
              }
            } catch {}
          }
        }
      } catch {}

      // Normalize if category is still stale default IT but name denotes retail/market
      if (businessName && /(market|mart|grocery|supermarket|kirana|retail|store|bazaar|provisions)/i.test(businessName)) {
        if (!category || /(it company|software|community)/i.test(category)) {
          category = 'Grocery & Supermarket';
        }
      }
    }

    const searchTermKeywords = (seoCtx?.searchTerms || []).map((t) => t.keyword).slice(0, 6);
    let rawPrompt = typeof body.prompt === 'string' ? body.prompt.trim() : '';
    if (!rawPrompt && autoFromBusiness) {
      rawPrompt = await buildDynamicBusinessPrompt({
        businessName,
        category,
        products,
        services,
        hasRefs: referenceImageUrls.length > 0,
        city: seoCtx?.city || null,
        searchTerms: searchTermKeywords,
        stylePreset,
      });
    }

    if (!rawPrompt || rawPrompt.length > 4000) {
      return NextResponse.json({ error: 'Provide a prompt and unique request ID' }, { status: 400 });
    }

    const storedPrompt = body.isPoster && !rawPrompt.startsWith('[POSTER]') ? `[POSTER] ${rawPrompt}` : rawPrompt;
    const id = `${user.tenantId}:${body.requestId}`;
    const seoSlug = buildSeoFilenameHint({
      businessName,
      topic: typeof body.prompt === 'string' ? body.prompt.trim() : undefined,
      products,
      services,
      category,
      city: seoCtx?.city || null,
      searchTerms: searchTermKeywords,
    });

    const pendingMeta = {
      category,
      businessName,
      products,
      services,
      website,
      referenceImageUrls,
      aspectRatio,
      autoFromBusiness,
      ...(stylePreset ? { stylePreset } : {}),
      isGbpPhoto,
      seoSlug,
      ...(seoCtx?.city ? { city: seoCtx.city } : {}),
      ...(seoCtx?.latitude != null && seoCtx?.longitude != null
        ? {
            latitude: seoCtx.latitude,
            longitude: seoCtx.longitude,
          }
        : {}),
      ...(searchTermKeywords.length > 0 ? { searchTerms: searchTermKeywords } : {}),
    };

    const existing = await db.designGenerationJob.findFirst({ where: { id, tenantId: user.tenantId } });
    if (existing) {
      if (existing.prompt !== storedPrompt || existing.provider !== provider) {
        return NextResponse.json({ error: 'Request ID already used with different content' }, { status: 409 });
      }
      if (existing.status === 'queued') {
        scheduleDesignJob(id, 'POST-existing');
      }
      return NextResponse.json({ jobId: id, status: existing.status }, { status: 202 });
    }

    await db.designGenerationJob.create({
      data: {
        id,
        tenantId: user.tenantId,
        userId: user.id,
        prompt: storedPrompt,
        provider,
        resultJson: JSON.stringify({ __pendingMeta: pendingMeta }),
      },
    });

    // Schedule via Next 16 after() so Node/serverless runtimes keep the job alive past response
    scheduleDesignJob(id, 'POST');

    return NextResponse.json({ jobId: id, status: 'queued' }, { status: 202 });
  } catch (err) {
    console.error('[/api/social/designs/image POST] error:', err);
    return NextResponse.json({ error: 'Could not queue image generation. Retry using the same request ID.' }, { status: 503 });
  }
}

export async function GET(request: NextRequest) {
  const user = await getAuthUser(request);
  if (!user?.tenantId) return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
  try {
    const id = request.nextUrl.searchParams.get('id');
    const possibleIds = id
      ? id.includes(':')
        ? [id]
        : [id, `${user.tenantId}:${id}`]
      : undefined;

    const job = await db.designGenerationJob.findFirst({
      where: {
        tenantId: user.tenantId,
        ...(possibleIds ? { id: { in: possibleIds } } : {}),
      },
      orderBy: { createdAt: 'desc' },
    });
    if (!job) return NextResponse.json({ error: 'Job not found' }, { status: 404 });

    // Kick off queued work non-blockingly so polling GET never blocks up to 150s
    // and never hits mobile 30s or proxy 100s timeouts.
    if (job.status === 'queued' && !job.cancelRequested) {
      scheduleDesignJob(job.id, 'GET');
    }

    const completedResult = job.status === 'completed' ? parseCompletedJobResult(job.resultJson) : null;
    if (job.status === 'completed' && !completedResult) {
      return NextResponse.json({
        jobId: job.id,
        status: 'failed',
        error: job.error || 'Generated image result could not be loaded cleanly. Please try again.',
        result: null,
      });
    }

    return NextResponse.json({
      jobId: job.id,
      status: job.status,
      error: job.error || null,
      result: completedResult,
    });
  } catch (err) {
    console.error('[/api/social/designs/image GET] error:', err);
    return NextResponse.json(
      { error: 'Could not retrieve image generation status. Please retry.' },
      { status: 500 },
    );
  }
}
export async function DELETE(request: NextRequest) {
  const user = await getAuthUser(request);
  if (!user?.tenantId) return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
  try {
    const id = request.nextUrl.searchParams.get('id');
    if (!id) return NextResponse.json({ error: 'Job ID required' }, { status: 400 });
    const possibleIds = id.includes(':') ? [id] : [id, `${user.tenantId}:${id}`];

    await db.designGenerationJob.updateMany({
      where: { id: { in: possibleIds }, tenantId: user.tenantId, status: 'queued' },
      data: { status: 'cancelled', cancelRequested: true, finishedAt: new Date() },
    });
    await db.designGenerationJob.updateMany({
      where: { id: { in: possibleIds }, tenantId: user.tenantId, status: 'running' },
      data: { cancelRequested: true },
    });
    return NextResponse.json({ message: 'Cancellation requested. Already-started provider work may still be charged.' });
  } catch (err) {
    console.error('[/api/social/designs/image DELETE] error:', err);
    return NextResponse.json({ error: 'Could not cancel image generation job.' }, { status: 500 });
  }
}
