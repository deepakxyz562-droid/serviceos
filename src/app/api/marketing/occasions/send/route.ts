import { NextRequest, NextResponse } from 'next/server';
import { getAuthUser } from '@/lib/auth';
import { db } from '@/lib/db';
import { sendWhatsAppMessage } from '@/lib/whatsapp-send';
import { checkWhatsAppCredits } from '@/lib/credit-management';
import { requireBgosRepeatCampaignsAccess } from '@/lib/bgos-plan-access';
import { buildMetaTemplateSendPayload } from '@/lib/bgos-meta-templates';
import { recordWhatsAppOutboundInboxMessage } from '@/lib/whatsapp/inbox-sync';
import {
  BGOS_GENERIC_MARKETING_BLUEPRINTS,
  resolveTenantPublicSiteUrl,
  syncTenantMetaTemplates,
} from '@/lib/whatsapp/template-sync';

export const dynamic = 'force-dynamic';

export type OccasionAudienceKey = 'all_leads' | 'past_customers' | 'inactive_60_days' | string;

interface ResolvedRecipient {
  id: string;
  name: string;
  firstName: string;
  phone: string;
  email: string | null;
  source: 'customer' | 'lead';
}

function normalizePhoneDigits(phone?: string | null): string {
  const clean = (phone || '').replace(/[^\d+]/g, '').trim();
  if (clean.replace(/\D/g, '').length < 8) return '';
  return clean;
}

function getPhoneTail(phone?: string | null): string {
  const digits = (phone || '').replace(/\D/g, '');
  if (digits.length < 7) return '';
  return digits.length >= 10 ? digits.slice(-10) : digits;
}

function formatAudienceLabel(audienceKey: string, groupNamesMap?: Map<string, string>): string {
  if (audienceKey.startsWith('group:')) {
    const gid = audienceKey.replace(/^group:/, '');
    return groupNamesMap?.get(gid) || 'Customer Group';
  }
  if (audienceKey === 'past_customers') return 'Past Customers';
  if (audienceKey === 'inactive_60_days') return 'Inactive 60d+';
  if (audienceKey === 'qr_checkin') return 'QR Check-In Visitors';
  if (audienceKey === 'qr_regulars') return 'QR Regulars (3+ Visits)';
  if (audienceKey === 'qr_lapsed_14d') return 'QR Not Returned (14d+)';
  if (audienceKey === 'all_leads') return 'New Leads';
  return 'All Contacts';
}

function parseAudienceKeyFromCampaign(c: {
  audienceType?: string | null;
  audienceId?: string | null;
  audienceFiltersJson?: string | null;
}): string {
  if (c.audienceType === 'group' && c.audienceId) {
    return `group:${c.audienceId}`;
  }
  if (c.audienceFiltersJson) {
    try {
      const parsed = JSON.parse(c.audienceFiltersJson) as Record<string, unknown>;
      if (typeof parsed?.groupId === 'string' && parsed.groupId) {
        return `group:${parsed.groupId}`;
      }
      if (typeof parsed?.segment === 'string' && parsed.segment) {
        return parsed.segment;
      }
    } catch {}
  }
  return 'all_leads';
}

function normalizeAudienceKey(raw?: string | null): string {
  if (!raw) return 'all_leads';
  if (raw.startsWith('group:')) return raw;
  if (
    raw === 'past_customers' ||
    raw === 'inactive_60_days' ||
    raw === 'qr_checkin' ||
    raw === 'qr_regulars' ||
    raw === 'qr_lapsed_14d'
  ) {
    return raw;
  }
  return 'all_leads';
}

function personalizeText(template: string, firstName: string): string {
  return template
    .replace(/\{FirstName\}/gi, firstName || 'there')
    .replace(/\{first_name\}/gi, firstName || 'there')
    .replace(/\{Name\}/gi, firstName || 'there')
    .trim();
}

