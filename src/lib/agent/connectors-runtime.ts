import { db } from '@/lib/db';
import type { FormAgentData } from '@/features/forms/types/agent-types';

const PRIVATE_IP_OR_HOST_RE =
  /^(localhost|127\.\d+\.\d+\.\d+|0\.0\.0\.0|::1|\[::1\]|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|169\.254\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+|.*\.local|.*\.internal)$/i;

export function validatePublicConnectorUrl(
  rawUrl?: string | null,
): { ok: true; url: URL } | { ok: false; error: string } {
  const clean = String(rawUrl || '').trim();
  if (!clean) {
    return { ok: false, error: 'URL is required' };
  }
  const normalized = /^https?:\/\//i.test(clean) ? clean : `https://${clean}`;
  let parsed: URL;
  try {
    parsed = new URL(normalized);
  } catch {
    return { ok: false, error: 'Invalid URL format' };
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { ok: false, error: 'Only HTTP/HTTPS URLs are supported' };
  }
  const host = parsed.hostname.toLowerCase();
  if (!host || PRIVATE_IP_OR_HOST_RE.test(host) || !host.includes('.')) {
    return { ok: false, error: 'Private, loopback, or internal hostnames are blocked for security' };
  }
  return { ok: true, url: parsed };
}

export interface ConnectorTestResult {
  ok: boolean;
  checks: Array<{
    target: 'webhook' | 'lookup_api' | 'booking_url' | 'wordpress_embed';
    url: string;
    ok: boolean;
    status?: number;
    latencyMs?: number;
    embedDetected?: boolean;
    error?: string;
  }>;
  error?: string;
}

