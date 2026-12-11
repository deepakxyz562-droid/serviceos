import { NextRequest, NextResponse } from 'next/server';
import { requireApiKey } from '@/lib/api-key-auth';
import { db } from '@/lib/db';
import { recordCustomEvent } from '@/lib/whatsapp/campaign-engine';

/**
 * GET /api/v1/events — Read recent custom events (`x-api-key`, scope: `events:read`)
 * POST /api/v1/events — Track custom event + campaign conversion (`x-api-key`, scope: `events:write`)
 */
export async function GET(request: NextRequest) {
  const [apiUser, errorRes] = await requireApiKey(request, 'events:read');
  if (errorRes || !apiUser) return errorRes!;
  if (!apiUser.tenantId) {
    return NextResponse.json({ error: 'API key has no associated tenant' }, { status: 400 });
  }

  const eventName = request.nextUrl.searchParams.get('eventName')?.trim();
  const events = await db.timelineEvent.findMany({
    where: {
      tenantId: apiUser.tenantId,
      eventType: eventName ? `custom:${eventName}` : { startsWith: 'custom:' },
    },
    orderBy: { createdAt: 'desc' },
    take: 50,
  });

  return NextResponse.json({ events });
}

export async function POST(request: NextRequest) {
  const [apiUser, errorRes] = await requireApiKey(request, 'events:write');
  if (errorRes || !apiUser) return errorRes!;
  if (!apiUser.tenantId) {
    return NextResponse.json({ error: 'API key has no associated tenant' }, { status: 400 });
  }

  const body = await request.json().catch(() => null);
  const eventName = String(body?.eventName || '').trim();
  if (!eventName) {
    return NextResponse.json({ error: 'eventName is required' }, { status: 400 });
  }

  const event = await recordCustomEvent({
    tenantId: apiUser.tenantId,
    eventName,
    customerId: typeof body?.customerId === 'string' ? body.customerId : null,
    customerPhone: typeof body?.customerPhone === 'string' ? body.customerPhone : null,
    customerEmail: typeof body?.customerEmail === 'string' ? body.customerEmail : null,
    metadata: body?.metadata && typeof body.metadata === 'object' ? body.metadata : undefined,
    actorId: apiUser.userId,
    actorName: `api_key:${apiUser.apiKeyId}`,
  });

  return NextResponse.json({ success: true, event }, { status: 201 });
}
