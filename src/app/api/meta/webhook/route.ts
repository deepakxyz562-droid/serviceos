import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import { db } from '@/lib/db';
import { callAI, type ChatMessage } from '@/lib/ai-client';
import { decryptToken } from '@/lib/social/crypto';
import { resolveAllowedWebhookVerifyTokens } from '@/lib/whatsapp-config';
import {
  inferCommentRating,
  upsertMetaReviewCandidate,
} from '@/lib/reviews/sync-meta-service';
import { generateReviewReplyDraft } from '@/lib/reviews/generate-reply';
import { mergeReplyIntoResponseJson } from '@/lib/reviews/report-review-shared';
import {
  answerBusinessChatbotMessage,
  ensureAndSyncBusinessChatbot,
} from '@/lib/bgos-business-chatbot';
import { getBgosPublicBusinessProfileUncached } from '@/lib/bgos-public-business';
import { buildAgentPersonaDirective } from '@/features/forms/types/agent-types';
import { syncMetaDmToInbox } from '@/lib/meta/meta-inbox-bridge';
import {
  matchCommentTrigger,
  normalizeMetaReplyFlows,
  renderReplyFlowTemplate,
} from '@/lib/meta/reply-flow-config';

export const dynamic = 'force-dynamic';

/**
 * /api/meta/webhook — Meta Webhooks receiver for Instagram DMs + Messenger.
 * ─────────────────────────────────────────────────────────────────────────
 * Meta's Webhooks product sends ALL subscribed fields to ONE URL. We
 * configure the Meta App Dashboard to point at this route for both:
 *   - Instagram → "messages" field (Instagram Messaging)
 *   - Messenger → "messages" field (Page Messaging)
 *
 * The payload's `entry[].messaging[].recipient.id` tells us which Page /
 * IG Business Account received the message, which we map to a tenant via
 * the SocialAccount table.
 *
 * SECURITY: verifies X-Hub-Signature-256 (HMAC-SHA256 with APP_SECRET).
 * Fail-closed — rejects unsigned payloads (Meta App Review requires this).
 *
 * GET: webhook verification (hub.mode=subscribe, hub.verify_token).
 * POST: inbound DM → route to tenant's AI agent → reply via Send API.
 */

function getCandidateAppSecrets(): string[] {
  const candidates = [
    process.env.META_APP_SECRET,
    process.env.FACEBOOK_APP_SECRET,
    process.env.INSTAGRAM_APP_SECRET,
    process.env.WHATSAPP_APP_SECRET,
  ]
    .map((s) => (s || '').trim())
    .filter(Boolean);
  return Array.from(new Set(candidates));
}

function verifySignature(request: NextRequest, rawBody: string): boolean {
  const secrets = getCandidateAppSecrets();
  if (secrets.length === 0) {
    console.error('[meta/webhook] No Meta/Facebook/Instagram/WhatsApp APP_SECRET set — REJECTING payload (fail-closed).');
    return false;
  }
  const signature = request.headers.get('x-hub-signature-256');
  if (!signature) {
    console.warn('[meta/webhook] Missing X-Hub-Signature-256 header — rejecting');
    return false;
  }
  const a = Buffer.from(signature);
  for (const secret of secrets) {
    const expected = 'sha256=' + crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
    try {
      const b = Buffer.from(expected);
      if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
        return true;
      }
    } catch {
      // Continue checking remaining configured app secrets
    }
  }
  return false;
}

// GET — webhook verification
export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const mode = searchParams.get('hub.mode');
  const token = searchParams.get('hub.verify_token');
  const challenge = searchParams.get('hub.challenge');
  const validTokens = resolveAllowedWebhookVerifyTokens();

  if (mode === 'subscribe' && token && validTokens.has(token)) {
    return new NextResponse(challenge || '', {
      status: 200,
      headers: { 'Content-Type': 'text/plain' },
    });
  }
  return NextResponse.json({ error: 'Verification failed' }, { status: 403 });
}

// POST — inbound DM (Instagram or Messenger)
export async function POST(request: NextRequest) {
  const rawBody = await request.text();
  if (!verifySignature(request, rawBody)) {
    return NextResponse.json({ error: 'Invalid signature' }, { status: 403 });
  }

  let body: any;
  try {
    body = JSON.parse(rawBody);
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 });
  }

  const object = body?.object;
  const entries = body?.entry || [];

  if (object !== 'instagram' && object !== 'page') {
    return NextResponse.json({ ok: true, ignored: true });
  }

  for (const entry of entries) {
    const messaging = entry?.messaging || [];
    for (const event of messaging) {
      await processMessagingEvent(object, event, entry?.id);
    }
    const changes = entry?.changes || [];
    for (const change of changes) {
      await processCommentChangeEvent(object, entry?.id, change);
    }
  }

  return NextResponse.json({ ok: true });
}

