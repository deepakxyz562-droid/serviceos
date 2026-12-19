import { beforeEach, describe, expect, it, vi } from 'vitest';

const {
  mockConvFindUnique,
  mockConvCreate,
  mockConvUpdate,
  mockMsgFindFirst,
  mockMsgCreate,
  mockSocialAccountFindFirst,
  mockSocialAccountFindMany,
  mockUnifiedMessageFindMany,
  mockFetchFbConvs,
  mockFetchIgConvs,
  mockSyncMetaReviews,
  mockFetch,
} = vi.hoisted(() => ({
  mockConvFindUnique: vi.fn(),
  mockConvCreate: vi.fn(),
  mockConvUpdate: vi.fn(),
  mockMsgFindFirst: vi.fn(),
  mockMsgCreate: vi.fn(),
  mockSocialAccountFindFirst: vi.fn(),
  mockSocialAccountFindMany: vi.fn(),
  mockUnifiedMessageFindMany: vi.fn(),
  mockFetchFbConvs: vi.fn(),
  mockFetchIgConvs: vi.fn(),
  mockSyncMetaReviews: vi.fn(),
  mockFetch: vi.fn(),
}));

vi.mock('@/lib/social/crypto', () => ({
  decryptToken: (t: string) => t,
}));

vi.mock('@/lib/social/adapters/facebook', () => ({
  fetchFacebookConversations: mockFetchFbConvs,
}));

vi.mock('@/lib/social/adapters/instagram', () => ({
  fetchInstagramConversations: mockFetchIgConvs,
}));

vi.mock('@/lib/reviews/sync-meta-service', () => ({
  syncMetaReviewsForTenant: mockSyncMetaReviews,
}));

vi.mock('@/lib/db', () => ({
  db: {
    conversation: {
      findUnique: mockConvFindUnique,
      create: mockConvCreate,
      update: mockConvUpdate,
    },
    inboxMessage: {
      findFirst: mockMsgFindFirst,
      create: mockMsgCreate,
    },
    socialAccount: {
      findFirst: mockSocialAccountFindFirst,
      findMany: mockSocialAccountFindMany,
    },
    unifiedMessage: {
      findMany: mockUnifiedMessageFindMany,
    },
  },
}));

vi.stubGlobal('fetch', mockFetch);

import {
  buildMetaConversationId,
  sendMetaDmReply,
  syncMetaDmToInbox,
  syncMetaInboxForTenant,
} from './meta-inbox-bridge';

describe('Meta Inbox Bridge (Instagram & Facebook Messenger)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockConvUpdate.mockResolvedValue({});
    mockMsgFindFirst.mockResolvedValue(null);
    mockMsgCreate.mockResolvedValue({ id: 'im_1' });
  });

  it('creates Conversation and InboxMessage for new Instagram DM and respects aiPaused', async () => {
    mockConvFindUnique.mockResolvedValue(null);
    mockConvCreate.mockResolvedValue({ id: 'conv_ig_1', aiPaused: false });

    const res = await syncMetaDmToInbox({
      tenantId: 'ten_1',
      channel: 'instagram',
      externalUserId: 'ig_user_1234',
      direction: 'inbound',
      content: 'Hi, what are your prices?',
      externalId: 'mid_1',
    });

    expect(res).toEqual({ conversationDbId: 'conv_ig_1', aiPaused: false });
    expect(mockConvCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          conversationId: buildMetaConversationId('instagram', 'ig_user_1234'),
          channel: 'instagram',
          tenantId: 'ten_1',
        }),
      }),
    );
    expect(mockMsgCreate).toHaveBeenCalledTimes(1);

    // Existing paused conversation should skip duplicate externalId and report aiPaused=true
    mockConvFindUnique.mockResolvedValue({ id: 'conv_ig_1', aiPaused: true });
    mockMsgFindFirst.mockResolvedValue({ id: 'im_1' });
    const pausedRes = await syncMetaDmToInbox({
      tenantId: 'ten_1',
      channel: 'instagram',
      externalUserId: 'ig_user_1234',
      direction: 'inbound',
      content: 'Hello?',
      externalId: 'mid_1',
    });
    expect(pausedRes).toEqual({ conversationDbId: 'conv_ig_1', aiPaused: true });
    expect(mockMsgCreate).toHaveBeenCalledTimes(1);
  });

  it('sends outbound DM replies via Meta Graph API for Instagram and Messenger', async () => {
    mockSocialAccountFindMany.mockResolvedValue([{ accountId: 'acc_1', accessToken: 'meta_tok_123' }]);
    mockFetch.mockResolvedValue({
      ok: true,
      json: async () => ({ message_id: 'mid_out_1' }),
    });

    const igRes = await sendMetaDmReply({
      tenantId: 'ten_1',
      channel: 'instagram',
      recipientId: 'ig_user_1234',
      messageText: 'Hello from BGOS!',
    });
    expect(igRes).toEqual({ ok: true, messageId: 'mid_out_1' });
    const igBody = JSON.parse(mockFetch.mock.calls[0][1].body);
    expect(igBody.messaging_type).toBeUndefined();

    const fbRes = await sendMetaDmReply({
      tenantId: 'ten_1',
      channel: 'messenger',
      recipientId: 'fb_psid_999',
      messageText: 'Hi on Messenger!',
    });
    expect(fbRes).toEqual({ ok: true, messageId: 'mid_out_1' });
    const fbBody = JSON.parse(mockFetch.mock.calls[1][1].body);
    expect(fbBody.messaging_type).toBe('RESPONSE');
  });

  it('syncs historical Messenger & IG DMs, backfills UnifiedMessage, and syncs comments', async () => {
    mockConvFindUnique.mockResolvedValue(null);
    mockConvCreate.mockResolvedValue({ id: 'conv_sync_1', aiPaused: false });
    mockSocialAccountFindMany.mockResolvedValue([
      { id: 'sa_ig', tenantId: 'ten_1', platform: 'instagram', accountId: 'ig_1', accountName: 'My IG', accessToken: 'tok_ig' },
      { id: 'sa_fb', tenantId: 'ten_1', platform: 'facebook', accountId: 'fb_1', accountName: 'My FB', accessToken: 'tok_fb' },
    ]);
    mockFetchIgConvs.mockResolvedValue({
      threads: [
        {
          conversationId: 'c_ig_1',
          participantId: 'ig_u_1',
          participantName: 'Neha',
          messages: [{ id: 'm_ig_1', message: 'Price please', fromId: 'ig_u_1', direction: 'inbound', createdTime: new Date().toISOString() }],
        },
      ],
    });
    mockFetchFbConvs.mockResolvedValue({
      threads: [
        {
          conversationId: 'c_fb_1',
          participantId: 'fb_u_1',
          participantName: 'Vikram',
          messages: [{ id: 'm_fb_1', message: 'Open today?', fromId: 'fb_u_1', direction: 'inbound', createdTime: new Date().toISOString() }],
        },
      ],
    });
    mockUnifiedMessageFindMany.mockResolvedValue([
      { id: 'u_1', channel: 'instagram', direction: 'inbound', senderId: 'ig_old', recipientId: 'ig_1', content: 'Old DM', externalId: 'old_1' },
    ]);
    mockSyncMetaReviews.mockResolvedValue({ inserted: 2, updated: 1, warnings: [], missingPermissions: [] });

    const summary = await syncMetaInboxForTenant('ten_1');
    expect(summary).toEqual({
      dmMessagesSynced: 2,
      backfilledUnified: 1,
      commentsSynced: 3,
      warnings: [],
      missingPermissions: [],
    });
  });
});
