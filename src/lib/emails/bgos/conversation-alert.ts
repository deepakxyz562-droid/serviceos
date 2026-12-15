/**
 * BGOS New Conversation Email Alert Dispatcher
 * ============================================
 * Sends a single Jotform-style "New Conversation" email to workspace owners/admins
 * when a new visitor conversation begins on:
 *   - WhatsApp AI Agent
 *   - Standalone AI Agent Web Chat
 *   - BGOS Mini-Site Business Chatbot
 *   - Website Live Chat widget
 *
 * Guardrails:
 *   - Sends ONCE per conversation session (deduped via NotificationLog).
 *   - Respects `Tenant.settingsJson.bgosEmailPrefs.conversationAlerts`.
 *   - Passes `skipIfSuppressed: true` so bounced/complained emails are skipped.
 *   - Skips synthetic placeholder addresses (`phone_...@bgos.site`, `.local`, etc.).
 *   - Embeds HMAC-signed links for 1-click Unsubscribe & Transcript Download.
 */

import { createHmac, timingSafeEqual } from 'crypto';
import { db } from '@/lib/db';
import { sendEmail } from '@/lib/email-send';
import {
  renderLiveChatNotificationEmail,
  type ConversationPreviewMessage,
} from '@/lib/email-templates/live-chat-notification';
import { hasBgosEmailBeenSent } from './sender';
import {
  isDeliverableEmail,
  resolveBgosBaseUrl,
} from './templates';

export type ConversationAlertChannel = 'whatsapp' | 'ai_agent' | 'mini_site' | 'live_chat';

export interface ConversationTokenPayload {
  action: 'transcript' | 'unsubscribe';
  channel: ConversationAlertChannel;
  targetId: string;
  tenantId?: string | null;
  recipientEmail?: string | null;
  exp: number;
}

export interface NotifyNewConversationParams {
  tenantId?: string | null;
  workspaceId?: string | null;
  conversationKey: string;
  channel: ConversationAlertChannel;
  visitorName?: string | null;
  visitorEmail?: string | null;
  visitorPhone?: string | null;
  firstMessage?: string | null;
  messages?: ConversationPreviewMessage[];
  agentId?: string | null;
  agentName?: string | null;
  agentRole?: string | null;
  agentAvatarUrl?: string | null;
  accentColor?: string | null;
  formName?: string | null;
  tenantName?: string | null;
  appUrl?: string | null;
}

export interface NotifyNewConversationResult {
  sent: boolean;
  sentCount: number;
  skipped?: boolean;
  reason?: string;
}

function getConversationTokenSecret(): string {
  return (
    process.env.CONVERSATION_ALERT_TOKEN_SECRET ||
    process.env.JWT_SECRET ||
    process.env.NEXTAUTH_SECRET ||
    process.env.SUPABASE_JWT_SECRET ||
    'bgos-conversation-alert-token-secret-v1'
  );
}

/**
 * Parse whether the tenant wants New Conversation email notifications.
 * Defaults to `true` unless `bgosEmailPrefs.conversationAlerts === false`.
 */
export function parseConversationAlertPref(settingsJson?: string | null): boolean {
  if (!settingsJson) return true;
  try {
    const parsed = JSON.parse(settingsJson);
    if (!parsed || typeof parsed !== 'object') return true;
    const prefs = (parsed as Record<string, unknown>).bgosEmailPrefs;
    if (prefs && typeof prefs === 'object') {
      const val = (prefs as Record<string, unknown>).conversationAlerts;
      if (typeof val === 'boolean') return val;
    }
  } catch {
    return true;
  }
  return true;
}

