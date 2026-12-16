import { beforeEach, describe, expect, it, vi } from 'vitest';

const {
  mockSendWhatsAppMessage,
  mockConversationFindUnique,
  mockConversationCreate,
  mockConversationUpdate,
  mockConversationFindMany,
  mockInboxMessageFindFirst,
  mockInboxMessageCreate,
  mockCallAI,
  mockPrepareGoogleAccount,
  mockFetchGbpDetails,
  mockFetchGbpReviews,
  mockUpdateGbpProfile,
  mockComputeGbpAudit,
  mockTenantFindUnique,
  mockTenantFindFirst,
  mockTenantUpdate,
  mockSocialAccountFindMany,
  mockSocialAccountFindUnique,
  mockSocialPostCreate,
  mockSocialPostCount,
  mockPublishPost,
  mockReplyGbpReview,
  mockGetTenantBgosEntitlement,
  mockUserFindUnique,
} = vi.hoisted(() => ({
  mockSendWhatsAppMessage: vi.fn(),
  mockConversationFindUnique: vi.fn(),
  mockConversationCreate: vi.fn(),
  mockConversationUpdate: vi.fn(),
  mockConversationFindMany: vi.fn(),
  mockInboxMessageFindFirst: vi.fn(),
  mockInboxMessageCreate: vi.fn(),
  mockCallAI: vi.fn(),
  mockPrepareGoogleAccount: vi.fn(),
  mockFetchGbpDetails: vi.fn(),
  mockFetchGbpReviews: vi.fn(),
  mockUpdateGbpProfile: vi.fn(),
  mockComputeGbpAudit: vi.fn(),
  mockTenantFindUnique: vi.fn(),
  mockTenantFindFirst: vi.fn(),
  mockTenantUpdate: vi.fn(),
  mockSocialAccountFindMany: vi.fn(),
  mockSocialAccountFindUnique: vi.fn(),
  mockSocialPostCreate: vi.fn(),
  mockSocialPostCount: vi.fn(),
  mockPublishPost: vi.fn(),
  mockReplyGbpReview: vi.fn(),
  mockGetTenantBgosEntitlement: vi.fn(),
  mockUserFindUnique: vi.fn(),
}));

vi.mock('@/lib/whatsapp-send', () => ({
  sendWhatsAppMessage: mockSendWhatsAppMessage,
}));

vi.mock('@/lib/ai-client', () => ({
  callAI: mockCallAI,
}));

vi.mock('@/lib/gbp/keyword-planner-free', () => ({
  getGooglePlacesKeyInfo: () => ({ apiKey: '' }),
}));

vi.mock('@/lib/gbp/audit', () => ({
  computeGbpAudit: mockComputeGbpAudit,
}));

vi.mock('@/lib/social/google-account-helper', () => ({
  prepareGoogleAccount: mockPrepareGoogleAccount,
}));

vi.mock('@/lib/social/crypto', () => ({
  decryptToken: (t: string) => t,
}));

vi.mock('@/lib/social/adapters/googlebusiness', () => ({
  fetchGoogleBusinessPlaceDetails: mockFetchGbpDetails,
  fetchGoogleBusinessReviews: mockFetchGbpReviews,
  replyToGoogleBusinessReview: mockReplyGbpReview,
  updateGoogleBusinessProfile: mockUpdateGbpProfile,
}));

vi.mock('@/lib/social/publisher', () => ({
  publishPost: mockPublishPost,
}));

vi.mock('@/lib/bgos-entitlement', () => ({
  getTenantBgosEntitlement: mockGetTenantBgosEntitlement,
}));

