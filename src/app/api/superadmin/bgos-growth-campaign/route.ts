import { NextRequest, NextResponse } from 'next/server';
import { getAuthUser } from '@/lib/auth';
import { isSuperAdminRequest } from '@/lib/admin-auth';
import {
  getGrowthCampaignDashboard,
  getOrCreateGrowthCampaign,
  runBgosGrowthCampaignTick,
  sendBgosGrowthTestEmail,
  updateGrowthCampaignConfig,
} from '@/lib/bgos/growth-campaign';
import { inspectOrRegisterSesDomain } from '@/lib/outreach/ses-domain';

export const dynamic = 'force-dynamic';

/**
 * GET /api/superadmin/bgos-growth-campaign
 * Returns dashboard state, stats, segment breakdown, sequence config, active EmailProviders,
 * and live AWS SES verification state for tryfieseros.io.
 */
export async function GET(request: NextRequest) {
  const auth = await getAuthUser();
  if (!auth) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (!(await isSuperAdminRequest())) {
    return NextResponse.json({ error: 'Forbidden — SuperAdmin access required' }, { status: 403 });
  }

  try {
    const campaign = await getOrCreateGrowthCampaign(auth.id);
    const domain = request.nextUrl.searchParams.get('domain') || 'tryfieseros.io';

    const [dashboard, sesStatus] = await Promise.all([
      getGrowthCampaignDashboard(campaign.id),
      inspectOrRegisterSesDomain(domain, { createIfMissing: false }).catch((err) => ({
        error: err instanceof Error ? err.message : 'SES status unavailable',
      })),
    ]);

    return NextResponse.json(
      {
        ...dashboard,
        sesDomain: sesStatus,
      },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to load BGOS growth campaign' },
      { status: 500 },
    );
  }
}

/**
 * PUT /api/superadmin/bgos-growth-campaign
 * Updates campaign settings (pilotLimit, dailyLimit, batchSize, sender identity,
 * subjects, banner image URL, permission confirmation, status).
 */
export async function PUT(request: NextRequest) {
  const auth = await getAuthUser();
  if (!auth) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (!(await isSuperAdminRequest())) {
    return NextResponse.json({ error: 'Forbidden — SuperAdmin access required' }, { status: 403 });
  }

  try {
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const campaign = await getOrCreateGrowthCampaign(auth.id);

    await updateGrowthCampaignConfig(campaign.id, body as any);
    const dashboard = await getGrowthCampaignDashboard(campaign.id);

    return NextResponse.json(dashboard);
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to update campaign settings' },
      { status: 400 },
    );
  }
}

/**
 * POST /api/superadmin/bgos-growth-campaign
 * Actions:
 *   - { action: 'send_test', toEmail, step, businessName?, city?, category? }
 *   - { action: 'run_tick', maxBatch? }
 *   - { action: 'reset_pilot' } -> pauses campaign & restores default 500 pilot cap
 */
export async function POST(request: NextRequest) {
  const auth = await getAuthUser();
  if (!auth) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (!(await isSuperAdminRequest())) {
    return NextResponse.json({ error: 'Forbidden — SuperAdmin access required' }, { status: 403 });
  }

  try {
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const action = String(body.action || '');
    const campaign = await getOrCreateGrowthCampaign(auth.id);

    if (action === 'send_test') {
      const rawStep = Number(body.step || 1);
      const step = (rawStep >= 1 && rawStep <= 5 ? rawStep : 1) as 1 | 2 | 3 | 4 | 5;
      const result = await sendBgosGrowthTestEmail({
        campaignId: campaign.id,
        toEmail: String(body.toEmail || ''),
        step,
        businessName: typeof body.businessName === 'string' ? body.businessName : undefined,
        city: typeof body.city === 'string' ? body.city : undefined,
        category: typeof body.category === 'string' ? body.category : undefined,
      });
      return NextResponse.json(result);
    }

    if (action === 'run_tick') {
      const maxBatch = typeof body.maxBatch === 'number' ? body.maxBatch : undefined;
      const result = await runBgosGrowthCampaignTick({
        campaignId: campaign.id,
        maxBatch,
        forceRun: Boolean(body.forceRun),
        retryFailed: Boolean(body.retryFailed),
        advanceScheduledNow: Boolean(body.advanceScheduledNow),
      });
      const dashboard = await getGrowthCampaignDashboard(campaign.id);
      return NextResponse.json({ tick: result, ...dashboard });
    }

    if (action === 'reset_pilot') {
      await updateGrowthCampaignConfig(campaign.id, {
        status: 'paused',
        pilotLimit: 100000,
        dailyLimit: 500,
        autoPausedReason: null,
      });
      const dashboard = await getGrowthCampaignDashboard(campaign.id);
      return NextResponse.json(dashboard);
    }

    return NextResponse.json({ error: `Unknown action: ${action}` }, { status: 400 });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Campaign action failed' },
      { status: 400 },
    );
  }
}
