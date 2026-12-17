import nodemailer from 'nodemailer'
import { db } from '@/lib/db'
import {
  createUnsubscribeToken,
  injectTracking,
  unsubscribeUrl,
} from '@/lib/email-consent'

export type ProviderType = 'smtp' | 'resend' | 'sendgrid' | 'ses' | 'mailgun' | 'postmark' | 'brevo'

export interface SmtpConfig {
  host: string
  port: number
  secure: boolean       // true for 465, false for 587/2587 (STARTTLS)
  user: string
  pass: string
  fromName: string
  fromEmail: string
  replyTo?: string
}

export interface SendEmailOptions {
  to: string
  subject: string
  html?: string
  text?: string
  // ── Sender overrides (optional) ──
  // When provided, overrides the provider's default from-address.
  // Format: "Name <email@domain.com>" or just "email@domain.com"
  from?: string
  // Display name override (e.g. "BGOS Growth Team") while retaining the provider's verified fromEmail
  fromName?: string
  // Reply-To address (defaults to the from-address)
  replyTo?: string
  // Specific EmailProvider ID (new model)
  providerId?: string
  // Specific legacy Credential ID (backward compat)
  credentialId?: string
  // Usage type — when neither providerId nor credentialId is given, pick the default for this usage
  usageType?: 'transactional' | 'marketing'
  // Tenant ID — when provided, prefer EmailProviders belonging to this tenant
  tenantId?: string
  // ── Marketing tracking context (only used when usageType === 'marketing') ──
  // When set, the sender persists a per-recipient EmailUnsubscribeToken, injects
  // an open-pixel + click-redirect into the HTML, and adds the List-Unsubscribe
  // + List-Unsubscribe-Post (One-Click) headers required by Gmail/Outlook.
  campaignId?: string
  recipientRefId?: string
  recipientSource?: string
  /**
   * Set true for platform-to-registered-user lifecycle/promotional emails
   * (e.g. BGOS growth nudges, trial win-back). Uses active `isPlatform: true`
   * providers instead of requiring a tenant-owned marketing SMTP.
   */
  platformMarketing?: boolean
  /**
   * Skip tenant monthly emailQuota gate and emailUsageCount increment even when
   * `tenantId` is provided for EmailUnsubscribeToken attribution.
   */
  skipTenantQuota?: boolean
  /** Override base URL for unsubscribe / tracking links (e.g. https://bgos.site). */
  trackingBaseUrl?: string
  /** Block sending before SMTP if the recipient already has an active EmailSuppression row. */
  skipIfSuppressed?: boolean
  /** Attachments for sending documents/PDFs (nodemailer format) */
  attachments?: Array<{ filename: string; content?: any; path?: string; contentType?: string }>
}

/**
 * Returns true when an SMTP/transport failure indicates a permanent recipient
 * or domain bounce (e.g. `550 5.1.1 User unknown`), rather than an auth (`535`)
 * or temporary (`4xx`) infrastructure error.
 */
export function isPermanentSmtpBounceError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err || '')
  if (!msg) return false
  // Ignore sender auth/connection errors even if they mention 5xx codes
  if (/535|Username and Password not accepted|Invalid login|Authentication required|connect ECONNREFUSED|ETIMEDOUT/i.test(msg)) {
    return false
  }
  return (
    /\b5\.(1\.(1|2)|2\.1)\b/.test(msg) ||
    /\b55[0134]\b/.test(msg) ||
    /user unknown|unknown user|no such user|does not exist|invalid recipient|recipient address rejected|mailbox unavailable|mailbox not found|account has been disabled|domain not found|bad destination mailbox/i.test(msg)
  )
}

export interface SendEmailResult {
  success: boolean
  messageId?: string
  simulated?: boolean
  error?: string
  providerUsed?: string  // source identifier (e.g. "emailProvider:abc123(AWS SES)")
  // When true, the request was blocked because no customer-connected marketing
  // provider is available. The caller should surface a "connect provider" prompt.
  providerRequired?: boolean
}

function safeJsonParse(str: string | null, fallback: unknown = {}): unknown {
  if (!str) return fallback
  try { return JSON.parse(str) } catch { return fallback }
}

/**
 * Resolve SMTP config from an EmailProvider row.
 * Handles all provider types: smtp, resend, sendgrid, ses (SMTP mode), mailgun, postmark, brevo.
 * Currently all non-SMTP providers that we send via SMTP (SES SMTP, SendGrid SMTP, Brevo SMTP,
 * Mailgun SMTP, Postmark SMTP) are normalized to SMTP config here.
 *
 * IMPORTANT: This function relies ONLY on the database-stored configJson.
 * If the credentials in the DB are invalid/incomplete, it returns null.
 * The SuperAdmin is responsible for maintaining valid provider configurations
 * through the Settings → Providers UI.
 */
