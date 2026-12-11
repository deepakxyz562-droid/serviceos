import { NextRequest, NextResponse } from 'next/server';
import { requireApiKey } from '@/lib/api-key-auth';
import { db } from '@/lib/db';
import { sendWhatsAppMessage } from '@/lib/whatsapp-send';
import { buildMetaTemplateSendPayload } from '@/lib/bgos-meta-templates';
import { buildTrackedCampaignUrl, parseCampaignConfig } from '@/lib/whatsapp/campaign-engine';

/**
 * POST /api/v1/campaigns/trigger
 * Public API endpoint (`x-api-key`, scope: `campaigns:write` or `*`) to trigger
 * an event-based or ongoing WhatsApp campaign template for a recipient.
 */
export async function POST(request: NextRequest) {
  const [apiUser, errorRes] = await requireApiKey(request, 'campaigns:write');
  if (errorRes || !apiUser) return errorRes!;
  if (!apiUser.tenantId) {
    return NextResponse.json({ error: 'API key has no associated tenant' }, { status: 400 });
  }

  const body = await request.json().catch(() => null);
  if (!body || typeof body !== 'object') {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }

  const campaignId = String(body.campaignId || '').trim();
  const phone = String(body.phone || body.to || '').trim();
  const recipientName = String(body.name || 'Customer').trim();
  const params: string[] = Array.isArray(body.params) ? body.params : [recipientName];

  if (!campaignId || !phone) {
    return NextResponse.json({ error: 'campaignId and phone are required' }, { status: 400 });
  }

  const campaign = await db.campaign.findFirst({
    where: { id: campaignId, tenantId: apiUser.tenantId },
  });
  if (!campaign) {
    return NextResponse.json({ error: 'Campaign not found' }, { status: 404 });
  }

  const msgRow = await db.campaignMessage.create({
    data: {
      campaignId: campaign.id,
      recipientName,
      recipientPhone: phone,
      recipientEmail: typeof body.email === 'string' ? body.email : null,
      status: 'pending',
    },
  });

  const cfg = parseCampaignConfig(campaign.followUpSequenceJson);
  const buttonParam =
    cfg.trackClicks && campaign.ctaUrl
      ? buildTrackedCampaignUrl(msgRow.id, campaign.ctaUrl)
      : campaign.ctaUrl || undefined;

  const templatePayload = buildMetaTemplateSendPayload(
    campaign.templateId || campaign.messageContent,
    params,
    typeof body.language === 'string' ? body.language : 'en_US',
    buttonParam,
  );

  const sendRes = await sendWhatsAppMessage({
    tenantId: apiUser.tenantId,
    to: phone,
    message: campaign.messageContent,
    type: 'template',
    templateName: templatePayload.templateName,
    templateLanguage: templatePayload.templateLanguage,
    templateComponents: templatePayload.templateComponents,
  });

  await db.campaignMessage.update({
    where: { id: msgRow.id },
    data: {
      status: sendRes.success ? 'sent' : 'failed',
      externalId: sendRes.messageId || null,
      sentAt: sendRes.success ? new Date() : null,
      error: sendRes.error || null,
    },
  });

  await db.campaign.update({
    where: { id: campaign.id },
    data: {
      totalRecipients: { increment: 1 },
      ...(sendRes.success ? { sentCount: { increment: 1 } } : { failedCount: { increment: 1 } }),
    },
  });

  return NextResponse.json({
    success: sendRes.success,
    campaignMessageId: msgRow.id,
    messageId: sendRes.messageId,
    error: sendRes.error,
  }, { status: sendRes.success ? 200 : 400 });
}
