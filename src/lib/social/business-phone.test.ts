import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockSocialAccountFindFirst = vi.fn();
const mockTenantFindUnique = vi.fn();
const mockTenantUpdate = vi.fn();

vi.mock('@/lib/db', () => ({
  db: {
    socialAccount: {
      findFirst: (...args: unknown[]) => mockSocialAccountFindFirst(...args),
    },
    tenant: {
      findUnique: (...args: unknown[]) => mockTenantFindUnique(...args),
      update: (...args: unknown[]) => mockTenantUpdate(...args),
    },
  },
}));

import { resolveTenantBusinessPhone } from './business-phone';

describe('resolveTenantBusinessPhone', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockTenantUpdate.mockResolvedValue({});
  });

  it('prefers connected Google Business Profile metadata phone when tenant.phone is missing', async () => {
    mockSocialAccountFindFirst.mockResolvedValue({
      metadata: JSON.stringify({ phone: '+91 98111 22333' }),
    });

    const phone = await resolveTenantBusinessPhone('tenant_1', { phone: null });
    expect(phone).toBe('+91 98111 22333');
    expect(mockTenantUpdate).toHaveBeenCalledWith({
      where: { id: 'tenant_1' },
      data: { phone: '+91 98111 22333' },
    });
  });

  it('falls back to tenant.phone or settingsJson when GBP metadata has no phone', async () => {
    mockSocialAccountFindFirst.mockResolvedValue(null);

    const phone = await resolveTenantBusinessPhone('tenant_2', {
      phone: null,
      settingsJson: JSON.stringify({ communicationPhone: '+91 99887 76655' }),
    });
    expect(phone).toBe('+91 99887 76655');
  });

  it('returns null instead of hardcoded/dummy phone numbers when no phone is configured', async () => {
    mockSocialAccountFindFirst.mockResolvedValue(null);
    mockTenantFindUnique.mockResolvedValue({
      phone: null,
      whatsappPhone: null,
      settingsJson: null,
    });

    const phone = await resolveTenantBusinessPhone('tenant_3');
    expect(phone).toBeNull();
  });
});