async function processMessagingEvent(platform: string, event: any, entryId?: string) {
  const senderId = event?.sender?.id;
  const recipientId = event?.recipient?.id;
  const message = event?.message;

  if (!senderId || !recipientId || !message) return;
  // Prevent echo loops where our own outbound message triggers another AI reply
  if (message.is_echo || senderId === recipientId) return;

  const messageText = message.text || '';
  if (!messageText) return;

  const targetPlatform = platform === 'instagram' ? 'instagram' : 'facebook';
  let socialAccount = await db.socialAccount.findFirst({
    where: {
      platform: targetPlatform,
      accountId: recipientId,
      isActive: true,
    },
    select: { id: true, tenantId: true, accessToken: true, metadata: true },
  }).catch(() => null);

  if (!socialAccount && targetPlatform === 'instagram') {
    const igAccounts = await db.socialAccount.findMany({
      where: { platform: 'instagram', isActive: true },
      select: { id: true, accountId: true, tenantId: true, accessToken: true, metadata: true },
    }).catch(() => []);
    socialAccount =
      igAccounts.find((acc) => {
        if (entryId && acc.accountId === entryId) return true;
        try {
          const meta = acc.metadata ? JSON.parse(acc.metadata) : {};
          return (
            meta?.pageId === recipientId ||
            meta?.igBusinessId === recipientId ||
            (entryId && (meta?.pageId === entryId || meta?.igBusinessId === entryId))
          );
        } catch {
          return false;
        }
      }) || null;
  }

  if (!socialAccount) {
    console.warn(`[meta/webhook] No SocialAccount for ${platform} recipient ${recipientId}`);
    return;
  }

  const [agent, tenantRow] = await Promise.all([
    db.formAgent.findFirst({
      where: { tenantId: socialAccount.tenantId, status: 'active' },
      select: { id: true, slug: true, configJson: true },
    }).catch(() => null),
    db.tenant.findUnique({
      where: { id: socialAccount.tenantId },
      select: { settingsJson: true },
    }).catch(() => null),
  ]);

  let tenantSettings: Record<string, any> = {};
  try {
    tenantSettings = tenantRow?.settingsJson ? JSON.parse(tenantRow.settingsJson) : {};
  } catch {}
  const replyFlows = normalizeMetaReplyFlows(tenantSettings.metaReplyFlows, tenantSettings);
  if (
    replyFlows.dm.mode === 'human_only' ||
    (platform === 'instagram' && tenantSettings.omnichannelAutoReply?.instagram?.enabled === false)
  ) {
    // Still sync inbound DM to Unified Inbox even when auto-reply is off
    await syncMetaDmToInbox({
      tenantId: socialAccount.tenantId,
      channel: 'instagram',
      externalUserId: senderId,
      direction: 'inbound',
      content: messageText,
      externalId: message.mid || `${senderId}-${Date.now()}`,
      status: 'received',
    }).catch(() => null);
    return;
  }

  console.log(`[meta/webhook] inbound DM on ${platform}: tenant=${socialAccount.tenantId} agent=${agent?.id || 'none'} from=${senderId} text="${messageText.slice(0, 50)}"`);

  const dmChannel = platform === 'instagram' ? 'instagram' : 'messenger';
  const dmExternalId = message.mid || `${senderId}-${Date.now()}`;

  // 1. Persist inbound message in UnifiedMessage + Omnichannel Inbox (Conversation + InboxMessage)
  const [, inboxSync] = await Promise.all([
    db.unifiedMessage
      .create({
        data: {
          tenantId: socialAccount.tenantId,
          channel: dmChannel,
          direction: 'inbound',
          senderId,
          recipientId,
          content: messageText,
          externalId: dmExternalId,
          status: 'received',
        },
      })
      .catch((e) => {
        console.warn(`[meta/webhook] failed to persist UnifiedMessage:`, e instanceof Error ? e.message : e);
        return null;
      }),
    syncMetaDmToInbox({
      tenantId: socialAccount.tenantId,
      channel: dmChannel,
      externalUserId: senderId,
      direction: 'inbound',
      content: messageText,
      externalId: dmExternalId,
      status: 'received',
    }).catch(() => null),
  ]);

  if (inboxSync?.aiPaused) {
    console.log(`[meta/webhook] AI paused by human takeover for ${dmChannel} sender=${senderId} — skipping auto-reply`);
    return;
  }

  // 2. Resolve Page/IG access token
  const accessToken = socialAccount.accessToken ? decryptToken(socialAccount.accessToken) : null;
  if (!accessToken) {
    console.warn(`[meta/webhook] Missing access token for ${platform} account ${recipientId}`);
    return;
  }

  // 3. Load recent conversation history for context
  const recentMessages = await db.unifiedMessage.findMany({
    where: {
      tenantId: socialAccount.tenantId,
      channel: platform === 'instagram' ? 'instagram' : 'messenger',
      OR: [
        { senderId, recipientId },
        { senderId: recipientId, recipientId: senderId },
      ],
    },
    orderBy: { createdAt: 'desc' },
    take: 6,
    select: { direction: true, content: true },
  }).catch(() => []);

  const conversationHistory: ChatMessage[] = recentMessages
    .reverse()
    .map((m) => ({
      role: m.direction === 'inbound' ? ('user' as const) : ('assistant' as const),
      content: m.content,
    }));

  // 4. Generate grounded reply reusing Business Chatbot Brain (GBP + Website + FAQs + Persona)
  let replyText = '';
  try {
    const profile = await getBgosPublicBusinessProfileUncached(socialAccount.tenantId).catch(() => null);
    if (profile) {
      const botRes = await answerBusinessChatbotMessage({
        profile,
        message: messageText,
        history: conversationHistory.map((m) => ({
          role: m.role,
          content: m.content,
        })),
      });
      replyText = (botRes.reply || '')
        .replace(/<<<SUGGESTIONS:[\s\S]*?>>>/g, '')
        .replace(/\*\*(.+?)\*\*/g, '$1')
        .trim();
    }
  } catch (botErr) {
    console.warn('[meta/webhook] Business chatbot fallback to callAI:', botErr);
  }

  if (!replyText) {
    const synced = await ensureAndSyncBusinessChatbot(socialAccount.tenantId, {
      triggerSource: `${platform}_dm`,
    }).catch(() => null);
    let agentConfig: any = synced?.agent || {};
    if (!synced?.agent && agent?.configJson) {
      try {
        agentConfig = JSON.parse(agent.configJson);
      } catch {}
    }
    const agentName = agentConfig.name || 'AI Assistant';
    const personaDirective = buildAgentPersonaDirective(agentConfig);
    const systemPrompt = [
      agentConfig.knowledge?.systemPrompt ||
        `You are ${agentName}, a polite and helpful assistant for this business. Provide brief, friendly answers to customer inquiries.`,
      personaDirective,
    ]
      .filter(Boolean)
      .join('\n\n');

    const aiResult = await callAI({
      messages: [
        { role: 'system', content: systemPrompt },
        ...conversationHistory,
        { role: 'user', content: messageText },
      ],
      temperature: 0.7,
      maxTokens: 350,
      usageContext: {
        tenantId: socialAccount.tenantId,
        feature: platform === 'instagram' ? 'instagram_dm' : 'messenger_dm',
      },
    }).catch((err) => {
      console.error('[meta/webhook] callAI error:', err);
      return null;
    });
    replyText = aiResult?.content?.trim() || '';
  }
  if (!replyText) {
    console.warn('[meta/webhook] AI returned empty response — skipping outbound reply');
    return;
  }

  // 6. Send reply via Meta Graph Send API
  try {
    const sendUrl = 'https://graph.facebook.com/v21.0/me/messages';
    const sendPayload: Record<string, unknown> = {
      recipient: { id: senderId },
      message: { text: replyText },
    };
    if (platform !== 'instagram') {
      sendPayload.messaging_type = 'RESPONSE';
    }

    const metaSendRes = await fetch(sendUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify(sendPayload),
    });

    const sendData = await metaSendRes.json().catch(() => ({}));
    const sentOk = metaSendRes.ok;
    if (!sentOk) {
      console.warn(`[meta/webhook] Send API error (${metaSendRes.status}):`, sendData);
    }

    // 7. Persist outbound message in UnifiedMessage + Omnichannel Inbox
    const outboundExtId = sendData?.message_id || `out_${senderId}_${Date.now()}`;
    await Promise.all([
      db.unifiedMessage
        .create({
          data: {
            tenantId: socialAccount.tenantId,
            channel: dmChannel,
            direction: 'outbound',
            senderId: recipientId,
            recipientId: senderId,
            content: replyText,
            externalId: outboundExtId,
            status: sentOk ? 'sent' : 'failed',
          },
        })
        .catch(() => {}),
      syncMetaDmToInbox({
        tenantId: socialAccount.tenantId,
        channel: dmChannel,
        externalUserId: senderId,
        direction: 'outbound',
        content: replyText,
        externalId: outboundExtId,
        status: sentOk ? 'sent' : 'failed',
      }).catch(() => {}),
    ]);
  } catch (sendErr) {
    console.error('[meta/webhook] Send API fetch failed:', sendErr);
  }
}