export function createConversationActionToken(
  input: Omit<ConversationTokenPayload, 'exp'>,
  expiresInDays = 30,
  now = Date.now(),
): string {
  const payload: ConversationTokenPayload = {
    action: input.action,
    channel: input.channel,
    targetId: input.targetId,
    ...(input.tenantId ? { tenantId: input.tenantId } : {}),
    ...(input.recipientEmail ? { recipientEmail: input.recipientEmail.trim().toLowerCase() } : {}),
    exp: now + expiresInDays * 24 * 60 * 60 * 1000,
  };
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = createHmac('sha256', getConversationTokenSecret())
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifyConversationActionToken(
  token: unknown,
  expectedAction?: 'transcript' | 'unsubscribe',
  now = Date.now(),
): ConversationTokenPayload | null {
  if (typeof token !== 'string' || !token.includes('.') || token.length > 2048) {
    return null;
  }
  try {
    const [encoded, suppliedSig] = token.split('.');
    if (!encoded || !suppliedSig) return null;

    const expectedBuf = createHmac('sha256', getConversationTokenSecret())
      .update(encoded)
      .digest();
    const suppliedBuf = Buffer.from(suppliedSig, 'base64url');
    if (expectedBuf.length !== suppliedBuf.length || !timingSafeEqual(expectedBuf, suppliedBuf)) {
      return null;
    }

    const decoded = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as Partial<ConversationTokenPayload>;
    if (!decoded || typeof decoded !== 'object') return null;
    if (decoded.action !== 'transcript' && decoded.action !== 'unsubscribe') return null;
    if (expectedAction && decoded.action !== expectedAction) return null;
    if (typeof decoded.targetId !== 'string' || !decoded.targetId.trim()) return null;
    if (typeof decoded.exp !== 'number' || decoded.exp < now) return null;

    return {
      action: decoded.action,
      channel: (decoded.channel || 'live_chat') as ConversationAlertChannel,
      targetId: decoded.targetId.trim(),
      tenantId: typeof decoded.tenantId === 'string' ? decoded.tenantId : null,
      recipientEmail: typeof decoded.recipientEmail === 'string' ? decoded.recipientEmail : null,
      exp: decoded.exp,
    };
  } catch {
    return null;
  }
}

export async function setConversationEmailAlertsPreference(opts: {
  tenantId?: string | null;
  recipientEmail?: string | null;
  enabled: boolean;
  source?: string;
}): Promise<{ updatedCount: number }> {
  const targetIds = new Set<string>();
  if (opts.tenantId) targetIds.add(opts.tenantId);

  if (targetIds.size === 0 && opts.recipientEmail) {
    const cleanEmail = opts.recipientEmail.trim().toLowerCase();
    try {
      const users = await db.user.findMany({
        where: { email: cleanEmail },
        select: { tenantId: true },
      });
      for (const u of users) {
        if (u.tenantId) targetIds.add(u.tenantId);
      }
      const tenantsByEmail = await db.tenant.findMany({
        where: { email: cleanEmail },
        select: { id: true },
      });
      for (const t of tenantsByEmail) {
        targetIds.add(t.id);
      }
    } catch {
      /* ignore lookup errors */
    }
  }

  if (targetIds.size === 0) return { updatedCount: 0 };

  let updatedCount = 0;
  try {
    const rows = await db.tenant.findMany({
      where: { id: { in: Array.from(targetIds) } },
      select: { id: true, settingsJson: true },
    });
    for (const row of rows) {
      let parsed: Record<string, unknown> = {};
      try {
        const raw = JSON.parse(row.settingsJson || '{}');
        if (raw && typeof raw === 'object') parsed = raw as Record<string, unknown>;
      } catch {
        parsed = {};
      }
      const existingPrefs =
        parsed.bgosEmailPrefs && typeof parsed.bgosEmailPrefs === 'object'
          ? (parsed.bgosEmailPrefs as Record<string, unknown>)
          : {};

      parsed.bgosEmailPrefs = {
        ...existingPrefs,
        conversationAlerts: opts.enabled,
        ...(opts.enabled
          ? { conversationAlertsUpdatedSource: opts.source || 'user_reenable' }
          : {
              conversationAlertsMutedAt: new Date().toISOString(),
              conversationAlertsMutedSource: opts.source || 'email_unsubscribe',
            }),
      };

      await db.tenant.update({
        where: { id: row.id },
        data: { settingsJson: JSON.stringify(parsed) },
      });
      updatedCount++;
    }
  } catch (err) {
    console.warn('[conversation-alert] Failed to update preference:', err);
  }

  return { updatedCount };
}

function buildConversationUrls(params: {
  appUrl: string;
  channel: ConversationAlertChannel;
  conversationKey: string;
  tenantId?: string | null;
  recipientEmail: string;
}) {
  const base = params.appUrl.replace(/\/+$/, '');
  const deepParam =
    params.channel === 'whatsapp'
      ? `conversationId=${encodeURIComponent(params.conversationKey)}`
      : `sessionId=${encodeURIComponent(params.conversationKey)}`;

  const dashboardUrl = `${base}/open?view=omnichannel&${deepParam}`;
  const conversationsUrl = `${base}/open?view=omnichannel`;
  const supportUrl = `${base}/open?view=helpCenter`;

  const downloadToken = createConversationActionToken({
    action: 'transcript',
    channel: params.channel,
    targetId: params.conversationKey,
    tenantId: params.tenantId || null,
    recipientEmail: params.recipientEmail,
  });
  const unsubToken = createConversationActionToken({
    action: 'unsubscribe',
    channel: params.channel,
    targetId: params.conversationKey,
    tenantId: params.tenantId || null,
    recipientEmail: params.recipientEmail,
  });

  return {
    dashboardUrl,
    conversationsUrl,
    supportUrl,
    downloadUrl: `${base}/api/public/conversations/transcript?t=${encodeURIComponent(downloadToken)}`,
    unsubscribeUrl: `${base}/api/public/conversations/email-alerts?t=${encodeURIComponent(unsubToken)}`,
  };
}

function defaultAgentRoleForChannel(channel: ConversationAlertChannel): string {
  switch (channel) {
    case 'whatsapp':
      return 'WhatsApp AI Agent';
    case 'ai_agent':
      return 'Customer Support Agent';
    case 'mini_site':
      return 'Website AI Assistant';
    case 'live_chat':
    default:
      return 'Live Chat Assistant';
  }
}

export async function notifyNewConversationByEmail(
  params: NotifyNewConversationParams,
): Promise<NotifyNewConversationResult> {
  const conversationKey = (params.conversationKey || '').trim();
  if (!conversationKey) {
    return { sent: false, sentCount: 0, skipped: true, reason: 'missing_conversation_key' };
  }

  const tenantId = params.tenantId?.trim() || null;
  const workspaceId = params.workspaceId?.trim() || null;
  if (!tenantId && !workspaceId) {
    return { sent: false, sentCount: 0, skipped: true, reason: 'missing_scope' };
  }

  const cycleKey = `${params.channel}:${conversationKey}`;

  // Dedupe: never send a second "New Conversation" email for the same session/thread.
  const alreadyNotified = await hasBgosEmailBeenSent({
    tenantId,
    emailKey: 'bgos_new_conversation',
    cycleKey,
  }).catch(() => false);
  if (alreadyNotified) {
    return { sent: false, sentCount: 0, skipped: true, reason: 'already_notified' };
  }

  // Load Tenant, Workspace, Agent metadata, and active team recipients in parallel.
  const [tenantRow, workspaceRow, agentRow, userRows] = await Promise.all([
    tenantId
      ? db.tenant
          .findUnique({
            where: { id: tenantId },
            select: { id: true, name: true, email: true, logo: true, address: true, settingsJson: true },
          })
          .catch(() => null)
      : Promise.resolve(null),
    workspaceId
      ? db.workspace
          .findUnique({
            where: { id: workspaceId },
            select: { id: true, name: true },
          })
          .catch(() => null)
      : Promise.resolve(null),
    params.agentId
      ? db.formAgent
          .findUnique({
            where: { id: params.agentId },
            select: { name: true, roleTitle: true, avatarUrl: true, brandColor: true, configJson: true },
          })
          .catch(() => null)
      : tenantId
        ? db.formAgent
            .findFirst({
              where: { tenantId, status: 'active' },
              orderBy: { updatedAt: 'desc' },
              select: { name: true, roleTitle: true, avatarUrl: true, brandColor: true, configJson: true },
            })
            .catch(() => null)
        : Promise.resolve(null),
    db.user
      .findMany({
        where: {
          ...(tenantId ? { tenantId } : { workspaceId: workspaceId! }),
          role: { not: 'customer' },
          isActive: true,
        },
        select: { id: true, name: true, email: true },
        take: 10,
      })
      .catch(() => []),
  ]);

  if (!parseConversationAlertPref(tenantRow?.settingsJson)) {
    return { sent: false, sentCount: 0, skipped: true, reason: 'opted_out_conversation_alerts' };
  }

  const recipientMap = new Map<string, { email: string; name: string | null }>();
  for (const user of userRows) {
    const email = (user.email || '').trim().toLowerCase();
    if (email && isDeliverableEmail(email) && !recipientMap.has(email)) {
      recipientMap.set(email, { email, name: user.name || null });
    }
  }
  const fallbackTenantEmail = (tenantRow?.email || '').trim().toLowerCase();
  if (recipientMap.size === 0 && fallbackTenantEmail && isDeliverableEmail(fallbackTenantEmail)) {
    recipientMap.set(fallbackTenantEmail, {
      email: fallbackTenantEmail,
      name: tenantRow?.name || null,
    });
  }

  if (recipientMap.size === 0) {
    return { sent: false, sentCount: 0, skipped: true, reason: 'no_deliverable_recipients' };
  }

  let parsedAgentCfg: Record<string, any> = {};
  if ((agentRow as any)?.configJson) {
    try {
      parsedAgentCfg = JSON.parse(String((agentRow as any).configJson)) || {};
    } catch {
      parsedAgentCfg = {};
    }
  }

  const businessName =
    (params.tenantName || '').trim() ||
    tenantRow?.name ||
    workspaceRow?.name ||
    params.formName ||
    'BGOS';
  const appUrl = resolveBgosBaseUrl(params.appUrl);
  const resolvedAgentName =
    (params.agentName || '').trim() ||
    agentRow?.name ||
    parsedAgentCfg.name ||
    businessName;
  const resolvedAgentRole =
    (params.agentRole || '').trim() ||
    agentRow?.roleTitle ||
    parsedAgentCfg.roleTitle ||
    defaultAgentRoleForChannel(params.channel);
  const resolvedAvatarUrl =
    (params.agentAvatarUrl || '').trim() ||
    (agentRow?.avatarUrl || '').trim() ||
    (typeof parsedAgentCfg.avatarUrl === 'string' ? parsedAgentCfg.avatarUrl.trim() : '') ||
    (typeof parsedAgentCfg.style?.avatarUrl === 'string' ? parsedAgentCfg.style.avatarUrl.trim() : '') ||
    (tenantRow?.logo || '').trim() ||
    null;
  const resolvedAccent =
    (params.accentColor || '').trim() ||
    agentRow?.brandColor ||
    parsedAgentCfg.brandColor ||
    '#00665D';

  let sentCount = 0;
  for (const recipient of recipientMap.values()) {
    const urls = buildConversationUrls({
      appUrl,
      channel: params.channel,
      conversationKey,
      tenantId,
      recipientEmail: recipient.email,
    });

    const { subject, html, text } = renderLiveChatNotificationEmail({
      visitorName: params.visitorName ?? null,
      visitorEmail: params.visitorEmail ?? null,
      visitorPhone: params.visitorPhone ?? null,
      firstMessage: params.firstMessage ?? null,
      messages: params.messages,
      tenantName: businessName,
      sessionId: conversationKey,
      dashboardUrl: urls.dashboardUrl,
      conversationsUrl: urls.conversationsUrl,
      downloadUrl: urls.downloadUrl,
      unsubscribeUrl: urls.unsubscribeUrl,
      supportUrl: urls.supportUrl,
      formName: params.formName || null,
      agentName: resolvedAgentName,
      agentRole: resolvedAgentRole,
      agentAvatarUrl: resolvedAvatarUrl,
      accentColor: resolvedAccent,
      channel: params.channel,
      ownerName: recipient.name,
      companyAddress: tenantRow?.address || null,
      appUrl,
    });

    const sendRes = await sendEmail({
      to: recipient.email,
      subject,
      html,
      text,
      tenantId: tenantId || undefined,
      usageType: 'transactional',
      skipIfSuppressed: true,
    }).catch((err: unknown) => ({
      success: false,
      error: err instanceof Error ? err.message : String(err),
      messageId: undefined,
      providerUsed: undefined,
    }));

    if (sendRes.success) {
      sentCount++;
    }

    // Record log entry on first send/attempt so subsequent messages in the same thread do not duplicate.
    try {
      await db.notificationLog.create({
        data: {
          type: 'email',
          recipient: recipient.email,
          recipientName: recipient.name,
          recipientRole: 'owner',
          subject,
          message: `BGOS email [bgos_new_conversation]`,
          status: sendRes.success ? 'sent' : 'failed',
          externalId: sendRes.messageId || null,
          tenantId,
          metadataJson: JSON.stringify({
            product: 'bgos',
            emailKey: 'bgos_new_conversation',
            cycleKey,
            channel: params.channel,
            conversationKey,
            providerUsed: sendRes.providerUsed || null,
            error: sendRes.error || null,
          }),
        },
      });
    } catch {
      /* non-fatal logging */
    }
  }

  return {
    sent: sentCount > 0,
    sentCount,
    ...(sentCount === 0 ? { skipped: true, reason: 'send_failed_or_suppressed' } : {}),
  };
}
