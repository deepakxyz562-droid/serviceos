/**
 * BGOS Daily Feature-Series & "New in BGOS" Digest Engine
 * ========================================================
 * Sends 1 "Meet BGOS X/N" feature playbook email per day to active BGOS
 * workspaces in sequence (Day 1 -> Day 10), plus on-demand "New in BGOS"
 * release digest broadcasts.
 *
 * Uses flat DB queries compatible with both SQLite/Prisma and Supabase PostgREST.
 */

import { db } from '@/lib/db';
import {
  BGOS_FEATURE_SERIES_TOTAL,
  getBgosBlogBySlug,
  getBgosFeatureSeriesArticleByDay,
  getBgosWhatsNewArticles,
} from '@/lib/bgos-blog';
import {
  isDeliverableEmail,
  renderBgosFeatureSeriesEmail,
  renderBgosWhatsNewDigestEmail,
  resolveBgosBaseUrl,
  type RenderedBgosEmail,
} from './templates';
import {
  dispatchBgosEmail,
  isEmailSuppressed,
  parseBgosEmailPrefs,
  safeParseMeta,
} from './sender';

const HOUR_MS = 60 * 60 * 1000;
const MIN_HOURS_BETWEEN_FEATURE_EMAILS = 23;

export interface FeatureSeriesSentItem {
  day: number;
  sentAt: Date;
}

export interface FeatureSeriesTenantInput {
  tenantId: string;
  businessName: string;
  recipientEmail: string | null;
  recipientName: string | null;
  suspendedAt: Date | null;
  settingsJson?: string | null;
  sentDays: FeatureSeriesSentItem[];
  now?: Date;
  appUrl?: string;
}

export interface FeatureSeriesDecision {
  action: 'send' | 'skip';
  reason?: string;
  day?: number;
  cycleKey?: string;
  slug?: string;
  rendered?: RenderedBgosEmail;
}

export function parseFeatureSeriesDayFromCycleKey(cycleKey?: string | null): number | null {
  if (!cycleKey || typeof cycleKey !== 'string') return null;
  const match = /^day_(\d+)$/.exec(cycleKey.trim());
  if (!match) return null;
  const num = Number.parseInt(match[1], 10);
  return Number.isFinite(num) && num >= 1 ? num : null;
}

export function decideBgosFeatureSeriesStep(
  input: FeatureSeriesTenantInput,
): FeatureSeriesDecision {
  const now = input.now || new Date();

  if (input.suspendedAt) {
    return { action: 'skip', reason: 'tenant_suspended' };
  }
  if (!isDeliverableEmail(input.recipientEmail)) {
    return { action: 'skip', reason: 'undeliverable_email' };
  }

  const prefs = parseBgosEmailPrefs(input.settingsJson);
  if (!prefs.marketing) {
    return { action: 'skip', reason: 'opted_out_marketing' };
  }

  let maxSentDay = 0;
  let lastSentAt: Date | null = null;
  for (const item of input.sentDays) {
    if (item.day > maxSentDay) maxSentDay = item.day;
    if (!lastSentAt || item.sentAt.getTime() > lastSentAt.getTime()) {
      lastSentAt = item.sentAt;
    }
  }

  const nextDay = maxSentDay + 1;
  if (nextDay > BGOS_FEATURE_SERIES_TOTAL) {
    return { action: 'skip', reason: 'series_completed' };
  }

  if (lastSentAt) {
    const hoursSinceLast = (now.getTime() - lastSentAt.getTime()) / HOUR_MS;
    if (hoursSinceLast < MIN_HOURS_BETWEEN_FEATURE_EMAILS) {
      return { action: 'skip', reason: 'cooldown_24h' };
    }
  }

  const article = getBgosFeatureSeriesArticleByDay(nextDay);
  if (!article) {
    return { action: 'skip', reason: `missing_article_day_${nextDay}` };
  }

  const rendered = renderBgosFeatureSeriesEmail({
    businessName: input.businessName,
    recipientName: input.recipientName,
    day: nextDay,
    totalDays: article.seriesTotal || BGOS_FEATURE_SERIES_TOTAL,
    title: article.title,
    excerpt: article.excerpt,
    slug: article.slug,
    whereToFind: article.whereToFind,
    ctaLabel: article.ctaLabel,
    appOpenOpts: article.appOpenOpts,
    sections: article.sections.map((s) => ({ heading: s.heading, body: s.body })),
    tomorrowTeaser: article.tomorrowTeaser,
    appUrl: input.appUrl,
  });

  return {
    action: 'send',
    day: nextDay,
    cycleKey: `day_${nextDay}`,
    slug: article.slug,
    rendered,
  };
}

