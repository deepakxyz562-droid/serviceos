import { NextRequest, NextResponse } from 'next/server';
import { getAuthUser } from '@/lib/auth';
import { applyTenantRateLimit, rateLimitResponse, tenantAiLimiter } from '@/lib/rate-limit';
import { buildVirtualCmoContext, generateVirtualCmoReply } from '@/lib/gbp/virtual-cmo';

export const dynamic = 'force-dynamic';

/**
 * GET /api/bgos/virtual-cmo
 * Returns the live business context snapshot & tailored quick prompts for the Owner Virtual CMO Copilot.
 */
export async function GET(request: NextRequest) {
  try {
    const user = await getAuthUser(request);
    if (!user || !user.tenantId) {
      return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
    }

    const context = await buildVirtualCmoContext(user.tenantId);
    return NextResponse.json({ context });
  } catch (error) {
    console.error('[api/bgos/virtual-cmo] GET failed:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to load Virtual CMO context' },
      { status: 500 },
    );
  }
}

/**
 * POST /api/bgos/virtual-cmo
 * Body: { message: string, history?: Array<{ role: 'user' | 'assistant'; content: string }>, language?: string }
 */
export async function POST(request: NextRequest) {
  try {
    const user = await getAuthUser(request);
    if (!user || !user.tenantId) {
      return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
    }

    const rl = await applyTenantRateLimit(tenantAiLimiter, user.tenantId, 'virtual-cmo');
    if (!rl.success) return rateLimitResponse(rl.resetAtMs);

    const body = (await request.json().catch(() => ({}))) as {
      message?: string;
      history?: Array<{ role: 'user' | 'assistant'; content: string }>;
      language?: string;
    };

    const message = String(body.message || '').trim();
    if (!message) {
      return NextResponse.json({ error: 'Please enter a question for your Virtual CMO.' }, { status: 400 });
    }

    const result = await generateVirtualCmoReply({
      tenantId: user.tenantId,
      message,
      history: body.history,
      language: body.language,
    });

    return NextResponse.json(result);
  } catch (error) {
    console.error('[api/bgos/virtual-cmo] POST failed:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Virtual CMO chat failed' },
      { status: 500 },
    );
  }
}
