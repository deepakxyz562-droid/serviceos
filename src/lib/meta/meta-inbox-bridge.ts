import { db } from '@/lib/db';
import { decryptToken } from '@/lib/social/crypto';
import { fetchFacebookConversations } from '@/lib/social/adapters/facebook';
import { fetchInstagramConversations } from '@/lib/social/adapters/instagram';
import { syncMetaReviewsForTenant } from '@/lib/reviews/sync-meta-service';
import type { SocialAccountData } from '@/lib/social/types';

export type MetaDmChannel = 'instagram' | 'messenger';

export function buildMetaConversationId(channel: MetaDmChannel, externalUserId: string): string {
  return `meta_${channel}_${externalUserId}`;
}

/**
 * Upserts a Conversation + InboxMessage for an Instagram DM or Facebook Messenger
 * chat so it appears live in BGOS Web & Mobile Omnichannel Inbox.
 */
export async function syncMetaDmToInbox(params: {
  tenantId: string;
  channel: MetaDmChannel;
  externalUserId: string;
  senderName?: string;
  direction: 'inbound' | 'outbound';
  content: string;
  externalId?: string | null;
  status?: 'received' | 'sent' | 'delivered' | 'failed';
  messageAt?: Date | string | null;
}): Promise<{ conversationDbId: string; aiPaused: boolean } | null> {
  const cleanUserId = (params.externalUserId || '').trim();
  if (!cleanUserId || !params.tenantId) return null;

  const conversationId = buildMetaConversationId(params.channel, cleanUserId);
  const fallbackName =
    params.senderName ||
    (params.channel === 'instagram' ? `Instagram (${cleanUserId.slice(-4)})` : `Messenger (${cleanUserId.slice(-4)})`);

  let existing = await db.conversation
    .findUnique({
      where: { conversationId },
      select: { id: true, aiPaused: true, lastMessageAt: true },
    })
    .catch(() => null);

  // Check duplicate BEFORE touching Conversation.lastMessageAt so re-syncing
  // historical Instagram/Messenger messages never overwrites their timestamp to now().
  if (params.externalId && existing) {
    const dup = await db.inboxMessage
      .findFirst({
        where: { tenantId: params.tenantId, channel: params.channel, externalId: params.externalId },
        select: { id: true },
      })
      .catch(() => null);
    if (dup) {
      return { conversationDbId: existing.id, aiPaused: Boolean(existing.aiPaused) };
    }
  }

  const parsedMsgAt = params.messageAt ? new Date(params.messageAt) : null;
  const effectiveMsgAt =
    parsedMsgAt && !Number.isNaN(parsedMsgAt.getTime()) ? parsedMsgAt : new Date();

  const extractedEmail =
    params.direction === 'inbound'
      ? params.content.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/)?.[0] || null
      : null;
  const extractedPhone =
    params.direction === 'inbound'
      ? params.content.match(/(?:\+?\d[\d\s\-()]{7,16}\d)/)?.[0]?.trim() || null
      : null;

  if (!existing) {
    existing = await db.conversation
      .create({
        data: {
          conversationId,
          customerPhone: extractedPhone || cleanUserId,
          customerEmail: extractedEmail || undefined,
          customerWhatsappId: cleanUserId,
          customerName: fallbackName,
          channel: params.channel,
          status: 'active',
          currentStage: 'greeting',
          lastMessageAt: effectiveMsgAt,
          lastMessageBody: params.content.slice(0, 500),
          lastDirection: params.direction,
          tenantId: params.tenantId,
        },
        select: { id: true, aiPaused: true, lastMessageAt: true },
      })
      .catch(() => null);
  } else {
    const prevAtMs = existing.lastMessageAt ? new Date(existing.lastMessageAt).getTime() : 0;
    const isNewer = !prevAtMs || effectiveMsgAt.getTime() >= prevAtMs;
    await db.conversation
      .update({
        where: { id: existing.id },
        data: {
          ...(isNewer
            ? {
                lastMessageAt: effectiveMsgAt,
                lastMessageBody: params.content.slice(0, 500),
                lastDirection: params.direction,
              }
            : {}),
          ...(params.senderName ? { customerName: params.senderName } : {}),
          ...(extractedEmail ? { customerEmail: extractedEmail } : {}),
          ...(extractedPhone ? { customerPhone: extractedPhone } : {}),
        },
      })
      .catch(() => {});
  }

  if (!existing) return null;

  await db.inboxMessage
    .create({
      data: {
        tenantId: params.tenantId,
        conversationId,
        channel: params.channel,
        direction: params.direction,
        senderName:
          params.direction === 'outbound'
            ? 'AI Assistant'
            : params.senderName || fallbackName,
        content: params.content,
        messageType: 'text',
        externalId: params.externalId || undefined,
        status: params.status || (params.direction === 'outbound' ? 'sent' : 'received'),
      },
    })
    .catch(() => {});

  return { conversationDbId: existing.id, aiPaused: Boolean(existing.aiPaused) };
}

/**
 * Send an outbound DM reply via Meta Graph API (Instagram Messaging / Facebook Messenger).
 */
