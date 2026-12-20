import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockDb = vi.hoisted(() => ({
  tenant: {
    findUnique: vi.fn(),
    update: vi.fn(),
  },
  lead: {
    findFirst: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
  },
}));

vi.mock('@/lib/db', () => ({ db: mockDb }));
vi.mock('@/lib/whatsapp-send', () => ({
  sendWhatsAppMessage: vi.fn().mockResolvedValue({ success: true, messageId: 'wamid_drip_1' }),
}));

import {
  captureCtwaAdReferral,
  listWhatsappDripCampaigns,
  processDueWhatsappDripsForTenant,
  saveWhatsappDripCampaign,
  stopDripsForPhone,
} from './drip-campaigns';
import { processBusinessPlaybookTurn } from './business-flow-engine';

describe('whatsapp phase B (drips, CTWA, budget top-3)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('lists default drip presets, saves toggles, processes due steps, and stops on reply', async () => {
    mockDb.tenant.findUnique.mockResolvedValue({ name: 'Siftly', settingsJson: '{}' });
    mockDb.tenant.update.mockResolvedValue({});

    const initial = await listWhatsappDripCampaigns('t1');
    expect(initial.campaigns.length).toBeGreaterThanOrEqual(2);

    const saved = await saveWhatsappDripCampaign('t1', {
      id: initial.campaigns[0].id,
      enabled: true,
    });
    expect(saved.enabled).toBe(true);

    const threeDaysAgo = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000).toISOString();
    mockDb.tenant.findUnique.mockResolvedValue({
      name: 'Siftly',
      settingsJson: JSON.stringify({
        whatsappDripCampaigns: [saved],
        whatsappDripEnrollments: [
          {
            id: 'enr_1',
            campaignId: saved.id,
            phone: '+919876543210',
            customerName: 'Amit',
            enrolledAt: threeDaysAgo,
            sentDays: [0, 1],
            status: 'active',
          },
        ],
      }),
    });

    const proc = await processDueWhatsappDripsForTenant('t1');
    expect(proc.sentCount).toBe(1);

    const stopped = await stopDripsForPhone('t1', '+91 98765 43210');
    expect(stopped).toBe(1);
  });

  it('captures Click-to-WhatsApp Ad referral data onto Lead', async () => {
    mockDb.lead.findFirst.mockResolvedValue(null);
    mockDb.lead.create.mockResolvedValue({ id: 'lead_ctwa_1' });

    const res = await captureCtwaAdReferral({
      tenantId: 't1',
      senderPhone: '+919876543210',
      senderName: 'Priya',
      referral: {
        source_id: 'ad_12345',
        ctwa_clid: 'clid_abc',
        headline: '50% Off Dental Checkup',
      },
    });
    expect(res).toEqual({ leadId: 'lead_ctwa_1', isAdReferral: true });
    expect(mockDb.lead.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          source: 'click_to_whatsapp_ad',
          priority: 'high',
        }),
      }),
    );
  });

  it('recommends top 3 matching catalog items when customer types budget amount', async () => {
    const res = await processBusinessPlaybookTurn({
      tenantId: 't1',
      senderPhone: '+919876543210',
      textBody: 'Gift for brother budget 4000',
      simulateOnly: true,
      playbookOverride: {
        enabled: true,
        industry: 'shopify',
        businessName: 'GiftHub',
        currencySymbol: '₹',
        items: [
          { id: 'p1', name: 'Watch Classic', price: 3800, category: 'Gifts', isActive: true },
          { id: 'p2', name: 'Leather Wallet', price: 1500, category: 'Gifts', isActive: true },
          { id: 'p3', name: 'Perfume Set', price: 2900, category: 'Gifts', isActive: true },
          { id: 'p4', name: 'Luxury Pen', price: 6500, category: 'Gifts', isActive: true },
        ],
      },
    });

    expect(res.handled).toBe(true);
    expect(res.outbound[0].message).toContain('Watch Classic');
    expect(res.outbound[0].message).toContain('Perfume Set');
    expect(res.outbound[0].message).not.toContain('Luxury Pen');
    expect(res.outbound[0].interactiveButtons).toHaveLength(3);
  });
});
