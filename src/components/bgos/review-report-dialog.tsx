'use client';

import React, { useEffect, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  Database,
  ExternalLink,
  Flag,
  Gavel,
  Loader2,
  MessageSquare,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { toast } from 'sonner';
import { authFetch } from '@/lib/api';
import { cn } from '@/lib/utils';
import {
  GOOGLE_HELP_COMMUNITY_URL,
  GOOGLE_REVIEW_REMOVAL_TOOL_URL,
  REVIEW_FLAG_STATUSES,
  REVIEW_REPORT_REASONS,
  REVIEW_REPORT_REASON_META,
  calculateFiveStarRecoveryCount,
  getEscalationEligibility,
  parseReviewFlagReport,
  type ReviewFlagReport,
  type ReviewFlagStatus,
  type ReviewReportReason,
} from '@/lib/reviews/report-review-shared';

export interface ReportableReviewTarget {
  id: string;
  authorName: string;
  rating: number;
  comment: string;
  flagReport?: ReviewFlagReport | null;
  responseJson?: string | null;
  mapsUrl?: string | null;
}

interface ReviewReportDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  review: ReportableReviewTarget | null;
  businessName: string;
  averageRating?: number | null;
  totalReviews?: number;
  onSaved: (reviewId: string, flagReport: ReviewFlagReport | null) => void;
  onUseDisputeReply?: (reviewId: string, replyText: string) => void;
}

const FLAG_STATUS_LABELS: Record<ReviewFlagStatus, string> = {
  flagged: 'Flagged in BGOS',
  appealed_on_google: 'Appealed on Google',
  resolved: 'Resolved',
};

export function ReviewReportStatusBadge({
  flagReport,
  className,
}: {
  flagReport: ReviewFlagReport | null | undefined;
  className?: string;
}) {
  if (!flagReport) return null;

  const isResolved = flagReport.flagStatus === 'resolved';
  const isAppealed = flagReport.flagStatus === 'appealed_on_google';

  return (
    <Badge
      variant="secondary"
      className={cn(
        'text-[10px] px-1.5 py-0.5 font-semibold gap-1 shrink-0',
        isResolved
          ? 'bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300'
          : isAppealed
            ? 'bg-amber-50 text-amber-800 border border-amber-200 dark:bg-amber-950/60 dark:text-amber-300'
            : 'bg-rose-50 text-rose-700 border border-rose-200 dark:bg-rose-950/60 dark:text-rose-300',
        className,
      )}
    >
      <Flag className="size-2.5" />
      {isResolved
        ? 'Removed / Resolved'
        : isAppealed
          ? 'Appealed on Google'
          : flagReport.hideOnPublicPage
            ? 'Flagged · Hidden'
            : 'Flagged'}
    </Badge>
  );
}

