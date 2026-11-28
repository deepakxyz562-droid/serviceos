import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const { mockDb, mockGetAuthUser, mockRequireBgosEntitled, mockCallAI } = vi.hoisted(() => ({
  mockDb: {
    review: {
      findFirst: vi.fn(),
      update: vi.fn(),
    },
    tenant: {
      findUnique: vi.fn(),
    },
    customer: {
      count: vi.fn(),
    },
    booking: {
      count: vi.fn(),
    },
  },
  mockGetAuthUser: vi.fn(),
  mockRequireBgosEntitled: vi.fn(),
  mockCallAI: vi.fn(),
}));

vi.mock('@/lib/db', () => ({ db: mockDb }));
vi.mock('@/lib/auth', () => ({ getAuthUser: mockGetAuthUser }));
vi.mock('@/lib/bgos-entitlement', () => ({ requireBgosEntitled: mockRequireBgosEntitled }));
vi.mock('@/lib/ai-client', () => ({ callAI: mockCallAI }));

import {
  GOOGLE_REVIEW_REMOVAL_TOOL_URL,
  buildCommunityEscalationDraft,
  buildFallbackAppealAndDisputeReply,
  calculateFiveStarRecoveryCount,
  clearReplyKeepMetaResponseJson,
  getEscalationEligibility,
  mergeReplyIntoResponseJson,
  mergeReviewFlagReport,
  parseReviewFlagReport,
} from '@/lib/reviews/report-review';
import { DELETE, POST } from '@/app/api/reviews/[id]/report/route';

