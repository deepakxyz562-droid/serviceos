import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Linking,
  Modal,
  Pressable,
  ScrollView,
  Share,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import {
  GOOGLE_HELP_COMMUNITY_URL,
  GOOGLE_REVIEW_REMOVAL_TOOL_URL,
  REVIEW_REPORT_REASON_META,
  calculateFiveStarRecoveryCount,
  getEscalationEligibility,
  parseReviewFlagReport,
} from '../../../../shared/review-report';
import { apiRequest } from '../../lib/api';
import type {
  Review,
  ReviewFlagReport,
  ReviewFlagStatus,
  ReviewReportReason,
} from './types';

const REASON_OPTIONS: Array<{ key: ReviewReportReason; label: string }> = [
  { key: 'fake_never_visited', label: 'Fake / Never visited' },
  { key: 'conflict_of_interest', label: 'Competitor / Conflict' },
  { key: 'spam_off_topic', label: 'Spam / Off-topic' },
  { key: 'harassment_profanity', label: 'Harassment / Abuse' },
  { key: 'other', label: 'Other policy issue' },
];

const STATUS_OPTIONS: Array<{ key: ReviewFlagStatus; label: string }> = [
  { key: 'flagged', label: 'Flagged' },
  { key: 'appealed_on_google', label: 'Appealed' },
  { key: 'resolved', label: 'Resolved' },
];

export function parseClientFlagReport(review: Review | null | undefined): ReviewFlagReport | null {
  if (!review) return null;
  if (review.flagReport && typeof review.flagReport === 'object') {
    return review.flagReport;
  }
  return parseReviewFlagReport(review.responseJson);
}

interface ReviewReportSheetProps {
  visible: boolean;
  review: Review | null;
  businessName: string;
  mapsUrl?: string | null;
  averageRating?: number | null;
  totalReviews?: number;
  onClose: () => void;
  onSaved: () => Promise<void> | void;
  onUseDisputeReply: (review: Review, replyText: string) => void;
}

