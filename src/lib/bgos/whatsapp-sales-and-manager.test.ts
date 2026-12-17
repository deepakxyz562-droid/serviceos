import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockSendWhatsAppMessage = vi.fn();
const mockTenantFindUnique = vi.fn();
const mockLeadFindFirst = vi.fn();
const mockLeadUpdate = vi.fn();

vi.mock('@/lib/whatsapp-send', () => ({
  sendWhatsAppMessage: (...args: unknown[]) => mockSendWhatsAppMessage(...args),
}));

vi.mock('@/lib/db', () => ({
  db: {
    tenant: { findUnique: (...args: unknown[]) => mockTenantFindUnique(...args) },
    lead: {
      findFirst: (...args: unknown[]) => mockLeadFindFirst(...args),
      update: (...args: unknown[]) => mockLeadUpdate(...args),
    },
  },
}));

import { detectCallbackIntent, tagLeadCallbackIfDetected } from '@/lib/whatsapp/callback-intent';
import {
  sendNewReviewWhatsAppAlert,
  sendWeeklyGbpWhatsAppReport,
} from '@/lib/bgos/whatsapp-weekly-report';
import { matchesSmartLeadQueue } from '../../../bgosmobile/src/lib/leads';

describe('WhatsApp Sales Agent & Google Manager', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSendWhatsAppMessage.mockResolvedValue({ success: true });
    mockTenantFindUnique.mockResolvedValue({ whatsappPhone: '+919876543210', phone: null });
    mockLeadUpdate.mockResolvedValue({});
  });

  it('detectCallbackIntent identifies callback and membership/pricing interest', () => {
    expect(detectCallbackIntent('Please call me back about membership pricing')).toEqual({
      isCallback: true,
      isInterested: true,
    });
    expect(detectCallbackIntent('Thanks, have a good day')).toEqual({
      isCallback: false,
      isInterested: false,
    });
  });

  it('tagLeadCallbackIfDetected tags lead and promotes new_lead to interested', async () => {
    mockLeadFindFirst.mockResolvedValue({
      id: 'lead_1',
      status: 'new_lead',
      tagsJson: '[]',
      followUpAt: null,
    });

    const res = await tagLeadCallbackIfDetected({
      tenantId: 't1',
      phone: '+91 98765 43210',
      messageText: 'Can you call me back for membership?',
    });

    expect(res).toEqual({ tagged: true, leadId: 'lead_1' });
    expect(mockLeadUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'lead_1' },
        data: expect.objectContaining({
          status: 'interested',
          tagsJson: JSON.stringify(['whatsapp_callback', 'whatsapp_interested']),
        }),
      }),
    );
  });

  it('matchesSmartLeadQueue filters callback, confirmed, and missed follow-up leads', () => {
    const now = Date.parse('2026-12-18T12:00:00Z');
    expect(
      matchesSmartLeadQueue(
        { status: 'interested', tagsJson: '["whatsapp_callback"]' },
        'callback_requested',
        now,
      ),
    ).toBe(true);
    expect(matchesSmartLeadQueue({ status: 'confirmed' }, 'confirmed_noshow', now)).toBe(true);
    expect(
      matchesSmartLeadQueue(
        { status: 'contacted', followUpAt: '2026-12-17T10:00:00Z' },
        'missed_followup',
        now,
      ),
    ).toBe(true);
  });

  it('sends Friday Weekly WhatsApp GBP report and instant new review alert', async () => {
    const r1 = await sendWeeklyGbpWhatsAppReport({
      tenantId: 't1',
      businessName: 'Tanvi Fitness',
      newReviewsCount: 3,
      repliedCount: 3,
      avgRating: '4.9',
      responseRate: 100,
    });
    expect(r1.sent).toBe(true);
    expect(mockSendWhatsAppMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        to: '+919876543210',
        message: expect.stringContaining('Weekly Google Business Report'),
      }),
    );

    const r2 = await sendNewReviewWhatsAppAlert({
      tenantId: 't1',
      businessName: 'Baner Dental Clinic',
      newReviewsCount: 3,
      autoRepliesCount: 3,
    });
    expect(r2.sent).toBe(true);
    expect(mockSendWhatsAppMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        message: expect.stringContaining('3 new Google review(s)'),
      }),
    );
  });
});
