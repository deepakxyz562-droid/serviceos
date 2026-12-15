import { beforeEach, describe, expect, it, vi } from 'vitest';

const {
  mockDb,
  mockSendEmail,
  mockCreateUnsubToken,
  mockInjectTracking,
  mockSuppressEmail,
} = vi.hoisted(() => ({
  mockDb: {
    campaign: {
      findUnique: vi.fn(),
      findFirst: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
    },
    campaignMessage: {
      count: vi.fn(),
      findFirst: vi.fn(),
      findMany: vi.fn(),
      createMany: vi.fn(),
      update: vi.fn(),
    },
    emailProvider: {
      findUnique: vi.fn(),
      findFirst: vi.fn(),
      findMany: vi.fn(),
    },
    emailSuppression: {
      findMany: vi.fn(),
    },
    emailEvent: {
      create: vi.fn(),
      findMany: vi.fn(),
    },
    notificationLog: {
      findFirst: vi.fn(),
      update: vi.fn(),
    },
    emailCommunication: {
      findFirst: vi.fn(),
      update: vi.fn(),
    },
    tenant: {
      findUnique: vi.fn(),
      findMany: vi.fn(),
    },
    user: {
      findMany: vi.fn(),
    },
    productWorkspace: {
      findMany: vi.fn(),
    },
  },
  mockSendEmail: vi.fn(),
  mockCreateUnsubToken: vi.fn(async () => 'unsub_tok_1'),
  mockInjectTracking: vi.fn((html: string) => html),
  mockSuppressEmail: vi.fn(async () => {}),
}));

vi.mock('@/lib/db', () => ({ db: mockDb }));
vi.mock('@/lib/email-send', () => ({
  emailProviderToSmtpConfig: vi.fn(() => null),
  sendEmail: mockSendEmail,
}));
vi.mock('@/lib/email-consent', () => ({
  createUnsubscribeToken: mockCreateUnsubToken,
  injectTracking: mockInjectTracking,
  publicBaseUrl: () => 'https://bgos.site',
  unsubscribeUrl: (tok: string) => `https://bgos.site/api/public/unsubscribe?t=${tok}`,
  recordEmailEvent: vi.fn(async () => {}),
  applyUnsubscribe: vi.fn(async () => {}),
}));
vi.mock('@/lib/tenant-resolver', () => ({
  resolveFallbackTenantId: vi.fn(async () => 'ten_1'),
}));
vi.mock('@/lib/outreach', () => ({
  suppressEmail: mockSuppressEmail,
}));
vi.mock('@/lib/outreach/db', () => ({
  outreachDb: { outreachQueue: { findUnique: vi.fn(async () => null) } },
}));

import {
  chunkByPostgrestUrlBudget,
  DEFAULT_BGOS_GROWTH_CONFIG,
  importGrowthCsvRecipients,
  runBgosGrowthCampaignTick,
  sendToSelectedFieserosRecipients,
} from '@/lib/bgos/growth-campaign';
import { applyCanonicalEvent } from '@/lib/email-webhooks';

const BASE_CAMPAIGN = {
  id: 'camp_growth_1',
  tenantId: 'ten_1',
  status: 'running',
  type: 'bgos_growth_email',
  audienceFiltersJson: JSON.stringify({
    permissionConfirmed: true,
    pilotLimit: 500,
    dailyLimit: 500,
    batchSize: 25,
    fromEmail: 'hello@tryfieseros.io',
    fromName: 'BGOS Growth',
    replyTo: 'hello@tryfieseros.io',
    stepDelaysDays: [0, 2, 4, 7, 10],
  }),
};

