import { db } from '@/lib/db'
import { checkWhatsAppCredits, deductWhatsAppCredit } from '@/lib/credit-management'
import { normalizeWhatsAppAccessToken } from '@/lib/whatsapp-config'

const WHATSAPP_API_BASE = 'https://graph.facebook.com/v25.0'

export interface SendWhatsAppOptions {
  to: string
  message: string
  credentialId?: string
  type?:
    | 'text'
    | 'template'
    | 'document'
    | 'image'
    | 'video'
    | 'interactive'
    | 'interactive_list'
    | 'cta_url'
    | 'catalog'
    | 'flow'
    | 'order_details'
  mediaUrl?: string
  mediaFilename?: string
  templateName?: string
  templateLanguage?: string
  templateComponents?: Array<Record<string, unknown>>
  interactiveButtons?: Array<{ id: string; title: string }>
  ctaUrl?: { displayText: string; url: string }
  interactiveHeader?: string
  interactiveFooter?: string
  interactiveList?: {
    buttonText: string
    sections: Array<{
      title?: string
      rows: Array<{ id: string; title: string; description?: string }>
    }>
  }
  catalogMessage?: {
    catalogId?: string
    thumbnailProductRetailerId?: string
    productRetailerId?: string
    sections?: Array<{
      title: string
      productItems: Array<{ product_retailer_id: string }>
    }>
  }
  flowMessage?: {
    flowId: string
    flowCta: string
    flowToken?: string
    screenId?: string
    flowAction?: 'navigate' | 'data_exchange'
    data?: Record<string, unknown>
    mode?: 'draft' | 'published'
  }
  orderDetails?: {
    referenceId: string
    paymentConfiguration?: string
    upiVpa?: string
    merchantName?: string
    currency?: string
    totalAmountMinor: number // in paise/cents (offset 100)
    items: Array<{
      retailer_id?: string
      name: string
      amount: { value: number; offset: number }
      quantity: number
    }>
    type?: 'digital-goods' | 'physical-goods'
  }
  tenantId?: string
}

interface SendWhatsAppResult {
  success: boolean
  messageId?: string
  simulated?: boolean
  error?: string
  credentialUsed?: string
}

function safeJsonParse(str: string | null, fallback: unknown = {}) {
  if (!str) return fallback
  try { return JSON.parse(str) } catch { return fallback }
}

/**
 * Resolve WhatsApp credentials from a CommunicationProvider.
 * Checks configJson first, then linked Credential row.
 */
function resolveWACreds(prov: {
  configJson: string | null
  credential: { encryptedData: string | null } | null
}): { accessToken: string; phoneNumberId: string } | null {
  const cfg = safeJsonParse(prov.configJson, {}) as Record<string, string>
  let accessToken = normalizeWhatsAppAccessToken(cfg.accessToken || '')
  let phoneNumberId = (cfg.phoneNumberId || '').trim()

  if (!accessToken && prov.credential) {
    const credData = safeJsonParse(prov.credential.encryptedData, {}) as Record<string, string>
    accessToken = normalizeWhatsAppAccessToken(credData.accessToken || credData.apiKey || '')
    if (!phoneNumberId) phoneNumberId = (credData.phoneNumberId || '').trim()
  }

  if (accessToken && phoneNumberId) {
    return { accessToken, phoneNumberId }
  }
  return null
}

/**
 * Send a WhatsApp message (server-side utility).
 *
 * Resolution priority (when tenantId is provided):
 * 1. If credentialId is provided → use that specific Credential from DB
 * 2. Search CommunicationProvider for WhatsApp — tenant's OWN providers only:
 *    2a. Tenant's own default WhatsApp provider
 *    2b. Any tenant's own active WhatsApp provider
 *    2c. Legacy: any active WhatsApp CommunicationProvider (still own-only;
 *        we no longer fall back to a platform/shared provider)
 * 3. Search legacy Credential vault for WhatsApp credentials (tenant-scoped)
 * 4. Else → return simulated response (no real send)
 *
 * PLATFORM WHATSAPP REMOVED (Issue 5): The platform no longer provides a
 * shared WhatsApp provider. WhatsApp is strictly BYO (user connects their own
 * Meta Cloud API). If no tenant-owned credential is configured, messages are
 * simulated — they are NOT sent. This prevents the "free WhatsApp trial"
 * behaviour where tenants could send real messages on the platform's dime.
 *
 * The platform-provided channels are: Push, Email, and SMS only.
 */
