import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  buildMetaTemplatePayload,
  serializeTemplateTagsWithExtras,
} from '@/lib/bgos-meta-templates';
import {
  buildTrackedCampaignUrl,
  parseCampaignConfig,
  serializeCampaignConfig,
} from '@/lib/whatsapp/campaign-engine';
import { extractChatAutoAssignConfig } from '@/lib/inbox-auto-assign';

describe('BGOS WhatsApp Templates (10 buttons, LTO, Carousel, Flow, Catalog, Pay)', () => {
  it('supports up to 10 mixed buttons including FLOW, CATALOG, COPY_CODE, ORDER_DETAILS', () => {
    const buttons = Array.from({ length: 10 }, (_, idx) => {
      if (idx === 0) return { type: 'URL', text: 'Book Now', url: 'https://bgos.site/{{1}}' };
      if (idx === 1) return { type: 'CALL', text: 'Call Desk', phoneNumber: '+919876543210' };
      if (idx === 2) return { type: 'COPY_CODE', text: 'Copy Code', couponCode: 'SAVE20' };
      if (idx === 3) return { type: 'FLOW', text: 'Open Form', flowId: 'flow_123', flowAction: 'navigate' };
      if (idx === 4) return { type: 'CATALOG', text: 'Catalog' };
      if (idx === 5) return { type: 'ORDER_DETAILS', text: 'Pay Now' };
      return { type: 'QUICK_REPLY', text: `Reply ${idx}` };
    });

    const payload = buildMetaTemplatePayload(
      {
        name: 'rich_promo_10_btns',
        content: 'Hello {{1}}, explore our seasonal deals today!',
        headerText: 'Special Offer',
        footerText: 'BGOS',
        buttonsJson: JSON.stringify(buttons),
        templateType: 'text',
        language: 'en_US',
      },
      'MARKETING',
    );

    const components = payload.components as Array<Record<string, any>>;
    const btnComp = components.find((c) => c.type === 'BUTTONS');
    expect(btnComp).toBeDefined();
    expect(btnComp?.buttons).toHaveLength(10);
    expect(btnComp?.buttons[2].type).toBe('COPY_CODE');
    expect(btnComp?.buttons[3].type).toBe('FLOW');
    expect(btnComp?.buttons[3].flow_id).toBe('flow_123');
    expect(btnComp?.buttons[4].type).toBe('CATALOG');
    expect(btnComp?.buttons[5].type).toBe('ORDER_DETAILS');
  });

  it('builds LIMITED_TIME_OFFER and CAROUSEL components', () => {
    const ltoTags = serializeTemplateTagsWithExtras(['marketing'], {
      limitedTimeOffer: { text: 'Ends Tonight', hasExpiration: true },
    });
    const ltoPayload = buildMetaTemplatePayload(
      {
        name: 'lto_flash',
        content: 'Flash discount for {{1}} only today.',
        headerText: null,
        footerText: null,
        buttonsJson: '[]',
        tagsJson: ltoTags,
        templateType: 'limited_time_offer',
        language: 'en_US',
      },
      'MARKETING',
    );
    const ltoComps = ltoPayload.components as Array<Record<string, any>>;
    expect(ltoComps.some((c) => c.type === 'LIMITED_TIME_OFFER')).toBe(true);

    const carouselTags = serializeTemplateTagsWithExtras(['marketing'], {
      carouselCards: [
        {
          headerFormat: 'IMAGE',
          headerMediaUrl: 'https://cdn.example.com/a.jpg',
          bodyText: 'Package A',
          buttons: [{ type: 'QUICK_REPLY', text: 'Select A' }],
        },
        {
          headerFormat: 'IMAGE',
          headerMediaUrl: 'https://cdn.example.com/b.jpg',
          bodyText: 'Package B',
          buttons: [{ type: 'URL', text: 'View B', url: 'https://bgos.site/b' }],
        },
      ],
    });
    const carouselPayload = buildMetaTemplatePayload(
      {
        name: 'carousel_showcase',
        content: 'Check out our top packages for {{1}}!',
        headerText: null,
        footerText: null,
        buttonsJson: '[]',
        tagsJson: carouselTags,
        templateType: 'carousel',
        language: 'en_US',
      },
      'MARKETING',
    );
    const carouselComp = (carouselPayload.components as Array<Record<string, any>>).find(
      (c) => c.type === 'CAROUSEL',
    );
    expect(carouselComp?.cards).toHaveLength(2);
  });
});