export async function testExternalConnectorEndpoint(params: {
  webhookUrl?: string;
  lookupEndpointUrl?: string;
  lookupApiKey?: string;
  bookingUrl?: string;
  wordpressUrl?: string;
  agentSlugOrId?: string;
}): Promise<ConnectorTestResult> {
  const checks: ConnectorTestResult['checks'] = [];

  if (params.webhookUrl?.trim()) {
    const validated = validatePublicConnectorUrl(params.webhookUrl);
    if (!validated.ok) {
      checks.push({
        target: 'webhook',
        url: params.webhookUrl.trim(),
        ok: false,
        error: validated.error,
      });
    } else {
      const t0 = Date.now();
      try {
        const res = await fetch(validated.url.toString(), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'User-Agent': 'BGOS-Connector-Test/1.0' },
          body: JSON.stringify({
            event: 'bgos.connector_test',
            test: true,
            source: 'bgos_agent_studio',
            timestamp: new Date().toISOString(),
          }),
          redirect: 'manual',
          signal: AbortSignal.timeout(8000),
        });
        const ok = res.status >= 200 && res.status < 400;
        checks.push({
          target: 'webhook',
          url: validated.url.toString(),
          ok,
          status: res.status,
          latencyMs: Date.now() - t0,
          ...(ok ? {} : { error: `Webhook returned HTTP ${res.status}` }),
        });
      } catch (err: any) {
        checks.push({
          target: 'webhook',
          url: validated.url.toString(),
          ok: false,
          latencyMs: Date.now() - t0,
          error: err?.message || 'Could not reach webhook endpoint',
        });
      }
    }
  }

  if (params.lookupEndpointUrl?.trim()) {
    const validated = validatePublicConnectorUrl(params.lookupEndpointUrl);
    if (!validated.ok) {
      checks.push({
        target: 'lookup_api',
        url: params.lookupEndpointUrl.trim(),
        ok: false,
        error: validated.error,
      });
    } else {
      const t0 = Date.now();
      try {
        const headers: Record<string, string> = {
          Accept: 'application/json',
          'User-Agent': 'BGOS-Connector-Test/1.0',
        };
        if (params.lookupApiKey?.trim()) {
          headers.Authorization = `Bearer ${params.lookupApiKey.trim()}`;
        }
        const res = await fetch(validated.url.toString(), {
          method: 'GET',
          headers,
          redirect: 'manual',
          signal: AbortSignal.timeout(8000),
        });
        const ok = res.status >= 200 && res.status < 400;
        checks.push({
          target: 'lookup_api',
          url: validated.url.toString(),
          ok,
          status: res.status,
          latencyMs: Date.now() - t0,
          ...(ok ? {} : { error: `Lookup API returned HTTP ${res.status}` }),
        });
      } catch (err: any) {
        checks.push({
          target: 'lookup_api',
          url: validated.url.toString(),
          ok: false,
          latencyMs: Date.now() - t0,
          error: err?.message || 'Could not reach lookup API endpoint',
        });
      }
    }
  }

  if (params.bookingUrl?.trim()) {
    const validated = validatePublicConnectorUrl(params.bookingUrl);
    if (!validated.ok) {
      checks.push({
        target: 'booking_url',
        url: params.bookingUrl.trim(),
        ok: false,
        error: validated.error,
      });
    } else {
      const t0 = Date.now();
      try {
        const res = await fetch(validated.url.toString(), {
          method: 'GET',
          headers: { 'User-Agent': 'BGOS-Connector-Test/1.0' },
          redirect: 'follow',
          signal: AbortSignal.timeout(8000),
        });
        const ok = res.status >= 200 && res.status < 400;
        checks.push({
          target: 'booking_url',
          url: validated.url.toString(),
          ok,
          status: res.status,
          latencyMs: Date.now() - t0,
          ...(ok ? {} : { error: `Booking URL returned HTTP ${res.status}` }),
        });
      } catch (err: any) {
        checks.push({
          target: 'booking_url',
          url: validated.url.toString(),
          ok: false,
          latencyMs: Date.now() - t0,
          error: err?.message || 'Could not reach booking URL',
        });
      }
    }
  }

  if (params.wordpressUrl?.trim()) {
    const validated = validatePublicConnectorUrl(params.wordpressUrl);
    if (!validated.ok) {
      checks.push({
        target: 'wordpress_embed',
        url: params.wordpressUrl.trim(),
        ok: false,
        error: validated.error,
      });
    } else {
      const t0 = Date.now();
      try {
        const res = await fetch(validated.url.toString(), {
          method: 'GET',
          headers: { 'User-Agent': 'BGOS-Connector-Test/1.0' },
          redirect: 'follow',
          signal: AbortSignal.timeout(8000),
        });
        const html = await res.text();
        const slugToken = (params.agentSlugOrId || '').trim();
        const embedDetected =
          html.includes('/api/public/agents/') ||
          (Boolean(slugToken) && html.includes(slugToken) && html.includes('embed.js'));
        const ok = res.ok && embedDetected;
        checks.push({
          target: 'wordpress_embed',
          url: validated.url.toString(),
          ok,
          status: res.status,
          latencyMs: Date.now() - t0,
          embedDetected,
          ...(res.ok
            ? embedDetected
              ? {}
              : { error: 'Page loaded, but BGOS embed.js script was not detected in HTML yet.' }
            : { error: `Site returned HTTP ${res.status}` }),
        });
      } catch (err: any) {
        checks.push({
          target: 'wordpress_embed',
          url: validated.url.toString(),
          ok: false,
          latencyMs: Date.now() - t0,
          error: err?.message || 'Could not reach WordPress site',
        });
      }
    }
  }

  if (checks.length === 0) {
    return {
      ok: false,
      checks: [],
      error: 'Enter a Webhook URL, Lookup API URL, Booking URL, or WordPress URL first.',
    };
  }

  const allPassed = checks.every((c) => c.ok);
  const firstErr = checks.find((c) => !c.ok)?.error;
  return {
    ok: allPassed,
    checks,
    ...(firstErr ? { error: firstErr } : {}),
  };
}

