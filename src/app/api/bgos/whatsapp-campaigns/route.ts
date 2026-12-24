import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getAuthUser } from '@/lib/auth';
import { sendWhatsAppMessage } from '@/lib/whatsapp-send';
import { buildMetaTemplateSendPayload } from '@/lib/bgos-meta-templates';
import {
  buildTrackedCampaignUrl,
  parseCampaignConfig,
  serializeCampaignConfig,
  type CampaignAutomationConfig,
} from '@/lib/whatsapp/campaign-engine';

export const dynamic = 'force-dynamic';

/**
 * GET /api/bgos/whatsapp-campaigns
 * Lists tenant WhatsApp campaigns with automation config & live analytics.
 */
export async function GET() {
  const user = await getAuthUser();
  if (!user?.tenantId || user.role === 'customer') {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const campaigns = await db.campaign.findMany({
      where: { tenantId: user.tenantId, channel: 'whatsapp' },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });

    return NextResponse.json({
      campaigns: campaigns.map((c) => ({
        ...c,
        automation: parseCampaignConfig(c.followUpSequenceJson),
      })),
    });
  } catch (error) {
    console.error('[bgos/whatsapp-campaigns] GET error:', error);
    return NextResponse.json({ error: 'Failed to load WhatsApp campaigns' }, { status: 500 });
  }
}

/**
 * POST /api/bgos/whatsapp-campaigns
 * Creates and optionally launches/schedules a WhatsApp template campaign with:
 *   - mode: 'one_time' | 'ongoing' | 'triggered'
 *   - autoRetry, fallback (email), click tracking, conversionEventName, postReplyFlow
 */