async function resolveBgosTenantIds(tenantIdFilter?: string): Promise<string[]> {
  if (tenantIdFilter) return [tenantIdFilter];

  const bgosTenantIds = new Set<string>();
  const [bgosWorkspaces, bgosProductWorkspaces] = await Promise.all([
    db.workspace.findMany({
      where: { productType: 'bgos' },
      select: { tenantId: true },
    }),
    db.productWorkspace.findMany({
      where: { product: 'bgos' },
      select: { tenantId: true },
    }),
  ]);

  for (const w of bgosWorkspaces) {
    if (w.tenantId) bgosTenantIds.add(w.tenantId);
  }
  for (const pw of bgosProductWorkspaces) {
    if (pw.tenantId) bgosTenantIds.add(pw.tenantId);
  }

  return Array.from(bgosTenantIds);
}

export interface FeatureSeriesBatchReport {
  dryRun: boolean;
  evaluated: number;
  sent: number;
  skipped: number;
  failed: number;
  byDay: Record<string, number>;
  skipReasons: Record<string, number>;
  decisions: Array<{
    tenantId: string;
    businessName: string;
    email: string | null;
    action: 'send' | 'skip';
    day?: number;
    reason?: string;
    error?: string;
  }>;
}

export async function runBgosFeatureSeriesBatch(opts?: {
  dryRun?: boolean;
  limit?: number;
  tenantIdFilter?: string;
  appUrl?: string;
}): Promise<FeatureSeriesBatchReport> {
  const dryRun = Boolean(opts?.dryRun);
  const limit = opts?.limit && opts.limit > 0 ? opts.limit : 200;
  const appUrl = resolveBgosBaseUrl(opts?.appUrl);

  const report: FeatureSeriesBatchReport = {
    dryRun,
    evaluated: 0,
    sent: 0,
    skipped: 0,
    failed: 0,
    byDay: {},
    skipReasons: {},
    decisions: [],
  };

  const allTenantIds = await resolveBgosTenantIds(opts?.tenantIdFilter);
  if (allTenantIds.length === 0) return report;

  const tenants = await db.tenant.findMany({
    where: {
      id: { in: allTenantIds },
      suspendedAt: null,
    },
    select: {
      id: true,
      name: true,
      suspendedAt: true,
      settingsJson: true,
    },
    orderBy: { createdAt: 'asc' },
    take: limit,
  });

  if (tenants.length === 0) return report;
  const tenantIds = tenants.map((t) => t.id);

  const [users, brands, logs] = await Promise.all([
    db.user.findMany({
      where: { tenantId: { in: tenantIds }, role: 'owner' },
      select: { tenantId: true, email: true, name: true },
    }),
    db.brandProfile.findMany({
      where: { tenantId: { in: tenantIds } },
      select: { tenantId: true, businessName: true },
    }),
    db.notificationLog.findMany({
      where: {
        tenantId: { in: tenantIds },
        type: 'email',
        status: 'sent',
      },
      select: { tenantId: true, metadataJson: true, createdAt: true },
      orderBy: { createdAt: 'desc' },
      take: tenantIds.length * 15,
    }),
  ]);

  const ownerByTenant = new Map<string, { email: string; name: string | null }>();
  for (const u of users) {
    if (u.tenantId && !ownerByTenant.has(u.tenantId)) {
      ownerByTenant.set(u.tenantId, { email: u.email, name: u.name });
    }
  }

  const brandByTenant = new Map<string, string>();
  for (const b of brands) {
    if (b.tenantId && b.businessName && !brandByTenant.has(b.tenantId)) {
      brandByTenant.set(b.tenantId, b.businessName);
    }
  }

  const sentDaysByTenant = new Map<string, FeatureSeriesSentItem[]>();
  for (const log of logs) {
    if (!log.tenantId) continue;
    const meta = safeParseMeta(log.metadataJson);
    if (meta.product !== 'bgos' || meta.emailKey !== 'bgos_feature_series_day') continue;
    const day = parseFeatureSeriesDayFromCycleKey(
      typeof meta.cycleKey === 'string' ? meta.cycleKey : null,
    );
    if (!day) continue;
    const list = sentDaysByTenant.get(log.tenantId) || [];
    list.push({ day, sentAt: new Date(log.createdAt) });
    sentDaysByTenant.set(log.tenantId, list);
  }

  const bumpSkip = (
    tenantId: string,
    businessName: string,
    email: string | null,
    reason: string,
  ) => {
    report.skipped += 1;
    report.skipReasons[reason] = (report.skipReasons[reason] || 0) + 1;
    report.decisions.push({ tenantId, businessName, email, action: 'skip', reason });
  };

  for (const t of tenants) {
    report.evaluated += 1;
    const owner = ownerByTenant.get(t.id);
    const email = owner?.email || null;
    const businessName = brandByTenant.get(t.id) || t.name || 'Your Business';

    const decision = decideBgosFeatureSeriesStep({
      tenantId: t.id,
      businessName,
      recipientEmail: email,
      recipientName: owner?.name || null,
      suspendedAt: t.suspendedAt ? new Date(t.suspendedAt) : null,
      settingsJson: t.settingsJson,
      sentDays: sentDaysByTenant.get(t.id) || [],
      appUrl,
    });

    if (decision.action === 'skip' || !decision.rendered || !decision.cycleKey || !decision.day) {
      bumpSkip(t.id, businessName, email, decision.reason || 'skipped');
      continue;
    }

    if (email && (await isEmailSuppressed(email, t.id))) {
      bumpSkip(t.id, businessName, email, 'email_suppressed');
      continue;
    }

    if (dryRun) {
      report.sent += 1;
      const dayKey = `day_${decision.day}`;
      report.byDay[dayKey] = (report.byDay[dayKey] || 0) + 1;
      report.decisions.push({
        tenantId: t.id,
        businessName,
        email,
        action: 'send',
        day: decision.day,
        reason: 'dry_run',
      });
      continue;
    }

    const res = await dispatchBgosEmail({
      tenantId: t.id,
      to: email!,
      recipientName: owner?.name || businessName,
      settingsJson: t.settingsJson,
      emailKey: 'bgos_feature_series_day',
      cycleKey: decision.cycleKey,
      category: 'marketing',
      subject: decision.rendered.subject,
      html: decision.rendered.html,
      text: decision.rendered.text,
      campaignKey: 'bgos_feature_series',
      appUrl,
    });

    if (res.sent) {
      report.sent += 1;
      const dayKey = `day_${decision.day}`;
      report.byDay[dayKey] = (report.byDay[dayKey] || 0) + 1;
      report.decisions.push({
        tenantId: t.id,
        businessName,
        email,
        action: 'send',
        day: decision.day,
      });
    } else if (res.skipped) {
      bumpSkip(t.id, businessName, email, res.reason || 'skipped');
    } else {
      report.failed += 1;
      report.decisions.push({
        tenantId: t.id,
        businessName,
        email,
        action: 'skip',
        day: decision.day,
        reason: 'send_failed',
        error: res.error,
      });
    }
  }

  return report;
}

