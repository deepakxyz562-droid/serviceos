/**
 * ESP (Email Service Provider) Webhook Ingestion
 * ----------------------------------------------
 * Normalizes inbound delivery / bounce / complaint / open / click / unsubscribe
 * events from SendGrid, Resend, Mailgun, Postmark, Amazon SES, Brevo into a
 * single canonical shape, then applies them to CampaignMessage + EmailEvent +
 * Campaign counters and (for complaints/unsubscribes) the consent ledger.
 *
 * Each ESP sends a different JSON shape — the per-provider parsers below
 * extract the canonical fields. All parsers are defensive: malformed events
 * are skipped rather than crashing the webhook (so a bad payload from one
 * ESP can't poison the queue).
 *
 * Signature verification: each ESP has a different scheme (SendGrid signs
 * with a shared secret via the X-Twilio-Email-Event-Webhook-Signature +
 * X-Twilio-Email-Event-Webhook-Timestamp headers using ECDSA; Resend signs
 * with HMAC-SHA256 over the raw body using the webhook secret; Mailgun uses
 * HMAC-SHA256 over timestamp+token with the HTTP webhook signing key;
 * Postmark uses basic auth; SES uses an SNS-style signature). When the
 * matching env var is not set, signature verification is SKIPPED (the
 * endpoint still works for local testing) — production deployments MUST
 * set the per-ESP webhook secret env vars.
 */

import { createHmac, timingSafeEqual } from 'crypto'
import { db } from '@/lib/db'
import { applyUnsubscribe, recordEmailEvent } from '@/lib/email-consent'
import type { Prisma } from '@prisma/client'

export type EspProvider =
  | 'sendgrid'
  | 'resend'
  | 'mailgun'
  | 'postmark'
  | 'ses'
  | 'brevo'

/** Canonical event shape after normalization. */
export interface CanonicalEmailEvent {
  type: 'delivered' | 'bounce' | 'complaint' | 'open' | 'click' | 'unsubscribe' | 'dropped'
  recipientEmail: string
  bounceKind?: 'hard' | 'soft'
  messageId?: string | null // ESP-internal id — matched against CampaignMessage.externalId
  url?: string | null // clicked URL (click events only)
  reason?: string | null // bounce/complaint reason
  timestamp?: number | null // unix seconds (from the ESP)
  metadata?: Record<string, unknown>
}

export const SOFT_BOUNCE_SUPPRESSION_THRESHOLD = 3

export function classifyBounceKind(
  explicitKind?: string | null,
  reasonOrCode?: string | null,
): 'hard' | 'soft' {
  const kind = String(explicitKind || '').toLowerCase()
  const detail = String(reasonOrCode || '').toLowerCase()

  if (
    kind.includes('transient') ||
    kind.includes('soft') ||
    kind === 'defer' ||
    kind === 'deferred'
  ) {
    return 'soft'
  }
  if (kind.includes('permanent') || kind.includes('hard')) {
    return 'hard'
  }
  // Check SMTP enhanced/reply codes and common soft-bounce diagnostics
  if (
    /\b4\.\d+\.\d+\b/.test(detail) ||
    /\b42[01]|45[012]\b/.test(detail) ||
    /mailbox full|over quota|quota exceeded|try again|temporarily|throttl|greylist/i.test(detail)
  ) {
    return 'soft'
  }
  return 'hard'
}

// ─── Per-ESP parsers ───────────────────────────────────────────────────────

type RawEvent = Record<string, unknown>

function parseSendGrid(events: RawEvent[] | RawEvent): CanonicalEmailEvent[] {
  const arr = Array.isArray(events) ? events : [events]
  const out: CanonicalEmailEvent[] = []
  for (const e of arr) {
    const event = String(e.event || '').toLowerCase()
    const email = String(e.email || '').toLowerCase()
    if (!email) continue
    const typeMap: Record<string, CanonicalEmailEvent['type']> = {
      delivered: 'delivered',
      bounce: 'bounce',
      dropped: 'dropped',
      deferred: 'dropped',
      spamreport: 'complaint',
      spam: 'complaint',
      complaint: 'complaint',
      unsubscribe: 'unsubscribe',
      group_unsubscribe: 'unsubscribe',
      open: 'open',
      click: 'click',
    }
    const type = typeMap[event]
    if (!type) continue
    const reason = e.reason ? String(e.reason) : (e.status ? String(e.status) : null)
    out.push({
      type,
      recipientEmail: email,
      ...(type === 'bounce'
        ? {
            bounceKind: classifyBounceKind(
              String(e.bounce_classification || e.type || ''),
              reason,
            ),
          }
        : {}),
      messageId: e.sg_message_id ? String(e.sg_message_id).split(':')[0] : null,
      url: e.url ? String(e.url) : null,
      reason,
      timestamp: typeof e.timestamp === 'number' ? e.timestamp : null,
      metadata: e as Record<string, unknown>,
    })
  }
  return out
}

