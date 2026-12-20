import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockDb = vi.hoisted(() => ({
  tenant: {
    findUnique: vi.fn(),
    update: vi.fn(),
  },
  whatsAppConfig: {
    findUnique: vi.fn(),
  },
  whatsAppCampaignRecipient: {
    count: vi.fn(),
  },
  inboxMessage: {
    count: vi.fn(),
  },
}));

vi.mock('@/lib/db', () => ({ db: mockDb }));
vi.mock('@/lib/credit-management', () => ({
  checkWhatsAppCredits: vi.fn().mockResolvedValue({
    allowed: true,
    remaining: 500,
    isOwnWhatsapp: true,
    plan: 'growth',
  }),
}));

import { getWhatsappBillingUsage, saveWhatsappBillingMode } from './billing-usage';

describe('whatsapp billing-usage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('defaults to customer_direct and aggregates 30d marketing & service delivery counts', async () => {
    mockDb.tenant.findUnique.mockResolvedValue({ settingsJson: '{}' });
    mockDb.whatsAppConfig.findUnique.mockResolvedValue({
      isActive: true,
      displayPhoneNumber: '+91 82108 83772',
      wabaId: 'waba_123',
    });
    mockDb.whatsAppCampaignRecipient.count.mockResolvedValue(120);
    mockDb.inboxMessage.count.mockResolvedValue(165);

    const summary = await getWhatsappBillingUsage('t1');
    expect(summary.billingMode).toBe('customer_direct');
    expect(summary.wabaConnected).toBe(true);
    expect(summary.bgosMetaChargesCollected).toBe(0);
    expect(summary.breakdown.marketing).toBe(120);
    expect(summary.breakdown.service).toBe(45);
    expect(summary.totalDelivered).toBe(165);
    expect(summary.metaBillingUrl).toContain('business.facebook.com');
  });

  it('persists billingMode switches for future bgos_managed support', async () => {
    mockDb.tenant.findUnique.mockResolvedValue({ settingsJson: '{}' });
    mockDb.tenant.update.mockResolvedValue({});
    mockDb.whatsAppConfig.findUnique.mockResolvedValue(null);
    mockDb.whatsAppCampaignRecipient.count.mockResolvedValue(0);
    mockDb.inboxMessage.count.mockResolvedValue(0);

    await saveWhatsappBillingMode('t1', 'bgos_managed');
    expect(mockDb.tenant.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: { settingsJson: JSON.stringify({ whatsappBillingMode: 'bgos_managed' }) },
      }),
    );
  });
});
