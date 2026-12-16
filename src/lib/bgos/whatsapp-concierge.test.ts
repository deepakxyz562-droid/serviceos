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
  mockUpdateGbpProfile,
  mockTenantFindUnique,
  mockTenantFindFirst,
  mockTenantUpdate,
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
  mockUpdateGbpProfile: vi.fn(),
  mockTenantFindUnique: vi.fn(),
  mockTenantFindFirst: vi.fn(),
  mockTenantUpdate: vi.fn(),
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

vi.mock('@/lib/social/google-account-helper', () => ({
  prepareGoogleAccount: mockPrepareGoogleAccount,
}));

vi.mock('@/lib/social/adapters/googlebusiness', () => ({
  fetchGoogleBusinessPlaceDetails: mockFetchGbpDetails,
  updateGoogleBusinessProfile: mockUpdateGbpProfile,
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
      rating: 4.3,
      reviewCount: 12,
      photoCount: 1,
    });
    mockUpdateGbpProfile.mockResolvedValue({ ok: true });
    mockTenantFindUnique.mockResolvedValue({ name: 'Abc Kirana', slug: 'old-slug' });
    mockTenantFindFirst.mockResolvedValue(null);
    mockTenantUpdate.mockResolvedValue({});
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

  it('enforces GBP-first gate, creates subdomain website after OAuth, and attaches to GBP', async () => {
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
    expect(mockSendWhatsAppMessage).toHaveBeenLastCalledWith(
      expect.objectContaining({
        type: 'interactive',
        interactiveButtons: expect.arrayContaining([
          expect.objectContaining({ id: 'concierge_start_hinglish' }),
          expect.objectContaining({ id: 'concierge_start_english' }),
          expect.objectContaining({ id: 'concierge_start_hindi' }),
        ]),
      }),
    );

    // Turn 2: Tap "Shuru karte hain" -> sends 1-tap Google Business Profile connect link
    const t2 = await handleBgosConciergeInbound({
      senderPhone: '919876543210',
      senderName: 'Deepak Chandra',
      textBody: 'Shuru karte hain',
      interactiveId: 'concierge_start_hinglish',
      messageId: 'wamid_2',
      tenantId: 'tenant_bgos',
    });
    expect(t2).toEqual({ handled: true, stage: 'awaiting_gbp_connect' });
    expect(mockSendWhatsAppMessage.mock.calls.at(-1)?.[0]?.message).toContain(
      '/api/bgos/whatsapp-gbp-connect?token=',
    );

    // Turn 2b: Typing "Yes" before GBP connect must NOT create bgos.site/yes
    const t2b = await handleBgosConciergeInbound({
      senderPhone: '919876543210',
      senderName: 'Deepak Chandra',
      textBody: 'Yes',
      messageId: 'wamid_2b',
      tenantId: 'tenant_bgos',
    });
    expect(t2b).toEqual({ handled: true, stage: 'awaiting_gbp_connect' });
    expect(mockSendWhatsAppMessage.mock.calls.at(-1)?.[0]?.message).not.toContain('bgos.site/yes');

    // Turn 3: Google OAuth completes -> sends Rank Card PNG + subdomain website + attach button
    await onConciergeGbpConnected({
      senderPhone: '919876543210',
      conciergeTenantId: 'tenant_bgos',
      userTenantId: 'tenant_user_1',
    });

    const imageCall = mockSendWhatsAppMessage.mock.calls.find((c) => c[0]?.type === 'image');
    expect(imageCall?.[0]?.mediaUrl).toContain('/api/bgos/rank-card?');

    const lastMsg = mockSendWhatsAppMessage.mock.calls.at(-1)?.[0]?.message || '';
    expect(lastMsg).toContain('Deepak ji');
    expect(lastMsg).toContain('https://abc-kirana.bgos.site');
    expect(mockTenantUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'tenant_user_1' },
        data: expect.objectContaining({ slug: 'abc-kirana' }),
      }),
    );

    // Turn 4: Tap "Yes, Attach Karo" -> calls updateGoogleBusinessProfile with subdomain URL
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

    // Turn 5: Tap "Yes, Report Dikhao" -> sends advanced report + growth plan
    const t5 = await handleBgosConciergeInbound({
      senderPhone: '919876543210',
      senderName: 'Deepak Chandra',
      textBody: 'Yes, Report Dikhao',
      interactiveId: 'concierge_report_yes',
      messageId: 'wamid_5',
      tenantId: 'tenant_bgos',
    });
    expect(t5).toEqual({ handled: true, stage: 'subscription_pitch' });
    expect(mockSendWhatsAppMessage.mock.calls.at(-1)?.[0]?.message).toContain(
      'https://bgos.site/tools/gbp-audit',
    );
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
    expect(mockSendWhatsAppMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        tenantId: 'tenant_bgos',
        to: '919876543210',
        type: 'text',
      }),
    );
    expect(mockConversationUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'conv_drip_1' },
        data: expect.objectContaining({
          metadataJson: expect.stringContaining('"dripStep":1'),
        }),
      }),
    );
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
});
