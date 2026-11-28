/**
 * Email Marketing Consent & Tracking
 * -----------------------------------
 * Central helpers for GDPR-compliant marketing email:
 *   - createUnsubscribeToken()  → persists a signed token linking a campaign send
 *                                 to a recipient (used for List-Unsubscribe, the
 *                                 landing page, the open pixel and click redirects).
 *   - injectTracking()          → rewrites <a href> → click-redirect + appends an
 *                                 open-pixel <img> to the HTML body.
 *   - hasMarketingConsent()     → unified consent gate used by both send routes.
 *   - applyUnsubscribe()        → marks Contact + Customer records as opted-out.
 *
 * These helpers are ONLY invoked when usageType === 'marketing'. Transactional
 * emails (invoices, quotes, password resets, etc.) never carry an unsubscribe
 * header and never check marketing consent — you cannot "unsubscribe" from a
 * receipt.
 */

import { randomBytes } from 'crypto'
import { db } from '@/lib/db'

/** Resolve the externally-visible base URL for links embedded in email bodies. */
export function publicBaseUrl(override?: string | null): string {
  if (override && typeof override === 'string' && /^https?:\/\//i.test(override.trim())) {
    return override.trim().replace(/\/$/, '')
  }
  const url =
    process.env.NEXT_PUBLIC_APP_URL ||
    process.env.VERCEL_URL ||
    'http://localhost:3000'
  return url.replace(/\/$/, '')
}

export interface UnsubscribeTokenInput {
  campaignId?: string | null
  recipientEmail: string
  recipientRefId?: string | null
  recipientSource?: string | null
  tenantId?: string | null
}

/** Create + persist a per-recipient token. Returns the raw token string. */
export async function createUnsubscribeToken(
  opts: UnsubscribeTokenInput,
): Promise<string> {
  const token = randomBytes(24).toString('hex')
  await db.emailUnsubscribeToken.create({
    data: {
      token,
      campaignId: opts.campaignId || null,
      recipientEmail: opts.recipientEmail.toLowerCase(),
      recipientRefId: opts.recipientRefId || null,
      recipientSource: opts.recipientSource || null,
      tenantId: opts.tenantId || null,
    },
  })
  return token
}

/** Landing-page URL for the List-Unsubscribe header + email footer. */
export function unsubscribeUrl(token: string, baseUrl?: string | null): string {
  return `${publicBaseUrl(baseUrl)}/api/public/unsubscribe?t=${token}`
}

/** 1x1 transparent pixel URL (GET returns image/png). */
export function openPixelUrl(token: string, baseUrl?: string | null): string {
  return `${publicBaseUrl(baseUrl)}/api/email/open/${token}/pixel.png`
}

const HTML_URL_ENTITY_MAP: Record<string, string> = {
  '&amp;': '&',
  '&#38;': '&',
  '&#x26;': '&',
  '&quot;': '"',
  '&#34;': '"',
  '&#x22;': '"',
  '&#39;': "'",
  '&#x27;': "'",
  '&apos;': "'",
  '&lt;': '<',
  '&#60;': '<',
  '&#x3c;': '<',
  '&gt;': '>',
  '&#62;': '>',
  '&#x3e;': '>',
}

/**
 * Decode HTML character entities inside an extracted href URL in a single pass
 * so HTML-escaped `&amp;` separators in multi-parameter URLs don't get
 * double-encoded when wrapped for click tracking.
 */
export function decodeHtmlUrlEntities(raw: string): string {
  if (!raw || typeof raw !== 'string') return ''
  return raw.replace(
    /&(?:amp|#38|#x26|quot|#34|#x22|#39|#x27|apos|lt|#60|#x3c|gt|#62|#x3e);/gi,
    (entity) => HTML_URL_ENTITY_MAP[entity.toLowerCase()] ?? entity,
  )
}

/**
 * Normalize and validate an email click-tracking destination URL (`u` param).
 * Decodes HTML entities (including legacy `&amp;` in already-sent emails) and
 * rejects non-http(s) URLs.
 */
export function normalizeClickDestination(raw: string | null | undefined): string | null {
  if (!raw || typeof raw !== 'string') return null
  const trimmed = raw.trim()
  if (!trimmed) return null
  const decoded = decodeHtmlUrlEntities(trimmed)
  try {
    const parsed = new URL(decoded)
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null
    }
    return parsed.toString()
  } catch {
    return null
  }
}

/** Click-redirect URL that wraps an outbound link. */
export function clickRedirectUrl(token: string, destination: string, baseUrl?: string | null): string {
  return `${publicBaseUrl(baseUrl)}/api/email/click/${token}?u=${encodeURIComponent(decodeHtmlUrlEntities(destination))}`
}

