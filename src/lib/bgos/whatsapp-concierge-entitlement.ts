import { db } from '@/lib/db';
import { getTenantBgosEntitlement } from '@/lib/bgos-entitlement';
import { normalizeLast10Digits } from './whatsapp-concierge-state';

export interface ConciergeEntitlementSummary {
  tenantId: string | null;
  entitled: boolean;
  isPaid: boolean;
  isTrial: boolean;
  trialDaysLeft: number;
  plan: string;
}

/**
 * Resolve whether a WhatsApp user already has an active BGOS subscription OR
 * active 7-day trial (via their linked gbpTenantId, synthetic phone email, or
 * Tenant.phone).
 */
export async function resolveConciergeEntitlement(params: {
  senderPhone: string;
  gbpTenantId?: string | null;
}): Promise<ConciergeEntitlementSummary> {
  let tenantId = params.gbpTenantId || null;
  const last10 = normalizeLast10Digits(params.senderPhone);
  const digits = (params.senderPhone || '').replace(/\D/g, '');

  if (!tenantId && digits) {
    const userByEmail = await db.user
      .findUnique({
        where: { email: `phone_${digits}@bgos.site` },
        select: { tenantId: true },
      })
      .catch(() => null);
    if (userByEmail?.tenantId) {
      tenantId = userByEmail.tenantId;
    }
  }

  if (!tenantId && last10) {
    const tenantByPhone = await db.tenant
      .findFirst({
        where: {
          phone: { contains: last10 },
          product: 'bgos',
        },
        orderBy: { updatedAt: 'desc' },
        select: { id: true },
      })
      .catch(() => null);
    if (tenantByPhone?.id) {
      tenantId = tenantByPhone.id;
    }
  }

  if (!tenantId) {
    return {
      tenantId: null,
      entitled: false,
      isPaid: false,
      isTrial: false,
      trialDaysLeft: 0,
      plan: 'free',
    };
  }

  try {
    const { entitlement } = await getTenantBgosEntitlement(tenantId);
    return {
      tenantId,
      entitled: Boolean(entitlement?.entitled),
      isPaid: Boolean(entitlement?.isPaid),
      isTrial: Boolean(entitlement?.isTrial),
      trialDaysLeft: Number(entitlement?.trialDaysLeft || 0),
      plan: String(entitlement?.plan || 'free'),
    };
  } catch {
    return {
      tenantId,
      entitled: false,
      isPaid: false,
      isTrial: false,
      trialDaysLeft: 0,
      plan: 'free',
    };
  }
}
