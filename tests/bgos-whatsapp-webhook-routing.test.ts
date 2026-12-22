import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { mockDb } = vi.hoisted(() => ({
  mockDb: {
    communicationProvider: {
      findMany: vi.fn(),
      findFirst: vi.fn(),
      update: vi.fn(),
    },
    tenant: {
      findFirst: vi.fn(),
    },
    conversation: {
      findFirst: vi.fn(),
    },
  },
}));

vi.mock('@/lib/db', () => ({ db: mockDb }));

import {
  resolveTenantIdByPhoneNumberId,
  subscribeWabaToAppWebhooks,
} from '@/lib/whatsapp/webhook-routing';

describe('WhatsApp webhook subscription & tenant routing resilience', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('reports explicit error when Meta subscribed_apps fails and succeeds cleanly when ok', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(
          new Response(JSON.stringify({ error: { message: 'Invalid OAuth access token' } }), { status: 400 }),
        )
        .mockResolvedValueOnce(new Response(JSON.stringify({ success: true }), { status: 200 })),
    );

    const failRes = await subscribeWabaToAppWebhooks({ wabaId: 'waba_1', accessToken: 'bad_tok' });
    expect(failRes).toEqual({ subscribed: false, error: 'Invalid OAuth access token' });

    const okRes = await subscribeWabaToAppWebhooks({ wabaId: 'waba_1', accessToken: 'good_tok' });
    expect(okRes).toEqual({ subscribed: true, error: null });
  });

  it('resolves exact pending BYO provider by phoneNumberId and promotes it on live webhook arrival', async () => {
    mockDb.communicationProvider.findMany.mockResolvedValueOnce([
      {
        id: 'prov_pending_1',
        tenantId: 'tenant_siftly',
        status: 'pending',
        sendingEnabled: false,
        configJson: JSON.stringify({
          phoneNumberId: '998877665544',
          displayPhoneNumber: '+91 82108 83772',
          activationStatus: 'pending',
        }),
      },
    ]);
    mockDb.communicationProvider.update.mockResolvedValueOnce({});

    const tenantId = await resolveTenantIdByPhoneNumberId('998877665544', true);
    expect(tenantId).toBe('tenant_siftly');
    expect(mockDb.communicationProvider.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'prov_pending_1' },
        data: expect.objectContaining({
          status: 'active',
          sendingEnabled: true,
        }),
      }),
    );
  });

  it('falls back to Tenant.whatsappConfigJson exact match before platform default', async () => {
    mockDb.communicationProvider.findMany.mockResolvedValueOnce([]);
    mockDb.tenant.findFirst.mockResolvedValueOnce({
      id: 'tenant_siftly_direct',
      whatsappConfigJson: JSON.stringify({ phoneNumberId: '1122334455' }),
    });

    const tenantId = await resolveTenantIdByPhoneNumberId('1122334455', true);
    expect(tenantId).toBe('tenant_siftly_direct');
    expect(mockDb.communicationProvider.findFirst).not.toHaveBeenCalled();
  });

  it('routes inbound replies on a shared platform number back to the tenant with an active conversation', async () => {
    mockDb.communicationProvider.findMany.mockResolvedValueOnce([
      {
        id: 'prov_platform',
        tenantId: 'tenant_platform_admin',
        status: 'active',
        sendingEnabled: true,
        isPlatform: true,
        configJson: JSON.stringify({ phoneNumberId: '1000000001' }),
      },
    ]);
    mockDb.conversation.findFirst.mockResolvedValueOnce({
      tenantId: 'tenant_business_a',
    });

    const tenantId = await resolveTenantIdByPhoneNumberId('1000000001', true, '918505945123');
    expect(tenantId).toBe('tenant_business_a');
    expect(mockDb.conversation.findFirst).toHaveBeenCalled();
  });
});
