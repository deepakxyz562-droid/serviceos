import { db } from '@/lib/db';
import { sendWhatsAppMessage } from '@/lib/whatsapp-send';
import { prepareGoogleAccount } from '@/lib/social/google-account-helper';
import { fetchGoogleBusinessReviews } from '@/lib/social/adapters/googlebusiness';
import { resolveConciergeEntitlement } from './whatsapp-concierge-entitlement';
import {
  isRestaurantCategory,
  pickRestaurantPhotoPrompt,
  shouldPromptRestaurantPhotoToday,
  type RestaurantPhotoCadence,
} from '@/lib/gbp/restaurant-growth';
import {
  BGOS_CONCIERGE_CHANNEL,
  parseConciergeState,
  saveConciergeSessionState,
} from './whatsapp-concierge-state';

const SESSION_WINDOW_MS = 23 * 60 * 60 * 1000;

export interface ConciergeDailyDigestResult {
  checkedCount: number;
  sentCount: number;
  skippedCount: number;
}

/**
 * Daily proactive WhatsApp check-in for subscribed & active 7-day trial BGOS
 * users:
 *   1. Reminds them to create & publish today's multi-channel post if none exists today.
 *   2. Alerts them if they have unreplied Google Business reviews and offers 1-tap AI reply.
 */
export async function processBgosConciergeDailyDigest(
  now = new Date(),
): Promise<ConciergeDailyDigestResult> {
  const todayStr = now.toISOString().slice(0, 10);
  const startOfDay = new Date(`${todayStr}T00:00:00.000Z`);

  const conversations = await db.conversation
    .findMany({
      where: {
        channel: BGOS_CONCIERGE_CHANNEL,
        status: 'active',
        aiPaused: false,
      },
      orderBy: { updatedAt: 'desc' },
      take: 200,
      select: {
        id: true,
        tenantId: true,
        customerPhone: true,
        customerName: true,
        metadataJson: true,
      },
    })
    .catch(() => []);

  let sentCount = 0;
  let skippedCount = 0;
  const nowMs = now.getTime();
  const templateName = (process.env.BGOS_DAILY_WHATSAPP_TEMPLATE || '').trim();

  for (const conv of conversations) {
    if (!conv.tenantId || !conv.customerPhone) {
      skippedCount++;
      continue;
    }

    const state = parseConciergeState(conv.metadataJson);
    if (state.optedOut || !state.gbpTenantId || state.lastDailyDigestDate === todayStr) {
      skippedCount++;
      continue;
    }

    const entitlement = await resolveConciergeEntitlement({
      senderPhone: conv.customerPhone,
      gbpTenantId: state.gbpTenantId,
    });
    if (!entitlement.entitled) {
      skippedCount++;
      continue;
    }

    const postsToday = await db.socialPost
      .count({
        where: {
          tenantId: state.gbpTenantId,
          createdAt: { gte: startOfDay },
        },
      })
      .catch(() => 0);

    let unrepliedCount = 0;
    const gbpAccount = await prepareGoogleAccount(state.gbpTenantId).catch(() => null);
    if (gbpAccount) {
      const reviews = await fetchGoogleBusinessReviews(gbpAccount).catch(() => null);
      unrepliedCount = (reviews?.reviews || []).filter(
        (r: any) => !r.reply?.comment && !r.reviewReply?.comment,
      ).length;
    }

    // Check restaurant photo freshness (smart 48h default or configurable 'daily')
    let restaurantPhotoPrompt: string | null = null;
    try {
      const [tenantRow, latestMediaPost] = await Promise.all([
        db.tenant.findUnique({
          where: { id: state.gbpTenantId },
          select: { industry: true, settingsJson: true },
        }),
        db.socialPost.findFirst({
          where: { tenantId: state.gbpTenantId, mediaUrls: { not: '[]' } },
          orderBy: { createdAt: 'desc' },
          select: { createdAt: true },
        }),
      ]);
      const isRest = isRestaurantCategory(tenantRow?.industry);
      let cadence: RestaurantPhotoCadence = 'smart_48h';
      try {
        const s = JSON.parse(tenantRow?.settingsJson || '{}');
        if (s?.restaurantPhotoCadence === 'daily') cadence = 'daily';
      } catch {}
      if (
        shouldPromptRestaurantPhotoToday({
          isRestaurant: isRest,
          lastPhotoUploadedAt: latestMediaPost?.createdAt || null,
          cadence,
          now,
        })
      ) {
        restaurantPhotoPrompt = pickRestaurantPhotoPrompt(state.language || 'hindi', now);
      }
    } catch {
      // Non-blocking
    }

    if (postsToday > 0 && unrepliedCount === 0 && !restaurantPhotoPrompt) {
      skippedCount++;
      continue;
    }

    const firstName =
      (conv.customerName || 'Business Owner').trim().split(/\s+/)[0] || 'Business Owner';
    const isEn = state.language === 'english';
    const parts: string[] = [];
    if (postsToday === 0) {
      parts.push(
        isEn
          ? `• You haven't published a post today for *${state.businessName || 'your business'}*.`
          : `• Aaj aapne *${state.businessName || 'apne business'}* ke liye koi post nahi daali hai.`,
      );
    }
    if (unrepliedCount > 0) {
      parts.push(
        isEn
          ? `• You have *${unrepliedCount} unreplied Google review(s)* waiting.`
          : `• Aapke *${unrepliedCount} Google review(s)* par reply baaki hai.`,
      );
    }
    if (restaurantPhotoPrompt) {
      parts.push(`• 📸 ${restaurantPhotoPrompt}`);
    }

    const bodyMsg = isEn
      ? `☀️ Good morning ${firstName}!\n\n${parts.join('\n')}\n\nTap below and I'll handle it in 10 seconds:`
      : `☀️ Namaste ${firstName} ji!\n\n${parts.join('\n')}\n\nNeeche tap karein — main 10 seconds mein ready kar dunga:`;

    const lastInboundMs = state.lastInboundAt ? Date.parse(state.lastInboundAt) : 0;
    const inside24h = Boolean(lastInboundMs && nowMs - lastInboundMs < SESSION_WINDOW_MS);

    let sendRes: { success: boolean } = { success: false };
    if (inside24h) {
      const buttons: Array<{ id: string; title: string }> = [];
      if (postsToday === 0) {
        buttons.push({
          id: 'concierge_create_post',
          title: (isEn ? "Create Today's Post" : 'Aaj ki Post Banao').slice(0, 20),
        });
      }
      if (unrepliedCount > 0) {
        buttons.push({
          id: 'concierge_reply_reviews',
          title: (isEn ? 'Reply Reviews' : 'Reviews Reply').slice(0, 20),
        });
      }
      sendRes = await sendWhatsAppMessage({
        tenantId: conv.tenantId,
        to: conv.customerPhone,
        type: 'interactive',
        message: bodyMsg,
        interactiveButtons: buttons,
      });
    } else if (templateName) {
      sendRes = await sendWhatsAppMessage({
        tenantId: conv.tenantId,
        to: conv.customerPhone,
        type: 'template',
        templateName,
        templateLanguage: isEn ? 'en' : 'en',
        message: bodyMsg,
      });
    }

    if (sendRes.success) {
      sentCount++;
      await saveConciergeSessionState({
        conversationDbId: conv.id,
        state: {
          ...state,
          lastDailyDigestDate: todayStr,
          lastOutboundAt: now.toISOString(),
        },
        lastDirection: 'outbound',
        lastMessageBody: bodyMsg,
      });
    } else {
      skippedCount++;
    }
  }

  return {
    checkedCount: conversations.length,
    sentCount,
    skippedCount,
  };
}