export function emailProviderToSmtpConfig(
  provider: {
    id: string
    name: string
    providerType: string
    configJson: string
    fromName: string
    fromEmail: string
    replyTo: string | null
  }
): SmtpConfig | null {
  const data = safeJsonParse(provider.configJson, {}) as Record<string, unknown>

  // Reconstruct smtpUser from parts if stored as an array (legacy format)
  if (!data.smtpUser && Array.isArray(data.smtpUserParts)) {
    data.smtpUser = (data.smtpUserParts as string[]).join('')
  }

  const d = data as Record<string, string>

  // SMTP-style config (works for: smtp, ses, sendgrid, mailgun, postmark, brevo — all expose SMTP)
  if (d.smtpHost && d.smtpUser && d.smtpPass) {
    const port = parseInt(d.smtpPort || '587', 10)
    return {
      host: d.smtpHost,
      port,
      secure: d.smtpSecure === 'true' || port === 465,
      user: d.smtpUser,
      pass: d.smtpPass,
      fromName: provider.fromName,
      fromEmail: provider.fromEmail,
      replyTo: provider.replyTo || undefined,
    }
  }

  // Provider-specific SMTP hostnames (when user only provided API key + user/pass)
  switch (provider.providerType) {
    case 'resend':
      // Resend exposes SMTP at smtp.resend.com:465 (SSL) or 587 (STARTTLS), user="resend", pass=apiKey
      if (d.smtpPass || d.apiKey) {
        return {
          host: 'smtp.resend.com',
          port: 465,
          secure: true,
          user: 'resend',
          pass: d.smtpPass || d.apiKey,
          fromName: provider.fromName,
          fromEmail: provider.fromEmail,
          replyTo: provider.replyTo || undefined,
        }
      }
      return null
    case 'sendgrid':
      if (d.smtpPass || d.apiKey) {
        return {
          host: 'smtp.sendgrid.net',
          port: 587,
          secure: false,
          user: 'apikey',
          pass: d.smtpPass || d.apiKey,
          fromName: provider.fromName,
          fromEmail: provider.fromEmail,
          replyTo: provider.replyTo || undefined,
        }
      }
      return null
    case 'mailgun':
      if ((d.smtpPass || d.apiKey) && d.domain) {
        return {
          host: `smtp.mailgun.org`,
          port: 587,
          secure: false,
          user: `postmaster@${d.domain}`,
          pass: d.smtpPass || d.apiKey,
          fromName: provider.fromName,
          fromEmail: provider.fromEmail,
          replyTo: provider.replyTo || undefined,
        }
      }
      return null
    case 'postmark':
      if (d.smtpPass || d.serverToken) {
        return {
          host: 'smtp.postmarkapp.com',
          port: 587,
          secure: false,
          user: d.smtpUser || d.serverToken,
          pass: d.smtpPass || d.serverToken,
          fromName: provider.fromName,
          fromEmail: provider.fromEmail,
          replyTo: provider.replyTo || undefined,
        }
      }
      return null
    case 'brevo':
      if (d.smtpPass || d.apiKey) {
        return {
          host: 'smtp-relay.brevo.com',
          port: 587,
          secure: false,
          user: d.smtpUser || d.apiKey,
          pass: d.smtpPass || d.apiKey,
          fromName: provider.fromName,
          fromEmail: provider.fromEmail,
          replyTo: provider.replyTo || undefined,
        }
      }
      return null
    case 'ses': {
      // AWS SES SMTP interface. The user provides either:
      //  (a) smtpHost + smtpUser + smtpPass — handled by the generic check at
      //      the top of this function (returns before reaching the switch).
      //  (b) region + smtpUser + smtpPass (IAM-derived SMTP credentials) — we
      //      derive the host from the region.
      //  (c) smtpUser + smtpPass only — default to us-east-1 host.
      if (d.smtpUser && d.smtpPass) {
        const region = d.region || 'us-east-1'
        const host = d.smtpHost || `email-smtp.${region}.amazonaws.com`
        const port = parseInt(d.smtpPort || '587', 10)
        return {
          host,
          port,
          secure: d.smtpSecure === 'true' || port === 465,
          user: d.smtpUser,
          pass: d.smtpPass,
          fromName: provider.fromName,
          fromEmail: provider.fromEmail,
          replyTo: provider.replyTo || undefined,
        }
      }
      return null
    }
    default:
      return null
  }
}

/**
 * Resolve SMTP config from EmailProvider model (preferred) or legacy Credential (fallback).
 *
 * The database is the SINGLE SOURCE OF TRUTH for email provider credentials.
 * All provider management is done through the SuperAdmin UI (Settings → Providers).
 * No .env SMTP variables are needed — the SuperAdmin creates and manages providers
 * directly in the database.
 *
 * Priority:
 * 1. providerId — specific EmailProvider row
 * 2. credentialId — specific Credential row (legacy type='smtp')
 * 3. Default EmailProvider for the requested usageType (transactional/marketing)
 * 4. Any active EmailProvider
 * 5. Any legacy Credential with type='smtp'
 */
function isGenericBrandPlaceholder(name: string | null | undefined): boolean {
  const clean = String(name || '').trim().toLowerCase()
  return (
    !clean ||
    clean === 'fieseros' ||
    clean === 'fieser os' ||
    clean === 'fieseros business' ||
    clean === 'fieseros support' ||
    clean === 'support workspace' ||
    clean === 'serviceos' ||
    clean === 'gptform' ||
    clean === 'untitled business' ||
    clean === 'your business'
  )
}

