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
      content: 'Deepak ji, ye WhatsApp agent free hai, aur auto-optimization ke liye https://bgos.site/pricing par plan dekh sakte hain.',
    });
    mockPrepareGoogleAccount.mockResolvedValue({ accountId: 'loc_123', accountName: 'Abc Kirana' });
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
    mockTenantFindUnique.mockResolvedValue({ name: 'Abc Kirana' });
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

  it('runs the full multi-turn onboarding funnel from greeting to subscription Q&A', async () => {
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

    // Turn 1: Greeting
    const t1 = await handleBgosConciergeInbound({
      senderPhone: '919876543210',
      senderName: 'Deepak Chandra',
      textBody: 'I want to grow my business.',
      messageId: 'wamid_1',
      tenantId: 'tenant_bgos',
    });
    expect(t1).toEqual({ handled: true, stage: 'awaiting_business' });
    expect(mockSendWhatsAppMessage).toHaveBeenLastCalledWith(
      expect.objectContaining({
        type: 'interactive',
        interactiveButtons: expect.arrayContaining([
          expect.objectContaining({ id: 'concierge_start_hinglish' }),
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
    expect(t2).toEqual({ handled: true, stage: 'awaiting_business' });
    expect(mockSendWhatsAppMessage.mock.calls.at(-1)?.[0]?.message).toContain('/api/bgos/whatsapp-gbp-connect?token=');

    // Turn 3: Enter business name -> audit + website offer
    const t3 = await handleBgosConciergeInbound({
      senderPhone: '919876543210',
      senderName: 'Deepak Chandra',
      textBody: 'Abc Kirana, Patna',
      messageId: 'wamid_3',
      tenantId: 'tenant_bgos',
    });
    expect(t3).toEqual({ handled: true, stage: 'website_offer' });
    expect(mockSendWhatsAppMessage.mock.calls.at(-1)?.[0]?.message).toContain('Rank Report');

    // Turn 4: Yes -> build free website
    const t4 = await handleBgosConciergeInbound({
      senderPhone: '919876543210',
      senderName: 'Deepak Chandra',
      textBody: 'Yes',
      interactiveId: 'concierge_website_yes',
      messageId: 'wamid_4',
      tenantId: 'tenant_bgos',
    });
    expect(t4).toEqual({ handled: true, stage: 'gbp_attach_offer' });
    expect(mockSendWhatsAppMessage.mock.calls.at(-1)?.[0]?.message).toContain('https://bgos.site/abc-kirana');

    // Turn 5: Yes -> attach to Google profile + offer advanced report
    const t5 = await handleBgosConciergeInbound({
      senderPhone: '919876543210',
      senderName: 'Deepak Chandra',
      textBody: 'Yes',
      interactiveId: 'concierge_attach_yes',
      messageId: 'wamid_5',
      tenantId: 'tenant_bgos',
    });
    expect(t5).toEqual({ handled: true, stage: 'advanced_report_offer' });

    // Turn 6: Yes -> advanced report + growth plan
    const t6 = await handleBgosConciergeInbound({
      senderPhone: '919876543210',
      senderName: 'Deepak Chandra',
      textBody: 'Yes',
      interactiveId: 'concierge_report_yes',
      messageId: 'wamid_6',
      tenantId: 'tenant_bgos',
    });
    expect(t6).toEqual({ handled: true, stage: 'subscription_pitch' });
    expect(mockSendWhatsAppMessage.mock.calls.at(-1)?.[0]?.message).toContain('https://bgos.site/tools/gbp-audit');

    // Turn 7: Free-form pricing question
    const t7 = await handleBgosConciergeInbound({
      senderPhone: '919876543210',
      senderName: 'Deepak Chandra',
      textBody: 'Subscription kaise lena hoga or ye free hai?',
      messageId: 'wamid_7',
      tenantId: 'tenant_bgos',
    });
    expect(t7).toEqual({ handled: true, stage: 'subscription_pitch' });
    expect(mockCallAI).toHaveBeenCalledTimes(1);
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

  it('verifies HMAC WhatsApp-to-GBP connect tokens and triggers live report on OAuth completion', async () => {
    const token = createWhatsappGbpConnectToken({
      phone: '919876543210',
      name: 'Deepak Chandra',
      conciergeTenantId: 'tenant_bgos',
    });
    const decoded = verifyWhatsappGbpConnectToken(token);
    expect(decoded).toMatchObject({
      phone: '919876543210',
      name: 'Deepak Chandra',
      conciergeTenantId: 'tenant_bgos',
    });
    expect(verifyWhatsappGbpConnectToken(`${token}tampered`)).toBeNull();

    mockConversationFindUnique.mockResolvedValue({
      id: 'conv_gbp_1',
      metadataJson: JSON.stringify({ stage: 'awaiting_business', language: 'hinglish', dripStep: 0 }),
      customerName: 'Deepak Chandra',
    });

    await onConciergeGbpConnected({
      senderPhone: '919876543210',
      conciergeTenantId: 'tenant_bgos',
      userTenantId: 'tenant_user_1',
    });

    expect(mockPrepareGoogleAccount).toHaveBeenCalledWith('tenant_user_1');
    expect(mockSendWhatsAppMessage.mock.calls.at(-1)?.[0]?.message).toContain('Rank Report');
    expect(mockConversationUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'conv_gbp_1' },
        data: expect.objectContaining({
          metadataJson: expect.stringContaining('"gbpConnected":true'),
        }),
      }),
    );
  });
});
