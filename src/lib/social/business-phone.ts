import { db } from '@/lib/db';

export interface TenantPhoneHint {
  phone?: string | null;
  whatsappPhone?: string | null;
  settingsJson?: string | null;
}

function cleanPhone(val: unknown): string | null {
  if (typeof val !== 'string') return null;
  const trimmed = val.trim();
  if (!trimmed) return null;
  // Require at least 6 digits to avoid placeholders
  const digits = trimmed.replace(/\D/g, '');
  if (digits.length < 6) return null;
  return trimmed;
}

/**
 * Resolve the authentic business phone number for a tenant.
 *
 * Priority:
 *   1. Active Google Business Profile SocialAccount metadata (`phone` / `primaryPhone`)
 *   2. Tenant.phone
 *   3. Tenant.whatsappPhone or Tenant.settingsJson (`communicationPhone` / `phone`)
 *
 * NEVER falls back to hardcoded support or dummy numbers (+91 61279 67087, +91 98765 43210).
 * Returns `null` if no business phone is configured.
 */
export async function resolveTenantBusinessPhone(
  tenantId: string,
  tenantHint?: TenantPhoneHint | null,
): Promise<string | null> {
  // 1. Check connected Google Business Profile SocialAccount metadata first
  try {
    const gbpAccount = await db.socialAccount.findFirst({
      where: {
        tenantId,
        platform: 'googlebusiness',
        isActive: true,
      },
      orderBy: { updatedAt: 'desc' },
      select: { metadata: true },
    });

    if (gbpAccount?.metadata) {
      let meta: Record<string, unknown> = {};
      try {
        meta = JSON.parse(gbpAccount.metadata) as Record<string, unknown>;
      } catch {
        meta = {};
      }
      const gbpPhone = cleanPhone(meta.phone) || cleanPhone(meta.primaryPhone);
      if (gbpPhone) {
        // Best-effort backfill of Tenant.phone if missing so future reads stay in sync
        if (tenantHint && !cleanPhone(tenantHint.phone)) {
          void db.tenant
            .update({
              where: { id: tenantId },
              data: { phone: gbpPhone },
            })
            .catch(() => {});
        }
        return gbpPhone;
      }
    }
  } catch {
    // ignore and continue to tenant fields
  }

  // 2. Tenant row fields
  let tenant = tenantHint;
  if (!tenant) {
    tenant = await db.tenant
      .findUnique({
        where: { id: tenantId },
        select: { phone: true, whatsappPhone: true, settingsJson: true },
      })
      .catch(() => null);
  }

  const directPhone = cleanPhone(tenant?.phone) || cleanPhone(tenant?.whatsappPhone);
  if (directPhone) return directPhone;

  // 3. Settings JSON fallback
  if (tenant?.settingsJson) {
    try {
      const settings = JSON.parse(tenant.settingsJson) as Record<string, unknown>;
      const settingsPhone =
        cleanPhone(settings.communicationPhone) || cleanPhone(settings.phone);
      if (settingsPhone) return settingsPhone;
    } catch {
      // ignore invalid JSON
    }
  }

  return null;
}
