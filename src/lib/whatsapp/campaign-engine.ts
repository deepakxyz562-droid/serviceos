import { db } from '@/lib/db';
import { sendWhatsAppMessage } from '@/lib/whatsapp-send';
import { sendEmail, resolveSmtpConfig } from '@/lib/email-send';
import { getAppUrl } from '@/lib/auth';

export interface PostReplyFlowConfig {
  action: 'none' | 'opt_out' | 'send_products' | 'send_interactive_list' | 'send_custom_reply' | 'trigger_workflow';
  customReplyText?: string;
  workflowId?: string;
  catalogId?: string;
  interactiveList?: {
    buttonText: string;
    bodyText: string;
    sections: Array<{ title: string; rows: Array<{ id: string; title: string; description?: string }> }>;
  };
}

export interface CampaignAutomationConfig {
  mode: 'one_time' | 'ongoing' | 'triggered';
  triggerEvent?: string;
  autoRetry?: { enabled: boolean; maxRetries: number; delayMinutes?: number };
  fallback?: { enabled: boolean; channel: 'email' | 'sms' | 'none'; message?: string; subject?: string };
  trackClicks?: boolean;
  conversionEventName?: string;
  postReplyFlow?: PostReplyFlowConfig;
}

export function parseCampaignConfig(followUpSequenceJson?: string | null): CampaignAutomationConfig {
  if (!followUpSequenceJson) return { mode: 'one_time' };
  try {
    const parsed = JSON.parse(followUpSequenceJson);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed) && parsed.__bgosCampaignConfig) {
      return parsed.__bgosCampaignConfig as CampaignAutomationConfig;
    }
    if (Array.isArray(parsed)) {
      const entry = parsed.find((x) => x && typeof x === 'object' && x.__bgosCampaignConfig);
      if (entry?.__bgosCampaignConfig) return entry.__bgosCampaignConfig;
    }
  } catch { /* ignore */ }
  return { mode: 'one_time' };
}

export function serializeCampaignConfig(config: CampaignAutomationConfig): string {
  return JSON.stringify({ __bgosCampaignConfig: config });
}

export function buildTrackedCampaignUrl(messageId: string, destinationUrl: string): string {
  const base = getAppUrl().replace(/\/+$/, '');
  return `${base}/api/campaigns/track/${encodeURIComponent(messageId)}?to=${encodeURIComponent(destinationUrl)}`;
}

/**
 * Record WhatsApp delivery/read/failed status on CampaignMessage and trigger
 * auto-retries or SMS/Email fallback when configured.
 */
export async function handleWhatsAppCampaignStatusWebhook(status: Record<string, unknown>): Promise<boolean> {
  const messageId = typeof status.id === 'string' ? status.id : '';
  const state = typeof status.status === 'string' ? status.status.toLowerCase() : '';
  if (!messageId || !state) return false;

  const cm = await db.campaignMessage.findFirst({
    where: { externalId: messageId },
  }).catch(() => null);
  if (!cm) return false;

  const campaign = await db.campaign.findUnique({ where: { id: cm.campaignId } }).catch(() => null);
  if (!campaign) return false;

  const now = new Date();
  const cfg = parseCampaignConfig(campaign.followUpSequenceJson);

  if (state === 'delivered' && !cm.deliveredAt) {
    await db.campaignMessage.update({
      where: { id: cm.id },
      data: { status: cm.readAt ? 'read' : 'delivered', deliveredAt: now },
    });
    await db.campaign.update({
      where: { id: campaign.id },
      data: { deliveredCount: { increment: 1 } },
    });
    return true;
  }

  if (state === 'read' && !cm.readAt) {
    await db.campaignMessage.update({
      where: { id: cm.id },
      data: {
        status: 'read',
        readAt: now,
        ...(cm.deliveredAt ? {} : { deliveredAt: now }),
      },
    });
    await db.campaign.update({
      where: { id: campaign.id },
      data: {
        readCount: { increment: 1 },
        ...(cm.deliveredAt ? {} : { deliveredCount: { increment: 1 } }),
      },
    });
    return true;
  }

  if (state === 'failed') {
    const errors = Array.isArray(status.errors) ? status.errors : [];
    const errText =
      (errors[0] as any)?.message || (errors[0] as any)?.title || 'WhatsApp delivery failed';

    let meta: Record<string, any> = {};
    try { meta = JSON.parse(cm.metadataJson || '{}'); } catch {}
    const retryCount = Number(meta.retryCount || 0);

    // 1. Auto-retry if enabled and retries remain
    if (cfg.autoRetry?.enabled && retryCount < (cfg.autoRetry.maxRetries || 1) && campaign.tenantId) {
      const retryRes = await sendWhatsAppMessage({
        tenantId: campaign.tenantId,
        to: cm.recipientPhone,
        message: campaign.messageContent,
        type: 'text',
      }).catch(() => ({ success: false, messageId: undefined }));

      if (retryRes.success && retryRes.messageId) {
        await db.campaignMessage.update({
          where: { id: cm.id },
          data: {
            externalId: retryRes.messageId,
            status: 'sent',
            metadataJson: JSON.stringify({ ...meta, retryCount: retryCount + 1, lastRetryAt: now.toISOString() }),
          },
        });
        return true;
      }
    }

    // 2. Fallback channel (Email) if configured
    let fallbackNote = '';
    if (cfg.fallback?.enabled && cfg.fallback.channel === 'email' && cm.recipientEmail && campaign.tenantId) {
      try {
        const smtp = await resolveSmtpConfig(campaign.tenantId);
        if (smtp) {
          const fallbackBody = cfg.fallback.message || campaign.messageContent;
          const emailRes = await sendEmail(
            {
              to: cm.recipientEmail,
              subject: cfg.fallback.subject || campaign.name,
              html: `<p>${fallbackBody.replace(/\n/g, '<br>')}</p>`,
              text: fallbackBody,
            },
            smtp,
          );
          if (emailRes.success) {
            fallbackNote = 'fallback_email_sent';
          }
        }
      } catch {}
    }

    await db.campaignMessage.update({
      where: { id: cm.id },
      data: {
        status: 'failed',
        error: errText,
        metadataJson: JSON.stringify({ ...meta, retryCount, ...(fallbackNote ? { fallbackNote } : {}) }),
      },
    });
    if (cm.status !== 'failed') {
      await db.campaign.update({
        where: { id: campaign.id },
        data: { failedCount: { increment: 1 } },
      });
    }
    return true;
  }

  return false;
}

