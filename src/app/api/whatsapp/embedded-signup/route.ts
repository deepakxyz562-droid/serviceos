import { NextRequest, NextResponse } from 'next/server';
import { getAuthUser } from '@/lib/auth';
import { verifyHandoffTicket } from '@/lib/bgos-mobile-auth';
import { db } from '@/lib/db';
import { syncTenantWhatsAppIdentity } from '@/lib/whatsapp/identity-sync';
import { provisionStarterTemplatesForWaba } from '@/lib/whatsapp/template-sync';
import {
  fetchMetaAccountActivationSnapshot,
  fetchMetaWabaPhoneCandidates,
  decodeWhatsappOAuthState,
  validateWhatsappRedirectUri,
  type MetaActivationSnapshot,
  type MetaWabaPhoneCandidate,
} from '@/lib/whatsapp/activation';
import { encryptToken, decryptToken } from '@/lib/social/crypto';
import { subscribeWabaToAppWebhooks } from '@/lib/whatsapp/webhook-routing';
import {
  assertWhatsAppNumberNotClaimed,
  getClaimedWhatsAppPhoneIds,
} from '@/lib/whatsapp/ownership-lock';

/**
 * WhatsApp Embedded Signup — Code Exchange + WABA Registration + Coexistence
 * =========================================================================
 *
 * Supports both Standard Cloud API Onboarding and WhatsApp Business App Coexistence
 * (`featureType: 'whatsapp_business_app_onboarding'`), as well as Web session cookies
 * and BGOS Mobile short-lived handoff tickets.
 */

const META_GRAPH_API = 'https://graph.facebook.com/v22.0';

function metaTimeoutSignal(ms = 6000): AbortSignal | undefined {
  return typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
    ? AbortSignal.timeout(ms)
    : undefined;
}

/**
 * Trigger best-effort Meta Coexistence initial sync for recent chats and contacts.
 */
