import { NextRequest, NextResponse } from 'next/server';
import { getAuthUser } from '@/lib/auth';
import { db } from '@/lib/db';
import { generateDesignImage, type ImageProvider } from '@/lib/designs/image-provider';
import { uploadFile } from '@/lib/supabase-storage';
import { getCategoryStorageFolder } from '@/lib/designs/business-image-resolver';
import { evaluateBgosEntitlement, pickBestSubscriptionRow } from '@/lib/bgos-entitlement';
import {
  getOrGenerateCachedSceneSuggestions,
  generateSeoMetadataForScene,
  type GeneratedSeoMetadata,
} from '@/lib/designs/business-image-suggestions';
import { optimizeAndCompressImage } from '@/lib/designs/image-compressor';
import { cache } from '@/lib/cache';
import crypto from 'crypto';

async function loadTenantEntitlementInputs(tenantId: string) {
  const [tenant, subscriptionsRaw, bgosWorkspaces] = await Promise.all([
    db.tenant
      .findUnique({
        where: { id: tenantId },
        select: {
          name: true,
          industry: true,
          city: true,
          settingsJson: true,
          planStatus: true,
          plan: true,
          trialEndsAt: true,
          planEndsAt: true,
        },
      })
      .catch(() => null),
    (
      (db as any).subscription?.findMany?.({
        where: { tenantId },
        orderBy: { createdAt: 'desc' },
        take: 5,
        select: { plan: true, status: true, trialEndsAt: true, endDate: true },
      }) ??
      (db as any).subscription?.findFirst?.({
        where: { tenantId },
        orderBy: { createdAt: 'desc' },
        select: { plan: true, status: true, trialEndsAt: true, endDate: true },
      }).then((r: any) => (r ? [r] : [])) ??
      Promise.resolve([])
    ).catch(() => []),
    (
      (db as any).productWorkspace?.findMany?.({
        where: { tenantId, product: 'bgos' },
        select: { workspaceId: true },
      }) ?? Promise.resolve([])
    ).catch(() => []),
  ]);

  const wsIds = Array.isArray(bgosWorkspaces)
    ? bgosWorkspaces.map((w: any) => w.workspaceId).filter(Boolean)
    : [];
  let productSubscription: any = null;
  if (wsIds.length > 0 && typeof (db as any).productSubscription?.findMany === 'function') {
    const prodSubs = await (db as any).productSubscription
      .findMany({ where: { workspaceId: { in: wsIds } } })
      .catch(() => []);
    productSubscription = pickBestSubscriptionRow(Array.isArray(prodSubs) ? prodSubs : []);
  }

  const subscription = pickBestSubscriptionRow(
    Array.isArray(subscriptionsRaw) ? subscriptionsRaw : [],
  );
  const entitlement = evaluateBgosEntitlement({
    tenant: tenant || undefined,
    subscription: subscription || undefined,
    productSubscription: productSubscription || undefined,
  });

  return { tenant, entitlement };
}

export const dynamic = 'force-dynamic';
export const maxDuration = 120;

/**
 * POST /api/social/designs/business-images/generate
 * Zero-prompt commercial photography generation for the merchant's business.
 * Powered by Gemini prompt blueprints + Cloudflare Workers AI FLUX.2 + Sharp WebP compression.
 */
async function saveGeneratedPhotoDraft(params: {
  tenantId: string;
  userId: string;
  businessName: string;
  activeSceneTitle?: string;
  urls: string[];
  seo: { title?: string; description?: string; tags?: string[] } | null | undefined;
}): Promise<string | null> {
  const primaryUrl = params.urls[0];
  if (!primaryUrl || !db.socialPost?.create) return null;
  try {
    const draftPost = await db.socialPost
      .create({
        data: {
          tenantId: params.tenantId,
          status: 'draft',
          content: params.seo?.description || `${params.businessName} AI Commercial Photo`,
          mediaUrls: JSON.stringify(params.urls),
          publishTargets: JSON.stringify([
            {
              platform: 'googlebusiness',
              accountName: params.businessName,
              gbpPostType: 'photo_media',
              draftFromAiStudio: true,
            },
          ]),
          scheduledAt: null,
          gbpPostType: 'photo_media',
          gbpOfferData: JSON.stringify({
            gbpPostType: 'photo_media',
            title: params.seo?.title || params.activeSceneTitle || `${params.businessName} AI Photo`,
            tags: Array.isArray(params.seo?.tags) ? params.seo.tags : [],
            category: 'ADDITIONAL',
            mediaFormat: 'PHOTO',
            thumbnailUrl: primaryUrl,
          }),
          createdById: params.userId || 'system',
        },
        select: { id: true },
      })
      .catch(() => null);
    cache.invalidateByPrefix(`social_photos:${params.tenantId}:`);
    return draftPost?.id || null;
  } catch {
    return null;
  }
}

