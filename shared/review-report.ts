export const GOOGLE_REVIEW_REMOVAL_TOOL_URL =
  'https://support.google.com/business/workflow/9945796';

export const GOOGLE_HELP_COMMUNITY_URL =
  'https://support.google.com/business/community';

export const REVIEW_REPORT_REASONS = [
  'conflict_of_interest',
  'fake_never_visited',
  'spam_off_topic',
  'harassment_profanity',
  'other',
] as const;

export type ReviewReportReason = (typeof REVIEW_REPORT_REASONS)[number];

export const REVIEW_FLAG_STATUSES = [
  'flagged',
  'appealed_on_google',
  'resolved',
] as const;

export type ReviewFlagStatus = (typeof REVIEW_FLAG_STATUSES)[number];

export interface ReviewFlagReport {
  reason: ReviewReportReason;
  reasonLabel: string;
  details: string;
  flagStatus: ReviewFlagStatus;
  hideOnPublicPage: boolean;
  appealText: string;
  disputeReplyDraft: string;
  reportedAt: string;
  reportedBy: string | null;
  updatedAt: string;
  googleRemovalToolUrl: string;
  googleCaseId?: string | null;
  flaggedOnGoogleAt?: string | null;
  appealedOnGoogleAt?: string | null;
  resolvedAt?: string | null;
  resolutionNote?: string | null;
  crmEvidenceSummary?: string | null;
  communityEscalationDraft?: string;
  googlePolicyMenuLabel?: string;
}

export interface ReviewReportReasonMeta {
  label: string;
  googleMenuLabel: string;
  policyRef: string;
  guidance: string;
}

export const REVIEW_REPORT_REASON_META: Record<ReviewReportReason, ReviewReportReasonMeta> = {
  conflict_of_interest: {
    label: 'Conflict of interest / Competitor',
    googleMenuLabel: 'Conflict of interest',
    policyRef:
      'Google Maps Prohibited Content — Conflict of Interest (competitor or former/affiliated party manipulation)',
    guidance:
      'Use when a competitor, ex-employee, or affiliated party left the rating. Mention specific business affiliation proof.',
  },
  fake_never_visited: {
    label: 'Fake / Never visited customer',
    googleMenuLabel: 'Fake engagement',
    policyRef:
      'Google Maps Fake Engagement Policy — review not based on a real customer experience or transaction',
    guidance:
      'Use when no matching customer, booking, or invoice exists or during a coordinated bot/1★ attack.',
  },
  spam_off_topic: {
    label: 'Spam / Off-topic content',
    googleMenuLabel: 'Spam or Off-topic',
    policyRef:
      'Google Maps Spam & Deceptive Content Policy — irrelevant or promotional/spam rating',
    guidance:
      'Use for promotional links, bot gibberish, or rants unrelated to your actual service experience.',
  },
  harassment_profanity: {
    label: 'Harassment / Profanity',
    googleMenuLabel: 'Harassment or Bullying / Profanity',
    policyRef: 'Google Maps Harassment, Bullying & Offensive Content Policy',
    guidance:
      'Use when the text contains slurs, personal threats, targeted attacks on staff, or explicit profanity.',
  },
  other: {
    label: 'Policy violation / Unverified claim',
    googleMenuLabel: 'Other policy violation (check GBP guidelines)',
    policyRef: 'Google Business Profile User-Generated Content Policy',
    guidance:
      'Note: Google does not remove genuine negative reviews unless they clearly break a published content policy.',
  },
};

export function normalizeReviewReportReason(raw: unknown): ReviewReportReason {
  if (typeof raw === 'string' && (REVIEW_REPORT_REASONS as readonly string[]).includes(raw)) {
    return raw as ReviewReportReason;
  }
  return 'fake_never_visited';
}

export function normalizeReviewFlagStatus(raw: unknown): ReviewFlagStatus {
  if (typeof raw === 'string' && (REVIEW_FLAG_STATUSES as readonly string[]).includes(raw)) {
    return raw as ReviewFlagStatus;
  }
  return 'flagged';
}

export function getReviewReportReasonMeta(reason: ReviewReportReason): ReviewReportReasonMeta {
  return REVIEW_REPORT_REASON_META[reason] ?? REVIEW_REPORT_REASON_META.fake_never_visited;
}

export function getReviewReportReasonLabel(reason: ReviewReportReason): string {
  return getReviewReportReasonMeta(reason).label;
}

