import { NextResponse } from 'next/server';
import { getAuthUser } from '@/lib/auth';
import { getBgosLaunchOffer, isTenantEligibleForIntroOffer } from '@/lib/bgos-launch-offer';

export const dynamic = 'force-dynamic';

/**
 * GET /api/bgos/launch-offer
 * Returns the active BGOS anchored pricing & intro offer configuration.
 * If the caller is authenticated, also resolves first-time `introEligible`.
 */
export async function GET() {
  try {
    const [offer, authUser] = await Promise.all([
      getBgosLaunchOffer(),
      getAuthUser().catch(() => null),
    ]);
    const introEligible = authUser?.tenantId
      ? await isTenantEligibleForIntroOffer(authUser.tenantId)
      : true;

    return NextResponse.json(
      { offer: { ...offer, introEligible } },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (error) {
    console.error('[/api/bgos/launch-offer GET] Error:', error);
    return NextResponse.json({ error: 'Failed to load launch offer' }, { status: 500 });
  }
}
