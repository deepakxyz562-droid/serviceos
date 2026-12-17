import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const { mockDb, mockGetAuthUser } = vi.hoisted(() => ({
  mockDb: {
    integrationConnection: {
      findFirst: vi.fn(),
      findMany: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn(),
    },
  },
  mockGetAuthUser: vi.fn(),
}));

vi.mock('@/lib/db', () => ({ db: mockDb }));
vi.mock('@/lib/auth', () => ({ getAuthUser: mockGetAuthUser }));

import {
  dispatchAgentWebhookAndCrmSync,
  fetchExternalLookupContext,
  getExternalBookingConnector,
  syncContactToExternalCrm,
  testExternalConnectorEndpoint,
  validatePublicConnectorUrl,
} from './connectors-runtime';
import { POST as testWebhookPost } from '@/app/api/integrations/test-webhook/route';
import {
  GET as hubspotActionGet,
  POST as hubspotActionPost,
} from '@/app/api/integrations/hubspot/action/route';
import type { FormAgentData } from '@/features/forms/types/agent-types';

const mockFetch = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal('fetch', mockFetch);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('validatePublicConnectorUrl', () => {
  it('blocks localhost, loopback, private LAN IPs, metadata hostnames, and non-HTTP schemes', () => {
    const blocked = [
      '',
      '   ',
      'http://localhost:3000/hook',
      'http://127.0.0.1/api',
      'http://192.168.1.10/webhook',
      'http://10.0.0.5/api',
      'http://172.16.4.2/api',
      'http://169.254.169.254/latest/meta-data',
      'http://metadata.internal/token',
      'http://printer.local/hook',
      'ftp://example.com/file',
      'http://intranet/hook',
    ];

    for (const raw of blocked) {
      const res = validatePublicConnectorUrl(raw);
      expect(res.ok, `Expected ${raw} to be blocked`).toBe(false);
    }
  });

  it('allows valid public HTTPS URLs and normalizes missing scheme to HTTPS', () => {
    const r1 = validatePublicConnectorUrl('https://hooks.zapier.com/hooks/catch/12345/abcde');
    expect(r1.ok).toBe(true);
    if (r1.ok) {
      expect(r1.url.toString()).toBe('https://hooks.zapier.com/hooks/catch/12345/abcde');
    }

    const r2 = validatePublicConnectorUrl('calendly.com/acme-team/30min');
    expect(r2.ok).toBe(true);
    if (r2.ok) {
      expect(r2.url.toString()).toBe('https://calendly.com/acme-team/30min');
    }
  });
});

describe('testExternalConnectorEndpoint', () => {
  it('verifies webhook POST, lookup GET Bearer auth, and WordPress embed detection', async () => {
    mockFetch
      .mockResolvedValueOnce(new Response('ok', { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ status: 'shipped' }), { status: 200 }))
      .mockResolvedValueOnce(
        new Response('<html><script src="https://bgos.site/embed.js?agent=demo-agent"></script></html>', {
          status: 200,
        }),
      );

    const res = await testExternalConnectorEndpoint({
      webhookUrl: 'https://hooks.zapier.com/hooks/catch/1/2',
      lookupEndpointUrl: 'https://api.acme-shop.com/orders',
      lookupApiKey: 'secret-api-key-99',
      wordpressUrl: 'https://acme-shop.com',
      agentSlugOrId: 'demo-agent',
    });

    expect(res.ok).toBe(true);
    expect(res.checks).toHaveLength(3);
    expect(res.checks[0]).toMatchObject({ target: 'webhook', ok: true, status: 200 });
    expect(res.checks[1]).toMatchObject({ target: 'lookup_api', ok: true, status: 200 });
    expect(res.checks[2]).toMatchObject({
      target: 'wordpress_embed',
      ok: true,
      embedDetected: true,
    });

    expect(mockFetch).toHaveBeenNthCalledWith(
      1,
      'https://hooks.zapier.com/hooks/catch/1/2',
      expect.objectContaining({ method: 'POST', redirect: 'manual' }),
    );
    expect(mockFetch).toHaveBeenNthCalledWith(
      2,
      'https://api.acme-shop.com/orders',
      expect.objectContaining({
        method: 'GET',
        headers: expect.objectContaining({ Authorization: 'Bearer secret-api-key-99' }),
      }),
    );
  });

  it('reports HTTP failure statuses cleanly without throwing', async () => {
    mockFetch.mockResolvedValueOnce(new Response('Bad Gateway', { status: 502 }));

    const res = await testExternalConnectorEndpoint({
      bookingUrl: 'https://calendly.com/acme/intro',
    });

    expect(res.ok).toBe(false);
    expect(res.checks[0]).toMatchObject({
      target: 'booking_url',
      ok: false,
      status: 502,
      error: 'Booking URL returned HTTP 502',
    });
  });
});

