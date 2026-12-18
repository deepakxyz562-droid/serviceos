import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockDb = vi.hoisted(() => ({
  tenant: {
    findUnique: vi.fn(),
    findFirst: vi.fn(),
    findMany: vi.fn(),
    update: vi.fn(),
  },
}));

const mockSupabase = vi.hoisted(() => ({
  shouldUseSupabaseDB: vi.fn(() => false),
  getAdminClient: vi.fn(),
}));

vi.mock('@/lib/db', () => ({ db: mockDb }));
vi.mock('@/lib/supabase-db', () => mockSupabase);

import {
  buildShortPublicUrl,
  createShortUrl,
  deleteShortUrl,
  listShortUrls,
  parseShortUrlWhatsAppCommand,
  resolveBgosShortUrl,
  updateShortUrl,
} from './short-urls';

describe('bgos short-urls', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSupabase.shouldUseSupabaseDB.mockReturnValue(false);
  });

  it('builds Linktree-style root-level public URLs without /s/ prefix', () => {
    expect(buildShortPublicUrl('offer')).toBe('https://bgos.site/offer');
    expect(buildShortPublicUrl('my-vcard', 'https://bgos.site/')).toBe('https://bgos.site/my-vcard');
  });

  it('creates multiple typed short URLs and prevents reserved/tenant slug collisions', async () => {
    mockDb.tenant.findUnique.mockResolvedValue({
      id: 't1',
      slug: 'acme-dental',
      settingsJson: JSON.stringify({}),
    });
    mockDb.tenant.findFirst.mockResolvedValue(null);
    mockDb.tenant.findMany.mockResolvedValue([]);
    mockDb.tenant.update.mockResolvedValue({});

    // Reserved slug collision (e.g., "pricing" is in BGOS_RESERVED_SLUGS)
    await expect(
      createShortUrl('t1', { type: 'bio', code: 'pricing' }),
    ).rejects.toThrow(/already taken or reserved/i);

    // Existing business profile slug collision
    mockDb.tenant.findFirst.mockResolvedValueOnce({ id: 't2' });
    await expect(
      createShortUrl('t1', { type: 'redirect', code: 'acme-dental', targetUrl: 'https://example.com' }),
    ).rejects.toThrow(/already taken or reserved/i);

    // Successful redirect creation with custom alias
    mockDb.tenant.findFirst.mockResolvedValue(null);
    const createdRedirect = await createShortUrl('t1', {
      type: 'redirect',
      code: 'Summer-Offer',
      targetUrl: 'example.com/deal',
      label: 'Summer Deal',
    });
    expect(createdRedirect.entry.code).toBe('summer-offer');
    expect(createdRedirect.entry.type).toBe('redirect');
    expect(createdRedirect.entry.targetUrl).toBe('https://example.com/deal');
    expect(createdRedirect.shortUrl).toBe('https://bgos.site/summer-offer');
    expect(mockDb.tenant.update).toHaveBeenCalledTimes(1);

    // Successful bio / vcard / review creation
    const createdBio = await createShortUrl('t1', { type: 'bio', code: 'my-bio' });
    expect(createdBio.entry.type).toBe('bio');
    expect(createdBio.entry.targetUrl).toBeNull();
    expect(createdBio.shortUrl).toBe('https://bgos.site/my-bio');
  });

  it('resolves redirect, bio, vcard, and review short URLs and increments click count', async () => {
    const entries = [
      {
        id: 'su_1',
        code: 'offer',
        type: 'redirect',
        targetUrl: 'https://example.com/promo',
        clicks: 2,
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
      {
        id: 'su_2',
        code: 'bio-link',
        type: 'bio',
        targetUrl: null,
        clicks: 0,
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
      {
        id: 'su_3',
        code: 'card',
        type: 'vcard',
        targetUrl: null,
        clicks: 0,
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
      {
        id: 'su_4',
        code: 'rate-us',
        type: 'review',
        targetUrl: null,
        clicks: 0,
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
    ];

    mockDb.tenant.findMany.mockResolvedValue([
      {
        id: 't1',
        slug: 'acme-dental',
        settingsJson: JSON.stringify({ shortUrls: entries }),
      },
    ]);
    mockDb.tenant.update.mockResolvedValue({});

    const r1 = await resolveBgosShortUrl('offer');
    expect(r1?.destination).toBe('https://example.com/promo');
    expect(mockDb.tenant.update).toHaveBeenCalledTimes(1);

    const savedSettings = JSON.parse(mockDb.tenant.update.mock.calls[0][0].data.settingsJson);
    expect(savedSettings.shortUrls[0].clicks).toBe(3);

    const r2 = await resolveBgosShortUrl('bio-link');
    expect(r2?.destination).toBe('/acme-dental');

    const r3 = await resolveBgosShortUrl('card');
    expect(r3?.destination).toBe('/api/public/business/acme-dental/vcard');

    const r4 = await resolveBgosShortUrl('rate-us');
    expect(r4?.destination).toBe('/r/acme-dental');

    // Reserved slug never resolves as short URL
    expect(await resolveBgosShortUrl('pricing')).toBeNull();

    // Handles pre-parsed object settingsJson (e.g. from jsonb columns)
    mockDb.tenant.findMany.mockResolvedValueOnce([
      {
        id: 't1',
        slug: 'acme-dental',
        settingsJson: { shortUrls: entries },
      },
    ]);
    const rObj = await resolveBgosShortUrl('offer');
    expect(rObj?.destination).toBe('https://example.com/promo');
  });

  it('resolves short URLs via direct Supabase ilike query when SupabaseDB is enabled', async () => {
    mockSupabase.shouldUseSupabaseDB.mockReturnValue(true);
    const limitMock = vi.fn().mockResolvedValue({
      data: [
        {
          id: 't_sb',
          slug: 'siftly',
          settingsJson: JSON.stringify({
            shortUrls: [
              {
                id: 'su_sb',
                code: '1pwcca',
                type: 'redirect',
                targetUrl: 'https://siftly.in',
                clicks: 0,
                createdAt: '2026-01-01T00:00:00.000Z',
                updatedAt: '2026-01-01T00:00:00.000Z',
              },
            ],
          }),
        },
      ],
      error: null,
    });
    const ilikeMock = vi.fn(() => ({ limit: limitMock }));
    const selectMock = vi.fn(() => ({ ilike: ilikeMock }));
    mockSupabase.getAdminClient.mockReturnValue({
      from: vi.fn(() => ({ select: selectMock })),
    });
    mockDb.tenant.update.mockResolvedValue({});

    const resolved = await resolveBgosShortUrl('1pwcca');
    expect(resolved?.destination).toBe('https://siftly.in');
    expect(ilikeMock).toHaveBeenCalledWith('settingsJson', '%1pwcca%');
  });

  it('lists, updates, and deletes short URLs', async () => {
    const initial = [
      {
        id: 'su_1',
        code: 'offer',
        type: 'redirect',
        targetUrl: 'https://example.com/old',
        label: 'Old',
        clicks: 0,
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
    ];
    mockDb.tenant.findUnique.mockResolvedValue({
      id: 't1',
      settingsJson: JSON.stringify({ shortUrls: initial }),
    });
    mockDb.tenant.update.mockResolvedValue({});

    const listed = await listShortUrls('t1');
    expect(listed).toHaveLength(1);

    const updated = await updateShortUrl('t1', 'su_1', {
      targetUrl: 'https://example.com/new',
      label: 'New',
    });
    expect(updated.targetUrl).toBe('https://example.com/new');
    expect(updated.label).toBe('New');

    const deleted = await deleteShortUrl('t1', 'su_1');
    expect(deleted).toBe(true);
  });

  it('parses WhatsApp short URL commands', () => {
    expect(parseShortUrlWhatsAppCommand('short list')).toEqual({ action: 'list' });
    expect(parseShortUrlWhatsAppCommand('shorturl https://example.com')).toEqual({
      action: 'create',
      type: 'redirect',
      targetUrl: 'https://example.com',
    });
    expect(parseShortUrlWhatsAppCommand('short offer https://example.com/deal')).toEqual({
      action: 'create',
      type: 'redirect',
      code: 'offer',
      targetUrl: 'https://example.com/deal',
    });
    expect(parseShortUrlWhatsAppCommand('short bio my-bio')).toEqual({
      action: 'create',
      type: 'bio',
      code: 'my-bio',
    });
    expect(parseShortUrlWhatsAppCommand('short vcard')).toEqual({
      action: 'create',
      type: 'vcard',
      code: undefined,
    });
    expect(parseShortUrlWhatsAppCommand('short review rate-me')).toEqual({
      action: 'create',
      type: 'review',
      code: 'rate-me',
    });
    expect(parseShortUrlWhatsAppCommand('hello world')).toBeNull();
  });
});