async function resolveOccasionRecipients(tenantId: string, audience: string) {
  const cutoff60d = new Date(Date.now() - 60 * 24 * 60 * 60 * 1000);

  // ── Custom Customer Group Resolution (Supabase-adapter safe flat queries) ──
  let groupRecipients: ResolvedRecipient[] = [];
  if (audience.startsWith('group:')) {
    const groupId = audience.replace(/^group:/, '');
    const links = await db.contactGroup
      .findMany({
        where: { groupId },
        select: { contactId: true },
        take: 500,
      })
      .catch(() => []);

    const contactIds = Array.from(new Set(links.map((l) => l.contactId).filter(Boolean)));
    const contacts = contactIds.length > 0
      ? await db.contact
          .findMany({
            where: { id: { in: contactIds }, tenantId },
            select: { id: true, name: true, phone: true, email: true },
          })
          .catch(() => [])
      : [];

    const seen = new Set<string>();
    for (const c of contacts) {
      const phone = normalizePhoneDigits(c.phone);
      if (!phone) continue;
      const key = getPhoneTail(phone);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      const displayName = (c.name || '').trim() || 'Customer';
      const firstName = (displayName.split(/\s+/)[0] || 'there').trim();
      groupRecipients.push({
        id: c.id,
        name: displayName,
        firstName,
        phone,
        email: c.email || null,
        source: 'customer',
      });
    }
  }

  const [customers, leads, loyaltyRows] = await Promise.all([
    db.customer.findMany({
      where: {
        tenantId,
        marketingConsent: { not: false },
      },
      orderBy: { updatedAt: 'desc' },
      take: 250,
      select: {
        id: true,
        name: true,
        firstName: true,
        phone: true,
        email: true,
        updatedAt: true,
      },
    }),
    db.lead.findMany({
      where: {
        tenantId,
        deletedAt: null,
      },
      orderBy: { createdAt: 'desc' },
      take: 250,
      select: {
        id: true,
        customerId: true,
        name: true,
        phone: true,
        email: true,
        source: true,
        tagsJson: true,
      },
    }),
    db.loyaltyPoint
      ?.findMany?.({
        where: { tenantId },
        select: { customerId: true, totalEarned: true, metadataJson: true },
        take: 300,
      })
      ?.catch(() => []) ?? Promise.resolve([]),
  ]);

  const mapCustomers = (rows: typeof customers): ResolvedRecipient[] => {
    const out: ResolvedRecipient[] = [];
    const seen = new Set<string>();
    for (const c of rows) {
      const phone = normalizePhoneDigits(c.phone);
      if (!phone) continue;
      const key = phone.replace(/\D/g, '').slice(-10);
      if (seen.has(key)) continue;
      seen.add(key);
      const displayName = (c.name || '').trim() || 'Customer';
      const firstName = (c.firstName || displayName.split(/\s+/)[0] || 'there').trim();
      out.push({
        id: c.id,
        name: displayName,
        firstName,
        phone,
        email: c.email || null,
        source: 'customer',
      });
    }
    return out;
  };

  const pastCustomers = mapCustomers(customers);
  const inactiveCustomers = mapCustomers(
    customers.filter((c) => new Date(c.updatedAt).getTime() <= cutoff60d.getTime()),
  );

  const loyaltyByCustomerId = new Map<string, { visitCount: number; daysSinceLastVisit: number | null }>();
  const nowMs = Date.now();
  for (const row of loyaltyRows || []) {
    if (!row.customerId) continue;
    let visits = row.totalEarned ?? 0;
    let daysSinceLastVisit: number | null = null;
    try {
      const m = row.metadataJson ? JSON.parse(row.metadataJson) : {};
      if (typeof m.visitCount === 'number') visits = m.visitCount;
      if (typeof m.lastCheckinAt === 'string') {
        const ms = Date.parse(m.lastCheckinAt);
        if (Number.isFinite(ms)) daysSinceLastVisit = Math.max(0, Math.floor((nowMs - ms) / 86_400_000));
      }
    } catch {}
    loyaltyByCustomerId.set(row.customerId, { visitCount: visits, daysSinceLastVisit });
  }

  const leadRecipients: ResolvedRecipient[] = [];
  const qrCheckinRecipients: ResolvedRecipient[] = [];
  const qrRegularsRecipients: ResolvedRecipient[] = [];
  const qrLapsed14dRecipients: ResolvedRecipient[] = [];
  const leadSeen = new Set<string>();
  const qrSeen = new Set<string>();
  const qrRegSeen = new Set<string>();
  const qrLapsedSeen = new Set<string>();
  for (const l of leads) {
    const phone = normalizePhoneDigits(l.phone);
    if (!phone) continue;
    const key = phone.replace(/\D/g, '').slice(-10);
    const displayName = (l.name || '').trim() || 'Lead';
    const recipientObj: ResolvedRecipient = {
      id: l.id,
      name: displayName,
      firstName: displayName.split(/\s+/)[0] || 'there',
      phone,
      email: l.email || null,
      source: 'lead',
    };
    const isQrCheckin =
      (l as any).source === 'counter_qr_checkin' ||
      (typeof (l as any).tagsJson === 'string' && (l as any).tagsJson.includes('qr_checkin'));
    if (isQrCheckin) {
      if (!qrSeen.has(key)) {
        qrSeen.add(key);
        qrCheckinRecipients.push(recipientObj);
      }
      const lpStats = (l as any).customerId ? loyaltyByCustomerId.get((l as any).customerId) : undefined;
      const isRegular =
        (lpStats && lpStats.visitCount >= 3) ||
        (typeof (l as any).tagsJson === 'string' && (l as any).tagsJson.includes('repeat_visitor'));
      if (isRegular && !qrRegSeen.has(key)) {
        qrRegSeen.add(key);
        qrRegularsRecipients.push(recipientObj);
      }
      if (lpStats && lpStats.daysSinceLastVisit !== null && lpStats.daysSinceLastVisit >= 14 && !qrLapsedSeen.has(key)) {
        qrLapsedSeen.add(key);
        qrLapsed14dRecipients.push(recipientObj);
      }
    }
    if (leadSeen.has(key)) continue;
    leadSeen.add(key);
    leadRecipients.push(recipientObj);
  }

  const counts: Record<string, number> = {
    all_leads: leadRecipients.length,
    past_customers: pastCustomers.length,
    inactive_60_days: inactiveCustomers.length,
    qr_checkin: qrCheckinRecipients.length,
    qr_regulars: qrRegularsRecipients.length,
    qr_lapsed_14d: qrLapsed14dRecipients.length,
  };
  if (audience.startsWith('group:')) {
    counts[audience] = groupRecipients.length;
  }

  const list =
    audience.startsWith('group:')
      ? groupRecipients
      : audience === 'past_customers'
        ? pastCustomers
        : audience === 'inactive_60_days'
          ? inactiveCustomers
          : audience === 'qr_checkin'
            ? qrCheckinRecipients
            : audience === 'qr_regulars'
              ? qrRegularsRecipients
              : audience === 'qr_lapsed_14d'
                ? qrLapsed14dRecipients
                : leadRecipients;

  return { counts, recipients: list };
}