describe('getExternalBookingConnector', () => {
  it('returns external Calendly URL when provider is calendly and enabled', () => {
    const agent = {
      id: 'ag_1',
      name: 'Support Bot',
      skillsConfig: {
        appointmentBooking: {
          enabled: true,
          provider: 'calendly',
          bookingUrl: 'https://calendly.com/siftly/consultation',
          embedInChat: true,
        },
      },
    } as unknown as FormAgentData;

    expect(getExternalBookingConnector(agent)).toEqual({
      provider: 'calendly',
      bookingUrl: 'https://calendly.com/siftly/consultation',
      embedInChat: true,
    });
  });

  it('returns null for built-in bgos provider or invalid private URLs', () => {
    const builtIn = {
      id: 'ag_2',
      name: 'Support Bot',
      skillsConfig: {
        appointmentBooking: {
          enabled: true,
          provider: 'bgos',
          bookingUrl: 'https://calendly.com/siftly/consultation',
        },
      },
    } as unknown as FormAgentData;
    expect(getExternalBookingConnector(builtIn)).toBeNull();

    const privateBooking = {
      id: 'ag_3',
      name: 'Support Bot',
      skillsConfig: {
        appointmentBooking: {
          enabled: true,
          provider: 'custom',
          bookingUrl: 'http://127.0.0.1:8080/book',
        },
      },
    } as unknown as FormAgentData;
    expect(getExternalBookingConnector(privateBooking)).toBeNull();
  });
});

describe('fetchExternalLookupContext', () => {
  it('queries REST lookup endpoint with visitor parameters on lookup-worthy messages', async () => {
    mockFetch.mockResolvedValueOnce(
      new Response(JSON.stringify({ orderId: 'ORD-42', status: 'Out for delivery' }), {
        status: 200,
      }),
    );

    const agent = {
      id: 'ag_lookup',
      name: 'Order Helper',
      skillsConfig: {
        externalDataSync: {
          enabled: true,
          lookupEndpointUrl: 'https://api.merchant.io/v1/lookup',
          lookupApiKey: 'tok_123',
        },
      },
    } as unknown as FormAgentData;

    const out = await fetchExternalLookupContext({
      agent,
      message: 'Can you check my order status?',
      visitorEmail: 'buyer@example.com',
    });

    expect(out).toContain('ORD-42');
    expect(mockFetch).toHaveBeenCalledWith(
      expect.stringContaining('https://api.merchant.io/v1/lookup?'),
      expect.objectContaining({
        method: 'GET',
        headers: expect.objectContaining({ Authorization: 'Bearer tok_123' }),
      }),
    );
    const calledUrl = String(mockFetch.mock.calls[0][0]);
    expect(calledUrl).toContain('email=buyer%40example.com');
  });
});

describe('syncContactToExternalCrm & dispatchAgentWebhookAndCrmSync', () => {
  it('creates contact + note in HubSpot when connected', async () => {
    mockDb.integrationConnection.findFirst.mockResolvedValueOnce({
      id: 'conn_hs',
      accessToken: 'pat-na1-test-token',
      storeUrl: null,
      configJson: '{}',
    });
    mockFetch
      .mockResolvedValueOnce(new Response(JSON.stringify({ id: 'hs_contact_77' }), { status: 201 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ id: 'hs_note_11' }), { status: 201 }));

    const res = await syncContactToExternalCrm({
      tenantId: 'ten_1',
      provider: 'hubspot',
      name: 'Riya Sharma',
      email: 'riya@example.com',
      phone: '+919876543210',
      notes: 'Interested in annual plan',
      syncNotes: true,
    });

    expect(res).toEqual({ synced: true, externalId: 'hs_contact_77' });
    expect(mockFetch).toHaveBeenNthCalledWith(
      1,
      'https://api.hubapi.com/crm/v3/objects/contacts',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({ Authorization: 'Bearer pat-na1-test-token' }),
      }),
    );
    expect(mockFetch).toHaveBeenNthCalledWith(
      2,
      'https://api.hubapi.com/crm/v3/objects/notes',
      expect.objectContaining({ method: 'POST' }),
    );
  });

  it('dispatches Zapier webhook and creates Salesforce Lead when both are configured', async () => {
    mockDb.integrationConnection.findFirst.mockResolvedValueOnce({
      id: 'conn_sf',
      accessToken: 'sf_access_abc',
      storeUrl: 'https://acme.my.salesforce.com/',
      configJson: JSON.stringify({ instanceUrl: 'https://acme.my.salesforce.com' }),
    });
    mockFetch
      .mockResolvedValueOnce(new Response('accepted', { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ id: '00Qxx000001Lead' }), { status: 201 }));

    const agent = {
      id: 'ag_crm',
      name: 'Sales Concierge',
      skillsConfig: {
        externalDataSync: {
          enabled: true,
          webhookUrl: 'https://hooks.zapier.com/hooks/catch/999/xyz',
        },
      },
      channels: {
        crm: {
          enabled: true,
          provider: 'salesforce',
          autoCreateLead: true,
          syncNotes: true,
        },
      },
    } as unknown as FormAgentData;

    await dispatchAgentWebhookAndCrmSync({
      tenantId: 'ten_1',
      agent,
      event: 'booking_created',
      visitorName: 'Kabir Verma',
      visitorEmail: 'kabir@example.com',
      bookingId: 'bk_1',
      bookingDate: '2026-12-20',
      bookingTime: '14:00',
      message: 'Book demo',
      replyText: 'Confirmed for 14:00',
    });

    expect(mockFetch).toHaveBeenNthCalledWith(
      1,
      'https://hooks.zapier.com/hooks/catch/999/xyz',
      expect.objectContaining({ method: 'POST' }),
    );
    expect(mockFetch).toHaveBeenNthCalledWith(
      2,
      'https://acme.my.salesforce.com/services/data/v60.0/sobjects/Lead/',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({ Authorization: 'Bearer sf_access_abc' }),
      }),
    );
  });
});

