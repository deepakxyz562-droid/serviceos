import { NextRequest, NextResponse } from 'next/server';
import { getAuthUser } from '@/lib/auth';
import { getTelephonyProvider } from '@/lib/telephony-provider';
import { WHATSAPP_INSTANT_COUNTRIES } from '@/lib/whatsapp/phone-provisioning';

export const dynamic = 'force-dynamic';

/**
 * GET /api/whatsapp/numbers/search?countryCode=US&areaCode=312
 * Searches live available SMS + Voice numbers for WhatsApp Business activation.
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

    const { searchParams } = new URL(request.url);
    const countryCode = (searchParams.get('countryCode') || 'US').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 2) || 'US';
    const areaCode = (searchParams.get('areaCode') || '').replace(/\D/g, '').slice(0, 5);
    const limit = Math.min(Math.max(Number(searchParams.get('limit')) || 12, 1), 20);

    const provider = await getTelephonyProvider();
    if (!provider) {
      return NextResponse.json(
        { error: 'Phone number provisioning is not configured on this server.' },
        { status: 503 },
      );
    }

    let numbers = await provider.searchNumbers({
      countryCode,
      areaCode: areaCode || undefined,
      capabilities: ['sms', 'voice'],
      limit,
    });

    // If strict voice+sms returned empty for a valid country/area, retry sms-only
    if (numbers.length === 0) {
      numbers = await provider.searchNumbers({
        countryCode,
        areaCode: areaCode || undefined,
        capabilities: ['sms'],
        limit,
      });
    }

    const countryMeta =
      WHATSAPP_INSTANT_COUNTRIES.find((c) => c.code === countryCode) || WHATSAPP_INSTANT_COUNTRIES[0];

    return NextResponse.json({
      countryCode,
      monthlyCostUsd: countryMeta.monthlyUsd,
      numbers: numbers.map((n) => ({
        phoneNumber: n.phoneNumber,
        friendlyName: n.friendlyName || n.phoneNumber,
        locality: n.locality ?? null,
        region: n.region ?? null,
        isoCountry: n.isoCountry || countryCode,
        capabilities: n.capabilities,
        monthlyCostUsd: countryMeta.monthlyUsd,
      })),
    });
  } catch (error) {
    const rawMsg = error instanceof Error ? error.message : 'Failed to search available numbers';
    const friendly =
      /regulatory|bundle|address|21614|21649/i.test(rawMsg)
        ? 'That country requires a local carrier regulatory bundle before provisioning. Try United States (+1) or Canada (+1) for instant activation.'
        : rawMsg;
    const status = /not configured|credentials/i.test(rawMsg) ? 503 : 502;
    return NextResponse.json({ error: friendly }, { status });
  }
}
