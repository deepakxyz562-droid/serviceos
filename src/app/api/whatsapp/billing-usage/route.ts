import { NextRequest, NextResponse } from 'next/server';
import { getAuthUser } from '@/lib/auth';
import {
  getWhatsappBillingUsage,
  saveWhatsappBillingMode,
  type WhatsAppBillingMode,
} from '@/lib/whatsapp/billing-usage';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const user = await getAuthUser(request);
  if (!user?.tenantId || user.role === 'customer') {
    return NextResponse.json({ error: 'Workspace authentication required' }, { status: 401 });
  }

  try {
    const summary = await getWhatsappBillingUsage(user.tenantId);
    return NextResponse.json(summary);
  } catch (err) {
    console.error('[whatsapp/billing-usage] GET failed:', err);
    return NextResponse.json({ error: 'Failed to load WhatsApp billing usage' }, { status: 500 });
  }
}

export async function PATCH(request: NextRequest) {
  const user = await getAuthUser(request);
  if (!user?.tenantId || user.role === 'customer') {
    return NextResponse.json({ error: 'Workspace authentication required' }, { status: 401 });
  }

  try {
    const body = (await request.json().catch(() => ({}))) as {
      billingMode?: WhatsAppBillingMode;
    };
    if (!body.billingMode) {
      return NextResponse.json({ error: 'billingMode is required' }, { status: 400 });
    }
    const summary = await saveWhatsappBillingMode(user.tenantId, body.billingMode);
    return NextResponse.json(summary);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to update billing mode';
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