export async function resolveTenantEmailFromName(tenantId?: string | null): Promise<string | null> {
  if (!tenantId) return null
  try {
    const [tenant, brandProfile] = await Promise.all([
      typeof (db as any)?.tenant?.findUnique === 'function'
        ? (db as any).tenant
            .findUnique({
              where: { id: tenantId },
              select: { name: true, settingsJson: true },
            })
            .catch(() => null)
        : Promise.resolve(null),
      typeof (db as any)?.brandProfile?.findUnique === 'function'
        ? (db as any).brandProfile
            .findUnique({
              where: { tenantId },
              select: { businessName: true },
            })
            .catch(() => null)
        : Promise.resolve(null),
    ])

    let settings: Record<string, any> = {}
    if (tenant?.settingsJson && typeof tenant.settingsJson === 'string') {
      try {
        const parsed = JSON.parse(tenant.settingsJson)
        if (parsed && typeof parsed === 'object') settings = parsed
      } catch {}
    }

    const candidates = [
      typeof tenant?.name === 'string' ? tenant.name.trim() : '',
      typeof brandProfile?.businessName === 'string' ? brandProfile.businessName.trim() : '',
      typeof settings?.bookingPageConfig?.businessName === 'string'
        ? settings.bookingPageConfig.businessName.trim()
        : '',
      typeof settings?.activeGbpTitle === 'string' ? settings.activeGbpTitle.trim() : '',
    ].filter(Boolean)

    const nonGeneric = candidates.find((c) => !isGenericBrandPlaceholder(c))
    return nonGeneric || candidates[0] || null
  } catch {
    return null
  }
}