export function ReviewReportSheet({
  visible,
  review,
  businessName,
  mapsUrl,
  averageRating,
  totalReviews,
  onClose,
  onSaved,
  onUseDisputeReply,
}: ReviewReportSheetProps) {
  const existingFlag = parseClientFlagReport(review);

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

  useEffect(() => {
    if (!visible || !review) return;
    const flag = parseClientFlagReport(review);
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
  }, [visible, review]);

  const reasonMeta = REVIEW_REPORT_REASON_META[reason];
  const escalation = getEscalationEligibility(existingFlag);
  const recovery =
    review && review.rating <= 2 && typeof totalReviews === 'number' && totalReviews > 0
      ? calculateFiveStarRecoveryCount({ currentAverage: averageRating, totalReviews })
      : null;

  async function handleSaveReport(options?: {
    regenerateAppeal?: boolean;
    overrideStatus?: ReviewFlagStatus;
    overrideFlaggedOnGoogle?: boolean;
  }) {
    if (!review) return;
    setBusy(true);
    try {
      const nextStatus = options?.overrideStatus ?? flagStatus;
      const nextFlaggedOnGoogle = options?.overrideFlaggedOnGoogle ?? flaggedOnGoogle;
      const res = await apiRequest<{
        ok: boolean;
        flagReport: ReviewFlagReport;
        googleRemovalToolUrl?: string;
      }>(`/api/reviews/${encodeURIComponent(review.id)}/report`, {
        method: 'POST',
        body: {
          reason,
          flagStatus: nextStatus,
          details,
          hideOnPublicPage,
          googleCaseId: googleCaseId.trim() || null,
          flaggedOnGoogle: nextFlaggedOnGoogle,
          appealText: options?.regenerateAppeal ? undefined : appealText.trim() || undefined,
          regenerateAppeal: Boolean(options?.regenerateAppeal) || !appealText.trim(),
        },
      });
      if (res?.flagReport) {
        setFlagStatus(res.flagReport.flagStatus);
        setAppealText(res.flagReport.appealText || '');
        setDisputeReplyDraft(res.flagReport.disputeReplyDraft || '');
        setCommunityDraft(res.flagReport.communityEscalationDraft || '');
        setCrmSummary(res.flagReport.crmEvidenceSummary || null);
        setFlaggedOnGoogle(Boolean(res.flagReport.flaggedOnGoogleAt));
        setGoogleCaseId(res.flagReport.googleCaseId || '');
      }
      await onSaved();
      Alert.alert(
        'Review Report Updated',
        hideOnPublicPage
          ? 'Saved locally (hidden from your public BGOS Business Page). Follow Steps 1–3 below to submit and track your removal request with Google.'
          : 'Your report, Case ID, and Google policy appeal draft have been saved.',
      );
    } catch (err: unknown) {
      Alert.alert('Report Failed', (err as Error).message || 'Could not save review report');
    } finally {
      setBusy(false);
    }
  }

  async function handleClearFlag() {
    if (!review) return;
    setBusy(true);
    try {
      await apiRequest(`/api/reviews/${encodeURIComponent(review.id)}/report`, {
        method: 'DELETE',
      });
      await onSaved();
      onClose();
    } catch (err: unknown) {
      Alert.alert('Clear Failed', (err as Error).message || 'Could not clear review report');
    } finally {
      setBusy(false);
    }
  }

  async function handleShareText(text: string, title: string) {
    if (!text.trim()) return;
    try {
      await Share.share({
        message: text.trim(),
        title,
      });
    } catch {}
  }

  async function openExternalUrl(url: string, fallbackTitle: string) {
    try {
      const can = await Linking.canOpenURL(url);
      if (can) {
        await Linking.openURL(url);
      } else {
        Alert.alert(fallbackTitle, url);
      }
    } catch {
      Alert.alert(fallbackTitle, url);
    }
  }

  const targetMapsUrl =
    review?.reviewUrl ||
    mapsUrl ||
    `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(businessName)}`;

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View
        style={{
          flex: 1,
          backgroundColor: 'rgba(15,23,42,0.55)',
          justifyContent: 'flex-end',
        }}
      >
        <View
          style={{
            backgroundColor: '#FFFFFF',
            borderTopLeftRadius: 24,
            borderTopRightRadius: 24,
            maxHeight: '92%',
            paddingTop: 18,
            paddingBottom: 26,
          }}
        >
          {/* Sheet Header */}
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              paddingHorizontal: 20,
              paddingBottom: 14,
              borderBottomWidth: 1,
              borderBottomColor: '#E2E8F0',
            }}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 }}>
              <View
                style={{
                  width: 34,
                  height: 34,
                  borderRadius: 10,
                  backgroundColor: '#FEF2F2',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <MaterialIcons name="flag" size={18} color="#DC2626" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 16, fontWeight: '800', color: '#0F172A' }}>
                  Report &amp; Escalate Fake Review
                </Text>
                <Text style={{ fontSize: 11.5, color: '#64748B' }} numberOfLines={1}>
                  {review?.authorName || 'Reviewer'} · {review?.rating || 1}★
                </Text>
              </View>
            </View>
            <Pressable onPress={onClose} hitSlop={10}>
              <MaterialIcons name="close" size={22} color="#64748B" />
            </Pressable>
          </View>

          <ScrollView contentContainerStyle={{ padding: 20, gap: 16 }}>
            {/* Honest Policy Explainer */}
            <View
              style={{
                backgroundColor: '#FFFBEB',
                borderWidth: 1,
                borderColor: '#FDE68A',
                borderRadius: 12,
                padding: 12,
                flexDirection: 'row',
                gap: 8,
                alignItems: 'flex-start',
              }}
            >
              <MaterialIcons name="shield" size={18} color="#D97706" style={{ marginTop: 1 }} />
              <Text style={{ flex: 1, fontSize: 12, lineHeight: 17, color: '#92400E' }}>
                Google does not permit apps to delete reviews directly via API. Flagging hides this
                review on your BGOS Business Page, checks CRM records, drafts your appeal, and
                guides you through Google&apos;s removal &amp; escalation flow.
              </Text>
            </View>

            {/* CRM Evidence Banner */}
            {crmSummary ? (
              <View
                style={{
                  backgroundColor: '#EFF6FF',
                  borderWidth: 1,
                  borderColor: '#BFDBFE',
                  borderRadius: 12,
                  padding: 12,
                  flexDirection: 'row',
                  gap: 8,
                  alignItems: 'flex-start',
                }}
              >
                <MaterialIcons name="fact-check" size={18} color="#2563EB" style={{ marginTop: 1 }} />
                <Text style={{ flex: 1, fontSize: 12, lineHeight: 17, color: '#1E3A8A', fontWeight: '600' }}>
                  {crmSummary}
                </Text>
              </View>
            ) : null}

            {/* Step 1 Guide Checklist */}
            <View
              style={{
                backgroundColor: '#F8FAFC',
                borderRadius: 14,
                padding: 14,
                borderWidth: 1,
                borderColor: '#E2E8F0',
                gap: 10,
              }}
            >
              <Text style={{ fontSize: 12.5, fontWeight: '800', color: '#0F172A' }}>
                Step 1 · Flag Directly on Google Maps
              </Text>
              <Text style={{ fontSize: 12, lineHeight: 17, color: '#475569' }}>
                Open the review on Google Maps → tap <Text style={{ fontWeight: '800' }}>⋮ → Report review</Text> and choose:{' '}
                <Text style={{ fontWeight: '800', color: '#0F172A' }}>
                  {reasonMeta.googleMenuLabel}
                </Text>
                .
              </Text>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <Pressable
                  onPress={() => void openExternalUrl(targetMapsUrl, 'Google Maps')}
                  style={{
                    flex: 1,
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 6,
                    paddingVertical: 9,
                    borderRadius: 10,
                    backgroundColor: '#FFFFFF',
                    borderWidth: 1,
                    borderColor: '#CBD5E1',
                  }}
                >
                  <MaterialIcons name="map" size={15} color="#0F172A" />
                  <Text style={{ fontSize: 12, fontWeight: '700', color: '#0F172A' }}>
                    Open Google Maps
                  </Text>
                </Pressable>

                <Pressable
                  disabled={busy}
                  onPress={() => {
                    const next = !flaggedOnGoogle;
                    setFlaggedOnGoogle(next);
                    void handleSaveReport({ overrideFlaggedOnGoogle: next });
                  }}
                  style={{
                    flex: 1.2,
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 6,
                    paddingVertical: 9,
                    borderRadius: 10,
                    backgroundColor: flaggedOnGoogle ? '#ECFDF5' : '#FFFFFF',
                    borderWidth: 1,
                    borderColor: flaggedOnGoogle ? '#34D399' : '#CBD5E1',
                  }}
                >
                  <MaterialIcons
                    name={flaggedOnGoogle ? 'check-box' : 'check-box-outline-blank'}
                    size={16}
                    color={flaggedOnGoogle ? '#059669' : '#64748B'}
                  />
                  <Text
                    style={{
                      fontSize: 11.5,
                      fontWeight: '700',
                      color: flaggedOnGoogle ? '#047857' : '#475569',
                    }}
                  >
                    {flaggedOnGoogle ? 'Flagged on Maps' : 'Mark Flagged'}
                  </Text>
                </Pressable>
              </View>
            </View>

            {/* Reason Selector */}
            <View style={{ gap: 8 }}>
              <Text style={{ fontSize: 13, fontWeight: '700', color: '#0F172A' }}>
                Step 2 · Policy Violation &amp; Evidence
              </Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                {REASON_OPTIONS.map((opt) => {
                  const selected = reason === opt.key;
                  return (
                    <Pressable
                      key={opt.key}
                      onPress={() => setReason(opt.key)}
                      style={{
                        paddingHorizontal: 12,
                        paddingVertical: 7,
                        borderRadius: 20,
                        borderWidth: 1.5,
                        borderColor: selected ? '#DC2626' : '#E2E8F0',
                        backgroundColor: selected ? '#FEF2F2' : '#FFFFFF',
                      }}
                    >
                      <Text
                        style={{
                          fontSize: 12,
                          fontWeight: '700',
                          color: selected ? '#B91C1C' : '#475569',
                        }}
                      >
                        {opt.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
              <Text style={{ fontSize: 11.5, color: '#64748B', lineHeight: 16 }}>
                {reasonMeta.guidance}
              </Text>
            </View>

            {/* Owner Evidence Note */}
            <View style={{ gap: 6 }}>
              <Text style={{ fontSize: 12.5, fontWeight: '700', color: '#0F172A' }}>
                Evidence / Notes for Google Appeal
              </Text>
              <TextInput
                multiline
                value={details}
                onChangeText={setDetails}
                placeholder="e.g. No booking or invoice exists under this name; suspected competitor account."
                placeholderTextColor="#94A3B8"
                style={{
                  borderWidth: 1,
                  borderColor: '#CBD5E1',
                  borderRadius: 12,
                  padding: 12,
                  minHeight: 74,
                  fontSize: 13,
                  color: '#0F172A',
                  textAlignVertical: 'top',
                  backgroundColor: '#F8FAFC',
                }}
              />
            </View>

            {/* Status & Google Case ID */}
            <View style={{ gap: 8 }}>
              <Text style={{ fontSize: 13, fontWeight: '700', color: '#0F172A' }}>
                Step 3 · Status &amp; Google Case ID
              </Text>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                {STATUS_OPTIONS.map((st) => {
                  const selected = flagStatus === st.key;
                  return (
                    <Pressable
                      key={st.key}
                      onPress={() => setFlagStatus(st.key)}
                      style={{
                        flex: 1,
                        paddingVertical: 8,
                        borderRadius: 10,
                        alignItems: 'center',
                        borderWidth: 1,
                        borderColor: selected ? '#0F172A' : '#E2E8F0',
                        backgroundColor: selected ? '#0F172A' : '#F8FAFC',
                      }}
                    >
                      <Text
                        style={{
                          fontSize: 11.5,
                          fontWeight: '700',
                          color: selected ? '#FFFFFF' : '#475569',
                        }}
                      >
                        {st.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              <TextInput
                value={googleCaseId}
                onChangeText={setGoogleCaseId}
                placeholder="Google Case ID (e.g. 4-8291000037123)"
                placeholderTextColor="#94A3B8"
                style={{
                  borderWidth: 1,
                  borderColor: '#CBD5E1',
                  borderRadius: 10,
                  paddingHorizontal: 12,
                  paddingVertical: 9,
                  fontSize: 12.5,
                  color: '#0F172A',
                  backgroundColor: '#F8FAFC',
                }}
              />
            </View>

            {/* Hide on BGOS Public Page Switch */}
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                backgroundColor: '#F8FAFC',
                borderRadius: 12,
                padding: 12,
                borderWidth: 1,
                borderColor: '#E2E8F0',
              }}
            >
              <View style={{ flex: 1, paddingRight: 12 }}>
                <Text style={{ fontSize: 13, fontWeight: '700', color: '#0F172A' }}>
                  Hide from BGOS Business Page
                </Text>
                <Text style={{ fontSize: 11.5, color: '#64748B', marginTop: 2 }}>
                  Exclude this suspicious review from your public `/b/` testimonials section.
                </Text>
              </View>
              <Switch
                value={hideOnPublicPage}
                onValueChange={setHideOnPublicPage}
                trackColor={{ false: '#CBD5E1', true: '#DC2626' }}
                thumbColor="#FFFFFF"
              />
            </View>

            {/* Primary Save & Generate Appeal Button */}
            <Pressable
              disabled={busy}
              onPress={() => void handleSaveReport({ regenerateAppeal: !appealText.trim() })}
              style={{
                backgroundColor: '#DC2626',
                borderRadius: 12,
                paddingVertical: 13,
                alignItems: 'center',
                justifyContent: 'center',
                flexDirection: 'row',
                gap: 8,
                opacity: busy ? 0.65 : 1,
              }}
            >
              {busy ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <>
                  <MaterialIcons name="gavel" size={18} color="#FFFFFF" />
                  <Text style={{ color: '#FFFFFF', fontSize: 14, fontWeight: '800' }}>
                    {existingFlag ? 'Update Report, Case ID & Appeal' : 'Flag Review & Draft Appeal'}
                  </Text>
                </>
              )}
            </Pressable>

            {/* Appeal Statement + Google Workflow + Dispute Reply CTA */}
            {appealText.trim() ? (
              <View
                style={{
                  backgroundColor: '#F8FAFC',
                  borderRadius: 14,
                  padding: 14,
                  borderWidth: 1,
                  borderColor: '#E2E8F0',
                  gap: 10,
                }}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                  <Text style={{ fontSize: 12.5, fontWeight: '800', color: '#0F172A' }}>
                    Google Policy Appeal Statement
                  </Text>
                  <Pressable onPress={() => void handleSaveReport({ regenerateAppeal: true })} disabled={busy}>
                    <Text style={{ fontSize: 11.5, fontWeight: '700', color: '#2563EB' }}>
                      Regenerate
                    </Text>
                  </Pressable>
                </View>

                <Text selectable style={{ fontSize: 12.5, lineHeight: 19, color: '#334155' }}>
                  {appealText}
                </Text>

                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <Pressable
                    onPress={() =>
                      void handleShareText(
                        appealText,
                        `Google Review Removal Appeal — ${businessName}`,
                      )
                    }
                    style={{
                      flex: 1,
                      flexDirection: 'row',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: 6,
                      paddingVertical: 10,
                      borderRadius: 10,
                      backgroundColor: '#FFFFFF',
                      borderWidth: 1,
                      borderColor: '#CBD5E1',
                    }}
                  >
                    <MaterialIcons name="ios-share" size={16} color="#0F172A" />
                    <Text style={{ fontSize: 12, fontWeight: '700', color: '#0F172A' }}>
                      Copy / Share Appeal
                    </Text>
                  </Pressable>
                  <Pressable
                    onPress={() =>
                      void openExternalUrl(
                        existingFlag?.googleRemovalToolUrl || GOOGLE_REVIEW_REMOVAL_TOOL_URL,
                        'Google Removal Tool',
                      )
                    }
                    style={{
                      flex: 1.2,
                      flexDirection: 'row',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: 6,
                      paddingVertical: 10,
                      borderRadius: 10,
                      backgroundColor: '#1D4ED8',
                    }}
                  >
                    <MaterialIcons name="open-in-new" size={15} color="#FFFFFF" />
                    <Text style={{ fontSize: 12, fontWeight: '700', color: '#FFFFFF' }}>
                      Open Google Tool
                    </Text>
                  </Pressable>
                </View>

                {disputeReplyDraft.trim() && review ? (
                  <Pressable
                    onPress={() => {
                      onUseDisputeReply(review, disputeReplyDraft.trim());
                      onClose();
                    }}
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: 6,
                      paddingVertical: 11,
                      borderRadius: 10,
                      backgroundColor: '#009F50',
                    }}
                  >
                    <MaterialIcons name="chat-bubble-outline" size={15} color="#FFFFFF" />
                    <Text style={{ fontSize: 12.5, fontWeight: '700', color: '#FFFFFF' }}>
                      Draft Diplomatic &quot;No-Record&quot; Reply
                    </Text>
                  </Pressable>
                ) : null}
              </View>
            ) : null}

            {/* Step 4: 7-Day Escalation to GBP Help Community */}
            <View
              style={{
                backgroundColor: '#F8FAFC',
                borderRadius: 14,
                padding: 14,
                borderWidth: 1,
                borderColor: '#E2E8F0',
                gap: 10,
              }}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                <Text style={{ fontSize: 12.5, fontWeight: '800', color: '#0F172A' }}>
                  Step 4 · 7-Day Help Community Escalation
                </Text>
                {existingFlag ? (
                  <View
                    style={{
                      paddingHorizontal: 8,
                      paddingVertical: 3,
                      borderRadius: 999,
                      backgroundColor: escalation.readyForCommunityEscalation ? '#ECFDF5' : '#E2E8F0',
                    }}
                  >
                    <Text
                      style={{
                        fontSize: 10.5,
                        fontWeight: '700',
                        color: escalation.readyForCommunityEscalation ? '#047857' : '#475569',
                      }}
                    >
                      {escalation.readyForCommunityEscalation
                        ? `${escalation.daysElapsed}d · Ready`
                        : `${escalation.daysRemaining}d left`}
                    </Text>
                  </View>
                ) : null}
              </View>

              <Text style={{ fontSize: 11.5, lineHeight: 16, color: '#475569' }}>
                If rejected or still live after 7 days: tap Post to Help Community → describe issue as{' '}
                <Text style={{ fontWeight: '700', color: '#0F172A' }}>&quot;Report fake review&quot;</Text>{' '}
                → Contact Us →{' '}
                <Text style={{ fontWeight: '700', color: '#0F172A' }}>&quot;Remove review&quot;</Text>{' '}
                with your Case ID.
              </Text>

              {communityDraft.trim() ? (
                <Text selectable style={{ fontSize: 11.5, lineHeight: 17, color: '#334155', backgroundColor: '#FFFFFF', padding: 10, borderRadius: 10, borderWidth: 1, borderColor: '#E2E8F0' }}>
                  {communityDraft}
                </Text>
              ) : null}

              <View style={{ flexDirection: 'row', gap: 8 }}>
                {communityDraft.trim() ? (
                  <Pressable
                    onPress={() =>
                      void handleShareText(
                        communityDraft,
                        `GBP Community Escalation — ${businessName}`,
                      )
                    }
                    style={{
                      flex: 1,
                      flexDirection: 'row',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: 6,
                      paddingVertical: 9,
                      borderRadius: 10,
                      backgroundColor: '#FFFFFF',
                      borderWidth: 1,
                      borderColor: '#CBD5E1',
                    }}
                  >
                    <MaterialIcons name="content-copy" size={14} color="#0F172A" />
                    <Text style={{ fontSize: 11.5, fontWeight: '700', color: '#0F172A' }}>
                      Share Post
                    </Text>
                  </Pressable>
                ) : null}
                <Pressable
                  onPress={() =>
                    void openExternalUrl(GOOGLE_HELP_COMMUNITY_URL, 'GBP Help Community')
                  }
                  style={{
                    flex: 1.2,
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 6,
                    paddingVertical: 9,
                    borderRadius: 10,
                    backgroundColor: '#FFFFFF',
                    borderWidth: 1,
                    borderColor: '#CBD5E1',
                  }}
                >
                  <MaterialIcons name="forum" size={14} color="#0F172A" />
                  <Text style={{ fontSize: 11.5, fontWeight: '700', color: '#0F172A' }}>
                    Open Help Community
                  </Text>
                </Pressable>
              </View>
            </View>

            {/* 5-Star Recovery Calculator */}
            {recovery && recovery.neededFiveStarReviews > 0 ? (
              <View
                style={{
                  backgroundColor: '#ECFDF5',
                  borderWidth: 1,
                  borderColor: '#A7F3D0',
                  borderRadius: 12,
                  padding: 12,
                }}
              >
                <Text style={{ fontSize: 12, lineHeight: 17, color: '#065F46' }}>
                  <Text style={{ fontWeight: '800' }}>5★ Recovery Target:</Text> Getting{' '}
                  <Text style={{ fontWeight: '800' }}>{recovery.neededFiveStarReviews}</Text> new 5★
                  reviews lifts your {averageRating?.toFixed(1)}★ rating ({totalReviews} reviews) to{' '}
                  <Text style={{ fontWeight: '800' }}>{recovery.targetAverage.toFixed(1)}★</Text>.
                </Text>
              </View>
            ) : null}

            {existingFlag ? (
              <Pressable
                disabled={busy}
                onPress={() => void handleClearFlag()}
                style={{
                  alignItems: 'center',
                  paddingVertical: 10,
                }}
              >
                <Text style={{ fontSize: 12.5, fontWeight: '700', color: '#64748B' }}>
                  Remove Flag &amp; Restore to Public Page
                </Text>
              </Pressable>
            ) : null}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}
