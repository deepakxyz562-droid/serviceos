import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getAuthUser } from '@/lib/auth';
import { getBgosPageAnalyticsSummary } from '@/lib/bgos-page-analytics';
import { normalizeCustomLinks } from '@/lib/bgos-smart-page';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const user = await getAuthUser(request);
  if (!user?.tenantId || user.role === 'customer') {
    return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
  }

  try {
    const rawDays = Number(request.nextUrl.searchParams.get('days') || '30');
    const days = rawDays === 7 ? 7 : 30;

    const tenant = await db.tenant
      .findUnique({
        where: { id: user.tenantId },
        select: { id: true, settingsJson: true },
      })
      .catch(() => null);

    if (!tenant) {
      return NextResponse.json({ error: 'Workspace not found' }, { status: 404 });
    }

    let settings: Record<string, any> = {};
    try {
      settings = tenant.settingsJson ? JSON.parse(tenant.settingsJson) : {};
    } catch {}

    const customLinks = normalizeCustomLinks(settings?.bookingPageConfig?.customLinks);
    const analytics = await getBgosPageAnalyticsSummary({
      tenantId: user.tenantId,
      days,
      customLinks,
    });

    return NextResponse.json(
      { analytics },
      { headers: { 'Cache-Control': 'private, no-store' } },
    );
  } catch (err) {
    console.error('[/api/bgos/business-page/analytics GET] failed:', err);
    return NextResponse.json({ error: 'Failed to load business page analytics' }, { status: 500 });
  }
}