interface SentMessageLogItem {
  id: string;
  campaignId: string;
  campaignName: string;
  audienceKey: string;
  audienceLabel: string;
  recipientPhone: string;
  phoneTail: string;
  recipientName: string;
  status: string;
  sentAt: string | null;
  error: string | null;
  createdAt: string;
}

interface AudienceSendStat {
  lastCampaignTitle: string;
  lastSentAt: string;
  sentCount: number;
  failedCount: number;
}

async function loadCampaignSentHistory(
  tenantId: string,
  groupNamesMap: Map<string, string>,
) {
  const campaigns = await db.campaign
    .findMany({
      where: { tenantId, channel: 'whatsapp' },
      orderBy: { createdAt: 'desc' },
      take: 40,
      select: {
        id: true,
        name: true,
        audienceType: true,
        audienceId: true,
        audienceFiltersJson: true,
        status: true,
        totalRecipients: true,
        sentCount: true,
        failedCount: true,
        createdAt: true,
        updatedAt: true,
      },
    })
    .catch(() => []);

  const campaignIds = campaigns.map((c) => c.id);
  const campaignMap = new Map(campaigns.map((c) => [c.id, c]));

  const rawMessages = campaignIds.length > 0
    ? await db.campaignMessage
        .findMany({
          where: { campaignId: { in: campaignIds } },
          orderBy: { createdAt: 'desc' },
          take: 400,
          select: {
            id: true,
            campaignId: true,
            recipientPhone: true,
            recipientName: true,
            status: true,
            sentAt: true,
            error: true,
            metadataJson: true,
            createdAt: true,
          },
        })
        .catch(() => [])
    : [];

  const sentStatsByAudience: Record<string, AudienceSendStat> = {};
  for (const c of campaigns) {
    if ((c.sentCount || 0) <= 0 && c.status !== 'completed') continue;
    const key = parseAudienceKeyFromCampaign(c);
    const prev = sentStatsByAudience[key];
    const ts = new Date(c.updatedAt || c.createdAt).toISOString();
    if (!prev) {
      sentStatsByAudience[key] = {
        lastCampaignTitle: c.name,
        lastSentAt: ts,
        sentCount: c.sentCount || 0,
        failedCount: c.failedCount || 0,
      };
    } else {
      prev.sentCount += c.sentCount || 0;
      prev.failedCount += c.failedCount || 0;
    }
  }

  const sentMessages: SentMessageLogItem[] = [];
  const sentPhoneByAudience = new Map<string, Map<string, string>>();
  const allSentPhoneMap = new Map<string, string>();

  for (const m of rawMessages) {
    const camp = campaignMap.get(m.campaignId);
    let audienceKey = camp ? parseAudienceKeyFromCampaign(camp) : 'all_leads';
    let audienceLabel = formatAudienceLabel(audienceKey, groupNamesMap);
    try {
      const meta = JSON.parse(m.metadataJson || '{}') as Record<string, unknown>;
      if (typeof meta?.audience === 'string' && meta.audience) {
        audienceKey = meta.audience;
        audienceLabel = typeof meta?.groupName === 'string' && meta.groupName
          ? meta.groupName
          : formatAudienceLabel(audienceKey, groupNamesMap);
      }
    } catch {}

    const tail = getPhoneTail(m.recipientPhone);
    const sentIso = m.sentAt ? new Date(m.sentAt).toISOString() : new Date(m.createdAt).toISOString();

    if (tail && ['sent', 'delivered', 'read'].includes(m.status)) {
      if (!sentPhoneByAudience.has(audienceKey)) {
        sentPhoneByAudience.set(audienceKey, new Map());
      }
      const audMap = sentPhoneByAudience.get(audienceKey)!;
      if (!audMap.has(tail)) audMap.set(tail, sentIso);
      if (!allSentPhoneMap.has(tail)) allSentPhoneMap.set(tail, sentIso);
    }

    sentMessages.push({
      id: m.id,
      campaignId: m.campaignId,
      campaignName: camp?.name || 'WhatsApp Campaign',
      audienceKey,
      audienceLabel,
      recipientPhone: m.recipientPhone,
      phoneTail: tail,
      recipientName: m.recipientName || m.recipientPhone,
      status: m.status,
      sentAt: m.sentAt ? new Date(m.sentAt).toISOString() : null,
      error: m.error || null,
      createdAt: new Date(m.createdAt).toISOString(),
    });
  }

  const sentCampaigns = campaigns.map((c) => {
    const audienceKey = parseAudienceKeyFromCampaign(c);
    return {
      id: c.id,
      name: c.name,
      audienceKey,
      audienceLabel: formatAudienceLabel(audienceKey, groupNamesMap),
      status: c.status,
      totalRecipients: c.totalRecipients || 0,
      sentCount: c.sentCount || 0,
      failedCount: c.failedCount || 0,
      createdAt: new Date(c.createdAt).toISOString(),
    };
  });

  return {
    sentStatsByAudience,
    sentMessages,
    sentCampaigns,
    sentPhoneByAudience,
    allSentPhoneMap,
  };
}

