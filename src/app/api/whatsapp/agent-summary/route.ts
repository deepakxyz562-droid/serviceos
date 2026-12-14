import { NextRequest, NextResponse } from 'next/server';
import QRCode from 'qrcode';
import { db } from '@/lib/db';
import { getAuthUser } from '@/lib/auth';
import { resolveWhatsAppConfig } from '@/lib/whatsapp-config';
import { normalizeWhatsAppDigits, resolveCountryCode } from '@/lib/bgos-business-sanitizers';
import { subscribeWabaToAppWebhooks } from '@/lib/whatsapp/webhook-routing';

export const dynamic = 'force-dynamic';

const META_GRAPH_API = 'https://graph.facebook.com/v22.0';

export interface WhatsAppMetaHealth {
  canSendMessage: 'AVAILABLE' | 'LIMITED' | 'BLOCKED' | 'UNKNOWN';
  wabaBlocked: boolean;
  billingErrorCode: number | null;
  billingErrorMessage: string | null;
  businessVerificationRequired: boolean;
  webhookConfigured: boolean;
  wabaSubscribed: boolean;
  phoneStatus: string | null;
  codeVerificationStatus: string | null;
  otpVerified: boolean;
}

async function fetchLiveMetaHealth(params: {
  phoneNumberId?: string | null;
  wabaId?: string | null;
  accessToken?: string | null;
}): Promise<WhatsAppMetaHealth | null> {
  const phoneId = (params.phoneNumberId || '').trim();
  const wabaId = (params.wabaId || '').trim();
  const token = (params.accessToken || '').trim();
  if (!phoneId || !token) return null;

  try {
    const [res, subRes] = await Promise.all([
      fetch(
        `${META_GRAPH_API}/${encodeURIComponent(phoneId)}?fields=status,code_verification_status,health_status,webhook_configuration&access_token=${encodeURIComponent(token)}`,
        { signal: AbortSignal.timeout(3000), cache: 'no-store' },
      ),
      wabaId
        ? fetch(
            `${META_GRAPH_API}/${encodeURIComponent(wabaId)}/subscribed_apps?access_token=${encodeURIComponent(token)}`,
            { signal: AbortSignal.timeout(3000), cache: 'no-store' },
          ).catch(() => null)
        : Promise.resolve(null),
    ]);
    if (!res.ok) return null;
    const data = (await res.json().catch(() => null)) as {
      status?: string;
      code_verification_status?: string;
      health_status?: {
        can_send_message?: string;
        entities?: Array<{
          entity_type?: string;
          can_send_message?: string;
          errors?: Array<{ error_code?: number; error_description?: string }>;
        }>;
      };
      webhook_configuration?: { application?: string };
    } | null;
    if (!data) return null;

    const subJson = subRes?.ok ? ((await subRes.json().catch(() => null)) as { data?: unknown[] } | null) : null;
    const wabaSubscribed = Boolean(Array.isArray(subJson?.data) && subJson!.data.length > 0);

    const topCanSend = String(data.health_status?.can_send_message || 'UNKNOWN').toUpperCase();
    const canSendMessage: WhatsAppMetaHealth['canSendMessage'] =
      topCanSend === 'AVAILABLE' || topCanSend === 'LIMITED' || topCanSend === 'BLOCKED'
        ? topCanSend
        : 'UNKNOWN';

    const entities = Array.isArray(data.health_status?.entities) ? data.health_status!.entities : [];
    const wabaEntity = entities.find((e) => e.entity_type === 'WABA');
    const businessEntity = entities.find((e) => e.entity_type === 'BUSINESS');
    const billingErr = wabaEntity?.errors?.find((e) => Number(e.error_code) === 141006) || wabaEntity?.errors?.[0];
    const bizVerifErr = businessEntity?.errors?.find((e) => Number(e.error_code) === 141010);
    const phoneStatus = data.status ? String(data.status).toUpperCase() : null;
    const codeVerificationStatus = data.code_verification_status
      ? String(data.code_verification_status).toUpperCase()
      : null;
    const otpVerified =
      codeVerificationStatus === 'VERIFIED' ||
      (phoneStatus === 'CONNECTED' && codeVerificationStatus === 'EXPIRED');

    return {
      canSendMessage,
      wabaBlocked: String(wabaEntity?.can_send_message || '').toUpperCase() === 'BLOCKED',
      billingErrorCode: typeof billingErr?.error_code === 'number' ? billingErr.error_code : null,
      billingErrorMessage: billingErr?.error_description || null,
      businessVerificationRequired: Boolean(bizVerifErr),
      webhookConfigured: Boolean(data.webhook_configuration?.application),
      wabaSubscribed,
      phoneStatus,
      codeVerificationStatus,
      otpVerified,
    };
  } catch {
    return null;
  }
}

