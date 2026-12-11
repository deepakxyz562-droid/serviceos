import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getAuthUser } from '@/lib/auth';
import { recordCustomEvent } from '@/lib/whatsapp/campaign-engine';

export const dynamic = 'force-dynamic';

/**
 * GET /api/events — List custom events tracked in this workspace/tenant
 */
export async function GET(request: NextRequest) {
  const user = await getAuthUser();
  if (!user?.tenantId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const eventName = request.nextUrl.searchParams.get('eventName')?.trim();
  const events = await db.timelineEvent.findMany({
    where: {
      tenantId: user.tenantId,
      eventType: eventName ? `custom:${eventName}` : { startsWith: 'custom:' },
    },
    orderBy: { createdAt: 'desc' },
    take: 100,
  });
  return NextResponse.json({ events });
}

/**
 * POST /api/events — Record a custom conversion/funnel event for a customer/lead
 */
export async function POST(request: NextRequest) {
  const user = await getAuthUser();
  if (!user?.tenantId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const body = await request.json().catch(() => ({}));
  const eventName = String(body.eventName || '').trim();
  if (!eventName) {
    return NextResponse.json({ error: 'eventName is required' }, { status: 400 });
  }

  const event = await recordCustomEvent({
    tenantId: user.tenantId,
    eventName,
    customerId: typeof body.customerId === 'string' ? body.customerId : null,
    customerPhone: typeof body.customerPhone === 'string' ? body.customerPhone : null,
    customerEmail: typeof body.customerEmail === 'string' ? body.customerEmail : null,
    metadata: body.metadata && typeof body.metadata === 'object' ? body.metadata : undefined,
    actorId: user.id,
    actorName: user.name || user.email,
  });

  return NextResponse.json({ success: true, event }, { status: 201 });
}