/**
 * GET /api/marketing/occasions/send?audience=all_leads|past_customers|inactive_60_days|group:<id>
 * Returns tenant audience counts, custom customer groups with send status, already-sent filtering, and Sent log.
 */
export async function GET(request: NextRequest) {
  try {
    const user = await getAuthUser(request);
    if (!user?.tenantId) {
      return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
    }
    const planGate = await requireBgosRepeatCampaignsAccess(user);
    if (!planGate.ok) return planGate.response;

    const searchParams = new URL(request.url).searchParams;
    const audience = normalizeAudienceKey(searchParams.get('audience'));
    const forceSyncTemplates = searchParams.get('syncTemplates') === '1';

    const fetchTenantTemplateBuckets = async () => {
      const rows = await db.campaignTemplate
        .findMany({
          where: { tenantId: user.tenantId },
          take: 100,
          orderBy: [{ isApproved: 'desc' }, { updatedAt: 'desc' }],
          select: {
            id: true,
            name: true,
            content: true,
            language: true,
            templateType: true,
            status: true,
            isApproved: true,
          },
        })
        .catch(() => []);

      const list = Array.isArray(rows) ? rows : [];
      const approved = list
        .filter((r) => Boolean(r.isApproved) || String(r.status || '').toLowerCase() === 'approved')
        .map((r) => ({
          id: r.id,
          name: r.name,
          bodyText: r.content,
          language: r.language || 'en_US',
          templateType: r.templateType || 'text',
          status: 'approved',
        }));
      const pending = list
        .filter((r) => !r.isApproved && String(r.status || '').toLowerCase() === 'pending')
        .map((r) => ({
          id: r.id,
          name: r.name,
          bodyText: r.content,
          language: r.language || 'en_US',
          templateType: r.templateType || 'text',
          status: 'pending',
        }));
      return { approved, pending };
    };

    const [{ counts, recipients }, waStatus, initialTemplates, tenantGroups, publicSiteUrl] = await Promise.all([
      resolveOccasionRecipients(user.tenantId, audience),
      checkWhatsAppCredits(user.tenantId).catch(() => ({ allowed: false, reason: 'Unavailable' })),
      fetchTenantTemplateBuckets(),
      db.group
        .findMany({
          where: { tenantId: user.tenantId },
          select: { id: true, name: true, color: true, icon: true, memberCount: true, type: true },
          orderBy: { name: 'asc' },
        })
        .catch(() => []),
      resolveTenantPublicSiteUrl(user.tenantId),
    ]);

    let templates = initialTemplates.approved;
    let pendingTemplates = initialTemplates.pending;
    let templateSyncNotice: string | null = null;
    let templateSyncSummary: {
      ok: boolean;
      total: number;
      synced: number;
      created: number;
      approvedCount: number;
      pendingCount: number;
    } | null = null;

    if (forceSyncTemplates || (waStatus?.allowed && templates.length === 0)) {
      const syncRes = await syncTenantMetaTemplates(user.tenantId).catch(() => null);
      if (syncRes) {
        if (syncRes.ok) {
          const refreshed = await fetchTenantTemplateBuckets();
          templates = refreshed.approved;
          pendingTemplates = refreshed.pending;
          templateSyncSummary = {
            ok: true,
            total: syncRes.total,
            synced: syncRes.synced,
            created: syncRes.created,
            approvedCount: templates.length,
            pendingCount: pendingTemplates.length,
          };
          if (forceSyncTemplates && syncRes.error) {
            templateSyncNotice = syncRes.error;
          } else if (forceSyncTemplates && templates.length === 0) {
            templateSyncNotice =
              pendingTemplates.length > 0
                ? `Synced ${syncRes.total} template(s) from Meta (${pendingTemplates.length} still pending Meta approval).`
                : syncRes.total === 0
                  ? 'Connected Meta WABA has 0 message templates yet. Tap "+ New" to create & submit one.'
                  : `Found ${syncRes.total} Meta template(s), none marked APPROVED yet.`;
          }
        } else if (forceSyncTemplates && syncRes.error) {
          templateSyncNotice = syncRes.error;
          templateSyncSummary = {
            ok: false,
            total: 0,
            synced: 0,
            created: 0,
            approvedCount: templates.length,
            pendingCount: pendingTemplates.length,
          };
        }
      }
    }

    const groupNamesMap = new Map(tenantGroups.map((g) => [g.id, g.name]));
    const history = await loadCampaignSentHistory(user.tenantId, groupNamesMap);

    const audSentMap = history.sentPhoneByAudience.get(audience);
    const annotatedRecipients = recipients.map((r) => {
      const tail = getPhoneTail(r.phone);
      const sentAtForAudience = tail ? audSentMap?.get(tail) ?? null : null;
      const sentAtAny = tail ? history.allSentPhoneMap.get(tail) ?? null : null;
      return {
        ...r,
        alreadySent: Boolean(sentAtForAudience || sentAtAny),
        alreadySentInGroup: Boolean(sentAtForAudience),
        lastSentAt: sentAtForAudience || sentAtAny,
      };
    });

    const alreadySentCount = annotatedRecipients.filter((r) => r.alreadySent).length;
    const unsentCount = Math.max(0, annotatedRecipients.length - alreadySentCount);

    const groups = (tenantGroups || []).map((g) => {
      const key = `group:${g.id}`;
      const stats = history.sentStatsByAudience[key] || null;
      return {
        key,
        id: g.id,
        name: g.name,
        count: g.memberCount || 0,
        color: g.color || '#10B981',
        icon: g.icon || 'group',
        type: g.type,
        lastCampaignTitle: stats?.lastCampaignTitle ?? null,
        lastSentAt: stats?.lastSentAt ?? null,
        sentCount: stats?.sentCount ?? 0,
      };
    });

    return NextResponse.json({
      success: true,
      audience,
      counts,
      totalInAudience: annotatedRecipients.length,
      alreadySentCount,
      unsentCount,
      segmentStats: history.sentStatsByAudience,
      groups,
      whatsappConnected: Boolean(waStatus?.allowed),
      whatsappReason: waStatus?.allowed ? null : waStatus?.reason || null,
      approvedTemplates: templates,
      pendingTemplates,
      publicSiteUrl,
      starterBlueprints: BGOS_GENERIC_MARKETING_BLUEPRINTS.map((bp) => ({
        ...bp,
        ctaUrl: bp.includePublicUrl ? publicSiteUrl : undefined,
      })),
      ...(templateSyncNotice ? { templateSyncNotice } : {}),
      ...(templateSyncSummary ? { templateSyncSummary } : {}),
      recipients: annotatedRecipients.slice(0, 100),
      sentCampaigns: history.sentCampaigns,
      sentMessages: history.sentMessages,
    });
  } catch (error: unknown) {
    console.error('[marketing/occasions/send] GET error:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to load campaign audience' },
      { status: 500 },
    );
  }
}