type AuthedCaller = { userId: string; tenantId: string };

async function requireBusinessUser(request: NextRequest): Promise<AuthedCaller | NextResponse> {
  const user = await getAuthUser(request).catch(() => null);
  if (!user || !user.tenantId) {
    return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
  }
  if (user.role === 'customer') {
    return NextResponse.json({ error: 'Business account required' }, { status: 403 });
  }
  return { userId: user.id, tenantId: user.tenantId };
}

function resolvePublicOrigin(request: NextRequest): string {
  const proto = request.headers.get('x-forwarded-proto')?.split(',')[0]?.trim() || 'https';
  const host = request.headers.get('x-forwarded-host')?.split(',')[0]?.trim() || request.headers.get('host')?.split(',')[0]?.trim();
  if (host) {
    return `${proto}://${host}`;
  }
  return (process.env.NEXT_PUBLIC_APP_URL || 'https://bgos.site').replace(/\/+$/, '');
}

/**
 * GET /api/whatsapp/agent-summary
 * Returns live WhatsApp Agent connection, automated message abilities, share/embed links,
 * and real conversation/delivery/read metrics modeled for the WhatsApp Agent panel.
 */
export async function GET(request: NextRequest) {
  const callerOrRes = await requireBusinessUser(request);
  if (callerOrRes instanceof NextResponse) return callerOrRes;
  const { tenantId } = callerOrRes;

  try {
    const [config, tenantRow, activeAgent, contactsEngaged, messagesSent, messagesDelivered, messagesRead] =
      await Promise.all([
        resolveWhatsAppConfig(tenantId),
        db.tenant
          .findUnique({
            where: { id: tenantId },
            select: {
              name: true,
              slug: true,
              publicSlug: true,
              country: true,
              address: true,
              phone: true,
              whatsappPhone: true,
              settingsJson: true,
            },
          })
          .catch(() => null),
        db.formAgent
          .findFirst({
            where: { tenantId, status: 'active' },
            orderBy: { createdAt: 'asc' },
            select: { id: true, slug: true, name: true },
          })
          .catch(() => null),
        db.conversation
          .count({
            where: { tenantId, channel: 'whatsapp' },
          })
          .catch(() => 0),
        db.inboxMessage
          .count({
            where: { tenantId, channel: 'whatsapp', direction: 'outbound' },
          })
          .catch(() => 0),
        db.inboxMessage
          .count({
            where: {
              tenantId,
              channel: 'whatsapp',
              direction: 'outbound',
              status: { in: ['delivered', 'read'] },
            },
          })
          .catch(() => 0),
        db.inboxMessage
          .count({
            where: {
              tenantId,
              channel: 'whatsapp',
              direction: 'outbound',
              status: 'read',
            },
          })
          .catch(() => 0),
      ]);

    let settings: Record<string, any> = {};
    try {
      settings = tenantRow?.settingsJson ? (JSON.parse(tenantRow.settingsJson) as Record<string, any>) : {};
    } catch {
      settings = {};
    }

    const waAuto = settings?.omnichannelAutoReply?.whatsapp;
    const automatedMessageEnabled =
      typeof waAuto?.enabled === 'boolean'
        ? waAuto.enabled
        : typeof settings?.autoReplyOffline?.enabled === 'boolean'
          ? settings.autoReplyOffline.enabled
          : true;
    const mode: 'ai' | 'scripted' = waAuto?.mode === 'scripted' ? 'scripted' : 'ai';
    const scriptedMessage =
      typeof waAuto?.scriptedMessage === 'string' && waAuto.scriptedMessage.trim()
        ? waAuto.scriptedMessage
        : `Hi! Thanks for contacting ${tenantRow?.name || 'us'}. How can we help you today?`;
    const respectBusinessHours = Boolean(waAuto?.respectBusinessHours);

    const connected = Boolean(
      config.accessToken && config.phoneNumberId && config.source === 'tenant-own',
    );
    const pendingActivation = Boolean(!connected && config.pendingProvider);

    const metaHealth =
      (connected || (pendingActivation && config.pendingProvider?.accessToken && config.pendingProvider?.phoneNumberId))
        ? await fetchLiveMetaHealth({
            phoneNumberId: connected ? config.phoneNumberId : config.pendingProvider?.phoneNumberId,
            wabaId: connected ? config.wabaId : config.pendingProvider?.wabaId,
            accessToken: connected ? config.accessToken : config.pendingProvider?.accessToken,
          })
        : null;

    const livePhoneStatus =
      metaHealth?.phoneStatus ||
      (connected ? 'CONNECTED' : config.pendingProvider?.phoneStatus || null);
    const liveCodeVerificationStatus =
      metaHealth?.codeVerificationStatus ||
      (pendingActivation ? config.pendingProvider?.codeVerificationStatus || null : null);
    const needsOtpVerification = Boolean(
      (pendingActivation || (connected && metaHealth && !metaHealth.otpVerified)) &&
        (connected ? config.phoneNumberId : config.pendingProvider?.phoneNumberId) &&
        (connected ? config.accessToken : config.pendingProvider?.accessToken) &&
        String(liveCodeVerificationStatus || '').toUpperCase() !== 'VERIFIED' &&
        String(livePhoneStatus || '').toUpperCase() !== 'CONNECTED',
    );

    const rawPhone =
      (connected ? config.displayPhoneNumber : null) ||
      (pendingActivation ? config.pendingProvider?.displayPhoneNumber : null) ||
      tenantRow?.whatsappPhone ||
      (typeof settings?.whatsappNumber === 'string' ? settings.whatsappNumber : null) ||
      '';

    const countryCode = resolveCountryCode({
      country: (typeof settings?.country === 'string' ? settings.country : null) || tenantRow?.country,
      address: (typeof settings?.activeGbpAddress === 'string' ? settings.activeGbpAddress : null) || tenantRow?.address,
      phone: rawPhone || tenantRow?.phone,
    });

    const normalizedDigits = rawPhone ? normalizeWhatsAppDigits(rawPhone, countryCode) : '';
    const waMeUrl = normalizedDigits ? `https://wa.me/${normalizedDigits}` : null;
    const qrCodeDataUrl = waMeUrl
      ? await QRCode.toDataURL(waMeUrl, { margin: 2, width: 280 }).catch(() => null)
      : null;

    const denominator = messagesDelivered > 0 ? messagesDelivered : messagesSent;
    const messageReadRate =
      denominator > 0 ? Math.min(100, Math.round((messagesRead / denominator) * 100)) : 0;

    const origin = resolvePublicOrigin(request);
    const slugOrId = activeAgent?.slug || activeAgent?.id || tenantRow?.publicSlug || tenantRow?.slug || tenantId;
    const embedScript = `<script src="${origin}/api/public/agents/${slugOrId}/embed.js" async></script>`;
    const embedIframe = `<iframe src="${origin}/agent/${slugOrId}?embed=1" title="${tenantRow?.name || 'WhatsApp Agent'}" style="position:fixed;bottom:16px;right:16px;width:84px;height:84px;border:none;background:transparent;z-index:999999;" loading="lazy"></iframe>`;
    const hostedChatUrl = `${origin}/agent/${slugOrId}`;

    return NextResponse.json(
      {
        connected,
        pendingActivation,
        paused: !automatedMessageEnabled,
        displayPhoneNumber:
          config.displayPhoneNumber ||
          config.pendingProvider?.displayPhoneNumber ||
          (rawPhone || null),
        verifiedName: config.verifiedName || config.pendingProvider?.verifiedName || tenantRow?.name || null,
        coexistenceMode: Boolean(config.coexistenceMode || config.pendingProvider?.coexistenceMode),
        messagingLimitTier: config.messagingLimitTier || null,
        metaHealth,
        phoneStatus: livePhoneStatus,
        codeVerificationStatus: liveCodeVerificationStatus,
        needsOtpVerification,
        waMeUrl,
        qrCodeDataUrl,
        abilities: {
          automatedMessageEnabled,
          mode,
          scriptedMessage,
          respectBusinessHours,
        },
        agent: {
          id: activeAgent?.id || null,
          slug: slugOrId,
          name: activeAgent?.name || `${tenantRow?.name || 'Business'} AI Agent`,
          embedScript,
          embedIframe,
          hostedChatUrl,
        },
        summary: {
          contactsEngaged,
          messagesSent,
          messagesDelivered,
          messagesRead,
          messageReadRate,
        },
      },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (err) {
    console.error('[whatsapp/agent-summary GET]', err);
    return NextResponse.json({ error: 'Failed to load WhatsApp agent summary' }, { status: 500 });
  }
}

/**
 * PATCH /api/whatsapp/agent-summary
 * Updates WhatsApp Agent Pause/Resume and Automated Message settings.
 */
export async function PATCH(request: NextRequest) {
  const callerOrRes = await requireBusinessUser(request);
  if (callerOrRes instanceof NextResponse) return callerOrRes;
  const { tenantId } = callerOrRes;

  try {
    const body = (await request.json().catch(() => ({}))) as {
      paused?: boolean;
      automatedMessageEnabled?: boolean;
      mode?: 'ai' | 'scripted';
      scriptedMessage?: string;
      respectBusinessHours?: boolean;
    };

    const tenant = await db.tenant.findUnique({
      where: { id: tenantId },
      select: { settingsJson: true },
    });

    let settings: Record<string, any> = {};
    try {
      settings = tenant?.settingsJson ? (JSON.parse(tenant.settingsJson) as Record<string, any>) : {};
    } catch {
      settings = {};
    }

    const currentWa = settings?.omnichannelAutoReply?.whatsapp || {};
    const nextEnabled =
      typeof body.automatedMessageEnabled === 'boolean'
        ? body.automatedMessageEnabled
        : typeof body.paused === 'boolean'
          ? !body.paused
          : typeof currentWa.enabled === 'boolean'
            ? currentWa.enabled
            : true;

    const nextWa = {
      ...currentWa,
      enabled: nextEnabled,
      ...(body.mode === 'ai' || body.mode === 'scripted' ? { mode: body.mode } : {}),
      ...(typeof body.scriptedMessage === 'string' ? { scriptedMessage: body.scriptedMessage } : {}),
      ...(typeof body.respectBusinessHours === 'boolean'
        ? { respectBusinessHours: body.respectBusinessHours }
        : {}),
    };

    settings.omnichannelAutoReply = {
      ...(settings.omnichannelAutoReply || {}),
      whatsapp: nextWa,
    };
    settings.autoReplyOffline = {
      ...(settings.autoReplyOffline || {}),
      enabled: nextEnabled,
    };

    await db.tenant.update({
      where: { id: tenantId },
      data: { settingsJson: JSON.stringify(settings) },
    });

    return NextResponse.json({
      success: true,
      paused: !nextEnabled,
      abilities: {
        automatedMessageEnabled: nextEnabled,
        mode: nextWa.mode === 'scripted' ? 'scripted' : 'ai',
        scriptedMessage: typeof nextWa.scriptedMessage === 'string' ? nextWa.scriptedMessage : '',
        respectBusinessHours: Boolean(nextWa.respectBusinessHours),
      },
    });
  } catch (err) {
    console.error('[whatsapp/agent-summary PATCH]', err);
    return NextResponse.json({ error: 'Failed to update WhatsApp agent settings' }, { status: 500 });
  }
}

/**
 * POST /api/whatsapp/agent-summary
 * Re-registers Cloud API phone number and re-subscribes WABA webhooks,
 * returning live Meta health diagnostics.
 */
export async function POST(request: NextRequest) {
  const callerOrRes = await requireBusinessUser(request);
  if (callerOrRes instanceof NextResponse) return callerOrRes;
  const { tenantId } = callerOrRes;

  try {
    const body = (await request.json().catch(() => ({}))) as { action?: string };
    if (body.action !== 'verify_register') {
      return NextResponse.json({ error: 'Unsupported action' }, { status: 400 });
    }

    const config = await resolveWhatsAppConfig(tenantId);
    if (!config.accessToken || !config.phoneNumberId || config.source !== 'tenant-own') {
      return NextResponse.json({ error: 'No connected WhatsApp Business number found.' }, { status: 404 });
    }

    const [regRes, subRes] = await Promise.all([
      !config.coexistenceMode
        ? fetch(`${META_GRAPH_API}/${encodeURIComponent(config.phoneNumberId)}/register`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${config.accessToken}`,
            },
            body: JSON.stringify({ messaging_product: 'whatsapp', pin: '000000' }),
            signal: AbortSignal.timeout(5000),
          })
            .then(async (r) => ({ ok: r.ok, body: await r.json().catch(() => ({})) }))
            .catch((e) => ({ ok: false, body: { error: { message: String(e) } } }))
        : Promise.resolve({ ok: true, body: { skipped: 'coexistence' } }),
      config.wabaId
        ? subscribeWabaToAppWebhooks({
            wabaId: config.wabaId,
            accessToken: config.accessToken,
            apiBase: META_GRAPH_API,
          })
        : Promise.resolve({ subscribed: false, error: 'Missing WABA ID' }),
    ]);

    const metaHealth = await fetchLiveMetaHealth({
      phoneNumberId: config.phoneNumberId,
      wabaId: config.wabaId,
      accessToken: config.accessToken,
    });

    const latestFailedOutbound = await db.inboxMessage
      .findFirst({
        where: { tenantId, channel: 'whatsapp', direction: 'outbound', status: 'failed' },
        orderBy: { createdAt: 'desc' },
        select: { metadataJson: true },
      })
      .catch(() => null);
    let routingBlocked131070 = false;
    if (latestFailedOutbound?.metadataJson) {
      try {
        const parsedMeta =
          typeof latestFailedOutbound.metadataJson === 'string'
            ? JSON.parse(latestFailedOutbound.metadataJson)
            : latestFailedOutbound.metadataJson;
        const deliveryError = String((parsedMeta as Record<string, unknown>)?.deliveryError || '');
        routingBlocked131070 = deliveryError.includes('131070') || /thread owner/i.test(deliveryError);
      } catch {}
    }

    return NextResponse.json({
      success: true,
      registered: regRes.ok,
      webhookSubscribed: subRes.subscribed,
      webhookError: subRes.error,
      routingBlocked131070,
      metaHealth,
    });
  } catch (err) {
    console.error('[whatsapp/agent-summary POST]', err);
    return NextResponse.json({ error: 'Failed to verify WhatsApp connection with Meta' }, { status: 500 });
  }
}
