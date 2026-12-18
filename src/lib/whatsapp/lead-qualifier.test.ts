import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockDb = vi.hoisted(() => ({
  tenant: {
    findUnique: vi.fn(),
    update: vi.fn(),
  },
  brandProfile: {
    findUnique: vi.fn(),
  },
  lead: {
    findFirst: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
  },
}));

vi.mock('@/lib/db', () => ({ db: mockDb }));
vi.mock('@/lib/bgos-public-business', () => ({
  getBgosPublicBusinessProfileUncached: vi.fn().mockResolvedValue(null),
}));

import {
  buildBusinessLocationReply,
  getWhatsappGrowthControls,
  saveQualifiedLeadAnswers,
  saveWhatsappGrowthControls,
} from './lead-qualifier';

describe('whatsapp lead-qualifier & growth controls', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('loads and saves 5-pillar WhatsApp growth controls in Tenant.settingsJson', async () => {
    mockDb.tenant.findUnique.mockResolvedValue({
      settingsJson: JSON.stringify({
        brochureUrl: 'https://cdn.example.com/menu.pdf',
      }),
    });
    mockDb.brandProfile.findUnique.mockResolvedValue({
      address: '12 MG Road',
      city: 'Pune',
      state: 'MH',
      country: 'IN',
      googleMapsUrl: 'https://maps.google.com/?q=12+MG+Road+Pune',
    });
    mockDb.tenant.update.mockResolvedValue({});

    const initial = await getWhatsappGrowthControls('t1');
    expect(initial.qualification.enabled).toBe(false);
    expect(initial.brochureUrl).toBe('https://cdn.example.com/menu.pdf');
    expect(initial.locationUrl).toBe('https://maps.google.com/?q=12+MG+Road+Pune');

    const updated = await saveWhatsappGrowthControls('t1', {
      qualification: {
        enabled: true,
        requirementOptions: ['Consultation', 'Website', 'Ads'],
        budgetOptions: ['Under ₹10k', '₹10k - ₹50k', '₹50k+'],
      },
      leadAutoWelcome: { enabled: true, sendBrochure: true },
      followUpEnabled: true,
    });
    expect(mockDb.tenant.update).toHaveBeenCalledTimes(1);
    expect(updated.locationButtonEnabled).toBe(true);
  });

  it('formats business location reply with address and Google Maps link', async () => {
    mockDb.tenant.findUnique.mockResolvedValue({ settingsJson: '{}' });
    mockDb.brandProfile.findUnique.mockResolvedValue({
      address: '22 Park Street',
      city: 'Kolkata',
      state: 'WB',
      country: 'IN',
      googleMapsUrl: 'https://maps.google.com/?q=22+Park+Street',
    });

    const reply = await buildBusinessLocationReply('t1', 'Acme Studio');
    expect(reply).toContain('Acme Studio');
    expect(reply).toContain('22 Park Street');
    expect(reply).toContain('https://maps.google.com/?q=22+Park+Street');
  });

  it('saves qualified lead answers and tags serious buyers as high priority', async () => {
    mockDb.lead.findFirst.mockResolvedValue(null);
    mockDb.lead.create.mockResolvedValue({ id: 'lead_1' });

    const res = await saveQualifiedLeadAnswers({
      tenantId: 't1',
      senderPhone: '+919876543210',
      senderName: 'Rahul',
      requirement: 'Website + Ads',
      budget: '₹10k - ₹50k',
    });

    expect(res).toEqual({ leadId: 'lead_1', qualified: true });
    expect(mockDb.lead.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          tenantId: 't1',
          source: 'whatsapp',
          priority: 'high',
          serviceType: 'Website + Ads',
        }),
      }),
    );
  });
});