export async function POST(request: NextRequest) {
  try {
    const user = await getAuthUser(request);
    if (!user || !user.tenantId) {
      return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
    }

    const body = (await request.json().catch(() => ({}))) as {
      suggestionId?: string;
      sceneTitle?: string;
      promptBlueprint?: string;
      generateAll?: boolean;
      category?: string;
      aspectRatio?: '1:1' | '4:5' | '9:16' | '16:9';
      autoStarter?: boolean;
    };

    const targetAspectRatio = body.aspectRatio || '4:5';

    const [entitlementCtx, brandProfile, gbpAccount, merchantServices] = await Promise.all([
      loadTenantEntitlementInputs(user.tenantId),
      (db.brandProfile?.findUnique({
        where: { tenantId: user.tenantId },
      }) ?? Promise.resolve(null)).catch(() => null),
      (db.socialAccount?.findFirst({
        where: { tenantId: user.tenantId, platform: 'googlebusiness', isActive: true },
      }) ?? Promise.resolve(null)).catch(() => null),
      (db.service?.findMany({
        where: { tenantId: user.tenantId },
        select: { name: true },
        take: 10,
      }) ?? Promise.resolve([])).catch(() => []),
    ]);

    // ── Tier & Quota Enforcement via evaluateBgosEntitlement ──
    const { tenant, entitlement } = entitlementCtx;
    const isPaidSubscriber = entitlement.isPaid;
    const isTrial = !isPaidSubscriber;

    const startOfDay = new Date();
    startOfDay.setHours(0, 0, 0, 0);

    const totalAiCountPromise = (db.imageLibrary?.count?.({
      where: {
        tenantId: user.tenantId,
        folder: 'bgos_ai_photos',
      },
    }) ?? Promise.resolve(0)).catch(() => 0);

    const dailyAiCountPromise = isPaidSubscriber
      ? (db.imageLibrary?.count?.({
          where: {
            tenantId: user.tenantId,
            folder: 'bgos_ai_photos',
            createdAt: { gte: startOfDay },
          },
        }) ?? Promise.resolve(0)).catch(() => 0)
      : totalAiCountPromise;

    const [totalAiCount, usedCount] = await Promise.all([totalAiCountPromise, dailyAiCountPromise]);

    const quotaLimit = 5;

    // ── Paid-Subscriber Safeguarded Starter First-Image Check ──
    if (body.autoStarter) {
      if (!isPaidSubscriber) {
        return NextResponse.json({
          success: false,
          skipped: true,
          reason: 'paid_subscription_required',
          quota: {
            used: usedCount,
            limit: quotaLimit,
            remaining: Math.max(0, quotaLimit - usedCount),
            tier: 'trial',
          },
        });
      }
      if (totalAiCount > 0) {
        return NextResponse.json({
          success: false,
          skipped: true,
          reason: 'already_has_ai_photos',
          quota: {
            used: usedCount,
            limit: quotaLimit,
            remaining: Math.max(0, quotaLimit - usedCount),
            tier: 'active',
          },
        });
      }
      if (usedCount >= quotaLimit) {
        return NextResponse.json({
          success: false,
          skipped: true,
          limitReached: true,
          reason: 'quota_exhausted',
          quota: {
            used: usedCount,
            limit: quotaLimit,
            remaining: 0,
            tier: 'active',
          },
        });
      }
    }
    if (usedCount >= quotaLimit) {
      const isTrialUser = isTrial;
      const limitMessage = isTrialUser
        ? 'You have reached your limit of 5 AI generated images during your free trial. Upgrade your plan to unlock 5 fresh AI commercial photos every day!'
        : 'You have reached your daily limit of 5 AI generated images. Your daily quota will reset tomorrow at midnight!';

      return NextResponse.json(
        {
          success: false,
          limitReached: true,
          error: isTrialUser ? 'Trial generation limit reached' : 'Daily generation limit reached',
          message: limitMessage,
          quota: {
            used: usedCount,
            limit: quotaLimit,
            remaining: 0,
            tier: isTrialUser ? 'trial' : 'active',
          },
        },
        { status: 200 },
      );
    }

    let gbpCategory = '';
    let gbpTitle = '';
    let gbpCity = '';
    if (gbpAccount?.metadata) {
      try {
        const meta = typeof gbpAccount.metadata === 'string' ? JSON.parse(gbpAccount.metadata) : gbpAccount.metadata;
        gbpCategory = meta.primaryCategory || meta.category || '';
        gbpTitle = meta.locationTitle || meta.businessName || '';
        gbpCity = meta.city || '';
      } catch {
        // ignore
      }
    }

    let settingsCity = '';
    if (tenant?.settingsJson) {
      try {
        const s = JSON.parse(tenant.settingsJson);
        if (!gbpCategory) gbpCategory = s.activeGbpCategory || '';
        if (!gbpTitle) gbpTitle = s.activeGbpTitle || '';
        settingsCity = s.activeGbpCity || '';
      } catch {
        // ignore
      }
    }

    const businessName =
      brandProfile?.businessName ||
      gbpTitle ||
      tenant?.name ||
      'Local Business';

    const category =
      body.category ||
      brandProfile?.industry ||
      gbpCategory ||
      tenant?.industry ||
      'Services';

    const cleanLoc = (v?: string | null) => {
      const s = (v || '').trim();
      return !s || /^(not specified|n\/a|none|unknown|your city)$/i.test(s) ? '' : s;
    };
    const city =
      cleanLoc(gbpCity) ||
      cleanLoc(settingsCity) ||
      cleanLoc(tenant?.city) ||
      cleanLoc(brandProfile?.location) ||
      cleanLoc(brandProfile?.serviceArea?.split(',')[0]) ||
      '';
    const services = merchantServices.map((s) => s.name).filter(Boolean);
    const folder = getCategoryStorageFolder(category);

    // Atomic Idempotency Lock for Paid-Subscriber Auto-Starter Image (runs max 1x per business context)
    if (body.autoStarter && db.designGenerationJob?.create) {
      const ctxHash = crypto
        .createHash('sha256')
        .update(`${user.tenantId}|${businessName}|${category}|${city}`)
        .digest('hex')
        .slice(0, 16);
      const lockId = `starter_img_${user.tenantId}_${ctxHash}`;
      try {
        await db.designGenerationJob.create({
          data: {
            id: lockId,
            tenantId: user.tenantId,
            userId: user.id,
            provider: 'starter_image',
            prompt: `${businessName} (${category}) starter visual`,
            status: 'processing',
            startedAt: new Date(),
          },
        });
      } catch {
        return NextResponse.json({
          success: false,
          skipped: true,
          reason: 'starter_already_generated',
          quota: {
            used: usedCount,
            limit: quotaLimit,
            remaining: Math.max(0, quotaLimit - usedCount),
            tier: 'active',
          },
        });
      }
    }

    // 1. Gather scene prompts and active scene title
    const scenesToGenerate: string[] = [];
    let activeSceneTitle = body.sceneTitle || '';

    if (body.promptBlueprint?.trim()) {
      scenesToGenerate.push(body.promptBlueprint.trim());
    } else {
      const suggestionResult = await getOrGenerateCachedSceneSuggestions({
        tenantId: user.tenantId,
        existingSettingsJson: tenant?.settingsJson,
        context: {
          tenantId: user.tenantId,
          businessName,
          category,
          services,
          city,
          usps: brandProfile?.usps || null,
          targetCustomer: brandProfile?.targetCustomer || null,
          tone: brandProfile?.tone || null,
          voiceDescription: brandProfile?.voiceDescription || null,
        },
      });
      const suggestions = suggestionResult.suggestions;

      if (body.suggestionId) {
        const target = suggestions.find((s) => s.id === body.suggestionId);
        if (target) {
          scenesToGenerate.push(target.promptBlueprint);
          if (!activeSceneTitle) activeSceneTitle = target.title;
        }
      }

      if (scenesToGenerate.length === 0) {
        const count = body.generateAll ? suggestions.length : 1;
        for (let i = 0; i < count; i++) {
          if (suggestions[i]?.promptBlueprint) {
            scenesToGenerate.push(suggestions[i].promptBlueprint);
            if (i === 0 && !activeSceneTitle) activeSceneTitle = suggestions[i].title;
          }
        }
      }
    }

    // 2. Concurrently generate SEO metadata via Gemini
    const seoPromise = generateSeoMetadataForScene({
      businessName,
      category,
      sceneTitle: activeSceneTitle,
      services,
      city,
    });

    // In test environment, return mock URLs + SEO metadata
    if (process.env.VITEST === 'true' || process.env.NODE_ENV === 'test') {
      const mockUrls = scenesToGenerate.map((_, i) =>
        `https://bgos.site/images/bgos/templates/${folder}-${i + 1}.webp`
      );
      const seo = await seoPromise;
      const newUsed = usedCount + mockUrls.length;
      const draftPostId = await saveGeneratedPhotoDraft({
        tenantId: user.tenantId,
        userId: user.id,
        businessName,
        activeSceneTitle,
        urls: mockUrls,
        seo,
      });
      return NextResponse.json({
        success: true,
        businessName,
        category,
        urls: mockUrls,
        url: mockUrls[0] || null,
        draftPostId,
        count: mockUrls.length,
        seo,
        quota: {
          used: newUsed,
          limit: quotaLimit,
          remaining: Math.max(0, quotaLimit - newUsed),
          tier: isTrial ? 'trial' : 'active',
        },
        message: `Generated ${mockUrls.length} commercial photos for ${businessName}.`,
      });
    }

    // 3. Generate image via AI models, compress with Sharp, and upload to S3
    const generatedUrls: string[] = [];
    const generationErrors: string[] = [];

    for (let i = 0; i < scenesToGenerate.length; i++) {
      const prompt = scenesToGenerate[i];
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 50000);

      let imageBytes: Buffer | null = null;

      // Cloudflare Workers AI multi-account FLUX.1 Schnell (steps: 4)
      const preferredProvider: ImageProvider = 'cloudflare';

      try {
        const result = await generateDesignImage(
          prompt,
          preferredProvider,
          controller.signal,
          false,
          {
            businessName,
            category,
            city,
            searchTerms: services,
          },
          { aspectRatio: targetAspectRatio },
        );

        if (result.bytes && result.bytes.length > 0) {
          imageBytes = result.bytes;
        } else {
          generationErrors.push(`AI provider did not return image bytes for scene ${i + 1}`);
        }
      } catch (genErr) {
        const msg = genErr instanceof Error ? genErr.message : String(genErr);
        console.warn(`[business-images/generate] Scene ${i + 1} AI diffusion error:`, msg);
        generationErrors.push(msg);
      } finally {
        clearTimeout(timeout);
      }

      if (!imageBytes) {
        continue;
      }

      try {
        // Compress heavy PNG (3–6MB) down to optimized WebP (~150–220KB)
        const optimized = await optimizeAndCompressImage(imageBytes, {
          aspectRatio: targetAspectRatio,
          quality: 82,
        });

        const hash = crypto.randomBytes(4).toString('hex');
        const fileName = `${folder}-ai-${Date.now()}-${hash}.webp`;

        let uploadedUrl: string | null = null;
        try {
          const upload = await uploadFile({
            bucket: 'bgos-business-images',
            companyId: 'bgos_merchants',
            folder: folder,
            fileName: fileName,
            file: optimized.buffer,
            contentType: 'image/webp',
            requirePublicUrl: false,
          });
          uploadedUrl = upload.url || null;
        } catch (uploadErr) {
          const uploadMsg = uploadErr instanceof Error ? uploadErr.message : String(uploadErr);
          console.warn(`[business-images/generate] Storage upload warning:`, uploadMsg);
          generationErrors.push(`Storage upload failed: ${uploadMsg}`);
        }

        if (uploadedUrl) {
          generatedUrls.push(uploadedUrl);

          // Record into merchant's ImageLibrary
          await db.imageLibrary?.create?.({
            data: {
              tenantId: user.tenantId,
              name: `${businessName} AI Commercial Photo ${i + 1}`,
              url: uploadedUrl,
              folder: 'bgos_ai_photos',
              mediaType: 'image/webp',
              size: optimized.size,
            },
          }).catch(() => null);
        }
      } catch (saveErr) {
        const saveMsg = saveErr instanceof Error ? saveErr.message : String(saveErr);
        console.warn(`[business-images/generate] Scene ${i + 1} save warning:`, saveMsg);
        generationErrors.push(`Image processing failed: ${saveMsg}`);
      }
    }

    if (generatedUrls.length === 0) {
      const rawError = generationErrors[0] || 'Image generation failed to produce commercial assets.';
      const isKeyConfig = /Configure an active|credentials|API_KEY|AUTH_KEY|not configured/i.test(rawError);
      const isQuota = /429|402|quota|rate limit|neuron|allocation|daily.*limit|4006|3036/i.test(rawError);
      const isTimeout = !isQuota && !isKeyConfig && /timeout|abort|504|ETIMEDOUT/i.test(rawError);

      let userMessage = rawError;
      if (isKeyConfig) {
        userMessage = `AI provider credentials or AWS S3 storage are not configured: ${rawError}`;
      } else if (isQuota) {
        userMessage = `AI provider rate limit or quota exceeded. Please try again in a few moments.`;
      } else if (isTimeout) {
        userMessage = `AI diffusion rendering timed out. Please try another scene or retry.`;
      }

      const supportEmail = 'support@bgos.site';
      const subject = encodeURIComponent(`AI Image Generation Issue: ${businessName}`);
      const body = encodeURIComponent(`Business: ${businessName}\nCategory: ${category}\nError: ${rawError}`);
      const supportMailto = `mailto:${supportEmail}?subject=${subject}&body=${body}`;

      return NextResponse.json(
        {
          success: false,
          error: rawError,
          message: userMessage,
          supportEmail,
          supportSubject: `AI Image Generation Issue: ${businessName}`,
          supportMailto,
        },
        { status: 200 },
      );
    }

    const seo = await seoPromise;
    const newUsed = usedCount + generatedUrls.length;

    // Auto-save the primary generated AI photo as a Draft in SocialPost so closing the modal
    // preserves the image with full SEO metadata inside Media -> Not Posted (Drafts).
    const draftPostId = await saveGeneratedPhotoDraft({
      tenantId: user.tenantId,
      userId: user.id,
      businessName,
      activeSceneTitle,
      urls: generatedUrls,
      seo,
    });

    return NextResponse.json({
      success: true,
      businessName,
      category,
      urls: generatedUrls,
      url: generatedUrls[0] || null,
      draftPostId,
      count: generatedUrls.length,
      seo,
      quota: {
        used: newUsed,
        limit: quotaLimit,
        remaining: Math.max(0, quotaLimit - newUsed),
        tier: isTrial ? 'trial' : 'active',
      },
      message: `Successfully generated ${generatedUrls.length} commercial photo(s) for ${businessName}.`,
    });
  } catch (error: unknown) {
    console.error('[business-images/generate] Error:', error);
    return NextResponse.json(
      {
        success: false,
        error: error instanceof Error ? error.message : 'Failed to generate business images',
        message: 'Could not generate commercial image right now. Please try another scene.',
      },
      { status: 500 },
    );
  }
}