export async function resolveSmtpConfig(
  options: {
    providerId?: string
    credentialId?: string
    usageType?: 'transactional' | 'marketing'
    tenantId?: string
    platformMarketing?: boolean
  } = {}
): Promise<{
  config: SmtpConfig | null
  source: string
  providerId?: string
  isPlatform?: boolean
  ownerTenantId?: string | null
  marketingProviderRequired?: boolean
}> {
  const { providerId, credentialId, usageType, tenantId, platformMarketing } = options

  // 1. Specific EmailProvider by ID
  if (providerId) {
    try {
      const provider = await db.emailProvider.findUnique({ where: { id: providerId } })
      if (provider) {
        const config = emailProviderToSmtpConfig(provider)
        if (config) {
          return {
            config,
            source: `emailProvider:${provider.id}(${provider.name})`,
            providerId: provider.id,
            isPlatform: Boolean((provider as any).isPlatform),
            ownerTenantId: (provider as any).tenantId || null,
          }
        }
        // Provider found but its config is invalid/incomplete
        const parsedKeys = (() => {
          try { return Object.keys(JSON.parse(provider.configJson || '{}') || {}) } catch { return [] }
        })()
        console.warn(
          `[resolveSmtpConfig] providerId=${providerId} found (type=${provider.providerType}, name=${provider.name}) but emailProviderToSmtpConfig returned null. ` +
          `configJson keys: [${parsedKeys.join(', ')}]. ` +
          `Ensure SMTP host/user/pass (or provider-specific credentials) are set in Settings → Providers.`
        )
      } else {
        console.warn(`[resolveSmtpConfig] providerId=${providerId} not found in DB`)
      }
    } catch (e) {
      console.error(`[resolveSmtpConfig] providerId=${providerId} lookup threw:`, e)
    }
  }

  // 2. Specific legacy Credential by ID
  if (credentialId) {
    try {
      const cred = await db.credential.findUnique({ where: { id: credentialId } })
      if (cred) {
        const data = safeJsonParse(cred.encryptedData, {}) as Record<string, string>
        if (data.smtpHost && data.smtpUser && data.smtpPass) {
          const port = parseInt(data.smtpPort || '587', 10)
          return {
            config: {
              host: data.smtpHost,
              port,
              secure: data.smtpSecure === 'true' || port === 465,
              user: data.smtpUser,
              pass: data.smtpPass,
              fromName: data.fromName || 'Fieseros',
              fromEmail: data.fromEmail || data.smtpUser,
              replyTo: data.replyTo || undefined,
            },
            source: `credential:${cred.id}(${cred.name})`,
          }
        }
      }
    } catch { /* fall through */ }
  }

  // ── Platform vs. Customer provider separation ──────────────────────────
  //  - transactional:     prefer isPlatform=true providers (system email managed by the platform)
  //  - platformMarketing: platform's own marketing/lifecycle emails to registered users (isPlatform=true)
  //  - marketing:         ONLY non-platform providers (the customer's own connection).
  //                       We must never silently route tenant bulk campaigns through the shared
  //                       platform domain — that would damage deliverability for everyone.
  const requireCustomerProvider = usageType === 'marketing' && !platformMarketing

  // Helper: build the base where clause for provider lookups.
  const tenantWhere = tenantId && !platformMarketing ? { tenantId } : {}

  console.log(`[resolveSmtpConfig] usageType=${usageType || 'none'}, platformMarketing=${Boolean(platformMarketing)}, tenantId=${tenantId || 'none'}`)

  // 3 & 4. Find an EmailProvider with valid SMTP config from the database.
  //
  // CRITICAL FIX: Use a unified list of queries ordered by preference, and try each
  // candidate until we find one with valid SMTP config. If a provider's config
  // is invalid, we log a warning and continue to the next candidate.
  try {
    // Build ordered list of candidate queries based on usageType
    const candidateQueries: Array<{ where: Record<string, unknown>; orderBy: Record<string, unknown>[] | Record<string, unknown>; label: string }> = []

    if (usageType === 'transactional') {
      candidateQueries.push(
        { where: { status: 'active', isDefaultTransactional: true, isPlatform: true, ...tenantWhere }, orderBy: { updatedAt: 'desc' }, label: '3a:defaultTx+platform+tenant' },
        { where: { status: 'active', isDefaultTransactional: true, isPlatform: true }, orderBy: { updatedAt: 'desc' }, label: '3a2:defaultTx+platform' },
        { where: { status: 'active', isDefaultTransactional: true, ...tenantWhere }, orderBy: [{ isPlatform: 'desc' }, { updatedAt: 'desc' }], label: '3b:defaultTx+tenant' },
        { where: { status: 'active', isDefaultTransactional: true }, orderBy: [{ isPlatform: 'desc' }, { updatedAt: 'desc' }], label: '3b2:defaultTx' },
        { where: { status: 'active', usageType: { in: ['transactional', 'both'] }, ...tenantWhere }, orderBy: [{ isDefaultTransactional: 'desc' }, { isPlatform: 'desc' }, { updatedAt: 'desc' }], label: '3c:txBoth+tenant' },
        { where: { status: 'active', usageType: { in: ['transactional', 'both'] } }, orderBy: [{ isDefaultTransactional: 'desc' }, { isPlatform: 'desc' }, { updatedAt: 'desc' }], label: '3c2:txBoth' },
        { where: { status: 'active', ...tenantWhere }, orderBy: [{ isDefaultTransactional: 'desc' }, { isPlatform: 'desc' }, { updatedAt: 'desc' }], label: '3c3:anyActive+tenant' },
        { where: { status: 'active' }, orderBy: [{ isDefaultTransactional: 'desc' }, { isPlatform: 'desc' }, { updatedAt: 'desc' }], label: '3c4:anyActive' },
      )
    } else if (usageType === 'marketing' && platformMarketing) {
      candidateQueries.push(
        { where: { status: 'active', isPlatform: true, isDefaultMarketing: true }, orderBy: { updatedAt: 'desc' }, label: '3pm:defaultMkt+platform' },
        { where: { status: 'active', isPlatform: true, usageType: { in: ['marketing', 'both'] } }, orderBy: [{ isDefaultMarketing: 'desc' }, { updatedAt: 'desc' }], label: '3pm2:mktBoth+platform' },
        { where: { status: 'active', isPlatform: true, isDefaultTransactional: true }, orderBy: { updatedAt: 'desc' }, label: '3pm3:defaultTx+platform' },
        { where: { status: 'active', isPlatform: true }, orderBy: [{ isDefaultMarketing: 'desc' }, { isDefaultTransactional: 'desc' }, { updatedAt: 'desc' }], label: '3pm4:anyPlatform' },
      )
    } else if (usageType === 'marketing') {
      candidateQueries.push(
        { where: { status: 'active', isDefaultMarketing: true, isPlatform: false, ...tenantWhere }, orderBy: { updatedAt: 'desc' }, label: '3m:defaultMkt+tenant' },
      )
      if (tenantId) {
        candidateQueries.push(
          { where: { status: 'active', isDefaultMarketing: true, isPlatform: false }, orderBy: { updatedAt: 'desc' }, label: '3m2:defaultMkt' },
        )
      }
    } else {
      // No usageType specified — prefer platform default transactional
      candidateQueries.push(
        { where: { status: 'active', isDefaultTransactional: true, ...tenantWhere }, orderBy: [{ isPlatform: 'desc' }, { updatedAt: 'desc' }], label: '3u:defaultTx+tenant' },
      )
      if (tenantId) {
        candidateQueries.push(
          { where: { status: 'active', isDefaultTransactional: true }, orderBy: [{ isPlatform: 'desc' }, { updatedAt: 'desc' }], label: '3u2:defaultTx' },
        )
      }
    }

    // Step 4 queries: broader fallbacks (only for non-customer-strict marketing)
    if (!requireCustomerProvider) {
      candidateQueries.push(
        { where: { status: 'active', isPlatform: true, ...tenantWhere }, orderBy: [{ isDefaultTransactional: 'desc' }, { updatedAt: 'desc' }], label: '4:platform+tenant' },
      )
      if (tenantId && !platformMarketing) {
        candidateQueries.push(
          { where: { status: 'active', isPlatform: true }, orderBy: [{ isDefaultTransactional: 'desc' }, { updatedAt: 'desc' }], label: '4b:platform' },
        )
      }
      if (!platformMarketing) {
        candidateQueries.push(
          { where: { status: 'active', ...tenantWhere }, orderBy: [{ isDefaultTransactional: 'desc' }, { updatedAt: 'desc' }], label: '4c:any+tenant' },
        )
        if (tenantId) {
          candidateQueries.push(
            { where: { status: 'active' }, orderBy: [{ isDefaultTransactional: 'desc' }, { updatedAt: 'desc' }], label: '4d:any' },
          )
        }
      }
    } else {
      // Marketing fallbacks: non-platform marketing/both providers
      candidateQueries.push(
        { where: { status: 'active', isPlatform: false, usageType: { in: ['marketing', 'both'] }, ...tenantWhere }, orderBy: [{ isDefaultMarketing: 'desc' }, { updatedAt: 'desc' }], label: '4m:mktBoth+tenant' },
      )
      if (tenantId) {
        candidateQueries.push(
          { where: { status: 'active', isPlatform: false, usageType: { in: ['marketing', 'both'] } }, orderBy: [{ isDefaultMarketing: 'desc' }, { updatedAt: 'desc' }], label: '4m2:mktBoth' },
        )
      }
    }

    // Try each candidate query in order; skip providers with invalid config
    const triedProviderIds = new Set<string>() // Avoid trying the same provider twice
    for (const query of candidateQueries) {
      try {
        const excludeIds = Array.from(triedProviderIds)
        const whereClause: Record<string, unknown> = { ...query.where }
        if (excludeIds.length > 0) {
          whereClause.id = { notIn: excludeIds }
        }
        const provider = await db.emailProvider.findFirst({
          where: whereClause,
          orderBy: query.orderBy,
        }) as { id: string; name: string; providerType: string; configJson: string; fromEmail: string; fromName: string; replyTo: string | null; tenantId: string; isDefaultTransactional: boolean; isPlatform: boolean; usageType: string; status: string } | null
        if (!provider) {
          console.log(`[resolveSmtpConfig] ${query.label}: no provider found`)
          continue
        }

        triedProviderIds.add(provider.id)
        const config = emailProviderToSmtpConfig(provider)
        if (config) {
          console.log(`[resolveSmtpConfig] Resolved via ${query.label}: ${provider.name} | fromEmail: ${provider.fromEmail} | tenantId: ${provider.tenantId} | isDefaultTx: ${provider.isDefaultTransactional} | isPlatform: ${provider.isPlatform}`)
          return {
            config,
            source: `emailProvider:${provider.id}(${provider.name})`,
            providerId: provider.id,
            isPlatform: Boolean(provider.isPlatform),
            ownerTenantId: provider.tenantId || null,
          }
        }
        // Provider found but config is invalid — log diagnostic info and continue
        const parsedKeys = (() => { try { return Object.keys(JSON.parse(provider.configJson || '{}')) } catch { return [] } })()
        console.warn(
          `[resolveSmtpConfig] ${query.label}: found provider "${provider.name}" (id=${provider.id}, type=${provider.providerType}, tenantId=${provider.tenantId}) ` +
          `but emailProviderToSmtpConfig returned null. configJson keys: [${parsedKeys.join(', ')}]. Skipping to next candidate.`
        )
      } catch (queryErr) {
        console.warn(`[resolveSmtpConfig] ${query.label} query threw:`, queryErr)
      }
    }

    if (triedProviderIds.size > 0) {
      console.warn(`[resolveSmtpConfig] Tried ${triedProviderIds.size} provider(s) but none had valid SMTP config (tenantId=${tenantId || 'none'})`)
    } else {
      console.warn(`[resolveSmtpConfig] Step 3-4: NO provider found (tenantId=${tenantId || 'none'})`)
      // Additional diagnostic: try a broad query to see if ANY providers exist
      try {
        const anyProvider = await db.emailProvider.findFirst({ where: { status: 'active' } })
        if (anyProvider) {
          console.warn(`[resolveSmtpConfig] DIAGNOSTIC: Active providers exist in DB but none matched the query criteria. Check tenantId/isPlatform/isDefaultTransactional filters.`)
        } else {
          console.warn(`[resolveSmtpConfig] DIAGNOSTIC: NO active email providers exist in the DB. Add a provider via SuperAdmin → Settings → Providers.`)
        }
      } catch {}
    }
  } catch (e) {
    console.error('[resolveSmtpConfig] Step 3-4 (provider lookup) threw:', e)
  }

  // ── Marketing enforcement gate ──────────────────────────────────────────
  if (requireCustomerProvider) {
    return { config: null, source: 'none', marketingProviderRequired: true }
  }
  if (platformMarketing) {
    return { config: null, source: 'none' }
  }

  // 5. Legacy: any Credential with type='smtp'
  try {
    const smtpCreds = await db.credential.findMany({
      where: {
        OR: [
          { type: 'smtp' },
          { type: 'email' },
          { name: { contains: 'smtp' } },
          { name: { contains: 'SMTP' } },
        ]
      },
      orderBy: { updatedAt: 'desc' },
    })

    for (const cred of smtpCreds) {
      const data = safeJsonParse(cred.encryptedData, {}) as Record<string, string>
      if (data.smtpHost && data.smtpUser && data.smtpPass) {
        const port = parseInt(data.smtpPort || '587', 10)
        return {
          config: {
            host: data.smtpHost,
            port,
            secure: data.smtpSecure === 'true' || port === 465,
            user: data.smtpUser,
            pass: data.smtpPass,
            fromName: data.fromName || 'Fieseros',
            fromEmail: data.fromEmail || data.smtpUser,
            replyTo: data.replyTo || undefined,
          },
          source: `credential:${cred.id}(${cred.name})`,
        }
      }
    }
  } catch { /* fall through */ }

  console.warn(
    `[resolveSmtpConfig] ALL resolution paths failed! ` +
    `usageType=${usageType || 'none'}, tenantId=${tenantId || 'none'}, ` +
    `providerId=${providerId || 'none'}, credentialId=${credentialId || 'none'}. ` +
    `No EmailProvider or Credential found in the database. ` +
    `Email will be SIMULATED. Add an email provider in SuperAdmin → Settings → Providers.`
  )
  return { config: null, source: 'none' }
}

