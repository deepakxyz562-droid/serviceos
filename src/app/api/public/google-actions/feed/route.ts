import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';

export const dynamic = 'force-dynamic';

const DAY_KEYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const;
const LONG_DAY_KEYS = [
  'sunday',
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
] as const;

interface DayHoursEntry {
  open?: string | boolean;
  close?: string;
  closed?: boolean;
}

function slugifySegment(value: string | null | undefined, fallback: string): string {
  const cleaned = (value || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned || fallback;
}

function parseHourMinute(hhmm: unknown, fallbackHour: number): number | null {
  if (typeof hhmm !== 'string') return fallbackHour;
  const match = /^(\d{1,2}):(\d{2})/.exec(hhmm.trim());
  if (!match) return fallbackHour;
  const hour = Number(match[1]);
  if (!Number.isFinite(hour) || hour < 0 || hour > 23) return null;
  return hour;
}

export function buildNext3DaysAvailabilitySlots(
  merchantId: string,
  serviceIds: string[],
  businessHoursJson: string | null | undefined,
  baseDate: Date = new Date(),
) {
  let parsed: Record<string, DayHoursEntry> = {};
  if (businessHoursJson && businessHoursJson.trim() && businessHoursJson.trim() !== '{}') {
    try {
      const raw = JSON.parse(businessHoursJson);
      if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
        parsed = raw as Record<string, DayHoursEntry>;
      }
    } catch {
      parsed = {};
    }
  }

  const hasCustomHours = Object.keys(parsed).length > 0;
  const slots: Array<{
    merchant_id: string;
    service_id: string | null;
    start_time: string;
    duration_sec: number;
    spots_open: number;
  }> = [];

  for (let dayOffset = 0; dayOffset < 3; dayOffset++) {
    const date = new Date(
      Date.UTC(
        baseDate.getUTCFullYear(),
        baseDate.getUTCMonth(),
        baseDate.getUTCDate() + dayOffset,
      ),
    );
    const dayIdx = date.getUTCDay();
    const shortKey = DAY_KEYS[dayIdx];
    const longKey = LONG_DAY_KEYS[dayIdx];
    const entry = parsed[shortKey] || parsed[longKey];

    if (hasCustomHours) {
      if (!entry || entry.closed === true || entry.open === false) continue;
    } else if (dayIdx === 0 || dayIdx === 6) {
      // Default schedule: Mon-Fri when no custom hours are set
      continue;
    }

    const openHour = parseHourMinute(entry?.open, 9) ?? 9;
    const closeHour = parseHourMinute(entry?.close, 17) ?? 17;
    if (closeHour <= openHour) continue;

    // Emit up to 4 representative 1-hour slots per day for the feed
    const step = Math.max(1, Math.floor((closeHour - openHour) / 4));
    let emitted = 0;
    for (let h = openHour; h < closeHour && emitted < 4; h += step) {
      const slotDate = new Date(
        Date.UTC(
          date.getUTCFullYear(),
          date.getUTCMonth(),
          date.getUTCDate(),
          h,
          0,
          0,
        ),
      );
      if (slotDate.getTime() <= baseDate.getTime()) continue;
      slots.push({
        merchant_id: merchantId,
        service_id: serviceIds[0] || null,
        start_time: slotDate.toISOString(),
        duration_sec: 3600,
        spots_open: 1,
      });
      emitted++;
    }
  }

  return slots;
}

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const slugParam = searchParams.get('slug')?.trim() || null;
    const rawLimit = Number(searchParams.get('limit') || '25');
    const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(Math.trunc(rawLimit), 1), 100) : 25;

    const siteUrl = (process.env.NEXT_PUBLIC_SITE_URL || 'https://fieseros.com').replace(/\/+$/, '');

    const tenants = await db.tenant.findMany({
      where: {
        publicProfileEnabled: true,
        suspendedAt: null,
        claimed: true,
        ...(slugParam ? { slug: slugParam } : {}),
      },
      take: limit,
      select: {
        id: true,
        name: true,
        slug: true,
        industry: true,
        phone: true,
        address: true,
        city: true,
        state: true,
        postalCode: true,
        country: true,
        currency: true,
        businessHoursJson: true,
      },
    });

    const tenantIds = tenants.map((t) => t.id);
    const services =
      tenantIds.length > 0
        ? await db.service.findMany({
            where: {
              tenantId: { in: tenantIds },
              isActive: true,
              isPublic: true,
            },
            take: limit * 20,
            select: {
              id: true,
              tenantId: true,
              name: true,
              description: true,
              category: true,
              basePrice: true,
              duration: true,
            },
          })
        : [];

    const servicesByTenant = new Map<string, typeof services>();
    for (const svc of services) {
      if (!svc.tenantId) continue;
      const list = servicesByTenant.get(svc.tenantId) || [];
      list.push(svc);
      servicesByTenant.set(svc.tenantId, list);
    }

    const now = new Date();
    const merchants = tenants.map((t) => {
      const industrySeg = slugifySegment(t.industry, 'services');
      const citySeg = slugifySegment(t.city, 'local');
      const profileUrl = `${siteUrl}/${industrySeg}/${citySeg}/${t.slug}`;
      return {
        merchant_id: t.id,
        name: t.name,
        slug: t.slug,
        category: t.industry || 'home_services',
        telephone: t.phone || null,
        address: {
          street_address: t.address || null,
          locality: t.city || null,
          region: t.state || null,
          postal_code: t.postalCode || null,
          country: t.country || 'US',
        },
        url: profileUrl,
        booking_url: `${profileUrl}?book=1&utm_source=google_ai`,
      };
    });

    const feedServices = services.map((svc) => {
      const tenant = tenants.find((t) => t.id === svc.tenantId);
      return {
        service_id: svc.id,
        merchant_id: svc.tenantId,
        name: svc.name,
        description: svc.description || null,
        category: svc.category || 'general',
        price: svc.basePrice > 0 ? { amount: svc.basePrice, currency: tenant?.currency || 'USD' } : null,
        duration_sec: (svc.duration || 60) * 60,
      };
    });

    const availability_slots = tenants.flatMap((t) => {
      const tServices = servicesByTenant.get(t.id) || [];
      return buildNext3DaysAvailabilitySlots(
        t.id,
        tServices.map((s) => s.id),
        t.businessHoursJson,
        now,
      );
    });

    return NextResponse.json(
      {
        feed_version: '1.0',
        generated_at: now.toISOString(),
        merchants,
        services: feedServices,
        availability_slots,
      },
      { status: 200 },
    );
  } catch (err) {
    console.error('[google-actions/feed] error:', err);
    return NextResponse.json(
      { error: 'Failed to generate Google Actions feed' },
      { status: 500 },
    );
  }
}
