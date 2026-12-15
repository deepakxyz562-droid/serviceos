import { beforeEach, describe, expect, it, vi } from 'vitest';

const {
  mockFindFirstTenant,
  mockFindUniqueTenant,
  mockFindManyTenant,
  mockUpdateTenant,
  mockFindUniqueWorkspace,
  mockFindUniqueFormAgent,
  mockFindFirstFormAgent,
  mockFindManyUser,
  mockFindManyNotificationLog,
  mockCreateNotificationLog,
  mockSendEmail,
} = vi.hoisted(() => ({
  mockFindFirstTenant: vi.fn(),
  mockFindUniqueTenant: vi.fn(),
  mockFindManyTenant: vi.fn(),
  mockUpdateTenant: vi.fn(),
  mockFindUniqueWorkspace: vi.fn(),
  mockFindUniqueFormAgent: vi.fn(),
  mockFindFirstFormAgent: vi.fn(),
  mockFindManyUser: vi.fn(),
  mockFindManyNotificationLog: vi.fn(),
  mockCreateNotificationLog: vi.fn(),
  mockSendEmail: vi.fn(),
}));

vi.mock('@/lib/db', () => ({
  db: {
    tenant: {
      findFirst: mockFindFirstTenant,
      findUnique: mockFindUniqueTenant,
      findMany: mockFindManyTenant,
      update: mockUpdateTenant,
    },
    workspace: {
      findUnique: mockFindUniqueWorkspace,
    },
    formAgent: {
      findUnique: mockFindUniqueFormAgent,
      findFirst: mockFindFirstFormAgent,
    },
    user: {
      findMany: mockFindManyUser,
    },
    notificationLog: {
      findMany: mockFindManyNotificationLog,
      create: mockCreateNotificationLog,
    },
  },
}));

vi.mock('@/lib/email-send', () => ({
  sendEmail: mockSendEmail,
}));

import { renderLiveChatNotificationEmail } from '@/lib/email-templates/live-chat-notification';
import {
  createConversationActionToken,
  notifyNewConversationByEmail,
  parseConversationAlertPref,
  setConversationEmailAlertsPreference,
  verifyConversationActionToken,
} from './conversation-alert';
import { buildBgosOpenHandoffConfig } from '@/lib/bgos/open-handoff';
import { resolveBgosDeepLink } from '../../../../bgosmobile/src/lib/notification-routing';

