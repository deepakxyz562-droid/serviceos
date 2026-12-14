import { NextRequest, NextResponse } from 'next/server';
import QRCode from 'qrcode';
import { db } from '@/lib/db';
import { getAuthUser } from '@/lib/auth';
import { resolveWhatsAppConfig } from '@/lib/whatsapp-config';
import { normalizeWhatsAppDigits, resolveCountryCode } from '@/lib/bgos-business-sanitizers';

export const dynamic = 'force-dynamic';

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
            select: { id: true, slug: true, name: true, description: true },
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
