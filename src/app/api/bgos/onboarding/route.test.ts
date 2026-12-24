import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const {
  mockGetAuthUser,
  mockTenantFindUnique,
  mockTenantUpdate,
  mockSocialAccountFindMany,
  mockSocialAccountCount,
  mockUserFindUnique,
  mockUserUpdateMany,
  mockProductWorkspaceUpdateMany,
  mockCheckSlug,
} = vi.hoisted(() => ({
  mockGetAuthUser: vi.fn(),
  mockTenantFindUnique: vi.fn(),
  mockTenantUpdate: vi.fn(),
  mockSocialAccountFindMany: vi.fn(),
  mockSocialAccountCount: vi.fn(),
  mockUserFindUnique: vi.fn(),
  mockUserUpdateMany: vi.fn(),
  mockProductWorkspaceUpdateMany: vi.fn(),
  mockCheckSlug: vi.fn(),
}));

vi.mock('@/lib/auth', () => ({
  getAuthUser: mockGetAuthUser,
  generateSlug: (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
}));

vi.mock('@/lib/db', () => ({
  db: {
    tenant: {
      findUnique: mockTenantFindUnique,
      update: mockTenantUpdate,
    },
    socialAccount: {
      findMany: mockSocialAccountFindMany,
      count: mockSocialAccountCount,
    },
    user: {
      findUnique: mockUserFindUnique,
      updateMany: mockUserUpdateMany,
    },
    productWorkspace: {
      updateMany: mockProductWorkspaceUpdateMany,
    },
    brandProfile: {
      upsert: vi.fn().mockResolvedValue({}),
    },
  },
}));

vi.mock('@/lib/bgos-slug-service', () => ({
  checkBgosSlugAvailability: mockCheckSlug,
  normalizeBgosSlug: (s: string) =>
    s
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, '-')
      .replace(/^-+|-+$/g, ''),
}));

vi.mock('@/lib/bgos-onboarding-knowledge', () => ({
  trainBgosChatbotKnowledge: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('@/lib/designs/category-image-engine', () => ({
  ensureOnboardingCategoryPack: vi.fn().mockResolvedValue(undefined),
}));

import { GET, POST } from './route';
import { resolveBgosMobileAccount } from '@/lib/bgos-mobile-account';

describe('GBP-Free Link-in-Bio Onboarding & Mobile Account Resolution', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetAuthUser.mockResolvedValue({
      id: 'user_1',
      tenantId: 'ten_1',
      workspaceId: 'ws_1',
      role: 'owner',
    });
    mockSocialAccountFindMany.mockResolvedValue([]);
    mockSocialAccountCount.mockResolvedValue(0);
    mockTenantUpdate.mockResolvedValue({});
    mockUserUpdateMany.mockResolvedValue({});
    mockProductWorkspaceUpdateMany.mockResolvedValue({});
    mockCheckSlug.mockResolvedValue({
      available: true,
      slug: 'ravi-studio',
      url: 'https://bgos.site/ravi-studio',
      suggestions: [],
    });
  });

  it('POST completes onboarding in link_bio mode without requiring Google Business Profile', async () => {
    mockTenantFindUnique.mockResolvedValue({
      id: 'ten_1',
      name: "Ravi's Business",
      slug: 'ravis-business',
      settingsJson: '{}',
      onboardingCompleted: false,
      onboardingStep: 1,
      brandProfile: null,
    });

    const req = new NextRequest('http://localhost/api/bgos/onboarding', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        skipGbp: true,
        mode: 'link_bio',
        displayName: 'Ravi Studio',
        publicSlug: 'ravi-studio',
      }),
    });

    const res = await POST(req);
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.success).toBe(true);
    expect(body.onboardingCompleted).toBe(true);
    expect(body.onboardingMode).toBe('link_bio');
    expect(body.publicSlug).toBe('ravi-studio');
    expect(body.publicUrl).toBe('https://bgos.site/ravi-studio');
    expect(mockTenantUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'ten_1' },
        data: expect.objectContaining({
          name: 'Ravi Studio',
          publicSlug: 'ravi-studio',
          publicProfileEnabled: true,
          onboardingCompleted: true,
          onboardingStep: 5,
        }),
      }),
    );
  });

  it('GET onboarding and resolveBgosMobileAccount treat link_bio mode as completed even with 0 GBP accounts', async () => {
    const linkBioSettings = JSON.stringify({
      bgosOnboardingMode: 'link_bio',
      bgosOnboardingCompleted: true,
      bookingPageConfig: { theme: 'bio_card', publicSlug: 'ravi-studio' },
    });

    mockTenantFindUnique.mockResolvedValue({
      id: 'ten_1',
      name: 'Ravi Studio',
      slug: 'ravis-business',
      publicSlug: 'ravi-studio',
      settingsJson: linkBioSettings,
      onboardingCompleted: true,
      onboardingStep: 5,
      brandProfile: null,
    });

    const getRes = await GET(new NextRequest('http://localhost/api/bgos/onboarding'));
    const getBody = await getRes.json();
    expect(getRes.status).toBe(200);
    expect(getBody.hasConnectedGbp).toBe(false);
    expect(getBody.onboardingMode).toBe('link_bio');
    expect(getBody.onboardingCompleted).toBe(true);
    expect(getBody.publicSlug).toBe('ravi-studio');

    mockUserFindUnique.mockResolvedValue({
      id: 'user_1',
      email: 'ravi@example.com',
      role: 'owner',
      isActive: true,
      isSuperAdmin: false,
      tenantId: 'ten_1',
      workspaceId: 'ws_1',
      tenant: {
        id: 'ten_1',
        signupMode: 'bgos',
        onboardingCompleted: true,
        onboardingStep: 5,
        settingsJson: linkBioSettings,
      },
      workspace: {
        id: 'ws_1',
        tenantId: 'ten_1',
        productType: 'bgos',
        name: 'Ravi Studio',
        ownerId: 'user_1',
      },
    });

    const mobileAcc = await resolveBgosMobileAccount('user_1');
    expect(mobileAcc.onboardingRequired).toBe(false);
  });
});