async function triggerCoexistenceInitialSync(
  phoneNumberId: string,
  accessToken: string,
): Promise<boolean> {
  const syncTypes = ['smb_app_state_sync', 'history'] as const;
  let anyRequested = false;

  await Promise.all(
    syncTypes.map(async (syncType) => {
      try {
        const res = await fetch(`${META_GRAPH_API}/${phoneNumberId}/smb_app_data`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${accessToken}`,
          },
          body: JSON.stringify({
            messaging_product: 'whatsapp',
            sync_type: syncType,
          }),
        });
        if (res.ok) {
          anyRequested = true;
        } else {
          const errText = await res.text().catch(() => '');
          console.warn(`[whatsapp/embedded-signup] ${syncType} sync notice:`, errText);
        }
      } catch (err) {
        console.warn(`[whatsapp/embedded-signup] ${syncType} sync failed:`, err);
      }
    }),
  );

  return anyRequested;
}

async function upsertTenantWhatsAppProvider(params: {
  tenantId: string;
  name: string;
  configJson: string;
  status: 'active' | 'pending';
  sendingEnabled: boolean;
}): Promise<void> {
  const existing = await db.communicationProvider.findFirst({
    where: { tenantId: params.tenantId, type: 'whatsapp', isPlatform: false },
    orderBy: { updatedAt: 'desc' },
  });

  if (existing) {
    await db.communicationProvider.update({
      where: { id: existing.id },
      data: {
        configJson: params.configJson,
        status: params.status,
        sendingEnabled: params.sendingEnabled,
        isPlatform: false,
      },
    });
    return;
  }

  await db.communicationProvider.create({
    data: {
      tenantId: params.tenantId,
      type: 'whatsapp',
      provider: 'meta_cloud_api',
      name: params.name,
      configJson: params.configJson,
      status: params.status,
      sendingEnabled: params.sendingEnabled,
      isPlatform: false,
    },
  });
}

function extractLast10Digits(raw?: string | null): string {
  const digits = (raw || '').replace(/\D/g, '');
  return digits.length > 10 ? digits.slice(-10) : digits;
}

interface SealedWaSelectionPayload {
  purpose: 'bgos-wa-select-v1';
  tenantId: string;
  accessToken: string;
  candidates: MetaWabaPhoneCandidate[];
  exp: number;
}

function sealWaSelectionToken(payload: Omit<SealedWaSelectionPayload, 'purpose' | 'exp'>): string {
  return encryptToken(
    JSON.stringify({
      ...payload,
      purpose: 'bgos-wa-select-v1',
      exp: Date.now() + 15 * 60 * 1000,
    }),
  );
}

function unsealWaSelectionToken(raw?: string | null): SealedWaSelectionPayload | null {
  if (!raw || typeof raw !== 'string') return null;
  try {
    const parsed = JSON.parse(decryptToken(raw)) as SealedWaSelectionPayload;
    if (
      parsed?.purpose !== 'bgos-wa-select-v1' ||
      !parsed.tenantId ||
      !parsed.accessToken ||
      !Array.isArray(parsed.candidates) ||
      !Number.isFinite(parsed.exp) ||
      parsed.exp <= Date.now()
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

async function finalizeActivatedWhatsAppConnection(params: {
  tenantId: string;
  userId: string;
  accessToken: string;
  wabaId: string | null;
  phoneNumberId: string | null;
  snapshot: MetaActivationSnapshot;
  isCoexistence: boolean;
  state?: string;
  sourceOverride?: string;
}) {
  const {
    tenantId,
    userId,
    accessToken,
    wabaId,
    phoneNumberId,
    snapshot,
    isCoexistence,
    state,
    sourceOverride,
  } = params;

  const lockCheck = await assertWhatsAppNumberNotClaimed({
    tenantId,
    phoneNumberId: snapshot.phoneNumberId || phoneNumberId,
    displayPhoneNumber: snapshot.displayPhoneNumber,
  });
  if (!lockCheck.ok) {
    return {
      success: false as const,
      status: lockCheck.status,
      error: lockCheck.error,
    };
  }

  let webhookSubscribed = false;
  let webhookError: string | null = null;
  let updatedSnapshot = snapshot;
  let coexistenceSyncRequested = false;
  let registrationSucceeded = false;
  let registerError: string | null = null;
  const currentPhoneStatus = String(updatedSnapshot.phoneStatus || '').toUpperCase();
  const shouldRegisterCloudPhone = Boolean(
    phoneNumberId &&
    !isCoexistence &&
    !['DISCONNECTED', 'DELETED', 'MIGRATED'].includes(currentPhoneStatus),
  );

  // Run WABA webhook subscription + Cloud API /register (or Coexistence sync) in parallel for fast activation.
  const [subRes, regOrSyncRes] = await Promise.all([
    wabaId
      ? subscribeWabaToAppWebhooks({
          wabaId,
          accessToken,
          apiBase: META_GRAPH_API,
        }).catch(() => ({ subscribed: false, error: 'Webhook subscription timeout' }))
      : Promise.resolve({ subscribed: false, error: null as string | null }),
    shouldRegisterCloudPhone && phoneNumberId
      ? fetch(`${META_GRAPH_API}/${phoneNumberId}/register`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${accessToken}`,
          },
          body: JSON.stringify({
            messaging_product: 'whatsapp',
            pin: '000000',
          }),
          signal: metaTimeoutSignal(),
        })
          .then(async (r) => {
            if (r.ok) return { type: 'register' as const, ok: true, error: null as string | null };
            const errJson = (await r.json().catch(() => ({}))) as { error?: { message?: string } };
            return {
              type: 'register' as const,
              ok: false,
              error: errJson?.error?.message || `Meta register HTTP ${r.status}`,
            };
          })
          .catch((err) => {
            console.warn('[whatsapp/embedded-signup] Phone registration notice:', err);
            return {
              type: 'register' as const,
              ok: false,
              error: err instanceof Error ? err.message : 'Meta registration failed',
            };
          })
      : phoneNumberId && isCoexistence
        ? triggerCoexistenceInitialSync(phoneNumberId, accessToken)
            .then((synced) => ({ type: 'coex' as const, ok: synced }))
            .catch(() => ({ type: 'coex' as const, ok: false }))
        : Promise.resolve(null),
  ]);

  webhookSubscribed = subRes.subscribed;
  webhookError = subRes.error;
  if (wabaId && !subRes.subscribed) {
    console.warn('[whatsapp/embedded-signup] Failed to subscribe WABA:', subRes.error);
  }
  if (regOrSyncRes?.type === 'register') {
    if (regOrSyncRes.ok) {
      registrationSucceeded = true;
      updatedSnapshot = await fetchMetaAccountActivationSnapshot({
        wabaId,
        phoneNumberId,
        accessToken,
        apiBase: META_GRAPH_API,
        mode: 'cloud_api',
        registrationSucceeded: true,
      });
    } else {
      registerError = regOrSyncRes.error;
    }
  } else if (regOrSyncRes?.type === 'coex') {
    coexistenceSyncRequested = regOrSyncRes.ok;
  }

  const resolvedWabaId = updatedSnapshot.wabaId || wabaId || '';
  const resolvedPhoneId = updatedSnapshot.phoneNumberId || phoneNumberId || '';
  const displayPhoneNumber = updatedSnapshot.displayPhoneNumber;
  const verifiedName = updatedSnapshot.verifiedName;
  const nameStatus = updatedSnapshot.nameStatus;
  const messagingLimitTier = updatedSnapshot.messagingLimitTier;
  const qualityRating = updatedSnapshot.qualityRating;
  const activationStatus = updatedSnapshot.activationStatus;
  const pendingActivation = activationStatus === 'pending';

  const configJson = JSON.stringify({
    accessToken,
    phoneNumberId: resolvedPhoneId,
    wabaId: resolvedWabaId,
    displayPhoneNumber: displayPhoneNumber || '',
    verifiedName: verifiedName || '',
    nameStatus: nameStatus || '',
    messagingLimitTier: messagingLimitTier || '',
    qualityRating: qualityRating || '',
    phoneStatus: updatedSnapshot.phoneStatus || '',
    codeVerificationStatus: updatedSnapshot.codeVerificationStatus || '',
    accountReviewStatus: updatedSnapshot.accountReviewStatus || '',
    activationStatus,
    coexistenceMode: isCoexistence,
    webhookSubscribed,
    ...(webhookError ? { webhookError } : {}),
    ...(registerError ? { registerError } : {}),
    registrationSucceeded,
    apiVersion: 'v22.0',
    source:
      sourceOverride ||
      (isCoexistence ? 'embedded_signup_coexistence' : 'embedded_signup'),
    connectedAt: new Date().toISOString(),
    connectedBy: userId,
    state: state || undefined,
  });

  await upsertTenantWhatsAppProvider({
    tenantId,
    name: isCoexistence
      ? 'WhatsApp Business App (Coexistence)'
      : 'WhatsApp Business (Meta Cloud API)',
    configJson,
    status: activationStatus === 'active' ? 'active' : 'pending',
    sendingEnabled: activationStatus === 'active',
  });

  await db.tenant
    .update({
      where: { id: tenantId },
      data: {
        whatsappConfigJson: configJson,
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
  }

  // Run heavy Chatbot KB & Google Business Profile sync in the background so Meta OAuth
  // returns immediately after saving the tenant's WhatsApp credentials in DB.
  void syncTenantWhatsAppIdentity({
    tenantId,
    phone: displayPhoneNumber,
    syncChatbot: true,
    syncGoogleBusiness: Boolean(displayPhoneNumber && activationStatus === 'active'),
  }).catch((err) => {
    console.warn('[whatsapp/embedded-signup] Background identity sync notice:', err);
  });

  if (resolvedWabaId) {
    void provisionStarterTemplatesForWaba(tenantId).catch((err) => {
      console.warn('[whatsapp/embedded-signup] Background template provisioning notice:', err);
    });
  }

  const cleanPhone = (displayPhoneNumber || '').trim();
  const digitsOnly = cleanPhone.replace(/\D/g, '');
  return {
    success: true,
    wabaId: resolvedWabaId,
    phoneNumberId: resolvedPhoneId,
    displayPhoneNumber: cleanPhone,
    verifiedName: verifiedName || '',
    messagingLimitTier: messagingLimitTier || '',
    activationStatus,
    pendingActivation,
    phoneStatus: updatedSnapshot.phoneStatus || '',
    codeVerificationStatus: updatedSnapshot.codeVerificationStatus || '',
    accountReviewStatus: updatedSnapshot.accountReviewStatus || '',
    coexistenceMode: isCoexistence,
    coexistenceSyncRequested,
    webhookSubscribed,
    webhookError,
    chatbotEnsured: true,
    googleMapsSynced: false,
    whatsappUrl: digitsOnly ? `https://wa.me/${digitsOnly}` : '',
  };
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}));
    const {
      code,
      state,
      phase,
      redirectUri: rawRedirectUri,
      wabaId: sessionWabaId,
      phoneNumberId: sessionPhoneNumberId,
      selectionToken,
      preferredPhone,
      isCoexistence: rawIsCoexistence,
      featureType,
      ticket,
    } = body as {
      code?: string;
      state?: string;
      phase?: 'finish_event' | 'manual_pending' | 'select_number' | 'complete';
      redirectUri?: string;
      wabaId?: string;
      phoneNumberId?: string;
      selectionToken?: string;
      preferredPhone?: string;
      isCoexistence?: boolean;
      featureType?: string;
      ticket?: string;
    };

    const validatedRedirectUri = rawRedirectUri
      ? validateWhatsappRedirectUri(rawRedirectUri)
      : '';
    if (rawRedirectUri && !validatedRedirectUri) {
      return NextResponse.json({ error: 'Invalid redirectUri' }, { status: 400 });
    }

    let authUser = await getAuthUser(request);
    const effectiveTicket =
      ticket || (state ? decodeWhatsappOAuthState(state)?.handoffTicket : undefined);
    if (!authUser?.tenantId && effectiveTicket) {
      const verified = verifyHandoffTicket(effectiveTicket);
      if (verified?.tenantId) {
        authUser = {
          id: verified.userId,
          email: verified.email,
          name: null,
          role: verified.role as any,
          tenantId: verified.tenantId,
          workspaceId: null,
          avatar: null,
        };
      }
    }

    if (!authUser || !authUser.tenantId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    if (authUser.role === 'customer') {
      return NextResponse.json({ error: 'Business account required' }, { status: 403 });
    }

    const isCoexistence =
      Boolean(rawIsCoexistence) ||
      featureType === 'whatsapp_business_app_onboarding';

    if (phase === 'select_number') {
      const sealed = unsealWaSelectionToken(selectionToken);
      if (!sealed || sealed.tenantId !== authUser.tenantId) {
        return NextResponse.json(
          { error: 'WhatsApp number selection expired. Please authorize again.' },
          { status: 400 },
        );
      }
      const chosenWaba = sessionWabaId?.trim() || '';
      const chosenPhone = sessionPhoneNumberId?.trim() || '';
      const matched = sealed.candidates.find(
        (c) => c.phoneNumberId === chosenPhone && (!chosenWaba || c.wabaId === chosenWaba),
      );
      if (!matched) {
        return NextResponse.json(
          { error: 'Selected WhatsApp number was not found in authorized list.' },
          { status: 400 },
        );
      }
      const result = await finalizeActivatedWhatsAppConnection({
        tenantId: authUser.tenantId,
        userId: authUser.id,
        accessToken: sealed.accessToken,
        wabaId: matched.wabaId,
        phoneNumberId: matched.phoneNumberId,
        snapshot: {
          activationStatus: matched.activationStatus,
          wabaId: matched.wabaId,
          phoneNumberId: matched.phoneNumberId,
          displayPhoneNumber: matched.displayPhoneNumber,
          verifiedName: matched.verifiedName,
          nameStatus: matched.nameStatus,
          messagingLimitTier: matched.messagingLimitTier,
          qualityRating: matched.qualityRating,
          phoneStatus: matched.phoneStatus,
          codeVerificationStatus: matched.codeVerificationStatus,
          accountReviewStatus: matched.accountReviewStatus,
        },
        isCoexistence,
        state: state || undefined,
        sourceOverride: 'meta_oauth_selected',
      });
      if (!result.success) {
        return NextResponse.json({ error: result.error }, { status: result.status });
      }
      return NextResponse.json(result);
    }

    if ((phase === 'finish_event' || phase === 'manual_pending') && !code) {
      const checkpointWabaId = sessionWabaId?.trim() || '';
      const checkpointPhoneNumberId = sessionPhoneNumberId?.trim() || '';
      if (phase === 'finish_event' && !checkpointWabaId && !checkpointPhoneNumberId) {
        return NextResponse.json(
          { error: 'Missing WhatsApp account identifier for finish checkpoint' },
          { status: 400 },
        );
      }

      const existing = await db.communicationProvider.findFirst({
        where: { tenantId: authUser.tenantId, type: 'whatsapp', isPlatform: false },
        orderBy: { updatedAt: 'desc' },
      });

      // Never downgrade an already-active tenant WhatsApp number during an incomplete reconnect
      if (existing?.status === 'active' && existing.sendingEnabled) {
        return NextResponse.json({
          success: true,
          checkpoint: false,
          alreadyActive: true,
          activationStatus: 'active',
          pendingActivation: false,
          wabaId: checkpointWabaId,
          phoneNumberId: checkpointPhoneNumberId,
          coexistenceMode: isCoexistence,
        });
      }

      let prevCfg: Record<string, any> = {};
      if (existing?.configJson) {
        try {
          prevCfg = JSON.parse(existing.configJson) as Record<string, any>;
        } catch {}
      }

      // Fast-path: if Meta already granted our Tech Provider System User token access to this
      // WABA + phone number, verify live activation and subscribe webhooks immediately without
      // leaving the user stuck on pending finalization.
      const platformAccessToken = (process.env.WHATSAPP_ACCESS_TOKEN || '').trim();
      if (platformAccessToken && checkpointWabaId && checkpointPhoneNumberId) {
        try {
          const liveSnap = await fetchMetaAccountActivationSnapshot({
            wabaId: checkpointWabaId,
            phoneNumberId: checkpointPhoneNumberId,
            accessToken: platformAccessToken,
            apiBase: META_GRAPH_API,
          });
          if (
            liveSnap.activationStatus === 'active' &&
            liveSnap.displayPhoneNumber &&
            liveSnap.phoneNumberId
          ) {
            const finishLockCheck = await assertWhatsAppNumberNotClaimed({
              tenantId: authUser.tenantId,
              phoneNumberId: liveSnap.phoneNumberId,
              displayPhoneNumber: liveSnap.displayPhoneNumber,
            });
            if (!finishLockCheck.ok) {
              return NextResponse.json(
                { error: finishLockCheck.error },
                { status: finishLockCheck.status },
              );
            }
            const subRes = await subscribeWabaToAppWebhooks({
              wabaId: liveSnap.wabaId || checkpointWabaId,
              accessToken: platformAccessToken,
              apiBase: META_GRAPH_API,
            });
            const activeCfgJson = JSON.stringify({
              ...prevCfg,
              accessToken: platformAccessToken,
              phoneNumberId: liveSnap.phoneNumberId,
              wabaId: liveSnap.wabaId || checkpointWabaId,
              displayPhoneNumber: liveSnap.displayPhoneNumber,
              verifiedName: liveSnap.verifiedName || '',
              nameStatus: liveSnap.nameStatus || '',
              messagingLimitTier: liveSnap.messagingLimitTier || '',
              qualityRating: liveSnap.qualityRating || '',
              phoneStatus: liveSnap.phoneStatus || 'CONNECTED',
              codeVerificationStatus: liveSnap.codeVerificationStatus || 'VERIFIED',
              accountReviewStatus: liveSnap.accountReviewStatus || 'APPROVED',
              activationStatus: 'active',
              coexistenceMode: isCoexistence,
              webhookSubscribed: subRes.subscribed,
              ...(subRes.error ? { webhookError: subRes.error } : {}),
              apiVersion: 'v22.0',
              source: isCoexistence
                ? 'embedded_signup_coexistence_tp'
                : 'embedded_signup_tp',
              connectedAt: new Date().toISOString(),
              connectedBy: authUser.id,
            });

            await upsertTenantWhatsAppProvider({
              tenantId: authUser.tenantId,
              name: isCoexistence
                ? 'WhatsApp Business App (Coexistence)'
                : 'WhatsApp Business (Embedded Signup)',
              configJson: activeCfgJson,
              status: 'active',
              sendingEnabled: true,
            });
            await db.tenant
              .update({
                where: { id: authUser.tenantId },
                data: {
                  whatsappConfigJson: activeCfgJson,
                  whatsappPhone: liveSnap.displayPhoneNumber,
                },
              })
              .catch(() => {});

            const latestSub = await (db as any).subscription
              ?.findFirst?.({
                where: { tenantId: authUser.tenantId },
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
              tenantId: authUser.tenantId,
              phone: liveSnap.displayPhoneNumber,
              syncChatbot: true,
              syncGoogleBusiness: true,
            }).catch(() => {});

            return NextResponse.json({
              success: true,
              checkpoint: false,
              phase,
              wabaId: liveSnap.wabaId || checkpointWabaId,
              phoneNumberId: liveSnap.phoneNumberId,
              displayPhoneNumber: liveSnap.displayPhoneNumber,
              verifiedName: liveSnap.verifiedName || '',
              activationStatus: 'active',
              pendingActivation: false,
              coexistenceMode: isCoexistence,
              webhookSubscribed: subRes.subscribed,
              chatbotEnsured: true,
              googleMapsSynced: false,
            });
          }
        } catch {
          // Fall through cleanly to pending checkpoint below
        }
      }

      const checkpointSource =
        phase === 'manual_pending'
          ? isCoexistence
            ? 'embedded_signup_coexistence_manual_pending'
            : 'embedded_signup_manual_pending'
          : isCoexistence
            ? 'embedded_signup_coexistence_checkpoint'
            : 'embedded_signup_checkpoint';

      const checkpointConfigJson = JSON.stringify({
        ...prevCfg,
        accessToken: typeof prevCfg.accessToken === 'string' ? prevCfg.accessToken : '',
        phoneNumberId: checkpointPhoneNumberId || prevCfg.phoneNumberId || '',
        wabaId: checkpointWabaId || prevCfg.wabaId || '',
        activationStatus: 'pending',
        coexistenceMode: isCoexistence,
        apiVersion: 'v22.0',
        source: checkpointSource,
        submittedAt: prevCfg.submittedAt || new Date().toISOString(),
        connectedBy: authUser.id,
      });

      await upsertTenantWhatsAppProvider({
        tenantId: authUser.tenantId,
        name: isCoexistence
          ? 'WhatsApp Business App (Coexistence)'
          : 'WhatsApp Business (Embedded Signup)',
        configJson: checkpointConfigJson,
        status: 'pending',
        sendingEnabled: false,
      });

      return NextResponse.json({
        success: true,
        checkpoint: true,
        phase,
        wabaId: checkpointWabaId,
        phoneNumberId: checkpointPhoneNumberId,
        activationStatus: 'pending',
        pendingActivation: true,
        coexistenceMode: isCoexistence,
      });
    }

    if (!code) {
      return NextResponse.json({ error: 'Missing authorization code' }, { status: 400 });
    }

    const appId =
      process.env.META_APP_ID ||
      process.env.NEXT_PUBLIC_META_APP_ID ||
      process.env.FACEBOOK_APP_ID;
    const appSecret =
      process.env.WHATSAPP_APP_SECRET ||
      process.env.META_APP_SECRET ||
      process.env.FACEBOOK_APP_SECRET;

    if (!appId || !appSecret) {
      console.error('[whatsapp/embedded-signup] META_APP_ID or META_APP_SECRET not configured');
      return NextResponse.json({ error: 'Server configuration error' }, { status: 500 });
    }

    // 1. Exchange code for short-lived access token
    // Meta JS SDK popup flows require redirect_uri=''; mobile dialog/oauth redirects require exact matching redirect_uri.
    const tokenRes = await fetch(`${META_GRAPH_API}/oauth/access_token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: appId,
        client_secret: appSecret,
        redirect_uri: validatedRedirectUri || '',
        code,
      }),
      signal: metaTimeoutSignal(8000),
    });

    if (!tokenRes.ok) {
      const tokenErr = await tokenRes.text();
      console.error('[whatsapp/embedded-signup] Token exchange failed:', tokenErr);
      let metaMsg = 'Failed to exchange authorization code';
      try {
        const parsedErr = JSON.parse(tokenErr);
        if (typeof parsedErr?.error?.message === 'string' && parsedErr.error.message.trim()) {
          metaMsg = `Meta authorization failed: ${parsedErr.error.message.trim()}`;
        }
      } catch {}
      return NextResponse.json({ error: metaMsg }, { status: 400 });
    }

    const tokenData = await tokenRes.json();
    const shortLivedToken = tokenData.access_token;

    if (!shortLivedToken) {
      console.error('[whatsapp/embedded-signup] No access_token in response:', tokenData);
      return NextResponse.json({ error: 'Failed to obtain access token' }, { status: 400 });
    }

    // 2. Exchange for long-lived token (60 days, renewable)
    const longLivedRes = await fetch(`${META_GRAPH_API}/oauth/access_token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'fb_exchange_token',
        client_id: appId,
        client_secret: appSecret,
        fb_exchange_token: shortLivedToken,
      }),
      signal: metaTimeoutSignal(6000),
    }).catch(() => null);

    let longLivedToken = shortLivedToken;
    if (longLivedRes?.ok) {
      const longLivedData = await longLivedRes.json();
      longLivedToken = longLivedData.access_token || shortLivedToken;
    }

    // 3. Resolve WABA ID & Phone Number ID (prefer exact session info from WA_EMBEDDED_SIGNUP)
    let wabaId: string | null = sessionWabaId?.trim() || null;
    let phoneNumberId: string | null = sessionPhoneNumberId?.trim() || null;
    let candidateWabaIds: string[] = [];

    if (!wabaId) {
      const wabaRes = await fetch(`${META_GRAPH_API}/debug_token?input_token=${longLivedToken}`, {
        headers: { Authorization: `Bearer ${appId}|${appSecret}` },
        signal: metaTimeoutSignal(6000),
      }).catch(() => null);
      if (wabaRes?.ok) {
        const debugData = await wabaRes.json();
        const scopesList: any[] = Array.isArray(debugData.data?.granular_scopes)
          ? debugData.data.granular_scopes
          : [];
        const collectedIds = new Set<string>();
        for (const s of scopesList) {
          if (
            (s?.scope === 'whatsapp_business_management' ||
              s?.scope === 'whatsapp_business_messaging') &&
            Array.isArray(s.target_ids)
          ) {
            for (const rawId of s.target_ids) {
              const clean = String(rawId || '').trim();
              if (clean) collectedIds.add(clean);
            }
          }
        }
        candidateWabaIds = Array.from(collectedIds);
        if (candidateWabaIds.length > 0) {
          wabaId = candidateWabaIds[0];
        }
      }
    }

    const effectiveWabaIds =
      candidateWabaIds.length > 0 ? candidateWabaIds : wabaId ? [wabaId] : [];
    if (!sessionPhoneNumberId && effectiveWabaIds.length >= 1) {
      const candidates = await fetchMetaWabaPhoneCandidates({
        wabaIds: effectiveWabaIds,
        accessToken: longLivedToken,
        apiBase: META_GRAPH_API,
        mode: isCoexistence ? 'coexistence' : 'cloud_api',
      });

      if (candidates.length > 0) {
        const realCandidates = candidates.filter((c) => !c.isTestNumber);
        const pool = realCandidates.length > 0 ? realCandidates : candidates;

        const claimedIds = await getClaimedWhatsAppPhoneIds({
          candidatePhoneIds: pool.map((c) => c.phoneNumberId),
          excludeTenantId: authUser.tenantId,
        });
        const availablePool = pool.filter((c) => !claimedIds.has(c.phoneNumberId));

        if (availablePool.length === 0) {
          const sample = pool[0];
          const label = sample?.displayPhoneNumber || sample?.phoneNumberId || 'This WhatsApp number';
          return NextResponse.json(
            {
              error: `WhatsApp number ${label} is already connected to another BGOS workspace. Disconnect it from that workspace first.`,
            },
            { status: 409 },
          );
        }

        let chosenCandidate: MetaWabaPhoneCandidate | null =
          availablePool.length === 1 && pool.length === 1 ? availablePool[0] : null;

        if (!chosenCandidate && availablePool.length >= 1) {
          const explicitDigits = extractLast10Digits(preferredPhone);
          if (explicitDigits.length >= 8) {
            const matches = availablePool.filter(
              (c) => extractLast10Digits(c.displayPhoneNumber) === explicitDigits,
            );
            if (matches.length === 1) {
              chosenCandidate = matches[0];
            }
          }
        }

        if (chosenCandidate) {
          const result = await finalizeActivatedWhatsAppConnection({
            tenantId: authUser.tenantId,
            userId: authUser.id,
            accessToken: longLivedToken,
            wabaId: chosenCandidate.wabaId,
            phoneNumberId: chosenCandidate.phoneNumberId,
            snapshot: {
              activationStatus: chosenCandidate.activationStatus,
              wabaId: chosenCandidate.wabaId,
              phoneNumberId: chosenCandidate.phoneNumberId,
              displayPhoneNumber: chosenCandidate.displayPhoneNumber,
              verifiedName: chosenCandidate.verifiedName,
              nameStatus: chosenCandidate.nameStatus,
              messagingLimitTier: chosenCandidate.messagingLimitTier,
              qualityRating: chosenCandidate.qualityRating,
              phoneStatus: chosenCandidate.phoneStatus,
              codeVerificationStatus: chosenCandidate.codeVerificationStatus,
              accountReviewStatus: chosenCandidate.accountReviewStatus,
            },
            isCoexistence,
            state: state || undefined,
          });
          if (!result.success) {
            return NextResponse.json({ error: result.error }, { status: result.status });
          }
          return NextResponse.json(result);
        }

        const selectionCandidates = availablePool.slice(0, 12);
        const sealedToken = sealWaSelectionToken({
          tenantId: authUser.tenantId,
          accessToken: longLivedToken,
          candidates: selectionCandidates,
        });
        return NextResponse.json({
          success: true,
          requiresSelection: true,
          selectionToken: sealedToken,
          availableNumbers: selectionCandidates.map((c) => ({
            wabaId: c.wabaId,
            wabaName: c.wabaName,
            phoneNumberId: c.phoneNumberId,
            displayPhoneNumber: c.displayPhoneNumber,
            verifiedName: c.verifiedName,
            phoneStatus: c.phoneStatus,
            activationStatus: c.activationStatus,
          })),
        });
      }
    }

    const snapshot = await fetchMetaAccountActivationSnapshot({
      wabaId,
      phoneNumberId,
      accessToken: longLivedToken,
      apiBase: META_GRAPH_API,
      mode: isCoexistence ? 'coexistence' : 'cloud_api',
    });
    wabaId = snapshot.wabaId || wabaId;
    phoneNumberId = snapshot.phoneNumberId || phoneNumberId;

    const result = await finalizeActivatedWhatsAppConnection({
      tenantId: authUser.tenantId,
      userId: authUser.id,
      accessToken: longLivedToken,
      wabaId,
      phoneNumberId,
      snapshot,
      isCoexistence,
      state: state || undefined,
    });
    if (!result.success) {
      return NextResponse.json({ error: result.error }, { status: result.status });
    }

    return NextResponse.json(result);
  } catch (error) {
    console.error('[whatsapp/embedded-signup] Fatal error:', error);
    return NextResponse.json(
      { error: 'Failed to connect WhatsApp. Please try again.' },
      { status: 500 },
    );
  }
}