export async function runBgosWhatsNewBroadcastBatch(opts?: {
  slug?: string;
  dryRun?: boolean;
  limit?: number;
  tenantIdFilter?: string;
  appUrl?: string;
}): Promise<{
  slug: string | null;
  dryRun: boolean;
  evaluated: number;
  sent: number;
  skipped: number;
  failed: number;
}> {
  const dryRun = Boolean(opts?.dryRun);
  const limit = opts?.limit && opts.limit > 0 ? opts.limit : 200;
  const appUrl = resolveBgosBaseUrl(opts?.appUrl);

  const article = opts?.slug
    ? getBgosBlogBySlug(opts.slug)
    : getBgosWhatsNewArticles()[0];

  if (!article || !article.whatsNewSummary) {
    return { slug: opts?.slug || null, dryRun, evaluated: 0, sent: 0, skipped: 0, failed: 0 };
  }

  const allTenantIds = await resolveBgosTenantIds(opts?.tenantIdFilter);
  if (allTenantIds.length === 0) {
    return { slug: article.slug, dryRun, evaluated: 0, sent: 0, skipped: 0, failed: 0 };
  }

  const tenants = await db.tenant.findMany({
    where: { id: { in: allTenantIds }, suspendedAt: null },
    select: { id: true, name: true, settingsJson: true },
    take: limit,
  });

  const tenantIds = tenants.map((t) => t.id);
  const [users, brands, logs] = await Promise.all([
    db.user.findMany({
      where: { tenantId: { in: tenantIds }, role: 'owner' },
      select: { tenantId: true, email: true, name: true },
    }),
    db.brandProfile.findMany({
      where: { tenantId: { in: tenantIds } },
      select: { tenantId: true, businessName: true },
    }),
    db.notificationLog.findMany({
      where: { tenantId: { in: tenantIds }, type: 'email', status: 'sent' },
      select: { tenantId: true, metadataJson: true },
      take: tenantIds.length * 10,
    }),
  ]);

  const ownerByTenant = new Map<string, { email: string; name: string | null }>();
  for (const u of users) {
    if (u.tenantId && !ownerByTenant.has(u.tenantId)) {
      ownerByTenant.set(u.tenantId, { email: u.email, name: u.name });
    }
  }
  const brandByTenant = new Map<string, string>();
  for (const b of brands) {
    if (b.tenantId && b.businessName && !brandByTenant.has(b.tenantId)) {
      brandByTenant.set(b.tenantId, b.businessName);
    }
  }
  const alreadySent = new Set<string>();
  for (const log of logs) {
    if (!log.tenantId) continue;
    const meta = safeParseMeta(log.metadataJson);
    if (
      meta.product === 'bgos' &&
      meta.emailKey === 'bgos_whats_new_digest' &&
      meta.cycleKey === article.slug
    ) {
      alreadySent.add(log.tenantId);
    }
  }

  let evaluated = 0;
  let sent = 0;
  let skipped = 0;
  let failed = 0;

  for (const t of tenants) {
    evaluated += 1;
    const owner = ownerByTenant.get(t.id);
    const email = owner?.email || null;
    if (!isDeliverableEmail(email) || alreadySent.has(t.id)) {
      skipped += 1;
      continue;
    }
    if (!parseBgosEmailPrefs(t.settingsJson).marketing) {
      skipped += 1;
      continue;
    }
    if (await isEmailSuppressed(email!, t.id)) {
      skipped += 1;
      continue;
    }

    const businessName = brandByTenant.get(t.id) || t.name || 'Your Business';
    if (dryRun) {
      sent += 1;
      continue;
    }

    const rendered = renderBgosWhatsNewDigestEmail({
      businessName,
      recipientName: owner?.name || null,
      title: article.title,
      excerpt: article.excerpt,
      slug: article.slug,
      whatsNewSummary: article.whatsNewSummary,
      sections: article.sections,
      alsoNew: article.alsoNew,
      appUrl,
    });

    const res = await dispatchBgosEmail({
      tenantId: t.id,
      to: email!,
      recipientName: owner?.name || businessName,
      settingsJson: t.settingsJson,
      emailKey: 'bgos_whats_new_digest',
      cycleKey: article.slug,
      category: 'marketing',
      subject: rendered.subject,
      html: rendered.html,
      text: rendered.text,
      campaignKey: `whats_new_${article.slug}`,
      appUrl,
    });

    if (res.sent) sent += 1;
    else if (res.skipped) skipped += 1;
    else failed += 1;
  }

  return { slug: article.slug, dryRun, evaluated, sent, skipped, failed };
}
