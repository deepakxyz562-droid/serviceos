import { NextRequest, NextResponse } from 'next/server';
import { getAuthUser } from '@/lib/auth';
import { isSuperAdminRequest } from '@/lib/admin-auth';
import {
  getGrowthCampaignDashboard,
  getOrCreateGrowthCampaign,
  importGrowthCsvRecipients,
  normalizeGrowthRows,
  parseBgosGrowthCsvText,
} from '@/lib/bgos/growth-campaign';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/**
 * POST /api/superadmin/bgos-growth-campaign/import
 * Supports:
 *   1. multipart/form-data with a `.csv` `file` field (up to ~25MB CSV)
 *   2. application/json with `{ csvText: string }` or `{ rows: Array<Record<string, unknown>> }`
 *
 * Designed so the SuperAdmin UI can also upload 100,000+ rows reliably in chunked batches.
 */
export async function POST(request: NextRequest) {
  const auth = await getAuthUser();
  if (!auth) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (!(await isSuperAdminRequest())) {
    return NextResponse.json({ error: 'Forbidden — SuperAdmin access required' }, { status: 403 });
  }

  try {
    const campaign = await getOrCreateGrowthCampaign(auth.id);
    const contentType = request.headers.get('content-type') || '';

    let parsed;
    if (contentType.includes('multipart/form-data')) {
      const formData = await request.formData();
      const file = (formData as unknown as { get: (name: string) => unknown }).get('file');
      if (!file || typeof file === 'string' || typeof (file as Blob).text !== 'function') {
        return NextResponse.json({ error: 'CSV file is required.' }, { status: 400 });
      }
      const csvText = await (file as Blob).text();
      parsed = parseBgosGrowthCsvText(csvText);
    } else {
      const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
      if (typeof body.csvText === 'string') {
        parsed = parseBgosGrowthCsvText(body.csvText);
      } else if (Array.isArray(body.rows)) {
        parsed = normalizeGrowthRows(body.rows as Array<Record<string, unknown>>);
      } else {
        return NextResponse.json(
          { error: 'Provide either multipart file, csvText, or rows array.' },
          { status: 400 },
        );
      }
    }

    const summary = await importGrowthCsvRecipients(campaign.id, parsed);
    const includeDashboard = request.nextUrl.searchParams.get('summaryOnly') !== '1';
    if (!includeDashboard) {
      return NextResponse.json({ ok: true, summary });
    }

    const dashboard = await getGrowthCampaignDashboard(campaign.id);
    return NextResponse.json({ ok: true, summary, ...dashboard });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to import CSV contacts' },
      { status: 400 },
    );
  }
}
