// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const h = vi.hoisted(() => ({
  getAuthUser: vi.fn(),
  prepareGoogleAccount: vi.fn(),
  callAI: vi.fn(),
}));

vi.mock('@/lib/auth', () => ({
  getAuthUser: h.getAuthUser,
}));
vi.mock('@/lib/social/google-account-helper', () => ({
  prepareGoogleAccount: h.prepareGoogleAccount,
}));
vi.mock('@/lib/ai-client', () => ({
  callAI: h.callAI,
}));

import {
  searchGbpCategories,
  getGbpCategoryByNameOrAlias,
  getGbpCategoryById,
  generateCategoryBlueprints,
} from '@/lib/gbp/master-category-catalog';

describe('Dynamic GBP Categories Architecture', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.unstubAllGlobals();
    h.getAuthUser.mockResolvedValue({
      id: 'user-1',
      email: 'admin@fieseros.com',
      tenantId: 'tenant-fieseros',
      role: 'owner',
    });
    h.prepareGoogleAccount.mockResolvedValue(null);
    h.callAI.mockResolvedValue({ content: '' });
  });

  it('dynamically synthesizes any category or GCID without static trade tables or hardcoded sample products', () => {
    const dental = getGbpCategoryByNameOrAlias('Cosmetic dentist');
    expect(dental).toBeDefined();
    expect(dental?.id).toBe('gcid:cosmetic_dentist');
    expect(dental?.displayName).toBe('Cosmetic dentist');
    expect(dental?.pillar).toBe('health_medical_wellness');
    expect(dental?.coreProducts).toEqual([]);

    const customById = getGbpCategoryById('gcid:abrasives_supplier');
    expect(customById).toBeDefined();
    expect(customById?.displayName).toBe('Abrasives supplier');

    // Empty query returns [] so API callers never short-circuit on fake static trades
    expect(searchGbpCategories('')).toEqual([]);
  });

  it('builds dynamic creative blueprints solely from caller business context and real services without hardcoded city fallbacks', () => {
    const blueprints = generateCategoryBlueprints({
      categoryOrTitle: 'Cosmetic dentist',
      businessName: 'BrightSmile Clinic',
      city: 'Austin',
      phone: '+1 512 555 0199',
      realServices: ['Teeth Whitening', 'Porcelain Veneers'],
    });

    expect(blueprints.length).toBeGreaterThanOrEqual(4);
    expect(blueprints.some((b) => b.headline.includes('Teeth Whitening'))).toBe(true);
    expect(blueprints.every((b) => !b.subtitle.includes('Patna'))).toBe(true);

    // Omitting city falls back to neutral "your area", never a hardcoded city
    const neutral = generateCategoryBlueprints({
      categoryOrTitle: 'Software company',
      businessName: 'Acme Labs',
    });
    expect(neutral.every((b) => !b.subtitle.includes('Patna'))).toBe(true);
    expect(neutral.some((b) => b.subtitle.includes('your area'))).toBe(true);
  });

  it('queries live Google v1/categories first in GET /api/gbp/categories before AI fallback', async () => {
    h.prepareGoogleAccount.mockResolvedValue({
      id: 'acc-1',
      accessToken: 'tok-live-1',
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        if (String(input).includes('/v1/categories')) {
          return new Response(
            JSON.stringify({
              categories: [
                { name: 'categories/gcid:software_company', displayName: 'Software company' },
                { name: 'categories/gcid:computer_consultant', displayName: 'Computer consultant' },
              ],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        return new Response('{}', { status: 404 });
      }),
    );

    const { GET } = await import('@/app/api/gbp/categories/route');
    const res = await GET(new NextRequest('http://localhost:3000/api/gbp/categories?query=software'));
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.source).toBe('google_api');
    expect(data.categories).toEqual(['Software company', 'Computer consultant']);
  });

  it('falls back to AI semantic synthesis when Google API is unavailable in GET /api/gbp/categories', async () => {
    h.callAI.mockResolvedValue({
      content: '["Dental clinic", "Cosmetic dentist", "Orthodontist"]',
    });

    const { GET } = await import('@/app/api/gbp/categories/route');
    const res = await GET(new NextRequest('http://localhost:3000/api/gbp/categories?query=dentist'));
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.source).toBe('ai_dynamic');
    expect(data.categories).toEqual(['Dental clinic', 'Cosmetic dentist', 'Orthodontist']);
  });
});
