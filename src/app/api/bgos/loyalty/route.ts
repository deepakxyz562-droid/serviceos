import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { db } from '@/lib/db';
import { getAuthUser } from '@/lib/auth';
import {
  parseLoyaltyMetadata,
  resolveBgosLoyaltyConfig,
} from '@/lib/bgos-loyalty';

const redeemSchema = z.object({
  action: z.literal('redeem'),
  customerId: z.string().min(1),
  code: z.string().min(2).max(40),
});

export async function GET() {
  const user = await getAuthUser();
  if (!user?.tenantId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const tenantId = user.tenantId;

  const tenant = await db.tenant.findUnique({
    where: { id: tenantId },
    select: { settingsJson: true },
  });
  let settings: Record<string, any> = {};
  try {
    settings = JSON.parse(tenant?.settingsJson || '{}');
  } catch {
    settings = {};
  }
  const loyaltyConfig = resolveBgosLoyaltyConfig(settings?.bookingPageConfig?.loyaltyConfig);

  const records = await db.loyaltyPoint
    .findMany({
      where: { tenantId: user.tenantId },
      orderBy: { updatedAt: 'desc' },
      take: 100,
    })
    .catch(() => []);

  const customerIds = records.map((r) => r.customerId).filter((id): id is string => Boolean(id));
  const customers = customerIds.length
    ? await db.customer
        .findMany({
          where: { tenantId: user.tenantId, id: { in: customerIds } },
          select: { id: true, name: true, phone: true },
        })
        .catch(() => [])
    : [];
  const customerMap = new Map(customers.map((c) => [c.id, c]));

  let totalVisits = 0;
  let repeatVisitors = 0;
  let regularsCount = 0;
  let lapsed14dCount = 0;
  let lapsed30dCount = 0;
  let activeCouponsCount = 0;
  let redeemedCouponsCount = 0;

  const nowMs = Date.now();
  const minReviewVisits = loyaltyConfig.reviewPromptMinVisits || 3;

  const visitors = records.map((r) => {
    const meta = parseLoyaltyMetadata(r.metadataJson);
    const visits = meta.visitCount ?? r.totalEarned ?? 0;
    const coupons = Array.isArray(meta.activeCoupons) ? meta.activeCoupons : [];
    const activeCoupons = coupons.filter((c) => c.status === 'active');
    const redeemedCount = coupons.filter((c) => c.status === 'redeemed').length;

    const lastMs = meta.lastCheckinAt ? Date.parse(meta.lastCheckinAt) : NaN;
    const daysSinceLastVisit = Number.isFinite(lastMs)
      ? Math.max(0, Math.floor((nowMs - lastMs) / 86_400_000))
      : null;
    const isRegular = visits >= minReviewVisits;
    const isLapsed14d = daysSinceLastVisit !== null && daysSinceLastVisit >= 14;
    const isLapsed30d = daysSinceLastVisit !== null && daysSinceLastVisit >= 30;

    totalVisits += visits;
    if (visits >= 2) repeatVisitors += 1;
    if (isRegular) regularsCount += 1;
    if (isLapsed14d) lapsed14dCount += 1;
    if (isLapsed30d) lapsed30dCount += 1;
    activeCouponsCount += activeCoupons.length;
    redeemedCouponsCount += Math.max(r.totalRedeemed ?? 0, redeemedCount);

    const cust = r.customerId ? customerMap.get(r.customerId) : undefined;
    return {
      customerId: r.customerId || r.id,
      name: cust?.name || 'Guest',
      phone: cust?.phone || '',
      stamps: r.points,
      stampsRequired: loyaltyConfig.stampsRequired,
      visitCount: visits,
      lastCheckinAt: meta.lastCheckinAt || null,
      daysSinceLastVisit,
      isRegular,
      isLapsed14d,
      isLapsed30d,
      activeCoupons,
    };
  });

  return NextResponse.json({
    loyaltyConfig,
    summary: {
      totalMembers: visitors.length,
      totalVisits,
      repeatVisitors,
      regularsCount,
      lapsed14dCount,
      lapsed30dCount,
      activeCouponsCount,
      redeemedCouponsCount,
    },
    visitors,
  });
}

export async function POST(req: NextRequest) {
  const user = await getAuthUser();
  if (!user?.tenantId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const tenantId = user.tenantId;

  const body = await req.json().catch(() => null);
  const parsed = redeemSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid redeem payload' }, { status: 400 });
  }

  const { customerId, code } = parsed.data;
  const lp = await db.loyaltyPoint.findFirst({
    where: { tenantId: user.tenantId, customerId },
  });
  if (!lp) {
    return NextResponse.json({ error: 'Loyalty record not found' }, { status: 404 });
  }

  const meta = parseLoyaltyMetadata(lp.metadataJson);
  const coupons = Array.isArray(meta.activeCoupons) ? [...meta.activeCoupons] : [];
  const idx = coupons.findIndex(
    (c) => c.code.toUpperCase() === code.trim().toUpperCase() && c.status === 'active',
  );
  if (idx === -1) {
    return NextResponse.json({ error: 'Active coupon code not found' }, { status: 404 });
  }

  const nowIso = new Date().toISOString();
  coupons[idx] = { ...coupons[idx], status: 'redeemed', redeemedAt: nowIso };
  const nextMeta = { ...meta, activeCoupons: coupons };

  await db.loyaltyPoint.update({
    where: { id: lp.id },
    data: {
      totalRedeemed: (lp.totalRedeemed ?? 0) + 1,
      metadataJson: JSON.stringify(nextMeta),
    },
  });

  await db.coupon
    .updateMany({
      where: {
        tenantId: user.tenantId,
        customerId,
        code: coupons[idx].code,
        status: 'active',
      },
      data: { status: 'used', usedAt: new Date() },
    })
    .catch(() => null);

  return NextResponse.json({ success: true, redeemedCode: coupons[idx].code });
}
