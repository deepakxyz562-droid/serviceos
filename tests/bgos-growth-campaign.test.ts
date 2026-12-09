import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  campaignFindUnique: vi.fn(),
  campaignFindFirst: vi.fn(),
  campaignCreate: vi.fn(),
  campaignUpdate: vi.fn(),
  campaignMessageCount: vi.fn(),
  campaignMessageFindMany: vi.fn(),
  campaignMessageCreateMany: vi.fn(),
  campaignMessageUpdate: vi.fn(),
  emailSuppressionFindMany: vi.fn(),
  emailSuppressionCount: vi.fn(),
  emailProviderFindUnique: vi.fn(),
  emailProviderFindFirst: vi.fn(),
  emailProviderFindMany: vi.fn(),
  tenantFindMany: vi.fn(),
  tenantFindFirst: vi.fn(),
  tenantCount: vi.fn(),
  userFindMany: vi.fn(),
  productWorkspaceFindMany: vi.fn(),
  createUnsubscribeToken: vi.fn(),
  sendEmail: vi.fn(),
  sesSend: vi.fn(),
}));

vi.mock('@aws-sdk/client-sesv2', () => {
  class MockSESv2Client {
    send = mocks.sesSend;
    destroy = vi.fn();
  }
  class MockSendEmailCommand {
    input: unknown;
    constructor(input: unknown) {
      this.input = input;
    }
  }
  return {
    SESv2Client: MockSESv2Client,
    SendEmailCommand: MockSendEmailCommand,
    GetEmailIdentityCommand: vi.fn(),
    CreateEmailIdentityCommand: vi.fn(),
    PutEmailIdentityMailFromAttributesCommand: vi.fn(),
    GetAccountCommand: vi.fn(),
  };
});

vi.mock('@/lib/db', () => ({
  db: {
    campaign: {
      findUnique: mocks.campaignFindUnique,
      findFirst: mocks.campaignFindFirst,
      create: mocks.campaignCreate,
      update: mocks.campaignUpdate,
    },
    campaignMessage: {
      count: mocks.campaignMessageCount,
      findMany: mocks.campaignMessageFindMany,
      createMany: mocks.campaignMessageCreateMany,
      update: mocks.campaignMessageUpdate,
    },
    emailSuppression: {
      findMany: mocks.emailSuppressionFindMany,
      count: mocks.emailSuppressionCount,
    },
    emailProvider: {
      findUnique: mocks.emailProviderFindUnique,
      findFirst: mocks.emailProviderFindFirst,
      findMany: mocks.emailProviderFindMany,
    },
    tenant: {
      findMany: mocks.tenantFindMany,
      findFirst: mocks.tenantFindFirst,
      count: mocks.tenantCount,
    },
    user: {
      findMany: mocks.userFindMany,
    },
    productWorkspace: {
      findMany: mocks.productWorkspaceFindMany,
    },
  },
}));

vi.mock('@/lib/email-consent', async () => {
  const actual = await vi.importActual<typeof import('@/lib/email-consent')>('@/lib/email-consent');
  return {
    ...actual,
    createUnsubscribeToken: mocks.createUnsubscribeToken,
  };
});

vi.mock('@/lib/email-send', () => ({
  emailProviderToSmtpConfig: vi.fn().mockReturnValue(null),
  sendEmail: mocks.sendEmail,
}));

vi.mock('@/lib/tenant-resolver', () => ({
  resolveFallbackTenantId: vi.fn().mockResolvedValue('ten_platform'),
}));

import {
  DEFAULT_BGOS_GROWTH_CONFIG,
  listFieserosMarketplaceAudience,
  parseBgosGrowthCsvText,
  runBgosGrowthCampaignTick,
  sendToSelectedFieserosRecipients,
} from '@/lib/bgos/growth-campaign';
import {
  BGOS_GROWTH_SEQUENCE_STEPS,
  classifyBusinessCategory,
  renderBgosGrowthSequenceEmail,
} from '@/lib/emails/bgos/growth-sequence';
import { buildSesDnsRecords } from '@/lib/outreach/ses-domain';

