import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getAuthUser } from '@/lib/auth';
import {
  defaultModulesForMode,
  evaluateDeskAvailability,
  getBusinessModeUiCopy,
  normalizeDeliveryZones,
  parseOrderDeskSettings,
} from '@/lib/bgos-business-mode';
import { parseBgosStoreSettings } from '@/lib/bgos-store-catalog';
import type { BgosBusinessMode, BgosOrderDeskSettings } from '../../../../../../shared/bgos-contracts';

function safeObj(raw: string | null | undefined): Record<string, any> {
  try {
    const parsed = JSON.parse(raw || '{}');
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

export async function GET(request: NextRequest) {
  const user = await getAuthUser(request);
  if (!user?.tenantId || user.role === 'customer') {
    return NextResponse.json({ error: 'Workspace authentication required' }, { status: 401 });
  }

  const [tenant, users] = await Promise.all([
    db.tenant.findUnique({
      where: { id: user.tenantId },
      select: { id: true, name: true, industry: true, currency: true, country: true, settingsJson: true },
    }),
    db.user
      .findMany({
        where: { tenantId: user.tenantId, isActive: true },
        select: { id: true, name: true, email: true, role: true, phone: true },
        orderBy: { createdAt: 'asc' },
        take: 30,
      })
      .catch(() => []),
  ]);

  if (!tenant) {
    return NextResponse.json({ error: 'Tenant not found' }, { status: 404 });
  }

  const settings = safeObj(tenant.settingsJson);
  const activeCategory =
    String(settings.locationCategory || settings.activeGbpCategory || tenant.industry || '').trim() ||
    null;
  const orderDeskSettings = parseOrderDeskSettings(settings, activeCategory);
  const storeSettings = parseBgosStoreSettings(settings);
  const uiCopy = getBusinessModeUiCopy(orderDeskSettings.mode);
  const availability = evaluateDeskAvailability(orderDeskSettings);

  return NextResponse.json({
    orderDeskSettings,
    storeSettings,
    uiCopy,
    availability,
    activeCategory,
    staffCandidates: users.map((u) => ({
      id: u.id,
      name: (u.name || u.email.split('@')[0] || 'Staff').trim(),
      phone: u.phone || null,
      role: u.role,
    })),
    currency: tenant.currency || (tenant.country === 'IN' ? 'INR' : 'USD'),
  });
}

export async function POST(request: NextRequest) {
  const user = await getAuthUser(request);
  if (!user?.tenantId || user.role === 'customer') {
    return NextResponse.json({ error: 'Workspace authentication required' }, { status: 401 });
  }

  const body = (await request.json().catch(() => ({}))) as Record<string, any>;
  const tenant = await db.tenant.findUnique({
    where: { id: user.tenantId },
    select: { id: true, industry: true, settingsJson: true },
  });
  if (!tenant) {
    return NextResponse.json({ error: 'Tenant not found' }, { status: 404 });
  }

  const settings = safeObj(tenant.settingsJson);
  const activeCategory =
    String(settings.locationCategory || settings.activeGbpCategory || tenant.industry || '').trim() ||
    null;
  const current = parseOrderDeskSettings(settings, activeCategory);

  const validModes: BgosBusinessMode[] = ['order_desk', 'booking_desk', 'admission_desk', 'quote_desk'];
  const nextMode: BgosBusinessMode =
    typeof body.mode === 'string' && validModes.includes(body.mode as BgosBusinessMode)
      ? (body.mode as BgosBusinessMode)
      : current.mode;

  // If mode explicitly changed and caller didn't pass explicit modules, apply sensible mode defaults
  const baseModules =
    nextMode !== current.mode && !body.modules
      ? defaultModulesForMode(nextMode)
      : current.modules;

  const incomingMod = body.modules && typeof body.modules === 'object' ? body.modules : {};

  const nextConfig: BgosOrderDeskSettings = {
    mode: nextMode,
    autoDetected: body.mode ? false : current.autoDetected,
    isPaused: typeof body.isPaused === 'boolean' ? body.isPaused : current.isPaused,
    pauseReason:
      typeof body.pauseReason === 'string'
        ? body.pauseReason.trim().slice(0, 140)
        : current.pauseReason,
    allowNextDayPreOrder:
      typeof body.allowNextDayPreOrder === 'boolean'
        ? body.allowNextDayPreOrder
        : current.allowNextDayPreOrder,
    openTime: /^\d{2}:\d{2}$/.test(String(body.openTime || ''))
      ? String(body.openTime)
      : current.openTime,
    closeTime: /^\d{2}:\d{2}$/.test(String(body.closeTime || ''))
      ? String(body.closeTime)
      : current.closeTime,
    closedDays: Array.isArray(body.closedDays)
      ? body.closedDays.map((d: unknown) => String(d).toLowerCase().trim()).filter(Boolean)
      : current.closedDays,
    deliveryZones: Array.isArray(body.deliveryZones)
      ? normalizeDeliveryZones(body.deliveryZones)
      : current.deliveryZones,
    freeDeliveryAbove:
      body.freeDeliveryAbove === null
        ? null
        : body.freeDeliveryAbove !== undefined && body.freeDeliveryAbove !== ''
          ? Math.max(0, Number(body.freeDeliveryAbove) || 0)
          : current.freeDeliveryAbove,
    escalationMinutes:
      body.escalationMinutes !== undefined
        ? Math.min(60, Math.max(1, Math.round(Number(body.escalationMinutes) || 5)))
        : current.escalationMinutes,
    staffRoutingUserIds: Array.isArray(body.staffRoutingUserIds)
      ? body.staffRoutingUserIds.map((x: unknown) => String(x).trim()).filter(Boolean)
      : current.staffRoutingUserIds,
    modules: {
      catalogOrdering:
        typeof incomingMod.catalogOrdering === 'boolean'
          ? incomingMod.catalogOrdering
          : baseModules.catalogOrdering,
      slotBooking:
        typeof incomingMod.slotBooking === 'boolean'
          ? incomingMod.slotBooking
          : baseModules.slotBooking,
      inventoryStock:
        typeof incomingMod.inventoryStock === 'boolean'
          ? incomingMod.inventoryStock
          : baseModules.inventoryStock,
      deliveryZones:
        typeof incomingMod.deliveryZones === 'boolean'
          ? incomingMod.deliveryZones
          : baseModules.deliveryZones,
      pauseAndPreOrder:
        typeof incomingMod.pauseAndPreOrder === 'boolean'
          ? incomingMod.pauseAndPreOrder
          : baseModules.pauseAndPreOrder,
      staffEscalation:
        typeof incomingMod.staffEscalation === 'boolean'
          ? incomingMod.staffEscalation
          : baseModules.staffEscalation,
    },
  };

  settings.bgosOrderDesk = nextConfig;
  await db.tenant.update({
    where: { id: tenant.id },
    data: { settingsJson: JSON.stringify(settings) },
  });

  return NextResponse.json({
    ok: true,
    orderDeskSettings: nextConfig,
    uiCopy: getBusinessModeUiCopy(nextConfig.mode),
    availability: evaluateDeskAvailability(nextConfig),
  });
}

export async function PATCH(request: NextRequest) {
  return POST(request);
}
