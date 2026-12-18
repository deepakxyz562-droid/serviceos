import { NextRequest, NextResponse } from 'next/server';
import { getAuthUser } from '@/lib/auth';
import {
  getWhatsappGrowthControls,
  saveWhatsappGrowthControls,
  type WhatsappQualificationConfig,
} from '@/lib/whatsapp/lead-qualifier';

export async function GET(request: NextRequest) {
  const user = await getAuthUser(request);
  if (!user?.tenantId || user.role === 'customer') {
    return NextResponse.json({ error: 'Workspace authentication required' }, { status: 401 });
  }

  try {
    const controls = await getWhatsappGrowthControls(user.tenantId);
    return NextResponse.json(controls);
  } catch (err) {
    console.error('[bgos/whatsapp-growth] GET failed:', err);
    return NextResponse.json({ error: 'Failed to load WhatsApp growth settings' }, { status: 500 });
  }
}

export async function PATCH(request: NextRequest) {
  const user = await getAuthUser(request);
  if (!user?.tenantId || user.role === 'customer') {
    return NextResponse.json({ error: 'Workspace authentication required' }, { status: 401 });
  }

  try {
    const body = (await request.json().catch(() => ({}))) as {
      qualification?: Partial<WhatsappQualificationConfig>;
      locationButtonEnabled?: boolean;
      locationUrl?: string | null;
      address?: string | null;
      leadAutoWelcome?: { enabled?: boolean; sendBrochure?: boolean };
      followUpEnabled?: boolean;
    };

    const updated = await saveWhatsappGrowthControls(user.tenantId, body);
    return NextResponse.json(updated);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to update WhatsApp growth settings';
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
