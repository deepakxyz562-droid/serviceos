import { beforeEach, describe, expect, it, vi } from 'vitest';

const { mockDb, mockResolveWhatsAppConfig } = vi.hoisted(() => ({
  mockDb: {
    campaignTemplate: {
      findFirst: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
    },
  },
  mockResolveWhatsAppConfig: vi.fn(),
}));

vi.mock('@/lib/db', () => ({ db: mockDb }));
vi.mock('@/lib/whatsapp-config', () => ({
  resolveWhatsAppConfig: mockResolveWhatsAppConfig,
}));

import {
  extractMetaTemplateComponents,
  syncTenantMetaTemplates,
} from '@/lib/whatsapp/template-sync';

describe('WhatsApp Meta template sync', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.restoreAllMocks();
  });

  it('extracts BODY, TEXT HEADER, FOOTER, BUTTONS, and variables from Meta components', () => {
    const parsed = extractMetaTemplateComponents([
      { type: 'HEADER', format: 'TEXT', text: 'Special Festive Offer' },
      {
        type: 'BODY',
        text: 'Hi {{1}}, {{2}} has a special deal: {{3}}. Reply YES to claim.',
      },
      { type: 'FOOTER', text: 'Valid this weekend' },
      {
        type: 'BUTTONS',
        buttons: [
          { type: 'URL', text: 'Book Now', url: 'https://bgos.site/book' },
          { type: 'QUICK_REPLY', text: 'Talk to Team' },
        ],
      },
    ]);

    expect(parsed.templateType).toBe('text');
    expect(parsed.headerText).toBe('Special Festive Offer');
    expect(parsed.footerText).toBe('Valid this weekend');
    expect(parsed.content).toContain('{{1}}');
    expect(parsed.content).toContain('{{3}}');
    expect(JSON.parse(parsed.buttonsJson)).toHaveLength(2);
    expect(JSON.parse(parsed.variablesJson).length).toBeGreaterThanOrEqual(3);
  });

  it('creates approved templates with extracted content when syncing from Meta Graph API', async () => {
    mockResolveWhatsAppConfig.mockResolvedValue({
      accessToken: 'wa_tok_123',
      wabaId: 'waba_999',
      phoneNumberId: 'phone_888',
    });
    mockDb.campaignTemplate.findFirst.mockResolvedValue(null);
    mockDb.campaignTemplate.create.mockResolvedValue({ id: 'tpl_1' });

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          data: [
            {
              id: 'meta_tpl_1',
              name: 'diwali_promo_offer',
              status: 'APPROVED',
              category: 'MARKETING',
              language: 'en_US',
              components: [
                { type: 'HEADER', format: 'IMAGE' },
                { type: 'BODY', text: 'Hi {{1}}, enjoy 20% off at {{2}}!' },
              ],
            },
          ],
        }),
        { status: 200 },
      ),
    );

    const res = await syncTenantMetaTemplates('ten_1');
    expect(res.ok).toBe(true);
    expect(res.created).toBe(1);
    expect(res.synced).toBe(0);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
      expect(mockDb.campaignTemplate.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            name: 'diwali_promo_offer',
            isApproved: true,
            status: 'approved',
            templateType: 'image',
            content: 'Hi {{1}}, enjoy 20% off at {{2}}!',
          }),
        }),
      );
    });

    it('updates existing local template status and body from Meta components', async () => {
      mockResolveWhatsAppConfig.mockResolvedValue({
        accessToken: 'wa_tok_123',
        wabaId: 'waba_999',
        phoneNumberId: 'phone_888',
      });
      mockDb.campaignTemplate.findFirst.mockResolvedValue({
        id: 'tpl_local_1',
        name: 'custom_offer',
        language: 'en_US',
      });
      mockDb.campaignTemplate.update.mockResolvedValue({ id: 'tpl_local_1' });

      vi.spyOn(globalThis, 'fetch').mockResolvedValue(
        new Response(
          JSON.stringify({
            data: [
              {
                id: 'meta_tpl_2',
                name: 'custom_offer',
                status: 'APPROVED',
                category: 'MARKETING',
                language: 'en_US',
                components: [
                  { type: 'BODY', text: 'Hello {{1}}, special update from {{2}}: {{3}}.' },
                ],
              },
            ],
          }),
          { status: 200 },
        ),
      );

      const res = await syncTenantMetaTemplates('ten_1');
      expect(res.ok).toBe(true);
      expect(res.synced).toBe(1);
      expect(mockDb.campaignTemplate.update).toHaveBeenCalledWith({
        where: { id: 'tpl_local_1' },
        data: expect.objectContaining({
          externalId: 'meta_tpl_2',
          status: 'approved',
          isApproved: true,
          content: 'Hello {{1}}, special update from {{2}}: {{3}}.',
        }),
      });
    });

    it('falls back to pendingProvider WABA credentials and counts approved vs pending templates', async () => {
      mockResolveWhatsAppConfig.mockResolvedValue({
        accessToken: '',
        phoneNumberId: '',
        source: 'none',
        pendingProvider: {
          id: 'prov_pend',
          accessToken: 'pend_tok_abc',
          wabaId: 'waba_pend_777',
          phoneNumberId: 'pn_pend_1',
        },
      });
      mockDb.campaignTemplate.findFirst.mockResolvedValue(null);
      mockDb.campaignTemplate.create.mockResolvedValue({ id: 'tpl_new' });

      const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
        new Response(
          JSON.stringify({
            data: [
              { id: 'm1', name: 'hello_world', status: 'APPROVED', category: 'UTILITY', language: 'en_US' },
              { id: 'm2', name: 'festival_promo', status: 'PENDING', category: 'MARKETING', language: 'en_US' },
            ],
          }),
          { status: 200 },
        ),
      );

      const res = await syncTenantMetaTemplates('ten_pending');
      expect(res.ok).toBe(true);
      expect(res.total).toBe(2);
      expect(res.approvedCount).toBe(1);
      expect(res.pendingCount).toBe(1);
      expect(fetchSpy).toHaveBeenCalledWith(
        expect.stringContaining('/waba_pend_777/message_templates'),
        expect.objectContaining({
          headers: { Authorization: 'Bearer pend_tok_abc' },
        }),
      );
    });
  });