/**
 * Handles STOP / Opt-Out keywords and executes configured campaign post-reply flows.
 */
export async function handleInboundCampaignReplyFlow(params: {
  tenantId: string;
  senderPhone: string;
  messageText: string;
}): Promise<{ handled: boolean; optedOut?: boolean; actionExecuted?: string }> {
  const { tenantId, senderPhone, messageText } = params;
  const trimmed = messageText.trim();
  const digits = senderPhone.replace(/\D/g, '');
  const tail = digits.length >= 10 ? digits.slice(-10) : digits;

  const isOptOutKeyword = /^(stop|unsubscribe|opt\s*out|cancel|stop promotions)$/i.test(trimmed);

  // Locate most recent campaign message sent to this phone within 30 days
  const recentMsg = tail
    ? await db.campaignMessage.findFirst({
        where: {
          recipientPhone: { endsWith: tail },
          sentAt: { gte: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000) },
        },
        orderBy: { sentAt: 'desc' },
      }).catch(() => null)
    : null;

  const campaign = recentMsg
    ? await db.campaign.findFirst({ where: { id: recentMsg.campaignId, tenantId } }).catch(() => null)
    : null;

  if (isOptOutKeyword) {
    if (recentMsg && !recentMsg.unsubscribedAt) {
      await db.campaignMessage.update({
        where: { id: recentMsg.id },
        data: { status: 'unsubscribed', unsubscribedAt: new Date() },
      });
    }
    if (tail) {
      const contact = await db.contact.findFirst({
        where: { tenantId, phone: { endsWith: tail } },
      }).catch(() => null);
      if (contact) {
        let cf: Record<string, any> = {};
        try { cf = JSON.parse(contact.customFieldsJson || '{}'); } catch {}
        await db.contact.update({
          where: { id: contact.id },
          data: {
            customFieldsJson: JSON.stringify({ ...cf, whatsappOptOut: true, whatsappOptOutAt: new Date().toISOString() }),
          },
        }).catch(() => null);
      }
    }
    await sendWhatsAppMessage({
      tenantId,
      to: senderPhone,
      message: 'You have been unsubscribed from promotional WhatsApp campaigns. Reply START anytime to re-subscribe.',
      type: 'text',
    }).catch(() => null);
    return { handled: true, optedOut: true, actionExecuted: 'opt_out' };
  }

  if (!recentMsg || !campaign) {
    return { handled: false };
  }

  // Record campaign reply metric once per recipient message
  if (!recentMsg.repliedAt) {
    await db.campaignMessage.update({
      where: { id: recentMsg.id },
      data: { repliedAt: new Date() },
    });
    await db.campaign.update({
      where: { id: campaign.id },
      data: { repliedCount: { increment: 1 } },
    });
  }

  const cfg = parseCampaignConfig(campaign.followUpSequenceJson);
  const postReply = cfg.postReplyFlow;
  if (!postReply || postReply.action === 'none') {
    return { handled: false };
  }

  if (postReply.action === 'send_custom_reply' && postReply.customReplyText) {
    await sendWhatsAppMessage({
      tenantId,
      to: senderPhone,
      message: postReply.customReplyText,
      type: 'text',
    });
    return { handled: true, actionExecuted: 'send_custom_reply' };
  }

  if (postReply.action === 'send_interactive_list' && postReply.interactiveList) {
    await sendWhatsAppMessage({
      tenantId,
      to: senderPhone,
      message: postReply.interactiveList.bodyText || 'Please choose an option below:',
      type: 'interactive_list',
      interactiveList: {
        buttonText: postReply.interactiveList.buttonText || 'Select',
        sections: postReply.interactiveList.sections,
      },
    });
    return { handled: true, actionExecuted: 'send_interactive_list' };
  }

  if (postReply.action === 'send_products') {
    const tenant = await db.tenant.findUnique({ where: { id: tenantId }, select: { name: true, settingsJson: true } }).catch(() => null);
    let settings: Record<string, any> = {};
    try { settings = JSON.parse(tenant?.settingsJson || '{}'); } catch {}
    const products = Array.isArray(settings?.bgosStoreProducts) ? settings.bgosStoreProducts.slice(0, 10) : [];
    if (postReply.catalogId) {
      await sendWhatsAppMessage({
        tenantId,
        to: senderPhone,
        message: 'Browse our featured catalog:',
        type: 'catalog',
        catalogMessage: { catalogId: postReply.catalogId },
      });
    } else if (products.length > 0) {
      await sendWhatsAppMessage({
        tenantId,
        to: senderPhone,
        message: `Top products & services from ${tenant?.name || 'our store'}:`,
        type: 'interactive_list',
        interactiveList: {
          buttonText: 'View Products',
          sections: [{
            title: 'Catalog',
            rows: products.map((p: any, idx: number) => ({
              id: `prod_${p.id || idx}`,
              title: String(p.name || 'Item').slice(0, 24),
              description: p.price ? `${p.currency || '₹'}${p.price}` : undefined,
            })),
          }],
        },
      });
    }
    return { handled: true, actionExecuted: 'send_products' };
  }

  if (postReply.action === 'trigger_workflow' && postReply.workflowId) {
    const wf = await db.workflow.findFirst({ where: { id: postReply.workflowId, tenantId, active: true } }).catch(() => null);
    if (wf) {
      const { executeWorkflow } = await import('@/lib/workflow-executor');
      await executeWorkflow(
        wf.id,
        JSON.parse(wf.nodesJson || '[]'),
        JSON.parse(wf.edgesJson || '[]'),
        { triggerType: 'campaign_reply', tenantId, senderPhone, messageText, campaignId: campaign.id },
      );
    }
    return { handled: true, actionExecuted: 'trigger_workflow' };
  }

  return { handled: false };
}

