import { createHmac } from 'crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const {
  mockSendMail,
  mockCreateTransport,
  mockSuppressEmail,
  mockApplyOutreachSesEvent,
  mockVerifySns,
} = vi.hoisted(() => {
  const sendMail = vi.fn();
  const createTransport = vi.fn(() => ({ sendMail }));
  const suppressEmail = vi.fn(async () => {});
  const applyOutreachSesEvent = vi.fn();
  const verifySns = vi.fn(async () => true);
  return {
    mockSendMail: sendMail,
    mockCreateTransport: createTransport,
    mockSuppressEmail: suppressEmail,
    mockApplyOutreachSesEvent: applyOutreachSesEvent,
    mockVerifySns: verifySns,
  };
});

vi.mock('nodemailer', () => ({
  default: {
    createTransport: mockCreateTransport,
  },
}));

vi.mock('@/lib/db', () => ({
  db: {
    emailSuppression: {
      findFirst: vi.fn(),
    },
    emailEvent: {
      create: vi.fn(),
      findMany: vi.fn(),
    },
    notificationLog: {
      findFirst: vi.fn(),
      findMany: vi.fn(),
      update: vi.fn(),
      create: vi.fn(),
    },
    campaignMessage: {
      findFirst: vi.fn(),
      update: vi.fn(),
    },
    campaign: {
      findUnique: vi.fn(),
      update: vi.fn(),
    },
    emailCommunication: {
      findFirst: vi.fn(),
      update: vi.fn(),
    },
    emailProvider: {
      findUnique: vi.fn(),
      findFirst: vi.fn(),
      update: vi.fn(),
    },
    credential: {
      findMany: vi.fn(),
    },
    subscription: {
      findFirst: vi.fn(),
      update: vi.fn(),
    },
    tenant: {
      findUnique: vi.fn(),
      findMany: vi.fn(),
      update: vi.fn(),
    },
    contact: {
      updateMany: vi.fn(),
    },
    customer: {
      updateMany: vi.fn(),
    },
    user: {
      findMany: vi.fn(),
    },
    marketingConsentEvent: {
      create: vi.fn(),
    },
    emailUnsubscribeToken: {
      create: vi.fn(),
    },
    workspace: {
      findUnique: vi.fn(),
      findMany: vi.fn(),
    },
    productWorkspace: {
      findUnique: vi.fn(),
      findMany: vi.fn(),
    },
  },
}));

vi.mock('@/lib/outreach', () => ({
  suppressEmail: mockSuppressEmail,
}));

vi.mock('@/lib/outreach/db', () => ({
  outreachDb: {
    outreachQueue: {
      findUnique: vi.fn(async () => null),
    },
  },
}));

vi.mock('@/lib/outreach/events', () => ({
  applyOutreachSesEvent: mockApplyOutreachSesEvent,
}));

vi.mock('@/lib/outreach/sns', async () => {
  const actual = await vi.importActual<typeof import('@/lib/outreach/sns')>('@/lib/outreach/sns');
  return {
    ...actual,
    verifySns: mockVerifySns,
  };
});

import { NextRequest } from 'next/server';
import { db } from '@/lib/db';
import {
  applyCanonicalEvent,
  classifyBounceKind,
  normalizeEspEvents,
  SOFT_BOUNCE_SUPPRESSION_THRESHOLD,
  verifyEspSignature,
} from '@/lib/email-webhooks';
import { isPermanentSmtpBounceError, sendEmail } from '@/lib/email-send';
import { sendBgosDailyActionChecklistEmail } from '@/lib/emails/bgos/sender';
import { POST as postOutreachSesWebhook } from '@/app/api/webhooks/outreach/ses/route';

