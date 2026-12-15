// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  requirePlan: vi.fn(),
  checkWaCredits: vi.fn(),
  sendWa: vi.fn(),
  recordOutbound: vi.fn(),
  contactFindMany: vi.fn(),
  contactCreate: vi.fn(),
  contactGroupFindMany: vi.fn(),
  contactGroupCreateMany: vi.fn(),
  contactGroupDeleteMany: vi.fn(),
  contactGroupCount: vi.fn(),
  groupFindMany: vi.fn(),
  groupFindFirst: vi.fn(),
  groupUpdate: vi.fn(),
  customerFindMany: vi.fn(),
  leadFindMany: vi.fn(),
  campaignFindMany: vi.fn(),
  campaignCreate: vi.fn(),
  campaignUpdateMany: vi.fn(),
  campaignMessageFindMany: vi.fn(),
  campaignMessageCreate: vi.fn(),
  campaignMessageCount: vi.fn(),
  campaignTemplateFindMany: vi.fn(),
  campaignTemplateFindFirst: vi.fn(),
  tenantFindUnique: vi.fn(),
}));

vi.mock('@/lib/auth', () => ({
  getAuthUser: mocks.auth,
}));

vi.mock('@/lib/bgos-plan-access', () => ({
  requireBgosRepeatCampaignsAccess: mocks.requirePlan,
}));

vi.mock('@/lib/credit-management', () => ({
  checkWhatsAppCredits: mocks.checkWaCredits,
}));

vi.mock('@/lib/whatsapp-send', () => ({
  sendWhatsAppMessage: mocks.sendWa,
}));

vi.mock('@/lib/whatsapp/inbox-sync', () => ({
  recordWhatsAppOutboundInboxMessage: mocks.recordOutbound,
}));

vi.mock('@/lib/db', () => ({
  db: {
    contact: {
      findMany: mocks.contactFindMany,
      create: mocks.contactCreate,
    },
    contactGroup: {
      findMany: mocks.contactGroupFindMany,
      createMany: mocks.contactGroupCreateMany,
      deleteMany: mocks.contactGroupDeleteMany,
      count: mocks.contactGroupCount,
    },
    group: {
      findMany: mocks.groupFindMany,
      findFirst: mocks.groupFindFirst,
      update: mocks.groupUpdate,
    },
    customer: {
      findMany: mocks.customerFindMany,
    },
    lead: {
      findMany: mocks.leadFindMany,
    },
    campaign: {
      findMany: mocks.campaignFindMany,
      create: mocks.campaignCreate,
      updateMany: mocks.campaignUpdateMany,
    },
    campaignMessage: {
      findMany: mocks.campaignMessageFindMany,
      create: mocks.campaignMessageCreate,
      count: mocks.campaignMessageCount,
    },
    campaignTemplate: {
      findMany: mocks.campaignTemplateFindMany,
      findFirst: mocks.campaignTemplateFindFirst,
    },
    tenant: {
      findUnique: mocks.tenantFindUnique,
    },
  },
}));

import { syncPersonToCrmGroups, getGroupsForPerson } from '@/lib/crm-group-sync';
import { GET, POST, PATCH } from '@/app/api/marketing/occasions/send/route';

