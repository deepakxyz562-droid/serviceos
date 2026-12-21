import { db } from '@/lib/db';
import type {
  BgosCustomLink,
  BgosPageAnalyticsSummary,
} from '../../shared/bgos-contracts';

export const VALID_PAGE_EVENT_TYPES = [
  'page_view',
  'custom_link',
  'whatsapp_click',
  'call_click',
  'book_open',
  'order_open',
  'directions_click',
  'chat_open',
  'upi_open',
  'inquiry_submit',
  'vip_signup',
  'qr_scan',
  'qr_checkin',
  'share_click',
] as const;

export type BgosPageEventType = (typeof VALID_PAGE_EVENT_TYPES)[number];

export type BgosTrafficSource =
  | 'instagram'
  | 'whatsapp'
  | 'google'
  | 'facebook'
  | 'qr'
  | 'direct'
  | 'other';

const EVENT_TYPE_SET = new Set<string>(VALID_PAGE_EVENT_TYPES);

export function isValidBgosPageEventType(raw: unknown): raw is BgosPageEventType {
  return typeof raw === 'string' && EVENT_TYPE_SET.has(raw);
}

/**
 * Bucket inbound traffic into a coarse privacy-safe source without storing raw URLs or IPs.
 */
export function classifyTrafficSource(opts: {
  srcParam?: string | null;
  referer?: string | null;
}): BgosTrafficSource {
  const src = String(opts.srcParam || '').trim().toLowerCase();
  if (src === 'qr' || src === 'standee') return 'qr';
  if (src === 'ig' || src === 'instagram') return 'instagram';
  if (src === 'wa' || src === 'whatsapp') return 'whatsapp';
  if (src === 'fb' || src === 'facebook') return 'facebook';
  if (
    src === 'gbp' ||
    src === 'google' ||
    src === 'maps' ||
    src === 'google_ai' ||
    src === 'google_ai_mode'
  ) {
    return 'google';
  }

  const ref = String(opts.referer || '').trim().toLowerCase();
  if (!ref) return 'direct';
  if (ref.includes('instagram.com') || ref.includes('l.instagram.com')) return 'instagram';
  if (ref.includes('whatsapp.com') || ref.includes('wa.me')) return 'whatsapp';
  if (ref.includes('facebook.com') || ref.includes('fb.com') || ref.includes('l.facebook.com')) {
    return 'facebook';
  }
  if (ref.includes('google.') || ref.includes('maps.app.goo.gl')) return 'google';
  return 'other';
}

function sanitizeMetricLinkId(raw?: string | null): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  return /^[a-zA-Z0-9_-]{1,48}$/.test(trimmed) ? trimmed : null;
}

async function incrementSnapshotMetric(params: {
  tenantId: string;
  date: string;
  metric: string;
  dimensions?: Record<string, string>;
}): Promise<void> {
  const dimensionsJson = JSON.stringify(params.dimensions || {});
  const existing = await db.analyticsSnapshot
    .findFirst({
      where: {
        date: params.date,
        metric: params.metric,
        tenantId: params.tenantId,
      },
      select: { id: true },
    })
    .catch(() => null);

  if (existing) {
    await db.analyticsSnapshot
      .update({
        where: { id: existing.id },
        data: { value: { increment: 1 } },
      })
      .catch(() => {});
    return;
  }

  try {
    await db.analyticsSnapshot.create({
      data: {
        date: params.date,
        metric: params.metric,
        value: 1,
        dimensionsJson,
        tenantId: params.tenantId,
      },
    });
  } catch {
    // Handle concurrent first-hit race on @@unique([date, metric, tenantId])
    const raced = await db.analyticsSnapshot
      .findFirst({
        where: {
          date: params.date,
          metric: params.metric,
          tenantId: params.tenantId,
        },
        select: { id: true },
      })
      .catch(() => null);
    if (raced) {
      await db.analyticsSnapshot
        .update({
          where: { id: raced.id },
          data: { value: { increment: 1 } },
        })
        .catch(() => {});
    }
  }
}

export async function recordBgosPublicPageEvent(params: {
  tenantId: string;
  eventType: BgosPageEventType;
  source?: BgosTrafficSource;
  linkId?: string | null;
  now?: Date;
}): Promise<void> {
  const date = (params.now ?? new Date()).toISOString().slice(0, 10);

  if (params.eventType === 'page_view') {
    const source = params.source || 'direct';
    await Promise.all([
      incrementSnapshotMetric({
        tenantId: params.tenantId,
        date,
        metric: 'bgos_pv',
      }),
      incrementSnapshotMetric({
        tenantId: params.tenantId,
        date,
        metric: `bgos_src:${source}`,
        dimensions: { source },
      }),
    ]);
    return;
  }

  const tasks: Promise<void>[] = [
    incrementSnapshotMetric({
      tenantId: params.tenantId,
      date,
      metric: `bgos_evt:${params.eventType}`,
      dimensions: { eventType: params.eventType },
    }),
  ];

  const cleanLinkId = params.eventType === 'custom_link' ? sanitizeMetricLinkId(params.linkId) : null;
  if (cleanLinkId) {
    tasks.push(
      incrementSnapshotMetric({
        tenantId: params.tenantId,
        date,
        metric: `bgos_lnk:${cleanLinkId}`,
        dimensions: { linkId: cleanLinkId },
      }),
    );
  }

  await Promise.all(tasks);
}

