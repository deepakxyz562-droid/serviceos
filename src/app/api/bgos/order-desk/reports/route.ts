import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getAuthUser } from '@/lib/auth';
import { computeOrderDeskEodSummary, extractOrderFromLead, isProductOrderLead } from '@/lib/bgos-orders';
import { parseBgosProducts } from '@/lib/bgos-store-catalog';
import { resolveCountryCode } from '@/lib/bgos-business-sanitizers';

function getIstDateString(date: Date): string {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(date);
  } catch {
    return date.toISOString().slice(0, 10);
  }
}

export async function GET(request: NextRequest) {
  const user = await getAuthUser(request);
  if (!user?.tenantId || user.role === 'customer') {
    return NextResponse.json({ error: 'Workspace authentication required' }, { status: 401 });
  }

  const period = new URL(request.url).searchParams.get('period') || 'today';
  const [tenant, rows] = await Promise.all([
    db.tenant.findUnique({
      where: { id: user.tenantId },
      select: { id: true, name: true, currency: true, country: true, address: true, phone: true, settingsJson: true },
    }),
    db.lead.findMany({
      where: { tenantId: user.tenantId, deletedAt: null },
      select: {
        id: true,
        title: true,
        name: true,
        phone: true,
        status: true,
        value: true,
        description: true,
        address: true,
        serviceType: true,
        tagsJson: true,
        lineItemsJson: true,
        notesJson: true,
        createdAt: true,
        updatedAt: true,
      },
      orderBy: { createdAt: 'desc' },
      take: 500,
    }),
  ]);

  if (!tenant) {
    return NextResponse.json({ error: 'Tenant not found' }, { status: 404 });
  }

  const currency = tenant.currency || (tenant.country === 'IN' ? 'INR' : 'USD');
  const country = resolveCountryCode(tenant);
  const allOrders = rows
    .filter((r) => isProductOrderLead(r))
    .map((r) => extractOrderFromLead(r, currency, country));

  const todayStr = getIstDateString(new Date());
  const yestStr = getIstDateString(new Date(Date.now() - 24 * 60 * 60 * 1000));
  const weekCutoffMs = Date.now() - 7 * 24 * 60 * 60 * 1000;

  const filtered = allOrders.filter((o) => {
    if (period === 'yesterday') return getIstDateString(new Date(o.createdAt)) === yestStr;
    if (period === 'week') return new Date(o.createdAt).getTime() >= weekCutoffMs;
    if (period === 'all') return true;
    return getIstDateString(new Date(o.createdAt)) === todayStr;
  });

  let settings: Record<string, any> = {};
  try {
    settings = tenant.settingsJson ? JSON.parse(tenant.settingsJson) : {};
  } catch {}
  const products = parseBgosProducts(settings);

  const summary = computeOrderDeskEodSummary(filtered, products);

  return NextResponse.json({
    ok: true,
    period,
    currency,
    businessName: tenant.name,
    summary,
  });
}
