import { NextRequest, NextResponse } from 'next/server';
import {
  generateCustomerPositiveReview,
  resolveCustomerReviewContext,
} from '@/lib/reviews/generate-customer-review';
import {
  apiLimiter,
  applyTenantRateLimit,
  getClientIp,
  tenantAiLimiter,
} from '@/lib/rate-limit';
import { logActivity } from '@/lib/activity-log';

export const dynamic = 'force-dynamic';

/**
 * POST /api/reviews/ai-write
 * Public, rate-limited endpoint powering the 1-tap "Rewrite" button and
 * copy telemetry on `/r/[code]` (Zero-Question 5★ AI Review QR page).
 */
export async function POST(request: NextRequest) {
  try {
    const ip = getClientIp(request);
    const ipCheck = apiLimiter.check(`review_qr_ip:${ip}`);
    if (!ipCheck.success) {
      return NextResponse.json(
        { error: 'Too many requests. Please try again in a moment.' },
        { status: 429 },
      );
    }

    const body = (await request.json().catch(() => ({}))) as {
      code?: string;
      previousText?: string;
      action?: 'rewrite' | 'log_copy';
    };

    const code = typeof body.code === 'string' ? body.code.trim() : '';
    if (!code) {
      return NextResponse.json({ error: 'Review QR code is required' }, { status: 400 });
    }

    const ctx = await resolveCustomerReviewContext(code);
    if (!ctx) {
      return NextResponse.json({ error: 'Business review page not found' }, { status: 404 });
    }

    if (body.action === 'log_copy') {
      try {
        await logActivity({
          tenantId: ctx.tenantId,
          actorName: 'QR Customer',
          actorType: 'system',
          action: 'review_qr_copy',
          entityType: 'review_qr',
          entityId: ctx.tenantId,
          entityName: ctx.businessName,
          description: 'Customer copied AI pre-written 5-star review to post on Google.',
        });
      } catch {
        /* non-fatal analytics log */
      }
      return NextResponse.json({ ok: true });
    }

    const previousText =
      typeof body.previousText === 'string' ? body.previousText.trim() : undefined;

    const rl = await applyTenantRateLimit(
      tenantAiLimiter,
      ctx.tenantId,
      'review_qr_ai_write',
      60_000,
      30,
    ).catch(() => ({ success: false }));

    const generated = await generateCustomerPositiveReview(ctx, {
      seed: `${Date.now()}_${Math.random()}`,
      previousText,
      timeoutMs: 3200,
      skipAi: !rl.success,
    });

    return NextResponse.json({
      ok: true,
      reviewText: generated.reviewText,
      source: generated.source,
    });
  } catch (err) {
    console.error('[POST /api/reviews/ai-write] Error:', err);
    return NextResponse.json(
      { error: 'Could not generate review right now.' },
      { status: 500 },
    );
  }
}