/**
 * Append `ct=<token>` to BGOS `/open` mobile app handoff URLs so Android App Links
 * and iOS Universal Links match `/open` directly without a browser tracking hop,
 * while `/open` (or the app) still records the click against the token.
 */
function appendOpenClickToken(cleanUrl: string, token: string, baseUrl?: string | null): string | null {
  try {
    const parsed = new URL(cleanUrl)
    if (parsed.pathname.replace(/\/+$/, '') !== '/open') {
      return null
    }
    const lowerHost = parsed.hostname.toLowerCase()
    const baseHost = new URL(publicBaseUrl(baseUrl)).hostname.toLowerCase()
    const isBgosHost =
      lowerHost === 'bgos.site' ||
      lowerHost.endsWith('.bgos.site') ||
      lowerHost === 'bgos.fieseros.com' ||
      lowerHost === 'bgos.app' ||
      lowerHost === baseHost
    if (!isBgosHost) {
      return null
    }
    if (!parsed.searchParams.has('ct')) {
      parsed.searchParams.set('ct', token)
    }
    return parsed.toString()
  } catch {
    return null
  }
}

/**
 * Rewrite every <a href="http(s)://..."> in the HTML to route through the
 * click-redirect endpoint (or embed `ct=<token>` on `/open` deep-link URLs
 * so OS App Links / Universal Links can still trigger directly), and append
 * a hidden open-pixel <img> before </body>. Only call for marketing emails.
 */