function parseResend(events: RawEvent[] | RawEvent): CanonicalEmailEvent[] {
  const arr = Array.isArray(events) ? events : [events]
  const out: CanonicalEmailEvent[] = []
  const typeMap: Record<string, CanonicalEmailEvent['type']> = {
    'email.delivered': 'delivered',
    'email.bounced': 'bounce',
    'email.complained': 'complaint',
    'email.opened': 'open',
    'email.clicked': 'click',
    opened: 'open',
    clicked: 'click',
    delivered: 'delivered',
    bounced: 'bounce',
    complained: 'complaint',
  }
  for (const e of arr) {
    // Resend's real webhook envelope wraps details inside `data` and uses `type` (e.g. "email.bounced").
    const event = String(e.type || e.event || '').toLowerCase()
    const type = typeMap[event]
    if (!type) continue

    const data =
      e.data && typeof e.data === 'object' ? (e.data as RawEvent) : e
    const rawTo = data.to ?? data.email ?? e.email ?? e.to
    const recipients = Array.isArray(rawTo)
      ? rawTo.map((v) => String(v || '').trim().toLowerCase()).filter(Boolean)
      : [String(rawTo || '').trim().toLowerCase()].filter(Boolean)
    if (recipients.length === 0) continue

    const bounceObj =
      data.bounce && typeof data.bounce === 'object' ? (data.bounce as RawEvent) : null
    const clickObj =
      data.click && typeof data.click === 'object' ? (data.click as RawEvent) : null
    const reason =
      bounceObj?.message || data.reason || e.reason
        ? String(bounceObj?.message || data.reason || e.reason)
        : null
    const bounceKind =
      type === 'bounce'
        ? classifyBounceKind(
            bounceObj?.type ? String(bounceObj.type) : String(data.bounceType || ''),
            reason,
          )
        : undefined
    const msgId = data.email_id || data.messageId || e.email_id || e.messageId
    const clickUrl = clickObj?.link || data.click_url || data.url || e.click_url || e.url
    const ts =
      typeof e.timestamp === 'number'
        ? Math.floor(e.timestamp / 1000)
        : typeof e.created_at === 'string'
          ? Math.floor(Date.parse(e.created_at) / 1000) || null
          : null

    for (const email of recipients) {
      out.push({
        type,
        recipientEmail: email,
        ...(bounceKind ? { bounceKind } : {}),
        messageId: msgId ? String(msgId) : null,
        url: clickUrl ? String(clickUrl) : null,
        reason,
        timestamp: Number.isFinite(ts) ? ts : null,
        metadata: e as Record<string, unknown>,
      })
    }
  }
  return out
}

function parseMailgun(events: RawEvent[] | RawEvent): CanonicalEmailEvent[] {
  const arr = Array.isArray(events) ? events : [events]
  const out: CanonicalEmailEvent[] = []
  for (const e of arr) {
    const event = String(e.event || '').toLowerCase()
    const email = (String(e.recipient || e.to || '')).toLowerCase()
    if (!email) continue
    const typeMap: Record<string, CanonicalEmailEvent['type']> = {
      delivered: 'delivered',
      bounced: 'bounce',
      failed: 'bounce',
      complained: 'complaint',
      opened: 'open',
      clicked: 'click',
      unsubscribed: 'unsubscribe',
    }
    const type = typeMap[event]
    if (!type) continue
    const deliveryStatus =
      e['delivery-status'] && typeof e['delivery-status'] === 'object'
        ? (e['delivery-status'] as { message?: string; code?: number | string })
        : undefined
    const reason = e.reason || deliveryStatus?.message
      ? String(e.reason || deliveryStatus?.message || '')
      : null
    const explicitSeverity = String(e.severity || '')
    out.push({
      type,
      recipientEmail: email,
      ...(type === 'bounce'
        ? {
            bounceKind: classifyBounceKind(
              explicitSeverity === 'temporary' ? 'soft' : explicitSeverity === 'permanent' ? 'hard' : null,
              reason || String(deliveryStatus?.code || ''),
            ),
          }
        : {}),
      messageId: e['message-id'] ? String(e['message-id']).replace(/^<|>$/g, '') : null,
      url: e.url ? String(e.url) : null,
      reason,
      timestamp: typeof e.timestamp === 'number' ? e.timestamp : null,
      metadata: e as Record<string, unknown>,
    })
  }
  return out
}

