import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockDb = vi.hoisted(() => ({
  tenant: {
    findUnique: vi.fn(),
    findFirst: vi.fn(),
    findMany: vi.fn(),
    update: vi.fn(),
  },
}));

vi.mock('@/lib/db', () => ({ db: mockDb }));
vi.mock('@/lib/supabase-db', () => ({
  shouldUseSupabaseDB: vi.fn(() => false),
  getAdminClient: vi.fn(),
}));

import { getWhatsappReferralConfig, saveWhatsappReferralConfig } from './referrals';

describe('whatsapp referrals', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('generates a short referral URL on enable and persists reward text', async () => {
    let storedSettings = '{}';
    mockDb.tenant.findUnique.mockImplementation(async () => ({
      name: 'Siftly',
      slug: 'siftly',
      settingsJson: storedSettings,
    }));
    mockDb.tenant.findFirst.mockResolvedValue(null);
    mockDb.tenant.findMany.mockResolvedValue([]);
    mockDb.tenant.update.mockImplementation(async (args: { data: { settingsJson: string } }) => {
      storedSettings = args.data.settingsJson;
      return {};
    });

    const updated = await saveWhatsappReferralConfig('t1', {
      enabled: true,
      rewardText: 'Get ₹500 OFF on your next booking!',
    });

    expect(updated.enabled).toBe(true);
    expect(updated.rewardText).toBe('Get ₹500 OFF on your next booking!');
    expect(updated.shortCode).toBe('ref-siftly');
    expect(updated.referralUrl).toBe('https://bgos.site/ref-siftly');

    const cfg = await getWhatsappReferralConfig('t1');
    expect(cfg.inviteMessage).toContain('Get ₹500 OFF');
  });
});