async function processCommentChangeEvent(platform: string, entryId: string, change: any) {
  const field = change?.field;
  if (field !== 'comments' && field !== 'feed' && field !== 'ratings') return;
  const val = change?.value;
  if (!val) return;

  const isIg = platform === 'instagram';
  const commentId = val.id || val.comment_id || val.open_graph_story_id;
  const commentText = (val.text || val.message || val.review_text || '').trim();
  const fromUser = val.from || val.reviewer;
  const fromId = fromUser?.id;
  const fromName = fromUser?.name || fromUser?.username || 'there';

  if (!commentId || !commentText) return;
  if (fromId && fromId === entryId) return;

  const socialAccount = await db.socialAccount.findFirst({
    where: {
      platform: isIg ? 'instagram' : 'facebook',
      accountId: entryId,
      isActive: true,
    },
    select: { id: true, tenantId: true, accountId: true, accessToken: true },
  }).catch(() => null);

  if (!socialAccount) return;

  const accessToken = socialAccount.accessToken ? decryptToken(socialAccount.accessToken) : null;

  const tenant = await db.tenant.findUnique({
    where: { id: socialAccount.tenantId },
    select: { name: true, slug: true, website: true, settingsJson: true },
  }).catch(() => null);

  const businessName = tenant?.name || 'our team';
  let settings: Record<string, any> = {};
  try {
    settings = tenant?.settingsJson ? JSON.parse(tenant.settingsJson) : {};
  } catch {}

  const autoReplyReviews = settings.autoReplyReviews || {};
  const igOmni = settings.omnichannelAutoReply?.instagram || {};
  const fbOmni = settings.omnichannelAutoReply?.facebook || {};
  const autoReplyEnabled = isIg
    ? igOmni.enabled ?? autoReplyReviews.enabled ?? true
    : autoReplyReviews.enabled ?? fbOmni.enabled ?? false;
  const autoPublish = autoReplyReviews.autoPublish !== false;
  const minRating = typeof autoReplyReviews.minRating === 'number' ? autoReplyReviews.minRating : 4;
  const replyLanguage = settings.replySettings?.replyLanguage || 'English';
  const commentToDmEnabled = isIg
    ? igOmni.commentToDmEnabled !== false
    : fbOmni.commentToDmEnabled !== false;

  const isRatingEvent = field === 'ratings';
  const inferredRating = isRatingEvent
    ? val.recommendation_type === 'negative'
      ? 1
      : typeof val.rating === 'number' && val.rating >= 1 && val.rating <= 5
        ? Math.round(val.rating)
        : 5
    : inferCommentRating(commentText);

  const source: 'facebook' | 'instagram' = isIg ? 'instagram' : 'facebook';
  const externalId = isRatingEvent
    ? `fb_rating:${entryId}:${commentId}`
    : isIg
      ? `ig_comment:${commentId}`
      : `fb_comment:${commentId}`;

  const upserted = await upsertMetaReviewCandidate(socialAccount.tenantId, {
    externalId,
    source,
    metaKind: isRatingEvent ? 'facebook_rating' : isIg ? 'instagram_comment' : 'facebook_comment',
    authorName: fromName,
    rating: inferredRating,
    comment: commentText,
    createdTime: new Date().toISOString(),
    replyTargetId: String(commentId),
    accountId: socialAccount.accountId,
    permalink: val.permalink_url || null,
  }).catch(() => null);

  if (!accessToken) return;

  const replyFlows = normalizeMetaReplyFlows(settings.metaReplyFlows, settings);
  const commentFlow = replyFlows.comment;
  const hasTrigger = !isRatingEvent && matchCommentTrigger(commentText, commentFlow);
  const wantsAiPublic =
    commentFlow.mode === 'ai_only' || commentFlow.mode === 'ai_and_dm';
  const wantsDmFlow =
    commentFlow.mode === 'comment_to_dm' || commentFlow.mode === 'ai_and_dm';

  let publicReply = '';
  const shouldDraftPublicReply =
    commentFlow.mode !== 'manual' &&
    wantsAiPublic &&
    autoReplyEnabled &&
    autoPublish &&
    (isIg ? true : inferredRating >= minRating);
  if (shouldDraftPublicReply) {
    try {
      const drafted = await generateReviewReplyDraft({
        tenantId: socialAccount.tenantId,
        author: fromName,
        rating: inferredRating,
        comment: commentText,
        language: replyLanguage,
        timeoutMs: 7000,
        variationSeed: String(commentId),
      });
      publicReply = drafted.replyText;
    } catch {}
  }

  const publicSiteUrl =
    commentFlow.dmLink ||
    tenant?.website ||
    (tenant?.slug ? `https://${tenant.slug}.bgos.site` : 'https://bgos.site');

  if (!publicReply && hasTrigger && wantsDmFlow && commentToDmEnabled) {
    publicReply = renderReplyFlowTemplate(commentFlow.publicReplyTemplate, {
      name: fromName,
      business: businessName,
      link: publicSiteUrl,
    });
  }

  if (publicReply) {
    let publishedToMeta = false;
    let metaReplyId: string | undefined;
    let metaError: string | null = null;
    try {
      const commentReplyUrl = isIg
        ? `https://graph.facebook.com/v21.0/${encodeURIComponent(String(commentId))}/replies`
        : `https://graph.facebook.com/v21.0/${encodeURIComponent(String(commentId))}/comments`;
      const replyBody = new URLSearchParams();
      replyBody.set('message', publicReply);
      replyBody.set('access_token', accessToken);
      const replyRes = await fetch(commentReplyUrl, {
        method: 'POST',
        body: replyBody,
      });
      const replyData = await replyRes.json().catch(() => ({}));
      if (replyRes.ok) {
        publishedToMeta = true;
        metaReplyId = replyData?.id;
      } else {
        metaError = replyData?.error?.message || `HTTP ${replyRes.status}`;
      }
    } catch (err) {
      metaError = err instanceof Error ? err.message : String(err);
      console.warn('[meta/webhook] Failed to post public comment reply:', err);
    }

    if (upserted?.review?.id) {
      await db.review
        .update({
          where: { id: upserted.review.id },
          data: {
            responseJson: mergeReplyIntoResponseJson(upserted.review.responseJson, {
              text: publicReply,
              repliedAt: new Date().toISOString(),
              repliedBy: 'BGOS AI Reputation Agent',
              publishedToMeta,
              metaReplyId,
              metaError,
            }),
          },
        })
        .catch(() => {});
    }
  }

  // Send private DM only for matching trigger when Comment-to-DM is enabled
  if (hasTrigger && wantsDmFlow && commentToDmEnabled) {
    try {
      const sendUrl = 'https://graph.facebook.com/v21.0/me/messages';
      const privateDmText = renderReplyFlowTemplate(commentFlow.dmTemplate, {
        name: fromName,
        business: businessName,
        link: publicSiteUrl,
      });

      const sendPayload: Record<string, unknown> = {
        recipient: { comment_id: commentId },
        message: { text: privateDmText },
      };
      if (!isIg) {
        sendPayload.messaging_type = 'RESPONSE';
      }

      const dmRes = await fetch(sendUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify(sendPayload),
      });
      const dmData = await dmRes.json().catch(() => ({}));
      if (!dmRes.ok) {
        console.warn(`[meta/webhook] Comment-to-DM failed (${dmRes.status}):`, dmData);
      }
      const commentDmExtId = dmData?.message_id || `comment_dm_${commentId}_${Date.now()}`;
      await Promise.all([
        db.unifiedMessage
          .create({
            data: {
              tenantId: socialAccount.tenantId,
              channel: isIg ? 'instagram' : 'messenger',
              direction: 'outbound',
              senderId: entryId,
              recipientId: fromId || String(commentId),
              content: privateDmText,
              externalId: commentDmExtId,
              status: dmRes.ok ? 'sent' : 'failed',
            },
          })
          .catch(() => {}),
        fromId
          ? syncMetaDmToInbox({
              tenantId: socialAccount.tenantId,
              channel: isIg ? 'instagram' : 'messenger',
              externalUserId: String(fromId),
              senderName: fromName,
              direction: 'outbound',
              content: privateDmText,
              externalId: commentDmExtId,
              status: dmRes.ok ? 'sent' : 'failed',
            }).catch(() => {})
          : Promise.resolve(null),
      ]);
    } catch (err) {
      console.warn('[meta/webhook] Failed to send private DM from comment:', err);
    }
  }
}

