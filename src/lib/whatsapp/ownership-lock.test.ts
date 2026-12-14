import { beforeEach, describe, expect, it, vi } from 'vitest';

const { mockDb, mockGetAuthUser } = vi.hoisted(() => ({
  mockDb: {
    communicationProvider: {
      findMany: vi.fn(),
      findFirst: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
    },
    tenant: {
      findMany: vi.fn(),
      update: vi.fn().mockResolvedValue({}),
    },
    subscription: {
      findFirst: vi.fn().mockResolvedValue(null),
      update: vi.fn().mockResolvedValue({}),
    },
  },
  mockGetAuthUser: vi.fn(),
}));

vi.mock('@/lib/db', () => ({ db: mockDb }));
vi.mock('@/lib/auth', () => ({ getAuthUser: mockGetAuthUser }));

import {
  assertWhatsAppNumberNotClaimed,
  findWhatsAppNumberOwner,
  getClaimedWhatsAppPhoneIds,
} from '@/lib/whatsapp/ownership-lock';

describe('WhatsApp single-number tenant ownership lock', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockDb.communicationProvider.findMany.mockResolvedValue([]);
    mockDb.tenant.findMany.mockResolvedValue([]);
  });

  it('rejects (409) when phoneNumberId is already claimed by another tenant', async () => {
    mockDb.communicationProvider.findMany.mockResolvedValueOnce([
      {
        tenantId: 'ten_owner_a',
        status: 'active',
        sendingEnabled: true,
        configJson: JSON.stringify({
          phoneNumberId: 'pn_shared_999',
          displayPhoneNumber: '+91 82108 83772',
        }),
      },
    ]);

    const res = await assertWhatsAppNumberNotClaimed({
      tenantId: 'ten_intruder_b',
      phoneNumberId: 'pn_shared_999',
      displayPhoneNumber: '+91 82108 83772',
    });

    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.status).toBe(409);
      expect(res.error).toContain('already connected to another BGOS workspace');
      expect(res.error).toContain('+91 82108 83772');
    }
  });

  it('rejects (409) when active display number matches another tenant even with different phoneNumberId', async () => {
    mockDb.communicationProvider.findMany.mockResolvedValueOnce([
      {
        tenantId: 'ten_owner_a',
        status: 'active',
        sendingEnabled: true,
        configJson: JSON.stringify({
          phoneNumberId: 'pn_old_1',
          displayPhoneNumber: '+91 82108 83772',
        }),
      },
    ]);

    const owner = await findWhatsAppNumberOwner({
      phoneNumberId: 'pn_new_2',
      displayPhoneNumber: '8210883772',
      excludeTenantId: 'ten_other_c',
    });

    expect(owner.claimed).toBe(true);
    expect(owner.ownerTenantId).toBe('ten_owner_a');
  });

  it('allows reconnecting the same number inside the SAME tenant workspace', async () => {
    mockDb.communicationProvider.findMany.mockResolvedValueOnce([
      {
        tenantId: 'ten_owner_a',
        status: 'active',
        sendingEnabled: true,
        configJson: JSON.stringify({
          phoneNumberId: 'pn_same_1',
          displayPhoneNumber: '+91 82108 83772',
        }),
      },
    ]);

    const res = await assertWhatsAppNumberNotClaimed({
      tenantId: 'ten_owner_a',
      phoneNumberId: 'pn_same_1',
      displayPhoneNumber: '+91 82108 83772',
    });

    expect(res).toEqual({ ok: true });
  });

  it('filters claimed phoneNumberIds from candidate pool excluding current tenant', async () => {
    mockDb.communicationProvider.findMany.mockResolvedValueOnce([
      {
        tenantId: 'ten_other_1',
        status: 'active',
        configJson: JSON.stringify({ phoneNumberId: 'pn_taken_1' }),
      },
      {
        tenantId: 'ten_self',
        status: 'active',
        configJson: JSON.stringify({ phoneNumberId: 'pn_mine_2' }),
      },
    ]);

    const claimed = await getClaimedWhatsAppPhoneIds({
      candidatePhoneIds: ['pn_taken_1', 'pn_mine_2', 'pn_free_3'],
      excludeTenantId: 'ten_self',
    });

    expect(Array.from(claimed)).toEqual(['pn_taken_1']);
  });

  it('POST /api/whatsapp/manual-config returns 409 when phoneNumberId belongs to another tenant', async () => {
    const { POST: manualPost } = await import('@/app/api/whatsapp/manual-config/route');
    mockGetAuthUser.mockResolvedValue({ id: 'u_b', tenantId: 'ten_b', role: 'owner' });
    mockDb.communicationProvider.findMany.mockResolvedValueOnce([
      {
        tenantId: 'ten_a',
        status: 'active',
        sendingEnabled: true,
        configJson: JSON.stringify({
          phoneNumberId: 'pn_claimed_manual_1',
          displayPhoneNumber: '+91 82108 83772',
        }),
      },
    ]);

    const res = await manualPost(
      new Request('https://bgos.site/api/whatsapp/manual-config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          phoneNumber: '+91 82108 83772',
          phoneNumberId: 'pn_claimed_manual_1',
          wabaId: 'waba_claimed_1',
          accessToken: 'EAA_TEST_TOKEN',
        }),
      }) as any,
    );
    const json = await res.json();

    expect(res.status).toBe(409);
    expect(json.error).toContain('already connected to another BGOS workspace');
    expect(mockDb.communicationProvider.create).not.toHaveBeenCalled();
    expect(mockDb.communicationProvider.update).not.toHaveBeenCalled();
  });
});
