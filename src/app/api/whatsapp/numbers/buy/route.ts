import { NextRequest, NextResponse } from 'next/server';
import { getAuthUser } from '@/lib/auth';
import { db } from '@/lib/db';
import { requireBgosEntitled } from '@/lib/bgos-entitlement';
import { getTelephonyProvider } from '@/lib/telephony-provider';
import {
  WHATSAPP_INSTANT_COUNTRIES,
  resolvePublicWebhookBaseUrl,
} from '@/lib/whatsapp/phone-provisioning';

export const dynamic = 'force-dynamic';

/**
 * POST /api/whatsapp/numbers/buy
 * Provisions an instant SMS + Voice phone number for the tenant's WhatsApp Agent
 * with inbound SMS webhook automatically routed to /api/sms/inbound so Meta's
 * 6-digit verification OTP arrives directly inside BGOS.
 */
export async function POST(request: NextRequest) {
  try {
    const user = await getAuthUser(request).catch(() => null);
    if (!user || !user.tenantId) {
      return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
    }
    if (user.role !== 'owner' && user.role !== 'admin' && !user.isSuperAdmin) {
      return NextResponse.json(
        { error: 'Only workspace owners or admins can buy phone numbers.' },
        { status: 403 },
      );
    }

    const gate = await requireBgosEntitled(user);
    if (!gate.ok) {
      return gate.response;
    }

    const body = (await request.json().catch(() => ({}))) as {
      phoneNumber?: string;
      countryCode?: string;
      friendlyName?: string;
    };

    const requestedE164 = typeof body.phoneNumber === 'string' ? body.phoneNumber.trim() : '';
    const countryCode =
      (typeof body.countryCode === 'string' ? body.countryCode : 'US')
        .toUpperCase()
        .replace(/[^A-Z]/g, '')
        .slice(0, 2) || 'US';

    if (!requestedE164 || !/^\+\d{7,16}$/.test(requestedE164)) {
      return NextResponse.json(
        { error: 'A valid E.164 phoneNumber (e.g. +13125550192) is required.' },
        { status: 400 },
      );
    }

    // Strict ownership & single-active-number check per workspace
    const existingExact = await db.phoneNumber.findUnique({
      where: { number: requestedE164 },
      select: { id: true, tenantId: true, status: true, number: true, countryCode: true },
    });
    if (existingExact) {
      if (existingExact.tenantId === user.tenantId && existingExact.status !== 'released') {
        return NextResponse.json({
          idempotent: true,
          phoneNumber: existingExact,
        });
      }
      if (existingExact.status !== 'released') {
        return NextResponse.json(
          { error: 'This number is already assigned to another workspace. Please select a different number.' },
          { status: 409 },
        );
      }
    }

    const tenantActiveCount = await db.phoneNumber.count({
      where: {
        tenantId: user.tenantId,
        status: { in: ['active', 'release_pending'] },
      },
    });
    if (tenantActiveCount >= 1) {
      return NextResponse.json(
        {
          error:
            'Your workspace already has an active purchased phone number. Link it to WhatsApp or release it before buying another.',
          code: 'WORKSPACE_NUMBER_LIMIT',
        },
        { status: 409 },
      );
    }

    const provider = await getTelephonyProvider();
    if (!provider) {
      return NextResponse.json(
        { error: 'Phone number provisioning is not configured on this server.' },
        { status: 503 },
      );
    }

    const tenant = await db.tenant
      .findUnique({
        where: { id: user.tenantId },
        select: { name: true },
      })
      .catch(() => null);

    const webhookBase = resolvePublicWebhookBaseUrl(request);
    const smsWebhookUrl = `${webhookBase}/api/sms/inbound`;
    const voiceWebhookUrl = `${webhookBase}/api/sms/voice`;

    const friendlyName =
      (typeof body.friendlyName === 'string' && body.friendlyName.trim()) ||
      (tenant?.name ? `${tenant.name} WhatsApp` : 'BGOS WhatsApp Number');

    const provisioned = await provider.provisionNumber({
      countryCode,
      capabilities: ['sms', 'voice'],
      friendlyName: friendlyName.slice(0, 64),
      smsWebhookUrl,
      voiceWebhookUrl,
      phoneNumber: requestedE164,
    });

    const countryMeta =
      WHATSAPP_INSTANT_COUNTRIES.find((c) => c.code === countryCode) || WHATSAPP_INSTANT_COUNTRIES[0];

    const created = existingExact && existingExact.status === 'released'
      ? await db.phoneNumber.update({
          where: { id: existingExact.id },
          data: {
            tenantId: user.tenantId,
            displayName: friendlyName.slice(0, 64),
            provider: 'twilio',
            capabilities: provisioned.capabilities.join(',') || 'sms,voice',
            countryCode,
            providerSid: provisioned.providerNumberId,
            smsWebhookUrl,
            voiceWebhookUrl,
            status: 'active',
            releasedAt: null,
            monthlyCost: countryMeta.monthlyUsd,
            costCurrency: 'USD',
            providerCost: provisioned.monthlyCostUsd || 1.15,
          },
        })
      : await db.phoneNumber.create({
          data: {
            tenantId: user.tenantId,
            number: provisioned.e164,
            displayName: friendlyName.slice(0, 64),
            provider: 'twilio',
            capabilities: provisioned.capabilities.join(',') || 'sms,voice',
            countryCode,
            providerSid: provisioned.providerNumberId,
            smsWebhookUrl,
            voiceWebhookUrl,
            status: 'active',
            monthlyCost: countryMeta.monthlyUsd,
            costCurrency: 'USD',
            providerCost: provisioned.monthlyCostUsd || 1.15,
          },
        });

    return NextResponse.json(
      {
        success: true,
        phoneNumber: {
          id: created.id,
          number: created.number,
          displayName: created.displayName,
          countryCode: created.countryCode,
          capabilities: created.capabilities,
          monthlyCost: created.monthlyCost,
          costCurrency: created.costCurrency,
          status: created.status,
          createdAt: created.createdAt.toISOString(),
        },
      },
      { status: 201 },
    );
  } catch (error) {
    const rawMsg = error instanceof Error ? error.message : 'Failed to buy phone number';
    const friendly =
      /regulatory|bundle|address|21649|21614/i.test(rawMsg)
        ? 'That number requires a carrier regulatory bundle in this region. Please select a United States (+1) or Canada (+1) number.'
        : rawMsg;
    return NextResponse.json({ error: friendly }, { status: 502 });
  }
}