describe('BGOS WhatsApp Campaign Automation & Tracking Helpers', () => {
  it('round-trips CampaignAutomationConfig and generates tracked click URLs', () => {
    const serialized = serializeCampaignConfig({
      mode: 'ongoing',
      autoRetry: { enabled: true, maxRetries: 2 },
      fallback: { enabled: true, channel: 'email', subject: 'Backup', message: 'Hi' },
      trackClicks: true,
      conversionEventName: 'booking_completed',
      postReplyFlow: { action: 'send_custom_reply', customReplyText: 'Thanks!' },
    });

    const parsed = parseCampaignConfig(serialized);
    expect(parsed.mode).toBe('ongoing');
    expect(parsed.autoRetry?.maxRetries).toBe(2);
    expect(parsed.fallback?.channel).toBe('email');
    expect(parsed.conversionEventName).toBe('booking_completed');
    expect(parsed.postReplyFlow?.action).toBe('send_custom_reply');

    const tracked = buildTrackedCampaignUrl('cm_123', 'https://bgos.site/offer');
    expect(tracked).toContain('/api/campaigns/track/cm_123?to=https%3A%2F%2Fbgos.site%2Foffer');
  });
});

describe('Inbox Chat Auto-Assignment Config', () => {
  it('reads inboxAutoAssign and legacy automation settings cleanly', () => {
    const cfg = extractChatAutoAssignConfig(
      JSON.stringify({
        inboxAutoAssign: { enabled: true, strategy: 'least_loaded' },
      }),
    );
    expect(cfg.enabled).toBe(true);
    expect(cfg.strategy).toBe('least_loaded');

    const legacyCfg = extractChatAutoAssignConfig(
      JSON.stringify({
        automation: { autoAssignLeads: true },
        crmSettings: { assignmentRules: { roundRobinAssignment: true } },
      }),
    );
    expect(legacyCfg.enabled).toBe(true);
    expect(legacyCfg.strategy).toBe('round_robin');
  });
});

describe('Rich WhatsApp Sender Payloads (List, Catalog, Flow, WhatsApp Pay)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('sends interactive_list, catalog, flow, and order_details payloads to Meta Graph API', async () => {
    vi.resetModules();
    vi.doMock('@/lib/credit-management', () => ({
      checkWhatsAppCredits: vi.fn().mockResolvedValue({ allowed: true }),
      deductWhatsAppCredit: vi.fn().mockResolvedValue(undefined),
    }));
    const providerRow = {
      id: 'prov_1',
      tenantId: 'ten_1',
      type: 'whatsapp',
      status: 'active',
      sendingEnabled: true,
      isDefault: true,
      configJson: JSON.stringify({ accessToken: 'EAAG_test_token', phoneNumberId: '123456789' }),
      credential: null,
    };
    vi.doMock('@/lib/db', () => ({
      db: {
        communicationProvider: {
          findFirst: vi.fn().mockResolvedValue(providerRow),
          findMany: vi.fn().mockResolvedValue([providerRow]),
        },
        credential: { findMany: vi.fn().mockResolvedValue([]) },
      },
    }));

    const sentBodies: any[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: any, init: any) => {
        sentBodies.push(JSON.parse(init.body));
        return {
          ok: true,
          status: 200,
          json: async () => ({ messages: [{ id: `wamid_${sentBodies.length}` }] }),
        } as any;
      }),
    );

    const { sendWhatsAppMessage } = await import('@/lib/whatsapp-send');

    await sendWhatsAppMessage({
      tenantId: 'ten_1',
      to: '+919876543210',
      message: 'Choose a service:',
      type: 'interactive_list',
      interactiveList: {
        buttonText: 'Services',
        sections: [{ title: 'Core', rows: [{ id: 'ac_1', title: 'AC Cleaning' }] }],
      },
    });
    expect(sentBodies[0].interactive.type).toBe('list');

    await sendWhatsAppMessage({
      tenantId: 'ten_1',
      to: '+919876543210',
      message: 'Open quick booking form:',
      type: 'flow',
      flowMessage: { flowId: 'flow_99', flowCta: 'Start' },
    });
    expect(sentBodies[1].interactive.type).toBe('flow');
    expect(sentBodies[1].interactive.action.parameters.flow_id).toBe('flow_99');

    await sendWhatsAppMessage({
      tenantId: 'ten_1',
      to: '+919876543210',
      message: 'Browse products:',
      type: 'catalog',
      catalogMessage: { thumbnailProductRetailerId: 'sku_1' },
    });
    expect(sentBodies[2].interactive.type).toBe('catalog_message');

    await sendWhatsAppMessage({
      tenantId: 'ten_1',
      to: '+919876543210',
      message: 'Complete payment:',
      type: 'order_details',
      orderDetails: {
        referenceId: 'ORD-1',
        upiVpa: 'merchant@upi',
        merchantName: 'BGOS',
        totalAmountMinor: 49900,
        items: [{ name: 'Starter Plan', amount: { value: 49900, offset: 100 }, quantity: 1 }],
      },
    });
    expect(sentBodies[3].interactive.type).toBe('order_details');
    expect(sentBodies[3].interactive.action.name).toBe('review_and_pay');
  });
});
