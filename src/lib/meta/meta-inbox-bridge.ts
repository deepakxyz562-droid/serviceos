import { db } from '@/lib/db';
import { decryptToken } from '@/lib/social/crypto';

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
      select: { id: true, aiPaused: true },
    })
    .catch(() => null);

  if (!existing) {
    existing = await db.conversation
      .create({
        data: {
          conversationId,
          customerPhone: cleanUserId,
          customerWhatsappId: cleanUserId,
          customerName: fallbackName,
          channel: params.channel,
          status: 'active',
          currentStage: 'greeting',
          lastMessageAt: new Date(),
          lastMessageBody: params.content.slice(0, 500),
          lastDirection: params.direction,
          tenantId: params.tenantId,
        },
        select: { id: true, aiPaused: true },
      })
      .catch(() => null);
  } else {
    await db.conversation
      .update({
        where: { id: existing.id },
        data: {
          lastMessageAt: new Date(),
          lastMessageBody: params.content.slice(0, 500),
          lastDirection: params.direction,
          ...(params.senderName ? { customerName: params.senderName } : {}),
        },
      })
      .catch(() => {});
  }

  if (!existing) return null;

  if (params.externalId) {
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

  await db.inboxMessage
    .create({
      data: {
        tenantId: params.tenantId,
        conversationId: existing.id,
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
  const account = await db.socialAccount
    .findFirst({
      where: {
        tenantId: params.tenantId,
        platform,
        isActive: true,
      },
      orderBy: { updatedAt: 'desc' },
      select: { accessToken: true },
    })
    .catch(() => null);

  const accessToken = account?.accessToken ? decryptToken(account.accessToken) : null;
  if (!accessToken) {
    return { ok: false, error: `No active ${platform} access token found for tenant.` };
  }

  const sendPayload: Record<string, unknown> = {
    recipient: { id: params.recipientId },
    message: { text: params.messageText },
  };
  if (platform !== 'instagram') {
    sendPayload.messaging_type = 'RESPONSE';
  }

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
    if (!res.ok) {
      return { ok: false, error: data?.error?.message || `Meta Graph API HTTP ${res.status}` };
    }
    return { ok: true, messageId: data?.message_id };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Meta Graph API request failed' };
  }
}