function listTrailingDates(days: number, now = new Date()): string[] {
  const out: string[] = [];
  for (let i = days - 1; i >= 0; i -= 1) {
    const d = new Date(now);
    d.setUTCDate(d.getUTCDate() - i);
    out.push(d.toISOString().slice(0, 10));
  }
  return out;
}

export async function getBgosPageAnalyticsSummary(params: {
  tenantId: string;
  days?: number;
  customLinks?: BgosCustomLink[];
  now?: Date;
}): Promise<BgosPageAnalyticsSummary> {
  const days = params.days === 7 ? 7 : 30;
  const now = params.now ?? new Date();
  const dateList = listTrailingDates(days, now);
  const startDate = dateList[0];

  const rows = await db.analyticsSnapshot
    .findMany({
      where: {
        tenantId: params.tenantId,
        date: { gte: startDate },
      },
      select: {
        date: true,
        metric: true,
        value: true,
      },
      take: 2000,
    })
    .catch(() => []);

  let views = 0;
  let totalClicks = 0;
  let whatsappClicks = 0;
  let callClicks = 0;
  let bookingClicks = 0;
  let directionsClicks = 0;
  let upiClicks = 0;
  let inquirySubmissions = 0;

  const sourceCounts = new Map<string, number>();
  const linkClicks = new Map<string, number>();
  const dailyMap = new Map<string, { views: number; clicks: number }>();
  for (const d of dateList) {
    dailyMap.set(d, { views: 0, clicks: 0 });
  }

  for (const row of rows) {
    const val = typeof row.value === 'number' && Number.isFinite(row.value) ? Math.round(row.value) : 0;
    if (val <= 0) continue;
    const metric = String(row.metric || '');
    const dayBucket = dailyMap.get(row.date);

    if (metric === 'bgos_pv' || metric === 'public_page_impression') {
      views += val;
      if (dayBucket) dayBucket.views += val;
    } else if (metric.startsWith('bgos_src:')) {
      const src = metric.slice('bgos_src:'.length) || 'other';
      sourceCounts.set(src, (sourceCounts.get(src) || 0) + val);
    } else if (metric.startsWith('bgos_evt:')) {
      const evt = metric.slice('bgos_evt:'.length);
      totalClicks += val;
      if (dayBucket) dayBucket.clicks += val;
      if (evt === 'whatsapp_click') whatsappClicks += val;
      else if (evt === 'call_click') callClicks += val;
      else if (evt === 'book_open') bookingClicks += val;
      else if (evt === 'directions_click') directionsClicks += val;
      else if (evt === 'upi_open') upiClicks += val;
      else if (evt === 'inquiry_submit' || evt === 'vip_signup') inquirySubmissions += val;
    } else if (metric.startsWith('bgos_lnk:')) {
      const linkId = metric.slice('bgos_lnk:'.length);
      if (linkId) {
        linkClicks.set(linkId, (linkClicks.get(linkId) || 0) + val);
      }
    }
  }

  const linkTitleById = new Map<string, string>();
  for (const l of params.customLinks || []) {
    if (l?.id) linkTitleById.set(l.id, l.title);
  }

  const sources = Array.from(sourceCounts.entries())
    .map(([source, count]) => ({ source, count }))
    .sort((a, b) => b.count - a.count);

  const topLinks = Array.from(linkClicks.entries())
    .map(([linkId, clicks]) => ({
      linkId,
      title: linkTitleById.get(linkId) || 'Custom Link',
      clicks,
    }))
    .sort((a, b) => b.clicks - a.clicks)
    .slice(0, 10);

  const conversions = whatsappClicks + callClicks + bookingClicks + inquirySubmissions;
  const conversionRate =
    views > 0 ? Math.min(100, Math.round((conversions / views) * 1000) / 10) : 0;

  return {
    days,
    views,
    totalClicks,
    whatsappClicks,
    callClicks,
    bookingClicks,
    directionsClicks,
    upiClicks,
    inquirySubmissions,
    conversionRate,
    sources,
    topLinks,
    dailySeries: dateList.map((date) => ({
      date,
      ...(dailyMap.get(date) || { views: 0, clicks: 0 }),
    })),
  };
}