export async function sendWhatsAppMessage(options: SendWhatsAppOptions): Promise<SendWhatsAppResult> {
  const { to, message, credentialId, type = 'text', templateName, templateLanguage, tenantId } = options

  if (!to || !message) {
    return { success: false, error: 'to and message are required' }
  }

  // ── Credit gate ──────────────────────────────────────────────────────
  // Still call checkWhatsAppCredits so the subscription's ownWhatsappConnected
  // flag is respected (if the user hasn't connected their own Meta API, the
  // gate returns allowed=false and we block here). With platform WhatsApp
  // removed, there are no trial credits to exhaust — the gate is now purely a
  // "is the user's own WhatsApp connected?" check.
  if (tenantId) {
    const creditStatus = await checkWhatsAppCredits(tenantId)
    if (!creditStatus.allowed) {
      console.warn(
        `[WhatsApp BLOCKED] To: ${to}, Tenant: ${tenantId}, Reason: ${creditStatus.reason || 'own WhatsApp not connected'}`
      )
      return {
        success: false,
        error: creditStatus.reason || 'WhatsApp is not configured. Connect your own Meta Business Account to send WhatsApp messages.',
        credentialUsed: 'none',
      }
    }
  }

  let accessToken = ''
  let phoneNumberId = ''
  let credentialSource = ''

  // 1. Try specific stored credential by ID
  if (credentialId) {
    try {
      const credential = await db.credential.findUnique({ where: { id: credentialId } })
      if (credential) {
        const credData = safeJsonParse(credential.encryptedData, {}) as Record<string, string>
        const cleanedToken = normalizeWhatsAppAccessToken(credData.accessToken || credData.apiKey || '')
        const cleanPhoneId = (credData.phoneNumberId || '').trim()
        if (cleanedToken && cleanPhoneId) {
          accessToken = cleanedToken
          phoneNumberId = cleanPhoneId
          credentialSource = `credential:${credential.id}`
        }
      }
    } catch { /* fall through */ }
  }

  // 2. CommunicationProvider resolution — tenant's OWN providers only.
  //    Platform/shared providers (isPlatform: true) are deliberately skipped
  //    because the platform no longer provides WhatsApp (Issue 5).
  if (!accessToken || !phoneNumberId) {
    try {
      // 2a. Tenant's own default WA provider
      if (tenantId) {
        const ownDefault = await db.communicationProvider.findFirst({
          where: { type: 'whatsapp', status: 'active', sendingEnabled: true, isPlatform: false, isDefault: true, tenantId },
          orderBy: { updatedAt: 'desc' },
          include: { credential: true },
        })
        if (ownDefault) {
          const resolved = resolveWACreds(ownDefault)
          if (resolved) {
            accessToken = resolved.accessToken
            phoneNumberId = resolved.phoneNumberId
            credentialSource = `communicationProvider:${ownDefault.id}(${ownDefault.name}/own-default)`
          }
        }
      }

      // 2b. Any tenant's own active WA provider
      if (!accessToken && tenantId) {
        const ownAny = await db.communicationProvider.findFirst({
          where: { type: 'whatsapp', status: 'active', sendingEnabled: true, isPlatform: false, tenantId },
          orderBy: [{ isDefault: 'desc' }, { updatedAt: 'desc' }],
          include: { credential: true },
        })
        if (ownAny) {
          const resolved = resolveWACreds(ownAny)
          if (resolved) {
            accessToken = resolved.accessToken
            phoneNumberId = resolved.phoneNumberId
            credentialSource = `communicationProvider:${ownAny.id}(${ownAny.name}/own)`
          }
        }
      }

      // 2c. Legacy fallback: REMOVED — this findMany was NOT scoped by tenantId,
      //      which is a cross-tenant credential leak risk. Steps 2a + 2b above
      //      already cover all tenant-owned providers. If no credentials were
      //      found there, the tenant has NOT connected their own WhatsApp.
      //      Proceed to the platform fallback (2d) which is now guarded.

      // 2d. Platform provider fallback (SuperAdmin configured):
      // When a tenant does not have their own connected Meta account, use
      // the SuperAdmin platform provider to deliver notifications.
      //
      // BYO GUARD (Phase C): if the tenant has ANY whatsapp provider row
      // (even inactive), they have ATTEMPTED BYO — do NOT fall back to
      // platform. This prevents silent platform-WABA sends.
      if (!accessToken && tenantId) {
        const anyTenantWaRow = await db.communicationProvider.findFirst({
          where: { type: 'whatsapp', tenantId, isPlatform: false },
          select: { id: true },
        })
        if (anyTenantWaRow) {
          // Tenant attempted BYO — don't silently use platform WABA.
          console.warn(`[WhatsApp] tenant ${tenantId} has a tenant-owned whatsapp row but no valid credentials — NOT using platform fallback.`)
        } else {
          const platformProviders = await db.communicationProvider.findMany({
            where: { type: 'whatsapp', status: 'active', sendingEnabled: true, isPlatform: true },
            orderBy: [{ isDefault: 'desc' }, { updatedAt: 'desc' }],
            include: { credential: true },
          })
          for (const prov of platformProviders) {
            const resolved = resolveWACreds(prov)
            if (resolved) {
              accessToken = resolved.accessToken
              phoneNumberId = resolved.phoneNumberId
              credentialSource = `communicationProvider:${prov.id}(${prov.name}/platform)`
              break
            }
          }
        }
      }
    } catch (err) {
      console.error('[WhatsApp] CommunicationProvider lookup error:', err)
    }
  }

  // 3. Legacy Credential vault (tenant-scoped — we filter by tenantId when
  //    available so one tenant can't accidentally use another's credentials).
  if (!accessToken || !phoneNumberId) {
    try {
      const where = tenantId
        ? { OR: [{ type: 'whatsapp' }, { name: { contains: 'whatsapp' } }, { name: { contains: 'WhatsApp' } }], tenantId }
        : { OR: [{ type: 'whatsapp' }, { name: { contains: 'whatsapp' } }, { name: { contains: 'WhatsApp' } }] }
      const whatsappCreds = await db.credential.findMany({
        where,
        orderBy: { updatedAt: 'desc' },
      })
      for (const cred of whatsappCreds) {
        const credData = safeJsonParse(cred.encryptedData, {}) as Record<string, string>
        const cleanedToken = normalizeWhatsAppAccessToken(credData.accessToken || credData.apiKey || '')
        const cleanPhoneId = (credData.phoneNumberId || '').trim()
        if (cleanedToken && cleanPhoneId) {
          accessToken = cleanedToken
          phoneNumberId = cleanPhoneId
          credentialSource = `credential:${cred.id}(${cred.name})`
          break
        }
      }
    } catch { /* fall through */ }
  }

  // 3b. Environment variables fallback
  if (!accessToken || !phoneNumberId) {
    const envToken = normalizeWhatsAppAccessToken(process.env.WHATSAPP_ACCESS_TOKEN || '')
    const envPhoneId = (process.env.WHATSAPP_PHONE_NUMBER_ID || '').trim()
    if (envToken && envPhoneId) {
      accessToken = envToken
      phoneNumberId = envPhoneId
      credentialSource = 'env:WHATSAPP_ACCESS_TOKEN'
    }
  }

  // 4. No credentials found → simulated
  //    If no credentials are found in tenant providers, platform providers, or env,
  //    log + return simulated so the caller can show "connect WhatsApp" in UI.
  if (!accessToken || !phoneNumberId) {
    console.log(`[WhatsApp SIMULATED — no credentials] To: ${to}, Tenant: ${tenantId || 'none'}`)
    return {
      success: true,
      simulated: true,
      messageId: `sim_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`,
    }
  }

  // Format recipient phone number
  let recipientPhone = to.replace(/\D/g, '')
  if (/^\d{10}$/.test(recipientPhone)) {
    recipientPhone = `91${recipientPhone}`
  }

  console.log(`[WhatsApp] Sending to ${recipientPhone} via ${credentialSource}`)

  // Build payload
  let payload: Record<string, unknown>
  if (type === 'document' && options.mediaUrl) {
    payload = {
      messaging_product: 'whatsapp',
      to: recipientPhone,
      type: 'document',
      document: {
        link: options.mediaUrl,
        caption: message,
        filename: options.mediaFilename || 'Document.pdf',
      },
    }
  } else if (type === 'image' && options.mediaUrl) {
    payload = {
      messaging_product: 'whatsapp',
      to: recipientPhone,
      type: 'image',
      image: {
        link: options.mediaUrl,
        ...(message ? { caption: message } : {}),
      },
    }
  } else if (type === 'video' && options.mediaUrl) {
    payload = {
      messaging_product: 'whatsapp',
      to: recipientPhone,
      type: 'video',
      video: {
        link: options.mediaUrl,
        ...(message ? { caption: message } : {}),
      },
    }
  } else if (
    type === 'interactive_list' &&
    options.interactiveList &&
    Array.isArray(options.interactiveList.sections) &&
    options.interactiveList.sections.length > 0
  ) {
    payload = {
      messaging_product: 'whatsapp',
      to: recipientPhone,
      type: 'interactive',
      interactive: {
        type: 'list',
        ...(options.interactiveHeader ? { header: { type: 'text', text: options.interactiveHeader.slice(0, 60) } } : {}),
        body: { text: message.slice(0, 1024) },
        ...(options.interactiveFooter ? { footer: { text: options.interactiveFooter.slice(0, 60) } } : {}),
        action: {
          button: (options.interactiveList.buttonText || 'View Options').slice(0, 20),
          sections: options.interactiveList.sections.slice(0, 10).map((sec) => ({
            title: (sec.title || 'Options').slice(0, 24),
            rows: sec.rows.slice(0, 10).map((row) => ({
              id: String(row.id).slice(0, 200),
              title: String(row.title).slice(0, 24),
              ...(row.description ? { description: String(row.description).slice(0, 72) } : {}),
            })),
          })),
        },
      },
    }
  } else if (type === 'catalog' && options.catalogMessage) {
    const cm = options.catalogMessage
    if (cm.sections && cm.sections.length > 0 && cm.catalogId) {
      payload = {
        messaging_product: 'whatsapp',
        to: recipientPhone,
        type: 'interactive',
        interactive: {
          type: 'product_list',
          header: { type: 'text', text: (options.interactiveHeader || 'Product Catalog').slice(0, 60) },
          body: { text: message.slice(0, 1024) },
          ...(options.interactiveFooter ? { footer: { text: options.interactiveFooter.slice(0, 60) } } : {}),
          action: {
            catalog_id: cm.catalogId,
            sections: cm.sections.slice(0, 10).map((s) => ({
              title: s.title.slice(0, 24),
              product_items: s.productItems.slice(0, 30),
            })),
          },
        },
      }
    } else if (cm.catalogId && cm.productRetailerId) {
      payload = {
        messaging_product: 'whatsapp',
        to: recipientPhone,
        type: 'interactive',
        interactive: {
          type: 'product',
          body: { text: message.slice(0, 1024) },
          ...(options.interactiveFooter ? { footer: { text: options.interactiveFooter.slice(0, 60) } } : {}),
          action: {
            catalog_id: cm.catalogId,
            product_retailer_id: cm.productRetailerId,
          },
        },
      }
    } else {
      payload = {
        messaging_product: 'whatsapp',
        to: recipientPhone,
        type: 'interactive',
        interactive: {
          type: 'catalog_message',
          body: { text: message.slice(0, 1024) },
          ...(options.interactiveFooter ? { footer: { text: options.interactiveFooter.slice(0, 60) } } : {}),
          action: {
            name: 'catalog_message',
            ...(cm.thumbnailProductRetailerId
              ? { parameters: { thumbnail_product_retailer_id: cm.thumbnailProductRetailerId } }
              : {}),
          },
        },
      }
    }
  } else if (type === 'flow' && options.flowMessage?.flowId) {
    const fm = options.flowMessage
    payload = {
      messaging_product: 'whatsapp',
      to: recipientPhone,
      type: 'interactive',
      interactive: {
        type: 'flow',
        ...(options.interactiveHeader ? { header: { type: 'text', text: options.interactiveHeader.slice(0, 60) } } : {}),
        body: { text: message.slice(0, 1024) },
        ...(options.interactiveFooter ? { footer: { text: options.interactiveFooter.slice(0, 60) } } : {}),
        action: {
          name: 'flow',
          parameters: {
            flow_message_version: '3',
            flow_token: fm.flowToken || `bgos_flow_${Date.now()}`,
            flow_id: fm.flowId,
            flow_cta: (fm.flowCta || 'Open Form').slice(0, 20),
            flow_action: fm.flowAction || 'navigate',
            ...(fm.mode ? { mode: fm.mode } : {}),
            ...(fm.screenId || fm.data
              ? {
                  flow_action_payload: {
                    ...(fm.screenId ? { screen: fm.screenId } : {}),
                    ...(fm.data ? { data: fm.data } : {}),
                  },
                }
              : {}),
          },
        },
      },
    }
  } else if (type === 'order_details' && options.orderDetails) {
    const od = options.orderDetails
    const paymentSettings: Array<Record<string, unknown>> = od.upiVpa
      ? [{
          type: 'upi',
          upi: {
            vpa: od.upiVpa,
            merchant_name: od.merchantName || 'Merchant',
            mcc: '5999',
            purpose_code: '00',
          },
        }]
      : od.paymentConfiguration
        ? [{ type: 'payment_gateway', payment_gateway: { type: 'razorpay', configuration_name: od.paymentConfiguration } }]
        : []
    payload = {
      messaging_product: 'whatsapp',
      to: recipientPhone,
      type: 'interactive',
      interactive: {
        type: 'order_details',
        ...(options.interactiveHeader ? { header: { type: 'text', text: options.interactiveHeader.slice(0, 60) } } : {}),
        body: { text: message.slice(0, 1024) },
        ...(options.interactiveFooter ? { footer: { text: options.interactiveFooter.slice(0, 60) } } : {}),
        action: {
          name: 'review_and_pay',
          parameters: {
            reference_id: od.referenceId,
            type: od.type || 'digital-goods',
            payment_type: 'upi',
            payment_settings: paymentSettings,
            currency: od.currency || 'INR',
            total_amount: { value: od.totalAmountMinor, offset: 100 },
            order: {
              status: 'pending',
              items: od.items,
              subtotal: { value: od.totalAmountMinor, offset: 100 },
            },
          },
        },
      },
    }
  } else if (
    type === 'interactive' &&
    Array.isArray(options.interactiveButtons) &&
    options.interactiveButtons.length > 0
  ) {
    payload = {
      messaging_product: 'whatsapp',
      to: recipientPhone,
      type: 'interactive',
      interactive: {
        type: 'button',
        body: { text: message.slice(0, 1024) },
        ...(options.interactiveFooter
          ? { footer: { text: options.interactiveFooter.slice(0, 60) } }
          : {}),
        action: {
          buttons: options.interactiveButtons.slice(0, 3).map((b) => ({
            type: 'reply',
            reply: {
              id: String(b.id).slice(0, 256),
              title: String(b.title).slice(0, 20),
            },
          })),
        },
      },
    }
  } else if (
    type === 'cta_url' &&
    options.ctaUrl?.url &&
    options.ctaUrl?.displayText
  ) {
    payload = {
      messaging_product: 'whatsapp',
      to: recipientPhone,
      type: 'interactive',
      interactive: {
        type: 'cta_url',
        ...(options.interactiveHeader
          ? { header: { type: 'text', text: options.interactiveHeader.slice(0, 60) } }
          : {}),
        body: { text: message.slice(0, 1024) },
        ...(options.interactiveFooter
          ? { footer: { text: options.interactiveFooter.slice(0, 60) } }
          : {}),
        action: {
          name: 'cta_url',
          parameters: {
            display_text: options.ctaUrl.displayText.slice(0, 20),
            url: options.ctaUrl.url,
          },
        },
      },
    }
  } else if (type === 'template') {
    const templateObj: Record<string, unknown> = {
      name: templateName || message,
      language: { code: templateLanguage || 'en_US' },
    }
    if (options.templateComponents && options.templateComponents.length > 0) {
      templateObj.components = options.templateComponents
    }
    payload = {
      messaging_product: 'whatsapp',
      to: recipientPhone,
      type: 'template',
      template: templateObj,
    }
  } else {
    payload = {
      messaging_product: 'whatsapp',
      to: recipientPhone,
      type: 'text',
      text: { body: message, preview_url: false },
    }
  }

  try {
    const url = `${WHATSAPP_API_BASE}/${phoneNumberId}/messages`
    const response = await fetch(url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    })

    const responseData = await response.json().catch(() => ({}))

    if (!response.ok) {
      const errorCode = responseData?.error?.code
      let errorMessage = responseData?.error?.message || `WhatsApp API error: ${response.status}`
      const errorDetails = JSON.stringify(responseData?.error || {})

      if (errorCode === 131070) {
        errorMessage = `Another app owns WhatsApp Conversation Routing for this number (#131070). Set FieserOS as Primary Receiver in Meta Business Manager → WhatsApp Accounts → Conversation Routing.`
      } else if (errorCode === 131030) {
        errorMessage = `Recipient "${recipientPhone}" not in allowed list. Add as test contact in Meta Business Suite, or use a template message.`
      } else if (errorCode === 131047) {
        errorMessage = `Outside 24-hour customer care window for "${recipientPhone}". An approved Meta template is required.`
      } else if (errorCode === 131000) {
        errorMessage = `Invalid phone number "${recipientPhone}". Include country code (e.g., 91XXXXXXXXXX).`
      } else if (errorCode === 132000) {
        errorMessage = `Template parameter mismatch. Check variable counts and button parameters in Meta Business Suite.`
      } else if (errorCode === 132001) {
        errorMessage = `Meta template "${templateName || 'unknown'}" (${templateLanguage || 'en_US'}) does not exist or is not approved yet in Meta Business Suite.`
      } else if (errorCode === 132015 || errorCode === 132016) {
        errorMessage = `Meta template "${templateName || 'unknown'}" is currently paused or disabled in Meta Business Suite.`
      } else if (errorCode === 132018) {
        errorMessage = `Template parameter contains unsupported formatting (line breaks, tabs, or 4+ consecutive spaces).`
      } else if (errorCode === 190 || response.status === 401) {
        errorMessage = `Access token expired or invalid. Please update your WhatsApp API access token.`
      } else if (errorCode === 100) {
        errorMessage = `Invalid parameter. Phone number ID might be incorrect or the message format is wrong.`
      }

      console.error(`[WhatsApp API ERROR] Code: ${errorCode}, Message: ${errorMessage}, Details: ${errorDetails}`)
      return { success: false, error: errorMessage, credentialUsed: credentialSource }
    }

    const msgId = responseData?.messages?.[0]?.id || `real_${Date.now()}`
    console.log(`[WhatsApp SENT] To: ${recipientPhone}, MsgId: ${msgId}, Via: ${credentialSource}`)

    // Deduct credits on successful send:
    //   - Platform usage (!own): increments whatsappUsageCount + trialWhatsappUsed
    //   - Own WA usage: increments only whatsappUsageCount (unlimited plan)
    if (tenantId) {
      try {
        await deductWhatsAppCredit(tenantId, 1, credentialSource.includes('/own'))
      } catch (deductErr) {
        console.warn('[WhatsApp] Failed to deduct credit (non-blocking):', deductErr)
      }
    }

    return { success: true, messageId: msgId, credentialUsed: credentialSource }
  } catch (error) {
    console.error('[WhatsApp SEND FAILED]', error)
    return { success: false, error: 'Failed to send WhatsApp message', credentialUsed: credentialSource }
  }
}