export function injectTracking(html: string, token: string, baseUrl?: string | null): string {
  if (!html) return html
  let out = html
  // Rewrite anchor hrefs pointing to absolute http(s) URLs. Skip the
  // unsubscribe link itself — it must hit /api/public/unsubscribe directly so
  // RFC 8058 one-click unsubscribe works. mailto: / tel: / relative are ignored.
  out = out.replace(
    /(<a\b[^>]*\shref=["'])(https?:\/\/[^"']+)/gi,
    (match, prefix: string, url: string) => {
      const cleanUrl = decodeHtmlUrlEntities(url)
      if (cleanUrl.includes('/api/public/unsubscribe') || cleanUrl.includes('/api/public/preferences')) {
        return match
      }
      const directOpenUrl = appendOpenClickToken(cleanUrl, token, baseUrl)
      if (directOpenUrl) {
        return `${prefix}${directOpenUrl}`
      }
      return `${prefix}${clickRedirectUrl(token, cleanUrl, baseUrl)}`
    },
  )
  const pixel = `<img src="${openPixelUrl(token, baseUrl)}" width="1" height="1" alt="" style="display:none !important;border:0;outline:none;width:1px;height:1px;"/>`
  if (/<\/body>/i.test(out)) {
    out = out.replace(/<\/body>/i, `${pixel}</body>`)
  } else {
    out = `${out}${pixel}`
  }
  return out
}

export interface ConsentInput {
  status?: string | null
  marketingConsent?: boolean | null
  unsubscribedAt?: Date | string | null
}

/**
 * Unified marketing-consent gate. Returns true when the recipient MAY receive
 * marketing email.
 *
 *   status === 'unsubscribed' | 'blocked'   → false
 *   unsubscribedAt !== null                  → false
 *   marketingConsent === false (explicit)    → false
 *   marketingConsent === true                → true
 *   marketingConsent === null (legacy/unknown) → true  (grandfathered)
 *
 * The null→true rule preserves existing behaviour for records created before
 * the consent fields were added, so the migration does not silently zero-out
 * a tenant's emailable audience.
 */
export function hasMarketingConsent(input: ConsentInput): boolean {
  if (input.status === 'unsubscribed' || input.status === 'blocked') return false
  if (input.unsubscribedAt) return false
  if (input.marketingConsent === false) return false
  return true
}

/**
 * Apply a one-click unsubscribe. Updates every Contact + Customer whose email
 * matches (case-insensitive on SQLite via lowercase comparison) so the same
 * person is never re-emailed even if they exist in both tables.
 *
 * Also writes a MarketingConsentEvent audit-log entry (GDPR Article 5(2)
 * proof of opt-out) — best-effort, never throws.
 */
export async function applyUnsubscribe(
  email: string,
  source: string,
  tenantId?: string | null,
): Promise<void> {
  if (!email) return
  const trimmed = email.trim()
  const lower = trimmed.toLowerCase()
  const now = new Date()

  try {
    // SQLite is case-sensitive by default; compare against the lowercased
    // value AND the original to catch records stored with mixed case.
    await db.contact.updateMany({
      where: { OR: [{ email: lower }, { email: trimmed }] },
      data: {
        status: 'unsubscribed',
        marketingConsent: false,
        unsubscribedAt: now,
        marketingConsentSource: source,
      },
    })
  } catch {
    /* ignore — Contact table always exists */
  }

  try {
    await db.customer.updateMany({
      where: { OR: [{ email: lower }, { email: trimmed }] },
      data: {
        marketingConsent: false,
        unsubscribedAt: now,
        marketingConsentSource: source,
      },
    })
  } catch {
    /* ignore */
  }

  // Also persist opt-out onto matching SaaS Tenant records (for BGOS owner lifecycle & promo emails).
  try {
    const tenantIdsToUpdate = new Set<string>()
    if (tenantId) tenantIdsToUpdate.add(tenantId)

    const [matchingUsers, matchingTenants] = await Promise.all([
      db.user.findMany({
        where: { OR: [{ email: lower }, { email: trimmed }] },
        select: { tenantId: true },
      }),
      db.tenant.findMany({
        where: { OR: [{ email: lower }, { email: trimmed }] },
        select: { id: true },
      }),
    ])

    for (const u of matchingUsers) {
      if (u.tenantId) tenantIdsToUpdate.add(u.tenantId)
    }
    for (const t of matchingTenants) {
      if (t.id) tenantIdsToUpdate.add(t.id)
    }

    if (tenantIdsToUpdate.size > 0) {
      const targetTenants = await db.tenant.findMany({
        where: { id: { in: Array.from(tenantIdsToUpdate) } },
        select: { id: true, settingsJson: true },
      })
      for (const t of targetTenants) {
        let parsed: Record<string, unknown> = {}
        try {
          parsed = JSON.parse(t.settingsJson || '{}') as Record<string, unknown>
          if (!parsed || typeof parsed !== 'object') parsed = {}
        } catch {
          parsed = {}
        }
        const existingPrefs =
          parsed.bgosEmailPrefs && typeof parsed.bgosEmailPrefs === 'object'
            ? (parsed.bgosEmailPrefs as Record<string, unknown>)
            : {}
        parsed.bgosEmailPrefs = {
          ...existingPrefs,
          marketing: false,
          productNudges: false,
          weeklyDigest: false,
          unsubscribedAt: now.toISOString(),
          unsubscribeSource: source,
        }
        if (parsed.gbpSummaryConfig && typeof parsed.gbpSummaryConfig === 'object') {
          parsed.gbpSummaryConfig = {
            ...(parsed.gbpSummaryConfig as Record<string, unknown>),
            enabled: false,
          }
        }
        await db.tenant.update({
          where: { id: t.id },
          data: { settingsJson: JSON.stringify(parsed) },
        })
      }
    }
  } catch {
    /* non-fatal — Contact/Customer opt-outs already saved */
  }

  // Audit-log entry (best-effort). Survives even if the Customer/Contact
  // rows are later deleted, so you can prove WHEN/HOW the recipient opted
  // out for a regulator or ESP compliance team.
  try {
    await db.marketingConsentEvent.create({
      data: {
        action: 'opt_out',
        source,
        recipientEmail: lower,
        tenantId: tenantId || null,
        metadataJson: JSON.stringify({ triggeredBy: source, at: now.toISOString() }),
      },
    })
  } catch {
    /* non-fatal */
  }
}

/** Record a raw engagement event (best-effort). */
export async function recordEmailEvent(opts: {
  type: 'open' | 'click' | 'bounce' | 'complaint' | 'unsubscribe' | 'delivered'
  campaignId?: string | null
  recipientEmail: string
  token?: string | null
  url?: string | null
  userAgent?: string | null
  ipAddress?: string | null
  tenantId?: string | null
  metadata?: Record<string, unknown>
}): Promise<void> {
  try {
    await db.emailEvent.create({
      data: {
        type: opts.type,
        campaignId: opts.campaignId || null,
        recipientEmail: opts.recipientEmail.toLowerCase(),
        token: opts.token || null,
        url: opts.url || null,
        userAgent: opts.userAgent || null,
        ipAddress: opts.ipAddress || null,
        tenantId: opts.tenantId || null,
        metadataJson: JSON.stringify(opts.metadata || {}),
      },
    })
  } catch {
    /* non-fatal */
  }
}

/**
 * Resolve an unsubscribe/tracking token and record a click event plus campaign
 * `clickedCount` bump (best-effort, never throws). Shared by `/api/email/click/[token]`
 * and direct `/open?ct=<token>` app handoff requests.
 */
export async function recordTokenClickEvent(opts: {
  token: string
  destination: string
  userAgent?: string | null
  ipAddress?: string | null
}): Promise<void> {
  const cleanToken = (opts.token || '').trim()
  if (!cleanToken) return
  try {
    const row = await db.emailUnsubscribeToken.findUnique({ where: { token: cleanToken } })
    if (!row) return

    await recordEmailEvent({
      type: 'click',
      campaignId: row.campaignId,
      recipientEmail: row.recipientEmail,
      token: cleanToken,
      url: opts.destination,
      tenantId: row.tenantId,
      userAgent: opts.userAgent,
      ipAddress: opts.ipAddress,
    })

    if (row.campaignId) {
      try {
        const updated = await db.campaignMessage.updateMany({
          where: {
            campaignId: row.campaignId,
            recipientEmail: row.recipientEmail,
            clickedAt: null,
          },
          data: { clickedAt: new Date() },
        })
        if (updated.count > 0) {
          await db.campaign.update({
            where: { id: row.campaignId },
            data: { clickedCount: { increment: 1 } },
          })
        }
      } catch {
        /* non-fatal */
      }
    }
  } catch (err) {
    console.error('[email/click] failed:', err)
  }
}

// ─── MarketingConsentEvent audit log (GDPR Article 5(2) + 7(1)) ────────────

/**
 * Append a consent audit-log entry. Survives even if the Customer/Contact
 * row is later deleted, so you can prove WHEN/HOW a recipient opted in or
 * out for a regulator (or a Mailgun/SendGrid compliance team).
 *
 * Best-effort — never throws (consent state is already stored on the
 * Customer/Contact row; the audit log is the secondary record).
 */
export async function recordConsentEvent(opts: {
  action: 'opt_in' | 'opt_out' | 'revoke_opt_out' | 'import' | 'legacy_grandfather'
  source: string
  recipientEmail: string
  recipientRefId?: string | null
  recipientSource?: string | null
  campaignId?: string | null
  tenantId?: string | null
  ipAddress?: string | null
  userAgent?: string | null
  metadata?: Record<string, unknown>
}): Promise<void> {
  if (!opts.recipientEmail) return
  try {
    await db.marketingConsentEvent.create({
      data: {
        action: opts.action,
        source: opts.source,
        recipientEmail: opts.recipientEmail.toLowerCase(),
        recipientRefId: opts.recipientRefId || null,
        recipientSource: opts.recipientSource || null,
        campaignId: opts.campaignId || null,
        tenantId: opts.tenantId || null,
        ipAddress: opts.ipAddress || null,
        userAgent: opts.userAgent || null,
        metadataJson: JSON.stringify(opts.metadata || {}),
      },
    })
  } catch {
    /* non-fatal — consent state is already stored on Customer/Contact */
  }
}

/**
 * Grant marketing consent for a recipient (opt-in capture from a signup
 * form, manual admin action, CSV import with consent, etc.). Updates the
 * matching Contact + Customer rows AND writes a MarketingConsentEvent
 * audit entry. Idempotent — calling twice with the same email is safe.
 */
export async function grantMarketingConsent(opts: {
  email: string
  source: string
  recipientRefId?: string | null
  recipientSource?: string | null
  tenantId?: string | null
  ipAddress?: string | null
  userAgent?: string | null
  metadata?: Record<string, unknown>
}): Promise<void> {
  const email = (opts.email || '').trim()
  if (!email) return
  const lower = email.toLowerCase()
  const now = new Date()

  try {
    await db.contact.updateMany({
      where: { OR: [{ email: lower }, { email }] },
      data: {
        marketingConsent: true,
        marketingConsentAt: now,
        marketingConsentSource: opts.source,
        marketingConsentIp: opts.ipAddress || null,
        unsubscribedAt: null,
        status: 'active',
      },
    })
  } catch { /* ignore */ }

  try {
    await db.customer.updateMany({
      where: { OR: [{ email: lower }, { email }] },
      data: {
        marketingConsent: true,
        marketingConsentAt: now,
        marketingConsentSource: opts.source,
        marketingConsentIp: opts.ipAddress || null,
        unsubscribedAt: null,
      },
    })
  } catch { /* ignore */ }

  await recordConsentEvent({
    action: 'opt_in',
    source: opts.source,
    recipientEmail: email,
    recipientRefId: opts.recipientRefId || null,
    recipientSource: opts.recipientSource || null,
    tenantId: opts.tenantId || null,
    ipAddress: opts.ipAddress || null,
    userAgent: opts.userAgent || null,
    metadata: opts.metadata,
  })
}
