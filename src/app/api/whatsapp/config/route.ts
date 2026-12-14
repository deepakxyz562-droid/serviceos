import { NextRequest, NextResponse } from 'next/server';
import QRCode from 'qrcode';
import { getAuthUser } from '@/lib/auth';
import { verifyHandoffTicket } from '@/lib/bgos-mobile-auth';
import { resolveWhatsAppConfig, WHATSAPP_API_VERSION } from '@/lib/whatsapp-config';
import { normalizeWhatsAppDigits, resolveCountryCode } from '@/lib/bgos-business-sanitizers';
import { db } from '@/lib/db';
import {
  fetchMetaAccountActivationSnapshot,
  isAllowedWhatsappOrigin,
  resolveWhatsappRedirectUri,
  validateWhatsappRedirectUri,
} from '@/lib/whatsapp/activation';
import { subscribeWabaToAppWebhooks } from '@/lib/whatsapp/webhook-routing';
import { syncFormAgentsWhatsAppChannel, syncTenantWhatsAppIdentity } from '@/lib/whatsapp/identity-sync';

function maskString(value: string): string {
  if (!value || value.length <= 4) return value ? '****' : '';
  return '****' + value.slice(-4);
}

type CallerAuth =
  | { ok: true; userId: string; tenantId: string }
  | { ok: false; status: 401 | 403; error: string };

async function resolveWhatsAppConfigCaller(request: NextRequest): Promise<CallerAuth> {
  const authUser = await getAuthUser(request).catch(() => null);
  if (authUser?.id) {
    if (authUser.role === 'customer') {
      return { ok: false, status: 403, error: 'Business account required' };
    }
    if (!authUser.tenantId) {
      return { ok: false, status: 401, error: 'Unauthorized' };
    }
    return { ok: true, userId: authUser.id, tenantId: authUser.tenantId };
  }

  try {
    const ticket = new URL(request.url).searchParams.get('ticket');
    if (ticket) {
      const verified = verifyHandoffTicket(ticket);
      if (verified?.userId && verified?.tenantId) {
        if (verified.role === 'customer') {
          return { ok: false, status: 403, error: 'Business account required' };
        }
        return { ok: true, userId: verified.userId, tenantId: verified.tenantId };
      }
    }
  } catch {
    // Ignore malformed request URL
  }

  return { ok: false, status: 401, error: 'Unauthorized' };
}

/**
 * GET - Return current WhatsApp configuration status, live metadata & QR standee URL
 * Resolves from DB: tenant's own → platform (SuperAdmin) → .env fallback
 */
