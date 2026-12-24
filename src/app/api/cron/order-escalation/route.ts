import { NextRequest, NextResponse } from 'next/server';
import { verifyCronAuth } from '@/lib/cron-auth';
import { runOrderDeskEscalationSweep } from '@/lib/whatsapp/order-desk-dispatch';

export const runtime = 'nodejs';

/**
 * POST /api/cron/order-escalation
 * Escalates unaccepted pending orders older than tenant's `escalationMinutes`
 * (default 5 min) to the next on-duty staff member + alerts the business owner.
 */
export async function POST(request: NextRequest) {
  const auth = verifyCronAuth(request);
  if (!auth.ok) return auth.response;

  try {
    const res = await runOrderDeskEscalationSweep();
    return NextResponse.json({
      success: true,
      ...res,
      ranAt: new Date().toISOString(),
    });
  } catch (err) {
    console.error('[cron/order-escalation] error:', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Order escalation sweep failed' },
      { status: 500 },
    );
  }
}

export async function GET(request: NextRequest) {
  return POST(request);
}
