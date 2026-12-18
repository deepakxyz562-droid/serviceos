import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockTenantFindUnique = vi.fn();
const mockTenantUpdate = vi.fn();
const mockCallAI = vi.fn();
const mockPrepareGoogleAccount = vi.fn();

vi.mock('@/lib/db', () => ({
  db: {
    tenant: {
      findUnique: (...args: unknown[]) => mockTenantFindUnique(...args),
      update: (...args: unknown[]) => mockTenantUpdate(...args),
    },
  },
}));

vi.mock('@/lib/ai-client', () => ({
  callAI: (...args: unknown[]) => mockCallAI(...args),
}));

vi.mock('@/lib/social/google-account-helper', () => ({
  prepareGoogleAccount: (...args: unknown[]) => mockPrepareGoogleAccount(...args),
}));

import {
  applyRestaurantMenuSuggestionToGbp,
  isRestaurantCategory,
  pickRestaurantPhotoPrompt,
  shouldPromptRestaurantPhotoToday,
} from './restaurant-growth';

describe('Restaurant Growth Autopilot', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockTenantUpdate.mockResolvedValue({});
    mockPrepareGoogleAccount.mockResolvedValue(null);
  });

  it('detects restaurant & food business categories', () => {
    expect(isRestaurantCategory('Indian Restaurant')).toBe(true);
    expect(isRestaurantCategory('Artisan Bakery & Cafe')).toBe(true);
    expect(isRestaurantCategory('Plumbing & HVAC')).toBe(false);
  });

  it('enforces smart 48h freshness vs daily cadence for restaurant photo prompts', () => {
    const now = new Date('2026-12-18T12:00:00Z');
    const oneDayAgo = new Date('2026-12-17T11:00:00Z');
    const threeDaysAgo = new Date('2026-12-15T10:00:00Z');

    expect(
      shouldPromptRestaurantPhotoToday({
        isRestaurant: true,
        lastPhotoUploadedAt: oneDayAgo,
        cadence: 'smart_48h',
        now,
      }),
    ).toBe(false);

    expect(
      shouldPromptRestaurantPhotoToday({
        isRestaurant: true,
        lastPhotoUploadedAt: threeDaysAgo,
        cadence: 'smart_48h',
        now,
      }),
    ).toBe(true);

    expect(
      shouldPromptRestaurantPhotoToday({
        isRestaurant: true,
        lastPhotoUploadedAt: oneDayAgo,
        cadence: 'daily',
        now,
      }),
    ).toBe(true);

    expect(
      pickRestaurantPhotoPrompt('english', now).length,
    ).toBeGreaterThan(10);
  });

  it('applyRestaurantMenuSuggestionToGbp generates & saves menu items when empty', async () => {
    mockTenantFindUnique.mockResolvedValue({
      name: 'Spice Garden',
      industry: 'Restaurant',
      country: 'IN',
      settingsJson: '{}',
    });
    mockCallAI.mockResolvedValue({
      content: JSON.stringify({
        menuName: 'Main Menu',
        sections: [
          {
            name: "Chef's Specials",
            items: [
              { name: 'Paneer Tikka', description: 'Char-grilled cottage cheese', price: 299 },
              { name: 'Dal Makhani', description: 'Slow-cooked black lentils', price: 279 },
              { name: 'Masala Chai', description: 'Spiced Indian tea', price: 79 },
            ],
          },
        ],
      }),
    });

    const res = await applyRestaurantMenuSuggestionToGbp('t_rest');
    expect(res.success).toBe(true);
    expect(res.itemCount).toBe(3);
    expect(mockTenantUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 't_rest' },
      }),
    );
  });
});