describe('Email bounce auto-suppression for daily reports & digests', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(db.emailSuppression.findFirst).mockResolvedValue(null);
    vi.mocked(db.emailEvent.create).mockResolvedValue({ id: 'evt-1' } as any);
    vi.mocked(db.emailEvent.findMany).mockResolvedValue([]);
    vi.mocked(db.notificationLog.findFirst).mockResolvedValue(null);
    vi.mocked(db.notificationLog.findMany).mockResolvedValue([]);
    vi.mocked(db.notificationLog.update).mockResolvedValue({ id: 'nl-1' } as any);
    vi.mocked(db.notificationLog.create).mockResolvedValue({ id: 'nl-new' } as any);
    vi.mocked(db.campaignMessage.findFirst).mockResolvedValue(null);
    vi.mocked(db.emailCommunication.findFirst).mockResolvedValue(null);
    vi.mocked(db.emailProvider.findFirst).mockResolvedValue(null);
    vi.mocked(db.emailProvider.findUnique).mockResolvedValue(null);
    vi.mocked(db.credential.findMany).mockResolvedValue([]);
    vi.mocked(db.tenant.findUnique).mockResolvedValue({ settingsJson: null } as any);
    vi.mocked(db.tenant.findMany).mockResolvedValue([]);
    vi.mocked(db.user.findMany).mockResolvedValue([]);
    mockVerifySns.mockResolvedValue(true);
    mockApplyOutreachSesEvent.mockResolvedValue({ skipped: true });
  });

  it('normalizes AWS SES SNS Notification and Resend nested bounce payloads with hard vs soft kind', () => {
    const sesRaw = {
      Type: 'Notification',
      Message: JSON.stringify({
        notificationType: 'Bounce',
        mail: { messageId: 'ses-msg-123', destination: ['dead-owner@biz.example'] },
        bounce: {
          bounceType: 'Permanent',
          bounceSubType: 'General',
          bouncedRecipients: [
            {
              emailAddress: 'dead-owner@biz.example',
              status: '5.1.1',
              diagnosticCode: 'smtp; 550 5.1.1 user unknown',
            },
          ],
        },
      }),
    };
    const sesEvents = normalizeEspEvents('ses', sesRaw);
    expect(sesEvents).toHaveLength(1);
    expect(sesEvents[0]).toMatchObject({
      type: 'bounce',
      recipientEmail: 'dead-owner@biz.example',
      bounceKind: 'hard',
      messageId: 'ses-msg-123',
    });

    const resendRaw = {
      type: 'email.bounced',
      created_at: '2026-12-13T10:00:00.000Z',
      data: {
        email_id: 're_abc123',
        to: ['Transient@Biz.Example'],
        bounce: {
          type: 'Transient',
          message: '4.2.2 Mailbox full, try again later',
        },
      },
    };
    const resendEvents = normalizeEspEvents('resend', resendRaw);
    expect(resendEvents).toHaveLength(1);
    expect(resendEvents[0]).toMatchObject({
      type: 'bounce',
      recipientEmail: 'transient@biz.example',
      bounceKind: 'soft',
      messageId: 're_abc123',
    });

    expect(classifyBounceKind(null, '452 4.2.2 Over quota')).toBe('soft');
    expect(classifyBounceKind(null, '550 5.1.1 Does not exist')).toBe('hard');
  });

  it('verifies Resend Svix whsec_ signatures', () => {
    const rawSecret = Buffer.from('test-resend-signing-secret').toString('base64');
    process.env.RESEND_WEBHOOK_SECRET = `whsec_${rawSecret}`;
    const body = JSON.stringify({ type: 'email.bounced', data: { to: ['a@b.com'] } });
    const svixId = 'msg_1';
    const svixTs = '1765600000';
    const sig = createHmac('sha256', Buffer.from(rawSecret, 'base64'))
      .update(`${svixId}.${svixTs}.${body}`)
      .digest('base64');

    const okHeaders = new Headers({
      'svix-id': svixId,
      'svix-timestamp': svixTs,
      'svix-signature': `v1,${sig}`,
    });
    expect(verifyEspSignature('resend', body, okHeaders)).toBe(true);

    const badHeaders = new Headers({
      'svix-id': svixId,
      'svix-timestamp': svixTs,
      'svix-signature': 'v1,invalid',
    });
    expect(verifyEspSignature('resend', body, badHeaders)).toBe(false);
    delete process.env.RESEND_WEBHOOK_SECRET;
  });

  it('suppresses immediately on 1st hard bounce of a BGOS daily checklist NotificationLog without EmailCommunication', async () => {
    vi.mocked(db.notificationLog.findFirst).mockResolvedValueOnce({
      id: 'nl-daily-1',
      tenantId: 'tenant-1',
      metadataJson: JSON.stringify({ product: 'bgos', emailKey: 'bgos_daily_action_checklist' }),
    } as any);

    await applyCanonicalEvent(
      {
        type: 'bounce',
        bounceKind: 'hard',
        recipientEmail: 'dead@daily.example',
        messageId: 'ses-daily-123',
        reason: '550 5.1.1 User unknown',
      },
      'ses',
    );

    expect(db.notificationLog.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'nl-daily-1' },
        data: expect.objectContaining({ status: 'bounced' }),
      }),
    );
    expect(mockSuppressEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        email: 'dead@daily.example',
        tenantId: 'tenant-1',
        reason: 'hard_bounce',
        source: 'ses_webhook',
      }),
    );
  });

  it('suppresses soft bounces only after 3 consecutive bounces without a delivery reset', async () => {
    // 1st soft bounce -> do not suppress yet
    vi.mocked(db.emailEvent.findMany).mockResolvedValueOnce([
      { type: 'bounce', metadataJson: JSON.stringify({ bounceKind: 'soft' }) },
    ] as any);
    await applyCanonicalEvent(
      { type: 'bounce', bounceKind: 'soft', recipientEmail: 'full@inbox.example', reason: 'Mailbox full' },
      'ses',
    );
    expect(mockSuppressEmail).not.toHaveBeenCalled();

    // 2 soft bounces interrupted by an earlier delivered event -> still < 3 consecutive
    vi.mocked(db.emailEvent.findMany).mockResolvedValueOnce([
      { type: 'bounce', metadataJson: JSON.stringify({ bounceKind: 'soft' }) },
      { type: 'bounce', metadataJson: JSON.stringify({ bounceKind: 'soft' }) },
      { type: 'delivered', metadataJson: '{}' },
      { type: 'bounce', metadataJson: JSON.stringify({ bounceKind: 'soft' }) },
    ] as any);
    await applyCanonicalEvent(
      { type: 'bounce', bounceKind: 'soft', recipientEmail: 'full@inbox.example', reason: 'Mailbox full' },
      'ses',
    );
    expect(mockSuppressEmail).not.toHaveBeenCalled();

    // 3rd consecutive soft bounce -> suppress automatically
    vi.mocked(db.emailEvent.findMany).mockResolvedValueOnce([
      { type: 'bounce', metadataJson: JSON.stringify({ bounceKind: 'soft' }) },
      { type: 'bounce', metadataJson: JSON.stringify({ bounceKind: 'soft' }) },
      { type: 'bounce', metadataJson: JSON.stringify({ bounceKind: 'soft' }) },
    ] as any);
    await applyCanonicalEvent(
      { type: 'bounce', bounceKind: 'soft', recipientEmail: 'full@inbox.example', reason: 'Mailbox full' },
      'ses',
    );
    expect(SOFT_BOUNCE_SUPPRESSION_THRESHOLD).toBe(3);
    expect(mockSuppressEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        email: 'full@inbox.example',
        reason: 'soft_bounce',
      }),
    );
  });

  it('routes non-outreach SES SNS bounces received on /api/webhooks/outreach/ses into global suppression', async () => {
    const snsBody = JSON.stringify({
      Type: 'Notification',
      TopicArn: 'arn:aws:sns:ap-south-1:123456789012:ses-events',
      Message: JSON.stringify({
        notificationType: 'Bounce',
        mail: { messageId: 'ses-daily-99', destination: ['daily-bounce@example.com'] },
        bounce: {
          bounceType: 'Permanent',
          bouncedRecipients: [{ emailAddress: 'daily-bounce@example.com', status: '5.1.1' }],
        },
      }),
    });

    const req = new NextRequest('https://bgos.site/api/webhooks/outreach/ses', {
      method: 'POST',
      body: snsBody,
    });
    const res = await postOutreachSesWebhook(req);
    const json = await res.json();

    expect(res.status).toBe(200);
    expect(json).toEqual({ applied: 1, fallback: 'email_webhooks' });
    expect(mockSuppressEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        email: 'daily-bounce@example.com',
        reason: 'hard_bounce',
        source: 'ses_webhook',
      }),
    );
  });

  it('auto-suppresses permanent SMTP 550 bounces in sendEmail() and ignores 535 auth failures', async () => {
    expect(isPermanentSmtpBounceError(new Error('550 5.1.1 User unknown'))).toBe(true);
    expect(isPermanentSmtpBounceError(new Error('535 Authentication required'))).toBe(false);

    vi.mocked(db.emailProvider.findFirst).mockResolvedValue({
      id: 'prov-ses',
      name: 'AWS SES',
      providerType: 'ses',
      isPlatform: true,
      isDefaultTransactional: true,
      status: 'active',
      fromName: 'BGOS',
      fromEmail: 'noreply@bgos.site',
      replyTo: null,
      configJson: JSON.stringify({
        smtpHost: 'email-smtp.ap-south-1.amazonaws.com',
        smtpPort: '587',
        smtpUser: 'user',
        smtpPass: 'pass',
      }),
    } as any);

    mockSendMail.mockRejectedValueOnce(new Error('550 5.1.1 <dead@biz.com>: Recipient address rejected'));
    const failRes = await sendEmail({
      to: 'dead@biz.com',
      subject: 'Daily Digest',
      html: '<p>Digest</p>',
      usageType: 'transactional',
      tenantId: 'tenant-1',
      skipTenantQuota: true,
    });

    expect(failRes.success).toBe(false);
    expect(mockSuppressEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        email: 'dead@biz.com',
        tenantId: 'tenant-1',
        reason: 'hard_bounce',
        source: 'smtp_bounce',
      }),
    );

    // Subsequent send with skipIfSuppressed=true stops before touching SMTP
    vi.mocked(db.emailSuppression.findFirst).mockResolvedValueOnce({
      id: 'sup-1',
      reason: 'hard_bounce',
    } as any);
    const blockedRes = await sendEmail({
      to: 'dead@biz.com',
      subject: 'Daily Digest',
      html: '<p>Digest</p>',
      usageType: 'transactional',
      skipIfSuppressed: true,
    });
    expect(blockedRes.success).toBe(false);
    expect(blockedRes.error).toContain('EMAIL_SUPPRESSED');
    expect(mockSendMail).toHaveBeenCalledTimes(1);
  });

  it('skips sendBgosDailyActionChecklistEmail when email is suppressed or unsubscribed', async () => {
    vi.mocked(db.emailSuppression.findFirst).mockResolvedValueOnce({ id: 'sup-daily' } as any);
    const supOutcome = await sendBgosDailyActionChecklistEmail({
      to: 'bounced-owner@biz.com',
      businessName: 'Sunrise Bistro',
      tenantId: 't-1',
    });
    expect(supOutcome).toEqual({ sent: false, skipped: true, reason: 'email_suppressed' });
    expect(mockSendMail).not.toHaveBeenCalled();

    vi.mocked(db.emailSuppression.findFirst).mockResolvedValueOnce(null);
    vi.mocked(db.tenant.findUnique).mockResolvedValueOnce({
      settingsJson: JSON.stringify({ bgosEmailPrefs: { productNudges: false } }),
    } as any);
    const optOutOutcome = await sendBgosDailyActionChecklistEmail({
      to: 'owner@biz.com',
      businessName: 'Sunrise Bistro',
      tenantId: 't-1',
    });
    expect(optOutOutcome).toEqual({ sent: false, skipped: true, reason: 'unsubscribed' });
    expect(mockSendMail).not.toHaveBeenCalled();
  });
});
