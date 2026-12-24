import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { RateLimiter, applyRateLimit, rateLimitResponse } from '@/lib/rate-limit';

export const dynamic = 'force-dynamic';

const trackLimiter = new RateLimiter(15 * 60 * 1000, 120);

const ALLOWED_EVENTS = new Set([
  'seo_page_view',
  'free_tool_used',
  'cta_click',
  'signup_started',
  'subscription_converted',
]);

function cleanDim(value: unknown, maxLen = 80): string {
  return String(value ?? '')
    .replace(/[^a-zA-Z0-9/_:-]+/g, '')
    .slice(0, maxLen);
}

export async function POST(request: NextRequest) {
  const blocked = applyRateLimit(trackLimiter, request);
  if (blocked) {
    return rateLimitResponse(blocked.resetAtMs);
  }

  const body = (await request.json().catch(() => ({}))) as {
    event?: string;
    path?: string;
    toolSlug?: string;
    ref?: string;
    country?: string;
  };

  const event = String(body.event || '').trim();
  if (!ALLOWED_EVENTS.has(event)) {
    return NextResponse.json({ error: 'Unsupported conversion event' }, { status: 400 });
  }

  const today = new Date().toISOString().slice(0, 10);
  const path = cleanDim(body.path || '/', 100) || '/';
  const toolSlug = cleanDim(body.toolSlug || '', 48);
  const ref = cleanDim(body.ref || '', 32);
  const country = cleanDim(body.country || '', 16);

  const metricKey = toolSlug
    ? `bgos_seo:${event}:${toolSlug}`
    : `bgos_seo:${event}:all`;

  try {
    const existing = await db.analyticsSnapshot.findFirst({
      where: {
        date: today,
        metric: metricKey,
        tenantId: 'bgos_marketing',
      },
      select: { id: true, value: true },
    });

    if (existing) {
      await db.analyticsSnapshot.update({
        where: { id: existing.id },
        data: {
          value: existing.value + 1,
          dimensionsJson: JSON.stringify({ path, toolSlug, ref, country }),
        },
      });
    } else {
      await db.analyticsSnapshot.create({
        data: {
          date: today,
          metric: metricKey,
          value: 1,
          tenantId: 'bgos_marketing',
          dimensionsJson: JSON.stringify({ path, toolSlug, ref, country }),
        },
      });
    }
  } catch (err) {
    // Non-blocking telemetry: return 200 even if telemetry storage is unavailable in offline/dev setups.
    console.warn('[bgos/public-track] failed to persist snapshot:', err);
  }

  return NextResponse.json({ tracked: true, metric: metricKey, date: today });
}