/**
 * Send an email via SMTP. Returns simulated success if no provider configured.
 */
export async function sendEmail(options: SendEmailOptions): Promise<SendEmailResult> {
  const {
    to, subject, html, text, providerId, credentialId, usageType, tenantId,
    campaignId, recipientRefId, recipientSource,
    platformMarketing, skipTenantQuota, trackingBaseUrl,
  } = options

  if (!to || !subject) {
    return { success: false, error: 'to and subject are required' }
  }

  // ── Bounce / Complaint Suppression Gate ─────────────────────────────────
  if (options.skipIfSuppressed || usageType === 'marketing') {
    try {
      const normalizedEmail = to.trim().toLowerCase()
      const hit = await db.emailSuppression?.findFirst?.({
        where: { email: normalizedEmail, resolvedAt: null },
        select: { id: true, reason: true },
      })
      if (hit) {
        return {
          success: false,
          error: `EMAIL_SUPPRESSED (${hit.reason || 'suppressed'}): ${normalizedEmail}`,
          providerUsed: 'none',
        }
      }
    } catch {
      /* non-fatal lookup fallback */
    }
  }

  // ── Operational email quota gate ────────────────────────────────────────
  if (tenantId && usageType !== 'marketing' && !skipTenantQuota) {
    try {
      const subscription = await db.subscription.findFirst({
        where: { tenantId },
        orderBy: { createdAt: 'desc' },
        select: {
          emailQuota: true,
          emailUsageCount: true,
          ownEmailProviderConnected: true,
          status: true,
        },
      })
      if (subscription && !subscription.ownEmailProviderConnected) {
        if (subscription.emailUsageCount >= subscription.emailQuota) {
          console.warn(
            `[Email QUOTA EXCEEDED] Tenant: ${tenantId}, Used: ${subscription.emailUsageCount}/${subscription.emailQuota}`
          )
          return {
            success: false,
            error: `Monthly email quota exceeded (${subscription.emailUsageCount}/${subscription.emailQuota}). Connect your own email provider to send unlimited emails.`,
            providerUsed: 'none',
          }
        }
      }
    } catch (quotaErr) {
      console.warn('[Email] Quota check failed (non-blocking):', quotaErr)
    }
  }

  const {
    config,
    source,
    providerId: resolvedProviderId,
    isPlatform: resolvedIsPlatform,
    ownerTenantId: resolvedOwnerTenantId,
    marketingProviderRequired,
  } = await resolveSmtpConfig({
    providerId,
    credentialId,
    usageType,
    tenantId,
    platformMarketing,
  })

  // Marketing enforcement: refuse to send bulk/campaign email without a
  // customer-connected marketing provider.
  if (marketingProviderRequired) {
    const hint = providerId
      ? ` — provider "${providerId}" was found but its SMTP configuration is incomplete. Verify SMTP host, username and password in Settings → Providers, then retry.`
      : credentialId
        ? ` — credential "${credentialId}" could not be resolved to a valid SMTP config.`
        : ' — connect SMTP, Resend, SendGrid, Amazon SES, Mailgun or Brevo before sending campaigns.'
    return {
      success: false,
      error: `MARKETING_PROVIDER_REQUIRED${hint}`,
      providerRequired: true,
      providerUsed: 'none',
    }
  }

  if (!config) {
    // No email provider configured — return a REAL failure instead of a
    // fake "simulated" success. Previously this returned success:true,
    // which caused invoices/quotes to be marked as "sent" even though no
    // email was delivered — the user perceived "mail is not working".
    // Now the caller sees a clear error and can surface it to the user.
    console.error(
      `[Email NO PROVIDER] To: ${to}, Subject: ${subject} — no email provider resolved ` +
      `(usageType=${usageType || 'none'}, tenantId=${tenantId || 'none'}). ` +
      `Add an email provider in SuperAdmin → Settings → Providers.`
    )
    return {
      success: false,
      error: 'NO_EMAIL_PROVIDER_CONFIGURED',
      providerRequired: true,
      providerUsed: 'none',
    }
  }

  // Determine whether the failure is an infrastructure/connection error
  function isInfrastructureError(err: unknown): boolean {
    const msg = err instanceof Error ? err.message : String(err)
    const code = (err as { code?: string })?.code
    if (code && ['EAUTH', 'ECONNECTION', 'ETIMEDOUT', 'ESOCKET', 'EDNS', 'EENVELOPE', 'ESTREAM'].includes(code)) {
      return true
    }
    if (/535|Username and Password not accepted|Invalid login|Authentication required|connect ECONNREFUSED|getaddrinfo ENOTFOUND|connect ETIMEDOUT/i.test(msg)) {
      return true
    }
    return false
  }

  try {
    console.log(
      `[Email SEND] From: "${config.fromName}" <${config.fromEmail}>, To: ${to}, ` +
      `Subject: ${subject}, Host: ${config.host}:${config.port}, Source: ${source}`
    )
    const transporter = nodemailer.createTransport({
      host: config.host,
      port: config.port,
      secure: config.secure,
      requireTLS: !config.secure,
      auth: { user: config.user, pass: config.pass },
    })

    // ── Marketing: generate a per-recipient tracking token, inject the open
    //    pixel + click-redirect into the HTML, and add the List-Unsubscribe
    //    headers (RFC 8058 One-Click) so Gmail/Outlook render an Unsubscribe
    //    button and don't route the message to spam.
    //    Transactional emails are sent as-is — no unsubscribe header, no pixel.
    let trackingToken: string | null = null
    let finalHtml = html || text
    let finalText = text
    const mailHeaders: Record<string, string> = {}

    if (usageType === 'marketing') {
      try {
        trackingToken = await createUnsubscribeToken({
          campaignId,
          recipientEmail: to,
          recipientRefId,
          recipientSource,
          tenantId,
        })
        const unsubUrl = unsubscribeUrl(trackingToken, trackingBaseUrl)
        // Resolve the {{unsubscribe_url}} / {{preferences_url}} merge tags now
        // that we have a per-recipient token. injectTracking (next) will then
        // wrap outbound links but skip the unsubscribe link itself.
        if (finalHtml) {
          finalHtml = finalHtml
            .replace(/\{\{\s*unsubscribe_url\s*\}\}/gi, unsubUrl)
            .replace(/\{\{\s*preferences_url\s*\}\}/gi, unsubUrl)
        }
        if (finalText) {
          finalText = finalText
            .replace(/\{\{\s*unsubscribe_url\s*\}\}/gi, unsubUrl)
            .replace(/\{\{\s*preferences_url\s*\}\}/gi, unsubUrl)
        }
        finalHtml = finalHtml ? injectTracking(finalHtml, trackingToken, trackingBaseUrl) : finalHtml
        const unsubMailto = `mailto:${config.fromEmail}?subject=Unsubscribe`
        mailHeaders['List-Unsubscribe'] = `<${unsubMailto}>, <${unsubUrl}>`
        mailHeaders['List-Unsubscribe-Post'] = 'List-Unsubscribe=One-Click'
      } catch (tokErr) {
        // Tracking is best-effort — never block a send on token creation.
        console.warn('[Email] Failed to create tracking token (non-blocking):', tokErr)
      }
    }

    let resolvedFromName = (options.fromName || '').trim()
    if (!resolvedFromName && !options.from && !platformMarketing && tenantId) {
      const hasCustomTenantProvider =
        resolvedOwnerTenantId === tenantId &&
        resolvedIsPlatform === false &&
        !isGenericBrandPlaceholder(config.fromName)
      if (!hasCustomTenantProvider) {
        const tenantFromName = await resolveTenantEmailFromName(tenantId)
        if (tenantFromName && !isGenericBrandPlaceholder(tenantFromName)) {
          resolvedFromName = tenantFromName
        }
      }
    }
    const effectiveFromName = (resolvedFromName || config.fromName || '')
      .replace(/["\r\n]+/g, ' ')
      .trim()
    const fromAddress = options.from
      ? options.from
      : effectiveFromName
        ? `"${effectiveFromName}" <${config.fromEmail}>`
        : config.fromEmail

    const info = await transporter.sendMail({
      from: fromAddress,
      to,
      subject,
      html: finalHtml || finalText,
      text: finalText || undefined,
      replyTo: options.replyTo || config.replyTo,
      ...(options.attachments?.length ? { attachments: options.attachments } : {}),
      ...(Object.keys(mailHeaders).length ? { headers: mailHeaders } : {}),
    })

    // Update provider stats (best-effort)
    if (resolvedProviderId) {
      try {
        await db.emailProvider.update({
          where: { id: resolvedProviderId },
          data: {
            totalSent: { increment: 1 },
            totalDelivered: { increment: 1 },
            lastUsedAt: new Date(),
          },
        })
      } catch { /* ignore stats errors */ }
    }

    // Update tenant email usage count (for quota tracking — skip for platform outreach/lifecycle emails)
    if (tenantId && !skipTenantQuota) {
      try {
        const subscription = await db.subscription.findFirst({
          where: { tenantId },
          orderBy: { createdAt: 'desc' },
          select: { id: true },
        })
        if (subscription) {
          await db.subscription.update({
            where: { id: subscription.id },
            data: { emailUsageCount: { increment: 1 } },
          })
        }
      } catch { /* ignore usage tracking errors */ }
    }

    const sesMsgMatch = /^250\s+Ok\s+(\S+)/i.exec(String((info as { response?: string }).response || ''))
    const resolvedMessageId = sesMsgMatch?.[1] || info.messageId

    return {
      success: true,
      messageId: resolvedMessageId,
      providerUsed: source,
    }
  } catch (err) {
    // Update provider failure stats
    if (resolvedProviderId) {
      try {
        await db.emailProvider.update({
          where: { id: resolvedProviderId },
          data: {
            totalSent: { increment: 1 },
            totalFailed: { increment: 1 },
            lastUsedAt: new Date(),
          },
        })
      } catch { /* ignore */ }
    }

    const errMsg = err instanceof Error ? err.message : String(err)

    // Auto-suppress permanent SMTP bounce errors immediately (e.g. 550 5.1.1)
    if (isPermanentSmtpBounceError(err)) {
      try {
        const { suppressEmail } = await import('@/lib/outreach')
        await suppressEmail({
          email: to.trim().toLowerCase(),
          tenantId: tenantId || null,
          reason: 'hard_bounce',
          source: 'smtp_bounce',
          provider: source,
          metadata: {
            error: errMsg,
            subject,
            recipientSource: recipientSource || null,
          },
        })
        console.warn(`[Email] Auto-suppressed ${to} after permanent SMTP bounce: ${errMsg}`)
      } catch (supErr) {
        console.warn('[Email] Failed to auto-suppress SMTP bounce:', supErr)
      }
    }

    // Marketing sends must surface real errors, never simulate
    if (usageType === 'marketing') {
      console.error(
        `[Email FAILED (marketing)] To: ${to}, Subject: ${subject}, ` +
        `Provider: ${source}, Error: ${errMsg}`,
      )
      return {
        success: false,
        error: errMsg,
        providerUsed: source,
      }
    }

    // Transactional infrastructure errors used to fall back to a fake
    // "simulated" success — but that hid real SMTP failures (wrong
    // password, blocked port, expired API key) from the user. The invoice
    // would be marked "sent" while no email was delivered. Now we surface
    // the real error so the caller can show it.
    if (isInfrastructureError(err)) {
      console.error(
        `[Email FAILED (SMTP infra)] To: ${to}, Subject: ${subject}, ` +
        `Provider: ${source}, Error: ${errMsg}`,
      )
      return {
        success: false,
        error: `SMTP error: ${errMsg}`,
        providerUsed: source,
      }
    }

    return {
      success: false,
      error: errMsg,
      providerUsed: source,
    }
  }
}

/**
 * Personalize a string with contact data: {{name}}, {{email}}, {{phone}}, {{company}}, {{city}}, {{country}}
 * Plus generic {{key}} replacement from extraVars
 */
export function personalize(
  template: string,
  vars: Record<string, string | undefined | null>
): string {
  let result = template
    .replace(/\{\{\s*name\s*\}\}/gi, vars.name || 'there')
    .replace(/\{\{\s*email\s*\}\}/gi, vars.email || '')
    .replace(/\{\{\s*phone\s*\}\}/gi, vars.phone || '')
    .replace(/\{\{\s*company\s*\}\}/gi, vars.company || '')
    .replace(/\{\{\s*city\s*\}\}/gi, vars.city || '')
    .replace(/\{\{\s*country\s*\}\}/gi, vars.country || '')

  result = result.replace(/\{\{\s*(\w+)\s*\}\}/gi, (match, key) => {
    const value = vars[key]
    return value !== undefined && value !== null ? String(value) : match
  })

  return result
}

// ─────────────────────────────────────────────────────────────────────────────
// Provider status — powers the "System Email / Marketing Email" settings UI.
//
// The platform deliberately separates two email channels:
//
//  1. System Email (transactional)  — Managed By Platform.
//     Password resets, invitations, booking/invoice/payment/workflow alerts.
//     Routed through isPlatform=true providers. Low volume, safe to share
//     across all tenants.
//
//  2. Marketing Email (campaigns)   — Customer-connected.
//     Newsletters, promotions, bulk/drip/retargeting campaigns. Routed through the
//     tenant's OWN non-platform provider. If none is connected, campaigns are
//     blocked with MARKETING_PROVIDER_REQUIRED.
// ─────────────────────────────────────────────────────────────────────────────

export interface ProviderStatusMarketingProvider {
  id: string
  name: string
  providerType: string
  usageType: string
  isDefault: boolean
  status: string
  fromEmail: string
  fromName: string
  totalSent: number
  lastUsedAt: string | null
}

export interface ProviderStatus {
  systemEmail: {
    /** Always "platform" — system email is managed by the platform, never by the tenant. */
    managed: 'platform'
    /** True when a usable system channel exists (DB platform provider). */
    connected: boolean
    /** Where the system channel resolves from: "emailProvider" or "simulated". */
    source: string | null
    providerId: string | null
    providerName: string | null
    providerType: string | null
    /** True when no real provider is configured and sends would be simulated. */
    simulated: boolean
  }
  marketingEmail: {
    /** True when the tenant has at least one active, non-platform marketing-capable provider. */
    connected: boolean
    defaultProviderId: string | null
    providers: ProviderStatusMarketingProvider[]
  }
}

/**
 * Compute the two-section provider status for a tenant.
 * Used by the Communication Providers settings screen and by the campaign
 * screen to decide whether to show the "connect your marketing provider" gate.
 */
export async function getProviderStatus(
  tenantId: string
): Promise<ProviderStatus> {
  // ── System email: check for platform-managed DB provider ──
  let systemProviderId: string | null = null
  let systemProviderName: string | null = null
  let systemProviderType: string | null = null
  let systemSource = 'simulated'
  let systemConnected = false

  try {
    const platformProvider = await db.emailProvider.findFirst({
      where: { status: 'active', isPlatform: true },
      orderBy: [
        { isDefaultTransactional: 'desc' },
        { updatedAt: 'desc' },
      ],
    })
    if (platformProvider) {
      // Validate that the provider has valid SMTP config
      const config = emailProviderToSmtpConfig(platformProvider)
      if (config) {
        systemProviderId = platformProvider.id
        systemProviderName = platformProvider.name
        systemProviderType = platformProvider.providerType
        systemSource = 'emailProvider'
        systemConnected = true
      } else {
        console.warn(`[getProviderStatus] Platform provider "${platformProvider.name}" exists but has invalid config. Marking as disconnected.`)
        systemSource = 'simulated'
        systemConnected = false
      }
    }
  } catch { /* ignore */ }

  // ── Marketing email: tenant's own (non-platform) marketing-capable providers ──
  let marketingProviders: ProviderStatusMarketingProvider[] = []
  try {
    const rows = await db.emailProvider.findMany({
      where: {
        tenantId,
        isPlatform: false,
        status: 'active',
        usageType: { in: ['marketing', 'both'] },
      },
      orderBy: [{ isDefaultMarketing: 'desc' }, { updatedAt: 'desc' }],
    })
    marketingProviders = rows.map((r) => ({
      id: r.id,
      name: r.name,
      providerType: r.providerType,
      usageType: r.usageType,
      isDefault: r.isDefaultMarketing,
      status: r.status,
      fromEmail: r.fromEmail,
      fromName: r.fromName,
      totalSent: r.totalSent,
      lastUsedAt: r.lastUsedAt ? r.lastUsedAt.toISOString() : null,
    }))
  } catch { /* ignore — return empty */ }

  const defaultMarketing = marketingProviders.find((p) => p.isDefault) || null

  return {
    systemEmail: {
      managed: 'platform',
      connected: systemConnected,
      source: systemConnected ? systemSource : null,
      providerId: systemProviderId,
      providerName: systemProviderName,
      providerType: systemProviderType,
      simulated: !systemConnected,
    },
    marketingEmail: {
      connected: marketingProviders.length > 0,
      defaultProviderId: defaultMarketing?.id || null,
      providers: marketingProviders,
    },
  }
}
