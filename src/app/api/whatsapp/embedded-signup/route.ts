import { NextRequest, NextResponse } from 'next/server';
import { getAuthUser } from '@/lib/auth';
import { verifyHandoffTicket } from '@/lib/bgos-mobile-auth';
import { db } from '@/lib/db';
import { syncTenantWhatsAppIdentity } from '@/lib/whatsapp/identity-sync';
import {
  fetchMetaAccountActivationSnapshot,
  validateWhatsappRedirectUri,
} from '@/lib/whatsapp/activation';
import { subscribeWabaToAppWebhooks } from '@/lib/whatsapp/webhook-routing';

/**
 * WhatsApp Embedded Signup — Code Exchange + WABA Registration + Coexistence
 * =========================================================================
 *
 * Supports both Standard Cloud API Onboarding and WhatsApp Business App Coexistence
 * (`featureType: 'whatsapp_business_app_onboarding'`), as well as Web session cookies
 * and BGOS Mobile short-lived handoff tickets.
 */

const META_GRAPH_API = 'https://graph.facebook.com/v21.0';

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
      isCoexistence: rawIsCoexistence,
      featureType,
      ticket,
    } = body as {
      code?: string;
      state?: string;
      phase?: 'finish_event' | 'manual_pending' | 'complete';
      redirectUri?: string;
      wabaId?: string;
      phoneNumberId?: string;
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
    if (!authUser?.tenantId && ticket) {
      const verified = verifyHandoffTicket(ticket);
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
              apiVersion: 'v21.0',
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

            const identitySync = await syncTenantWhatsAppIdentity({
              tenantId: authUser.tenantId,
              phone: liveSnap.displayPhoneNumber,
              syncChatbot: true,
              syncGoogleBusiness: true,
            }).catch(() => null);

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
              chatbotEnsured: Boolean(identitySync?.chatbotEnsured),
              googleMapsSynced: Boolean(identitySync?.syncedToGoogle),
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
        apiVersion: 'v21.0',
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
    });

    let longLivedToken = shortLivedToken;
    if (longLivedRes.ok) {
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
      });
      if (wabaRes.ok) {
        const debugData = await wabaRes.json();
        const wabaScope = debugData.data?.granular_scopes?.find(
          (s: any) =>
            (s.scope === 'whatsapp_business_management' || s.scope === 'whatsapp_business_messaging') &&
            Array.isArray(s.target_ids) &&
            s.target_ids.length > 0,
        );
        if (wabaScope?.target_ids?.length > 0) {
          candidateWabaIds = wabaScope.target_ids
            .map((id: unknown) => String(id || '').trim())
            .filter(Boolean);
          wabaId = candidateWabaIds[0];
        }
      }
    }

    let snapshot = await fetchMetaAccountActivationSnapshot({
      wabaId,
      phoneNumberId,
      accessToken: longLivedToken,
      apiBase: META_GRAPH_API,
    });
    if (
      !sessionWabaId &&
      candidateWabaIds.length > 1 &&
      !snapshot.phoneNumberId
    ) {
      for (const altWabaId of candidateWabaIds.slice(1, 5)) {
        const altSnapshot = await fetchMetaAccountActivationSnapshot({
          wabaId: altWabaId,
          phoneNumberId,
          accessToken: longLivedToken,
          apiBase: META_GRAPH_API,
        });
        if (altSnapshot.phoneNumberId) {
          wabaId = altWabaId;
          snapshot = altSnapshot;
          break;
        }
      }
    }
    wabaId = snapshot.wabaId || wabaId;
    phoneNumberId = snapshot.phoneNumberId || phoneNumberId;

    let webhookSubscribed = false;
    let webhookError: string | null = null;
    if (wabaId) {
      // 4. Subscribe the WABA to app webhooks (messages + Coexistence smb_message_echoes)
      const subRes = await subscribeWabaToAppWebhooks({
        wabaId,
        accessToken: longLivedToken,
        apiBase: META_GRAPH_API,
      });
      webhookSubscribed = subRes.subscribed;
      webhookError = subRes.error;
      if (!subRes.subscribed) {
        console.warn('[whatsapp/embedded-signup] Failed to subscribe WABA:', subRes.error);
      }
    }

    // 5. Register Cloud API number ONLY for non-coexistence accounts;
    // for Coexistence, request initial chat/contact sync via smb_app_data
    let coexistenceSyncRequested = false;
    if (phoneNumberId && !isCoexistence) {
      try {
        const regRes = await fetch(`${META_GRAPH_API}/${phoneNumberId}/register`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${longLivedToken}`,
          },
          body: JSON.stringify({
            messaging_product: 'whatsapp',
            pin: '000000',
          }),
        });
        if (regRes.ok && snapshot.activationStatus !== 'active') {
          snapshot = await fetchMetaAccountActivationSnapshot({
            wabaId,
            phoneNumberId,
            accessToken: longLivedToken,
            apiBase: META_GRAPH_API,
          });
        }
      } catch (err) {
        console.warn('[whatsapp/embedded-signup] Phone registration notice:', err);
      }
    } else if (phoneNumberId && isCoexistence) {
      coexistenceSyncRequested = await triggerCoexistenceInitialSync(
        phoneNumberId,
        longLivedToken,
      );
    }

    const displayPhoneNumber = snapshot.displayPhoneNumber;
    const verifiedName = snapshot.verifiedName;
    const nameStatus = snapshot.nameStatus;
    const messagingLimitTier = snapshot.messagingLimitTier;
    const qualityRating = snapshot.qualityRating;
    const activationStatus = snapshot.activationStatus;
    const pendingActivation = activationStatus === 'pending';

    // 6. Store credentials & rich Meta status in tenant-owned CommunicationProvider
    const configJson = JSON.stringify({
      accessToken: longLivedToken,
      phoneNumberId: phoneNumberId || '',
      wabaId: wabaId || '',
      displayPhoneNumber: displayPhoneNumber || '',
      verifiedName: verifiedName || '',
      nameStatus: nameStatus || '',
      messagingLimitTier: messagingLimitTier || '',
      qualityRating: qualityRating || '',
      phoneStatus: snapshot.phoneStatus || '',
      codeVerificationStatus: snapshot.codeVerificationStatus || '',
      accountReviewStatus: snapshot.accountReviewStatus || '',
      activationStatus,
      coexistenceMode: isCoexistence,
      webhookSubscribed,
      ...(webhookError ? { webhookError } : {}),
      apiVersion: 'v21.0',
      source: isCoexistence ? 'embedded_signup_coexistence' : 'embedded_signup',
      connectedAt: new Date().toISOString(),
      connectedBy: authUser.id,
      state: state || undefined,
    });

    await upsertTenantWhatsAppProvider({
      tenantId: authUser.tenantId,
      name: isCoexistence
        ? 'WhatsApp Business App (Coexistence)'
        : 'WhatsApp Business (Embedded Signup)',
      configJson,
      status: activationStatus === 'active' ? 'active' : 'pending',
      sendingEnabled: activationStatus === 'active',
    });

    await db.tenant
      .update({
        where: { id: authUser.tenantId },
        data: {
          whatsappConfigJson: configJson,
          ...(displayPhoneNumber ? { whatsappPhone: displayPhoneNumber } : {}),
        },
      })
      .catch(() => {});

    if (activationStatus === 'active') {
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
    }

    const identitySync = await syncTenantWhatsAppIdentity({
      tenantId: authUser.tenantId,
      phone: displayPhoneNumber,
      syncChatbot: true,
      syncGoogleBusiness: Boolean(displayPhoneNumber && activationStatus === 'active'),
    }).catch(() => null);

    return NextResponse.json({
      success: true,
      wabaId: wabaId || '',
      phoneNumberId: phoneNumberId || '',
      displayPhoneNumber: displayPhoneNumber || identitySync?.phone || '',
      verifiedName: verifiedName || '',
      messagingLimitTier: messagingLimitTier || '',
      activationStatus,
      pendingActivation,
      phoneStatus: snapshot.phoneStatus || '',
      codeVerificationStatus: snapshot.codeVerificationStatus || '',
      accountReviewStatus: snapshot.accountReviewStatus || '',
      coexistenceMode: isCoexistence,
      coexistenceSyncRequested,
      webhookSubscribed,
      webhookError,
      chatbotEnsured: Boolean(identitySync?.chatbotEnsured),
      googleMapsSynced: Boolean(identitySync?.syncedToGoogle),
      whatsappUrl: identitySync?.whatsappUrl || '',
    });
  } catch (error) {
    console.error('[whatsapp/embedded-signup] Fatal error:', error);
    return NextResponse.json(
      { error: 'Failed to connect WhatsApp. Please try again.' },
      { status: 500 },
    );
  }
}
