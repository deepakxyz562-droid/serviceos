import { db } from '@/lib/db';
import { getTenantBgosEntitlement } from '@/lib/bgos-entitlement';
import { buildPhoneVariants, resolveBestPhoneUser } from '@/lib/phone-account-lookup';
import { normalizeLast10Digits } from './whatsapp-concierge-state';

export interface ConciergeEntitlementSummary {
  tenantId: string | null;
  entitled: boolean;
  isPaid: boolean;
  isTrial: boolean;
  trialDaysLeft: number;
  plan: string;
}

export interface ConciergePhoneAccountMatch {
  userId: string | null;
  tenantId: string | null;
  businessName?: string | null;
  category?: string | null;
  address?: string | null;
  city?: string | null;
  phone?: string | null;
  websiteSlug?: string | null;
  websiteUrl?: string | null;
  hasGbp?: boolean;
}

async function hydrateTenantProfileSummary(
  tenantId: string,
  initialTenant?: {
    name?: string | null;
    industry?: string | null;
    address?: string | null;
    city?: string | null;
    phone?: string | null;
    slug?: string | null;
    publicSlug?: string | null;
    settingsJson?: string | null;
  } | null,
): Promise<Omit<ConciergePhoneAccountMatch, 'userId'>> {
  let tenant = initialTenant;
  if (!tenant || tenant.industry === undefined || tenant.settingsJson === undefined) {
    const dbRow = await (db.tenant as any)
      ?.findUnique?.({
        where: { id: tenantId },
        select: {
          name: true,
          industry: true,
          address: true,
          city: true,
          phone: true,
          slug: true,
          publicSlug: true,
          settingsJson: true,
        },
      })
      .catch(() => null);
    if (dbRow) tenant = dbRow;
  }
  let gbpTitle: string | null = null;
  let gbpCategory: string | null = null;
  let gbpAddress: string | null = null;
  let gbpCity: string | null = null;
  let gbpPhone: string | null = null;
  if (tenant?.settingsJson) {
    try {
      const s = JSON.parse(tenant.settingsJson);
      gbpTitle = s?.activeGbpTitle || null;
      gbpCategory = s?.activeGbpCategory || null;
      gbpAddress = s?.activeGbpAddress || null;
      gbpCity = s?.activeGbpCity || null;
      gbpPhone = s?.activeGbpPhone || null;
    } catch {}
  }
  const slug = tenant?.publicSlug || tenant?.slug || null;
  const gbpAcct = await (db as any).socialAccount
    ?.findFirst?.({
      where: { tenantId, platform: 'googlebusiness' },
      select: { id: true },
    })
    .catch(() => null);

  return {
    tenantId,
    businessName: gbpTitle || tenant?.name || null,
    category: gbpCategory || tenant?.industry || null,
    address: gbpAddress || tenant?.address || null,
    city: gbpCity || tenant?.city || null,
    phone: gbpPhone || tenant?.phone || null,
    websiteSlug: slug,
    websiteUrl: slug ? `https://${slug}.bgos.site` : null,
    hasGbp: Boolean(gbpAcct?.id),
  };
}

/**
 * Unified phone-number account resolver shared by WhatsApp Concierge and login flows.
 * Checks canonical 10-digit/E.164 phone matches via resolveBestPhoneUser before falling
 * back to synthetic WhatsApp emails or Tenant.phone/whatsappPhone.
 */
export async function resolveConciergeAccountByPhone(
  senderPhone: string,
): Promise<ConciergePhoneAccountMatch> {
  const cleanPhone = (senderPhone || '').trim();
  if (!cleanPhone) return { userId: null, tenantId: null };

  const pv = buildPhoneVariants(cleanPhone);
  const digits = pv.cleanDigits;
  const last10 = normalizeLast10Digits(cleanPhone);

  try {
    const best = await resolveBestPhoneUser({
      phoneNumber: cleanPhone,
      includeSocialFallback: true,
    }).catch(() => null);
    if (best?.user?.tenantId) {
      const summary = await hydrateTenantProfileSummary(best.user.tenantId, best.user.tenant);
      return {
        userId: best.user.id || null,
        ...summary,
        phone: summary.phone || best.user.phone || null,
      };
    }
  } catch {
    /* fallback below */
  }

  // Fallback for lightweight unit-test mocks using only findUnique / findFirst
  const candidateEmails = Array.from(
    new Set(
      [
        pv.tenDigits ? `phone_${pv.tenDigits}@bgos.site` : '',
        digits ? `phone_${digits}@bgos.site` : '',
      ].filter(Boolean),
    ),
  );
  for (const email of candidateEmails) {
    const userByEmail = await db.user
      ?.findUnique?.({
        where: { email },
        select: { id: true, tenantId: true },
      })
      .catch(() => null);
    if (userByEmail?.tenantId) {
      const summary = await hydrateTenantProfileSummary(userByEmail.tenantId);
      return {
        userId: userByEmail.id || null,
        ...summary,
      };
    }
  }

  if (last10) {
    const tenantByPhone = await (db.tenant as any)
      ?.findFirst?.({
        where: {
          OR: [{ phone: { contains: last10 } }, { whatsappPhone: { contains: last10 } }],
        },
        orderBy: { updatedAt: 'desc' },
        select: {
          id: true,
          name: true,
          industry: true,
          address: true,
          city: true,
          phone: true,
          slug: true,
          publicSlug: true,
          settingsJson: true,
        },
      })
      .catch(() => null);
    if (tenantByPhone?.id) {
      const summary = await hydrateTenantProfileSummary(tenantByPhone.id, tenantByPhone);
      return {
        userId: null,
        ...summary,
      };
    }
  }

  return { userId: null, tenantId: null };
}

/**
 * Resolve whether a WhatsApp user already has an active BGOS subscription OR
 * active 7-day trial (via their linked gbpTenantId or unified phone lookup).
 */
export async function resolveConciergeEntitlement(params: {
  senderPhone: string;
  gbpTenantId?: string | null;
}): Promise<ConciergeEntitlementSummary> {
  let tenantId = params.gbpTenantId || null;

  if (!tenantId) {
    const match = await resolveConciergeAccountByPhone(params.senderPhone).catch(() => null);
    if (match?.tenantId) {
      tenantId = match.tenantId;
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