describe('BGOS International Growth Emailer & SES Domain', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.createUnsubscribeToken.mockResolvedValue('tok_unsub_123');
    mocks.emailSuppressionFindMany.mockResolvedValue([]);
    mocks.emailSuppressionCount.mockResolvedValue(0);
    mocks.tenantFindMany.mockResolvedValue([]);
    mocks.tenantFindFirst.mockResolvedValue({ id: 'ten_platform' });
    mocks.tenantCount.mockResolvedValue(0);
    mocks.userFindMany.mockResolvedValue([]);
    mocks.productWorkspaceFindMany.mockResolvedValue([]);
    mocks.campaignMessageCreateMany.mockResolvedValue({ count: 0 });
    mocks.campaignMessageUpdate.mockResolvedValue({});
    mocks.campaignUpdate.mockResolvedValue({});
    mocks.sesSend.mockResolvedValue({ MessageId: 'ses_msg_abc123' });
    mocks.emailProviderFindFirst.mockResolvedValue({
      id: 'prov_ses_1',
      name: 'tryfieseros.io SES',
      providerType: 'ses',
      status: 'active',
      fromEmail: 'hello@tryfieseros.io',
      fromName: 'BGOS Growth Team',
      replyTo: 'hello@tryfieseros.io',
      configJson: JSON.stringify({
        region: 'us-east-1',
        accessKeyId: 'AKIATEST',
        secretAccessKey: 'SECRETTEST',
      }),
    });
  });

  it('builds complete DKIM, Custom MAIL FROM, SPF, and DMARC DNS records for tryfieseros.io', () => {
    const records = buildSesDnsRecords(
      'tryfieseros.io',
      'us-east-1',
      ['tok1', 'tok2', 'tok3'],
      'mail.tryfieseros.io',
    );
    expect(records).toHaveLength(7);
    expect(records.filter((r) => r.type === 'CNAME').map((r) => r.name)).toEqual([
      'tok1._domainkey.tryfieseros.io',
      'tok2._domainkey.tryfieseros.io',
      'tok3._domainkey.tryfieseros.io',
    ]);
    expect(records.find((r) => r.type === 'MX')?.value).toBe('feedback-smtp.us-east-1.amazonses.com');
    expect(records.some((r) => r.name === '_dmarc.tryfieseros.io' && r.value.includes('v=DMARC1'))).toBe(true);
  });

  it('parses business CSV rows, deduplicates emails, skips role/invalid addresses, and classifies 10 segments', () => {
    const csv = [
      'business_name,email,category,city,country,phone',
      '"Sunrise Bistro, LLC",owner@sunrisebistro.com,Restaurant,Austin,US,+15125550101',
      'Glow Hair Lounge,hello@glowlounge.com,Hair Salon,London,UK,+442079460999',
      'Duplicate Bistro,OWNER@sunrisebistro.com,Cafe,Austin,US,',
      'NoReply Bot,noreply@spamtrap.com,Clinic,Toronto,CA,',
      'Broken Row,not-an-email,Plumber,Sydney,AU,',
      'Apex Auto Care,service@apexauto.com,Auto Repair,Chicago,US,',
    ].join('\n');

    const parsed = parseBgosGrowthCsvText(csv);
    expect(parsed.totalRows).toBe(6);
    expect(parsed.rows).toHaveLength(3);
    expect(parsed.duplicatesInCsv).toBe(1);
    expect(parsed.roleSkipped).toBe(1);
    expect(parsed.invalid).toBe(1);
    expect(parsed.rows[0].segmentKey).toBe('restaurants');
    expect(parsed.rows[0].priority).toBe(1);
    expect(parsed.rows[1].segmentKey).toBe('salons');
    expect(parsed.rows[2].segmentKey).toBe('automotive');
    expect(parsed.rows[2].priority).toBe(2);
  });

  it('classifies all local business verticals accurately', () => {
    expect(classifyBusinessCategory('Dental Clinic', 'Smile Care').key).toBe('clinics');
    expect(classifyBusinessCategory('Boutique Hotel', 'Bayview Inn').key).toBe('hotels');
    expect(classifyBusinessCategory('Plumbing & HVAC', 'QuickFix').key).toBe('home_services');
    expect(classifyBusinessCategory('Real Estate Agency', 'Prime Homes').key).toBe('real_estate');
    expect(classifyBusinessCategory('IELTS Coaching Institute', 'Bright Prep').key).toBe('coaching');
    expect(classifyBusinessCategory('Grocery Store', 'Fresh Mart').key).toBe('retail');
    expect(classifyBusinessCategory('', 'Acme Corp').key).toBe('general');
  });

  it('renders all 5 acquisition emails with international $16/mo (Reg. $19/mo) conversion pricing and unsubscribe link', () => {
    expect(BGOS_GROWTH_SEQUENCE_STEPS).toHaveLength(5);
    for (const s of BGOS_GROWTH_SEQUENCE_STEPS) {
      const rendered = renderBgosGrowthSequenceEmail({
        step: s.step,
        businessName: 'Sunrise Bistro',
        city: 'Austin',
        category: 'Restaurant',
        unsubscribeUrl: 'https://bgos.site/api/public/unsubscribe?t=abc',
        regularPriceUsd: 19,
        launchPriceUsd: 16,
        trialDays: 7,
      });
      expect(rendered.subject).toContain('Sunrise Bistro');
      expect(rendered.html).toContain('https://bgos.site/api/public/unsubscribe?t=abc');
      expect(rendered.text).toContain('Unsubscribe: https://bgos.site/api/public/unsubscribe?t=abc');
      if (s.step === 5) {
        expect(rendered.html).toContain('$16/mo');
        expect(rendered.html).toContain('Reg. $19/mo');
        expect(rendered.html).toContain('7-day free trial');
      }
    }
  });

  it('enforces permission confirmation gate before sending', async () => {
    mocks.campaignFindUnique.mockResolvedValue({
      id: 'camp_1',
      tenantId: 'ten_platform',
      status: 'running',
      audienceFiltersJson: JSON.stringify({
        ...DEFAULT_BGOS_GROWTH_CONFIG,
        permissionConfirmed: false,
      }),
    });

    const res = await runBgosGrowthCampaignTick({ campaignId: 'camp_1' });
    expect(res.ok).toBe(false);
    expect(res.sent).toBe(0);
    expect(res.stoppedReason).toMatch(/Permission confirmation/i);
  });

  it('auto-pauses campaign when healthPause detects complaints or >=2% bounce rate', async () => {
    mocks.campaignFindUnique.mockResolvedValue({
      id: 'camp_1',
      tenantId: 'ten_platform',
      status: 'running',
      audienceFiltersJson: JSON.stringify({
        ...DEFAULT_BGOS_GROWTH_CONFIG,
        permissionConfirmed: true,
      }),
    });
    // count calls: totalSentEver=100, bouncedEver=3 (3% >= 2%), complainedEver=0
    mocks.campaignMessageCount
      .mockResolvedValueOnce(100)
      .mockResolvedValueOnce(3)
      .mockResolvedValueOnce(0);

    const res = await runBgosGrowthCampaignTick({ campaignId: 'camp_1' });
    expect(res.ok).toBe(false);
    expect(res.status).toBe('paused');
    expect(mocks.campaignUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'camp_1' },
        data: expect.objectContaining({ status: 'paused' }),
      }),
    );
  });

  it('enforces pilot cap and dispatches priority-1 emails via SES with One-Click unsubscribe', async () => {
    mocks.campaignFindUnique.mockResolvedValue({
      id: 'camp_1',
      tenantId: 'ten_platform',
      status: 'running',
      audienceFiltersJson: JSON.stringify({
        ...DEFAULT_BGOS_GROWTH_CONFIG,
        permissionConfirmed: true,
        pilotLimit: 2,
        dailyLimit: 100,
        batchSize: 10,
      }),
    });

    // health check counts (sentEver=1, bounced=0, complained=0)
    // then sentLast24h=1, contactedRecipients=1 -> remainingNewInPilot = 1
    // then final update counts (totalSent=2, totalFailed=0)
    mocks.campaignMessageCount
      .mockResolvedValueOnce(1)
      .mockResolvedValueOnce(0)
      .mockResolvedValueOnce(0)
      .mockResolvedValueOnce(1)
      .mockResolvedValueOnce(1)
      .mockResolvedValueOnce(2)
      .mockResolvedValueOnce(0);

    // 3 findMany calls: followUpRows, priority1Rows, generalPendingRows
    mocks.campaignMessageFindMany
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([
        {
          id: 'msg_p1',
          recipientEmail: 'owner@bistro.com',
          recipientName: 'Owner Bistro',
          status: 'pending',
          sentAt: null,
          metadataJson: JSON.stringify({
            businessName: 'Owner Bistro',
            category: 'Restaurant',
            segmentKey: 'restaurants',
            segmentLabel: 'Restaurants & Cafes',
            priority: 1,
            city: 'Austin',
            currentStep: 0,
            completed: false,
          }),
        },
        {
          id: 'msg_p1_second',
          recipientEmail: 'second@bistro.com',
          recipientName: 'Second Bistro',
          status: 'pending',
          sentAt: null,
          metadataJson: JSON.stringify({
            businessName: 'Second Bistro',
            category: 'Restaurant',
            segmentKey: 'restaurants',
            segmentLabel: 'Restaurants & Cafes',
            priority: 1,
            city: 'Dallas',
            currentStep: 0,
            completed: false,
          }),
        },
      ])
      .mockResolvedValueOnce([]);

    const res = await runBgosGrowthCampaignTick({ campaignId: 'camp_1' });
    expect(res.ok).toBe(true);
    // Pilot cap allows 1 more recipient because 1 was already contacted (pilotLimit = 2)
    expect(res.sent).toBe(1);
    expect(mocks.sesSend).toHaveBeenCalledTimes(1);
    expect(mocks.campaignMessageUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'msg_p1' },
        data: expect.objectContaining({
          status: 'sent',
          externalId: 'ses_msg_abc123',
        }),
      }),
    );
  });

  it('discovers available Fieseros Marketplace emails, filters synthetic/BGOS/customer accounts, and flags status', async () => {
    // 5 tenant.count calls: totalWithEmail, claimedWithEmail, unclaimedWithEmail, indiaWithEmail, filteredTenantTotal
    mocks.tenantCount
      .mockResolvedValueOnce(3)
      .mockResolvedValueOnce(2)
      .mockResolvedValueOnce(1)
      .mockResolvedValueOnce(0)
      .mockResolvedValueOnce(1);
    mocks.campaignMessageCount.mockResolvedValueOnce(1);
    mocks.emailSuppressionCount.mockResolvedValueOnce(0);

    mocks.userFindMany.mockResolvedValueOnce([
      {
        id: 'u_plumber_owner',
        email: 'boss@londonplumbing.co.uk',
        name: 'John Plumber',
        role: 'owner',
        tenantId: 't_owner_fallback',
      },
      {
        id: 'u_customer',
        email: 'shopper@gmail.com',
        name: 'End Customer',
        role: 'customer',
        tenantId: null,
      },
    ]);

    mocks.productWorkspaceFindMany.mockResolvedValueOnce([{ tenantId: 't_already_bgos' }]);

    // findMany #1: linked tenants for visibleUsers ('t_owner_fallback')
    // findMany #2: DB-paginated Tenant page rows
    mocks.tenantFindMany
      .mockResolvedValueOnce([
        {
          id: 't_owner_fallback',
          name: 'London Plumbing Co',
          email: null,
          industry: 'Plumbing',
          city: 'London',
          state: '',
          country: 'UK',
          phone: '+442079460999',
          website: '',
          googleBusinessProfileUrl: '',
          claimed: true,
          listingTier: 'claimed_free',
          signupMode: 'listing_only',
          outreachDisabled: false,
          suspendedAt: null,
        },
      ])
      .mockResolvedValueOnce([
        {
          id: 't_us_salon',
          name: 'Austin Glow Salon',
          email: 'owner@austinglow.com',
          industry: 'Hair Salon',
          city: 'Austin',
          state: 'TX',
          country: 'US',
          phone: '+15125550100',
          website: 'https://austinglow.com',
          googleBusinessProfileUrl: '',
          claimed: true,
          listingTier: 'claimed',
          signupMode: 'crm_trial',
          outreachDisabled: false,
          suspendedAt: null,
        },
        {
          id: 't_already_bgos',
          name: 'Existing BGOS User',
          email: 'bgos@already.com',
          industry: 'Cafe',
          city: 'Toronto',
          state: 'ON',
          country: 'CA',
          phone: '',
          website: '',
          googleBusinessProfileUrl: '',
          claimed: true,
          listingTier: 'pro',
          signupMode: 'bgos',
          outreachDisabled: false,
          suspendedAt: null,
        },
        {
          id: 't_synthetic_phone',
          name: 'Phone Only User',
          email: 'phone_919876543210@bgos.fieseros.com',
          industry: 'Salon',
          city: 'Mumbai',
          state: 'MH',
          country: 'IN',
          phone: '',
          website: '',
          googleBusinessProfileUrl: '',
          claimed: false,
          listingTier: 'free',
          signupMode: 'listing_only',
          outreachDisabled: false,
          suspendedAt: null,
        },
      ]);

    // enrich #1 (extraUserBase: boss@londonplumbing.co.uk), enrich #2 (pageRows: owner@austinglow.com)
    mocks.campaignMessageFindMany
      .mockResolvedValueOnce([
        {
          recipientEmail: 'boss@londonplumbing.co.uk',
          status: 'sent',
          metadataJson: JSON.stringify({ currentStep: 1 }),
        },
      ])
      .mockResolvedValueOnce([]);

    const res = await listFieserosMarketplaceAudience({
      campaignId: 'camp_1',
      hideBgosUsers: true,
      includeCustomerUsers: false,
    });

    expect(res.summary.totalDiscoverable).toBe(4); // 3 tenants + 1 extra owner user
    expect(res.summary.alreadyBgosCount).toBe(1);
    expect(res.summary.alreadyInCampaignCount).toBe(1);
    expect(res.items.map((i) => i.email)).toEqual([
      'boss@londonplumbing.co.uk',
      'owner@austinglow.com',
    ]);
    expect(res.items[0].alreadyInCampaign).toBe(true);
    expect(res.items[0].campaignCurrentStep).toBe(1);
    expect(res.items[1].segmentKey).toBe('salons');
  });

  it('imports and sends immediately to selected Fieseros Marketplace email IDs', async () => {
    mocks.campaignFindUnique.mockResolvedValue({
      id: 'camp_1',
      tenantId: 'ten_platform',
      status: 'draft',
      audienceFiltersJson: JSON.stringify({
        ...DEFAULT_BGOS_GROWTH_CONFIG,
        permissionConfirmed: true,
      }),
    });

    mocks.tenantFindMany.mockResolvedValueOnce([
      {
        id: 't_us_salon',
        name: 'Austin Glow Salon',
        email: 'owner@austinglow.com',
        industry: 'Hair Salon',
        city: 'Austin',
        state: 'TX',
        country: 'US',
        phone: '+15125550100',
        website: '',
        googleBusinessProfileUrl: '',
        claimed: true,
        listingTier: 'claimed',
        signupMode: 'crm_trial',
        outreachDisabled: false,
        suspendedAt: null,
      },
    ]);
    mocks.userFindMany.mockResolvedValueOnce([]);
    mocks.productWorkspaceFindMany.mockResolvedValueOnce([]);

    // import step checks existing campaignMessage + count, then sendToSelectedFieserosRecipients loads row
    mocks.campaignMessageFindMany
      .mockResolvedValueOnce([]) // collectFieserosMarketplaceAudience check
      .mockResolvedValueOnce([]) // importGrowthCsvRecipients existing check
      .mockResolvedValueOnce([
        {
          id: 'msg_selected_1',
          recipientEmail: 'owner@austinglow.com',
          metadataJson: JSON.stringify({
            businessName: 'Austin Glow Salon',
            category: 'Hair Salon',
            segmentKey: 'salons',
            segmentLabel: 'Salons & Spas',
            priority: 1,
            city: 'Austin',
            currentStep: 0,
            completed: false,
          }),
        },
      ]);
    mocks.campaignMessageCount
      .mockResolvedValueOnce(1) // totalRecipients after import
      .mockResolvedValueOnce(0) // sentLast24h
      .mockResolvedValueOnce(1) // totalSent
      .mockResolvedValueOnce(0); // totalFailed

    const result = await sendToSelectedFieserosRecipients({
      campaignId: 'camp_1',
      emails: ['owner@austinglow.com'],
      step: 2,
    });

    expect(result.ok).toBe(true);
    expect(result.sent).toBe(1);
    expect(mocks.sesSend).toHaveBeenCalledTimes(1);
    expect(mocks.campaignMessageUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'msg_selected_1' },
        data: expect.objectContaining({
          status: 'sent',
          externalId: 'ses_msg_abc123',
        }),
      }),
    );
  });
});
