import { NextRequest, NextResponse } from 'next/server';
import { getAuthUser } from '@/lib/auth';
import { isSuperAdminRequest } from '@/lib/admin-auth';
import {
  type FieserosAudienceFilters,
  type FieserosAudienceSourceType,
  getGrowthCampaignDashboard,
  getOrCreateGrowthCampaign,
  importFieserosAudienceToCampaign,
  listFieserosMarketplaceAudience,
  sendToSelectedFieserosRecipients,
} from '@/lib/bgos/growth-campaign';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

function parseFiltersFromSearchParams(sp: URLSearchParams, campaignId: string): FieserosAudienceFilters {
  const regionRaw = sp.get('region') || 'all';
  const region: 'all' | 'international' | 'india' =
    regionRaw === 'international' || regionRaw === 'india' ? regionRaw : 'all';

  const sourceRaw = sp.get('source') || 'all';
  const validSources = new Set([
    'claimed_owner',
    'unclaimed_listing',
    'registered_user',
    'customer_user',
  ]);
  const source: 'all' | FieserosAudienceSourceType = validSources.has(sourceRaw)
    ? (sourceRaw as FieserosAudienceSourceType)
    : 'all';

  return {
    campaignId,
    search: sp.get('search') || '',
    region,
    source,
    includeCustomerUsers: sp.get('includeCustomers') === '1',
    hideBgosUsers: sp.get('hideBgos') !== '0',
    hideAlreadyImported: sp.get('hideImported') === '1',
    hideSuppressed: sp.get('hideSuppressed') !== '0',
    page: Number(sp.get('page') || 1) || 1,
    limit: Number(sp.get('limit') || 50) || 50,
  };
}

/**
 * GET /api/superadmin/bgos-growth-campaign/fieseros-users
 * Returns paginated existing Fieseros Marketplace business/user emails with filters
 * and eligibility indicators so the admin can review, queue, or send immediately.
 */
export async function GET(request: NextRequest) {
  const auth = await getAuthUser();
  if (!auth) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (!(await isSuperAdminRequest())) {
    return NextResponse.json({ error: 'Forbidden — SuperAdmin access required' }, { status: 403 });
  }

  try {
    const campaign = await getOrCreateGrowthCampaign(auth.id);
    const filters = parseFiltersFromSearchParams(request.nextUrl.searchParams, campaign.id);
    const result = await listFieserosMarketplaceAudience(filters);

    return NextResponse.json(result, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : 'Failed to load Fieseros Marketplace user emails',
      },
      { status: 500 },
    );
  }
}

/**
 * POST /api/superadmin/bgos-growth-campaign/fieseros-users
 * Actions:
 *   - { action: 'import_selected', emails: string[] }
 *   - { action: 'import_filtered', filters?: FieserosAudienceFilters }
 *   - { action: 'send_selected_now', emails: string[], step?: 1|2|3|4|5 }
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

    if (action === 'import_selected') {
      const emails = Array.isArray(body.emails) ? body.emails.map(String) : [];
      if (emails.length === 0) {
        return NextResponse.json(
          { error: 'Select at least one Fieseros email address to import.' },
          { status: 400 },
        );
      }
      const summary = await importFieserosAudienceToCampaign({
        campaignId: campaign.id,
        emails,
        filters: { includeCustomerUsers: true },
      });
      const dashboard = await getGrowthCampaignDashboard(campaign.id);
      return NextResponse.json({ ok: true, summary, dashboard });
    }

    if (action === 'import_filtered') {
      const rawFilters =
        body.filters && typeof body.filters === 'object'
          ? (body.filters as Record<string, unknown>)
          : {};
      const filters: FieserosAudienceFilters = {
        campaignId: campaign.id,
        search: typeof rawFilters.search === 'string' ? rawFilters.search : '',
        region:
          rawFilters.region === 'international' || rawFilters.region === 'india'
            ? rawFilters.region
            : 'all',
        source:
          typeof rawFilters.source === 'string'
            ? (rawFilters.source as FieserosAudienceFilters['source'])
            : 'all',
        includeCustomerUsers: Boolean(rawFilters.includeCustomerUsers),
        hideBgosUsers: rawFilters.hideBgosUsers !== false,
        hideAlreadyImported: Boolean(rawFilters.hideAlreadyImported),
        hideSuppressed: rawFilters.hideSuppressed !== false,
      };
      const summary = await importFieserosAudienceToCampaign({
        campaignId: campaign.id,
        filters,
      });
      const dashboard = await getGrowthCampaignDashboard(campaign.id);
      return NextResponse.json({ ok: true, summary, dashboard });
    }

    if (action === 'send_selected_now') {
      const emails = Array.isArray(body.emails) ? body.emails.map(String) : [];
      const rawStep = Number(body.step || 1);
      const step = (rawStep >= 1 && rawStep <= 5 ? rawStep : 1) as 1 | 2 | 3 | 4 | 5;
      const sendResult = await sendToSelectedFieserosRecipients({
        campaignId: campaign.id,
        emails,
        step,
      });
      const dashboard = await getGrowthCampaignDashboard(campaign.id);
      return NextResponse.json({ ...sendResult, dashboard });
    }

    return NextResponse.json({ error: `Unknown action: ${action}` }, { status: 400 });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Fieseros user action failed' },
      { status: 400 },
    );
  }
}
