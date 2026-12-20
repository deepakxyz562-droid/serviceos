import { NextRequest, NextResponse } from 'next/server';
import { getAuthUser } from '@/lib/auth';
import {
  getWhatsappReferralConfig,
  saveWhatsappReferralConfig,
} from '@/lib/whatsapp/referrals';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const user = await getAuthUser(request);
  if (!user?.tenantId || user.role === 'customer') {
    return NextResponse.json({ error: 'Workspace authentication required' }, { status: 401 });
  }

  try {
    const config = await getWhatsappReferralConfig(user.tenantId);
    return NextResponse.json(config);
  } catch (err) {
    console.error('[whatsapp/referrals] GET failed:', err);
    return NextResponse.json({ error: 'Failed to load referral config' }, { status: 500 });
  }
}

export async function PATCH(request: NextRequest) {
  const user = await getAuthUser(request);
  if (!user?.tenantId || user.role === 'customer') {
    return NextResponse.json({ error: 'Workspace authentication required' }, { status: 401 });
  }

  try {
    const body = (await request.json().catch(() => ({}))) as {
      enabled?: boolean;
      rewardText?: string;
      inviteMessage?: string;
    };
    const updated = await saveWhatsappReferralConfig(user.tenantId, body);
    return NextResponse.json(updated);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to update referral config';
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
