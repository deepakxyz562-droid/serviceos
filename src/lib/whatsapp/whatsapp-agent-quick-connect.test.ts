import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const {
  mockDb,
  mockGetAuthUser,
  mockCallAI,
  mockSendWhatsAppMessage,
  mockEnsureChatbot,
} = vi.hoisted(() => ({
  mockDb: {
    tenant: {
      findUnique: vi.fn(),
      update: vi.fn().mockResolvedValue({}),
    },
    communicationProvider: {
      findFirst: vi.fn(),
      findMany: vi.fn().mockResolvedValue([]),
      create: vi.fn(),
      update: vi.fn().mockResolvedValue({}),
      deleteMany: vi.fn(),
    },
    subscription: {
      findFirst: vi.fn().mockResolvedValue(null),
      update: vi.fn().mockResolvedValue({}),
    },
    formAgent: {
      findFirst: vi.fn().mockResolvedValue(null),
    },
    conversation: {
      count: vi.fn().mockResolvedValue(0),
      findFirst: vi.fn().mockResolvedValue(null),
      create: vi.fn().mockResolvedValue({ id: 'conv_1', conversationId: 'conv_wa_1' }),
      update: vi.fn().mockResolvedValue({}),
    },
    inboxMessage: {
      count: vi.fn().mockResolvedValue(0),
      findFirst: vi.fn().mockResolvedValue(null),
      create: vi.fn().mockResolvedValue({ id: 'msg_1' }),
      update: vi.fn().mockResolvedValue({}),
    },
    job: {
      findFirst: vi.fn().mockResolvedValue(null),
      update: vi.fn().mockResolvedValue({}),
    },
    customer: {
      findFirst: vi.fn().mockResolvedValue(null),
    },
    timelineEvent: {
      create: vi.fn().mockResolvedValue({}),
    },
  },
  mockGetAuthUser: vi.fn(),
  mockCallAI: vi.fn(),
  mockSendWhatsAppMessage: vi.fn(),
  mockEnsureChatbot: vi.fn().mockResolvedValue({ agent: { id: 'agent_1' } }),
}));

vi.mock('@/lib/db', () => ({ db: mockDb }));
vi.mock('@/lib/auth', () => ({ getAuthUser: mockGetAuthUser }));
vi.mock('@/lib/ai-client', () => ({ callAI: mockCallAI }));
vi.mock('@/lib/whatsapp-send', () => ({ sendWhatsAppMessage: mockSendWhatsAppMessage }));
vi.mock('@/lib/bgos-business-chatbot', () => ({
  ensureAndSyncBusinessChatbot: mockEnsureChatbot,
  getPrimaryBusinessChatbotMeta: vi.fn(),
}));
vi.mock('@/lib/whatsapp/identity-sync', () => ({
  syncTenantWhatsAppIdentity: vi.fn().mockResolvedValue({
    phone: '+19843517779',
    whatsappUrl: 'https://wa.me/19843517779',
    syncedToGoogle: false,
    googleWarnings: [],
    chatbotEnsured: true,
  }),
}));
vi.mock('@/lib/whatsapp/campaign-engine', () => ({
  handleWhatsAppCampaignStatusWebhook: vi.fn().mockResolvedValue(false),
  handleInboundCampaignReplyFlow: vi.fn().mockResolvedValue({ handled: false }),
}));
vi.mock('@/lib/inbox-message-service', () => ({
  createInboundMessage: vi.fn().mockResolvedValue({ conversationId: 'conv_wa_1', messageId: 'in_1' }),
}));
vi.mock('@/lib/bgos-public-business', () => ({
  getBgosPublicBusinessProfileUncached: vi.fn().mockResolvedValue(null),
}));

import { determineWhatsAppActivation } from '@/lib/whatsapp/activation';
import {
  GET as getAgentSummary,
  PATCH as patchAgentSummary,
  POST as postAgentSummary,
} from '@/app/api/whatsapp/agent-summary/route';
import { POST as postEmbeddedSignup } from '@/app/api/whatsapp/embedded-signup/route';
import { POST as postWhatsappCallback } from '@/app/api/whatsapp/callback/route';
import { POST as postVerifyPhone } from '@/app/api/whatsapp/verify-phone/route';