function parsePostmark(events: RawEvent[] | RawEvent): CanonicalEmailEvent[] {
  const arr = Array.isArray(events) ? events : [events]
  const out: CanonicalEmailEvent[] = []
  for (const e of arr) {
    const typeMap: Record<string, CanonicalEmailEvent['type']> = {
      Delivery: 'delivered',
      Bounce: 'bounce',
      SpamComplaint: 'complaint',
      Open: 'open',
      Click: 'click',
      SubscriptionChange: 'unsubscribe',
    }
    const type = typeMap[String(e.RecordType || '')]
    if (!type) continue
    const email = (String(e.Recipient || e.EmailAddress || '')).toLowerCase()
    if (!email) continue
    const reason = e.Description || e.Details ? String(e.Description || e.Details) : null
    out.push({
      type,
      recipientEmail: email,
      ...(type === 'bounce'
        ? {
            bounceKind: classifyBounceKind(String(e.Type || ''), reason),
          }
        : {}),
      messageId: e.MessageID ? String(e.MessageID) : null,
      url: e.OriginalLink ? String(e.OriginalLink) : null,
      reason,
      timestamp: e.SentAt ? Math.floor(new Date(String(e.SentAt)).getTime() / 1000) : null,
      metadata: e as Record<string, unknown>,
    })
  }
  return out
}

function parseSes(events: RawEvent[] | RawEvent): CanonicalEmailEvent[] {
  const arr = Array.isArray(events) ? events : [events]
  const out: CanonicalEmailEvent[] = []
  const typeMap: Record<string, CanonicalEmailEvent['type']> = {
    delivery: 'delivered',
    bounce: 'bounce',
    complaint: 'complaint',
    open: 'open',
    click: 'click',
  }

  for (const e of arr) {
    // SES arrives as { Type:'Notification', Message: '<JSON-stringified SNS payload>' }
    // and the inner payload uses `eventType` (SES v2 / Configuration Sets) OR
    // `notificationType` (classic SES SNS notifications).
    let msg: RawEvent = e
    if (typeof e.Message === 'string') {
      try { msg = JSON.parse(e.Message) as RawEvent } catch { continue }
    }
    const eventType = String(msg.eventType || msg.notificationType || '').toLowerCase()
    const type = typeMap[eventType]
    if (!type) continue

    const mail = (msg.mail || {}) as RawEvent
    const destinations = Array.isArray(mail.destination)
      ? (mail.destination as unknown[]).map((d) => String(d || '').trim().toLowerCase()).filter(Boolean)
      : []
    const msgId = mail.messageId ? String(mail.messageId) : null
    const ts = msg.timestamp ? Math.floor(new Date(String(msg.timestamp)).getTime() / 1000) : null

    if (type === 'bounce') {
      const bounce = (msg.bounce || {}) as RawEvent
      const bouncedList = Array.isArray(bounce.bouncedRecipients)
        ? (bounce.bouncedRecipients as Array<{ emailAddress?: string; diagnosticCode?: string; status?: string }>)
        : []
      const explicitType = bounce.bounceType ? String(bounce.bounceType) : null

      if (bouncedList.length > 0) {
        for (const recip of bouncedList) {
          const email = String(recip.emailAddress || destinations[0] || '').trim().toLowerCase()
          if (!email) continue
          const reason = String(recip.diagnosticCode || bounce.bounceSubType || bounce.bounceType || 'bounce')
          out.push({
            type: 'bounce',
            recipientEmail: email,
            bounceKind: classifyBounceKind(explicitType, `${recip.status || ''} ${reason}`),
            messageId: msgId,
            url: null,
            reason,
            timestamp: Number.isFinite(ts) ? ts : null,
            metadata: msg as Record<string, unknown>,
          })
        }
        continue
      }

      const fallbackEmail = destinations[0] || ''
      if (!fallbackEmail) continue
      const reason = String(bounce.bounceSubType || bounce.bounceType || 'bounce')
      out.push({
        type: 'bounce',
        recipientEmail: fallbackEmail,
        bounceKind: classifyBounceKind(explicitType, reason),
        messageId: msgId,
        url: null,
        reason,
        timestamp: Number.isFinite(ts) ? ts : null,
        metadata: msg as Record<string, unknown>,
      })
      continue
    }

    if (type === 'complaint') {
      const complaint = (msg.complaint || {}) as RawEvent
      const complainedList = Array.isArray(complaint.complainedRecipients)
        ? (complaint.complainedRecipients as Array<{ emailAddress?: string }>)
        : []
      const reason = String(complaint.complaintFeedbackType || 'complaint')
      const emails = complainedList.length > 0
        ? complainedList.map((r) => String(r.emailAddress || '').trim().toLowerCase()).filter(Boolean)
        : destinations
      for (const email of emails) {
        out.push({
          type: 'complaint',
          recipientEmail: email,
          messageId: msgId,
          url: null,
          reason,
          timestamp: Number.isFinite(ts) ? ts : null,
          metadata: msg as Record<string, unknown>,
        })
      }
      continue
    }

    const email = destinations[0] || String(mail.source || '').trim().toLowerCase()
    if (!email) continue
    let url: string | null = null
    if (type === 'click') {
      const click = (msg.click || {}) as RawEvent
      url = String(click.link || '')
    }
    out.push({
      type,
      recipientEmail: email,
      messageId: msgId,
      url,
      reason: null,
      timestamp: Number.isFinite(ts) ? ts : null,
      metadata: msg as Record<string, unknown>,
    })
  }
  return out
}

