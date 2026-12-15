import { NextRequest, NextResponse } from 'next/server';
import { getAuthUser } from '@/lib/auth';
import { db } from '@/lib/db';
import { getTelephonyProvider } from '@/lib/telephony-provider';
import { getLatestSmsOtpForNumber } from '@/lib/whatsapp/phone-provisioning';

export const dynamic = 'force-dynamic';

/**
 * GET /api/whatsapp/numbers
 * Returns the tenant's active purchased phone numbers along with the latest
 * Meta/WhatsApp SMS OTP code received on the number (captured via /api/sms/inbound).
 */
export async function GET(request: NextRequest) {
  try {
    const user = await getAuthUser(request).catch(() => null);
    if (!user || !user.tenantId) {
      return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
    }
    if (user.role === 'customer') {
      return NextResponse.json({ error: 'Business account required' }, { status: 403 });
    }

    const rows = await db.phoneNumber.findMany({
      where: {
        tenantId: user.tenantId,
        status: { in: ['active', 'release_pending'] },
      },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        number: true,
        displayName: true,
        countryCode: true,
        capabilities: true,
        monthlyCost: true,
        costCurrency: true,
        status: true,
        createdAt: true,
      },
    });

    const numbers = await Promise.all(
      rows.map(async (row) => {
        const latestOtp = await getLatestSmsOtpForNumber(user.tenantId!, row.number);
        return {
          ...row,
          createdAt: row.createdAt.toISOString(),
          latestOtp,
        };
      }),
    );

    return NextResponse.json({
      numbers,
      primaryNumber: numbers[0] || null,
      latestOtp: numbers[0]?.latestOtp || null,
    });
  } catch (error) {
    console.error('[GET /api/whatsapp/numbers] error:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to load purchased numbers' },
      { status: 500 },
    );
  }
}

/**
 * DELETE /api/whatsapp/numbers?id=<phoneNumberId>
 * Releases a purchased Twilio phone number cleanly so the tenant can pick another number.
 */
export async function DELETE(request: NextRequest) {
  try {
    const user = await getAuthUser(request).catch(() => null);
    if (!user || !user.tenantId) {
      return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
    }
    if (user.role !== 'owner' && user.role !== 'admin' && !user.isSuperAdmin) {
      return NextResponse.json({ error: 'Owner or admin access required' }, { status: 403 });
    }

    const id = new URL(request.url).searchParams.get('id')?.trim();
    if (!id) {
      return NextResponse.json({ error: 'Phone number id is required' }, { status: 400 });
    }

    const phoneRow = await db.phoneNumber.findFirst({
      where: { id, tenantId: user.tenantId },
    });
    if (!phoneRow) {
      return NextResponse.json({ error: 'Phone number not found' }, { status: 404 });
    }

    if (phoneRow.providerSid) {
      const provider = await getTelephonyProvider().catch(() => null);
      if (provider) {
        await provider.releaseNumber(phoneRow.providerSid).catch((err) => {
          console.warn('[DELETE /api/whatsapp/numbers] releaseNumber warning:', err);
        });
      }
    }

    await db.phoneNumber.update({
      where: { id: phoneRow.id },
      data: {
        status: 'released',
        releasedAt: new Date(),
      },
    });

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('[DELETE /api/whatsapp/numbers] error:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to release phone number' },
      { status: 500 },
    );
  }
}
