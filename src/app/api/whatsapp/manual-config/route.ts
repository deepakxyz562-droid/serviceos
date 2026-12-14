import { NextRequest, NextResponse } from 'next/server';
import { getAuthUser } from '@/lib/auth';
import { db } from '@/lib/db';
import { normalizeWhatsAppAccessToken } from '@/lib/whatsapp-config';
import { fetchMetaAccountActivationSnapshot } from '@/lib/whatsapp/activation';
import { subscribeWabaToAppWebhooks } from '@/lib/whatsapp/webhook-routing';
import { syncTenantWhatsAppIdentity } from '@/lib/whatsapp/identity-sync';
import { assertWhatsAppNumberNotClaimed } from '@/lib/whatsapp/ownership-lock';

/**
 * POST /api/whatsapp/manual-config
 * ─────────────────────────────────────────────────────────────────────────
 * Manual WhatsApp configuration fallback for users who cannot use the
 * Embedded Signup popup (e.g., their Meta Business Manager isn't set up
 * for Embedded Signup, or they're using a 360dialog / wati / gupshup
 * provider instead of Meta Cloud API).
 *
 * Body: { phoneNumber, phoneNumberId, wabaId, accessToken }
 *
 * Creates a tenant-owned CommunicationProvider row (isPlatform: false)
 * with the same shape as the Embedded Signup route, so the send path
 * and the Publish card work identically regardless of which connection
 * method was used.
 *
 * Auth: any authenticated tenant user (owner or admin).
 */
export async function POST(request: NextRequest) {
  try {
    const user = await getAuthUser();
    if (!user || !user.tenantId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await request.json().catch(() => ({}));
    const { phoneNumber, phoneNumberId, wabaId, accessToken } = body as {
      phoneNumber?: string;
      phoneNumberId?: string;
      wabaId?: string;
      accessToken?: string;
    };

    const cleanedToken = normalizeWhatsAppAccessToken(accessToken);
    if (!phoneNumber || !phoneNumberId || !wabaId || !cleanedToken) {
      return NextResponse.json(
        { error: 'phoneNumber, phoneNumberId, wabaId, and accessToken are all required' },
        { status: 400 },
      );
    }

    const cleanedPhone = phoneNumber.trim();
    const cleanedPhoneId = phoneNumberId.trim();
    const cleanedWabaId = wabaId.trim();

    const initialLock = await assertWhatsAppNumberNotClaimed({
      tenantId: user.tenantId,
      phoneNumberId: cleanedPhoneId,
      displayPhoneNumber: cleanedPhone,
    });
    if (!initialLock.ok) {
      return NextResponse.json({ error: initialLock.error }, { status: initialLock.status });
    }

    const snapshot = await fetchMetaAccountActivationSnapshot({
      wabaId: cleanedWabaId,
      phoneNumberId: cleanedPhoneId,
      accessToken: cleanedToken,
    }).catch(() => null);

    const resolvedDisplayPhone = snapshot?.displayPhoneNumber || cleanedPhone;
    const resolvedPhoneId = snapshot?.phoneNumberId || cleanedPhoneId;
    const resolvedLock = await assertWhatsAppNumberNotClaimed({
      tenantId: user.tenantId,
      phoneNumberId: resolvedPhoneId,
      displayPhoneNumber: resolvedDisplayPhone,
    });
    if (!resolvedLock.ok) {
      return NextResponse.json({ error: resolvedLock.error }, { status: resolvedLock.status });
    }

    const webhookSub = await subscribeWabaToAppWebhooks({
      wabaId: cleanedWabaId,
      accessToken: cleanedToken,
    });
    const configJson = JSON.stringify({
      accessToken: cleanedToken,
      phoneNumberId: snapshot?.phoneNumberId || cleanedPhoneId,
      wabaId: snapshot?.wabaId || cleanedWabaId,
      displayPhoneNumber: resolvedDisplayPhone,
      verifiedName: snapshot?.verifiedName || '',
      qualityRating: snapshot?.qualityRating || '',
      messagingLimitTier: snapshot?.messagingLimitTier || '',
      activationStatus: snapshot?.activationStatus || 'active',
      webhookSubscribed: webhookSub.subscribed,
      ...(webhookSub.error ? { webhookError: webhookSub.error } : {}),
      apiVersion: 'v21.0',
      source: 'manual_config',
      connectedAt: new Date().toISOString(),
      connectedBy: user.id,
    });

    // Upsert the tenant-owned CommunicationProvider row.
    // Same logic as embedded-signup: find existing tenant-owned (isPlatform: false),
    // update it; otherwise create a new one.
    const existing = await db.communicationProvider.findFirst({
      where: { tenantId: user.tenantId, type: 'whatsapp', isPlatform: false },
    });

    if (existing) {
      await db.communicationProvider.update({
        where: { id: existing.id },
        data: {
          configJson,
          status: 'active',
          sendingEnabled: true,
          isPlatform: false,
        },
      });
    } else {
      await db.communicationProvider.create({
        data: {
          tenantId: user.tenantId,
          type: 'whatsapp',
          provider: 'meta_cloud_api',
          name: 'WhatsApp Business (Manual Config)',
          configJson,
          status: 'active',
          sendingEnabled: true,
          isPlatform: false,
        },
      });
    }

    // Mark Subscription.ownWhatsappConnected=true so outbound sends bypass trial credit blocks
    const latestSub = await db.subscription
      .findFirst({
        where: { tenantId: user.tenantId },
        orderBy: { createdAt: 'desc' },
        select: { id: true, ownWhatsappConnected: true },
      })
      .catch(() => null);
    if (latestSub && !latestSub.ownWhatsappConnected) {
      await db.subscription
        .update({
          where: { id: latestSub.id },
          data: { ownWhatsappConnected: true },
        })
        .catch(() => {});
    }

    // Also update Tenant.whatsappConfigJson and Tenant.whatsappPhone for backward compatibility
    await db.tenant.update({
      where: { id: user.tenantId },
      data: {
        whatsappConfigJson: configJson,
        whatsappPhone: resolvedDisplayPhone,
      },
    }).catch(() => {});

    const identitySync = await syncTenantWhatsAppIdentity({
      tenantId: user.tenantId,
      phone: resolvedDisplayPhone,
      syncChatbot: true,
      syncGoogleBusiness: true,
    }).catch(() => null);

    console.log('[whatsapp/manual-config] WhatsApp configured manually:', {
      wabaId: cleanedWabaId,
      phoneNumberId: cleanedPhoneId,
      displayPhoneNumber: resolvedDisplayPhone,
      webhookSubscribed: webhookSub.subscribed,
      tenantId: user.tenantId,
    });

    return NextResponse.json({
      success: true,
      wabaId: cleanedWabaId,
      phoneNumberId: cleanedPhoneId,
      displayPhoneNumber: resolvedDisplayPhone,
      verifiedName: snapshot?.verifiedName || '',
      webhookSubscribed: webhookSub.subscribed,
      webhookError: webhookSub.error,
      chatbotEnsured: Boolean(identitySync?.chatbotEnsured),
      googleMapsSynced: Boolean(identitySync?.syncedToGoogle),
      whatsappUrl: identitySync?.whatsappUrl || '',
    });
  } catch (error) {
    console.error('[POST /api/whatsapp/manual-config] error:', error);
    return NextResponse.json(
      { error: 'Failed to save WhatsApp configuration' },
      { status: 500 },
    );
  }
}
