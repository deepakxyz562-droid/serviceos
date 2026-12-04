import { NextRequest, NextResponse } from 'next/server';
import { getAuthUser } from '@/lib/auth';
import { db } from '@/lib/db';
import { resolveInstallCountryAndBilling } from '@/lib/bgos-billing';
import {
  applyBgosLaunchOfferRegionGate,
  getBgosLaunchOffer,
  isTenantEligibleForIntroOffer,
} from '@/lib/bgos-launch-offer';

export const dynamic = 'force-dynamic';

/**
 * GET /api/bgos/launch-offer
 * Returns the active BGOS anchored pricing & intro offer configuration gated by install region.
 * Outside India (`defaultRegion !== 'india'`), the India INR offer banner/popup/intro are disabled.
 */
export async function GET(request: NextRequest) {
  try {
    const authUser = await getAuthUser(request).catch(() => null);
    const [offer, introEligible, tenant] = await Promise.all([
      getBgosLaunchOffer(),
      authUser?.tenantId ? isTenantEligibleForIntroOffer(authUser.tenantId) : Promise.resolve(true),
      authUser?.tenantId
        ? db.tenant
            .findUnique({
              where: { id: authUser.tenantId },
              select: { country: true, phone: true, settingsJson: true },
            })
            .catch(() => null)
        : Promise.resolve(null),
    ]);

    const locationBilling = await resolveInstallCountryAndBilling({
      request,
      tenant,
    });
    const gatedOffer = applyBgosLaunchOfferRegionGate(
      { ...offer, introEligible },
      locationBilling.defaultRegion,
    );

    return NextResponse.json(
      { offer: gatedOffer, region: locationBilling.defaultRegion },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (error) {
    console.error('[/api/bgos/launch-offer GET] Error:', error);
    return NextResponse.json({ error: 'Failed to load launch offer' }, { status: 500 });
  }
}
