import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getAuthUser } from '@/lib/auth';
import { resolveWhatsAppConfig } from '@/lib/whatsapp-config';
import { fetchMetaAccountActivationSnapshot } from '@/lib/whatsapp/activation';
import { subscribeWabaToAppWebhooks } from '@/lib/whatsapp/webhook-routing';
import { syncTenantWhatsAppIdentity } from '@/lib/whatsapp/identity-sync';

export const dynamic = 'force-dynamic';

const META_GRAPH_API = 'https://graph.facebook.com/v22.0';

type VerifyAction = 'request_code' | 'verify_code';

/**
 * POST /api/whatsapp/verify-phone
 * Executes real Meta Cloud API SMS/Voice OTP verification (`request_code` ->
 * `verify_code` -> `register` -> `subscribed_apps`) for a tenant's onboarded
 * WhatsApp Business phone number so unverified numbers can complete OTP inside BGOS.
 */
export async function POST(request: NextRequest) {
  const user = await getAuthUser(request).catch(() => null);
  if (!user || !user.tenantId) {
    return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
  }
  if (user.role === 'customer') {
    return NextResponse.json({ error: 'Business account required' }, { status: 403 });
  }
  const tenantId = user.tenantId;

  try {
    const body = (await request.json().catch(() => ({}))) as {
      action?: VerifyAction;
      method?: 'SMS' | 'VOICE';
      language?: string;
      code?: string;
      pin?: string;
    };

    const action = body.action;
    if (action !== 'request_code' && action !== 'verify_code') {
      return NextResponse.json({ error: 'Invalid verification action' }, { status: 400 });
    }

    const providerRow = await db.communicationProvider.findFirst({
      where: { tenantId, type: 'whatsapp', isPlatform: false },
      orderBy: { updatedAt: 'desc' },
    });
    const config = await resolveWhatsAppConfig(tenantId);

    let prevCfg: Record<string, any> = {};
    if (providerRow?.configJson) {
      try {
        prevCfg = JSON.parse(providerRow.configJson) as Record<string, any>;
      } catch {}
    }

    const accessToken = (
      (typeof prevCfg.accessToken === 'string' && prevCfg.accessToken.trim()) ||
      config.pendingProvider?.accessToken ||
      config.accessToken ||
      ''
    ).trim();
    const phoneNumberId = (
      (typeof prevCfg.phoneNumberId === 'string' && prevCfg.phoneNumberId.trim()) ||
      config.pendingProvider?.phoneNumberId ||
      config.phoneNumberId ||
      ''
    ).trim();
    const wabaId = (
      (typeof prevCfg.wabaId === 'string' && prevCfg.wabaId.trim()) ||
      config.pendingProvider?.wabaId ||
      config.wabaId ||
      ''
    ).trim();

    if (!accessToken || !phoneNumberId) {
      return NextResponse.json(
        { error: 'Connect a WhatsApp Business number with Meta first before requesting OTP.' },
        { status: 400 },
      );
    }

    if (action === 'request_code') {
      const codeMethod = body.method === 'VOICE' ? 'VOICE' : 'SMS';
      const language =
        typeof body.language === 'string' && /^[a-z]{2}(_[A-Z]{2})?$/.test(body.language.trim())
          ? body.language.trim()
          : 'en_US';

      const reqRes = await fetch(
        `${META_GRAPH_API}/${encodeURIComponent(phoneNumberId)}/request_code`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${accessToken}`,
          },
          body: JSON.stringify({ code_method: codeMethod, language }),
          signal: AbortSignal.timeout(8000),
        },
      );
      const reqJson = (await reqRes.json().catch(() => ({}))) as {
        success?: boolean;
        error?: { message?: string; error_user_msg?: string };
      };
      if (!reqRes.ok || reqJson.success === false) {
        return NextResponse.json(
          {
            error:
              reqJson.error?.error_user_msg ||
              reqJson.error?.message ||
              `Meta could not send ${codeMethod} OTP (HTTP ${reqRes.status}).`,
          },
          { status: 400 },
        );
      }

      return NextResponse.json({
        success: true,
        otpSent: true,
        method: codeMethod,
      });
    }

    const cleanCode = String(body.code || '').replace(/\D/g, '').trim();
    if (cleanCode.length < 4 || cleanCode.length > 8) {
      return NextResponse.json(
        { error: 'Enter the 6-digit verification code from WhatsApp / SMS.' },
        { status: 400 },
      );
    }

    const verifyRes = await fetch(
      `${META_GRAPH_API}/${encodeURIComponent(phoneNumberId)}/verify_code`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({ code: cleanCode }),
        signal: AbortSignal.timeout(8000),
      },
    );
    const verifyJson = (await verifyRes.json().catch(() => ({}))) as {
      success?: boolean;
      error?: { message?: string; error_user_msg?: string };
    };
    if (!verifyRes.ok || verifyJson.success === false) {
      return NextResponse.json(
        {
          error:
            verifyJson.error?.error_user_msg ||
            verifyJson.error?.message ||
            'Invalid or expired verification code.',
        },
        { status: 400 },
      );
    }

    const pin =
      typeof body.pin === 'string' && /^\d{6}$/.test(body.pin.trim())
        ? body.pin.trim()
        : '000000';

    const [regRes, subRes] = await Promise.all([
      fetch(`${META_GRAPH_API}/${encodeURIComponent(phoneNumberId)}/register`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({ messaging_product: 'whatsapp', pin }),
        signal: AbortSignal.timeout(8000),
      })
        .then(async (r) => ({ ok: r.ok, body: await r.json().catch(() => ({})) }))
        .catch(() => ({ ok: false, body: {} })),
      wabaId
        ? subscribeWabaToAppWebhooks({ wabaId, accessToken, apiBase: META_GRAPH_API })
        : Promise.resolve({ subscribed: false, error: null as string | null }),
    ]);

    const snapshot = await fetchMetaAccountActivationSnapshot({
      wabaId: wabaId || null,
      phoneNumberId,
      accessToken,
      apiBase: META_GRAPH_API,
      mode: prevCfg.coexistenceMode ? 'coexistence' : 'cloud_api',
      registrationSucceeded: regRes.ok,
    });

    const activationStatus =
      regRes.ok || snapshot.activationStatus === 'active' ? 'active' : 'pending';
    const nextConfigJson = JSON.stringify({
      ...prevCfg,
      accessToken,
      phoneNumberId: snapshot.phoneNumberId || phoneNumberId,
      wabaId: snapshot.wabaId || wabaId,
      displayPhoneNumber: snapshot.displayPhoneNumber || prevCfg.displayPhoneNumber || '',
      verifiedName: snapshot.verifiedName || prevCfg.verifiedName || '',
      phoneStatus: snapshot.phoneStatus || (regRes.ok ? 'CONNECTED' : prevCfg.phoneStatus || 'PENDING'),
      codeVerificationStatus: 'VERIFIED',
      activationStatus,
      webhookSubscribed: subRes.subscribed,
      ...(subRes.error ? { webhookError: subRes.error } : { webhookError: null }),
      registrationSucceeded: regRes.ok,
      otpVerifiedAt: new Date().toISOString(),
    });

    if (providerRow) {
      await db.communicationProvider.update({
        where: { id: providerRow.id },
        data: {
          configJson: nextConfigJson,
          status: activationStatus === 'active' ? 'active' : 'pending',
          sendingEnabled: activationStatus === 'active',
        },
      });
    }

    const displayPhoneNumber = snapshot.displayPhoneNumber || prevCfg.displayPhoneNumber || '';
    await db.tenant
      .update({
        where: { id: tenantId },
        data: {
          whatsappConfigJson: nextConfigJson,
          ...(displayPhoneNumber ? { whatsappPhone: displayPhoneNumber } : {}),
        },
      })
      .catch(() => {});

    if (activationStatus === 'active') {
      const latestSub = await (db as any).subscription
        ?.findFirst?.({
          where: { tenantId },
          orderBy: { createdAt: 'desc' },
          select: { id: true, ownWhatsappConnected: true },
        })
        ?.catch?.(() => null);
      if (latestSub && !latestSub.ownWhatsappConnected) {
        await (db as any).subscription
          ?.update?.({
            where: { id: latestSub.id },
            data: { ownWhatsappConnected: true },
          })
          ?.catch?.(() => {});
      }

      void syncTenantWhatsAppIdentity({
        tenantId,
        phone: displayPhoneNumber || null,
        syncChatbot: true,
        syncGoogleBusiness: Boolean(displayPhoneNumber),
      }).catch(() => {});
    }

    return NextResponse.json({
      success: true,
      verified: true,
      registered: regRes.ok,
      webhookSubscribed: subRes.subscribed,
      activationStatus,
      displayPhoneNumber,
      verifiedName: snapshot.verifiedName || prevCfg.verifiedName || '',
    });
  } catch (err) {
    console.error('[whatsapp/verify-phone POST]', err);
    return NextResponse.json({ error: 'Failed to verify WhatsApp OTP code' }, { status: 500 });
  }
}