describe('BGOS New Conversation Email Alert', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockFindManyNotificationLog.mockResolvedValue([]);
    mockCreateNotificationLog.mockResolvedValue({ id: 'nlog_1' });
    mockFindUniqueTenant.mockResolvedValue({
      id: 'ten_1',
      name: 'Siftly',
      email: 'owner@siftly.in',
      address: '80 Murlichak, Patna',
      settingsJson: JSON.stringify({ bgosEmailPrefs: { marketing: true } }),
    });
    mockFindUniqueWorkspace.mockResolvedValue(null);
    mockFindUniqueFormAgent.mockResolvedValue(null);
    mockFindFirstFormAgent.mockResolvedValue({
      name: 'Felipe',
      roleTitle: 'Customer Support Agent',
      avatarUrl: 'https://cdn.example.com/felipe.png',
      brandColor: '#00665D',
    });
    mockFindManyUser.mockResolvedValue([
      { id: 'usr_1', name: 'Deepak', email: 'deepakchandra076@gmail.com' },
    ]);
    mockSendEmail.mockResolvedValue({
      success: true,
      messageId: 'msg_123',
      providerUsed: 'smtp',
    });
  });

  it('renders Jotform-style New Conversation email card with escapes, bubbles, CTA, store badges, and unsubscribe', () => {
    const rendered = renderLiveChatNotificationEmail({
      visitorName: '<script>alert(1)</script> Visitor',
      visitorEmail: null,
      visitorPhone: '+91 8210883772',
      firstMessage: 'Hi',
      messages: [
        { sender: 'visitor', text: 'Hi' },
        { sender: 'visitor', text: 'What is bgos? & pricing' },
      ],
      tenantName: 'Siftly',
      sessionId: 'conv_wa_1',
      dashboardUrl: 'https://bgos.site/open?view=omnichannel&conversationId=conv_wa_1',
      conversationsUrl: 'https://bgos.site/open?view=omnichannel',
      downloadUrl: 'https://bgos.site/api/public/conversations/transcript?t=tok_dl',
      unsubscribeUrl: 'https://bgos.site/api/public/conversations/email-alerts?t=tok_unsub',
      agentName: 'Felipe',
      agentRole: 'Customer Support Agent',
      agentAvatarUrl: 'https://cdn.example.com/felipe.png',
      channel: 'whatsapp',
    });

    expect(rendered.subject).toBe('Felipe: New Conversation');
    expect(rendered.html).toContain('Felipe');
    expect(rendered.html).toContain('>AI<');

    const withRelativeAvatar = renderLiveChatNotificationEmail({
      visitorName: 'Visitor',
      visitorEmail: null,
      visitorPhone: null,
      firstMessage: 'Hi',
      tenantName: 'Test Biz',
      sessionId: 'sess_2',
      dashboardUrl: 'https://bgos.site/open?view=omnichannel',
      agentName: 'Felipe',
      agentAvatarUrl: '/uploads/avatars/felipe.png',
      appUrl: 'https://bgos.site',
    });
    expect(withRelativeAvatar.html).toContain('https://bgos.site/uploads/avatars/felipe.png');
    expect(rendered.html).toContain('Customer Support Agent · WhatsApp');
    expect(rendered.html).toContain('You have a new conversation');
    expect(rendered.html).toContain('View Full Conversation');
    expect(rendered.html).toContain('Download full transcript (.txt)');
    expect(rendered.html).toContain('Google Play');
    expect(rendered.html).toContain('App Store');
    expect(rendered.html).toContain('24/7 Support');
    expect(rendered.html).toContain('Unsubscribe');
    expect(rendered.html).toContain('&lt;script&gt;alert(1)&lt;/script&gt; Visitor');
    expect(rendered.html).not.toContain('<script>alert(1)</script>');
    expect(rendered.html).toContain('What is bgos? &amp; pricing');
    expect(rendered.text).toContain('Felipe: New Conversation');
    expect(rendered.text).toContain('Download Transcript:');
  });

  it('creates and verifies HMAC-signed conversation action tokens securely', () => {
    const token = createConversationActionToken(
      {
        action: 'transcript',
        channel: 'whatsapp',
        targetId: 'conv_wa_99',
        tenantId: 'ten_1',
        recipientEmail: 'owner@example.com',
      },
      7,
      1_700_000_000_000,
    );

    const valid = verifyConversationActionToken(token, 'transcript', 1_700_000_100_000);
    expect(valid).toMatchObject({
      action: 'transcript',
      channel: 'whatsapp',
      targetId: 'conv_wa_99',
      tenantId: 'ten_1',
      recipientEmail: 'owner@example.com',
    });

    // Reject action mismatch
    expect(verifyConversationActionToken(token, 'unsubscribe', 1_700_000_100_000)).toBeNull();
    // Reject tampered signature
    expect(verifyConversationActionToken(`${token}tampered`, 'transcript', 1_700_000_100_000)).toBeNull();
    // Reject expired
    expect(verifyConversationActionToken(token, 'transcript', 1_800_000_000_000)).toBeNull();
  });

  it('parses and updates conversationAlerts preference while preserving existing settings', async () => {
    expect(parseConversationAlertPref(null)).toBe(true);
    expect(parseConversationAlertPref(JSON.stringify({ bgosEmailPrefs: { marketing: false } }))).toBe(true);
    expect(parseConversationAlertPref(JSON.stringify({ bgosEmailPrefs: { conversationAlerts: false } }))).toBe(false);

    mockFindManyTenant.mockResolvedValue([
      {
        id: 'ten_1',
        settingsJson: JSON.stringify({
          taxCompliance: { gst: '123' },
          bgosEmailPrefs: { productNudges: true, marketing: true },
        }),
      },
    ]);
    mockUpdateTenant.mockResolvedValue({ id: 'ten_1' });

    const res = await setConversationEmailAlertsPreference({
      tenantId: 'ten_1',
      enabled: false,
      source: 'conversation_email_unsubscribe',
    });
    expect(res.updatedCount).toBe(1);
    expect(mockUpdateTenant).toHaveBeenCalledTimes(1);
    const saved = JSON.parse(mockUpdateTenant.mock.calls[0][0].data.settingsJson);
    expect(saved.taxCompliance).toEqual({ gst: '123' });
    expect(saved.bgosEmailPrefs).toMatchObject({
      productNudges: true,
      marketing: true,
      conversationAlerts: false,
      conversationAlertsMutedSource: 'conversation_email_unsubscribe',
    });
  });

  it('sends one email per new conversation with suppression gate, dedupe, and opt-out check', async () => {
    const res = await notifyNewConversationByEmail({
      tenantId: 'ten_1',
      conversationKey: 'conv_wa_101',
      channel: 'whatsapp',
      visitorName: 'Aarav',
      visitorPhone: '+91 9876543210',
      firstMessage: 'Hi, what are your charges?',
    });

    expect(res).toEqual({ sent: true, sentCount: 1 });
    expect(mockSendEmail).toHaveBeenCalledTimes(1);
    expect(mockSendEmail.mock.calls[0][0]).toMatchObject({
      to: 'deepakchandra076@gmail.com',
      subject: 'Felipe: New Conversation',
      usageType: 'transactional',
      skipIfSuppressed: true,
    });
    expect(mockSendEmail.mock.calls[0][0].html).toContain('View Full Conversation');
    expect(mockSendEmail.mock.calls[0][0].html).toContain('/api/public/conversations/transcript?t=');
    expect(mockSendEmail.mock.calls[0][0].html).toContain('/api/public/conversations/email-alerts?t=');

    // Dedupe on repeat call
    mockFindManyNotificationLog.mockResolvedValue([
      {
        recipient: 'deepakchandra076@gmail.com',
        metadataJson: JSON.stringify({
          product: 'bgos',
          emailKey: 'bgos_new_conversation',
          cycleKey: 'whatsapp:conv_wa_101',
        }),
      },
    ]);
    const repeat = await notifyNewConversationByEmail({
      tenantId: 'ten_1',
      conversationKey: 'conv_wa_101',
      channel: 'whatsapp',
      firstMessage: 'Second message',
    });
    expect(repeat).toEqual({
      sent: false,
      sentCount: 0,
      skipped: true,
      reason: 'already_notified',
    });
    expect(mockSendEmail).toHaveBeenCalledTimes(1);
  });

  it('skips when tenant opted out or only synthetic placeholder emails exist', async () => {
    mockFindUniqueTenant.mockResolvedValue({
      id: 'ten_1',
      name: 'Siftly',
      email: 'owner@siftly.in',
      settingsJson: JSON.stringify({ bgosEmailPrefs: { conversationAlerts: false } }),
    });
    const optedOut = await notifyNewConversationByEmail({
      tenantId: 'ten_1',
      conversationKey: 'sess_1',
      channel: 'ai_agent',
      firstMessage: 'Hello',
    });
    expect(optedOut).toMatchObject({ sent: false, skipped: true, reason: 'opted_out_conversation_alerts' });

    mockFindUniqueTenant.mockResolvedValue({
      id: 'ten_1',
      name: 'Siftly',
      email: 'phone_918210883772@bgos.site',
      settingsJson: '{}',
    });
    mockFindManyUser.mockResolvedValue([
      { id: 'u_ph', name: 'Mobile', email: 'phone_918210883772@bgos.site' },
    ]);
    const synthetic = await notifyNewConversationByEmail({
      tenantId: 'ten_1',
      conversationKey: 'sess_2',
      channel: 'mini_site',
      firstMessage: 'Hello',
    });
    expect(synthetic).toMatchObject({ sent: false, skipped: true, reason: 'no_deliverable_recipients' });
    expect(mockSendEmail).not.toHaveBeenCalled();
  });

  it('preserves conversationId and sessionId through Web and Mobile /open deep links', () => {
    const handoff = buildBgosOpenHandoffConfig({
      view: 'omnichannel',
      conversationId: 'conv_wa_77',
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)',
    });
    expect(handoff.appSchemeUrl).toBe('bgos://open?view=omnichannel&conversationId=conv_wa_77');
    expect(handoff.webFallbackUrl).toBe('/app?product=bgos&view=omnichannel&conversationId=conv_wa_77');
    expect(resolveBgosDeepLink('https://bgos.site/open?view=omnichannel&conversationId=conv_wa_77')).toBe(
      '/inbox?conversationId=conv_wa_77',
    );
    expect(resolveBgosDeepLink('bgos://open?view=liveChat&sessionId=sess_88')).toBe(
      '/inbox?sessionId=sess_88',
    );
  });
});
