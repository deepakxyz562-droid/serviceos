import { db } from '@/lib/db';
import { checkWhatsAppCredits } from '@/lib/credit-management';

export type WhatsAppBillingMode =
  | 'customer_direct'
  | 'bgos_managed'
  | 'provider_managed';

export interface WhatsAppBillingUsageSummary {
  billingMode: WhatsAppBillingMode;
  wabaConnected: boolean;
  displayPhoneNumber: string | null;
  metaBillingUrl: string;
  bgosMetaChargesCollected: number;
  totalDelivered: number;
  breakdown: {
    marketing: number;
    utility: number;
    authentication: number;
    service: number;
  };
  credits: {
    allowed: boolean;
    remaining: number | null;
    isOwnWhatsapp: boolean;
    plan: string;
  };
}

const VALID_MODES = new Set<WhatsAppBillingMode>([
  'customer_direct',
  'bgos_managed',
  'provider_managed',
]);

function parseSettings(raw?: string | Record<string, any> | null): Record<string, any> {
  if (!raw) return {};
  if (typeof raw === 'object' && !Array.isArray(raw)) return { ...raw };
  if (typeof raw === 'string') {
    try {
      return JSON.parse(raw) || {};
    } catch {
      return {};
    }
  }
  return {};
}

export async function getWhatsappBillingUsage(
  tenantId: string,
): Promise<WhatsAppBillingUsageSummary> {
  const since30d = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);

  const [tenant, waConfig, creditRes, campaignSentCount, outboundInboxCount] =
    await Promise.all([
      db.tenant
        .findUnique({
          where: { id: tenantId },
          select: { settingsJson: true },
        })
        .catch(() => null),
      db.whatsAppConfig
        .findUnique({
          where: { tenantId },
          select: { isActive: true, displayPhoneNumber: true, wabaId: true },
        })
        .catch(() => null),
      checkWhatsAppCredits(tenantId).catch(() => ({
        allowed: true,
        remaining: null,
        isOwnWhatsapp: false,
        plan: 'free',
      })),
      db.whatsAppCampaignRecipient
        .count({
          where: {
            tenantId,
            status: { in: ['sent', 'delivered', 'read'] },
            createdAt: { gte: since30d },
          },
        })
        .catch(() => 0),
      db.inboxMessage
        .count({
          where: {
            tenantId,
            channel: 'whatsapp',
            direction: 'outbound',
            createdAt: { gte: since30d },
          },
        })
        .catch(() => 0),
    ]);

  const settings = parseSettings(tenant?.settingsJson);
  const rawMode = settings.whatsappBillingMode as WhatsAppBillingMode | undefined;
  const billingMode: WhatsAppBillingMode =
    rawMode && VALID_MODES.has(rawMode) ? rawMode : 'customer_direct';

  const marketing = Number(campaignSentCount) || 0;
  const service = Math.max(0, (Number(outboundInboxCount) || 0) - marketing);
  const utility = 0;
  const authentication = 0;
  const totalDelivered = marketing + utility + authentication + service;

  return {
    billingMode,
    wabaConnected: Boolean(waConfig?.isActive || waConfig?.wabaId),
    displayPhoneNumber: waConfig?.displayPhoneNumber || null,
    metaBillingUrl: 'https://business.facebook.com/billing_hub/payment_settings',
    bgosMetaChargesCollected: 0,
    totalDelivered,
    breakdown: {
      marketing,
      utility,
      authentication,
      service,
    },
    credits: {
      allowed: Boolean(creditRes.allowed),
      remaining: typeof creditRes.remaining === 'number' ? creditRes.remaining : null,
      isOwnWhatsapp: Boolean(creditRes.isOwnWhatsapp),
      plan: creditRes.plan || 'free',
    },
  };
}

export async function saveWhatsappBillingMode(
  tenantId: string,
  billingMode: WhatsAppBillingMode,
): Promise<WhatsAppBillingUsageSummary> {
  if (!VALID_MODES.has(billingMode)) {
    throw new Error('Invalid billingMode. Use customer_direct, bgos_managed, or provider_managed.');
  }
  const tenant = await db.tenant.findUnique({
    where: { id: tenantId },
    select: { settingsJson: true },
  });
  if (!tenant) throw new Error('Workspace not found');

  const settings = parseSettings(tenant.settingsJson);
  settings.whatsappBillingMode = billingMode;
  await db.tenant.update({
    where: { id: tenantId },
    data: { settingsJson: JSON.stringify(settings) },
  });

  return getWhatsappBillingUsage(tenantId);
}
