import { NextRequest, NextResponse } from 'next/server';
import { getAuthUser } from '@/lib/auth';
import {
  listWhatsappDripCampaigns,
  saveWhatsappDripCampaign,
  type WhatsappDripCampaign,
  type WhatsappDripStep,
} from '@/lib/whatsapp/drip-campaigns';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const user = await getAuthUser(request);
  if (!user?.tenantId || user.role === 'customer') {
    return NextResponse.json({ error: 'Workspace authentication required' }, { status: 401 });
  }

  try {
    const data = await listWhatsappDripCampaigns(user.tenantId);
    return NextResponse.json(data);
  } catch (err) {
    console.error('[whatsapp/drips] GET failed:', err);
    return NextResponse.json({ error: 'Failed to load drip campaigns' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  const user = await getAuthUser(request);
  if (!user?.tenantId || user.role === 'customer') {
    return NextResponse.json({ error: 'Workspace authentication required' }, { status: 401 });
  }

  try {
    const body = (await request.json().catch(() => ({}))) as {
      id?: string;
      name?: string;
      trigger?: WhatsappDripCampaign['trigger'];
      enabled?: boolean;
      steps?: WhatsappDripStep[];
    };
    const saved = await saveWhatsappDripCampaign(user.tenantId, body);
    return NextResponse.json({ campaign: saved });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to save drip campaign';
    return NextResponse.json({ error: message }, { status: 400 });
  }
}

export async function PATCH(request: NextRequest) {
  return POST(request);
}
