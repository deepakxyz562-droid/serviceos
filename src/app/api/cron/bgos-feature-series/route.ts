import { NextRequest, NextResponse } from 'next/server';
import { verifyCronAuth } from '@/lib/cron-auth';
import {
  runBgosFeatureSeriesBatch,
  runBgosWhatsNewBroadcastBatch,
} from '@/lib/emails/bgos/feature-series';

export const dynamic = 'force-dynamic';

/**
 * POST / GET /api/cron/bgos-feature-series
 * Sends at most 1 "Meet BGOS X/10" daily feature playbook email per tenant
 * (24h spacing, ordered Day 1 -> Day 10).
 *
 * Optional query params:
 *   ?dryRun=1       → inspect decisions without sending email or logging
 *   ?limit=200      → cap tenants evaluated
 *   ?tenantId=...   → evaluate a single tenant
 *   ?mode=whats_new → send the latest (or ?slug=...) "New in BGOS" release digest
 */
async function handleRequest(request: NextRequest) {
  try {
    const auth = verifyCronAuth(request);
    if (!auth.ok) return auth.response;

    const { searchParams } = new URL(request.url);
    const dryRun = searchParams.get('dryRun') === '1' || searchParams.get('dryRun') === 'true';
    const rawLimit = parseInt(searchParams.get('limit') || '200', 10);
    const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(rawLimit, 1000) : 200;
    const tenantIdFilter = searchParams.get('tenantId') || undefined;
    const mode = searchParams.get('mode') || 'feature_series';
    const slug = searchParams.get('slug') || undefined;

    if (mode === 'whats_new') {
      const report = await runBgosWhatsNewBroadcastBatch({
        slug,
        dryRun,
        limit,
        tenantIdFilter,
      });
      return NextResponse.json({ success: true, mode, ...report });
    }

    const report = await runBgosFeatureSeriesBatch({
      dryRun,
      limit,
      tenantIdFilter,
    });

    return NextResponse.json({
      success: true,
      mode: 'feature_series',
      ...report,
    });
  } catch (error) {
    console.error('[cron/bgos-feature-series] Failed:', error);
    return NextResponse.json(
      {
        error: 'BGOS feature-series cron failed',
        details: error instanceof Error ? error.message : String(error),
      },
      { status: 500 },
    );
  }
}

export async function POST(request: NextRequest) {
  return handleRequest(request);
}

export async function GET(request: NextRequest) {
  return handleRequest(request);
}
