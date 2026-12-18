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

const REASON_OPTIONS: Array<{ key: ReviewReportReason; label: string; desc: string }> = [
  { key: 'fake_never_visited', label: 'Fake / Never visited', desc: 'No record of this customer in bookings or CRM' },
  { key: 'conflict_of_interest', label: 'Competitor / Conflict', desc: 'Posted by a rival business or ex-employee' },
  { key: 'spam_off_topic', label: 'Spam / Off-topic', desc: 'Promotional links, bot text, or unrelated content' },
  { key: 'harassment_profanity', label: 'Harassment / Abuse', desc: 'Hate speech, threats, or personal attacks' },
  { key: 'other', label: 'Other policy issue', desc: 'Violates another Google Maps review policy' },
];

const STATUS_OPTIONS: Array<{ key: ReviewFlagStatus; label: string }> = [
  { key: 'flagged', label: 'Flagged' },
  { key: 'appealed_on_google', label: 'Appealed' },
  { key: 'resolved', label: 'Resolved' },
];

const STEP_LABELS = ['1. Reason', '2. Appeal', '3. Case & Escalate'];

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

  const [step, setStep] = useState<1 | 2 | 3>(1);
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
    setStep(flag?.googleCaseId ? 3 : flag?.appealText ? 2 : 1);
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
    silentAlert?: boolean;
  }): Promise<boolean> {
    if (!review) return false;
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
      if (!options?.silentAlert) {
        Alert.alert(
          'Saved',
          hideOnPublicPage
            ? 'Hidden from your public BGOS page and saved with your Google appeal draft.'
            : 'Your review report and Case ID have been saved.',
        );
      }
      return true;
    } catch (err: unknown) {
      Alert.alert('Report Failed', (err as Error).message || 'Could not save review report');
      return false;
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
      await Share.share({ message: text.trim(), title });
    } catch {}
  }

  async function openExternalUrl(url: string, fallbackTitle: string) {
    try {
      const can = await Linking.canOpenURL(url);
      if (can) await Linking.openURL(url);
      else Alert.alert(fallbackTitle, url);
    } catch {
      Alert.alert(fallbackTitle, url);
    }
  }

  const targetMapsUrl =
    review?.reviewUrl ||
    mapsUrl ||
    `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(businessName)}`;

  const progressPct = step === 1 ? '33%' : step === 2 ? '67%' : '100%';

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: 'rgba(15,23,42,0.55)', justifyContent: 'flex-end' }}>
        <View
          style={{
            backgroundColor: '#FFFFFF',
            borderTopLeftRadius: 24,
            borderTopRightRadius: 24,
            maxHeight: '92%',
            paddingTop: 18,
          }}
        >
          {/* Header */}
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              paddingHorizontal: 20,
              paddingBottom: 12,
            }}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 }}>
              <View
                style={{
                  width: 36,
                  height: 36,
                  borderRadius: 12,
                  backgroundColor: '#FEF2F2',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <MaterialIcons name="flag" size={19} color="#DC2626" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 16, fontWeight: '800', color: '#0F172A' }}>
                  Report Fake Review
                </Text>
                <Text style={{ fontSize: 12, color: '#64748B' }} numberOfLines={1}>
                  {review?.authorName || 'Reviewer'} · {review?.rating || 1}★
                </Text>
              </View>
            </View>
            <Pressable onPress={onClose} hitSlop={10}>
              <MaterialIcons name="close" size={22} color="#64748B" />
            </Pressable>
          </View>

          {/* Jotform-Style Progress Bar & Step Tabs */}
          <View style={{ paddingHorizontal: 20, paddingBottom: 14, borderBottomWidth: 1, borderBottomColor: '#E2E8F0', gap: 8 }}>
            <View style={{ height: 5, borderRadius: 99, backgroundColor: '#F1F5F9', overflow: 'hidden' }}>
              <View style={{ height: '100%', width: progressPct, backgroundColor: '#009F50', borderRadius: 99 }} />
            </View>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 6 }}>
              {STEP_LABELS.map((label, idx) => {
                const sNum = (idx + 1) as 1 | 2 | 3;
                const active = step === sNum;
                const done = step > sNum;
                return (
                  <Pressable
                    key={label}
                    onPress={() => setStep(sNum)}
                    style={{
                      flex: 1,
                      paddingVertical: 6,
                      borderRadius: 8,
                      alignItems: 'center',
                      backgroundColor: active ? '#ECFDF5' : done ? '#F8FAFC' : '#FFFFFF',
                      borderWidth: 1,
                      borderColor: active ? '#86EFAC' : '#E2E8F0',
                    }}
                  >
                    <Text
                      style={{
                        fontSize: 11,
                        fontWeight: active ? '800' : '600',
                        color: active ? '#047857' : done ? '#0F172A' : '#64748B',
                      }}
                    >
                      {label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>

          <ScrollView contentContainerStyle={{ padding: 20, gap: 14 }} keyboardShouldPersistTaps="handled">
            {/* ── STEP 1: SELECT REASON ── */}
            {step === 1 && (
              <>
                <Text style={{ fontSize: 15, fontWeight: '800', color: '#0F172A' }}>
                  Why does this review violate Google policy?
                </Text>

                <View style={{ gap: 8 }}>
                  {REASON_OPTIONS.map((opt) => {
                    const selected = reason === opt.key;
                    return (
                      <Pressable
                        key={opt.key}
                        onPress={() => setReason(opt.key)}
                        style={{
                          flexDirection: 'row',
                          alignItems: 'center',
                          gap: 12,
                          padding: 13,
                          borderRadius: 14,
                          borderWidth: 1.5,
                          borderColor: selected ? '#009F50' : '#E2E8F0',
                          backgroundColor: selected ? '#F0FDF4' : '#FFFFFF',
                        }}
                      >
                        <View
                          style={{
                            width: 20,
                            height: 20,
                            borderRadius: 10,
                            borderWidth: 2,
                            borderColor: selected ? '#009F50' : '#CBD5E1',
                            alignItems: 'center',
                            justifyContent: 'center',
                          }}
                        >
                          {selected && <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: '#009F50' }} />}
                        </View>
                        <View style={{ flex: 1 }}>
                          <Text style={{ fontSize: 13.5, fontWeight: '700', color: '#0F172A' }}>{opt.label}</Text>
                          <Text style={{ fontSize: 11.5, color: '#64748B', marginTop: 2 }}>{opt.desc}</Text>
                        </View>
                      </Pressable>
                    );
                  })}
                </View>

                <View style={{ gap: 6 }}>
                  <Text style={{ fontSize: 12.5, fontWeight: '700', color: '#334155' }}>
                    Optional Evidence / Context
                  </Text>
                  <TextInput
                    value={details}
                    onChangeText={setDetails}
                    multiline
                    numberOfLines={3}
                    placeholder="e.g. Checked bookings & call logs — no customer with this name ever visited."
                    placeholderTextColor="#94A3B8"
                    style={{
                      minHeight: 76,
                      borderWidth: 1,
                      borderColor: '#CBD5E1',
                      borderRadius: 12,
                      padding: 12,
                      fontSize: 13,
                      color: '#0F172A',
                      textAlignVertical: 'top',
                      backgroundColor: '#F8FAFC',
                    }}
                  />
                </View>

                <View
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: 12,
                    borderRadius: 12,
                    backgroundColor: '#F8FAFC',
                    borderWidth: 1,
                    borderColor: '#E2E8F0',
                  }}
                >
                  <View style={{ flex: 1, paddingRight: 10 }}>
                    <Text style={{ fontSize: 13, fontWeight: '700', color: '#0F172A' }}>
                      Hide on BGOS Business Page
                    </Text>
                    <Text style={{ fontSize: 11, color: '#64748B' }}>
                      Immediately hides this review from your public site while Google reviews it.
                    </Text>
                  </View>
                  <Switch
                    value={hideOnPublicPage}
                    onValueChange={setHideOnPublicPage}
                    trackColor={{ false: '#CBD5E1', true: '#86EFAC' }}
                    thumbColor={hideOnPublicPage ? '#009F50' : '#F8FAFC'}
                  />
                </View>
              </>
            )}

            {/* ── STEP 2: REPORT ON GOOGLE & AI APPEAL ── */}
            {step === 2 && (
              <>
                {crmSummary && (
                  <View
                    style={{
                      backgroundColor: '#EFF6FF',
                      borderWidth: 1,
                      borderColor: '#BFDBFE',
                      borderRadius: 12,
                      padding: 12,
                      flexDirection: 'row',
                      gap: 8,
                    }}
                  >
                    <MaterialIcons name="fact-check" size={18} color="#2563EB" />
                    <Text style={{ flex: 1, fontSize: 12, color: '#1E3A8A', fontWeight: '600' }}>
                      {crmSummary}
                    </Text>
                  </View>
                )}

                <View style={{ borderRadius: 14, borderWidth: 1, borderColor: '#E2E8F0', padding: 14, gap: 10 }}>
                  <Text style={{ fontSize: 13.5, fontWeight: '800', color: '#0F172A' }}>
                    Submit Flag on Google ({reasonMeta.googleMenuLabel})
                  </Text>
                  <Text style={{ fontSize: 12, color: '#64748B', lineHeight: 17 }}>
                    Google does not allow apps to delete reviews directly. Tap below to report on Google Maps &amp; open Google&apos;s Removal Tool.
                  </Text>
                  <View style={{ flexDirection: 'row', gap: 8 }}>
                    <Pressable
                      onPress={() => void openExternalUrl(targetMapsUrl, 'Open Google Maps')}
                      style={{
                        flex: 1,
                        paddingVertical: 10,
                        borderRadius: 10,
                        backgroundColor: '#0F172A',
                        alignItems: 'center',
                      }}
                    >
                      <Text style={{ fontSize: 12, fontWeight: '700', color: '#FFFFFF' }}>
                        1. Flag on Maps
                      </Text>
                    </Pressable>
                    <Pressable
                      onPress={() => void openExternalUrl(GOOGLE_REVIEW_REMOVAL_TOOL_URL, 'Google Removal Tool')}
                      style={{
                        flex: 1,
                        paddingVertical: 10,
                        borderRadius: 10,
                        backgroundColor: '#DC2626',
                        alignItems: 'center',
                      }}
                    >
                      <Text style={{ fontSize: 12, fontWeight: '700', color: '#FFFFFF' }}>
                        2. Removal Tool
                      </Text>
                    </Pressable>
                  </View>
                </View>

                <View style={{ borderRadius: 14, borderWidth: 1, borderColor: '#E2E8F0', padding: 14, gap: 8 }}>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                    <Text style={{ fontSize: 13.5, fontWeight: '800', color: '#0F172A' }}>
                      AI Policy Appeal Draft
                    </Text>
                    <Pressable onPress={() => void handleShareText(appealText, 'Google Review Appeal')}>
                      <Text style={{ fontSize: 12, fontWeight: '700', color: '#009F50' }}>Copy / Share</Text>
                    </Pressable>
                  </View>
                  <TextInput
                    value={appealText}
                    onChangeText={setAppealText}
                    multiline
                    numberOfLines={4}
                    style={{
                      minHeight: 90,
                      borderWidth: 1,
                      borderColor: '#CBD5E1',
                      borderRadius: 10,
                      padding: 10,
                      fontSize: 12,
                      color: '#0F172A',
                      backgroundColor: '#F8FAFC',
                      textAlignVertical: 'top',
                    }}
                  />
                </View>

                {review && disputeReplyDraft ? (
                  <View style={{ borderRadius: 14, borderWidth: 1, borderColor: '#E2E8F0', padding: 14, gap: 8 }}>
                    <Text style={{ fontSize: 13, fontWeight: '800', color: '#0F172A' }}>
                      Calm Public Dispute Reply
                    </Text>
                    <Text style={{ fontSize: 12, color: '#475569', lineHeight: 17 }}>
                      {disputeReplyDraft}
                    </Text>
                    <Pressable
                      onPress={() => {
                        onUseDisputeReply(review, disputeReplyDraft);
                        onClose();
                      }}
                      style={{
                        paddingVertical: 9,
                        borderRadius: 10,
                        backgroundColor: '#ECFDF5',
                        borderWidth: 1,
                        borderColor: '#86EFAC',
                        alignItems: 'center',
                      }}
                    >
                      <Text style={{ fontSize: 12, fontWeight: '700', color: '#047857' }}>
                        Use This Public Reply
                      </Text>
                    </Pressable>
                  </View>
                ) : null}
              </>
            )}

            {/* ── STEP 3: CASE ID & ESCALATE ── */}
            {step === 3 && (
              <>
                <View style={{ gap: 6 }}>
                  <Text style={{ fontSize: 13, fontWeight: '800', color: '#0F172A' }}>
                    Google Case ID (Optional)
                  </Text>
                  <TextInput
                    value={googleCaseId}
                    onChangeText={setGoogleCaseId}
                    placeholder="e.g. 4-1234000038912"
                    placeholderTextColor="#94A3B8"
                    style={{
                      borderWidth: 1,
                      borderColor: '#CBD5E1',
                      borderRadius: 12,
                      paddingHorizontal: 12,
                      paddingVertical: 10,
                      fontSize: 13.5,
                      color: '#0F172A',
                      backgroundColor: '#F8FAFC',
                    }}
                  />
                </View>

                <View style={{ gap: 8 }}>
                  <Text style={{ fontSize: 13, fontWeight: '800', color: '#0F172A' }}>
                    Report Status
                  </Text>
                  <View style={{ flexDirection: 'row', gap: 8 }}>
                    {STATUS_OPTIONS.map((st) => {
                      const active = flagStatus === st.key;
                      return (
                        <Pressable
                          key={st.key}
                          onPress={() => setFlagStatus(st.key)}
                          style={{
                            flex: 1,
                            paddingVertical: 9,
                            borderRadius: 10,
                            borderWidth: 1,
                            borderColor: active ? '#009F50' : '#E2E8F0',
                            backgroundColor: active ? '#ECFDF5' : '#FFFFFF',
                            alignItems: 'center',
                          }}
                        >
                          <Text style={{ fontSize: 12, fontWeight: '700', color: active ? '#047857' : '#475569' }}>
                            {st.label}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                </View>

                <View style={{ borderRadius: 14, borderWidth: 1, borderColor: '#E2E8F0', padding: 14, gap: 8 }}>
                  <Text style={{ fontSize: 13.5, fontWeight: '800', color: '#0F172A' }}>
                    Escalate to Google Help Community
                  </Text>
                  <Text style={{ fontSize: 12, color: '#64748B', lineHeight: 17 }}>
                    {escalation.readyForCommunityEscalation
                      ? 'Eligible for escalation! Share the pre-drafted thread below with your Case ID.'
                      : 'If Google denies your appeal after ~7 days, post in the Help Community with your Case ID.'}
                  </Text>
                  <View style={{ flexDirection: 'row', gap: 8 }}>
                    {communityDraft ? (
                      <Pressable
                        onPress={() => void handleShareText(communityDraft, 'Help Community Escalation')}
                        style={{
                          flex: 1,
                          paddingVertical: 9,
                          borderRadius: 10,
                          borderWidth: 1,
                          borderColor: '#CBD5E1',
                          alignItems: 'center',
                        }}
                      >
                        <Text style={{ fontSize: 12, fontWeight: '700', color: '#0F172A' }}>
                          Copy Escalation Draft
                        </Text>
                      </Pressable>
                    ) : null}
                    <Pressable
                      onPress={() => void openExternalUrl(GOOGLE_HELP_COMMUNITY_URL, 'Google Help Community')}
                      style={{
                        flex: 1,
                        paddingVertical: 9,
                        borderRadius: 10,
                        backgroundColor: '#2563EB',
                        alignItems: 'center',
                      }}
                    >
                      <Text style={{ fontSize: 12, fontWeight: '700', color: '#FFFFFF' }}>
                        Open Community
                      </Text>
                    </Pressable>
                  </View>
                </View>

                {recovery && (
                  <View style={{ borderRadius: 12, backgroundColor: '#F0FDF4', borderWidth: 1, borderColor: '#BBF7D0', padding: 12 }}>
                    <Text style={{ fontSize: 12, color: '#166534', fontWeight: '700' }}>
                      Rating Recovery Tip: ~{recovery.neededFiveStarReviews} new 5★ reviews will offset this {review?.rating || 1}★ review.
                    </Text>
                  </View>
                )}

                {existingFlag && (
                  <Pressable onPress={() => void handleClearFlag()} style={{ alignItems: 'center', paddingVertical: 6 }}>
                    <Text style={{ fontSize: 12, fontWeight: '700', color: '#DC2626' }}>
                      Remove Report Flag
                    </Text>
                  </Pressable>
                )}
              </>
            )}
          </ScrollView>

          {/* Sticky Bottom Wizard Bar */}
          <View
            style={{
              flexDirection: 'row',
              gap: 10,
              paddingHorizontal: 20,
              paddingTop: 12,
              paddingBottom: 24,
              borderTopWidth: 1,
              borderTopColor: '#E2E8F0',
              backgroundColor: '#FFFFFF',
            }}
          >
            {step > 1 ? (
              <Pressable
                onPress={() => setStep((s) => (s === 3 ? 2 : 1))}
                style={{
                  paddingHorizontal: 18,
                  paddingVertical: 13,
                  borderRadius: 12,
                  borderWidth: 1,
                  borderColor: '#CBD5E1',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Text style={{ fontSize: 13.5, fontWeight: '700', color: '#334155' }}>Back</Text>
              </Pressable>
            ) : null}

            <Pressable
              disabled={busy}
              onPress={async () => {
                if (step === 1) {
                  const ok = await handleSaveReport({ silentAlert: true });
                  if (ok) setStep(2);
                } else if (step === 2) {
                  setStep(3);
                } else {
                  const ok = await handleSaveReport();
                  if (ok) onClose();
                }
              }}
              style={{
                flex: 1,
                paddingVertical: 13,
                borderRadius: 12,
                backgroundColor: '#009F50',
                alignItems: 'center',
                justifyContent: 'center',
                flexDirection: 'row',
                gap: 6,
                opacity: busy ? 0.65 : 1,
              }}
            >
              {busy ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <Text style={{ fontSize: 14, fontWeight: '800', color: '#FFFFFF' }}>
                  {step === 1
                    ? 'Next: Generate AI Appeal →'
                    : step === 2
                      ? 'Next: Track Case ID →'
                      : 'Save & Finish'}
                </Text>
              )}
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}