export async function fetchExternalLookupContext(params: {
  agent: FormAgentData;
  message: string;
  visitorEmail?: string | null;
  visitorPhone?: string | null;
}): Promise<string | null> {
  const syncCfg = (params.agent as any)?.skillsConfig?.externalDataSync;
  if (!syncCfg?.enabled || !syncCfg?.lookupEndpointUrl) return null;

  const isLookupWorthy =
    /\b(order|status|track|tracking|invoice|ticket|appointment|account|balance|check)\b/i.test(
      params.message,
    ) || Boolean(params.visitorEmail || params.visitorPhone);
  if (!isLookupWorthy) return null;

  const validated = validatePublicConnectorUrl(syncCfg.lookupEndpointUrl);
  if (!validated.ok) return null;

  try {
    validated.url.searchParams.set('q', params.message.slice(0, 160));
    if (params.visitorEmail) validated.url.searchParams.set('email', params.visitorEmail);
    if (params.visitorPhone) validated.url.searchParams.set('phone', params.visitorPhone);

    const headers: Record<string, string> = {
      Accept: 'application/json',
      'User-Agent': 'BGOS-Agent-Lookup/1.0',
    };
    if (syncCfg.lookupApiKey) {
      headers.Authorization = `Bearer ${String(syncCfg.lookupApiKey).trim()}`;
    }

    const res = await fetch(validated.url.toString(), {
      method: 'GET',
      headers,
      redirect: 'manual',
      signal: AbortSignal.timeout(3500),
    });
    if (!res.ok) return null;
    const text = (await res.text()).trim();
    if (!text) return null;
    return text.slice(0, 800);
  } catch {
    return null;
  }
}

export function getExternalBookingConnector(agent: FormAgentData): {
  provider: string;
  bookingUrl: string;
  embedInChat: boolean;
} | null {
  const cfg = (agent as any)?.skillsConfig?.appointmentBooking;
  if (!cfg?.enabled) return null;
  const provider = String(cfg.provider || 'bgos').trim().toLowerCase();
  if (!provider || provider === 'bgos') return null;
  const rawUrl = String(cfg.bookingUrl || '').trim();
  const validated = validatePublicConnectorUrl(rawUrl);
  if (!validated.ok) return null;
  return {
    provider,
    bookingUrl: validated.url.toString(),
    embedInChat: cfg.embedInChat !== false,
  };
}

export async function syncContactToExternalCrm(params: {
  tenantId: string;
  provider: 'hubspot' | 'salesforce';
  name?: string | null;
  email?: string | null;
  phone?: string | null;
  notes?: string | null;
  syncNotes?: boolean;
}): Promise<{ synced: boolean; externalId?: string; error?: string }> {
  const { tenantId, provider, name, email, phone, notes, syncNotes = true } = params;
  if (!email && !phone) return { synced: false, error: 'Missing email or phone' };

  const conn = await db.integrationConnection
    .findFirst({
      where: { tenantId, provider, status: 'connected' },
      select: { id: true, accessToken: true, storeUrl: true, configJson: true },
    })
    .catch(() => null);

  if (!conn?.accessToken) {
    return { synced: false, error: `${provider} not connected` };
  }

  const parts = String(name || 'Chat Visitor').trim().split(/\s+/);
  const firstName = parts[0] || 'Chat';
  const lastName = parts.slice(1).join(' ') || parts[0] || 'Visitor';

  if (provider === 'hubspot') {
    const properties: Record<string, string> = {};
    if (email) properties.email = email;
    if (firstName) properties.firstname = firstName;
    if (lastName) properties.lastname = lastName;
    if (phone) properties.phone = phone;

    const createRes = await fetch('https://api.hubapi.com/crm/v3/objects/contacts', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${conn.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ properties }),
      signal: AbortSignal.timeout(7000),
    }).catch(() => null);

    if (!createRes) return { synced: false, error: 'HubSpot network error' };
    const data = (await createRes.json().catch(() => ({}))) as { id?: string; message?: string };
    const contactId = data?.id;
    if (!createRes.ok || !contactId) {
      return { synced: false, error: data?.message || `HubSpot HTTP ${createRes.status}` };
    }

    if (syncNotes && notes) {
      await fetch('https://api.hubapi.com/crm/v3/objects/notes', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${conn.accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          properties: {
            hs_timestamp: new Date().toISOString(),
            hs_note_body: notes.slice(0, 2000),
          },
          associations: [
            {
              to: { id: contactId },
              types: [{ associationCategory: 'HUBSPOT_DEFINED', associationTypeId: 202 }],
            },
          ],
        }),
        signal: AbortSignal.timeout(5000),
      }).catch(() => null);
    }

    return { synced: true, externalId: contactId };
  }

  // Salesforce v60.0 Lead create
  let cfg: Record<string, unknown> = {};
  try {
    cfg = conn.configJson ? JSON.parse(conn.configJson) : {};
  } catch {}
  const instanceUrl = String(cfg.instanceUrl || conn.storeUrl || '')
    .trim()
    .replace(/\/$/, '');
  if (!instanceUrl) {
    return { synced: false, error: 'Missing Salesforce instanceUrl' };
  }

  const sfRes = await fetch(`${instanceUrl}/services/data/v60.0/sobjects/Lead/`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${conn.accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      FirstName: firstName,
      LastName: lastName,
      Company: 'Web Chat Lead',
      ...(email ? { Email: email } : {}),
      ...(phone ? { Phone: phone } : {}),
      ...(syncNotes && notes ? { Description: notes.slice(0, 2000) } : {}),
    }),
    signal: AbortSignal.timeout(7000),
  }).catch(() => null);

  if (!sfRes) return { synced: false, error: 'Salesforce network error' };
  const sfData = (await sfRes.json().catch(() => ({}))) as { id?: string; message?: string };
  if (!sfRes.ok || !sfData?.id) {
    return { synced: false, error: sfData?.message || `Salesforce HTTP ${sfRes.status}` };
  }
  return { synced: true, externalId: sfData.id };
}

