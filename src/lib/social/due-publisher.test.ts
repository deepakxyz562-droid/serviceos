import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockFindMany = vi.fn();
const mockFindUnique = vi.fn();
const mockUpdateMany = vi.fn();
const mockCount = vi.fn();
const mockPublishPost = vi.fn();

vi.mock('@/lib/db', () => ({
  db: {
    socialPost: {
      findMany: (...args: unknown[]) => mockFindMany(...args),
      findUnique: (...args: unknown[]) => mockFindUnique(...args),
      updateMany: (...args: unknown[]) => mockUpdateMany(...args),
      count: (...args: unknown[]) => mockCount(...args),
    },
  },
}));

vi.mock('@/lib/social/publisher', () => ({
  publishPost: (...args: unknown[]) => mockPublishPost(...args),
  isEligibleForDuePublish: () => true,
  resolvePostApprovalStatus: () => 'approved',
}));

import { publishDueSocialPosts } from './due-publisher';

describe('publishDueSocialPosts anti-burst protection', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    delete process.env.SOCIAL_DUE_PUBLISHER_PAUSED;
    mockUpdateMany.mockResolvedValue({ count: 1 });
    mockPublishPost.mockResolvedValue(undefined);
    mockFindUnique.mockResolvedValue({ status: 'published', failureReason: null });
  });

  it('publishes at most 1 post per tenant per run and reschedules remaining overdue posts', async () => {
    const now = new Date('2026-12-17T12:00:00Z');
    // 1st call: stale publishing check -> empty; 2nd call: candidateDuePosts -> 3 overdue posts
    mockFindMany
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([
        { id: 'p1', tenantId: 't1', status: 'scheduled', approvalStatus: 'approved', gbpOfferData: null },
        { id: 'p2', tenantId: 't1', status: 'scheduled', approvalStatus: 'approved', gbpOfferData: null },
        { id: 'p3', tenantId: 't1', status: 'scheduled', approvalStatus: 'approved', gbpOfferData: null },
      ]);
    mockCount.mockResolvedValue(0);

    const summary = await publishDueSocialPosts({ now });

    expect(mockPublishPost).toHaveBeenCalledTimes(1);
    expect(mockPublishPost).toHaveBeenCalledWith('p1', { requireApproved: true });
    expect(summary.succeeded).toBe(1);
    // p2 and p3 were rescheduled forward
    expect(mockUpdateMany).toHaveBeenCalledTimes(2);
    expect(mockUpdateMany.mock.calls[0][0].where.id).toBe('p2');
    expect(mockUpdateMany.mock.calls[0][0].data.scheduledAt.getTime()).toBeGreaterThan(now.getTime());
    expect(mockUpdateMany.mock.calls[1][0].where.id).toBe('p3');
  });

  it('blocks publishing and reschedules when tenant is within 4h cooldown', async () => {
    const now = new Date('2026-12-17T12:00:00Z');
    mockFindMany
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([
        { id: 'p1', tenantId: 't1', status: 'scheduled', approvalStatus: 'approved', gbpOfferData: null },
      ]);
    // recentCount = 1 (published within last 4h)
    mockCount.mockResolvedValueOnce(1).mockResolvedValueOnce(1);

    const summary = await publishDueSocialPosts({ now });

    expect(mockPublishPost).not.toHaveBeenCalled();
    expect(summary.succeeded).toBe(0);
    expect(mockUpdateMany).toHaveBeenCalledTimes(1);
    expect(mockUpdateMany.mock.calls[0][0].data.scheduledAt.getTime()).toBeGreaterThan(now.getTime());
  });

  it('halts immediately when SOCIAL_DUE_PUBLISHER_PAUSED=true', async () => {
    process.env.SOCIAL_DUE_PUBLISHER_PAUSED = 'true';
    const summary = await publishDueSocialPosts();
    expect(mockFindMany).not.toHaveBeenCalled();
    expect(mockPublishPost).not.toHaveBeenCalled();
    expect(summary.processed).toBe(0);
  });
});