vi.mock('@/lib/db', () => ({
  db: {
    conversation: {
      findUnique: mockConversationFindUnique,
      create: mockConversationCreate,
      update: mockConversationUpdate,
      findMany: mockConversationFindMany,
    },
    inboxMessage: {
      findFirst: mockInboxMessageFindFirst,
      create: mockInboxMessageCreate,
    },
    tenant: {
      findUnique: mockTenantFindUnique,
      findFirst: mockTenantFindFirst,
      update: mockTenantUpdate,
    },
    user: {
      findUnique: mockUserFindUnique,
    },
    socialAccount: {
      findMany: mockSocialAccountFindMany,
      findUnique: mockSocialAccountFindUnique,
    },
    socialPost: {
      create: mockSocialPostCreate,
      count: mockSocialPostCount,
    },
  },
}));

import {
  detectConciergeLanguage,
  isBgosConciergeWebhookTarget,
} from './whatsapp-concierge-state';
import {
  handleBgosConciergeInbound,
  onConciergeGbpConnected,
} from './whatsapp-concierge';
import { processBgosConciergeDrips } from './whatsapp-concierge-drip';
import { processBgosConciergeDailyDigest } from './whatsapp-concierge-daily';
import {
  createWhatsappGbpConnectToken,
  verifyWhatsappGbpConnectToken,
} from './whatsapp-gbp-token';