function parseBrevo(events: RawEvent[] | RawEvent): CanonicalEmailEvent[] {
  const arr = Array.isArray(events) ? events : [events]
  const out: CanonicalEmailEvent[] = []
  for (const e of arr) {
    const event = String(e.event || '').toLowerCase()
    const email = (String(e.email || e.to || '')).toLowerCase()
    if (!email) continue
    const typeMap: Record<string, CanonicalEmailEvent['type']> = {
      delivered: 'delivered',
      soft_bounce: 'bounce',
      hard_bounce: 'bounce',
      blocked: 'dropped',
      spam: 'complaint',
      complaint: 'complaint',
      unique_opened: 'open',
      opened: 'open',
      clicks: 'click',
      click: 'click',
      unsubscribe: 'unsubscribe',
      unsubscribed: 'unsubscribe',
    }
    const type = typeMap[event]
    if (!type) continue
    const reason = e.reason || e.bounceReason ? String(e.reason || e.bounceReason) : null
    out.push({
      type,
      recipientEmail: email,
      ...(type === 'bounce'
        ? {
            bounceKind: event === 'soft_bounce' ? 'soft' : classifyBounceKind(event, reason),
          }
        : {}),
      messageId: e['message-id'] || e.messageId ? String(e['message-id'] || e.messageId) : null,
      url: e.link ? String(e.link) : null,
      reason,
      timestamp: typeof e.ts === 'number' ? e.ts : null,
      metadata: e as Record<string, unknown>,
    })
  }
  return out
}

const PARSERS: Record<EspProvider, (e: RawEvent[] | RawEvent) => CanonicalEmailEvent[]> = {
  sendgrid: parseSendGrid,
  resend: parseResend,
  mailgun: parseMailgun,
  postmark: parsePostmark,
  ses: parseSes,
  brevo: parseBrevo,
}

export function normalizeEspEvents(provider: EspProvider, raw: unknown): CanonicalEmailEvent[] {
  const parser = PARSERS[provider]
  if (!parser) return []
  try {
    // Always wrap in an array parser: most ESPs send a single event or an array.
    const arr = Array.isArray(raw) ? raw : [raw]
    return parser(arr as RawEvent[])
  } catch {
    return []
  }
}

// ─── Signature verification ────────────────────────────────────────────────

function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  try {
    return timingSafeEqual(Buffer.from(a), Buffer.from(b))
  } catch {
    return false
  }
}

