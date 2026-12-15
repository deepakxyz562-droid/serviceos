import { beforeEach, describe, expect, it, vi } from 'vitest';

const {
  mockSendEmail,
  mockNotificationLogCreate,
  mockTenantFindUnique,
  mockUserFindFirst,
  mockUserFindUnique,
  mockCustomerFindUnique,
  mockWorkspaceFindUnique,
  mockWorkspaceFindFirst,
} = vi.hoisted(() => ({
  mockSendEmail: vi.fn(),
  mockNotificationLogCreate: vi.fn(),
  mockTenantFindUnique: vi.fn(),
  mockUserFindFirst: vi.fn(),
  mockUserFindUnique: vi.fn(),
  mockCustomerFindUnique: vi.fn(),
  mockWorkspaceFindUnique: vi.fn(),
  mockWorkspaceFindFirst: vi.fn(),
}));

vi.mock('@/lib/db', () => ({
  db: {
    tenant: { findUnique: mockTenantFindUnique },
    user: { findFirst: mockUserFindFirst, findUnique: mockUserFindUnique },
    customer: { findUnique: mockCustomerFindUnique },
    workspace: { findUnique: mockWorkspaceFindUnique, findFirst: mockWorkspaceFindFirst },
    notificationLog: { create: mockNotificationLogCreate },
  },
}));

vi.mock('@/lib/tenant-resolver', () => ({
  resolveFallbackTenantId: vi.fn(),
}));

vi.mock('@/lib/whatsapp-send', () => ({
  sendWhatsAppMessage: vi.fn(),
}));

vi.mock('@/lib/email-send', () => ({
  sendEmail: mockSendEmail,
}));

vi.mock('@/lib/sms-send', () => ({
  sendSmsMessage: vi.fn(),
}));

vi.mock('@/lib/web-push-send', () => ({
  sendWebPushToUser: vi.fn(),
}));

vi.mock('@/lib/notifications', () => ({
  createNotification: vi.fn(),
}));

vi.mock('@/lib/lifecycle-push-dispatcher', () => ({
  hasRecentPush: vi.fn().mockResolvedValue(false),
  markPushSent: vi.fn().mockResolvedValue(undefined),
}));

import { appendOwnerContactContext, notifyOwner } from '@/lib/owner-notifications';

describe('owner notification email contact attribution', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockTenantFindUnique.mockResolvedValue({
      id: 'tenant_1',
      name: 'Acme Plumbing',
      slug: 'acme-tenant',
      publicSlug: 'acme-plumbing',
      phone: '+91 98765 00001',
      email: 'support@fieseros.com',
      whatsappPhone: null,
    });
    mockUserFindFirst.mockResolvedValue({ id: 'owner_1' });
    mockUserFindUnique.mockResolvedValue({
      name: 'Rahul Sharma',
      email: 'rahul@acme.in',
      phone: '+91 98111 22233',
    });
    mockCustomerFindUnique.mockResolvedValue({
      name: 'Alex Rivera',
      email: 'alex.rivera@example.com',
      phone: '+1 555 234 5678',
    });
    mockWorkspaceFindUnique.mockResolvedValue({
      name: 'Acme Studio',
      slug: 'acme-plumbing',
    });
    mockWorkspaceFindFirst.mockResolvedValue({
      name: 'Acme Studio',
      slug: 'acme-plumbing',
    });
    mockSendEmail.mockResolvedValue({
      success: true,
      messageId: 'msg_1',
      simulated: false,
      providerUsed: 'ses',
    });
    mockNotificationLogCreate.mockResolvedValue({});
  });

  it('includes customer, acting user, subscriber account, workspace URL, and replyTo on notifyOwner emails', async () => {
    const res = await notifyOwner('tenant_1', {
      eventType: 'booking.created',
      eventLabel: 'New Booking',
      emailSubject: 'New Booking: Pipe Repair',
      emailHtml: '<p>Booking created</p>',
      emailText: 'Booking created',
      smsMessage: false,
      customerId: 'cust_1',
      actorUserId: 'user_1',
      workspaceId: 'ws_1',
      sourceLabel: 'manual',
    });

    expect(res.email.sent).toBe(true);
    expect(mockSendEmail).toHaveBeenCalledTimes(1);
    const call = mockSendEmail.mock.calls[0][0];
    expect(call.to).toBe('support@fieseros.com');
    expect(call.replyTo).toBe('alex.rivera@example.com');
    expect(call.html).toContain('alex.rivera@example.com');
    expect(call.html).toContain('+1 555 234 5678');
    expect(call.html).toContain('rahul@acme.in');
    expect(call.html).toContain('+91 98111 22233');
    expect(call.html).toContain('https://bgos.site/acme-plumbing');
    expect(call.html).toContain('Business / Workspace');
    expect(call.html).toContain('Originating Page');
    expect(call.text).toContain('Customer Email: alex.rivera@example.com');
    expect(call.text).toContain('Customer Phone: +1 555 234 5678');
    expect(call.text).toContain('Created By User: Rahul Sharma | rahul@acme.in | +91 98111 22233');
    expect(call.text).toContain('Business / Workspace: Acme Studio | slug: acme-plumbing | https://bgos.site/acme-plumbing');
    expect(call.text).toContain('Originating Page: https://bgos.site/acme-plumbing');
  });

  it('always displays Customer Email and Phone rows even when neither is provided', async () => {
    const out = await appendOwnerContactContext('<p>Hello</p>', 'Hello', {
      tenantId: 'tenant_1',
      tenantName: 'FieserOS',
      ownerEmail: 'support@fieseros.com',
      ownerPhone: '+91 61279 67087',
      contactName: 'Alex Rivera',
      contactEmail: null,
      contactPhone: null,
      sourceLabel: 'manual',
    });

    expect(out.html).toContain('Customer Email');
    expect(out.html).toContain('Not provided');
    expect(out.html).toContain('Customer Phone');
    expect(out.html).toContain('+91 61279 67087');
    expect(out.text).toContain('Customer Email: Not provided');
    expect(out.text).toContain('Customer Phone: Not provided');
  });
});
