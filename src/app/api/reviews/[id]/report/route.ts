import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { CI } from '@/lib/db-utils';
import { getAuthUser } from '@/lib/auth';
import { requireBgosEntitled } from '@/lib/bgos-entitlement';
import {
  GOOGLE_HELP_COMMUNITY_URL,
  GOOGLE_REVIEW_REMOVAL_TOOL_URL,
  buildCommunityEscalationDraft,
  generateAppealAndDisputeReply,
  getReviewReportReasonMeta,
  mergeReviewFlagReport,
  normalizeReviewFlagStatus,
  normalizeReviewReportReason,
  parseReviewFlagReport,
  type ReviewFlagReport,
} from '@/lib/reviews/report-review';

const GENERIC_AUTHOR_NAMES = new Set([
  'google user',
  'customer',
  'unknown',
  'unknown reviewer',
  'verified customer',
  'valued customer',
  'anonymous',
  'a google user',
]);

async function checkReviewerCrmRecords(
  tenantId: string,
  authorName: string | null | undefined,
): Promise<string | null> {
  const cleanName = (authorName || '').trim();
  if (cleanName.length < 3 || GENERIC_AUTHOR_NAMES.has(cleanName.toLowerCase())) {
    return null;
  }

  try {
    const canQueryCustomers = typeof (db as any).customer?.count === 'function';
    const canQueryBookings = typeof (db as any).booking?.count === 'function';
    if (!canQueryCustomers && !canQueryBookings) return null;

    const [customerMatches, bookingMatches] = await Promise.all([
      canQueryCustomers
        ? db.customer
            .count({
              where: {
                tenantId,
                name: { contains: cleanName, ...CI },
              },
            })
            .catch(() => 0)
        : Promise.resolve(0),
      canQueryBookings
        ? db.booking
            .count({
              where: {
                tenantId,
                customerName: { contains: cleanName, ...CI },
              },
            })
            .catch(() => 0)
        : Promise.resolve(0),
    ]);

    if (customerMatches === 0 && bookingMatches === 0) {
      return `BGOS record check: 0 matching customers and 0 matching bookings found under "${cleanName}".`;
    }
    return `BGOS record check: Found ${customerMatches} customer profile(s) and ${bookingMatches} booking(s) matching "${cleanName}" — verify whether this is a real client before appealing.`;
  } catch {
    return null;
  }
}