export function parseResponseJsonObject(responseJson: unknown): Record<string, any> {
  if (!responseJson) return {};
  if (typeof responseJson === 'object' && !Array.isArray(responseJson)) {
    return { ...(responseJson as Record<string, any>) };
  }
  if (typeof responseJson === 'string') {
    try {
      const parsed = JSON.parse(responseJson);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed;
      }
    } catch {
      return {};
    }
  }
  return {};
}

export function parseReviewFlagReport(responseJson: unknown): ReviewFlagReport | null {
  const obj = parseResponseJsonObject(responseJson);
  const raw = obj.flagReport;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;

  const reason = normalizeReviewReportReason(raw.reason);
  const meta = getReviewReportReasonMeta(reason);
  const flagStatus = normalizeReviewFlagStatus(raw.flagStatus);

  return {
    reason,
    reasonLabel:
      typeof raw.reasonLabel === 'string' && raw.reasonLabel.trim()
        ? raw.reasonLabel.trim()
        : meta.label,
    details: typeof raw.details === 'string' ? raw.details : '',
    flagStatus,
    hideOnPublicPage: Boolean(raw.hideOnPublicPage),
    appealText: typeof raw.appealText === 'string' ? raw.appealText : '',
    disputeReplyDraft: typeof raw.disputeReplyDraft === 'string' ? raw.disputeReplyDraft : '',
    reportedAt: typeof raw.reportedAt === 'string' ? raw.reportedAt : new Date().toISOString(),
    reportedBy: typeof raw.reportedBy === 'string' ? raw.reportedBy : null,
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : new Date().toISOString(),
    googleRemovalToolUrl: GOOGLE_REVIEW_REMOVAL_TOOL_URL,
    googleCaseId:
      typeof raw.googleCaseId === 'string' && raw.googleCaseId.trim()
        ? raw.googleCaseId.trim()
        : null,
    flaggedOnGoogleAt:
      typeof raw.flaggedOnGoogleAt === 'string' && raw.flaggedOnGoogleAt.trim()
        ? raw.flaggedOnGoogleAt.trim()
        : null,
    appealedOnGoogleAt:
      typeof raw.appealedOnGoogleAt === 'string' && raw.appealedOnGoogleAt.trim()
        ? raw.appealedOnGoogleAt.trim()
        : null,
    resolvedAt:
      typeof raw.resolvedAt === 'string' && raw.resolvedAt.trim()
        ? raw.resolvedAt.trim()
        : null,
    resolutionNote:
      typeof raw.resolutionNote === 'string' && raw.resolutionNote.trim()
        ? raw.resolutionNote.trim()
        : null,
    crmEvidenceSummary:
      typeof raw.crmEvidenceSummary === 'string' && raw.crmEvidenceSummary.trim()
        ? raw.crmEvidenceSummary.trim()
        : null,
    communityEscalationDraft:
      typeof raw.communityEscalationDraft === 'string' ? raw.communityEscalationDraft : undefined,
    googlePolicyMenuLabel:
      typeof raw.googlePolicyMenuLabel === 'string' && raw.googlePolicyMenuLabel.trim()
        ? raw.googlePolicyMenuLabel.trim()
        : meta.googleMenuLabel,
  };
}

export function mergeReviewFlagReport(
  existingResponseJson: unknown,
  flagReport: ReviewFlagReport | null,
): string {
  const obj = parseResponseJsonObject(existingResponseJson);
  if (flagReport) {
    obj.flagReport = flagReport;
  } else {
    delete obj.flagReport;
  }
  return JSON.stringify(obj);
}

/**
 * Merge a reply payload into existing Review.responseJson while preserving
 * non-reply metadata such as `flagReport`, `googleCreateTime`, and `googleUpdateTime`.
 */
export function mergeReplyIntoResponseJson(
  existingResponseJson: unknown,
  replyPayload: Record<string, unknown>,
): string {
  const obj = parseResponseJsonObject(existingResponseJson);
  return JSON.stringify({
    ...obj,
    ...replyPayload,
  });
}

/**
 * Strip reply fields from Review.responseJson while preserving Google review
 * timestamps and any `flagReport` escalation state.
 */
export function clearReplyKeepMetaResponseJson(existingResponseJson: unknown): string {
  const obj = parseResponseJsonObject(existingResponseJson);
  const preserved: Record<string, unknown> = {};
  if (typeof obj.googleCreateTime === 'string' && obj.googleCreateTime) {
    preserved.googleCreateTime = obj.googleCreateTime;
  }
  if (typeof obj.googleUpdateTime === 'string' && obj.googleUpdateTime) {
    preserved.googleUpdateTime = obj.googleUpdateTime;
  }
  if (obj.flagReport && typeof obj.flagReport === 'object' && !Array.isArray(obj.flagReport)) {
    preserved.flagReport = obj.flagReport;
  }
  for (const metaKey of [
    'metaExternalId',
    'metaKind',
    'metaSource',
    'metaReplyTargetId',
    'metaAccountId',
    'metaPermalink',
    'metaCreateTime',
  ]) {
    if (obj[metaKey] !== undefined) {
      preserved[metaKey] = obj[metaKey];
    }
  }
  return Object.keys(preserved).length > 0 ? JSON.stringify(preserved) : '{}';
}