export async function sendMetaDmReply(params: {
  tenantId: string;
  channel: MetaDmChannel | 'facebook';
  recipientId: string;
  messageText: string;
}): Promise<{ ok: boolean; messageId?: string; error?: string }> {
  const platform = params.channel === 'instagram' ? 'instagram' : 'facebook';
  const accounts = await db.socialAccount
    .findMany({
      where: {
        tenantId: params.tenantId,
        platform,
        isActive: true,
      },
      orderBy: { updatedAt: 'desc' },
      select: { accountId: true, accessToken: true },
    })
    .catch(() => []);

  const tokens = accounts
    .map((a) => (a.accessToken ? decryptToken(a.accessToken) : null))
    .filter((t): t is string => Boolean(t));

  if (tokens.length === 0) {
    return { ok: false, error: `No active ${platform} access token found for tenant.` };
  }

  const sendPayload: Record<string, unknown> = {
    recipient: { id: params.recipientId },
    message: { text: params.messageText },
  };
  if (platform !== 'instagram') {
    sendPayload.messaging_type = 'RESPONSE';
  }

  let lastError = 'Meta Graph API request failed';
  for (const accessToken of tokens) {
    try {
      const res = await fetch('https://graph.facebook.com/v21.0/me/messages', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify(sendPayload),
        signal: AbortSignal.timeout(10_000),
      });
      const data = (await res.json().catch(() => ({}))) as {
        message_id?: string;
        error?: { message?: string };
      };
      if (res.ok) {
        return { ok: true, messageId: data?.message_id };
      }
      lastError = data?.error?.message || `Meta Graph API HTTP ${res.status}`;
    } catch (err) {
      lastError = err instanceof Error ? err.message : 'Meta Graph API request failed';
    }
  }

  return { ok: false, error: lastError };
}

export interface MetaInboxSyncSummary {
  dmMessagesSynced: number;
  backfilledUnified: number;
  commentsSynced: number;
  warnings: string[];
  missingPermissions: string[];
}

/**
 * Pulls recent Facebook Messenger & Instagram DM conversations from Meta Graph API,
 * backfills any historical UnifiedMessage rows into Conversation/InboxMessage, and
 * syncs Facebook & Instagram comments.
 */
export async function syncMetaInboxForTenant(tenantId: string): Promise<MetaInboxSyncSummary> {
  let dmMessagesSynced = 0;
  let backfilledUnified = 0;
  const warnings: string[] = [];
  const missingPermissions = new Set<string>();

  const accounts = await db.socialAccount
    .findMany({
      where: {
        tenantId,
        platform: { in: ['facebook', 'instagram'] },
        isActive: true,
      },
    })
    .catch(() => []);

  for (const row of accounts) {
    const accessToken = row.accessToken ? decryptToken(row.accessToken) : '';
    if (!accessToken) continue;

    const accountData: SocialAccountData = {
      id: row.id,
      tenantId: row.tenantId,
      platform: row.platform as 'facebook' | 'instagram',
      accountId: row.accountId,
      accountName: row.accountName || row.platform,
      accessToken,
      refreshToken: row.refreshToken ? decryptToken(row.refreshToken) : undefined,
      tokenExpiry: row.tokenExpiry || undefined,
      metadataJson: row.metadataJson || (row as { metadata?: string | null }).metadata || undefined,
    };

    const channel: MetaDmChannel = row.platform === 'instagram' ? 'instagram' : 'messenger';
    const dmResult =
      row.platform === 'instagram'
        ? await fetchInstagramConversations(accountData)
        : await fetchFacebookConversations(accountData);

    const threads = Array.isArray(dmResult) ? dmResult : dmResult?.threads || [];
    if (!Array.isArray(dmResult)) {
      if (dmResult?.error) warnings.push(`${row.platform}: ${dmResult.error}`);
      if (dmResult?.missingPermission) missingPermissions.add(dmResult.missingPermission);
    }

    for (const thread of threads) {
      for (const msg of thread.messages) {
        await syncMetaDmToInbox({
          tenantId,
          channel,
          externalUserId: thread.participantId,
          senderName: thread.participantName || msg.fromName,
          direction: msg.direction,
          content: msg.message,
          externalId: msg.id,
          status: msg.direction === 'outbound' ? 'sent' : 'received',
          messageAt: (msg as any).timestamp || (msg as any).createdTime || null,
        });
        dmMessagesSynced++;
      }
    }
  }

  // Backfill any historical UnifiedMessage rows that predate the Inbox bridge
  const unifiedRows = await db.unifiedMessage
    .findMany({
      where: {
        tenantId,
        channel: { in: ['instagram', 'messenger'] },
      },
      orderBy: { createdAt: 'asc' },
      take: 200,
    })
    .catch(() => []);

  for (const u of unifiedRows) {
    const channel: MetaDmChannel = u.channel === 'instagram' ? 'instagram' : 'messenger';
    const externalUserId = u.direction === 'inbound' ? u.senderId : u.recipientId;
    if (!externalUserId || !u.content) continue;
    await syncMetaDmToInbox({
      tenantId,
      channel,
      externalUserId,
      direction: u.direction === 'outbound' ? 'outbound' : 'inbound',
      content: u.content,
      externalId: u.externalId || u.id,
      status: u.direction === 'outbound' ? 'sent' : 'received',
      messageAt: (u as any).createdAt || null,
    });
    backfilledUnified++;
  }

  const reviewSync = await syncMetaReviewsForTenant({ tenantId }).catch((err) => ({
    inserted: 0,
    updated: 0,
    warnings: [err instanceof Error ? err.message : 'Meta comment sync failed'],
    missingPermissions: [] as string[],
  }));

  if (Array.isArray((reviewSync as { warnings?: string[] }).warnings)) {
    warnings.push(...((reviewSync as { warnings: string[] }).warnings));
  }
  if (Array.isArray((reviewSync as { missingPermissions?: string[] }).missingPermissions)) {
    for (const p of (reviewSync as { missingPermissions: string[] }).missingPermissions) {
      missingPermissions.add(p);
    }
  }

  return {
    dmMessagesSynced,
    backfilledUnified,
    commentsSynced:
      Number((reviewSync as { inserted?: number })?.inserted || 0) +
      Number((reviewSync as { updated?: number })?.updated || 0),
    warnings,
    missingPermissions: Array.from(missingPermissions),
  };
}