describe('Enterprise Customer Groups, Sync & WhatsApp Sent-Number Filtering', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.auth.mockResolvedValue({
      id: 'user_1',
      tenantId: 'tenant_1',
      workspaceId: 'ws_1',
      role: 'owner',
    });
    mocks.requirePlan.mockResolvedValue({ ok: true });
    mocks.checkWaCredits.mockResolvedValue({ allowed: true, reason: null });
    mocks.sendWa.mockResolvedValue({ success: true, messageId: 'wamid_123' });
    mocks.recordOutbound.mockResolvedValue(undefined);
    mocks.customerFindMany.mockResolvedValue([]);
    mocks.leadFindMany.mockResolvedValue([]);
    mocks.campaignTemplateFindMany.mockResolvedValue([]);
    mocks.campaignTemplateFindFirst.mockResolvedValue(null);
    mocks.tenantFindUnique.mockResolvedValue({ name: 'Acme Spa', settingsJson: '{}' });
    mocks.contactGroupCreateMany.mockResolvedValue({ count: 1 });
    mocks.contactGroupDeleteMany.mockResolvedValue({ count: 0 });
    mocks.contactGroupCount.mockResolvedValue(2);
    mocks.groupUpdate.mockResolvedValue({});
    mocks.campaignUpdateMany.mockResolvedValue({ count: 1 });
  });

  it('syncs a Lead or Customer to Contact + ContactGroup and updates Group memberCount', async () => {
    mocks.groupFindMany.mockResolvedValue([{ id: 'grp_vip' }]);
    mocks.contactFindMany.mockResolvedValue([]); // no existing Contact yet
    mocks.contactCreate.mockResolvedValue({
      id: 'cnt_1',
      name: 'Rohan Sharma',
      phone: '+919876543210',
      email: 'rohan@example.com',
    });
    mocks.contactGroupFindMany.mockResolvedValue([]); // not yet linked

    const result = await syncPersonToCrmGroups({
      tenantId: 'tenant_1',
      workspaceId: 'ws_1',
      name: 'Rohan Sharma',
      phone: '+919876543210',
      email: 'rohan@example.com',
      source: 'lead',
      groupIds: ['grp_vip'],
      userId: 'user_1',
    });

    expect(result).toEqual({ contactId: 'cnt_1', groupIds: ['grp_vip'] });
    expect(mocks.contactCreate).toHaveBeenCalledTimes(1);
    expect(mocks.contactGroupCreateMany).toHaveBeenCalledWith({
      data: [{ contactId: 'cnt_1', groupId: 'grp_vip', addedById: 'user_1' }],
    });
    expect(mocks.groupUpdate).toHaveBeenCalledWith({
      where: { id: 'grp_vip' },
      data: { memberCount: 2 },
    });
  });

  it('resolves assigned groups for an existing Lead by phone/email', async () => {
    mocks.contactFindMany.mockResolvedValue([
      { id: 'cnt_1', name: 'Rohan', phone: '+919876543210', email: null },
    ]);
    mocks.contactGroupFindMany.mockResolvedValue([{ groupId: 'grp_vip' }]);
    mocks.groupFindMany.mockResolvedValue([
      { id: 'grp_vip', name: 'VIP Club', color: '#10B981', icon: 'folder', memberCount: 2 },
    ]);

    const groups = await getGroupsForPerson('tenant_1', '+919876543210', null);
    expect(groups).toHaveLength(1);
    expect(groups[0].name).toBe('VIP Club');
  });

  it('GET returns group send stats, alreadySent flags, and Sent section history', async () => {
    mocks.contactGroupFindMany.mockResolvedValue([
      { contactId: 'cnt_sent' },
      { contactId: 'cnt_unsent' },
    ]);
    mocks.contactFindMany.mockResolvedValue([
      { id: 'cnt_sent', name: 'Already Sent User', phone: '+919876500001', email: null },
      { id: 'cnt_unsent', name: 'New Unsent User', phone: '+919876500002', email: null },
    ]);
    mocks.groupFindMany.mockResolvedValue([
      { id: 'grp_vip', name: 'VIP Club', color: '#10B981', icon: 'folder', memberCount: 2, type: 'manual' },
    ]);
    mocks.campaignFindMany.mockResolvedValue([
      {
        id: 'camp_1',
        name: 'Diwali Offer',
        audienceType: 'group',
        audienceId: 'grp_vip',
        audienceFiltersJson: '{}',
        status: 'completed',
        totalRecipients: 1,
        sentCount: 1,
        failedCount: 0,
        createdAt: new Date('2026-11-30T10:00:00Z'),
        updatedAt: new Date('2026-11-30T10:00:00Z'),
      },
    ]);
    mocks.campaignMessageFindMany.mockResolvedValue([
      {
        id: 'cmsg_1',
        campaignId: 'camp_1',
        recipientPhone: '+919876500001',
        recipientName: 'Already Sent User',
        status: 'sent',
        sentAt: new Date('2026-11-30T10:00:00Z'),
        error: null,
        metadataJson: JSON.stringify({ audience: 'group:grp_vip', groupName: 'VIP Club' }),
        createdAt: new Date('2026-11-30T10:00:00Z'),
      },
    ]);

    const req = new NextRequest('https://bgos.site/api/marketing/occasions/send?audience=group:grp_vip');
    const res = await GET(req);
    expect(res.status).toBe(200);
    const json = await res.json();

    expect(json.totalInAudience).toBe(2);
    expect(json.alreadySentCount).toBe(1);
    expect(json.unsentCount).toBe(1);
    expect(json.groups[0].lastCampaignTitle).toBe('Diwali Offer');
    expect(json.groups[0].sentCount).toBe(1);
    expect(json.sentMessages).toHaveLength(1);
    expect(json.sentMessages[0].recipientPhone).toBe('+919876500001');

    const sentRec = json.recipients.find((r: { id: string }) => r.id === 'cnt_sent');
    const unsentRec = json.recipients.find((r: { id: string }) => r.id === 'cnt_unsent');
    expect(sentRec.alreadySent).toBe(true);
    expect(unsentRec.alreadySent).toBe(false);
  });

  it('POST with skipAlreadySent=true skips sent numbers and persists CampaignMessage for unsent ones', async () => {
    mocks.groupFindFirst.mockResolvedValue({ id: 'grp_vip', name: 'VIP Club' });
    mocks.contactGroupFindMany.mockResolvedValue([
      { contactId: 'cnt_sent' },
      { contactId: 'cnt_unsent' },
    ]);
    mocks.contactFindMany.mockResolvedValue([
      { id: 'cnt_sent', name: 'Already Sent User', phone: '+919876500001', email: null },
      { id: 'cnt_unsent', name: 'New Unsent User', phone: '+919876500002', email: null },
    ]);
    mocks.campaignFindMany.mockResolvedValue([
      {
        id: 'camp_prev',
        name: 'Diwali Offer',
        audienceType: 'group',
        audienceId: 'grp_vip',
        audienceFiltersJson: '{}',
        status: 'completed',
        totalRecipients: 1,
        sentCount: 1,
        failedCount: 0,
        createdAt: new Date('2026-11-30T10:00:00Z'),
        updatedAt: new Date('2026-11-30T10:00:00Z'),
      },
    ]);
    mocks.campaignMessageFindMany.mockResolvedValue([
      {
        id: 'cmsg_1',
        campaignId: 'camp_prev',
        recipientPhone: '+919876500001',
        recipientName: 'Already Sent User',
        status: 'sent',
        sentAt: new Date('2026-11-30T10:00:00Z'),
        error: null,
        metadataJson: JSON.stringify({ audience: 'group:grp_vip' }),
        createdAt: new Date('2026-11-30T10:00:00Z'),
      },
    ]);
    mocks.campaignCreate.mockResolvedValue({ id: 'camp_new' });
    mocks.campaignMessageCreate.mockResolvedValue({ id: 'cmsg_2' });
    mocks.campaignTemplateFindFirst.mockResolvedValue({
      name: 'vip_offer',
      content: 'Hi {{1}}, VIP update from {{2}}: {{3}}.',
      language: 'en_US',
      templateType: 'text',
      status: 'approved',
      isApproved: true,
    });

    const req = new NextRequest('https://bgos.site/api/marketing/occasions/send', {
      method: 'POST',
      body: JSON.stringify({
        audience: 'group:grp_vip',
        title: 'Weekend VIP Offer',
        message: 'Hi {FirstName}, special VIP discount today!',
        templateName: 'vip_offer',
        sendVia: 'whatsapp_api',
        skipAlreadySent: true,
      }),
    });

    const res = await POST(req);
    expect(res.status).toBe(200);
    const json = await res.json();

    expect(json.skippedAlreadySent).toBe(1);
    expect(json.totalRecipients).toBe(1);
    expect(json.sentCount).toBe(1);
    // Only the unsent contact should receive the WhatsApp message
    expect(mocks.sendWa).toHaveBeenCalledTimes(1);
    expect(mocks.sendWa).toHaveBeenCalledWith(
      expect.objectContaining({ to: '+919876500002' }),
    );
    expect(mocks.campaignMessageCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          campaignId: 'camp_new',
          recipientPhone: '+919876500002',
          status: 'sent',
        }),
      }),
    );
  });

  it('POST strictly blocks whatsapp_api broadcast without an approved template', async () => {
    mocks.groupFindFirst.mockResolvedValue({ id: 'grp_vip', name: 'VIP Club' });
    mocks.contactGroupFindMany.mockResolvedValue([{ contactId: 'cnt_unsent' }]);
    mocks.contactFindMany.mockResolvedValue([
      { id: 'cnt_unsent', name: 'New Unsent User', phone: '+919876500002', email: null },
    ]);

    const missingReq = new NextRequest('https://bgos.site/api/marketing/occasions/send', {
      method: 'POST',
      body: JSON.stringify({
        audience: 'group:grp_vip',
        title: 'Unapproved Broadcast',
        message: 'Hi {FirstName}, special VIP discount today!',
        sendVia: 'whatsapp_api',
      }),
    });
    const missingRes = await POST(missingReq);
    expect(missingRes.status).toBe(400);
    expect(mocks.sendWa).not.toHaveBeenCalled();

    mocks.campaignTemplateFindFirst.mockResolvedValue({
      name: 'pending_offer',
      status: 'pending',
      isApproved: false,
    });
    const pendingReq = new NextRequest('https://bgos.site/api/marketing/occasions/send', {
      method: 'POST',
      body: JSON.stringify({
        audience: 'group:grp_vip',
        title: 'Pending Broadcast',
        message: 'Hi {FirstName}, special VIP discount today!',
        templateName: 'pending_offer',
        sendVia: 'whatsapp_api',
      }),
    });
    const pendingRes = await POST(pendingReq);
    expect(pendingRes.status).toBe(400);
    expect(mocks.sendWa).not.toHaveBeenCalled();
  });

  it('POST interpolates dynamic templateParams placeholders per recipient', async () => {
    mocks.groupFindFirst.mockResolvedValue({ id: 'grp_vip', name: 'VIP Club' });
    mocks.contactGroupFindMany.mockResolvedValue([{ contactId: 'cnt_vip' }]);
    mocks.contactFindMany.mockResolvedValue([
      { id: 'cnt_vip', name: 'Asha Verma', phone: '+919876500009', email: null },
    ]);
    mocks.campaignTemplateFindFirst.mockResolvedValue({
      name: 'promo_special_offer',
      content: 'Hi {{1}}, {{2}} has an offer: {{3}}.',
      language: 'en_US',
      templateType: 'text',
      status: 'approved',
      isApproved: true,
    });
    mocks.campaignCreate.mockResolvedValue({ id: 'camp_vars' });
    mocks.campaignMessageCreate.mockResolvedValue({ id: 'cmsg_vars' });

    const req = new NextRequest('https://bgos.site/api/marketing/occasions/send', {
      method: 'POST',
      body: JSON.stringify({
        audience: 'group:grp_vip',
        title: 'Custom Variables Broadcast',
        message: 'Hi Asha, Acme Spa has an offer: 25% OFF today.',
        templateName: 'promo_special_offer',
        templateParams: ['{FirstName}', '{BusinessName}', '25% OFF today'],
        sendVia: 'whatsapp_api',
      }),
    });
    const res = await POST(req);
    expect(res.status).toBe(200);
    expect(mocks.sendWa).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'template',
        templateName: 'promo_special_offer',
        templateComponents: [
          expect.objectContaining({
            type: 'body',
            parameters: [
              { type: 'text', text: 'Asha' },
              { type: 'text', text: 'Acme Spa' },
              { type: 'text', text: '25% OFF today' },
            ],
          }),
        ],
      }),
    );
  });

  it('PATCH logs 1-tap manual WhatsApp share into Sent history', async () => {
    mocks.campaignCreate.mockResolvedValue({ id: 'camp_manual' });
    mocks.groupFindFirst.mockResolvedValue({ name: 'VIP Club' });
    mocks.campaignMessageCreate.mockResolvedValue({ id: 'cmsg_manual' });
    mocks.campaignMessageCount.mockResolvedValue(1);

    const req = new NextRequest('https://bgos.site/api/marketing/occasions/send', {
      method: 'PATCH',
      body: JSON.stringify({
        recipientPhone: '+919876500009',
        recipientName: 'Asha Verma',
        audience: 'group:grp_vip',
        title: 'Festival Greeting',
        status: 'sent',
      }),
    });

    const res = await PATCH(req);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.success).toBe(true);
    expect(json.campaignId).toBe('camp_manual');
    expect(mocks.campaignMessageCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          campaignId: 'camp_manual',
          recipientPhone: '+919876500009',
          status: 'sent',
        }),
      }),
    );
  });
});
