import { db } from '@/lib/db';

export function normalizeWhatsAppDigits(raw?: string | null): string {
  const digits = String(raw || '').replace(/\D/g, '');
  return digits.length > 10 ? digits.slice(-10) : digits;
}

function parseConfigJson(raw?: string | null): Record<string, unknown> {
  if (!raw || typeof raw !== 'string') return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

export interface WhatsAppClaimInfo {
  claimed: boolean;
  ownerTenantId?: string;
  phoneNumberId?: string;
  displayPhoneNumber?: string;
  status?: string;
}

/**
 * Returns the set of Meta `phoneNumberId` values currently claimed by OTHER BGOS tenants
 * (non-platform active or pending connections with a bound `phoneNumberId`).
 */
export async function getClaimedWhatsAppPhoneIds(params: {
  candidatePhoneIds: string[];
  excludeTenantId: string;
}): Promise<Set<string>> {
  const cleanIds = Array.from(
    new Set(params.candidatePhoneIds.map((id) => String(id || '').trim()).filter(Boolean)),
  );
  const claimed = new Set<string>();
  if (cleanIds.length === 0) return claimed;

  const findMany = (db.communicationProvider as any)?.findMany;
  if (typeof findMany === 'function') {
    const rows = await findMany({
      where: {
        type: 'whatsapp',
        isPlatform: false,
        status: { in: ['active', 'pending'] },
        tenantId: { not: params.excludeTenantId },
      },
      select: { tenantId: true, status: true, configJson: true },
      take: 500,
    }).catch(() => []);

    if (Array.isArray(rows)) {
      for (const row of rows) {
        if (!row?.tenantId || row.tenantId === params.excludeTenantId) continue;
        const cfg = parseConfigJson(row.configJson);
        const rowPhoneId = String(cfg.phoneNumberId || '').trim();
        if (rowPhoneId && cleanIds.includes(rowPhoneId)) {
          claimed.add(rowPhoneId);
        }
      }
    }
  }

  return claimed;
}

/**
 * Checks whether a Meta `phoneNumberId` (or normalized display phone number)
 * is already actively connected to a DIFFERENT BGOS workspace (`tenantId`).
 */
export async function findWhatsAppNumberOwner(params: {
  phoneNumberId?: string | null;
  displayPhoneNumber?: string | null;
  excludeTenantId: string;
}): Promise<WhatsAppClaimInfo> {
  const cleanPhoneId = String(params.phoneNumberId || '').trim();
  const targetDigits = normalizeWhatsAppDigits(params.displayPhoneNumber);
  if (!cleanPhoneId && targetDigits.length < 8) {
    return { claimed: false };
  }

  const findMany = (db.communicationProvider as any)?.findMany;
  if (typeof findMany === 'function') {
    const rows = await findMany({
      where: {
        type: 'whatsapp',
        isPlatform: false,
        status: { in: ['active', 'pending'] },
        tenantId: { not: params.excludeTenantId },
      },
      select: { tenantId: true, status: true, sendingEnabled: true, configJson: true },
      take: 500,
    }).catch(() => []);

    if (Array.isArray(rows)) {
      for (const row of rows) {
        if (!row?.tenantId || row.tenantId === params.excludeTenantId) continue;
        const cfg = parseConfigJson(row.configJson);
        const rowPhoneId = String(cfg.phoneNumberId || '').trim();
        const rowDisplay = String(cfg.displayPhoneNumber || '').trim();
        const rowDigits = normalizeWhatsAppDigits(rowDisplay);

        if (cleanPhoneId && rowPhoneId && rowPhoneId === cleanPhoneId) {
          return {
            claimed: true,
            ownerTenantId: row.tenantId,
            phoneNumberId: rowPhoneId,
            displayPhoneNumber: rowDisplay || undefined,
            status: row.status,
          };
        }

        if (
          row.status === 'active' &&
          targetDigits.length >= 8 &&
          rowDigits.length >= 8 &&
          rowDigits === targetDigits
        ) {
          return {
            claimed: true,
            ownerTenantId: row.tenantId,
            phoneNumberId: rowPhoneId || undefined,
            displayPhoneNumber: rowDisplay || undefined,
            status: row.status,
          };
        }
      }
    }
  }

  if (cleanPhoneId) {
    const tenantFindMany = (db.tenant as any)?.findMany;
    if (typeof tenantFindMany === 'function') {
      const legacyOwners = await tenantFindMany({
        where: {
          id: { not: params.excludeTenantId },
          whatsappConfigJson: { contains: cleanPhoneId },
        },
        select: { id: true, whatsappPhone: true, whatsappConfigJson: true },
        take: 25,
      }).catch(() => []);

      if (Array.isArray(legacyOwners)) {
        for (const legacyOwner of legacyOwners) {
          if (!legacyOwner?.id || legacyOwner.id === params.excludeTenantId) continue;
          const cfg = parseConfigJson(legacyOwner.whatsappConfigJson);
          if (String(cfg.phoneNumberId || '').trim() === cleanPhoneId) {
            return {
              claimed: true,
              ownerTenantId: legacyOwner.id,
              phoneNumberId: cleanPhoneId,
              displayPhoneNumber:
                String(cfg.displayPhoneNumber || legacyOwner.whatsappPhone || '').trim() || undefined,
              status: 'active',
            };
          }
        }
      }
    }
  }

  return { claimed: false };
}

/**
 * Strict single-number lock: rejects attempts to attach a WhatsApp number that is already
 * connected to another BGOS workspace (`409 Conflict`).
 */
export async function assertWhatsAppNumberNotClaimed(params: {
  tenantId: string;
  phoneNumberId?: string | null;
  displayPhoneNumber?: string | null;
}): Promise<{ ok: true } | { ok: false; status: 409; error: string }> {
  const claim = await findWhatsAppNumberOwner({
    phoneNumberId: params.phoneNumberId,
    displayPhoneNumber: params.displayPhoneNumber,
    excludeTenantId: params.tenantId,
  });

  if (!claim.claimed) {
    return { ok: true };
  }

  const label = claim.displayPhoneNumber || params.displayPhoneNumber || params.phoneNumberId || 'This WhatsApp number';
  return {
    ok: false,
    status: 409,
    error: `WhatsApp number ${label} is already connected to another BGOS workspace. Disconnect it from that workspace first.`,
  };
}
