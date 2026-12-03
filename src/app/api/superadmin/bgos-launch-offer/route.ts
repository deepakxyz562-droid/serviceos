import { NextRequest, NextResponse } from 'next/server';
import { getAuthUser } from '@/lib/auth';
import { isSuperAdminRequest } from '@/lib/admin-auth';
import {
  getBgosLaunchOffer,
  saveBgosLaunchOffer,
  type BgosLaunchOfferConfig,
} from '@/lib/bgos-launch-offer';

export const dynamic = 'force-dynamic';

/**
 * GET /api/superadmin/bgos-launch-offer
 * Reads the current BGOS anchored pricing & intro trial offer configuration.
 */
export async function GET() {
  const auth = await getAuthUser();
  if (!auth) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  if (!(await isSuperAdminRequest())) {
    return NextResponse.json({ error: 'Forbidden — SuperAdmin access required' }, { status: 403 });
  }

  const offer = await getBgosLaunchOffer();
  return NextResponse.json({ offer }, { headers: { 'Cache-Control': 'no-store' } });
}

/**
 * PUT /api/superadmin/bgos-launch-offer
 * Updates the BGOS anchored pricing, intro offer, and in-app banner/pop-up config.
 */
export async function PUT(request: NextRequest) {
  const auth = await getAuthUser();
  if (!auth) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  if (!(await isSuperAdminRequest())) {
    return NextResponse.json({ error: 'Forbidden — SuperAdmin access required' }, { status: 403 });
  }

  try {
    const body = (await request.json().catch(() => ({}))) as Partial<BgosLaunchOfferConfig>;
    const updated = await saveBgosLaunchOffer(body);
    return NextResponse.json({ success: true, offer: updated });
  } catch (error) {
    console.error('[/api/superadmin/bgos-launch-offer PUT] Error:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to save launch offer' },
      { status: 500 },
    );
  }
}
