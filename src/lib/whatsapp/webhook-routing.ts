import { db } from '@/lib/db';

const DEFAULT_GRAPH_API = 'https://graph.facebook.com/v21.0';

export interface WabaSubscribeResult {
  subscribed: boolean;
  error: string | null;
}

/**
 * Subscribe a tenant's WhatsApp Business Account (WABA) to our Meta App webhook
 * so Meta delivers inbound messages (`messages`) and Coexistence phone echoes.
 */
export async function subscribeWabaToAppWebhooks(params: {
  wabaId?: string | null;
  accessToken?: string | null;
  apiBase?: string;
}): Promise<WabaSubscribeResult> {
  const wabaId = (params.wabaId || '').trim();
  const token = (params.accessToken || '').trim();
  const apiBase = params.apiBase || DEFAULT_GRAPH_API;

  if (!wabaId || !token) {
    return { subscribed: false, error: 'Missing WABA ID or Meta access token for webhook subscription.' };
  }

  try {
    const res = await fetch(`${apiBase}/${encodeURIComponent(wabaId)}/subscribed_apps`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(8000),
    });
    const body = (await res.json().catch(() => ({}))) as {
      success?: boolean;
      error?: { message?: string };
    };
    if (!res.ok || body.success === false) {
      return {
        subscribed: false,
        error: body?.error?.message || `Meta webhook subscription HTTP ${res.status}`,
      };
    }
    return { subscribed: true, error: null };
  } catch (err) {
    return {
      subscribed: false,
      error: err instanceof Error ? err.message : 'Failed to subscribe WABA webhooks with Meta.',
    };
  }
}

/**
 * Resolve the tenant owning an inbound Meta `phone_number_id`.
 * Checks both `active` and `pending` tenant providers cleanly (promoting `pending`
 * when live Meta webhook traffic confirms the number is reachable) before any
 * platform default fallback.
 */
export async function resolveTenantIdByPhoneNumberId(
  phoneNumberId: string,
  allowPlatformFallback = true,
): Promise<string | null> {
  const cleanPhoneId = (phoneNumberId || '').trim();
  if (cleanPhoneId) {
    try {
      const candidates = await db.communicationProvider.findMany({
        where: {
          type: 'whatsapp',
          configJson: { contains: cleanPhoneId },
        },
        orderBy: [{ isPlatform: 'asc' }, { isDefault: 'desc' }, { updatedAt: 'desc' }],
        take: 500,
        select: { id: true, tenantId: true, status: true, sendingEnabled: true, configJson: true },
      });

      const exactMatches = candidates.filter((prov) => {
        try {
          const cfg = JSON.parse(prov.configJson || '{}') as Record<string, unknown>;
          return String(cfg.phoneNumberId || '').trim() === cleanPhoneId;
        } catch {
          return false;
        }
      });

      const picked =
        exactMatches.find((p) => p.status === 'active' && p.tenantId) ||
        exactMatches.find((p) => p.status === 'pending' && p.tenantId) ||
        exactMatches.find((p) => Boolean(p.tenantId)) ||
        candidates.find((p) => p.status === 'active' && p.tenantId) ||
        null;

      if (picked?.tenantId) {
        // Real Meta webhook traffic proves this phone_number_id is active; promote pending BYO providers.
        if (picked.status === 'pending' || !picked.sendingEnabled) {
          let updatedConfigJson = picked.configJson || undefined;
          try {
            const parsed = JSON.parse(picked.configJson || '{}') as Record<string, unknown>;
            updatedConfigJson = JSON.stringify({
              ...parsed,
              activationStatus: 'active',
              webhookVerifiedAt: new Date().toISOString(),
            });
          } catch {}
          await db.communicationProvider
            .update({
              where: { id: picked.id },
              data: {
                status: 'active',
                sendingEnabled: true,
                ...(updatedConfigJson ? { configJson: updatedConfigJson } : {}),
              },
            })
            .catch(() => {});
        }
        return picked.tenantId;
      }

      // Check Tenant.whatsappConfigJson fallback if CommunicationProvider row wasn't present
      const tenantMatch = await db.tenant
        .findFirst({
          where: { whatsappConfigJson: { contains: cleanPhoneId } },
          select: { id: true, whatsappConfigJson: true },
        })
        .catch(() => null);
      if (tenantMatch?.id) {
        try {
          const parsed = JSON.parse(tenantMatch.whatsappConfigJson || '{}') as Record<string, unknown>;
          if (String(parsed.phoneNumberId || '').trim() === cleanPhoneId) {
            return tenantMatch.id;
          }
        } catch {}
      }
    } catch (err) {
      console.warn('[WhatsApp Callback] tenant lookup failed:', err);
    }
  }

  if (!allowPlatformFallback) {
    return null;
  }

  try {
    const defaultProvider = await db.communicationProvider.findFirst({
      where: {
        type: 'whatsapp',
        status: 'active',
        isDefault: true,
      },
      orderBy: { updatedAt: 'desc' },
      select: { tenantId: true },
    });
    if (defaultProvider?.tenantId) {
      return defaultProvider.tenantId;
    }
    const anyActiveProvider = await db.communicationProvider.findFirst({
      where: {
        type: 'whatsapp',
        status: 'active',
      },
      orderBy: { updatedAt: 'desc' },
      select: { tenantId: true },
    });
    return anyActiveProvider?.tenantId || null;
  } catch (fallbackErr) {
    console.warn('[WhatsApp Callback] dynamic provider fallback lookup failed:', fallbackErr);
    return null;
  }
}
