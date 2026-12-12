import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { RateLimiter, applyRateLimit, rateLimitResponse } from '@/lib/rate-limit';

export const dynamic = 'force-dynamic';

const newsletterLimiter = new RateLimiter(15 * 60 * 1000, 20);
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/i;

export async function POST(request: NextRequest) {
  const blocked = applyRateLimit(newsletterLimiter, request);
  if (blocked) {
    return rateLimitResponse(blocked.resetAtMs);
  }

  const body = (await request.json().catch(() => ({}))) as {
    email?: string;
    source?: string;
    region?: string;
    businessName?: string;
  };

  const email = (body.email || '').trim().toLowerCase().slice(0, 160);
  if (!EMAIL_RE.test(email)) {
    return NextResponse.json({ error: 'Please enter a valid email address.' }, { status: 400 });
  }

  const sourceTag = (body.source || 'bgos_landing_newsletter').trim().slice(0, 64);
  const regionTag = body.region === 'international' ? 'international' : 'india';
  const bizName = (body.businessName || '').trim().slice(0, 100);

  try {
    const existing = await db.lead.findFirst({
      where: {
        email,
        source: 'bgos_newsletter',
        deletedAt: null,
      },
      select: { id: true },
    });

    if (existing) {
      return NextResponse.json({
        success: true,
        alreadySubscribed: true,
        message: 'You are already subscribed to Weekly Local SEO Tips from BGOS!',
      });
    }

    await db.lead.create({
      data: {
        name: bizName || email.split('@')[0] || 'BGOS Subscriber',
        phone: 'newsletter',
        email,
        source: 'bgos_newsletter',
        status: 'new',
        priority: 'medium',
        title: 'BGOS Weekly Local SEO Newsletter',
        description: `Subscribed from ${sourceTag} (${regionTag})`,
        tagsJson: JSON.stringify(['bgos', 'newsletter', regionTag, sourceTag]),
      },
    });

    return NextResponse.json({
      success: true,
      alreadySubscribed: false,
      message: 'Subscribed! Check your inbox each week for practical Google Maps & AI review tips.',
    });
  } catch (err) {
    console.error('[bgos/newsletter] failed to save subscriber:', err);
    return NextResponse.json({ error: 'Unable to subscribe right now. Please try again.' }, { status: 500 });
  }
}
