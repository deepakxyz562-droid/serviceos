import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const mockGetAuthUser = vi.fn();
const mockFindMany = vi.fn();
const mockCount = vi.fn();

vi.mock('@/lib/auth', () => ({
  getAuthUser: (...args: unknown[]) => mockGetAuthUser(...args),
}));

vi.mock('@/lib/db', () => ({
  db: {
    socialPost: {
      findMany: (...args: unknown[]) => mockFindMany(...args),
      count: (...args: unknown[]) => mockCount(...args),
    },
  },
}));

import { GET } from './route';

describe('GET /api/social/posts', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetAuthUser.mockResolvedValue({ id: 'user_1', tenantId: 'tenant_1' });
  });

  it('narrows pending query to non-published statuses and returns both data and posts keys', async () => {
    mockFindMany.mockResolvedValue([
      {
        id: 'p1',
        status: 'draft',
        approvalStatus: null,
        content: '30 day post',
        mediaUrls: '[]',
        designJson: null,
        linkUrl: null,
        publishTargets: '[{"platform":"googlebusiness","status":"pending"}]',
        scheduledAt: new Date('2026-12-20T10:00:00Z'),
        publishedAt: null,
        failureReason: null,
        gbpPostType: 'whats_new',
        gbpOfferData: null,
        pinterestBoard: null,
        createdById: 'user_1',
        createdAt: new Date('2026-12-17T10:00:00Z'),
        updatedAt: new Date('2026-12-17T10:00:00Z'),
        _count: { metrics: 0 },
      },
    ]);
    mockCount.mockResolvedValue(1);

    const req = new NextRequest('http://localhost/api/social/posts?approval=pending&limit=50');
    const res = await GET(req);
    expect(res.status).toBe(200);
    const body = await res.json();

    expect(mockFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          tenantId: 'tenant_1',
          status: { in: ['draft', 'scheduled', 'pending', 'pending_approval'] },
        }),
        take: 250,
      }),
    );
    expect(body.data).toHaveLength(1);
    expect(body.posts).toHaveLength(1);
    expect(body.data[0].approvalStatus).toBe('pending');
  });

  it('orders status=scheduled by scheduledAt ascending', async () => {
    mockFindMany.mockResolvedValue([]);
    mockCount.mockResolvedValue(0);

    const req = new NextRequest('http://localhost/api/social/posts?status=scheduled&limit=50');
    const res = await GET(req);
    expect(res.status).toBe(200);

    expect(mockFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ tenantId: 'tenant_1', status: 'scheduled' }),
        orderBy: { scheduledAt: 'asc' },
      }),
    );
  });

  it('includes partial posts and orders by publishedAt descending when status=published', async () => {
    mockFindMany.mockResolvedValue([]);
    mockCount.mockResolvedValue(0);

    const req = new NextRequest('http://localhost/api/social/posts?status=published&limit=50');
    const res = await GET(req);
    expect(res.status).toBe(200);

    expect(mockFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          tenantId: 'tenant_1',
          status: { in: ['published', 'partial'] },
        }),
        orderBy: { publishedAt: 'desc' },
      }),
    );
  });
});
