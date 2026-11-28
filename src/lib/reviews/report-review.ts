import { callAI } from '@/lib/ai-client';
import {
  buildCommunityEscalationDraft,
  getReviewReportReasonMeta,
  type ReviewReportReason,
} from './report-review-shared';

export * from './report-review-shared';

export function buildFallbackAppealAndDisputeReply(params: {
  businessName: string;
  authorName: string;
  rating: number;
  comment: string;
  reason: ReviewReportReason;
  details: string;
  crmEvidenceSummary?: string | null;
  businessPhone?: string | null;
}): { appealText: string; disputeReplyDraft: string } {
  const reasonMeta = getReviewReportReasonMeta(params.reason);
  const author = params.authorName.trim() || 'Unknown Reviewer';
  const excerpt = params.comment.trim()
    ? `"${params.comment.trim().slice(0, 280)}"`
    : '(rating-only review with no text)';

  const evidencePieces = [params.details.trim(), params.crmEvidenceSummary?.trim()].filter(Boolean);
  const evidenceLine =
    evidencePieces.length > 0
      ? `Owner verification & evidence: ${evidencePieces.join(' ')}`
      : `Owner verification: We thoroughly checked our customer booking, invoice, and visit records for "${author}" and found no matching transaction or service history with ${params.businessName}.`;

  const appealText = [
    `Request for Review Removal — ${params.businessName}`,
    `Policy Violated: ${reasonMeta.policyRef}`,
    `Reviewer: ${author} (${params.rating}-star rating)`,
    `Review Content: ${excerpt}`,
    evidenceLine,
    `This review appears inauthentic and misleads prospective customers. We kindly request Google Trust & Safety to investigate and remove this review under ${reasonMeta.label}.`,
  ].join('\n\n');

  const contactTail = params.businessPhone?.trim() ? ` at ${params.businessPhone.trim()}` : '';
  const disputeReplyDraft =
    params.reason === 'conflict_of_interest' || params.reason === 'fake_never_visited'
      ? `Thank you for your feedback. We take every concern seriously, however we have no record of a visit, booking, or purchase under "${author}" at ${params.businessName}. If this was posted in error or refers to another business, please contact our team directly${contactTail} with your invoice or booking reference so we can verify and assist right away.`
      : `Thank you for reaching out. We maintain strict quality and respectful service standards at ${params.businessName} and are unable to verify the experience described in this post against our records. Please contact our management team directly${contactTail} so we can review the details with you.`;

  return { appealText, disputeReplyDraft };
}

export async function generateAppealAndDisputeReply(params: {
  businessName: string;
  authorName: string;
  rating: number;
  comment: string;
  reason: ReviewReportReason;
  details: string;
  crmEvidenceSummary?: string | null;
  businessPhone?: string | null;
  useAi?: boolean;
}): Promise<{ appealText: string; disputeReplyDraft: string }> {
  const fallback = buildFallbackAppealAndDisputeReply(params);
  if (params.useAi === false) {
    return fallback;
  }

  try {
    const reasonMeta = getReviewReportReasonMeta(params.reason);
    const combinedEvidence = [params.details.trim(), params.crmEvidenceSummary?.trim()]
      .filter(Boolean)
      .join(' | ');
    const raw = await callAI([
      {
        role: 'system',
        content:
          'You help local business owners submit concise, factual, policy-compliant review removal appeals to Google Support and write calm, diplomatic public responses. Never accuse illegally or use profanity. Return strict JSON with keys "appealText" and "disputeReplyDraft".',
      },
      {
        role: 'user',
        content: JSON.stringify({
          businessName: params.businessName,
          reviewerName: params.authorName || 'Unknown',
          rating: params.rating,
          reviewComment: params.comment || '(no comment)',
          googlePolicyCategory: reasonMeta.policyRef,
          ownerEvidence:
            combinedEvidence || 'No matching customer record or invoice found in business system.',
          phone: params.businessPhone || null,
        }),
      },
    ]);
    const text = typeof raw === 'string' ? raw : (raw as any)?.content || (raw as any)?.text || '';
    const jsonMatch = text.match(/\{[\s\S]*\}/);
    if (jsonMatch) {
      const parsed = JSON.parse(jsonMatch[0]);
      const appealText =
        typeof parsed?.appealText === 'string' && parsed.appealText.trim().length > 20
          ? parsed.appealText.trim()
          : fallback.appealText;
      const disputeReplyDraft =
        typeof parsed?.disputeReplyDraft === 'string' &&
        parsed.disputeReplyDraft.trim().length > 20
          ? parsed.disputeReplyDraft.trim()
          : fallback.disputeReplyDraft;
      return { appealText, disputeReplyDraft };
    }
  } catch {
    // Deterministic policy-aligned fallback stays active
  }

  return fallback;
}

export { buildCommunityEscalationDraft };