export async function GET(request: NextRequest) {
  try {
    const caller = await resolveWhatsAppConfigCaller(request);
    if (!caller.ok) {
      return NextResponse.json({ error: caller.error }, { status: caller.status });
    }
    const tenantId = caller.tenantId;

    let config = await resolveWhatsAppConfig(tenantId);
    let searchParams: URLSearchParams | null = null;
    try {
      searchParams = new URL(request.url).searchParams;
    } catch {}
    const shouldRefreshPending = searchParams?.get('refresh') === '1';
    const isLite = searchParams?.get('lite') === '1';

    if (
      shouldRefreshPending &&
      config.pendingProvider?.accessToken &&
      (config.pendingProvider.wabaId || config.pendingProvider.phoneNumberId)
    ) {
      const pendingProv = config.pendingProvider;
      const snapshot = await fetchMetaAccountActivationSnapshot({
        wabaId: pendingProv.wabaId,
        phoneNumberId: pendingProv.phoneNumberId,
        accessToken: pendingProv.accessToken!,
        mode: pendingProv.coexistenceMode ? 'coexistence' : 'cloud_api',
      });
      if (snapshot.activationStatus === 'active' && snapshot.phoneNumberId) {
        let prevCfg: Record<string, any> = {};
        try {
          prevCfg = JSON.parse(pendingProv.configJson || '{}') as Record<string, any>;
        } catch {}
        const updatedJson = JSON.stringify({
          ...prevCfg,
          phoneNumberId: snapshot.phoneNumberId || prevCfg.phoneNumberId || '',
          wabaId: snapshot.wabaId || prevCfg.wabaId || '',
          displayPhoneNumber: snapshot.displayPhoneNumber || prevCfg.displayPhoneNumber || '',
          verifiedName: snapshot.verifiedName || prevCfg.verifiedName || '',
          nameStatus: snapshot.nameStatus || prevCfg.nameStatus || '',
          messagingLimitTier: snapshot.messagingLimitTier || prevCfg.messagingLimitTier || '',
          qualityRating: snapshot.qualityRating || prevCfg.qualityRating || '',
          phoneStatus: snapshot.phoneStatus || 'CONNECTED',
          codeVerificationStatus: snapshot.codeVerificationStatus || 'VERIFIED',
          accountReviewStatus: snapshot.accountReviewStatus || 'APPROVED',
          activationStatus: 'active',
        });
        await db.communicationProvider
          .update({
            where: { id: pendingProv.id },
            data: { status: 'active', sendingEnabled: true, configJson: updatedJson },
          })
          .catch(() => {});
        await db.tenant
          .update({
            where: { id: tenantId },
            data: {
              whatsappConfigJson: updatedJson,
              ...(snapshot.displayPhoneNumber ? { whatsappPhone: snapshot.displayPhoneNumber } : {}),
            },
          })
          .catch(() => {});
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
        if (snapshot.displayPhoneNumber) {
          await syncTenantWhatsAppIdentity({
            tenantId,
            phone: snapshot.displayPhoneNumber,
            syncChatbot: true,
            syncGoogleBusiness: true,
          }).catch(() => {});
        }
        config = await resolveWhatsAppConfig(tenantId);
      }
    }

    const configured = Boolean(
      config.accessToken &&
      config.phoneNumberId &&
      config.source === 'tenant-own',
    );
    const pendingActivation = Boolean(!configured && config.pendingProvider);
    let googleMapsWhatsappUrl: string | null = null;
    let googleMapsWhatsappSynced = false;
    let googleMapsWhatsappWarnings: string[] = [];
    let chatLinkOnlyPhone: string | null = null;
    let webhookSubscribed: boolean | null = null;
    let webhookError: string | null = null;
    let lastOutboundError: string | null = null;
    let resolvedCountry = 'US';
    if (tenantId) {
      const [tenantRow, ownWaMetaRow, failedWaMsg] = await Promise.all([
        db.tenant
          .findUnique({
            where: { id: tenantId },
            select: { settingsJson: true, country: true, address: true, phone: true, whatsappPhone: true },
          })
          .catch(() => null),
        db.communicationProvider
          .findFirst({
            where: { tenantId, type: 'whatsapp', isPlatform: false },
            orderBy: { updatedAt: 'desc' },
            select: { id: true, configJson: true },
          })
          .catch(() => null),
        isLite
          ? Promise.resolve(null)
          : db.inboxMessage
              .findFirst({
                where: { tenantId, channel: 'whatsapp', direction: 'outbound', status: 'failed' },
                orderBy: { createdAt: 'desc' },
                select: { metadataJson: true, createdAt: true },
              })
              .catch(() => null),
      ]);
      if (ownWaMetaRow?.configJson) {
        try {
          const ownCfg = JSON.parse(ownWaMetaRow.configJson) as Record<string, any>;
          if (typeof ownCfg.webhookSubscribed === 'boolean') {
            webhookSubscribed = ownCfg.webhookSubscribed;
          }
          if (typeof ownCfg.webhookError === 'string' && ownCfg.webhookError) {
            webhookError = ownCfg.webhookError;
          }
          if (shouldRefreshPending && webhookSubscribed !== true && ownCfg.wabaId && ownCfg.accessToken) {
            const subRes = await subscribeWabaToAppWebhooks({
              wabaId: ownCfg.wabaId,
              accessToken: ownCfg.accessToken,
            });
            webhookSubscribed = subRes.subscribed;
            webhookError = subRes.error;
            await db.communicationProvider
              .update({
                where: { id: ownWaMetaRow.id },
                data: {
                  configJson: JSON.stringify({
                    ...ownCfg,
                    webhookSubscribed: subRes.subscribed,
                    ...(subRes.error ? { webhookError: subRes.error } : { webhookError: null }),
                  }),
                },
              })
              .catch(() => {});
          }
        } catch {}
      }
      if (failedWaMsg?.metadataJson) {
        try {
          const metaObj =
            typeof failedWaMsg.metadataJson === 'string'
              ? (JSON.parse(failedWaMsg.metadataJson) as Record<string, any>)
              : (failedWaMsg.metadataJson as Record<string, any>);
          if (typeof metaObj?.deliveryError === 'string' && metaObj.deliveryError.trim()) {
            lastOutboundError = metaObj.deliveryError.trim();
          }
        } catch {}
      }
      if (tenantRow) {
        let s: Record<string, any> = {};
        if (tenantRow.settingsJson) {
          try {
            s = JSON.parse(tenantRow.settingsJson) as Record<string, any>;
            googleMapsWhatsappUrl = s?.googlePlaceActions?.whatsappUri || s?.whatsappChatLink || null;
            googleMapsWhatsappSynced = Boolean(s?.googlePlaceActions?.whatsappSyncedToGoogle);
            if (Array.isArray(s?.googlePlaceActions?.whatsappWarnings)) {
              googleMapsWhatsappWarnings = s.googlePlaceActions.whatsappWarnings.filter(
                (w: unknown) => typeof w === 'string',
              );
            }
          } catch {}
        }
        const savedPhone =
          (typeof tenantRow.whatsappPhone === 'string' && tenantRow.whatsappPhone.trim()) ||
          (typeof s?.whatsappNumber === 'string' && s.whatsappNumber.trim()) ||
          null;
        if (!configured && savedPhone) {
          chatLinkOnlyPhone = savedPhone;
        }
        resolvedCountry = resolveCountryCode({
          country: (typeof s?.country === 'string' ? s.country : null) || tenantRow.country,
          address: (typeof s?.activeGbpAddress === 'string' ? s.activeGbpAddress : null) || tenantRow.address,
          phone: config.displayPhoneNumber || savedPhone || tenantRow.phone,
        });
      }
    }

    const phoneDigits = configured
      ? normalizeWhatsAppDigits(config.displayPhoneNumber, resolvedCountry) || ''
      : '';
    const waMeUrl = phoneDigits && !isLite ? `https://wa.me/${phoneDigits}` : null;
    const qrCodeDataUrl =
      waMeUrl && !isLite
        ? await QRCode.toDataURL(waMeUrl, { margin: 2, width: 320 }).catch(() => null)
        : null;

    const embeddedConfigId = (
      process.env.NEXT_PUBLIC_WHATSAPP_EMBEDDED_CONFIG_ID ||
      process.env.WHATSAPP_EMBEDDED_CONFIG_ID ||
      ''
    ).trim();
    const metaAppId = (
      process.env.NEXT_PUBLIC_META_APP_ID ||
      process.env.META_APP_ID ||
      process.env.FACEBOOK_APP_ID ||
      ''
    ).trim();

    const forwardedProto = request.headers.get('x-forwarded-proto')?.split(',')[0]?.trim();
    const forwardedHost = request.headers.get('x-forwarded-host')?.split(',')[0]?.trim();
    const hostHeader = forwardedHost || request.headers.get('host')?.split(',')[0]?.trim();
    const derivedOrigin = hostHeader
      ? `${forwardedProto || (hostHeader.startsWith('localhost') || hostHeader.startsWith('127.0.0.1') ? 'http' : 'https')}://${hostHeader}`
      : (() => {
          try {
            return new URL(request.url).origin;
          } catch {
            return 'https://bgos.site';
          }
        })();
    const canonicalOrigin = isAllowedWhatsappOrigin(derivedOrigin)
      ? derivedOrigin
      : 'https://bgos.site';
    const isLocalOrigin =
      canonicalOrigin.startsWith('http://localhost') ||
      canonicalOrigin.startsWith('https://localhost') ||
      canonicalOrigin.startsWith('http://127.0.0.1') ||
      canonicalOrigin.startsWith('https://127.0.0.1');

    const credProviders = ['whatsapp', 'facebook'] as const;
    let configuredRedirectUri: string | null = process.env.WHATSAPP_OAUTH_REDIRECT_URI
      ? validateWhatsappRedirectUri(process.env.WHATSAPP_OAUTH_REDIRECT_URI)
      : null;

    if (!configuredRedirectUri) {
      try {
        const icModel = (db as any).integrationCredential;
        if (typeof icModel?.findMany === 'function') {
          const rows = await icModel.findMany({
            where: { provider: { in: [...credProviders] }, status: 'active' },
            select: { provider: true, redirectUri: true },
          });
          if (Array.isArray(rows)) {
            for (const prov of credProviders) {
              const match = rows.find((r: any) => r?.provider === prov && r?.redirectUri);
              const valid = match?.redirectUri
                ? validateWhatsappRedirectUri(match.redirectUri)
                : null;
              if (valid) {
                configuredRedirectUri = valid;
                break;
              }
            }
          }
        } else if (typeof icModel?.findFirst === 'function') {
          const metaCred = await icModel.findFirst({
            where: { provider: { in: [...credProviders] }, status: 'active' },
            select: { redirectUri: true },
          });
          configuredRedirectUri = metaCred?.redirectUri
            ? validateWhatsappRedirectUri(metaCred.redirectUri)
            : null;
        }
      } catch {
        // Fall back cleanly below
      }
    }

    const envAppOriginRaw = process.env.NEXT_PUBLIC_APP_URL || process.env.APP_URL || 'https://fieseros.com';
    const envAppOrigin = isAllowedWhatsappOrigin(envAppOriginRaw)
      ? new URL(envAppOriginRaw).origin
      : 'https://fieseros.com';
    const redirectOrigin = !isLocalOrigin ? envAppOrigin : canonicalOrigin;
    const oauthRedirectUri =
      configuredRedirectUri || resolveWhatsappRedirectUri(redirectOrigin);

    return NextResponse.json({
      isConfigured: configured,
      mode: configured ? 'live' : pendingActivation ? 'pending_activation' : 'not_connected',
      activationStatus: configured ? 'active' : pendingActivation ? 'pending' : 'none',
      pendingActivation,
      needsTokenFinalization: Boolean(pendingActivation && !config.pendingProvider?.accessToken),
      platformGatewayAvailable: config.source === 'platform' || config.source === 'env',
      phoneNumberId: configured
        ? maskString(config.phoneNumberId)
        : pendingActivation && config.pendingProvider?.phoneNumberId
          ? maskString(config.pendingProvider.phoneNumberId)
          : '',
      source: pendingActivation ? 'tenant-own' : config.source || 'none',
      displayPhoneNumber: configured
        ? config.displayPhoneNumber || null
        : pendingActivation
          ? config.pendingProvider?.displayPhoneNumber || null
          : null,
      verifiedName: configured
        ? config.verifiedName || null
        : pendingActivation
          ? config.pendingProvider?.verifiedName || null
          : null,
      nameStatus: configured ? config.nameStatus || null : null,
      messagingLimitTier: configured ? config.messagingLimitTier || null : null,
      qualityRating: configured ? config.qualityRating || null : null,
      phoneStatus: pendingActivation ? config.pendingProvider?.phoneStatus || null : configured ? 'CONNECTED' : null,
      codeVerificationStatus: pendingActivation
        ? config.pendingProvider?.codeVerificationStatus || null
        : null,
      needsOtpVerification: Boolean(
        pendingActivation &&
          config.pendingProvider?.accessToken &&
          config.pendingProvider?.phoneNumberId &&
          String(config.pendingProvider?.codeVerificationStatus || '').toUpperCase() !== 'VERIFIED',
      ),
      accountReviewStatus: pendingActivation ? config.pendingProvider?.accountReviewStatus || null : null,
      coexistenceMode: configured
        ? Boolean(config.coexistenceMode)
        : pendingActivation
          ? Boolean(config.pendingProvider?.coexistenceMode)
          : false,
      waMeUrl,
      qrCodeDataUrl,
      googleMapsWhatsappUrl,
      googleMapsWhatsappSynced,
      googleMapsWhatsappWarnings,
      chatLinkOnlyPhone,
      webhookSubscribed,
      webhookError,
      lastOutboundError,
      embeddedConfigId: embeddedConfigId || null,
      metaAppId: metaAppId || null,
      oauthRedirectUri,
      webhookUrl: `${process.env.NEXT_PUBLIC_APP_URL || 'https://fieseros.com'}/api/whatsapp/callback`,
      apiVersion: WHATSAPP_API_VERSION,
      verifyTokenSet: !!config.verifyToken && config.verifyToken !== 'fieseros_verify_token',
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Failed to read WhatsApp config';
    console.error('WhatsApp config GET error:', message);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

/**
 * PUT - Validate WhatsApp configuration against Meta Graph API
 * Actual config saving is done via /api/whatsapp/manual-config or /api/whatsapp/embedded-signup.
 */
export async function PUT(request: NextRequest) {
  try {
    const caller = await resolveWhatsAppConfigCaller(request);
    if (!caller.ok) {
      return NextResponse.json({ error: caller.error }, { status: caller.status });
    }

    const body = await request.json();
    const { accessToken, phoneNumberId } = body;

    if (!accessToken || !phoneNumberId) {
      return NextResponse.json({ error: 'Access token and phone number ID are required' }, { status: 400 });
    }

    let validated = false;
    let validationError: string | undefined;
    let verifiedName: string | undefined;
    let displayPhoneNumber: string | undefined;

    try {
      const testUrl = `https://graph.facebook.com/${WHATSAPP_API_VERSION}/${phoneNumberId}?fields=id,verified_name,display_phone_number,quality_rating`;
      const response = await fetch(testUrl, {
        method: 'GET',
        headers: { Authorization: `Bearer ${accessToken}` },
      });

      if (response.ok) {
        const phoneMeta = await response.json().catch(() => ({}));
        validated = true;
        verifiedName = phoneMeta.verified_name;
        displayPhoneNumber = phoneMeta.display_phone_number;
      } else {
        const errorData = await response.json().catch(() => ({}));
        validationError = errorData?.error?.message || `API returned status ${response.status}`;
      }
    } catch (err) {
      validationError = err instanceof Error ? err.message : 'Network error during validation';
    }

    return NextResponse.json({
      success: validated,
      validated,
      verifiedName,
      displayPhoneNumber,
      error: validated ? undefined : validationError,
      message: validated
        ? 'WhatsApp configuration validated. Save it via Connect or Manual Setup.'
        : validationError || 'Validation failed. Please check your credentials.',
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Failed to validate WhatsApp config';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

/**
 * DELETE - Clear stuck pending (or all tenant-owned when ?scope=all) WhatsApp provider config
 */
export async function DELETE(request: NextRequest) {
  const caller = await resolveWhatsAppConfigCaller(request);
  if (!caller.ok) {
    return NextResponse.json({ error: caller.error }, { status: caller.status });
  }

  let scope: 'pending' | 'all' = 'pending';
  try {
    const rawScope = new URL(request.url).searchParams.get('scope');
    if (rawScope === 'all') scope = 'all';
  } catch {}

  const where = {
    tenantId: caller.tenantId,
    type: 'whatsapp',
    isPlatform: false,
    ...(scope === 'pending' ? { status: 'pending' } : {}),
  };

  let cleared = 0;
  try {
    if (typeof (db.communicationProvider as any).deleteMany === 'function') {
      const res = await (db.communicationProvider as any).deleteMany({ where });
      cleared = Number(res?.count ?? 0);
    } else if (typeof (db.communicationProvider as any).findFirst === 'function') {
      const existing = await db.communicationProvider.findFirst({ where, select: { id: true } });
      if (existing?.id && typeof (db.communicationProvider as any).delete === 'function') {
        await (db.communicationProvider as any).delete({ where: { id: existing.id } });
        cleared = 1;
      }
    }

    if (scope === 'all') {
      await db.tenant
        .update({
          where: { id: caller.tenantId },
          data: { whatsappConfigJson: null },
        })
        .catch(() => {});
      await syncFormAgentsWhatsAppChannel(caller.tenantId, null, false).catch(() => {});
    }
  } catch (err) {
    console.warn('[DELETE /api/whatsapp/config] cleanup warning:', err);
  }

  return NextResponse.json({
    success: true,
    scope,
    cleared,
    mode: cleared > 0 ? 'reset' : 'unchanged',
  });
}
