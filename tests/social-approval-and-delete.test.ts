import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const { mockDb, mockGetAuthUser, mockAdapterPublish, mockPrepareGoogleAccount, mockDeleteGbpPost } =
  vi.hoisted(() => ({
    mockDb: {
      socialPost: {
        findMany: vi.fn(),
        findUnique: vi.fn(),
        findFirst: vi.fn(),
        updateMany: vi.fn(),
        update: vi.fn(),
        deleteMany: vi.fn(),
        create: vi.fn(),
      },
      socialAccount: {
        findFirst: vi.fn(),
        findMany: vi.fn(),
      },
      tenant: {
        findUnique: vi.fn(),
        update: vi.fn(),
      },
      user: {
        findMany: vi.fn(),
      },
    },
    mockGetAuthUser: vi.fn(),
    mockAdapterPublish: vi.fn(),
    mockPrepareGoogleAccount: vi.fn(),
    mockDeleteGbpPost: vi.fn(),
  }));

vi.mock('@/lib/db', () => ({ db: mockDb }));
vi.mock('@/lib/auth', () => ({ getAuthUser: mockGetAuthUser }));
vi.mock('@/lib/activity-log', () => ({ logActivity: vi.fn().mockResolvedValue(undefined) }));
vi.mock('@/lib/cache', () => ({ cache: { invalidateByPrefix: vi.fn() } }));
vi.mock('@/lib/notifications', () => ({
  createNotification: vi.fn(),
  shouldDeliverNotification: vi.fn().mockResolvedValue(false),
}));
vi.mock('@/lib/web-push-send', () => ({ sendWebPushToUser: vi.fn() }));
vi.mock('@/lib/social/crypto', () => ({ decryptToken: vi.fn((t: string) => t) }));
vi.mock('@/lib/social/token-refresh', () => ({
  normalizeDate: vi.fn(() => undefined),
  refreshExpiredToken: vi.fn(async (acc: unknown) => acc),
}));
vi.mock('@/lib/social/registry', () => ({
  ensureAdaptersLoaded: vi.fn().mockResolvedValue(undefined),
  getAdapter: vi.fn(() => ({ publish: mockAdapterPublish })),
}));
vi.mock('@/lib/social/google-account-helper', () => ({
  prepareGoogleAccount: mockPrepareGoogleAccount,
}));
vi.mock('@/lib/social/adapters/googlebusiness', () => ({
  deleteGoogleBusinessPost: mockDeleteGbpPost,
}));

import { publishDueSocialPosts } from '@/lib/social/due-publisher';
import {
  isEligibleForDuePublish,
  publishPost,
  resolvePostApprovalStatus,
} from '@/lib/social/publisher';
import { generateDailyAutopilotPost } from '@/lib/social/autopilot';
import { DELETE as deletePostRoute } from '@/app/api/social/posts/[id]/route';
import { POST as batchApprovePost } from '@/app/api/social/posts/batch-approve/route';
import { GET as getAutoReplyConfig } from '@/app/api/omnichannel/auto-reply/route';

