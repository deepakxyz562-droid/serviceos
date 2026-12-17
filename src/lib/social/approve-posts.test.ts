import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockFindMany = vi.fn();
const mockUpdateMany = vi.fn();

vi.mock('@/lib/db', () => ({
  db: {
    socialPost: {
      findMany: (...args: unknown[]) => mockFindMany(...args),
      updateMany: (...args: unknown[]) => mockUpdateMany(...args),
    },
  },
}));

import { approvePendingSocialPosts } from './approve-posts';

describe('approvePendingSocialPosts', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('approves draft and pending posts, sets status=scheduled, approvalStatus=approved, and assigns scheduledAt when missing', async () => {
    mockFindMany.mockResolvedValue([
      {
        id: 'post_1',
        status: 'draft',
        approvalStatus: 'pending',
        gbpOfferData: null,
        scheduledAt: null,
      },
      {
        id: 'post_2',
        status: 'scheduled',
        approvalStatus: 'pending',
        gbpOfferData: JSON.stringify({ approvalStatus: 'pending' }),
        scheduledAt: new Date('2026-12-20T10:00:00Z'),
      },
      {
        id: 'post_3',
        status: 'scheduled',
        approvalStatus: 'approved',
        gbpOfferData: JSON.stringify({ approvalStatus: 'approved' }),
        scheduledAt: new Date('2026-12-21T10:00:00Z'),
      },
    ]);
    mockUpdateMany.mockResolvedValue({ count: 1 });

    const res = await approvePendingSocialPosts({ tenantId: 'tenant_1' });

    expect(res.approvedCount).toBe(2);
    expect(res.approvedIds).toEqual(['post_1', 'post_2']);
    expect(mockUpdateMany).toHaveBeenCalledTimes(2);

    const firstUpdate = mockUpdateMany.mock.calls[0][0];
    expect(firstUpdate.data.status).toBe('scheduled');
    expect(firstUpdate.data.approvalStatus).toBe('approved');
    expect(firstUpdate.data.scheduledAt).toBeInstanceOf(Date);
    expect(JSON.parse(firstUpdate.data.gbpOfferData).approvalStatus).toBe('approved');

    const secondUpdate = mockUpdateMany.mock.calls[1][0];
    expect(secondUpdate.data.status).toBe('scheduled');
    expect(secondUpdate.data.approvalStatus).toBe('approved');
    expect(secondUpdate.data.scheduledAt).toEqual(new Date('2026-12-20T10:00:00Z'));
  });
});