export async function dispatchAgentWebhookAndCrmSync(params: {
  tenantId?: string | null;
  agent: FormAgentData;
  event: 'lead_captured' | 'booking_created' | 'chat_turn';
  visitorName?: string | null;
  visitorEmail?: string | null;
  visitorPhone?: string | null;
  message?: string | null;
  replyText?: string | null;
  sessionId?: string | null;
  leadId?: string | null;
  bookingId?: string | null;
  bookingDate?: string | null;
  bookingTime?: string | null;
}): Promise<void> {
  const { agent, tenantId } = params;
  const syncCfg = (agent as any)?.skillsConfig?.externalDataSync;

  // 1. Outbound Webhook (Zapier / Make / n8n / Custom Server)
  if (syncCfg?.enabled && syncCfg?.webhookUrl) {
    const validated = validatePublicConnectorUrl(syncCfg.webhookUrl);
    if (validated.ok) {
      await fetch(validated.url.toString(), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': 'BGOS-Agent-Webhook/1.0',
        },
        body: JSON.stringify({
          event: params.event,
          tenantId: tenantId || null,
          agentId: agent.id || null,
          agentName: agent.name,
          sessionId: params.sessionId || null,
          visitor: {
            name: params.visitorName || null,
            email: params.visitorEmail || null,
            phone: params.visitorPhone || null,
          },
          booking: params.bookingId
            ? {
                bookingId: params.bookingId,
                date: params.bookingDate || null,
                time: params.bookingTime || null,
              }
            : null,
          leadId: params.leadId || null,
          message: params.message || null,
          reply: params.replyText || null,
          timestamp: new Date().toISOString(),
        }),
        redirect: 'manual',
        signal: AbortSignal.timeout(6000),
      }).catch(() => null);
    }
  }

  // 2. External CRM sync (HubSpot / Salesforce)
  const crm = agent.channels?.crm;
  if (
    tenantId &&
    crm?.enabled &&
    (crm.provider === 'hubspot' || crm.provider === 'salesforce') &&
    crm.autoCreateLead !== false &&
    (params.visitorEmail || params.visitorPhone)
  ) {
    const transcriptSummary = [
      params.message ? `Visitor: ${params.message}` : '',
      params.replyText ? `AI: ${params.replyText}` : '',
      params.bookingDate ? `Booking: ${params.bookingDate} ${params.bookingTime || ''}` : '',
    ]
      .filter(Boolean)
      .join('\n');

    await syncContactToExternalCrm({
      tenantId,
      provider: crm.provider,
      name: params.visitorName,
      email: params.visitorEmail,
      phone: params.visitorPhone,
      notes: transcriptSummary,
      syncNotes: crm.syncNotes !== false,
    }).catch(() => null);
  }
}