/**
 * Returns the current merchant's AI image generation quota details.
 * - Trial users: 5 total lifetime images.
 * - Active subscribers: 5 images per calendar day.
 */
export async function GET(request: NextRequest) {
  try {
    const user = await getAuthUser(request);
    if (!user || !user.tenantId) {
      return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
    }

    const { entitlement } = await loadTenantEntitlementInputs(user.tenantId);
    const isPaidSubscriber = entitlement.isPaid;
    const isTrial = !isPaidSubscriber;

    let usedCount = 0;
    if (isTrial) {
      usedCount = await (db.imageLibrary?.count?.({
        where: { tenantId: user.tenantId, folder: 'bgos_ai_photos' },
      }) ?? Promise.resolve(0)).catch(() => 0);
    } else {
      const startOfDay = new Date();
      startOfDay.setHours(0, 0, 0, 0);
      usedCount = await (db.imageLibrary?.count?.({
        where: {
          tenantId: user.tenantId,
          folder: 'bgos_ai_photos',
          createdAt: { gte: startOfDay },
        },
      }) ?? Promise.resolve(0)).catch(() => 0);
    }

    const quotaLimit = 5;
    return NextResponse.json({
      success: true,
      quota: {
        used: usedCount,
        limit: quotaLimit,
        remaining: Math.max(0, quotaLimit - usedCount),
        tier: isTrial ? 'trial' : 'active',
        limitReached: usedCount >= quotaLimit,
      },
    });
  } catch (err: unknown) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to retrieve image generation quota' },
      { status: 500 },
    );
  }
}