/**
 * POST /api/marketing/occasions/send
 * Dispatches or prepares a ready-to-send WhatsApp occasion / comeback campaign for the selected segment.
 */
export async function POST(request: NextRequest) {
  try {
    const user = await getAuthUser(request);
    if (!user?.tenantId) {
      return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
    }
    if (!['owner', 'admin', 'standalone_user'].includes(user.role)) {
      return NextResponse.json({ error: 'Not permitted' }, { status: 403 });
    }
    const planGate = await requireBgosRepeatCampaignsAccess(user);
    if (!planGate.ok) return planGate.response;

    const body = (await request.json().catch(() => ({}))) as {
      audience?: string;
      message?: string;
      title?: string;
      posterUrl?: string | null;
      brochureUrl?: string | null;
      templateName?: string;
      templateLanguage?: string;
      templateParams?: string[];
      sendVia?: 'whatsapp_api' | 'prepare_share';
      campaignId?: string | null;
      recipientIds?: string[];
      skipAlreadySent?: boolean;
    };

    const rawMessage = (body.message || '').trim();
    if (!rawMessage) {
      return NextResponse.json({ error: 'Campaign message is required' }, { status: 400 });
    }

    const audience = normalizeAudienceKey(body.audience);
    const skipAlreadySent = body.skipAlreadySent !== false;
    const { recipients: allSegmentRecipients } = await resolveOccasionRecipients(user.tenantId, audience);

    const groupIdValue = audience.startsWith('group:') ? audience.replace(/^group:/, '') : null;
    const targetGroupRow = groupIdValue
      ? await db.group
          .findFirst({ where: { id: groupIdValue, tenantId: user.tenantId }, select: { id: true, name: true } })
          .catch(() => null)
      : null;
    const groupNamesMap = new Map<string, string>(
      targetGroupRow ? [[targetGroupRow.id, targetGroupRow.name]] : [],
    );

    // Exclude phone numbers already sent a message when skipAlreadySent is enabled
    let skippedAlreadySent = 0;
    let eligibleRecipients = allSegmentRecipients;
    if (skipAlreadySent) {
      const history = await loadCampaignSentHistory(user.tenantId, groupNamesMap).catch(() => null);
      if (history) {
        const audSentMap = history.sentPhoneByAudience.get(audience);
        eligibleRecipients = allSegmentRecipients.filter((r) => {
          const tail = getPhoneTail(r.phone);
          const already = tail ? Boolean(audSentMap?.get(tail) || history.allSentPhoneMap.get(tail)) : false;
          if (already) skippedAlreadySent += 1;
          return !already;
        });
      }
    }

    const filterIds = Array.isArray(body.recipientIds) && body.recipientIds.length > 0
      ? new Set(body.recipientIds)
      : null;
    const selectedRecipients = (filterIds
      ? eligibleRecipients.filter((r) => filterIds.has(r.id))
      : eligibleRecipients
    ).slice(0, 50);

    const cleanBrochureUrl = body.brochureUrl?.trim() || '';
    const extraLinks: string[] = [];
    if (cleanBrochureUrl && body.sendVia !== 'whatsapp_api') {
      extraLinks.push(`Brochure & Rates: ${cleanBrochureUrl}`);
    }
    if (body.posterUrl?.trim() && body.sendVia !== 'whatsapp_api') {
      extraLinks.push(`Offer Details: ${body.posterUrl.trim()}`);
    }
    const suffix = extraLinks.length > 0 ? `\n\n${extraLinks.join('\n')}` : '';

    const prepared = selectedRecipients.map((r) => {
      const personalizedMessage = `${personalizeText(rawMessage, r.firstName)}${suffix}`;
      const digits = r.phone.replace(/\D/g, '');
      const waUrl = `https://wa.me/${digits}?text=${encodeURIComponent(personalizedMessage)}`;
      return {
        ...r,
        personalizedMessage,
        waUrl,
      };
    });

    const campaignTitle = (body.title || 'WhatsApp Repeat Campaign').trim();
    const sendVia = body.sendVia === 'whatsapp_api' ? 'whatsapp_api' : 'prepare_share';

    const ensureCampaignRecord = async (initialStatus: string): Promise<string | null> => {
      if (body.campaignId) {
        await db.campaign
          .updateMany({
            where: { id: body.campaignId, tenantId: user.tenantId },
            data: {
              status: initialStatus,
              totalRecipients: prepared.length,
              messageContent: rawMessage,
              mediaUrl: body.posterUrl || null,
              mediaType: body.posterUrl ? 'image' : null,
              audienceType: groupIdValue ? 'group' : 'segment',
              audienceId: groupIdValue,
              audienceFiltersJson: JSON.stringify({ segment: audience, groupId: groupIdValue || undefined }),
            },
          })
          .catch(() => {});
        return body.campaignId;
      }
      const created = await db.campaign
        .create({
          data: {
            tenantId: user.tenantId,
            workspaceId: user.workspaceId || null,
            name: campaignTitle,
            channel: 'whatsapp',
            type: audience === 'inactive_60_days' ? 're_engagement' : 'seasonal',
            status: initialStatus,
            messageContent: rawMessage,
            mediaUrl: body.posterUrl || null,
            mediaType: body.posterUrl ? 'image' : null,
            audienceType: groupIdValue ? 'group' : 'segment',
            audienceId: groupIdValue,
            audienceFiltersJson: JSON.stringify({ segment: audience, groupId: groupIdValue || undefined }),
            totalRecipients: prepared.length,
            createdById: user.id || 'system',
          },
        })
        .catch(() => null);
      return created?.id || null;
    };

    if (sendVia === 'prepare_share') {
      const campaignId = await ensureCampaignRecord('active');
      return NextResponse.json({
        success: true,
        mode: 'prepare_share',
        campaignId,
        totalRecipients: prepared.length,
        skippedAlreadySent,
        recipients: prepared,
      });
    }

    // Meta Cloud API dispatch requires connected WhatsApp Business account
    const waStatus = await checkWhatsAppCredits(user.tenantId);
    if (!waStatus.allowed) {
      return NextResponse.json(
        {
          error:
            waStatus.reason ||
            'Connect your WhatsApp Business API account in Integrations first, or use 1-Tap WhatsApp Share.',
        },
        { status: 403 },
      );
    }

    if (prepared.length === 0) {
      const emptyMsg =
        skippedAlreadySent > 0
          ? `All ${skippedAlreadySent} contacts in this group were already sent messages (visible in Sent section).`
          : 'No contacts with valid phone numbers in this group.';
      return NextResponse.json({ error: emptyMsg }, { status: 400 });
    }

    const requestedTemplateName = String(body.templateName || '').trim();
    if (!requestedTemplateName) {
      return NextResponse.json(
        {
          error:
            'An approved Meta WhatsApp template is required for WhatsApp API broadcasts. Select or submit a template first, or use 1-Tap Queue.',
        },
        { status: 400 },
      );
    }

    const matchedTemplate = await db.campaignTemplate
      .findFirst({
        where: { tenantId: user.tenantId, name: requestedTemplateName },
        select: {
          name: true,
          content: true,
          language: true,
          templateType: true,
          status: true,
          isApproved: true,
        },
      })
      .catch(() => null);

    const isTemplateApproved =
      Boolean(matchedTemplate) &&
      (Boolean(matchedTemplate?.isApproved) ||
        String(matchedTemplate?.status || '').toLowerCase() === 'approved');

    if (!isTemplateApproved || !matchedTemplate) {
      return NextResponse.json(
        {
          error: matchedTemplate
            ? `Template "${requestedTemplateName}" is "${matchedTemplate.status}" and not approved by Meta yet. Sync Meta status or pick an approved template.`
            : `Approved Meta template "${requestedTemplateName}" was not found. Sync from Meta or submit a new template first.`,
        },
        { status: 400 },
      );
    }

    const campaignId = await ensureCampaignRecord('running');

    let businessName = 'Our Team';
    try {
      const tenantRow = await db.tenant.findUnique({
        where: { id: user.tenantId },
        select: { name: true, settingsJson: true },
      });
      if (tenantRow?.name) businessName = tenantRow.name;
      if (tenantRow?.settingsJson) {
        const parsedSettings = JSON.parse(tenantRow.settingsJson) as Record<string, any>;
        const bpcName = parsedSettings?.bookingPageConfig?.businessName;
        if (typeof bpcName === 'string' && bpcName.trim()) businessName = bpcName.trim();
      }
    } catch {}

    const templateBodySource = matchedTemplate.content || '';
    const templateVarMatches = templateBodySource.match(/\{\{(\d+)\}\}/g) || [];
    const templateMaxVar = templateVarMatches.reduce((max, tok) => {
      const n = Number.parseInt(tok.replace(/[{}]/g, ''), 10);
      return Number.isFinite(n) && n > max ? n : max;
    }, 0);

    let sentCount = 0;
    let failedCount = 0;
    const errors: string[] = [];
    const safeFilename = `${businessName.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '') || 'Business'}-Brochure.pdf`;
    const normalizedHeaderType = String(matchedTemplate.templateType || '').toUpperCase();
    const headerMedia =
      normalizedHeaderType === 'IMAGE' && body.posterUrl
        ? { format: 'IMAGE' as const, url: body.posterUrl }
        : normalizedHeaderType === 'DOCUMENT' && cleanBrochureUrl
          ? { format: 'DOCUMENT' as const, url: cleanBrochureUrl, filename: safeFilename }
          : undefined;

    const dispatchSingleRecipient = async (r: (typeof selectedRecipients)[number]) => {
      const preparedItem = prepared.find((p) => p.id === r.id) || {
        ...r,
        personalizedMessage: personalizeText(rawMessage, r.firstName),
      };

      const customParams = Array.isArray(body.templateParams) ? body.templateParams : null;
      const defaultSlots = [r.firstName || 'there', businessName, rawMessage.slice(0, 500)];
      const templateParams = Array.from({ length: templateMaxVar }, (_, i) => {
        const rawSlot = customParams?.[i];
        if (typeof rawSlot === 'string' && rawSlot.trim()) {
          return rawSlot
            .trim()
            .replace(/\{FirstName\}/gi, r.firstName || 'there')
            .replace(/\{FullName\}/gi, r.name || r.firstName || 'there')
            .replace(/\{BusinessName\}/gi, businessName);
        }
        return defaultSlots[i] || businessName;
      });
      const built = buildMetaTemplateSendPayload(
        requestedTemplateName,
        templateParams,
        body.templateLanguage || matchedTemplate.language || 'en',
        undefined,
        headerMedia,
      );
      const sendResult = await sendWhatsAppMessage({
        tenantId: user.tenantId,
        to: r.phone,
        message: preparedItem.personalizedMessage,
        type: 'template',
        templateName: built.templateName,
        templateLanguage: built.templateLanguage,
        templateComponents: built.templateComponents,
      });

      if (campaignId && (db as any).campaignMessage?.create) {
        await db.campaignMessage
          .create({
            data: {
              campaignId,
              recipientPhone: r.phone,
              recipientName: r.name,
              recipientId: r.source === 'customer' ? r.id : null,
              status: sendResult.success ? 'sent' : 'failed',
              externalId: sendResult.messageId || null,
              sentAt: sendResult.success ? new Date() : null,
              error: sendResult.success ? null : sendResult.error || 'Failed to deliver',
              metadataJson: JSON.stringify({
                audience,
                groupId: groupIdValue || undefined,
                groupName: targetGroupRow?.name || undefined,
                source: r.source,
                campaignTitle,
              }),
            },
          })
          .catch(() => {});
      }

      if (sendResult.success) {
        sentCount += 1;
        await recordWhatsAppOutboundInboxMessage({
          tenantId: user.tenantId,
          workspaceId: user.workspaceId || null,
          phone: r.phone,
          customerName: r.name,
          leadId: r.source === 'lead' ? r.id : null,
          content: preparedItem.personalizedMessage,
          messageType: body.templateName ? 'template' : body.posterUrl ? 'image' : cleanBrochureUrl ? 'document' : 'text',
          mediaUrl: body.posterUrl || cleanBrochureUrl || null,
          externalId: sendResult.messageId || null,
          senderName: `${businessName} Campaign`,
          metadataJson: {
            campaignTitle,
            campaignId: campaignId || undefined,
            audience,
            templateName: body.templateName || undefined,
            brochureUrl: cleanBrochureUrl || undefined,
          },
        });

        // Follow up with PDF document attachment if primary message was template or image (and not already sent via template header)
        if (cleanBrochureUrl && (body.templateName || body.posterUrl) && normalizedHeaderType !== 'DOCUMENT') {
          const docCaption = `Here is our updated brochure & rates for ${businessName} 📄 Reply anytime to ask questions or book!`;
          const docRes = await sendWhatsAppMessage({
            tenantId: user.tenantId,
            to: r.phone,
            message: docCaption,
            type: 'document',
            mediaUrl: cleanBrochureUrl,
            mediaFilename: safeFilename,
          });
          if (docRes.success) {
            await recordWhatsAppOutboundInboxMessage({
              tenantId: user.tenantId,
              workspaceId: user.workspaceId || null,
              phone: r.phone,
              customerName: r.name,
              leadId: r.source === 'lead' ? r.id : null,
              content: docCaption,
              messageType: 'document',
              mediaUrl: cleanBrochureUrl,
              externalId: docRes.messageId || null,
              senderName: `${businessName} Campaign`,
              metadataJson: {
                campaignTitle,
                campaignId: campaignId || undefined,
                brochureAttachment: true,
              },
            });
          }
        }
      } else {
        failedCount += 1;
        const rawErr = String(sendResult.error || '');
        const friendlyErr = /131047|re-engagement/i.test(rawErr)
          ? '24h chat window closed — use an approved WhatsApp Template (#131047).'
          : /141006|payment method/i.test(rawErr)
            ? 'Meta billing payment method required for business-initiated broadcasts (#141006).'
            : rawErr;
        if (friendlyErr && errors.length < 3) errors.push(`${r.name}: ${friendlyErr}`);
      }
    };

    const BATCH_SIZE = 5;
    for (let i = 0; i < selectedRecipients.length; i += BATCH_SIZE) {
      await Promise.all(
        selectedRecipients.slice(i, i + BATCH_SIZE).map((recipient) => dispatchSingleRecipient(recipient)),
      );
    }

    const campaignStatus = sentCount > 0 ? 'completed' : 'draft';
    if (campaignId && db.campaign?.updateMany) {
      try {
        await db.campaign.updateMany({
          where: { id: campaignId, tenantId: user.tenantId },
          data: {
            status: campaignStatus,
            totalRecipients: prepared.length,
            sentCount,
            failedCount,
          },
        });
      } catch {
        /* ignore non-critical campaign status update errors */
      }
    }

    return NextResponse.json({
      success: true,
      mode: 'whatsapp_api',
      campaignId,
      totalRecipients: prepared.length,
      skippedAlreadySent,
      sentCount,
      failedCount,
      errors,
    });
  } catch (error: unknown) {
    console.error('[marketing/occasions/send] POST error:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to dispatch campaign' },
      { status: 500 },
    );
  }
}