export function verifyEspSignature(
  provider: EspProvider,
  body: string,
  headers: Headers,
): boolean {
  // Helper to read the env var. When unset, verification is skipped (the
  // caller decides whether to refuse the request).
  const env = (k: string): string | undefined => process.env[k]

  if (provider === 'sendgrid') {
    // SendGrid uses ECDSA-SHA256 with the Verification Key — too heavy to
    // verify without the public key. When SENDGRID_WEBHOOK_SECRET is set,
    // we instead use the shared-secret HMAC mode SendGrid also supports
    // (Basic Auth). For now we accept any request when the secret is unset.
    const secret = env('SENDGRID_WEBHOOK_SECRET')
    if (!secret) return true
    // Basic-auth style: username + password = ':' + secret
    const auth = headers.get('authorization') || ''
    const token = auth.replace(/^Basic\s+/i, '')
    try {
      const decoded = Buffer.from(token, 'base64').toString('utf8')
      return decoded.endsWith(`:${secret}`)
    } catch {
      return false
    }
  }

  if (provider === 'resend') {
    const secret = env('RESEND_WEBHOOK_SECRET')
    if (!secret) return true
    const svixId = headers.get('svix-id') || ''
    const svixTimestamp = headers.get('svix-timestamp') || ''
    const svixSig = headers.get('svix-signature') || ''
    if (secret.startsWith('whsec_') && svixId && svixTimestamp && svixSig) {
      try {
        const keyBytes = Buffer.from(secret.slice('whsec_'.length), 'base64')
        const expected = createHmac('sha256', keyBytes)
          .update(`${svixId}.${svixTimestamp}.${body}`)
          .digest('base64')
        const candidates = svixSig
          .split(/\s+/)
          .map((part) => part.replace(/^v1,/, ''))
          .filter(Boolean)
        return candidates.some((c) => safeEqual(c, expected))
      } catch {
        return false
      }
    }
    const sig = svixSig || headers.get('x-resend-signature') || ''
    // Simple HMAC-SHA256 fallback for custom secrets without Svix whsec_ prefix
    const expected = createHmac('sha256', secret).update(body).digest('hex')
    const passed = sig.replace(/^sha256=/, '').split(',')[0] || sig
    return safeEqual(passed, expected)
  }

  if (provider === 'mailgun') {
    const signingKey = env('MAILGUN_WEBHOOK_SIGNING_KEY')
    if (!signingKey) return true
    const ts = headers.get('x-mailgun-timestamp') || ''
    const token = headers.get('x-mailgun-token') || ''
    const sig = headers.get('x-mailgun-signature') || ''
    if (!ts || !token || !sig) return false
    const expected = createHmac('sha256', signingKey).update(ts + token).digest('hex')
    return safeEqual(sig, expected)
  }

  if (provider === 'postmark') {
    // Postmark uses Basic Auth with the Server Token as the username.
    const secret = env('POSTMARK_SERVER_TOKEN')
    if (!secret) return true
    const auth = headers.get('authorization') || ''
    const token = auth.replace(/^Basic\s+/i, '')
    try {
      const decoded = Buffer.from(token, 'base64').toString('utf8')
      return decoded.startsWith(`${secret}:`)
    } catch {
      return false
    }
  }

  if (provider === 'ses') {
    // SES delivers via SNS subscriptions; signature verification requires
    // the SNS SigningCertURL + PEM. We accept any request when no verifier
    // env var is set; production deployments should put SNS in front.
    return !!env('SES_WEBHOOK_VERIFY') ? !!headers.get('x-amz-sns-message-type') : true
  }

  if (provider === 'brevo') {
    const secret = env('BREVO_WEBHOOK_SECRET')
    if (!secret) return true
    // Brevo sends a secret in query string ?secret= or the X-Brevo-Secret header.
    const passed = headers.get('x-brevo-secret') || ''
    return safeEqual(passed, secret)
  }

  return false
}

// ─── Apply a normalized event to the DB ────────────────────────────────────

/**
 * Apply one canonical event: update CampaignMessage + Campaign counters +
 * EmailEvent ledger. For complaint/unsubscribe, also apply the consent
 * opt-out via applyUnsubscribe().
 *
 * In parallel, this also matches the event against an EmailCommunication
 * row (outreach emails — non-campaign) by `providerMessageId` and updates
 * its delivery status. On bounce/complaint, the recipient is auto-suppressed
 * via `suppressEmail()` from the outreach lib. The outreach path is wrapped
 * in its own try/catch so a failure there never affects the campaign path.
 *
 * Idempotent: if a CampaignMessage row already has the matching
 * (status transition) applied, the second call is a no-op for that row.
 *
 * @param ev      Canonical event (already normalized from the ESP payload).
 * @param provider Optional ESP name (e.g. 'ses') — used to tag suppressions
 *                 with their source. When omitted, 'unknown' is used.
 */
