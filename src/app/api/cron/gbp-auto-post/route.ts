import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { callAI } from '@/lib/ai-client';
import { publishPost, resolvePostApprovalStatus } from '@/lib/social/publisher';
import { logActivity } from '@/lib/activity-log';
import { formatSeoKeywordsPromptSection, getTenantSeoContext } from '@/lib/gbp/seo-context';

export const dynamic = 'force-dynamic';

/**
 * GET/POST /api/cron/gbp-auto-post
 *
 * Autonomous GBP Posting Engine:
 * Publishes 1-2 SEO-rich Google Business Profile posts weekly on autopilot.
 * Evaluates active tenants with connected Google Business accounts, crafts
 * localized high-converting offers/updates via AI, and publishes them directly
 * to Google Maps.
 */
export async function GET(request: NextRequest) {
  return handleAutoPost(request);
}

export async function POST(request: NextRequest) {
  return handleAutoPost(request);
}

async function handleAutoPost(request: NextRequest) {
  try {
    const authHeader = request.headers.get('authorization');
    const cronSecret = process.env.CRON_SECRET;
    const { searchParams } = new URL(request.url);
    const secretParam = searchParams.get('secret');

    if (cronSecret && authHeader !== `Bearer ${cronSecret}` && secretParam !== cronSecret) {
      if (process.env.NODE_ENV === 'production') {
        return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
      }
    }

    // 1. Fetch tenants with active Google Business Profile connection
    const tenants = await db.tenant.findMany({
      where: {
        socialAccounts: {
          some: { platform: 'googlebusiness', isActive: true },
        },
      },
      select: {
        id: true,
        name: true,
        city: true,
        settingsJson: true,
        brandProfile: true,
        socialAccounts: {
          where: { platform: 'googlebusiness', isActive: true },
          take: 1,
        },
      },
      take: 50,
    });

    let publishedCount = 0;
    const now = new Date();
    const threeDaysAgo = new Date(now.getTime() - 72 * 60 * 60 * 1000);

    for (const tenant of tenants) {
      const gbpAccount = tenant.socialAccounts[0];
      if (!gbpAccount) continue;

      // Check if tenant has auto-posting enabled in settings
      // SAFE-BY-DEFAULT: auto-posting to a live Google Business Profile is
      // strictly opt-in. Tenants must explicitly enable it (GBP AI Agents hub
      // → automations). Absent/unknown config → NEVER auto-post.
      let settings: Record<string, any> = {};
      try {
        settings = JSON.parse(tenant.settingsJson || '{}');
      } catch {}

      if (settings.autoGbpPosting !== true) {
        continue; // Not explicitly enabled → skip (safe default)
      }

      // Check cadence: only post if no auto-post in the last 72 hours (maintains 1-2 posts/week)
      const recentPost = await db.socialPost.findFirst({
        where: {
          tenantId: tenant.id,
          createdAt: { gte: threeDaysAgo },
          content: { contains: '#LocalUpdate' },
        },
      });

      if (recentPost) {
        continue; // Already posted recently this week
      }

      // 2. Generate SEO-rich localized post with AI (grounded in real Google Search Terms)
      const businessName = tenant.brandProfile?.businessName || tenant.name || 'Our Team';
      const industry = tenant.brandProfile?.industry || 'Professional Services';
      const location = tenant.brandProfile?.location || tenant.city || 'your area';
      const seoSection = formatSeoKeywordsPromptSection(await getTenantSeoContext(tenant.id));

      const prompt = `You are a Google Local SEO copywriter. Write a 1-2 paragraph Google Business Profile update for:
- Business: ${businessName}
- Industry: ${industry}
- Location: ${location}
${seoSection ? `\n${seoSection}` : ''}

Requirements:
1. Enthusiastic, professional, trustworthy tone.
2. Highlight quality, reliability, and prompt service.
3. Include high-intent local search keywords naturally.
4. Conclude with a clear call-to-action to book or call today.
5. End with the tag #LocalUpdate.
6. Keep under 300 words.`;

      let postContent = '';
      try {
        const aiRes = await callAI({
          messages: [
            { role: 'system', content: 'You are an expert Google Business Profile copywriter.' },
            { role: 'user', content: prompt },
          ],
          usageContext: { tenantId: tenant.id, feature: 'gbp_auto_post' },
        });
        postContent = typeof aiRes === 'string' ? aiRes : (aiRes as any)?.content || (aiRes as any)?.text || '';
      } catch {
        postContent = `Looking for trusted ${industry} in ${location}? ${businessName} delivers reliable, top-rated service backed by 5-star customer reviews. Contact our team today for fast quotes and priority appointment slots! #LocalUpdate`;
      }

      if (!postContent.trim()) {
        postContent = `Reliable ${industry} in ${location}. Contact ${businessName} today to book your service appointment! #LocalUpdate`;
      }

      // 3. Persist post record in database (text-only GBP update — photos are only
      // attached when the tenant has approved uploaded media in the photo drip queue)
      const queuedCandidates = await db.socialPost.findMany({
        where: {
          tenantId: tenant.id,
          status: 'scheduled',
          mediaUrls: { not: '[]' },
        },
        orderBy: { createdAt: 'asc' },
        take: 15,
        select: { id: true, mediaUrls: true, approvalStatus: true, gbpOfferData: true },
      });
      const queuedPhotoPost = queuedCandidates.find(
        (p) => resolvePostApprovalStatus(p) === 'approved',
      );

      let mediaUrls: string[] = [];
      if (queuedPhotoPost?.mediaUrls) {
        try {
          const queued = JSON.parse(queuedPhotoPost.mediaUrls);
          if (Array.isArray(queued) && typeof queued[0] === 'string' && queued[0].startsWith('http')) {
            mediaUrls = [queued[0]];
          }
        } catch {}
      }

      const postRecord = await db.socialPost.create({
        data: {
          tenantId: tenant.id,
          content: postContent.trim(),
          mediaUrls: JSON.stringify(mediaUrls),
          publishTargets: JSON.stringify([
            { platform: 'googlebusiness', socialAccountId: gbpAccount.id, status: 'pending' },
          ]),
          gbpPostType: 'whats_new',
          status: 'scheduled',
          approvalStatus: 'approved',
          createdById: 'system-gbp-autopost',
        },
      });

      // 4. Publish via orchestrator (decrypts + refreshes OAuth token automatically)
      try {
        await publishPost(postRecord.id);
        const finalized = await db.socialPost.findUnique({
          where: { id: postRecord.id },
          select: { status: true, failureReason: true },
        });
        if (finalized?.status !== 'published') {
          throw new Error(finalized?.failureReason || `GBP publish status: ${finalized?.status || 'failed'}`);
        }

        publishedCount++;

        try {
          await logActivity({
            tenantId: tenant.id,
            action: 'auto_gbp_post_published',
            entityType: 'social_post',
            entityId: postRecord.id,
            description: `Auto-posted GBP update (${postContent.length} chars).`,
            metadataJson: JSON.stringify({ platform: 'googlebusiness', contentLength: postContent.length }),
          });
        } catch {}
      } catch (publishErr) {
        // If Google API allowlist is pending or rate-limited, leave as draft/scheduled so owner can review
        console.warn(`[cron/gbp-auto-post] Post publish skipped for tenant ${tenant.id}:`, publishErr);
        await db.socialPost.update({
          where: { id: postRecord.id },
          data: { status: 'scheduled' },
        });
      }
    }

    return NextResponse.json({
      success: true,
      tenantsChecked: tenants.length,
      publishedCount,
      timestamp: new Date().toISOString(),
    });
  } catch (err: any) {
    console.error('[cron/gbp-auto-post] Error running auto-posting job:', err);
    return NextResponse.json({ error: err.message || 'Auto-posting job failed' }, { status: 500 });
  }
}