describe('WhatsApp Quick Connect & Jotform-style Agent Panel', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetAuthUser.mockResolvedValue({ id: 'u1', tenantId: 'ten_1', role: 'owner' });
    mockDb.communicationProvider.findFirst.mockResolvedValue(null);
    mockDb.communicationProvider.findMany.mockResolvedValue([]);
    mockDb.communicationProvider.create.mockResolvedValue({ id: 'prov_1', status: 'active' });
    mockDb.tenant.findUnique.mockResolvedValue({
      name: 'BGOS Dental',
      slug: 'bgos-dental',
      publicSlug: 'bgos-dental',
      country: 'US',
      address: 'New York',
      phone: '+19843517779',
      whatsappPhone: '+19843517779',
      settingsJson: '{}',
    });
  });

  it('keeps unverified numbers pending until OTP is verified, and activates verified Cloud API phones', () => {
    // Unverified OTP (NOT_VERIFIED + PENDING) must NEVER falsely mark as active
    expect(
      determineWhatsAppActivation({
        phoneNumberId: 'pn_unverified_1',
        phoneStatus: 'PENDING',
        codeVerificationStatus: 'NOT_VERIFIED',
        accountReviewStatus: 'PENDING',
        mode: 'cloud_api',
        registrationSucceeded: true,
      }),
    ).toBe('pending');

    // Verified OTP + /register succeeds activates even if WABA account_review_status is still PENDING
    expect(
      determineWhatsAppActivation({
        phoneNumberId: 'pn_quick_1',
        phoneStatus: 'PENDING',
        codeVerificationStatus: 'VERIFIED',
        accountReviewStatus: 'PENDING',
        mode: 'cloud_api',
        registrationSucceeded: true,
      }),
    ).toBe('active');

    // Existing CONNECTED Cloud API numbers remain active even when Meta expires the OTP window later
    expect(
      determineWhatsAppActivation({
        phoneNumberId: 'pn_live_expired',
        phoneStatus: 'CONNECTED',
        codeVerificationStatus: 'EXPIRED',
        accountReviewStatus: 'APPROVED',
        mode: 'cloud_api',
      }),
    ).toBe('active');

    // Coexistence mode remains pending until Meta/phone verification completes
    expect(
      determineWhatsAppActivation({
        phoneNumberId: 'pn_coex_1',
        phoneStatus: 'PENDING',
        codeVerificationStatus: 'NOT_VERIFIED',
        accountReviewStatus: 'PENDING',
        mode: 'coexistence',
      }),
    ).toBe('pending');
  });

  it('POST /api/whatsapp/embedded-signup registers Cloud API number in v22.0 and activates immediately', async () => {
    const prevEnv = { ...process.env };
    process.env.META_APP_ID = '2180370786060435';
    process.env.META_APP_SECRET = 'meta_secret_quick';
    process.env.WHATSAPP_APP_SECRET = 'meta_secret_quick';

    const calledUrls: string[] = [];
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url: any) => {
      const target = String(url);
      calledUrls.push(target);
      if (target.includes('/oauth/access_token')) {
        return new Response(JSON.stringify({ access_token: 'EAA_QUICK_1' }), { status: 200 });
      }
      if (target.includes('/waba_quick_1?fields=')) {
        return new Response(JSON.stringify({ id: 'waba_quick_1', account_review_status: 'PENDING' }), { status: 200 });
      }
      if (target.includes('/waba_quick_1/phone_numbers')) {
        return new Response(
          JSON.stringify({
            data: [
              {
                id: 'pn_quick_1',
                display_phone_number: '+1 984-351-7779',
                verified_name: 'BGOS',
                status: 'PENDING',
                code_verification_status: 'VERIFIED',
              },
            ],
          }),
          { status: 200 },
        );
      }
      if (target.includes('/subscribed_apps') || target.includes('/pn_quick_1/register')) {
        return new Response(JSON.stringify({ success: true }), { status: 200 });
      }
      return new Response(JSON.stringify({}), { status: 200 });
    });

    try {
      const res = await postEmbeddedSignup(
        new Request('https://bgos.site/api/whatsapp/embedded-signup', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            code: 'quick_code_1',
            wabaId: 'waba_quick_1',
            phoneNumberId: 'pn_quick_1',
            redirectUri: 'https://bgos.site/api/oauth/facebook/callback',
            isCoexistence: false,
          }),
        }) as any,
      );
      const json = await res.json();

      expect(res.status).toBe(200);
      expect(json.activationStatus).toBe('active');
      expect(json.pendingActivation).toBe(false);
      expect(calledUrls.some((u) => u.includes('graph.facebook.com/v22.0/pn_quick_1/register'))).toBe(true);
      expect(calledUrls.some((u) => u.includes('/waba_quick_1/subscribed_apps'))).toBe(true);
      expect(mockDb.communicationProvider.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            status: 'active',
            sendingEnabled: true,
          }),
        }),
      );
    } finally {
      fetchSpy.mockRestore();
      process.env = prevEnv;
    }
  });

  it('GET and PATCH /api/whatsapp/agent-summary serve live KPIs, share/embed links, and Pause/Resume toggles', async () => {
    mockDb.communicationProvider.findFirst.mockResolvedValueOnce({
      id: 'prov_live_1',
      tenantId: 'ten_1',
      type: 'whatsapp',
      status: 'active',
      sendingEnabled: true,
      isPlatform: false,
      configJson: JSON.stringify({
        accessToken: 'EAA_LIVE',
        phoneNumberId: 'pn_live_1',
        wabaId: 'waba_live_1',
        displayPhoneNumber: '+1 984-351-7779',
        verifiedName: 'BGOS',
      }),
      credential: null,
    });
    mockDb.formAgent.findFirst.mockResolvedValueOnce({
      id: 'ag_1',
      slug: 'bgos-dental-ai',
      name: 'BGOS Receptionist',
      description: 'Answers WhatsApp leads',
    });
    mockDb.conversation.count.mockResolvedValueOnce(12);
    mockDb.inboxMessage.count
      .mockResolvedValueOnce(40) // sent
      .mockResolvedValueOnce(32) // delivered (+ read)
      .mockResolvedValueOnce(24); // read

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url: any) => {
      const target = String(url);
      if (target.includes('graph.facebook.com') && target.includes('pn_live_1')) {
        return new Response(
          JSON.stringify({
            status: 'CONNECTED',
            code_verification_status: 'VERIFIED',
            webhook_configuration: { application: 'https://fieseros.com/api/whatsapp/callback' },
            health_status: {
              can_send_message: 'BLOCKED',
              entities: [
                {
                  entity_type: 'WABA',
                  id: 'waba_live_1',
                  can_send_message: 'BLOCKED',
                  errors: [{ error_code: 141006, error_description: 'Payment method error.' }],
                },
              ],
            },
          }),
          { status: 200 },
        );
      }
      if (target.includes('/waba_live_1/subscribed_apps')) {
        return new Response(
          JSON.stringify({ data: [{ whatsapp_business_api_data: { id: '2180370786060435' } }] }),
          { status: 200 },
        );
      }
      return new Response(JSON.stringify({ success: true }), { status: 200 });
    });

    try {
      const getRes = await getAgentSummary(new Request('https://bgos.site/api/whatsapp/agent-summary') as any);
      const getJson = await getRes.json();

      expect(getRes.status).toBe(200);
      expect(getJson.connected).toBe(true);
      expect(getJson.paused).toBe(false);
      expect(getJson.waMeUrl).toBe('https://wa.me/19843517779');
      expect(getJson.metaHealth).toEqual({
        canSendMessage: 'BLOCKED',
        wabaBlocked: true,
        billingErrorCode: 141006,
        billingErrorMessage: 'Payment method error.',
        businessVerificationRequired: false,
        webhookConfigured: true,
        wabaSubscribed: true,
        phoneStatus: 'CONNECTED',
        codeVerificationStatus: 'VERIFIED',
        otpVerified: true,
      });
      expect(getJson.agent.embedScript).toContain('/api/public/agents/bgos-dental-ai/embed.js');
      expect(getJson.summary).toEqual({
        contactsEngaged: 12,
        messagesSent: 40,
        messagesDelivered: 32,
        messagesRead: 24,
        messageReadRate: 75,
      });

      const patchRes = await patchAgentSummary(
        new Request('https://bgos.site/api/whatsapp/agent-summary', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ paused: true, mode: 'scripted', scriptedMessage: 'Paused greeting' }),
        }) as any,
      );
      const patchJson = await patchRes.json();
      expect(patchRes.status).toBe(200);
      expect(patchJson.paused).toBe(true);
      expect(patchJson.abilities.automatedMessageEnabled).toBe(false);
      expect(mockDb.tenant.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'ten_1' },
        }),
      );
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it('syncs Meta delivered/read statuses into InboxMessage and respects global Pause on inbound messages', async () => {
    const prevEnv = { ...process.env };
    process.env.WHATSAPP_APP_SECRET = 'cb_secret_1';

    try {
      // 1. Delivered -> Read status sync
      mockDb.inboxMessage.findFirst.mockResolvedValueOnce({ id: 'inb_out_1', status: 'sent' });
      const statusBody = JSON.stringify({
        object: 'whatsapp_business_account',
        entry: [
          {
            id: 'waba_1',
            changes: [
              {
                field: 'messages',
                value: {
                  statuses: [{ id: 'wamid_out_1', status: 'read', recipient_id: '919876543210' }],
                },
              },
            ],
          },
        ],
      });
      const sig = 'sha256=' + crypto.createHmac('sha256', 'cb_secret_1').update(statusBody).digest('hex');

      const statusRes = await postWhatsappCallback(
        new Request('https://bgos.site/api/whatsapp/callback', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-hub-signature-256': sig },
          body: statusBody,
        }) as any,
      );
      expect(statusRes.status).toBe(200);
      expect(mockDb.inboxMessage.update).toHaveBeenCalledWith({
        where: { id: 'inb_out_1' },
        data: { status: 'read' },
      });

      // 2. Global Pause prevents AI auto-reply on inbound message
      mockDb.communicationProvider.findMany.mockResolvedValueOnce([
        {
          id: 'prov_1',
          tenantId: 'ten_1',
          status: 'active',
          sendingEnabled: true,
          configJson: JSON.stringify({ phoneNumberId: 'pn_1' }),
        },
      ]);
      mockDb.tenant.findUnique.mockResolvedValueOnce({
        country: 'IN',
        settingsJson: JSON.stringify({ omnichannelAutoReply: { whatsapp: { enabled: false } } }),
      });

      const msgBody = JSON.stringify({
        object: 'whatsapp_business_account',
        entry: [
          {
            id: 'waba_1',
            changes: [
              {
                field: 'messages',
                value: {
                  metadata: { phone_number_id: 'pn_1', display_phone_number: '+19843517779' },
                  contacts: [{ wa_id: '919876543210', profile: { name: 'Deepak' } }],
                  messages: [
                    {
                      id: 'wamid_in_paused',
                      from: '919876543210',
                      timestamp: '1765600000',
                      type: 'text',
                      text: { body: 'Hello?' },
                    },
                  ],
                },
              },
            ],
          },
        ],
      });
      const msgSig = 'sha256=' + crypto.createHmac('sha256', 'cb_secret_1').update(msgBody).digest('hex');

      const inboundRes = await postWhatsappCallback(
        new Request('https://bgos.site/api/whatsapp/callback', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-hub-signature-256': msgSig },
          body: msgBody,
        }) as any,
      );
      expect(inboundRes.status).toBe(200);
      expect(mockCallAI).not.toHaveBeenCalled();
      expect(mockSendWhatsAppMessage).not.toHaveBeenCalled();
    } finally {
      process.env = prevEnv;
    }
  });

  it('calls /register for CONNECTED Cloud API phones, supports POST verify_register, and uses Jotform WHATSAPP AGENT sidebar UI', async () => {
    const prevEnv = { ...process.env };
    process.env.META_APP_ID = '2180370786060435';
    process.env.META_APP_SECRET = 'meta_secret_quick';
    process.env.WHATSAPP_APP_SECRET = 'meta_secret_quick';

    const calledUrls: string[] = [];
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url: any) => {
      const target = String(url);
      calledUrls.push(target);
      if (target.includes('/oauth/access_token')) {
        return new Response(JSON.stringify({ access_token: 'EAA_CONN_1' }), { status: 200 });
      }
      if (target.includes('/waba_conn_1?fields=')) {
        return new Response(JSON.stringify({ id: 'waba_conn_1', account_review_status: 'APPROVED' }), { status: 200 });
      }
      if (target.includes('/waba_conn_1/phone_numbers')) {
        return new Response(
          JSON.stringify({
            data: [
              {
                id: 'pn_conn_1',
                display_phone_number: '+1 984-351-7779',
                verified_name: 'BGOS',
                status: 'CONNECTED',
                code_verification_status: 'VERIFIED',
              },
            ],
          }),
          { status: 200 },
        );
      }
      return new Response(JSON.stringify({ success: true }), { status: 200 });
    });

    try {
      const signupRes = await postEmbeddedSignup(
        new Request('https://bgos.site/api/whatsapp/embedded-signup', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            code: 'conn_code_1',
            wabaId: 'waba_conn_1',
            phoneNumberId: 'pn_conn_1',
            redirectUri: 'https://bgos.site/api/oauth/facebook/callback',
            isCoexistence: false,
          }),
        }) as any,
      );
      expect(signupRes.status).toBe(200);
      expect(calledUrls.some((u) => u.includes('/pn_conn_1/register'))).toBe(true);

      mockDb.communicationProvider.findFirst.mockResolvedValueOnce({
        id: 'prov_verify_1',
        tenantId: 'ten_1',
        type: 'whatsapp',
        status: 'active',
        sendingEnabled: true,
        isPlatform: false,
        configJson: JSON.stringify({
          accessToken: 'EAA_CONN_1',
          phoneNumberId: 'pn_conn_1',
          wabaId: 'waba_conn_1',
        }),
        credential: null,
      });

      const verifyRes = await postAgentSummary(
        new Request('https://bgos.site/api/whatsapp/agent-summary', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'verify_register' }),
        }) as any,
      );
      const verifyJson = await verifyRes.json();
      expect(verifyRes.status).toBe(200);
      expect(verifyJson.registered).toBe(true);
      expect(verifyJson.webhookSubscribed).toBe(true);
    } finally {
      fetchSpy.mockRestore();
      process.env = prevEnv;
    }

    const panelSrc = fs.readFileSync(
      path.join(process.cwd(), 'src/components/whatsapp/whatsapp-agent-panel.tsx'),
      'utf8',
    );
    const buildTabSrc = fs.readFileSync(
      path.join(process.cwd(), 'src/features/forms/components/agent-builder/agent-build-tab.tsx'),
      'utf8',
    );
    const modalSrc = fs.readFileSync(
      path.join(process.cwd(), 'src/features/forms/components/agent-builder/agent-channel-modals.tsx'),
      'utf8',
    );
    expect(panelSrc).toContain('Successfully Connected');
    expect(panelSrc).toContain('COPY LINK');
    expect(panelSrc).toContain('View Conversations');
    expect(panelSrc).toContain('Verify & Register Number');
    expect(buildTabSrc).toContain('<WhatsAppAgentPanel');
    expect(buildTabSrc).not.toContain('chats in Text');
    expect(modalSrc).toContain('<WhatsAppAgentPanel');
  });

  it('keeps unverified Cloud API signup in pending state and activates via /api/whatsapp/verify-phone OTP', async () => {
    const prevEnv = { ...process.env };
    process.env.META_APP_ID = '2180370786060435';
    process.env.META_APP_SECRET = 'meta_secret_otp';
    process.env.WHATSAPP_APP_SECRET = 'meta_secret_otp';

    let otpVerifiedInMeta = false;
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url: any) => {
      const target = String(url);
      if (target.includes('/oauth/access_token')) {
        return new Response(JSON.stringify({ access_token: 'EAA_OTP_1' }), { status: 200 });
      }
      if (target.includes('/waba_otp_1?fields=')) {
        return new Response(JSON.stringify({ id: 'waba_otp_1', account_review_status: 'PENDING' }), { status: 200 });
      }
      if (target.includes('/waba_otp_1/phone_numbers')) {
        return new Response(
          JSON.stringify({
            data: [
              {
                id: 'pn_otp_1',
                display_phone_number: '+91 82108 83772',
                verified_name: 'Siftly',
                status: otpVerifiedInMeta ? 'CONNECTED' : 'PENDING',
                code_verification_status: otpVerifiedInMeta ? 'VERIFIED' : 'NOT_VERIFIED',
              },
            ],
          }),
          { status: 200 },
        );
      }
      if (target.includes('/pn_otp_1/request_code')) {
        return new Response(JSON.stringify({ success: true }), { status: 200 });
      }
      if (target.includes('/pn_otp_1/verify_code')) {
        otpVerifiedInMeta = true;
        return new Response(JSON.stringify({ success: true }), { status: 200 });
      }
      if (target.includes('/pn_otp_1/register')) {
        if (!otpVerifiedInMeta) {
          return new Response(JSON.stringify({ error: { message: 'Phone number OTP not verified yet' } }), { status: 400 });
        }
        return new Response(JSON.stringify({ success: true }), { status: 200 });
      }
      return new Response(JSON.stringify({ success: true }), { status: 200 });
    });

    try {
      const signupRes = await postEmbeddedSignup(
        new Request('https://bgos.site/api/whatsapp/embedded-signup', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            code: 'otp_code_flow',
            wabaId: 'waba_otp_1',
            phoneNumberId: 'pn_otp_1',
            redirectUri: 'https://bgos.site/api/oauth/facebook/callback',
            isCoexistence: false,
          }),
        }) as any,
      );
      const signupJson = await signupRes.json();
      expect(signupRes.status).toBe(200);
      expect(signupJson.activationStatus).toBe('pending');
      expect(signupJson.pendingActivation).toBe(true);
      expect(mockDb.communicationProvider.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            status: 'pending',
            sendingEnabled: false,
          }),
        }),
      );

      // Simulate pending provider saved in DB for /api/whatsapp/verify-phone
      mockDb.communicationProvider.findFirst.mockResolvedValue({
        id: 'prov_otp_1',
        tenantId: 'ten_1',
        type: 'whatsapp',
        status: 'pending',
        sendingEnabled: false,
        isPlatform: false,
        configJson: JSON.stringify({
          accessToken: 'EAA_OTP_1',
          phoneNumberId: 'pn_otp_1',
          wabaId: 'waba_otp_1',
          displayPhoneNumber: '+91 82108 83772',
          codeVerificationStatus: 'NOT_VERIFIED',
          phoneStatus: 'PENDING',
        }),
        credential: null,
      });

      const reqOtpRes = await postVerifyPhone(
        new Request('https://bgos.site/api/whatsapp/verify-phone', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'request_code', method: 'SMS' }),
        }) as any,
      );
      const reqOtpJson = await reqOtpRes.json();
      expect(reqOtpRes.status).toBe(200);
      expect(reqOtpJson.otpSent).toBe(true);

      const verOtpRes = await postVerifyPhone(
        new Request('https://bgos.site/api/whatsapp/verify-phone', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'verify_code', code: '123456' }),
        }) as any,
      );
      const verOtpJson = await verOtpRes.json();
      expect(verOtpRes.status).toBe(200);
      expect(verOtpJson.verified).toBe(true);
      expect(verOtpJson.activationStatus).toBe('active');
      expect(mockDb.communicationProvider.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'prov_otp_1' },
          data: expect.objectContaining({
            status: 'active',
            sendingEnabled: true,
          }),
        }),
      );
    } finally {
      fetchSpy.mockRestore();
      process.env = prevEnv;
    }
  });

  it('re-claims /register + /subscribed_apps on account_update webhook, handles media inbound, and keeps panel free of billing clutter', async () => {
    const prevEnv = { ...process.env };
    process.env.WHATSAPP_APP_SECRET = 'cb_secret_2';

    const calledUrls: string[] = [];
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url: any) => {
      calledUrls.push(String(url));
      return new Response(JSON.stringify({ success: true }), { status: 200 });
    });

    try {
      mockDb.communicationProvider.findFirst.mockResolvedValueOnce({
        id: 'prov_lifecycle_1',
        tenantId: 'ten_1',
        type: 'whatsapp',
        status: 'active',
        sendingEnabled: true,
        isPlatform: false,
        configJson: JSON.stringify({
          accessToken: 'EAA_LC_1',
          phoneNumberId: 'pn_lc_1',
          wabaId: 'waba_lc_1',
          coexistenceMode: false,
        }),
      });

      const lifecycleBody = JSON.stringify({
        object: 'whatsapp_business_account',
        entry: [
          {
            id: 'waba_lc_1',
            changes: [{ field: 'account_update', value: { event: 'VERIFIED_ACCOUNT' } }],
          },
        ],
      });
      const lifecycleSig =
        'sha256=' + crypto.createHmac('sha256', 'cb_secret_2').update(lifecycleBody).digest('hex');

      const lcRes = await postWhatsappCallback(
        new Request('https://bgos.site/api/whatsapp/callback', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-hub-signature-256': lifecycleSig },
          body: lifecycleBody,
        }) as any,
      );
      expect(lcRes.status).toBe(200);
      expect(calledUrls.some((u) => u.includes('/pn_lc_1/register'))).toBe(true);
      expect(calledUrls.some((u) => u.includes('/waba_lc_1/subscribed_apps'))).toBe(true);

      // Inbound image message with no text body is captured rather than ignored
      mockDb.communicationProvider.findMany.mockResolvedValueOnce([
        {
          id: 'prov_1',
          tenantId: 'ten_1',
          status: 'active',
          sendingEnabled: true,
          configJson: JSON.stringify({ phoneNumberId: 'pn_1' }),
        },
      ]);
      mockDb.tenant.findUnique.mockResolvedValueOnce({
        country: 'US',
        settingsJson: JSON.stringify({ omnichannelAutoReply: { whatsapp: { enabled: false } } }),
      });

      const mediaBody = JSON.stringify({
        object: 'whatsapp_business_account',
        entry: [
          {
            id: 'waba_1',
            changes: [
              {
                field: 'messages',
                value: {
                  metadata: { phone_number_id: 'pn_1' },
                  contacts: [{ wa_id: '15551234567', profile: { name: 'Visitor' } }],
                  messages: [
                    {
                      id: 'wamid_img_1',
                      from: '15551234567',
                      timestamp: '1765600100',
                      type: 'image',
                      image: { id: 'img_1', mime_type: 'image/jpeg' },
                    },
                  ],
                },
              },
            ],
          },
        ],
      });
      const mediaSig =
        'sha256=' + crypto.createHmac('sha256', 'cb_secret_2').update(mediaBody).digest('hex');

      const mediaRes = await postWhatsappCallback(
        new Request('https://bgos.site/api/whatsapp/callback', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-hub-signature-256': mediaSig },
          body: mediaBody,
        }) as any,
      );
      expect(mediaRes.status).toBe(200);
      expect(mockDb.conversation.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            lastMessageBody: '[Customer sent an image on WhatsApp]',
          }),
        }),
      );
    } finally {
      fetchSpy.mockRestore();
      process.env = prevEnv;
    }

    const panelSrc = fs.readFileSync(
      path.join(process.cwd(), 'src/components/whatsapp/whatsapp-agent-panel.tsx'),
      'utf8',
    );
    expect(panelSrc).toContain('Successfully Connected');
    expect(panelSrc).not.toContain('Meta WABA Block');
    expect(panelSrc).not.toContain('Meta Action Needed');
  });

  it('surfaces #131070 Conversation Routing ownership errors clearly and records messaging_handovers webhooks', async () => {
    const prevEnv = { ...process.env };
    process.env.WHATSAPP_APP_SECRET = 'cb_secret_handover';

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
      return new Response(
        JSON.stringify({
          error: {
            code: 131070,
            message: '(#131070) Message failed to send because another app is controlling this thread now',
          },
        }),
        { status: 400 },
      );
    });

    try {
      // 1. Real whatsapp-send surfaces actionable Primary Receiver guidance on #131070
      const realSend = await vi.importActual<typeof import('@/lib/whatsapp-send')>('@/lib/whatsapp-send');
      mockDb.communicationProvider.findFirst.mockResolvedValue({
        id: 'prov_send_131070',
        tenantId: 'ten_1',
        name: 'WA Cloud',
        type: 'whatsapp',
        status: 'active',
        sendingEnabled: true,
        isPlatform: false,
        configJson: JSON.stringify({
          accessToken: 'EAA_131070',
          phoneNumberId: 'pn_131070',
        }),
        credential: null,
      });

      const sendRes = await realSend.sendWhatsAppMessage({
        tenantId: 'ten_1',
        to: '+14155550100',
        message: 'Hello',
      });
      expect(sendRes.success).toBe(false);
      expect(sendRes.error).toContain('#131070');
      expect(sendRes.error).toContain('Primary Receiver');

      // 2. messaging_handovers webhook records handover event
      mockDb.communicationProvider.findMany.mockResolvedValueOnce([
        {
          id: 'prov_1',
          tenantId: 'ten_1',
          status: 'active',
          sendingEnabled: true,
          configJson: JSON.stringify({ phoneNumberId: 'pn_131070' }),
        },
      ]);
      const handoverBody = JSON.stringify({
        object: 'whatsapp_business_account',
        entry: [
          {
            id: 'waba_1',
            changes: [
              {
                field: 'messaging_handovers',
                value: {
                  metadata: { phone_number_id: 'pn_131070' },
                  control_passed: { over: { phone_number: '15551234567' }, metadata: 'handover' },
                },
              },
            ],
          },
        ],
      });
      const handoverSig =
        'sha256=' + crypto.createHmac('sha256', 'cb_secret_handover').update(handoverBody).digest('hex');

      const handoverRes = await postWhatsappCallback(
        new Request('https://bgos.site/api/whatsapp/callback', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-hub-signature-256': handoverSig },
          body: handoverBody,
        }) as any,
      );
      expect(handoverRes.status).toBe(200);
      expect(mockDb.timelineEvent.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            tenantId: 'ten_1',
            eventType: 'whatsapp_handover',
          }),
        }),
      );

      // 3. POST /api/whatsapp/agent-summary reports routingBlocked131070 from failed outbound history
      mockDb.inboxMessage.findFirst.mockResolvedValueOnce({
        metadataJson: JSON.stringify({
          deliveryError: 'Another app owns WhatsApp Conversation Routing (#131070)',
        }),
      });
      const verifyRes = await postAgentSummary(
        new Request('https://bgos.site/api/whatsapp/agent-summary', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'verify_register' }),
        }) as any,
      );
      const verifyJson = await verifyRes.json();
      expect(verifyRes.status).toBe(200);
      expect(verifyJson.routingBlocked131070).toBe(true);
    } finally {
      fetchSpy.mockRestore();
      process.env = prevEnv;
    }
  });

  it('launches WhatsApp Embedded Signup via /api/whatsapp/mobile-launch with flow=embedded fallback from BGOS Mobile', () => {
    const mobileConnectSrc = fs.readFileSync(
      path.join(process.cwd(), 'bgosmobile/src/lib/social-connect.ts'),
      'utf8',
    );
    expect(mobileConnectSrc).toContain('/api/whatsapp/mobile-launch');
    expect(mobileConnectSrc).toContain("flow: options?.whatsappFlow || 'embedded'");
    expect(mobileConnectSrc).toContain('&redirect=1&autoLaunch=1');
  });
});