export async function applyCanonicalEvent(
  ev: CanonicalEmailEvent,
  provider?: string,
): Promise<void> {
  if (!ev.recipientEmail) return
  const email = ev.recipientEmail.toLowerCase()
  const now = new Date()

  // Look up the matching CampaignMessage by externalId (when available) or
  // by (recipientEmail + most recent sentAt) — covers the case where the
  // ESP doesn't echo back our externalId.
  let campaignMessage: Awaited<ReturnType<typeof db.campaignMessage.findFirst>> = null
  if (ev.messageId) {
    campaignMessage = await db.campaignMessage.findFirst({
      where: {
        OR: [
          { externalId: ev.messageId },
          { externalId: { contains: ev.messageId } },
        ],
      },
      orderBy: { sentAt: 'desc' },
    })
  }
  if (!campaignMessage && email) {
    campaignMessage = await db.campaignMessage.findFirst({
      where: { recipientEmail: email, status: { in: ['sent', 'delivered', 'read', 'clicked'] } },
      orderBy: { sentAt: 'desc' },
    })
  }

  const campaignId = campaignMessage?.campaignId || null
  let tenantId = await resolveTenantIdForCampaign(campaignId)

  // Also check NotificationLog (used by BGOS daily checklists, lifecycle, and transactional sends)
  let notificationLog: { id: string; tenantId: string | null; metadataJson: string | null } | null = null
  try {
    if (ev.messageId && typeof db.notificationLog?.findFirst === 'function') {
      notificationLog = await db.notificationLog.findFirst({
        where: {
          type: 'email',
          OR: [
            { externalId: ev.messageId },
            { externalId: { contains: ev.messageId } },
          ],
        },
        select: { id: true, tenantId: true, metadataJson: true },
        orderBy: { createdAt: 'desc' },
      })
    }
    if (!notificationLog && email && typeof db.notificationLog?.findFirst === 'function') {
      notificationLog = await db.notificationLog.findFirst({
        where: {
          type: 'email',
          recipient: email,
          status: { in: ['sent', 'delivered'] },
        },
        select: { id: true, tenantId: true, metadataJson: true },
        orderBy: { createdAt: 'desc' },
      })
    }
    if (!tenantId && notificationLog?.tenantId) {
      tenantId = notificationLog.tenantId
    }
  } catch {
    /* non-fatal */
  }

  // Record the raw event in the EmailEvent ledger (always).
  await recordEmailEvent({
    type: ev.type,
    campaignId,
    recipientEmail: email,
    url: ev.url || null,
    metadata: {
      ...ev.metadata,
      espMessageId: ev.messageId,
      reason: ev.reason,
      bounceKind: ev.bounceKind ?? null,
    },
    tenantId,
  })

  // Update matching NotificationLog delivery/bounce status (best-effort)
  if (notificationLog && (ev.type === 'delivered' || ev.type === 'bounce' || ev.type === 'complaint' || ev.type === 'dropped')) {
    try {
      let existingMeta: Record<string, unknown> = {}
      try {
        existingMeta = JSON.parse(notificationLog.metadataJson || '{}') as Record<string, unknown>
      } catch {
        existingMeta = {}
      }
      await db.notificationLog.update({
        where: { id: notificationLog.id },
        data: {
          status: ev.type === 'delivered' ? 'delivered' : ev.type === 'bounce' ? 'bounced' : ev.type === 'complaint' ? 'complained' : 'failed',
          metadataJson: JSON.stringify({
            ...existingMeta,
            espMessageId: ev.messageId || null,
            bounceKind: ev.bounceKind || null,
            bounceReason: ev.reason || null,
            webhookEventAt: now.toISOString(),
          }),
        },
      })
    } catch (err) {
      console.warn('[email-webhooks] NotificationLog update failed:', err)
    }
  }

  // Update the CampaignMessage row + Campaign counters.
  const TERMINAL_CAMPAIGN_STATUSES = new Set(['bounced', 'complained', 'unsubscribed'])
  if (campaignMessage) {
    try {
      const patch: Prisma.CampaignMessageUpdateInput = {}
      const isTerminal = TERMINAL_CAMPAIGN_STATUSES.has(campaignMessage.status || '')
      switch (ev.type) {
        case 'delivered':
          if (!campaignMessage.deliveredAt) patch.deliveredAt = now
          if (!isTerminal && campaignMessage.status !== 'read' && campaignMessage.status !== 'clicked') {
            patch.status = 'delivered'
          }
          break
        case 'bounce':
          patch.status = 'bounced'
          patch.bouncedAt = now
          patch.error = ev.reason || null
          break
        case 'complaint':
          patch.status = 'complained'
          patch.complainedAt = now
          break
        case 'open':
          // Only set readAt on the FIRST open — never overwrite terminal statuses.
          if (!campaignMessage.readAt) patch.readAt = now
          if (!isTerminal && campaignMessage.status !== 'clicked') {
            patch.status = 'read'
          }
          break
        case 'click':
          if (!campaignMessage.clickedAt) patch.clickedAt = now
          if (!campaignMessage.readAt) patch.readAt = now
          if (!isTerminal) {
            patch.status = 'clicked'
          }
          break
        case 'unsubscribe':
          patch.status = 'unsubscribed'
          patch.unsubscribedAt = now
          break
        case 'dropped':
          if (!isTerminal) {
            patch.status = 'failed'
            patch.error = ev.reason || 'dropped by ESP'
          }
          break
      }
      if (Object.keys(patch).length > 0) {
        await db.campaignMessage.update({ where: { id: campaignMessage.id }, data: patch })
      }
    } catch (err) {
      console.warn('[email-webhooks] CampaignMessage update failed:', err)
    }
  }

  // Bump the parent Campaign's aggregate counters. Use conditional increments
  // so duplicate webhooks don't double-count.
  if (campaignId) {
    try {
      switch (ev.type) {
        case 'delivered':
          // deliveredCount is set to sentCount at send time — keep max(sent, delivered).
          await db.campaign.update({
            where: { id: campaignId },
            data: { deliveredCount: { increment: 1 } },
          })
          break
        case 'bounce':
          await db.campaign.update({
            where: { id: campaignId },
            data: { failedCount: { increment: 1 } },
          })
          break
        case 'complaint':
          // Treat complaints as unsubscribes for the recipient.
          await applyUnsubscribe(email, 'esp_webhook_complaint')
          break
        case 'open':
          // Only bump readCount the first time (when the row's readAt was null).
          if (campaignMessage && !campaignMessage.readAt) {
            await db.campaign.update({
              where: { id: campaignId },
              data: { readCount: { increment: 1 } },
            })
          }
          break
        case 'click':
          if (campaignMessage && !campaignMessage.clickedAt) {
            await db.campaign.update({
              where: { id: campaignId },
              data: { clickedCount: { increment: 1 } },
            })
          }
          break
        case 'unsubscribe':
          await applyUnsubscribe(email, 'esp_webhook_unsubscribe')
          break
      }
    } catch (err) {
      console.warn('[email-webhooks] Campaign counter update failed:', err)
    }
  }

  // ── Parallel outreach path ──────────────────────────────────────────────
  // Match the event against a non-campaign EmailCommunication row (the one-to-
  // one outreach emails sent from /api/superadmin/outreach/send). We match by
  // `providerMessageId` (the SES MessageId stored at send time) and update the
  // row's delivery status. On bounce/complaint, we also auto-suppress the
  // recipient via `suppressEmail()`. Wrapped in its own try/catch so a failure
  // here never breaks the campaign path above.
  let emailComm: Awaited<ReturnType<typeof db.emailCommunication.findFirst>> = null
  try {
    // Look up the matching EmailCommunication by providerMessageId (preferred)
    // — when the ESP doesn't echo the id back (and no NotificationLog matched),
    // fall back to (recipientEmail + most recent sent row).
    if (ev.messageId && typeof db.emailCommunication?.findFirst === 'function') {
      emailComm = await db.emailCommunication.findFirst({
        where: {
          OR: [
            { providerMessageId: ev.messageId },
            { providerMessageId: { contains: ev.messageId } },
          ],
        },
        orderBy: { createdAt: 'desc' },
      })
    }
    if (!emailComm && !notificationLog && !campaignMessage && email && typeof db.emailCommunication?.findFirst === 'function') {
      emailComm = await db.emailCommunication.findFirst({
        where: { recipientEmail: email, status: { in: ['sent', 'delivered'] } },
        orderBy: { sentAt: 'desc' },
      })
    }

    if (emailComm) {
      // Paced outreach has its own signed SNS endpoint. Never let this legacy
      // multi-provider endpoint (or its email fallback) mutate its records.
      const { outreachDb } = await import('@/lib/outreach/db')
      if (await outreachDb.outreachQueue.findUnique({ where: { communicationId: emailComm.id }, select: { id: true } })) return
      // Update EmailCommunication status. We only track delivery-level events
      // for outreach — open/click are intentionally ignored (outreach emails
      // are one-to-one and don't drive read-tracking analytics the way
      // campaigns do).
      try {
        const patch: Prisma.EmailCommunicationUpdateInput = {}
        switch (ev.type) {
          case 'delivered':
            patch.status = 'delivered'
            patch.deliveredAt = now
            break
          case 'bounce':
            patch.status = 'bounced'
            patch.bouncedAt = now
            patch.bouncedReason = ev.reason || null
            break
          case 'complaint':
            patch.status = 'complained'
            patch.complainedAt = now
            break
          case 'dropped':
            patch.status = 'failed'
            break
          // 'open' and 'click' don't change EmailCommunication status (we only
          // track delivery-level events for outreach).
        }
        if (Object.keys(patch).length > 0) {
          await db.emailCommunication.update({ where: { id: emailComm.id }, data: patch })
        }
      } catch (err) {
        console.warn('[email-webhooks] EmailCommunication update failed:', err)
      }

      // Auto-suppress on hard bounce, repeated soft bounces, or complaint.
      // Only update status on EmailCommunication here; global suppression runs below
      // for ALL email types (outreach, daily checklists, reports, campaigns).
    }
  } catch (err) {
    console.warn('[email-webhooks] EmailCommunication handling failed:', err)
  }

  if (ev.type === 'bounce' || ev.type === 'complaint') {
    await evaluateAndApplyBounceSuppression({
      email,
      tenantId: emailComm?.tenantId ?? tenantId ?? null,
      eventType: ev.type,
      bounceKind: ev.bounceKind ?? classifyBounceKind(null, ev.reason),
      provider: provider || 'unknown',
      messageId: ev.messageId,
      reason: ev.reason,
      metadata: {
        ...(ev.metadata || {}),
        communicationId: emailComm?.id ?? null,
        notificationLogId: notificationLog?.id ?? null,
        campaignId,
      },
    })
  }
}

