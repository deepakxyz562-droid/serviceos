import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import {
  classifyTrafficSource,
  isValidBgosPageEventType,
  recordBgosPublicPageEvent,
} from '@/lib/bgos-page-analytics';

export const dynamic = 'force-dynamic';

const EVENT_LIMITER = new Map<string, { count: number; resetAt: number }>();
const WINDOW_MS = 60 * 1000;
const MAX_EVENTS_PER_MINUTE = 90;

function allowVisitorEvent(req: NextRequest, slug: string): boolean {
  const ip =
    req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    req.headers.get('x-real-ip') ||
    'anon';
  const key = `${slug}:${ip}`;
  const now = Date.now();

  if (EVENT_LIMITER.size > 10_000) {
    EVENT_LIMITER.clear();
  }

  const entry = EVENT_LIMITER.get(key);
  if (!entry || entry.resetAt < now) {
    EVENT_LIMITER.set(key, { count: 1, resetAt: now + WINDOW_MS });
    return true;
  }
  if (entry.count >= MAX_EVENTS_PER_MINUTE) return false;
  entry.count += 1;
  return true;
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ slug: string }> },
) {
  try {
    const { slug } = await params;
    const cleanSlug = decodeURIComponent(slug || '').trim().toLowerCase();
    if (!cleanSlug) {
      return new NextResponse(null, { status: 400 });
    }
    if (!allowVisitorEvent(req, cleanSlug)) {
      return new NextResponse(null, { status: 204 });
    }

    const body = await req.json().catch(() => null);
    const eventType = body?.eventType;
    if (!isValidBgosPageEventType(eventType)) {
      return new NextResponse(null, { status: 400 });
    }

    const tenant = await db.tenant
      .findFirst({
        where: {
          OR: [{ publicSlug: cleanSlug }, { slug: cleanSlug }, { id: cleanSlug }],
        },
        select: { id: true, suspendedAt: true },
      })
      .catch(() => null);

    if (!tenant || tenant.suspendedAt) {
      return new NextResponse(null, { status: 204 });
    }

    const source = classifyTrafficSource({
      srcParam: typeof body?.src === 'string' ? body.src : null,
      referer: req.headers.get('referer') || req.headers.get('referrer'),
    });

    await recordBgosPublicPageEvent({
      tenantId: tenant.id,
      eventType,
      source,
      linkId: typeof body?.linkId === 'string' ? body.linkId : null,
    });

    return new NextResponse(null, { status: 204 });
  } catch {
    return new NextResponse(null, { status: 204 });
  }
}
