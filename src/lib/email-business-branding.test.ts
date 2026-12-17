import { beforeEach, describe, expect, it, vi } from 'vitest';

const {
  mockSendMail,
  mockCreateTransport,
  mockEmailProviderFindFirst,
  mockTenantFindUnique,
  mockBrandProfileFindUnique,
  mockSubscriptionFindFirst,
} = vi.hoisted(() => {
  const sendMail = vi.fn();
  const createTransport = vi.fn(() => ({ sendMail }));
  return {
    mockSendMail: sendMail,
    mockCreateTransport: createTransport,
    mockEmailProviderFindFirst: vi.fn(),
    mockTenantFindUnique: vi.fn(),
    mockBrandProfileFindUnique: vi.fn(),
    mockSubscriptionFindFirst: vi.fn(),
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
      findFirst: vi.fn(async () => null),
    },
    subscription: {
      findFirst: mockSubscriptionFindFirst,
      update: vi.fn(async () => ({})),
    },
    emailProvider: {
      findUnique: vi.fn(async () => null),
      findFirst: mockEmailProviderFindFirst,
      update: vi.fn(async () => ({})),
    },
    credential: {
      findMany: vi.fn(async () => []),
    },
    tenant: {
      findUnique: mockTenantFindUnique,
    },
    brandProfile: {
      findUnique: mockBrandProfileFindUnique,
    },
    brandKit: {
      findUnique: vi.fn(async () => null),
    },
  },
}));

import { resolveTenantEmailFromName, sendEmail } from '@/lib/email-send';
import { wrapEmailHtml } from '@/lib/notification-orchestrator';
import { renderJobAssignmentEmail } from '@/lib/email-templates/job-assignment';
import { renderLiveChatNotificationEmail } from '@/lib/email-templates/live-chat-notification';

describe('tenant business branding in outgoing mailers', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSendMail.mockResolvedValue({ messageId: 'msg_1', response: '250 Ok msg_1' });
    mockSubscriptionFindFirst.mockResolvedValue(null);
    mockBrandProfileFindUnique.mockResolvedValue(null);
    mockEmailProviderFindFirst.mockResolvedValue({
      id: 'prov_platform',
      name: 'Platform Transactional',
      providerType: 'smtp',
      configJson: JSON.stringify({
        smtpHost: 'smtp.example.com',
        smtpPort: '587',
        smtpUser: 'smtp_user',
        smtpPass: 'smtp_pass',
      }),
      fromName: 'Fieseros',
      fromEmail: 'notifications@fieseros.com',
      replyTo: null,
      tenantId: 'platform_tenant',
      isDefaultTransactional: true,
      isPlatform: true,
      usageType: 'transactional',
      status: 'active',
    });
  });

  it('uses tenant business name ("Siftly") as the email From header instead of platform "Fieseros"', async () => {
    mockTenantFindUnique.mockResolvedValue({
      name: 'Siftly',
      settingsJson: '{}',
    });

    const result = await sendEmail({
      to: 'customer@example.com',
      subject: 'New Booking: IT Consulting',
      html: '<p>Booking confirmed</p>',
      usageType: 'transactional',
      tenantId: 'tenant_siftly',
    });

    expect(result.success).toBe(true);
    expect(mockSendMail).toHaveBeenCalledWith(
      expect.objectContaining({
        from: '"Siftly" <notifications@fieseros.com>',
      }),
    );
  });

  it('falls back to BrandProfile.businessName when Tenant.name still holds a generic Fieseros placeholder', async () => {
    mockTenantFindUnique.mockResolvedValue({
      name: 'Fieseros',
      settingsJson: '{}',
    });
    mockBrandProfileFindUnique.mockResolvedValue({
      businessName: 'Siftly',
    });

    const resolved = await resolveTenantEmailFromName('tenant_siftly');
    expect(resolved).toBe('Siftly');
  });

  it('preserves explicit fromName overrides and custom tenant provider fromName', async () => {
    mockTenantFindUnique.mockResolvedValue({
      name: 'Siftly',
      settingsJson: '{}',
    });

    await sendEmail({
      to: 'owner@example.com',
      subject: 'Verify your email',
      html: '<p>Verify</p>',
      fromName: 'BGOS Security',
      usageType: 'transactional',
      tenantId: 'tenant_siftly',
    });

    expect(mockSendMail).toHaveBeenLastCalledWith(
      expect.objectContaining({
        from: '"BGOS Security" <notifications@fieseros.com>',
      }),
    );

    mockEmailProviderFindFirst.mockResolvedValueOnce({
      id: 'prov_custom_siftly',
      name: 'Siftly SMTP',
      providerType: 'smtp',
      configJson: JSON.stringify({
        smtpHost: 'smtp.siftly.io',
        smtpPort: '587',
        smtpUser: 'mailer',
        smtpPass: 'secret',
      }),
      fromName: 'Siftly Support',
      fromEmail: 'hello@siftly.io',
      replyTo: null,
      tenantId: 'tenant_siftly',
      isDefaultTransactional: true,
      isPlatform: false,
      usageType: 'transactional',
      status: 'active',
    });

    await sendEmail({
      to: 'client@example.com',
      subject: 'Custom SMTP Test',
      html: '<p>Hello</p>',
      usageType: 'transactional',
      tenantId: 'tenant_siftly',
    });

    expect(mockSendMail).toHaveBeenLastCalledWith(
      expect.objectContaining({
        from: '"Siftly Support" <hello@siftly.io>',
      }),
    );
  });

  it('renders tenant business name in notification-orchestrator header and hides Fieseros when white-labeled', () => {
    const html = wrapEmailHtml('<p>Job completed</p>', 'Job Update', {
      businessName: 'Siftly',
      hideFieserosBranding: true,
    });

    expect(html).toContain('>Siftly</h1>');
    expect(html).toContain('This is an automated notification from Siftly.');
    expect(html).not.toContain('>Fieseros</h1>');
    expect(html).not.toContain('Powered by');
  });

  it('renders tenant business name as the primary header in job assignment and live-chat notification emails', () => {
    const jobHtml = renderJobAssignmentEmail({
      assigneeName: 'Alex Tech',
      customerName: 'Riya Sharma',
      jobNumber: 'J-101',
      jobTitle: 'Server Setup',
      scheduledAt: '2026-12-18T10:00:00.000Z',
      viewJobUrl: 'https://bgos.site/jobs/J-101',
      tenantName: 'Siftly',
    });
    expect(jobHtml).toContain('>Siftly</div>');
    expect(jobHtml).toContain('Siftly. All rights reserved.');
    expect(jobHtml).not.toContain('>Fieseros</div>');

    const chatResult = renderLiveChatNotificationEmail({
      visitorName: 'Riya',
      visitorEmail: 'riya@example.com',
      visitorPhone: null,
      firstMessage: 'Hi Siftly',
      tenantName: 'Siftly',
      sessionId: 'sess_1',
      dashboardUrl: 'https://bgos.site/inbox',
    });
    expect(chatResult.html).toContain('Siftly · Powered by BGOS');
    expect(chatResult.html).not.toContain('BGOS (Fieseros)');
  });
});