describe('Connector API routes', () => {
  it('POST /api/integrations/test-webhook enforces auth and returns 422 on blocked SSRF URL', async () => {
    mockGetAuthUser.mockResolvedValueOnce(null);
    const unauthReq = new NextRequest('http://localhost/api/integrations/test-webhook', {
      method: 'POST',
      body: JSON.stringify({ webhookUrl: 'https://hooks.zapier.com/hooks/catch/1/2' }),
    });
    const unauthRes = await testWebhookPost(unauthReq);
    expect(unauthRes.status).toBe(401);

    mockGetAuthUser.mockResolvedValueOnce({ id: 'u1', tenantId: 'ten_1' });
    const ssrfReq = new NextRequest('http://localhost/api/integrations/test-webhook', {
      method: 'POST',
      body: JSON.stringify({ webhookUrl: 'http://192.168.0.10/internal' }),
    });
    const ssrfRes = await testWebhookPost(ssrfReq);
    expect(ssrfRes.status).toBe(422);
    const ssrfJson = await ssrfRes.json();
    expect(ssrfJson.ok).toBe(false);
    expect(ssrfJson.checks[0].error).toContain('blocked');
  });

  it('POST /api/integrations/hubspot/action validates Salesforce instanceUrl and saves connection', async () => {
    mockGetAuthUser.mockResolvedValue({ id: 'u1', tenantId: 'ten_1', workspaceId: 'ws_1' });

    const missingUrlReq = new NextRequest('http://localhost/api/integrations/hubspot/action', {
      method: 'POST',
      body: JSON.stringify({
        action: 'connect_crm',
        provider: 'salesforce',
        accessToken: 'sf-tok',
      }),
    });
    const missingUrlRes = await hubspotActionPost(missingUrlReq);
    expect(missingUrlRes.status).toBe(400);

    mockDb.integrationConnection.findFirst.mockResolvedValueOnce(null);
    mockDb.integrationConnection.create.mockResolvedValueOnce({
      id: 'conn_1',
      provider: 'salesforce',
      name: 'Salesforce CRM',
      status: 'connected',
      storeUrl: 'https://org.my.salesforce.com',
    });

    const saveReq = new NextRequest('http://localhost/api/integrations/hubspot/action', {
      method: 'POST',
      body: JSON.stringify({
        action: 'connect_crm',
        provider: 'salesforce',
        accessToken: 'sf-tok',
        instanceUrl: 'https://org.my.salesforce.com/',
      }),
    });
    const saveRes = await hubspotActionPost(saveReq);
    expect(saveRes.status).toBe(200);
    const saveJson = await saveRes.json();
    expect(saveJson.success).toBe(true);
    expect(saveJson.connection.status).toBe('connected');

    mockDb.integrationConnection.findMany.mockResolvedValueOnce([
      { id: 'conn_1', provider: 'salesforce', name: 'Salesforce CRM', status: 'connected' },
    ]);
    const listReq = new NextRequest('http://localhost/api/integrations/hubspot/action');
    const listRes = await hubspotActionGet(listReq);
    expect(listRes.status).toBe(200);
    const listJson = await listRes.json();
    expect(listJson.connections).toHaveLength(1);
  });
});