/**
 * PATCH /api/marketing/occasions/send
 * Logs a manual 1-tap WhatsApp share (or failed retry) into CampaignMessage so it appears in the Sent section.
 */
export async function PATCH(request: NextRequest) {
  try {
    const user = await getAuthUser(request);
    if (!user?.tenantId) {
      return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
    }
    const planGate = await requireBgosRepeatCampaignsAccess(user);
    if (!planGate.ok) return planGate.response;

    const body = (await request.json().catch(() => ({}))) as {
      campaignId?: string | null;
      messageId?: string | null;
      recipientPhone?: string;
      recipientName?: string;
      audience?: string;
      title?: string;
      status?: 'sent' | 'failed';
    };

    const nextStatus = body.status === 'failed' ? 'failed' : 'sent';
    const audience = normalizeAudienceKey(body.audience);
    const groupIdValue = audience.startsWith('group:') ? audience.replace(/^group:/, '') : null;

    if (body.messageId) {
      await db.campaignMessage
        .updateMany({
          where: { id: body.messageId },
          data: {
            status: nextStatus,
            sentAt: nextStatus === 'sent' ? new Date() : null,
            error: nextStatus === 'sent' ? null : undefined,
          },
        })
        .catch(() => {});
      return NextResponse.json({ success: true, messageId: body.messageId });
    }

    const phone = normalizePhoneDigits(body.recipientPhone);
    if (!phone) {
      return NextResponse.json({ error: 'Valid recipientPhone required' }, { status: 400 });
    }

    let campaignId = body.campaignId || null;
    if (!campaignId) {
      const created = await db.campaign
        .create({
          data: {
            tenantId: user.tenantId,
            workspaceId: user.workspaceId || null,
            name: (body.title || 'WhatsApp 1-Tap Broadcast').trim(),
            channel: 'whatsapp',
            type: 'seasonal',
            status: 'completed',
            messageContent: 'Manual WhatsApp Share',
            audienceType: groupIdValue ? 'group' : 'segment',
            audienceId: groupIdValue,
            audienceFiltersJson: JSON.stringify({ segment: audience, groupId: groupIdValue || undefined }),
            totalRecipients: 1,
            sentCount: 1,
            createdById: user.id || 'system',
          },
        })
        .catch(() => null);
      campaignId = created?.id || null;
    }

    const targetGroupRow = groupIdValue
      ? await db.group
          .findFirst({ where: { id: groupIdValue, tenantId: user.tenantId }, select: { name: true } })
          .catch(() => null)
      : null;

    if (campaignId) {
      await db.campaignMessage
        .create({
          data: {
            campaignId,
            recipientPhone: phone,
            recipientName: body.recipientName || phone,
            status: nextStatus,
            sentAt: nextStatus === 'sent' ? new Date() : null,
            metadataJson: JSON.stringify({
              audience,
              groupId: groupIdValue || undefined,
              groupName: targetGroupRow?.name || undefined,
              source: 'manual_wa_me',
              campaignTitle: body.title || 'WhatsApp 1-Tap Broadcast',
            }),
          },
        })
        .catch(() => {});

      const totalSent = await db.campaignMessage
        .count({ where: { campaignId, status: 'sent' } })
        .catch(() => 0);
      if (totalSent > 0) {
        await db.campaign
          .updateMany({
            where: { id: campaignId, tenantId: user.tenantId },
            data: { status: 'completed', sentCount: totalSent },
          })
          .catch(() => {});
      }
    }

    return NextResponse.json({ success: true, campaignId });
  } catch (error: unknown) {
    console.error('[marketing/occasions/send] PATCH error:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to update sent log' },
      { status: 500 },
    );
  }
}