export function buildCommunityEscalationDraft(params: {
  businessName: string;
  authorName: string;
  rating: number;
  comment: string;
  reason: ReviewReportReason;
  details: string;
  crmEvidenceSummary?: string | null;
  googleCaseId?: string | null;
}): string {
  const meta = getReviewReportReasonMeta(params.reason);
  const author = params.authorName.trim() || 'Unknown Reviewer';
  const caseRef = params.googleCaseId?.trim() || '[PASTE YOUR GOOGLE CASE ID HERE]';
  const excerpt = params.comment.trim()
    ? `"${params.comment.trim().slice(0, 260)}"`
    : '(Rating-only review with no text)';
  const evidenceParts = [params.details.trim(), params.crmEvidenceSummary?.trim()].filter(Boolean);
  const evidence =
    evidenceParts.length > 0
      ? evidenceParts.join(' | ')
      : `No matching customer visit, booking, or invoice exists in our records for "${author}".`;

  return [
    `Request for Product Expert Review Escalation — Denied Policy-Violating Review`,
    `Business Name: ${params.businessName}`,
    `Google Support Case ID: ${caseRef}`,
    `Review: ${params.rating}★ by "${author}" — ${excerpt}`,
    `Policy Category: ${meta.policyRef}`,
    `Summary of Proof (no personal customer data): ${evidence}`,
    `Steps Already Completed: Flagged directly on Google Business Profile and submitted appeal via the Reviews Management Tool (Case ID ${caseRef}), which was denied/unresolved after initial review. Requesting manual escalation to Trust & Safety.`,
  ].join('\n');
}

export function calculateFiveStarRecoveryCount(params: {
  currentAverage: number | null | undefined;
  totalReviews: number;
  targetAverage?: number;
}): {
  targetAverage: number;
  neededFiveStarReviews: number;
} | null {
  const { currentAverage, totalReviews } = params;
  if (
    typeof currentAverage !== 'number' ||
    !Number.isFinite(currentAverage) ||
    currentAverage <= 0 ||
    currentAverage >= 5 ||
    !Number.isFinite(totalReviews) ||
    totalReviews <= 0
  ) {
    return null;
  }

  const targetAverage =
    params.targetAverage && params.targetAverage > currentAverage && params.targetAverage < 5
      ? params.targetAverage
      : currentAverage < 4.5
        ? 4.5
        : currentAverage < 4.8
          ? 4.8
          : 4.9;

  if (currentAverage >= targetAverage) {
    return { targetAverage, neededFiveStarReviews: 0 };
  }

  const rawNeeded =
    ((targetAverage - currentAverage) * totalReviews) / (5 - targetAverage);
  const neededFiveStarReviews = Math.max(1, Math.ceil(rawNeeded - 1e-9));

  return { targetAverage, neededFiveStarReviews };
}

export function getEscalationEligibility(
  flagReport:
    | Pick<ReviewFlagReport, 'flagStatus' | 'appealedOnGoogleAt' | 'flaggedOnGoogleAt' | 'reportedAt'>
    | null
    | undefined,
  nowMs = Date.now(),
): {
  daysElapsed: number;
  daysRemaining: number;
  readyForCommunityEscalation: boolean;
} {
  if (!flagReport) {
    return { daysElapsed: 0, daysRemaining: 7, readyForCommunityEscalation: false };
  }
  const anchorIso =
    flagReport.appealedOnGoogleAt || flagReport.flaggedOnGoogleAt || flagReport.reportedAt;
  const anchorMs = anchorIso ? Date.parse(anchorIso) : NaN;
  if (!Number.isFinite(anchorMs)) {
    return { daysElapsed: 0, daysRemaining: 7, readyForCommunityEscalation: false };
  }
  const diffDays = Math.max(0, Math.floor((nowMs - anchorMs) / (24 * 60 * 60 * 1000)));
  const daysRemaining = Math.max(0, 7 - diffDays);
  return {
    daysElapsed: diffDays,
    daysRemaining,
    readyForCommunityEscalation: diffDays >= 7,
  };
}