describe('Fake Review Report & Shield', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetAuthUser.mockResolvedValue({
      id: 'user_1',
      email: 'owner@abckirana.in',
      tenantId: 'tenant_1',
      role: 'owner',
    });
    mockRequireBgosEntitled.mockResolvedValue({ ok: true });
    mockCallAI.mockRejectedValue(new Error('Offline test fallback'));
    mockDb.tenant.findUnique.mockResolvedValue({
      name: 'Abc Kirana',
      phone: '+91 98765 43210',
    });
    mockDb.customer.count.mockResolvedValue(0);
    mockDb.booking.count.mockResolvedValue(0);
    mockDb.review.update.mockResolvedValue({});
  });

  it('preserves existing Google reply metadata when merging or clearing flagReport', () => {
    const initialJson = JSON.stringify({
      text: 'Thank you for visiting.',
      googleCreateTime: '2026-10-12T10:00:00Z',
      publishedToGoogle: true,
    });

    const flagged = mergeReviewFlagReport(initialJson, {
      reason: 'conflict_of_interest',
      reasonLabel: 'Conflict of interest / Competitor',
      details: 'Competitor shop owner posted this.',
      flagStatus: 'flagged',
      hideOnPublicPage: true,
      appealText: 'Appeal text',
      disputeReplyDraft: 'Dispute reply',
      reportedAt: '2026-11-12T10:00:00Z',
      reportedBy: 'user_1',
      updatedAt: '2026-11-12T10:00:00Z',
      googleRemovalToolUrl: GOOGLE_REVIEW_REMOVAL_TOOL_URL,
    });

    const parsed = JSON.parse(flagged);
    expect(parsed.text).toBe('Thank you for visiting.');
    expect(parsed.publishedToGoogle).toBe(true);
    expect(parseReviewFlagReport(flagged)?.hideOnPublicPage).toBe(true);
    expect(parseReviewFlagReport(flagged)?.reason).toBe('conflict_of_interest');

    const cleared = mergeReviewFlagReport(flagged, null);
    const parsedCleared = JSON.parse(cleared);
    expect(parsedCleared.text).toBe('Thank you for visiting.');
    expect(parseReviewFlagReport(cleared)).toBeNull();
  });

  it('builds a factual policy appeal and diplomatic no-record dispute reply', () => {
    const res = buildFallbackAppealAndDisputeReply({
      businessName: 'Abc Kirana',
      authorName: 'Rival Shop',
      rating: 1,
      comment: 'Worst shop',
      reason: 'fake_never_visited',
      details: 'No invoice exists in POS logs.',
      businessPhone: '+91 98765 43210',
    });

    expect(res.appealText).toContain('Abc Kirana');
    expect(res.appealText).toContain('Fake Engagement');
    expect(res.appealText).toContain('No invoice exists in POS logs.');
    expect(res.disputeReplyDraft).toContain('no record of a visit');
    expect(res.disputeReplyDraft).toContain('+91 98765 43210');
  });

  it('POST /api/reviews/[id]/report saves flagReport and returns removal tool URL', async () => {
    mockDb.review.findFirst.mockResolvedValue({
      id: 'rev_1',
      rating: 1,
      comment: 'Fake 1-star rating',
      authorName: 'Fake User',
      responseJson: JSON.stringify({ googleCreateTime: '2026-11-10T08:00:00Z' }),
    });

    const req = new NextRequest('http://localhost/api/reviews/rev_1/report', {
      method: 'POST',
      body: JSON.stringify({
        reason: 'fake_never_visited',
        details: 'Never placed any order with us',
        hideOnPublicPage: true,
        flagStatus: 'appealed_on_google',
      }),
    });

    const res = await POST(req, { params: Promise.resolve({ id: 'rev_1' }) });
    const data = await res.json();

    expect(res.status).toBe(200);
    expect(data.ok).toBe(true);
    expect(data.googleRemovalToolUrl).toBe(GOOGLE_REVIEW_REMOVAL_TOOL_URL);
    expect(data.flagReport.hideOnPublicPage).toBe(true);
    expect(data.flagReport.flagStatus).toBe('appealed_on_google');

    const updateCall = mockDb.review.update.mock.calls[0][0];
    const savedJson = JSON.parse(updateCall.data.responseJson);
    expect(savedJson.googleCreateTime).toBe('2026-11-10T08:00:00Z');
    expect(savedJson.flagReport.reason).toBe('fake_never_visited');
  });

  it('DELETE /api/reviews/[id]/report clears flagReport cleanly', async () => {
    mockDb.review.findFirst.mockResolvedValue({
      id: 'rev_1',
      responseJson: JSON.stringify({
        googleCreateTime: '2026-11-10T08:00:00Z',
        flagReport: { reason: 'fake_never_visited', hideOnPublicPage: true },
      }),
    });

    const req = new NextRequest('http://localhost/api/reviews/rev_1/report', {
      method: 'DELETE',
    });

    const res = await DELETE(req, { params: Promise.resolve({ id: 'rev_1' }) });
    const data = await res.json();

    expect(res.status).toBe(200);
    expect(data.ok).toBe(true);
    expect(data.flagReport).toBeNull();
  });

  it('preserves flagReport across reply updates and reply deletions', () => {
    const flaggedJson = mergeReviewFlagReport(
      JSON.stringify({ googleCreateTime: '2026-10-12T10:00:00Z' }),
      {
        reason: 'fake_never_visited',
        reasonLabel: 'Fake / Never visited customer',
        details: 'No matching invoice.',
        flagStatus: 'appealed_on_google',
        hideOnPublicPage: true,
        appealText: 'Appeal body',
        disputeReplyDraft: 'Dispute reply',
        reportedAt: '2026-11-01T10:00:00Z',
        reportedBy: 'user_1',
        updatedAt: '2026-11-02T10:00:00Z',
        googleRemovalToolUrl: GOOGLE_REVIEW_REMOVAL_TOOL_URL,
        googleCaseId: '4-999111222',
      },
    );

    const withReply = mergeReplyIntoResponseJson(flaggedJson, {
      text: 'We have no record of your visit.',
      repliedAt: '2026-11-03T10:00:00Z',
      publishedToGoogle: true,
    });
    const parsedWithReply = JSON.parse(withReply);
    expect(parsedWithReply.text).toBe('We have no record of your visit.');
    expect(parsedWithReply.flagReport.googleCaseId).toBe('4-999111222');

    const clearedReply = clearReplyKeepMetaResponseJson(withReply);
    const parsedCleared = JSON.parse(clearedReply);
    expect(parsedCleared.text).toBeUndefined();
    expect(parsedCleared.googleCreateTime).toBe('2026-10-12T10:00:00Z');
    expect(parsedCleared.flagReport.flagStatus).toBe('appealed_on_google');
  });

  it('POST /api/reviews/[id]/report checks CRM records, saves Case ID, and builds community draft', async () => {
    mockDb.review.findFirst.mockResolvedValue({
      id: 'rev_2',
      rating: 1,
      comment: 'Spam competitor attack',
      authorName: 'Ramesh Competitor',
      responseJson: '{}',
    });

    const req = new NextRequest('http://localhost/api/reviews/rev_2/report', {
      method: 'POST',
      body: JSON.stringify({
        reason: 'conflict_of_interest',
        details: 'Operates rival shop down the street',
        googleCaseId: '4-1234567890',
        flaggedOnGoogle: true,
        flagStatus: 'appealed_on_google',
      }),
    });

    const res = await POST(req, { params: Promise.resolve({ id: 'rev_2' }) });
    const data = await res.json();

    expect(res.status).toBe(200);
    expect(data.flagReport.googleCaseId).toBe('4-1234567890');
    expect(data.flagReport.flaggedOnGoogleAt).toBeTruthy();
    expect(data.flagReport.appealedOnGoogleAt).toBeTruthy();
    expect(data.flagReport.crmEvidenceSummary).toContain('0 matching customers and 0 matching bookings');
    expect(data.flagReport.communityEscalationDraft).toContain('4-1234567890');
    expect(data.flagReport.googlePolicyMenuLabel).toBe('Conflict of interest');
  });

  it('calculates exact 5-star recovery count and 7-day escalation eligibility', () => {
    const recovery = calculateFiveStarRecoveryCount({
      currentAverage: 4.5,
      totalReviews: 20,
      targetAverage: 4.8,
    });
    expect(recovery).toEqual({ targetAverage: 4.8, neededFiveStarReviews: 30 });

    const beforeWeek = getEscalationEligibility(
      {
        flagStatus: 'appealed_on_google',
        appealedOnGoogleAt: '2026-11-24T00:00:00Z',
        reportedAt: '2026-11-24T00:00:00Z',
      },
      Date.parse('2026-11-29T00:00:00Z'),
    );
    expect(beforeWeek).toEqual({
      daysElapsed: 5,
      daysRemaining: 2,
      readyForCommunityEscalation: false,
    });

    const afterWeek = getEscalationEligibility(
      {
        flagStatus: 'appealed_on_google',
        appealedOnGoogleAt: '2026-11-20T00:00:00Z',
        reportedAt: '2026-11-20T00:00:00Z',
      },
      Date.parse('2026-11-29T00:00:00Z'),
    );
    expect(afterWeek.readyForCommunityEscalation).toBe(true);
    expect(afterWeek.daysElapsed).toBe(9);

    const draft = buildCommunityEscalationDraft({
      businessName: 'Abc Kirana',
      authorName: 'Fake User',
      rating: 1,
      comment: 'Fake comment',
      reason: 'fake_never_visited',
      details: 'No invoice',
      googleCaseId: '9-111',
    });
    expect(draft).toContain('9-111');
    expect(draft).toContain('Abc Kirana');
  });
});
