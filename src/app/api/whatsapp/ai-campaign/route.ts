import { NextRequest, NextResponse } from 'next/server';
import { getAuthUser } from '@/lib/auth';
import { db } from '@/lib/db';
import { callAI } from '@/lib/ai-client';

export const dynamic = 'force-dynamic';

/**
 * POST /api/whatsapp/ai-campaign
 * Generates a ready-to-send WhatsApp campaign draft (title, message, suggested coupon code,
 * and recommended audience) from a 1-line business goal.
 */
export async function POST(request: NextRequest) {
  const user = await getAuthUser(request);
  if (!user?.tenantId || user.role === 'customer') {
    return NextResponse.json({ error: 'Workspace authentication required' }, { status: 401 });
  }

  try {
    const body = (await request.json().catch(() => ({}))) as {
      goal?: string;
      couponCode?: string;
    };
    const goal = (body.goal || '').trim();
    if (!goal) {
      return NextResponse.json({ error: 'Campaign goal is required' }, { status: 400 });
    }

    const brand = await db.brandProfile
      .findUnique({
        where: { tenantId: user.tenantId },
        select: { businessName: true, industry: true },
      })
      .catch(() => null);
    const bizName = brand?.businessName || 'Our Business';
    const coupon = (body.couponCode || '').trim().toUpperCase() || null;

    let title = goal.slice(0, 60);
    let message = `Hi {{name}}! Special update from ${bizName}: ${goal}.${coupon ? ` Use code *${coupon}* to claim!` : ''} Reply YES to book or learn more.`;
    let audience = 'all_contacts';

    try {
      const aiRes = await callAI(
        [
          {
            role: 'system',
            content:
              'You are a WhatsApp marketing copywriter. Return JSON only with keys: title, message, audience (one of: all_contacts, new_leads, inactive_30d, vip). Keep message under 350 chars with {{name}} placeholder.',
          },
          {
            role: 'user',
            content: `Business: ${bizName} (${brand?.industry || 'Local Business'}). Goal: ${goal}.${coupon ? ` Coupon Code: ${coupon}.` : ''}`,
          },
        ],
        { maxTokens: 300, temperature: 0.6 },
      );
      const rawText = (aiRes?.content || '').trim();
      const jsonMatch = rawText.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        const parsed = JSON.parse(jsonMatch[0]);
        if (typeof parsed.title === 'string' && parsed.title.trim()) title = parsed.title.trim();
        if (typeof parsed.message === 'string' && parsed.message.trim()) message = parsed.message.trim();
        if (typeof parsed.audience === 'string' && parsed.audience.trim()) audience = parsed.audience.trim();
      }
    } catch {
      // Deterministic fallback already populated above
    }

    return NextResponse.json({
      title,
      message,
      audience,
      couponCode: coupon,
    });
  } catch (err) {
    console.error('[whatsapp/ai-campaign] failed:', err);
    return NextResponse.json({ error: 'Failed to generate AI campaign' }, { status: 500 });
  }
}