describe('Scheduled Social Post Approval & Post-Delete Guards', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetAuthUser.mockResolvedValue({
      id: 'user-1',
      tenantId: 'tenant-1',
      email: 'owner@example.com',
      role: 'owner',
    });
    mockDb.user.findMany.mockResolvedValue([]);
    mockPrepareGoogleAccount.mockResolvedValue(null);
    mockDeleteGbpPost.mockResolvedValue(true);
  });

  it('resolvePostApprovalStatus & isEligibleForDuePublish enforce strict approval gating', () => {
    expect(resolvePostApprovalStatus({ approvalStatus: 'pending' })).toBe('pending');
    expect(
      resolvePostApprovalStatus({
        approvalStatus: null,
        gbpOfferData: JSON.stringify({ approvalStatus: 'rejected' }),
      }),
    ).toBe('rejected');

    expect(isEligibleForDuePublish({ status: 'scheduled', approvalStatus: 'pending' })).toBe(false);
    expect(isEligibleForDuePublish({ status: 'scheduled', approvalStatus: 'rejected' })).toBe(false);
    expect(isEligibleForDuePublish({ status: 'scheduled', approvalStatus: null })).toBe(false);
    expect(isEligibleForDuePublish({ status: 'cancelled', approvalStatus: 'approved' })).toBe(false);
    expect(isEligibleForDuePublish({ status: 'scheduled', approvalStatus: 'approved' })).toBe(true);
  });

  it('publishDueSocialPosts skips unapproved (pending/rejected/null) scheduled posts', async () => {
    mockDb.socialPost.findMany
      .mockResolvedValueOnce([]) // stuck publishing query
      .mockResolvedValueOnce([
        { id: 'p-pending', tenantId: 'tenant-1', status: 'scheduled', approvalStatus: 'pending', gbpOfferData: null },
        { id: 'p-rejected', tenantId: 'tenant-1', status: 'scheduled', approvalStatus: 'rejected', gbpOfferData: null },
        { id: 'p-null', tenantId: 'tenant-1', status: 'scheduled', approvalStatus: null, gbpOfferData: null },
      ]);

    const summary = await publishDueSocialPosts({ now: new Date() });
    expect(summary.processed).toBe(0);
    expect(summary.skippedUnapproved).toBe(3);
    expect(mockAdapterPublish).not.toHaveBeenCalled();
  });

  it('publishPost refuses pending/rejected/cancelled posts and aborts if cancelled before adapter.publish()', async () => {
    // 1. Refuses pending post
    mockDb.socialPost.findUnique.mockResolvedValueOnce({
      id: 'p-pending',
      tenantId: 'tenant-1',
      status: 'scheduled',
      approvalStatus: 'pending',
      content: 'Unapproved post',
      mediaUrls: '[]',
      publishTargets: JSON.stringify([{ platform: 'googlebusiness', socialAccountId: 'acc-1', status: 'pending' }]),
    });
    await publishPost('p-pending', { requireApproved: true });
    expect(mockDb.socialPost.updateMany).not.toHaveBeenCalled();
    expect(mockAdapterPublish).not.toHaveBeenCalled();

    // 2. Refuses cancelled (deleted tombstone) post
    mockDb.socialPost.findUnique.mockResolvedValueOnce({
      id: 'autopilot_123',
      tenantId: 'tenant-1',
      status: 'cancelled',
      approvalStatus: 'rejected',
      content: 'Deleted post',
      mediaUrls: '[]',
      publishTargets: '[]',
    });
    await publishPost('autopilot_123', { requireApproved: true });
    expect(mockAdapterPublish).not.toHaveBeenCalled();

    // 3. Aborts mid-flight right before adapter.publish() if deleted/cancelled concurrently
    mockDb.socialPost.findUnique
      .mockResolvedValueOnce({
        id: 'p-race',
        tenantId: 'tenant-1',
        status: 'scheduled',
        approvalStatus: 'approved',
        content: 'Race condition post',
        mediaUrls: '[]',
        designJson: null,
        linkUrl: null,
        gbpPostType: 'whats_new',
        gbpOfferData: null,
        pinterestBoard: null,
        publishTargets: JSON.stringify([{ platform: 'googlebusiness', socialAccountId: 'acc-1', status: 'pending' }]),
      })
      .mockResolvedValueOnce({ id: 'p-race', status: 'publishing', approvalStatus: 'approved', gbpOfferData: null })
      .mockResolvedValueOnce({ id: 'p-race', status: 'cancelled', approvalStatus: 'rejected', gbpOfferData: null });
    mockDb.socialPost.updateMany.mockResolvedValue({ count: 1 });
    mockDb.socialAccount.findFirst.mockResolvedValue({
      id: 'acc-1',
      platform: 'googlebusiness',
      accountId: 'accounts/1/locations/2',
      accountName: 'Test Biz',
      accessToken: 'tok',
      refreshToken: null,
      tokenExpiry: null,
      metadata: null,
      isActive: true,
    });

    await publishPost('p-race', { requireApproved: true });
    expect(mockAdapterPublish).not.toHaveBeenCalled();
  });

  it('DELETE tombstones autopilot_* posts as cancelled so autopilot never recreates or re-posts after deletion', async () => {
    const autoId = 'autopilot_abc123';
    mockDb.socialPost.findFirst.mockResolvedValue({
      id: autoId,
      status: 'scheduled',
      content: 'Daily autopilot post',
      publishTargets: '[]',
    });
    mockDb.socialPost.updateMany.mockResolvedValue({ count: 1 });

    const req = new NextRequest(`https://bgos.site/api/social/posts/${autoId}`, { method: 'DELETE' });
    const res = await deletePostRoute(req, { params: Promise.resolve({ id: autoId }) });
    expect(res.status).toBe(200);

    // Cancelled tombstone saved, NOT hard-deleted for autopilot_*
    expect(mockDb.socialPost.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: autoId, tenantId: 'tenant-1' },
        data: expect.objectContaining({ status: 'cancelled', scheduledAt: null, approvalStatus: 'rejected' }),
      }),
    );
    expect(mockDb.socialPost.deleteMany).not.toHaveBeenCalled();

    // Next autopilot tick sees prior.status === 'cancelled' and skips recreating/publishing
    mockDb.tenant.findUnique.mockResolvedValue({
      id: 'tenant-1',
      name: 'Test Biz',
      country: 'IN',
      settingsJson: JSON.stringify({
        socialAutopilot: {
          enabled: true,
          duration: '30_days',
          platforms: ['googlebusiness'],
          postingTime: '09:00',
          timeZone: 'Asia/Kolkata',
          startDate: new Date(Date.now() - 86_400_000).toISOString(),
          endDate: new Date(Date.now() + 20 * 86_400_000).toISOString(),
        },
      }),
      socialAccounts: [{ id: 'acc-1', platform: 'googlebusiness', accountName: 'Test Biz', isActive: true }],
    });
    mockDb.socialPost.findUnique.mockResolvedValue({
      id: autoId,
      status: 'cancelled',
      approvalStatus: 'rejected',
      updatedAt: new Date(),
    });

    const autoRes = await generateDailyAutopilotPost('tenant-1');
    expect(autoRes.success).toBe(true);
    expect(mockDb.socialPost.create).not.toHaveBeenCalled();
    expect(mockAdapterPublish).not.toHaveBeenCalled();
  });

  it('batch-approve approves only pending posts and never approves rejected posts', async () => {
    mockDb.socialPost.findMany.mockResolvedValue([
      { id: 'p-1', status: 'draft', approvalStatus: 'pending', gbpOfferData: null, scheduledAt: new Date() },
      { id: 'p-2', status: 'scheduled', approvalStatus: 'rejected', gbpOfferData: null, scheduledAt: new Date() },
    ]);
    mockDb.socialPost.updateMany.mockResolvedValue({ count: 1 });

    const req = new NextRequest('https://bgos.site/api/social/posts/batch-approve', {
      method: 'POST',
      body: JSON.stringify({ approveAll: true }),
    });
    const res = await batchApprovePost(req);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.approvedCount).toBe(1);
    expect(mockDb.socialPost.updateMany).toHaveBeenCalledTimes(1);
    expect(mockDb.socialPost.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ id: 'p-1' }),
        data: expect.objectContaining({ approvalStatus: 'approved', status: 'scheduled' }),
      }),
    );
  });

  it('GET /api/omnichannel/auto-reply defaults autoGbpPosting to false when unset', async () => {
    mockDb.tenant.findUnique.mockResolvedValue({
      settingsJson: '{}',
      name: 'Test Business',
      phone: '+911234567890',
    });
    mockDb.socialAccount.findMany.mockResolvedValue([]);

    const req = new NextRequest('https://bgos.site/api/omnichannel/auto-reply');
    const res = await getAutoReplyConfig(req);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.autoGbpPosting).toBe(false);
  });
});