describe('BGOS WhatsApp Growth Concierge', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSendWhatsAppMessage.mockResolvedValue({ success: true, messageId: 'wamid_out_1' });
    mockInboxMessageFindFirst.mockResolvedValue(null);
    mockInboxMessageCreate.mockResolvedValue({ id: 'im_1' });
    mockConversationUpdate.mockResolvedValue({});
    mockCallAI.mockResolvedValue({
      content:
        'Deepak ji, ye WhatsApp agent free hai, aur auto-optimization ke liye https://bgos.site/pricing par plan dekh sakte hain.',
    });
    mockPrepareGoogleAccount.mockResolvedValue({
      accountId: 'loc_123',
      accountName: 'Abc Kirana',
    });
    mockFetchGbpDetails.mockResolvedValue({
      title: 'Abc Kirana',
      city: 'Patna',
      address: 'Boring Road, Patna',
      category: 'Grocery store',
      rating: 4.5,
      reviewCount: 24,
      photoCount: 3,
    });
    mockFetchGbpReviews.mockResolvedValue({
      averageRating: 4.5,
      totalReviewCount: 24,
      reviews: [
        { reviewReply: { comment: 'Thank you!' } },
        { reviewReply: null },
      ],
    });
    mockComputeGbpAudit.mockResolvedValue({
      score: 64,
      findings: [
        { title: 'Missing website link', status: 'critical' },
        { title: 'Add more photos', status: 'warning' },
      ],
    });
    mockUpdateGbpProfile.mockResolvedValue({ ok: true });
    mockTenantFindUnique.mockResolvedValue({ name: 'Abc Kirana', slug: 'old-slug' });
    mockTenantFindFirst.mockResolvedValue(null);
    mockTenantUpdate.mockResolvedValue({});
    mockSocialAccountFindMany.mockResolvedValue([
      { id: 'sa_1', platform: 'googlebusiness', accountId: 'loc_123', accountName: 'Abc Kirana' },
    ]);
    mockSocialPostCreate.mockResolvedValue({ id: 'post_1' });
    mockSocialPostCount.mockResolvedValue(0);
    mockPublishPost.mockResolvedValue(undefined);
    mockReplyGbpReview.mockResolvedValue({ comment: 'Thank you!', updateTime: new Date().toISOString() });
    mockUserFindUnique.mockResolvedValue(null);
    mockGetTenantBgosEntitlement.mockResolvedValue({
      entitlement: {
        entitled: false,
        isPaid: false,
        isTrial: false,
        trialDaysLeft: 0,
        plan: 'free',
        status: 'free',
      },
    });
  });

  it('matches +91 8210883772 across formatting variants and rejects other numbers', () => {
    expect(isBgosConciergeWebhookTarget({ display_phone_number: '+91 82108 83772' })).toBe(true);
    expect(isBgosConciergeWebhookTarget({ display_phone_number: '918210883772' })).toBe(true);
    expect(isBgosConciergeWebhookTarget({ display_phone_number: '8210883772' })).toBe(true);
    expect(isBgosConciergeWebhookTarget({ display_phone_number: '+91 99999 11111' })).toBe(false);
    expect(isBgosConciergeWebhookTarget(null)).toBe(false);
  });

  it('detects Hinglish vs English accurately', () => {
    expect(detectConciergeLanguage('Shuru karte hain', 'english')).toBe('hinglish');
    expect(detectConciergeLanguage('Subscription kaise lena hoga', 'english')).toBe('hinglish');
    expect(detectConciergeLanguage('Yes, please proceed', 'english')).toBe('english');
  });

  it('sends clean Select Business CTA button, runs real GBP audit, builds subdomain website, and pitches subscription', async () => {
    let storedMetadata = '{}';
    let conversationExists = false;

    mockConversationFindUnique.mockImplementation(async () =>
      conversationExists
        ? { id: 'conv_1', metadataJson: storedMetadata, customerName: 'Deepak Chandra' }
        : null,
    );
    mockConversationCreate.mockImplementation(async ({ data }: { data: { metadataJson: string } }) => {
      conversationExists = true;
      storedMetadata = data.metadataJson;
      return { id: 'conv_1' };
    });
    mockConversationUpdate.mockImplementation(async ({ data }: { data: { metadataJson?: string } }) => {
      if (data.metadataJson) storedMetadata = data.metadataJson;
      return {};
    });

    // Turn 1: Greeting -> 3 buttons
    const t1 = await handleBgosConciergeInbound({
      senderPhone: '919876543210',
      senderName: 'Deepak Chandra',
      textBody: 'hi',
      messageId: 'wamid_1',
      tenantId: 'tenant_bgos',
    });
    expect(t1).toEqual({ handled: true, stage: 'awaiting_gbp_connect' });

    // Turn 2: Tap "Shuru karte hain" -> sends clean cta_url "Select Business" button with short /c/<code> URL
    const t2 = await handleBgosConciergeInbound({
      senderPhone: '919876543210',
      senderName: 'Deepak Chandra',
      textBody: 'Shuru karte hain',
      interactiveId: 'concierge_start_hinglish',
      messageId: 'wamid_2',
      tenantId: 'tenant_bgos',
    });
    expect(t2).toEqual({ handled: true, stage: 'awaiting_gbp_connect' });
    const ctaCall = mockSendWhatsAppMessage.mock.calls.at(-1)?.[0];
    expect(ctaCall?.type).toBe('cta_url');
    expect(ctaCall?.ctaUrl?.displayText).toBe('Select Business');
    expect(ctaCall?.ctaUrl?.url).toMatch(/https:\/\/bgos\.site\/c\/[a-f0-9]{8}$/);
    expect(ctaCall?.message).not.toContain('eyJ');

    // Turn 3: Google OAuth completes -> real GBP audit + Rank Card PNG + subdomain website
    await onConciergeGbpConnected({
      senderPhone: '919876543210',
      conciergeTenantId: 'tenant_bgos',
      userTenantId: 'tenant_user_1',
    });

    const imageCall = mockSendWhatsAppMessage.mock.calls.find((c) => c[0]?.type === 'image');
    expect(imageCall?.[0]?.mediaUrl).toContain('completion=64');
    expect(imageCall?.[0]?.mediaUrl).toContain('rating=4.5');
    expect(imageCall?.[0]?.mediaUrl).toContain('reviews=24');
    expect(imageCall?.[0]?.mediaUrl).toContain('replyPct=50');

    const lastMsg = mockSendWhatsAppMessage.mock.calls.at(-1)?.[0]?.message || '';
    expect(lastMsg).toContain('Deepak ji');
    expect(lastMsg).toContain('https://abc-kirana.bgos.site');

    // Turn 4: Tap "Yes, Attach Karo" -> attaches subdomain URL to GBP
    const t4 = await handleBgosConciergeInbound({
      senderPhone: '919876543210',
      senderName: 'Deepak Chandra',
      textBody: 'Yes, Attach Karo',
      interactiveId: 'concierge_attach_yes',
      messageId: 'wamid_4',
      tenantId: 'tenant_bgos',
    });
    expect(t4).toEqual({ handled: true, stage: 'advanced_report_offer' });
    expect(mockUpdateGbpProfile).toHaveBeenCalledWith(
      expect.objectContaining({ accountId: 'loc_123' }),
      { websiteUri: 'https://abc-kirana.bgos.site' },
    );

    // Turn 5: Tap "Yes, Report Dikhao" -> sends advanced report + keyword question
    const t5 = await handleBgosConciergeInbound({
      senderPhone: '919876543210',
      senderName: 'Deepak Chandra',
      textBody: 'Yes, Report Dikhao',
      interactiveId: 'concierge_report_yes',
      messageId: 'wamid_5',
      tenantId: 'tenant_bgos',
    });
    expect(t5).toEqual({ handled: true, stage: 'keyword_pitch' });

    // Turn 6: Tap "Yes, Optimize Karo" -> sends missing keywords + Activate Plan CTA button
    const t6 = await handleBgosConciergeInbound({
      senderPhone: '919876543210',
      senderName: 'Deepak Chandra',
      textBody: 'Yes, Optimize Karo',
      interactiveId: 'concierge_keywords_yes',
      messageId: 'wamid_6',
      tenantId: 'tenant_bgos',
    });
    expect(t6).toEqual({ handled: true, stage: 'subscription_pitch' });
    const subCall = mockSendWhatsAppMessage.mock.calls.at(-1)?.[0];
    expect(subCall?.type).toBe('cta_url');
    expect(subCall?.ctaUrl?.displayText).toBe('Activate Plan');

    // Turn 7: Pricing question -> returns View Plans & Pay CTA button
    const t7 = await handleBgosConciergeInbound({
      senderPhone: '919876543210',
      senderName: 'Deepak Chandra',
      textBody: 'Subscription kaise lena hoga or ye free hai?',
      messageId: 'wamid_7',
      tenantId: 'tenant_bgos',
    });
    expect(t7).toEqual({ handled: true, stage: 'subscription_pitch' });
    expect(mockSendWhatsAppMessage.mock.calls.at(-1)?.[0]?.type).toBe('cta_url');
  });

  it('shows interactive_list when Google account manages multiple verified GBP locations', async () => {
    let storedMetadata = JSON.stringify({
      stage: 'awaiting_gbp_connect',
      language: 'hinglish',
      dripStep: 0,
    });
    mockConversationFindUnique.mockImplementation(async () => ({
      id: 'conv_multi',
      metadataJson: storedMetadata,
      customerName: 'Deepak Chandra',
    }));
    mockConversationUpdate.mockImplementation(async ({ data }: { data: { metadataJson?: string } }) => {
      if (data.metadataJson) storedMetadata = data.metadataJson;
      return {};
    });

    mockSocialAccountFindMany.mockResolvedValue([
      { id: 'sa_1', accountId: 'loc_1', accountName: 'Siftly' },
      { id: 'sa_2', accountId: 'loc_2', accountName: 'Abc Kirana' },
    ]);
    mockSocialAccountFindUnique.mockResolvedValue({
      id: 'sa_2',
      tenantId: 'tenant_user_multi',
      accountId: 'loc_2',
      accountName: 'Abc Kirana',
      accessToken: 'tok',
      refreshToken: 'ref',
    });

    await onConciergeGbpConnected({
      senderPhone: '919876543210',
      conciergeTenantId: 'tenant_bgos',
      userTenantId: 'tenant_user_multi',
    });

    const listCall = mockSendWhatsAppMessage.mock.calls.at(-1)?.[0];
    expect(listCall?.type).toBe('interactive_list');
    expect(listCall?.interactiveList?.rows ?? listCall?.interactiveList?.sections?.[0]?.rows).toHaveLength(2);

    const pickRes = await handleBgosConciergeInbound({
      senderPhone: '919876543210',
      senderName: 'Deepak Chandra',
      textBody: 'Abc Kirana',
      interactiveId: 'concierge_gbp_1',
      messageId: 'wamid_pick',
      tenantId: 'tenant_bgos',
    });
    expect(pickRes).toEqual({ handled: true, stage: 'gbp_attach_offer' });
  });

  it('sends +5m timed drip follow-up for quiet prospects and increments dripStep', async () => {
    const tenMinAgo = new Date(Date.now() - 10 * 60 * 1000).toISOString();
    mockConversationFindMany.mockResolvedValue([
      {
        id: 'conv_drip_1',
        tenantId: 'tenant_bgos',
        customerPhone: '919876543210',
        customerName: 'Deepak Chandra',
        metadataJson: JSON.stringify({
          stage: 'subscription_pitch',
          language: 'hinglish',
          dripStep: 0,
          websiteUrl: 'https://abc-kirana.bgos.site',
          lastInboundAt: tenMinAgo,
          lastOutboundAt: tenMinAgo,
          auditSummary: {
            rank: 21,
            completenessPct: 42,
            rating: null,
            reviewCount: 0,
            missingGaps: ['Phone number', 'Photos & Logo'],
            missingKeywords: ['kirana store'],
            topCompetitors: ['Shekhar Super Market'],
          },
        }),
      },
    ]);

    const res = await processBgosConciergeDrips(new Date());
    expect(res).toEqual({ checkedCount: 1, sentCount: 1, skippedCount: 0 });
  });

  it('verifies HMAC WhatsApp-to-GBP connect tokens', () => {
    const token = createWhatsappGbpConnectToken({
      phone: '919876543210',
      name: 'Deepak Chandra',
      conciergeTenantId: 'tenant_bgos',
    });
    expect(verifyWhatsappGbpConnectToken(token)).toMatchObject({
      phone: '919876543210',
      name: 'Deepak Chandra',
      conciergeTenantId: 'tenant_bgos',
    });
    expect(verifyWhatsappGbpConnectToken(`${token}tampered`)).toBeNull();
  });

  it('unlocks multi-channel post publishing & AI review replies for 7-day trial / subscribed users, and gates free users', async () => {
    let storedMetadata = JSON.stringify({
      stage: 'completed',
      language: 'hinglish',
      gbpTenantId: 'tenant_user_1',
      gbpConnected: true,
      businessName: 'Abc Kirana',
      city: 'Patna',
      dripStep: 0,
    });
    mockConversationFindUnique.mockImplementation(async () => ({
      id: 'conv_ent',
      metadataJson: storedMetadata,
      customerName: 'Deepak Chandra',
    }));
    mockConversationUpdate.mockImplementation(async ({ data }: { data: { metadataJson?: string } }) => {
      if (data.metadataJson) storedMetadata = data.metadataJson;
      return {};
    });

    // Free user gets 7-day trial CTA upsell
    const freeRes = await handleBgosConciergeInbound({
      senderPhone: '919876543210',
      senderName: 'Deepak Chandra',
      textBody: 'create post',
      messageId: 'wamid_free_post',
      tenantId: 'tenant_bgos',
    });
    expect(freeRes.handled).toBe(true);
    expect(mockSendWhatsAppMessage.mock.calls.at(-1)?.[0]?.ctaUrl?.displayText).toBe('Start 7-Day Trial');

    // Now simulate active 7-day trial user
    mockGetTenantBgosEntitlement.mockResolvedValue({
      entitlement: {
        entitled: true,
        isPaid: false,
        isTrial: true,
        trialDaysLeft: 6,
        plan: 'growth',
        status: 'trialing',
      },
    });
    mockSocialAccountFindMany.mockResolvedValue([
      { id: 'sa_gbp', platform: 'googlebusiness', accountName: 'Abc Kirana' },
      { id: 'sa_ig', platform: 'instagram', accountName: 'abckirana.official' },
    ]);
    mockFetchGbpReviews.mockResolvedValue({
      averageRating: 4.5,
      totalReviewCount: 10,
      reviews: [
        {
          name: 'accounts/1/locations/2/reviews/rev_1',
          reviewId: 'rev_1',
          starRating: 'FIVE',
          comment: 'Great shop!',
          reviewer: { displayName: 'Rahul' },
        },
      ],
    });

    // Create post -> draft preview
    const draftRes = await handleBgosConciergeInbound({
      senderPhone: '919876543210',
      senderName: 'Deepak Chandra',
      textBody: 'create post',
      messageId: 'wamid_trial_post',
      tenantId: 'tenant_bgos',
    });
    expect(draftRes).toEqual({ handled: true, stage: 'post_preview' });

    // Confirm Publish -> creates SocialPost & calls publishPost()
    const pubRes = await handleBgosConciergeInbound({
      senderPhone: '919876543210',
      senderName: 'Deepak Chandra',
      textBody: 'Publish Karo',
      interactiveId: 'concierge_publish_post_yes',
      messageId: 'wamid_trial_pub',
      tenantId: 'tenant_bgos',
    });
    expect(pubRes).toEqual({ handled: true, stage: 'completed' });
    expect(mockSocialPostCreate).toHaveBeenCalledTimes(1);
    expect(mockPublishPost).toHaveBeenCalledWith('post_1');

    // Reply reviews -> preview -> confirm
    const revRes = await handleBgosConciergeInbound({
      senderPhone: '919876543210',
      senderName: 'Deepak Chandra',
      textBody: 'reply reviews',
      messageId: 'wamid_trial_rev',
      tenantId: 'tenant_bgos',
    });
    expect(revRes).toEqual({ handled: true, stage: 'review_reply_preview' });

    const revPub = await handleBgosConciergeInbound({
      senderPhone: '919876543210',
      senderName: 'Deepak Chandra',
      textBody: 'Reply Post Karo',
      interactiveId: 'concierge_post_review_yes',
      messageId: 'wamid_trial_rev_pub',
      tenantId: 'tenant_bgos',
    });
    expect(revPub).toEqual({ handled: true, stage: 'completed' });
    expect(mockReplyGbpReview).toHaveBeenCalledTimes(1);
  });

  it('sends daily morning WhatsApp digest to entitled users when no post today or unreplied reviews exist', async () => {
    const twoHoursAgo = new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString();
    mockGetTenantBgosEntitlement.mockResolvedValue({
      entitlement: {
        entitled: true,
        isPaid: true,
        isTrial: false,
        trialDaysLeft: 0,
        plan: 'growth',
        status: 'active',
      },
    });
    mockSocialPostCount.mockResolvedValue(0);
    mockFetchGbpReviews.mockResolvedValue({
      reviews: [{ reviewId: 'r1', comment: 'Nice', reviewReply: null }],
    });
    mockConversationFindMany.mockResolvedValue([
      {
        id: 'conv_daily_1',
        tenantId: 'tenant_bgos',
        customerPhone: '919876543210',
        customerName: 'Deepak Chandra',
        metadataJson: JSON.stringify({
          stage: 'completed',
          language: 'hinglish',
          gbpTenantId: 'tenant_user_1',
          businessName: 'Abc Kirana',
          lastInboundAt: twoHoursAgo,
          dripStep: 0,
        }),
      },
    ]);

    const res = await processBgosConciergeDailyDigest(new Date());
    expect(res).toEqual({ checkedCount: 1, sentCount: 1, skippedCount: 0 });
    expect(mockSendWhatsAppMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'interactive',
        interactiveButtons: expect.arrayContaining([
          expect.objectContaining({ id: 'concierge_create_post' }),
          expect.objectContaining({ id: 'concierge_reply_reviews' }),
        ]),
      }),
    );
  });

  it('publishes publicProfileEnabled + publicSlug and lets user switch to another business after first report', async () => {
    let storedMetadata = JSON.stringify({
      stage: 'awaiting_gbp_connect',
      language: 'hinglish',
      dripStep: 0,
    });
    mockConversationFindUnique.mockImplementation(async () => ({
      id: 'conv_switch',
      metadataJson: storedMetadata,
      customerName: 'Deepak Chandra',
    }));
    mockConversationUpdate.mockImplementation(async ({ data }: { data: { metadataJson?: string } }) => {
      if (data.metadataJson) storedMetadata = data.metadataJson;
      return {};
    });

    mockSocialAccountFindMany.mockResolvedValue([
      { id: 'sa_1', accountId: 'loc_1', accountName: 'First Mart' },
      { id: 'sa_2', accountId: 'loc_2', accountName: 'Abc Kirana' },
    ]);
    mockSocialAccountFindUnique.mockImplementation(async ({ where }: { where: { id: string } }) => {
      if (where.id === 'sa_2') {
        return {
          id: 'sa_2',
          tenantId: 'tenant_user_multi',
          accountId: 'loc_2',
          accountName: 'Abc Kirana',
          accessToken: 'tok',
          refreshToken: 'ref',
        };
      }
      return {
        id: 'sa_1',
        tenantId: 'tenant_user_multi',
        accountId: 'loc_1',
        accountName: 'First Mart',
        accessToken: 'tok',
        refreshToken: 'ref',
      };
    });
    mockFetchGbpDetails.mockImplementation(async (acct: { accountId?: string; accountName?: string }) => ({
      title: acct?.accountName || 'Business',
      city: 'Patna',
      address: 'Patna, Bihar',
      category: 'Grocery Store',
      placeId: `pl_${acct?.accountId || '1'}`,
      rating: 4.7,
      reviewCount: 15,
    }));

    await onConciergeGbpConnected({
      senderPhone: '919876543210',
      conciergeTenantId: 'tenant_bgos',
      userTenantId: 'tenant_user_multi',
    });

    // Pick Business #1
    const firstPick = await handleBgosConciergeInbound({
      senderPhone: '919876543210',
      senderName: 'Deepak Chandra',
      textBody: 'First Mart',
      interactiveId: 'concierge_gbp_0',
      messageId: 'wamid_pick_1',
      tenantId: 'tenant_bgos',
    });
    expect(firstPick).toEqual({ handled: true, stage: 'gbp_attach_offer' });

    // Now tap Business #2 from the list AFTER Business #1 report was already sent
    const secondPick = await handleBgosConciergeInbound({
      senderPhone: '919876543210',
      senderName: 'Deepak Chandra',
      textBody: 'Abc Kirana',
      interactiveId: 'concierge_gbp_1',
      messageId: 'wamid_pick_2',
      tenantId: 'tenant_bgos',
    });
    expect(secondPick).toEqual({ handled: true, stage: 'gbp_attach_offer' });
    expect(mockTenantUpdate).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: { id: 'tenant_user_multi' },
        data: expect.objectContaining({
          slug: 'abc-kirana',
          publicSlug: 'abc-kirana',
          publicProfileEnabled: true,
          signupMode: 'bgos',
        }),
      }),
    );
    const secondMsg = mockSendWhatsAppMessage.mock.calls.at(-1)?.[0]?.message || '';
    expect(secondMsg).toContain('https://abc-kirana.bgos.site');

    // Asking "switch business" re-opens interactive list
    const switchPrompt = await handleBgosConciergeInbound({
      senderPhone: '919876543210',
      senderName: 'Deepak Chandra',
      textBody: 'switch business',
      messageId: 'wamid_switch',
      tenantId: 'tenant_bgos',
    });
    expect(switchPrompt).toEqual({ handled: true, stage: 'select_gbp_location' });
    expect(mockSendWhatsAppMessage.mock.calls.at(-1)?.[0]?.type).toBe('interactive_list');
  });
});