/**
 * POST /api/reviews/[id]/report
 * Flag a suspicious/fake/malicious review, optionally hide it from the public BGOS Business Page,
 * cross-check BGOS customer/booking records, track Google Case ID / escalation steps,
 * and generate a Google Policy Removal Appeal + Community Escalation + diplomatic dispute reply.
 */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const user = await getAuthUser(request);
    if (!user || !user.tenantId) {
      return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
    }
    const gate = await requireBgosEntitled(user);
    if (!gate.ok) return gate.response;

    const { id } = await params;
    const body = await request.json().catch(() => ({}));

    const existing = await db.review.findFirst({
      where: { id, tenantId: user.tenantId },
      select: {
        id: true,
        rating: true,
        comment: true,
        authorName: true,
        responseJson: true,
      },
    });

    if (!existing) {
      return NextResponse.json({ error: 'Review not found' }, { status: 404 });
    }

    const [tenant, crmEvidenceSummary] = await Promise.all([
      db.tenant.findUnique({
        where: { id: user.tenantId },
        select: { name: true, phone: true },
      }),
      checkReviewerCrmRecords(user.tenantId, existing.authorName),
    ]);

    const prevFlag = parseReviewFlagReport(existing.responseJson);
    const reason = normalizeReviewReportReason(body.reason ?? prevFlag?.reason);
    const reasonMeta = getReviewReportReasonMeta(reason);
    const flagStatus = normalizeReviewFlagStatus(body.flagStatus ?? prevFlag?.flagStatus ?? 'flagged');
    const details =
      typeof body.details === 'string'
        ? body.details.trim().slice(0, 1000)
        : prevFlag?.details ?? '';
    const hideOnPublicPage =
      typeof body.hideOnPublicPage === 'boolean'
        ? body.hideOnPublicPage
        : prevFlag?.hideOnPublicPage ?? true;

    const googleCaseId =
      typeof body.googleCaseId === 'string'
        ? body.googleCaseId.trim().slice(0, 80) || null
        : prevFlag?.googleCaseId ?? null;

    const nowIso = new Date().toISOString();

    const flaggedOnGoogleAt =
      typeof body.flaggedOnGoogle === 'boolean'
        ? body.flaggedOnGoogle
          ? prevFlag?.flaggedOnGoogleAt || nowIso
          : null
        : prevFlag?.flaggedOnGoogleAt ?? null;

    const appealedOnGoogleAt =
      flagStatus === 'appealed_on_google'
        ? prevFlag?.appealedOnGoogleAt || nowIso
        : prevFlag?.appealedOnGoogleAt ?? null;

    const resolvedAt =
      flagStatus === 'resolved'
        ? prevFlag?.resolvedAt || nowIso
        : null;

    const effectiveCrmSummary = crmEvidenceSummary ?? prevFlag?.crmEvidenceSummary ?? null;

    const useAi = body.regenerateAppeal === true || !prevFlag?.appealText;
    const generated = useAi
      ? await generateAppealAndDisputeReply({
          businessName: tenant?.name || 'Our Business',
          authorName: existing.authorName || 'Reviewer',
          rating: existing.rating,
          comment: existing.comment || '',
          reason,
          details,
          crmEvidenceSummary: effectiveCrmSummary,
          businessPhone: tenant?.phone,
          useAi: body.useAi !== false,
        })
      : {
          appealText:
            typeof body.appealText === 'string' && body.appealText.trim()
              ? body.appealText.trim()
              : prevFlag.appealText,
          disputeReplyDraft:
            typeof body.disputeReplyDraft === 'string' && body.disputeReplyDraft.trim()
              ? body.disputeReplyDraft.trim()
              : prevFlag.disputeReplyDraft,
        };

    const communityEscalationDraft =
      typeof body.communityEscalationDraft === 'string' && body.communityEscalationDraft.trim()
        ? body.communityEscalationDraft.trim()
        : buildCommunityEscalationDraft({
            businessName: tenant?.name || 'Our Business',
            authorName: existing.authorName || 'Reviewer',
            rating: existing.rating,
            comment: existing.comment || '',
            reason,
            details,
            crmEvidenceSummary: effectiveCrmSummary,
            googleCaseId,
          });

    const flagReport: ReviewFlagReport = {
      reason,
      reasonLabel: reasonMeta.label,
      googlePolicyMenuLabel: reasonMeta.googleMenuLabel,
      details,
      flagStatus,
      hideOnPublicPage,
      appealText:
        typeof body.appealText === 'string' && body.appealText.trim()
          ? body.appealText.trim()
          : generated.appealText,
      disputeReplyDraft:
        typeof body.disputeReplyDraft === 'string' && body.disputeReplyDraft.trim()
          ? body.disputeReplyDraft.trim()
          : generated.disputeReplyDraft,
      reportedAt: prevFlag?.reportedAt || nowIso,
      reportedBy: prevFlag?.reportedBy || user.id || user.email || null,
      updatedAt: nowIso,
      googleRemovalToolUrl: GOOGLE_REVIEW_REMOVAL_TOOL_URL,
      googleCaseId,
      flaggedOnGoogleAt,
      appealedOnGoogleAt,
      resolvedAt,
      resolutionNote: flagStatus === 'resolved' ? prevFlag?.resolutionNote ?? null : null,
      crmEvidenceSummary: effectiveCrmSummary,
      communityEscalationDraft,
    };

    const mergedResponseJson = mergeReviewFlagReport(existing.responseJson, flagReport);

    await db.review.update({
      where: { id: existing.id },
      data: { responseJson: mergedResponseJson },
    });

    return NextResponse.json({
      ok: true,
      reviewId: existing.id,
      flagReport,
      googleRemovalToolUrl: GOOGLE_REVIEW_REMOVAL_TOOL_URL,
      googleHelpCommunityUrl: GOOGLE_HELP_COMMUNITY_URL,
    });
  } catch (error) {
    console.error('[reviews/report] Failed to report review:', error);
    return NextResponse.json({ error: 'Failed to save review report' }, { status: 500 });
  }
}

/**
 * DELETE /api/reviews/[id]/report
 * Clear a review flag / unhide it from the public BGOS Business Page.
 */
export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const user = await getAuthUser(request);
    if (!user || !user.tenantId) {
      return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
    }
    const gate = await requireBgosEntitled(user);
    if (!gate.ok) return gate.response;

    const { id } = await params;
    const existing = await db.review.findFirst({
      where: { id, tenantId: user.tenantId },
      select: { id: true, responseJson: true },
    });
    if (!existing) {
      return NextResponse.json({ error: 'Review not found' }, { status: 404 });
    }

    const mergedResponseJson = mergeReviewFlagReport(existing.responseJson, null);
    await db.review.update({
      where: { id: existing.id },
      data: { responseJson: mergedResponseJson },
    });

    return NextResponse.json({ ok: true, reviewId: existing.id, flagReport: null });
  } catch (error) {
    console.error('[reviews/report] Failed to clear report:', error);
    return NextResponse.json({ error: 'Failed to clear review report' }, { status: 500 });
  }
}