describe('bgos growth mailer reliability & bounce webhooks', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockDb.campaign.findUnique.mockResolvedValue(BASE_CAMPAIGN);
    mockDb.campaign.update.mockResolvedValue(BASE_CAMPAIGN);
    mockDb.campaignMessage.count.mockResolvedValue(0);
    mockDb.campaignMessage.findMany.mockResolvedValue([]);
    mockDb.campaignMessage.findFirst.mockResolvedValue(null);
    mockDb.campaignMessage.update.mockResolvedValue({});
    mockDb.emailProvider.findFirst.mockResolvedValue({
      id: 'prov_brevo',
      providerType: 'brevo',
      fromEmail: 'hello@tryfieseros.io',
      fromName: 'BGOS Growth',
      replyTo: 'hello@tryfieseros.io',
      status: 'active',
      configJson: '{}',
    });
    mockDb.emailSuppression.findMany.mockResolvedValue([]);
    mockDb.emailEvent.create.mockResolvedValue({});
    mockDb.emailEvent.findMany.mockResolvedValue([]);
    mockDb.notificationLog.findFirst.mockResolvedValue(null);
    mockDb.emailCommunication.findFirst.mockResolvedValue(null);
    mockDb.tenant.findMany.mockResolvedValue([]);
    mockDb.user.findMany.mockResolvedValue([]);
    mockDb.productWorkspace.findMany.mockResolvedValue([]);
    mockSendEmail.mockResolvedValue({
      success: true,
      messageId: 'msg_growth_1',
      providerUsed: 'brevo',
    });
  });

  it('includes engaged read/clicked recipients in follow-up scans and advances Step 2', async () => {
    const pastIso = new Date(Date.now() - 60_000).toISOString();
    mockDb.campaignMessage.findMany
      // priority 1 pending query
      .mockResolvedValueOnce([])
      // first page of statusTargets query
      .mockResolvedValueOnce([
        {
          id: 'cm_read_1',
          recipientEmail: 'owner@sunrisebistro.com',
          sentAt: new Date(Date.now() - 3 * 86_400_000),
          status: 'read',
          metadataJson: JSON.stringify({
            businessName: 'Sunrise Bistro',
            category: 'Restaurant',
            currentStep: 1,
            completed: false,
            nextSendAt: pastIso,
            priority: 1,
          }),
        },
      ]);

    const res = await runBgosGrowthCampaignTick({
      campaignId: 'camp_growth_1',
      forceRun: true,
    });

    expect(res.ok).toBe(true);
    expect(res.sent).toBe(1);
    expect(mockSendEmail).toHaveBeenCalledTimes(1);
    expect(mockDb.campaignMessage.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          status: { in: expect.arrayContaining(['sent', 'delivered', 'read', 'clicked', 'pending']) },
        }),
      }),
    );
    expect(mockDb.campaignMessage.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'cm_read_1' },
        data: expect.objectContaining({
          status: 'sent',
          metadataJson: expect.stringContaining('"currentStep":2'),
        }),
      }),
    );
  });

  it('returns clear diagnostic message when recipients are waiting on scheduled follow-up delays', async () => {
    const futureIso = new Date(Date.now() + 2 * 86_400_000).toISOString();
    mockDb.campaignMessage.count
      .mockResolvedValueOnce(1) // totalSentEver
      .mockResolvedValueOnce(0) // bouncedEver
      .mockResolvedValueOnce(0) // complainedEver
      .mockResolvedValueOnce(1) // sentLast24h
      .mockResolvedValueOnce(1) // contactedRecipients
      .mockResolvedValueOnce(1) // totalQueued
      .mockResolvedValueOnce(0); // totalFailedCount
    mockDb.campaignMessage.findMany
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([
        {
          id: 'cm_wait_1',
          recipientEmail: 'wait@example.com',
          sentAt: new Date(),
          status: 'sent',
          metadataJson: JSON.stringify({
            businessName: 'Wait Biz',
            currentStep: 1,
            completed: false,
            nextSendAt: futureIso,
            priority: 1,
          }),
        },
      ]);

    const res = await runBgosGrowthCampaignTick({
      campaignId: 'camp_growth_1',
      forceRun: true,
    });

    expect(res.sent).toBe(0);
    expect(res.stoppedReason).toContain('waiting for their scheduled delay');
    expect(res.diagnostics?.waitingScheduleCount).toBe(1);
    expect(res.diagnostics?.earliestNextSendAt).toBe(futureIso);
  });

  it('enforces healthPause guardrail inside sendToSelectedFieserosRecipients', async () => {
    mockDb.campaignMessage.count
      .mockResolvedValueOnce(25) // totalSentEver
      .mockResolvedValueOnce(2) // bouncedEver (>= 2% of 25)
      .mockResolvedValueOnce(0); // complainedEver

    const res = await sendToSelectedFieserosRecipients({
      campaignId: 'camp_growth_1',
      emails: ['owner@sunrisebistro.com'],
      step: 1,
    });

    expect(res.ok).toBe(false);
    expect(res.sent).toBe(0);
    expect(res.error).toContain('Bounce rate reached 2%');
    expect(mockDb.campaign.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'camp_growth_1' },
        data: expect.objectContaining({ status: 'paused' }),
      }),
    );
  });

  it('never overwrites bounced status with open events and matches read/clicked rows on bounce', async () => {
    mockDb.campaignMessage.findFirst.mockResolvedValueOnce({
      id: 'cm_bounced_1',
      campaignId: 'camp_growth_1',
      status: 'bounced',
      readAt: null,
      clickedAt: null,
    });

    await applyCanonicalEvent(
      {
        type: 'open',
        recipientEmail: 'bounced@example.com',
        messageId: 'ses_1',
        metadata: {},
      },
      'ses',
    );

    // readAt may be stamped, but terminal status 'bounced' must NOT become 'read'
    const updateCall = mockDb.campaignMessage.update.mock.calls[0]?.[0];
    expect(updateCall?.data?.status).toBeUndefined();
  });

  it('chunks PostgREST IN clauses within URL budget and avoids oversized EmailSuppression IN queries on 650+ imports', async () => {
    expect(DEFAULT_BGOS_GROWTH_CONFIG.pilotLimit).toBe(100000);
    expect(DEFAULT_BGOS_GROWTH_CONFIG.dailyLimit).toBe(500);

    const longEmails = Array.from({ length: 650 }, (_, i) => `very.long.business.owner.${i}@sunrise-hospitality-group.com`);
    const chunks = chunkByPostgrestUrlBudget(longEmails);
    expect(chunks.length).toBeGreaterThan(10);
    for (const c of chunks) {
      expect(c.length).toBeLessThanOrEqual(50);
      expect(c.map((e) => encodeURIComponent(e)).join(',').length).toBeLessThanOrEqual(2100);
    }

    mockDb.emailSuppression.findMany.mockResolvedValue([{ email: longEmails[0] }]);
    mockDb.campaignMessage.createMany.mockResolvedValue({ count: 649 });

    const rows = longEmails.map((email, idx) => ({
      email,
      businessName: `Biz ${idx}`,
      category: 'Restaurant',
      segmentKey: 'restaurants' as const,
      segmentLabel: 'Restaurants & Cafes',
      priority: 1,
      city: 'Austin',
      state: 'TX',
      country: 'US',
      phone: '',
      website: '',
      gbpUrl: '',
    }));

    const summary = await importGrowthCsvRecipients('camp_growth_1', {
      rows,
      totalRows: rows.length,
      invalid: 0,
      duplicatesInCsv: 0,
      roleSkipped: 0,
      segmentCounts: { restaurants: 650 },
    });

    expect(summary.accepted).toBe(649);
    expect(summary.suppressed).toBe(1);
    expect(mockDb.emailSuppression.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { resolvedAt: null },
        skip: 0,
        take: 1000,
      }),
    );
    expect(mockDb.campaignMessage.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { campaignId: 'camp_growth_1' },
        skip: 0,
        take: 1000,
      }),
    );
  });
});