/**
 * Logs a Custom Event (`TimelineEvent`) and attributes conversions back to any
 * matching recent `CampaignMessage` whose campaign tracks that event.
 */
export async function recordCustomEvent(params: {
  tenantId: string;
  eventName: string;
  customerId?: string | null;
  customerPhone?: string | null;
  customerEmail?: string | null;
  metadata?: Record<string, unknown>;
  actorId?: string | null;
  actorName?: string | null;
}) {
  const { tenantId, eventName, customerId, customerPhone, customerEmail, metadata, actorId, actorName } = params;

  const event = await db.timelineEvent.create({
    data: {
      tenantId,
      customerId: customerId || customerPhone || customerEmail || 'anonymous',
      eventType: `custom:${eventName}`,
      title: eventName,
      description: metadata ? JSON.stringify(metadata).slice(0, 300) : `Custom event ${eventName}`,
      actorId: actorId || null,
      actorName: actorName || null,
      actorType: actorId ? 'api' : 'system',
      metadataJson: JSON.stringify({ eventName, ...(metadata || {}), customerPhone, customerEmail }),
    },
  });

  // Attribute conversion if phone or email matches a recent CampaignMessage
  const tail = customerPhone ? customerPhone.replace(/\D/g, '').slice(-10) : '';
  if (tail || customerEmail) {
    const recentMsgs = await db.campaignMessage.findMany({
      where: {
        OR: [
          ...(tail ? [{ recipientPhone: { endsWith: tail } }] : []),
          ...(customerEmail ? [{ recipientEmail: customerEmail }] : []),
        ],
        convertedAt: null,
        sentAt: { gte: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000) },
      },
      orderBy: { sentAt: 'desc' },
      take: 5,
    }).catch(() => []);

    for (const msg of recentMsgs) {
      const camp = await db.campaign.findFirst({ where: { id: msg.campaignId, tenantId } }).catch(() => null);
      if (!camp) continue;
      const cfg = parseCampaignConfig(camp.followUpSequenceJson);
      if (!cfg.conversionEventName || cfg.conversionEventName === eventName) {
        await db.campaignMessage.update({
          where: { id: msg.id },
          data: { convertedAt: new Date() },
        });
        await db.campaign.update({
          where: { id: camp.id },
          data: { convertedCount: { increment: 1 } },
        });
        break;
      }
    }
  }

  return event;
}