export function ReviewReportDialog({
  open,
  onOpenChange,
  review,
  businessName,
  averageRating,
  totalReviews,
  onSaved,
  onUseDisputeReply,
}: ReviewReportDialogProps) {
  const existingFlag = review
    ? review.flagReport ?? parseReviewFlagReport(review.responseJson)
    : null;

  const [reason, setReason] = useState<ReviewReportReason>('fake_never_visited');
  const [flagStatus, setFlagStatus] = useState<ReviewFlagStatus>('flagged');
  const [details, setDetails] = useState('');
  const [hideOnPublicPage, setHideOnPublicPage] = useState(true);
  const [flaggedOnGoogle, setFlaggedOnGoogle] = useState(false);
  const [googleCaseId, setGoogleCaseId] = useState('');
  const [appealText, setAppealText] = useState('');
  const [disputeReplyDraft, setDisputeReplyDraft] = useState('');
  const [communityDraft, setCommunityDraft] = useState('');
  const [crmSummary, setCrmSummary] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [copiedField, setCopiedField] = useState<'appeal' | 'community' | null>(null);

  useEffect(() => {
    if (!open || !review) return;
    const flag = review.flagReport ?? parseReviewFlagReport(review.responseJson);
    setReason(flag?.reason || (review.rating <= 2 ? 'fake_never_visited' : 'spam_off_topic'));
    setFlagStatus(flag?.flagStatus || 'flagged');
    setDetails(flag?.details || '');
    setHideOnPublicPage(flag ? flag.hideOnPublicPage : true);
    setFlaggedOnGoogle(Boolean(flag?.flaggedOnGoogleAt));
    setGoogleCaseId(flag?.googleCaseId || '');
    setAppealText(flag?.appealText || '');
    setDisputeReplyDraft(flag?.disputeReplyDraft || '');
    setCommunityDraft(flag?.communityEscalationDraft || '');
    setCrmSummary(flag?.crmEvidenceSummary || null);
    setCopiedField(null);
  }, [open, review]);

  if (!review) return null;

  const currentMeta = REVIEW_REPORT_REASON_META[reason];
  const recovery =
    review.rating <= 2 && typeof totalReviews === 'number' && totalReviews > 0
      ? calculateFiveStarRecoveryCount({ currentAverage: averageRating, totalReviews })
      : null;
  const escalation = getEscalationEligibility(existingFlag);

  const mapsSearchUrl =
    review.mapsUrl ||
    `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(businessName)}`;

  async function saveReport(options?: {
    regenerateAppeal?: boolean;
    overrideStatus?: ReviewFlagStatus;
    overrideFlaggedOnGoogle?: boolean;
  }) {
    if (!review) return;
    setBusy(true);
    try {
      const nextStatus = options?.overrideStatus ?? flagStatus;
      const nextFlaggedOnGoogle = options?.overrideFlaggedOnGoogle ?? flaggedOnGoogle;

      const res = await authFetch(`/api/reviews/${encodeURIComponent(review.id)}/report`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          reason,
          flagStatus: nextStatus,
          details,
          hideOnPublicPage,
          googleCaseId: googleCaseId.trim() || null,
          flaggedOnGoogle: nextFlaggedOnGoogle,
          appealText: options?.regenerateAppeal ? undefined : appealText.trim() || undefined,
          regenerateAppeal: Boolean(options?.regenerateAppeal) || !appealText.trim(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok || !data?.flagReport) {
        throw new Error(data?.error || 'Could not save review report');
      }

      const saved: ReviewFlagReport = data.flagReport;
      setFlagStatus(saved.flagStatus);
      setAppealText(saved.appealText || '');
      setDisputeReplyDraft(saved.disputeReplyDraft || '');
      setCommunityDraft(saved.communityEscalationDraft || '');
      setCrmSummary(saved.crmEvidenceSummary || null);
      setFlaggedOnGoogle(Boolean(saved.flaggedOnGoogleAt));
      setGoogleCaseId(saved.googleCaseId || '');

      onSaved(review.id, saved);
      toast.success(
        saved.hideOnPublicPage
          ? 'Review flagged, hidden from your public page, and appeal prepared.'
          : 'Review flag & Google policy appeal saved.',
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to save review report');
    } finally {
      setBusy(false);
    }
  }

  async function clearFlag() {
    if (!review) return;
    setBusy(true);
    try {
      const res = await authFetch(`/api/reviews/${encodeURIComponent(review.id)}/report`, {
        method: 'DELETE',
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data?.error || 'Could not remove flag');
      }
      onSaved(review.id, null);
      toast.success('Review flag removed and restored to public testimonials.');
      onOpenChange(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not remove flag');
    } finally {
      setBusy(false);
    }
  }

  async function handleCopy(text: string, field: 'appeal' | 'community', label: string) {
    if (!text.trim()) return;
    try {
      await navigator.clipboard.writeText(text.trim());
      setCopiedField(field);
      toast.success(`${label} copied to clipboard`);
      setTimeout(() => setCopiedField(null), 2000);
    } catch {
      toast.error('Clipboard unavailable — select and copy manually.');
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[680px] max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <div className="flex items-center justify-between gap-2 pr-6">
            <DialogTitle className="flex items-center gap-2 text-base font-bold">
              <span className="inline-flex size-8 items-center justify-center rounded-lg bg-rose-50 text-rose-600 dark:bg-rose-950/60">
                <Flag className="size-4" />
              </span>
              Report &amp; Escalate Suspicious Review
            </DialogTitle>
            {existingFlag && <ReviewReportStatusBadge flagReport={existingFlag} />}
          </div>
          <DialogDescription className="text-xs">
            {review.authorName || 'Reviewer'} · {review.rating}★{' '}
            {review.comment ? `— "${review.comment.slice(0, 120)}${review.comment.length > 120 ? '…' : ''}"` : ''}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-1 text-xs">
          {/* Honest API Limitation Explainer */}
          <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50/90 p-3 text-amber-900 dark:border-amber-800/60 dark:bg-amber-950/30 dark:text-amber-200">
            <ShieldAlert className="size-4 shrink-0 text-amber-600 mt-0.5" />
            <p className="leading-relaxed">
              Google does not allow third-party apps to flag or delete Google reviews via API. BGOS
              protects your reputation by hiding the review from your public{' '}
              <span className="font-semibold">BGOS Business Page</span>, cross-checking your CRM
              for customer records, drafting your Google Policy appeal, and guiding you through
              Google&apos;s official escalation workflow.
            </p>
          </div>

          {/* CRM Record Verification Banner */}
          {crmSummary && (
            <div className="flex items-start gap-2.5 rounded-xl border border-blue-200 bg-blue-50/80 p-3 text-blue-900 dark:border-blue-800/60 dark:bg-blue-950/30 dark:text-blue-200">
              <Database className="size-4 shrink-0 text-blue-600 mt-0.5" />
              <p className="leading-relaxed font-medium">{crmSummary}</p>
            </div>
          )}

          {/* Step 1: Select Policy Violation & Evidence */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3.5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <p className="font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                <span className="inline-flex size-5 items-center justify-center rounded-full bg-slate-900 text-white text-[10px] font-bold">
                  1
                </span>
                Identify Google Policy Violation &amp; Hide Locally
              </p>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {REVIEW_REPORT_REASONS.map((rKey) => {
                const selected = reason === rKey;
                return (
                  <button
                    key={rKey}
                    type="button"
                    onClick={() => setReason(rKey)}
                    className={cn(
                      'px-2.5 py-1 rounded-full border text-[11px] font-semibold transition-colors',
                      selected
                        ? 'border-rose-600 bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
                        : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300',
                    )}
                  >
                    {REVIEW_REPORT_REASON_META[rKey].label}
                  </button>
                );
              })}
            </div>

            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {currentMeta.guidance}
            </p>

            <div className="space-y-1">
              <Label htmlFor="report-evidence" className="text-[11px] font-semibold">
                Owner Evidence / Notes (included in Google appeal &amp; community escalation)
              </Label>
              <Textarea
                id="report-evidence"
                rows={2}
                value={details}
                onChange={(e) => setDetails(e.target.value)}
                placeholder="e.g. No booking, job, or invoice exists under this name; reviewer appears affiliated with a competing business."
                className="text-xs resize-none"
              />
            </div>

            <div className="flex items-center justify-between rounded-lg bg-slate-50 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-800 px-3 py-2">
              <div className="pr-3">
                <p className="font-semibold text-slate-800 dark:text-slate-200">
                  Hide on public BGOS Business Page
                </p>
                <p className="text-[11px] text-slate-500">
                  Exclude this review from your public <code>/b/</code> testimonials widget.
                </p>
              </div>
              <Switch
                checked={hideOnPublicPage}
                onCheckedChange={setHideOnPublicPage}
              />
            </div>

            <Button
              type="button"
              disabled={busy}
              onClick={() => void saveReport({ regenerateAppeal: !appealText.trim() })}
              className="w-full h-9 text-xs font-bold bg-rose-600 hover:bg-rose-700 text-white gap-1.5"
            >
              {busy ? (
                <Loader2 className="size-3.5 animate-spin" />
              ) : (
                <Gavel className="size-3.5" />
              )}
              {existingFlag
                ? 'Save Updates & Refresh Appeal'
                : 'Flag Review, Check CRM & Draft Appeal'}
            </Button>
          </div>

          {/* Step 2 & 3: Google Maps Flag + Official Reviews Management Tool + Case ID */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3.5 space-y-3">
            <p className="font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
              <span className="inline-flex size-5 items-center justify-center rounded-full bg-slate-900 text-white text-[10px] font-bold">
                2
              </span>
              Flag on Google Maps &amp; Submit in Removal Workflow
            </p>

            <ol className="list-decimal list-inside space-y-1.5 text-[11px] text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-800/50 rounded-lg p-2.5">
              <li>
                Open the review on Google Maps, click <strong>⋮ (More) → Report review</strong>,
                and pick{' '}
                <strong className="text-slate-900 dark:text-white">
                  {currentMeta.googleMenuLabel}
                </strong>
                .
              </li>
              <li>
                Open Google&apos;s{' '}
                <strong>Reviews Management Tool</strong> and submit a formal removal request if it
                remains live.
              </li>
              <li>Paste your Google Support Case ID below to track status across syncs.</li>
            </ol>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => window.open(mapsSearchUrl, '_blank', 'noopener,noreferrer')}
                className="h-8 text-xs gap-1.5"
              >
                <ExternalLink className="size-3.5" />
                Open Google Maps
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={() =>
                  window.open(GOOGLE_REVIEW_REMOVAL_TOOL_URL, '_blank', 'noopener,noreferrer')
                }
                className="h-8 text-xs gap-1.5 bg-blue-600 hover:bg-blue-700 text-white font-semibold"
              >
                <ExternalLink className="size-3.5" />
                Open Google Removal Tool
              </Button>
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  const next = !flaggedOnGoogle;
                  setFlaggedOnGoogle(next);
                  void saveReport({ overrideFlaggedOnGoogle: next });
                }}
                className={cn(
                  'ml-auto inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-[11px] font-semibold transition-colors',
                  flaggedOnGoogle
                    ? 'border-emerald-300 bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900',
                )}
              >
                <CheckCircle2 className="size-3.5" />
                {flaggedOnGoogle ? 'Marked Flagged on Google' : 'Mark Flagged on Google'}
              </button>
            </div>

            {appealText.trim() && (
              <div className="space-y-1.5 pt-1">
                <div className="flex items-center justify-between">
                  <Label className="text-[11px] font-semibold">
                    Google Policy Appeal Statement
                  </Label>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void saveReport({ regenerateAppeal: true })}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-600 hover:underline"
                    >
                      <RefreshCw className="size-3" /> Regenerate
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleCopy(appealText, 'appeal', 'Appeal text')}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#009F50] hover:underline"
                    >
                      {copiedField === 'appeal' ? (
                        <Check className="size-3" />
                      ) : (
                        <Copy className="size-3" />
                      )}
                      {copiedField === 'appeal' ? 'Copied' : 'Copy'}
                    </button>
                  </div>
                </div>
                <Textarea
                  rows={4}
                  value={appealText}
                  onChange={(e) => setAppealText(e.target.value)}
                  className="text-xs bg-slate-50 dark:bg-slate-900"
                />
              </div>
            )}

            {/* Case ID & Tracking Status */}
            <div className="grid sm:grid-cols-12 gap-2.5 pt-1 items-end">
              <div className="sm:col-span-5 space-y-1">
                <Label htmlFor="google-case-id" className="text-[11px] font-semibold">
                  Google Support Case ID
                </Label>
                <Input
                  id="google-case-id"
                  value={googleCaseId}
                  onChange={(e) => setGoogleCaseId(e.target.value)}
                  placeholder="e.g. 4-8291000037123"
                  className="h-8 text-xs font-mono"
                />
              </div>
              <div className="sm:col-span-7 space-y-1">
                <Label className="text-[11px] font-semibold">Tracking Status</Label>
                <div className="grid grid-cols-3 gap-1.5">
                  {REVIEW_FLAG_STATUSES.map((st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setFlagStatus(st)}
                      className={cn(
                        'h-8 rounded-lg border text-[11px] font-semibold px-2 transition-colors truncate',
                        flagStatus === st
                          ? 'bg-slate-900 text-white border-slate-900 dark:bg-white dark:text-slate-900'
                          : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
                      )}
                    >
                      {FLAG_STATUS_LABELS[st]}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {existingFlag && (
              <div className="flex justify-end">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={() =>
                    void saveReport({
                      overrideStatus:
                        googleCaseId.trim() && flagStatus === 'flagged'
                          ? 'appealed_on_google'
                          : flagStatus,
                    })
                  }
                  className="h-7 text-[11px] font-semibold"
                >
                  Save Case ID &amp; Status
                </Button>
              </div>
            )}
          </div>

          {/* Step 3: 7-Day Escalation to GBP Help Community */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <p className="font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                <span className="inline-flex size-5 items-center justify-center rounded-full bg-slate-900 text-white text-[10px] font-bold">
                  3
                </span>
                7-Day Escalation (GBP Help Community)
              </p>
              {existingFlag && (
                <Badge
                  variant="secondary"
                  className={cn(
                    'text-[10px] font-semibold',
                    escalation.readyForCommunityEscalation
                      ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                      : 'bg-slate-100 text-slate-600',
                  )}
                >
                  {escalation.readyForCommunityEscalation
                    ? `${escalation.daysElapsed}d elapsed — ready for Product Expert escalation`
                    : `${escalation.daysRemaining}d remaining in standard 7-day wait`}
                </Badge>
              )}
            </div>

            <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
              If your appeal is denied or still live after <strong>7 days</strong>: open{' '}
              <strong>Google Business Profile Help</strong> → click{' '}
              <strong>Post to Help Community</strong> → describe your issue (
              <code>Report fake review</code>) → click <strong>Contact Us</strong> → select{' '}
              <strong>Remove review</strong> and attach your Case ID below.
            </p>

            {communityDraft.trim() && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <Label className="text-[11px] font-semibold">
                    Community Escalation Post Draft (ready to paste)
                  </Label>
                  <button
                    type="button"
                    onClick={() =>
                      void handleCopy(communityDraft, 'community', 'Community escalation post')
                    }
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#009F50] hover:underline"
                  >
                    {copiedField === 'community' ? (
                      <Check className="size-3" />
                    ) : (
                      <Copy className="size-3" />
                    )}
                    {copiedField === 'community' ? 'Copied' : 'Copy Post'}
                  </button>
                </div>
                <Textarea
                  readOnly
                  rows={4}
                  value={communityDraft}
                  className="text-[11px] font-mono bg-slate-50 dark:bg-slate-900"
                />
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() =>
                  window.open(GOOGLE_HELP_COMMUNITY_URL, '_blank', 'noopener,noreferrer')
                }
                className="h-8 text-xs gap-1.5"
              >
                <ExternalLink className="size-3.5" />
                Open GBP Help Community
              </Button>
            </div>
          </div>

          {/* Step 4: Diplomatic Public Reply & 5-Star Rating Recovery */}
          {(disputeReplyDraft.trim() || recovery) && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3.5 space-y-3">
              {disputeReplyDraft.trim() && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <p className="font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                      <MessageSquare className="size-3.5 text-[#009F50]" />
                      Diplomatic Public &quot;No-Record&quot; Reply
                    </p>
                    {onUseDisputeReply && (
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => {
                          onUseDisputeReply(review.id, disputeReplyDraft.trim());
                          onOpenChange(false);
                        }}
                        className="h-7 text-[11px] bg-[#009F50] hover:bg-[#008A45] text-white font-semibold gap-1"
                      >
                        <Sparkles className="size-3" />
                        Use in Reply Composer
                      </Button>
                    )}
                  </div>
                  <p className="text-[11.5px] leading-relaxed text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-800/50 rounded-lg p-2.5 border border-slate-200/70 dark:border-slate-800">
                    {disputeReplyDraft}
                  </p>
                </div>
              )}

              {recovery && recovery.neededFiveStarReviews > 0 && (
                <div className="rounded-lg bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200/80 dark:border-emerald-800/50 p-2.5 text-[11.5px] text-emerald-900 dark:text-emerald-200">
                  <strong>5★ Dilution Target:</strong> While Google reviews this report, gathering{' '}
                  <strong>{recovery.neededFiveStarReviews}</strong> consecutive 5★ reviews from
                  happy customers brings your {averageRating?.toFixed(1)}★ rating ({totalReviews}{' '}
                  total) up to <strong>{recovery.targetAverage.toFixed(1)}★</strong>.
                </div>
              )}
            </div>
          )}

          {existingFlag && (
            <div className="flex justify-between items-center pt-1">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={busy}
                onClick={() => void clearFlag()}
                className="h-8 text-xs text-slate-500 hover:text-rose-600 gap-1.5"
              >
                <Trash2 className="size-3.5" />
                Remove Flag &amp; Restore to Public Page
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => onOpenChange(false)}
                className="h-8 text-xs"
              >
                Done
              </Button>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