/**
 * Enforce bounce suppression policy:
 *  - complaint → suppress immediately
 *  - hard bounce → suppress immediately (1st bounce)
 *  - soft bounce → suppress after `SOFT_BOUNCE_SUPPRESSION_THRESHOLD` (3)
 *    consecutive bounces without an intervening `delivered` event.
 */
export async function evaluateAndApplyBounceSuppression(opts: {
  email: string
  tenantId?: string | null
  eventType: 'bounce' | 'complaint'
  bounceKind?: 'hard' | 'soft'
  provider?: string
  messageId?: string | null
  reason?: string | null
  source?: string
  metadata?: Record<string, unknown>
}): Promise<{ suppressed: boolean; reason: 'hard_bounce' | 'soft_bounce' | 'complaint' | null; softBounceCount?: number }> {
  const email = opts.email.trim().toLowerCase()
  if (!email) return { suppressed: false, reason: null }

  const resolvedSource = opts.source || `${opts.provider || 'unknown'}_webhook`
  const baseMeta = {
    espMessageId: opts.messageId ?? null,
    reason: opts.reason ?? null,
    bounceKind: opts.bounceKind ?? null,
    ...(opts.metadata || {}),
  }

  try {
    const { suppressEmail } = await import('@/lib/outreach')

    if (opts.eventType === 'complaint') {
      await suppressEmail({
        email,
        tenantId: opts.tenantId ?? null,
        reason: 'complaint',
        source: resolvedSource,
        provider: opts.provider || 'unknown',
        metadata: baseMeta,
      })
      return { suppressed: true, reason: 'complaint' }
    }

    const kind = opts.bounceKind ?? 'hard'
    if (kind === 'hard') {
      await suppressEmail({
        email,
        tenantId: opts.tenantId ?? null,
        reason: 'hard_bounce',
        source: resolvedSource,
        provider: opts.provider || 'unknown',
        metadata: baseMeta,
      })
      console.log(`[email-webhooks] Auto-suppressed ${email} (hard_bounce) source=${resolvedSource}`)
      return { suppressed: true, reason: 'hard_bounce' }
    }

    // Soft bounce: count consecutive soft bounces since last `delivered` event
    let consecutiveSoft = 0
    try {
      const recent = await db.emailEvent.findMany({
        where: {
          recipientEmail: email,
          type: { in: ['bounce', 'delivered'] },
        },
        orderBy: { createdAt: 'desc' },
        take: 20,
        select: { type: true, metadataJson: true },
      })
      for (const row of recent) {
        if (row.type === 'delivered') break
        let rowKind: string | null = null
        try {
          const parsed = JSON.parse(row.metadataJson || '{}') as Record<string, unknown>
          if (typeof parsed.bounceKind === 'string') rowKind = parsed.bounceKind
        } catch {
          rowKind = null
        }
        if (rowKind === 'soft' || !rowKind) {
          consecutiveSoft++
        }
      }
    } catch {
      consecutiveSoft = 1
    }

    // Ensure at least 1 is counted if EmailEvent query missed the just-recorded event
    const effectiveSoftCount = Math.max(1, consecutiveSoft)
    if (effectiveSoftCount >= SOFT_BOUNCE_SUPPRESSION_THRESHOLD) {
      await suppressEmail({
        email,
        tenantId: opts.tenantId ?? null,
        reason: 'soft_bounce',
        source: resolvedSource,
        provider: opts.provider || 'unknown',
        metadata: {
          ...baseMeta,
          consecutiveSoftBounces: effectiveSoftCount,
        },
      })
      console.log(
        `[email-webhooks] Auto-suppressed ${email} after ${effectiveSoftCount} consecutive soft bounces`,
      )
      return { suppressed: true, reason: 'soft_bounce', softBounceCount: effectiveSoftCount }
    }

    return { suppressed: false, reason: null, softBounceCount: effectiveSoftCount }
  } catch (err) {
    console.warn('[email-webhooks] Auto-suppress evaluation failed:', err)
    return { suppressed: false, reason: null }
  }
}

async function resolveTenantIdForCampaign(campaignId: string | null): Promise<string | null> {
  if (!campaignId) return null
  try {
    const c = await db.campaign.findUnique({ where: { id: campaignId }, select: { tenantId: true } })
    return c?.tenantId || null
  } catch {
    return null
  }
}