export async function POST(request: NextRequest) {
  const user = await getAuthUser();
  if (!user?.tenantId || user.role === 'customer') {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const body = await request.json().catch(() => null);
  if (!body || typeof body !== 'object') {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }

  const name = String(body.name || '').trim();
  const templateName = String(body.templateName || '').trim();
  let templateLanguage = String(body.templateLanguage || 'en_US').trim() || 'en_US';
  const messageContent = String(body.messageContent || templateName || '').trim();
  if (!name || !templateName) {
    return NextResponse.json({ error: 'name and templateName are required' }, { status: 400 });
  }

  const approvedTemplate = await db.campaignTemplate
    .findFirst({
      where: { tenantId: user.tenantId, name: templateName },
      select: { id: true, name: true, language: true, status: true, isApproved: true },
    })
    .catch(() => null);

  const isTemplateApproved =
    Boolean(approvedTemplate) &&
    (Boolean(approvedTemplate?.isApproved) ||
      String(approvedTemplate?.status || '').toLowerCase() === 'approved');

  if (!isTemplateApproved || !approvedTemplate) {
    return NextResponse.json(
      {
        error: approvedTemplate
          ? `Template "${templateName}" is "${approvedTemplate.status}" and not approved by Meta yet. Sync Meta status or select an approved template.`
          : `Approved Meta template "${templateName}" was not found. Sync from Meta or submit a template in the Templates tab first.`,
      },
      { status: 400 },
    );
  }
  if (approvedTemplate.language) {
    templateLanguage = approvedTemplate.language;
  }

  const automation: CampaignAutomationConfig = {
    mode: body.mode === 'ongoing' || body.mode === 'triggered' ? body.mode : 'one_time',
    triggerEvent: typeof body.triggerEvent === 'string' ? body.triggerEvent : undefined,
    autoRetry: body.autoRetry?.enabled
      ? { enabled: true, maxRetries: Math.min(3, Number(body.autoRetry.maxRetries || 1)) }
      : { enabled: false, maxRetries: 0 },
    fallback: body.fallback?.enabled
      ? {
          enabled: true,
          channel: body.fallback.channel === 'email' ? 'email' : 'none',
          subject: body.fallback.subject || name,
          message: body.fallback.message || messageContent,
        }
      : { enabled: false, channel: 'none' },
    trackClicks: Boolean(body.trackClicks),
    conversionEventName: typeof body.conversionEventName === 'string' && body.conversionEventName.trim()
      ? body.conversionEventName.trim()
      : undefined,
    postReplyFlow: body.postReplyFlow?.action
      ? body.postReplyFlow
      : { action: 'none' },
  };

  // Resolve target audience from contacts + leads (respecting WhatsApp opt-out)
  const audienceType = String(body.audienceType || 'all');
  const isQrSegment =
    audienceType === 'qr_checkin' ||
    audienceType === 'qr_regulars' ||
    audienceType === 'qr_lapsed_14d';

  const [contacts, leads, loyaltyRows] = await Promise.all([
    isQrSegment || audienceType === 'leads'
      ? Promise.resolve([])
      : db.contact.findMany({
          where: {
            tenantId: user.tenantId,
            ...(user.workspaceId ? { OR: [{ workspaceId: user.workspaceId }, { workspaceId: null }] } : {}),
          },
          select: { id: true, name: true, phone: true, email: true, customFieldsJson: true },
          take: 500,
        }),
    audienceType === 'leads' || audienceType === 'all' || isQrSegment
      ? db.lead.findMany({
          where: { tenantId: user.tenantId, deletedAt: null },
          select: { id: true, customerId: true, name: true, phone: true, email: true, source: true, tagsJson: true },
          take: 500,
        })
      : Promise.resolve([]),
    isQrSegment
      ? db.loyaltyPoint
          .findMany({
            where: { tenantId: user.tenantId },
            select: { customerId: true, totalEarned: true, metadataJson: true },
            take: 500,
          })
          .catch(() => [])
      : Promise.resolve([]),
  ]);

  const lpMap = new Map<string, { visitCount: number; daysAgo: number | null }>();
  const nowMs = Date.now();
  for (const row of loyaltyRows) {
    if (!row.customerId) continue;
    let visits = row.totalEarned ?? 0;
    let daysAgo: number | null = null;
    try {
      const m = row.metadataJson ? JSON.parse(row.metadataJson) : {};
      if (typeof m.visitCount === 'number') visits = m.visitCount;
      if (typeof m.lastCheckinAt === 'string') {
        const ms = Date.parse(m.lastCheckinAt);
        if (Number.isFinite(ms)) daysAgo = Math.max(0, Math.floor((nowMs - ms) / 86_400_000));
      }
    } catch {}
    lpMap.set(row.customerId, { visitCount: visits, daysAgo });
  }

  const seenPhones = new Set<string>();
  const recipients: Array<{ id: string; name: string; phone: string; email: string | null }> = [];

  for (const c of contacts) {
    if (!c.phone) continue;
    let optedOut = false;
    try {
      const cf = JSON.parse(c.customFieldsJson || '{}');
      optedOut = Boolean(cf.whatsappOptOut);
    } catch {}
    if (optedOut) continue;
    const digits = c.phone.replace(/\D/g, '');
    if (digits.length < 8) continue;
    const key = digits.slice(-10);
    if (seenPhones.has(key)) continue;
    seenPhones.add(key);
    const fullName = (c.name || '').trim() || 'Customer';
    recipients.push({ id: c.id, name: fullName, phone: c.phone, email: c.email || null });
  }

  for (const l of leads) {
    if (!l.phone) continue;
    if (isQrSegment) {
      const isQr =
        l.source === 'counter_qr_checkin' ||
        (typeof l.tagsJson === 'string' && l.tagsJson.includes('qr_checkin'));
      if (!isQr) continue;
      const stats = l.customerId ? lpMap.get(l.customerId) : undefined;
      if (audienceType === 'qr_regulars') {
        const isReg =
          (stats && stats.visitCount >= 3) ||
          (typeof l.tagsJson === 'string' && l.tagsJson.includes('repeat_visitor'));
        if (!isReg) continue;
      }
      if (audienceType === 'qr_lapsed_14d') {
        if (!stats || stats.daysAgo === null || stats.daysAgo < 14) continue;
      }
    }
    const digits = l.phone.replace(/\D/g, '');
    if (digits.length < 8) continue;
    const key = digits.slice(-10);
    if (seenPhones.has(key)) continue;
    seenPhones.add(key);
    recipients.push({ id: l.id, name: l.name || 'Lead', phone: l.phone, email: l.email || null });
  }

  const sendNow = body.sendNow !== false && automation.mode !== 'triggered';
  const campaign = await db.campaign.create({
    data: {
      name,
      description: typeof body.description === 'string' ? body.description : `WhatsApp ${automation.mode} campaign`,
      type: typeof body.type === 'string' ? body.type : 'promotional',
      status: sendNow ? 'running' : automation.mode === 'triggered' ? 'active' : 'scheduled',
      audienceType,
      templateId: templateName,
      messageContent,
      ctaUrl: typeof body.ctaUrl === 'string' && body.ctaUrl.trim() ? body.ctaUrl.trim() : null,
      scheduledAt: body.scheduledAt ? new Date(body.scheduledAt) : null,
      channel: 'whatsapp',
      followUpSequenceJson: serializeCampaignConfig(automation),
      totalRecipients: recipients.length,
      createdById: user.id,
      tenantId: user.tenantId,
      workspaceId: user.workspaceId || null,
    },
  });

  let sentCount = 0;
  let failedCount = 0;
  const baseParams: string[] = Array.isArray(body.templateParams) ? body.templateParams : [];

  if (sendNow && recipients.length > 0) {
    for (const r of recipients) {
      const msgRow = await db.campaignMessage.create({
        data: {
          campaignId: campaign.id,
          recipientId: r.id,
          recipientName: r.name,
          recipientPhone: r.phone,
          recipientEmail: r.email,
          status: 'pending',
        },
      });

      const buttonParam =
        automation.trackClicks && campaign.ctaUrl
          ? buildTrackedCampaignUrl(msgRow.id, campaign.ctaUrl)
          : campaign.ctaUrl || undefined;

      const resolvedParams =
        baseParams.length > 0
          ? baseParams.map((p) => p.replace(/\{\{name\}\}/gi, r.name))
          : [r.name];

      const templatePayload = buildMetaTemplateSendPayload(
        templateName,
        resolvedParams,
        templateLanguage,
        buttonParam,
      );

      const sendRes = await sendWhatsAppMessage({
        tenantId: user.tenantId,
        to: r.phone,
        message: messageContent,
        type: 'template',
        templateName: templatePayload.templateName,
        templateLanguage: templatePayload.templateLanguage,
        templateComponents: templatePayload.templateComponents,
      });

      if (sendRes.success) {
        sentCount++;
        await db.campaignMessage.update({
          where: { id: msgRow.id },
          data: {
            status: 'sent',
            externalId: sendRes.messageId || null,
            sentAt: new Date(),
          },
        });
      } else {
        failedCount++;
        await db.campaignMessage.update({
          where: { id: msgRow.id },
          data: {
            status: 'failed',
            error: sendRes.error || 'Dispatch failed',
          },
        });
      }
    }

    await db.campaign.update({
      where: { id: campaign.id },
      data: {
        sentCount,
        failedCount,
        status: automation.mode === 'ongoing' ? 'active' : 'completed',
      },
    });
  }

  return NextResponse.json({
    success: true,
    campaign: {
      ...campaign,
      sentCount,
      failedCount,
      automation,
    },
  }, { status: 201 });
}
