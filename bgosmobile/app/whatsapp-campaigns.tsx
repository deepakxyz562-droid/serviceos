import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Linking,
  Modal,
  Pressable,
  ScrollView,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import { useRouter } from 'expo-router';
import { MaterialIcons } from '@expo/vector-icons';
import { Screen, Card, Action, Badge, ErrorNotice, Loading, ui, colors } from '../src/components/ui';
import { apiRequest } from '../src/lib/api';
import { uploadFileToStorage } from '../src/lib/upload';
import { useResource } from '../src/hooks/use-resource';
import { withProtectedRoute } from '../src/components/navigation/protected-route';
import type { BgosWorkspace } from '../src/types/bgos-contracts';

interface MarketingOccasionItem {
  id: string;
  title: string;
  tagline: string;
  seasonOrDate: string;
  category: 'festival' | 'seasonal' | 'recurring' | 'holiday';
  targetAudience: 'past_customers' | 'inactive_60_days' | 'all_leads';
  suggestedDiscount: string;
  suggestedCta: string;
}

interface AudienceRecipient {
  id: string;
  name: string;
  firstName: string;
  phone: string;
  email: string | null;
  source: 'customer' | 'lead';
  alreadySent?: boolean;
  alreadySentInGroup?: boolean;
  lastSentAt?: string | null;
  personalizedMessage?: string;
  waUrl?: string;
}

interface CustomerGroupItem {
  key: string;
  id: string;
  name: string;
  count: number;
  color?: string;
  icon?: string;
  type?: string;
  lastCampaignTitle?: string | null;
  lastSentAt?: string | null;
  sentCount?: number;
}

interface SentMessageLogItem {
  id: string;
  campaignId: string;
  campaignName: string;
  audienceKey: string;
  audienceLabel: string;
  recipientPhone: string;
  phoneTail: string;
  recipientName: string;
  status: string;
  sentAt: string | null;
  error: string | null;
  createdAt: string;
}

interface SentCampaignSummary {
  id: string;
  name: string;
  audienceKey: string;
  audienceLabel: string;
  status: string;
  totalRecipients: number;
  sentCount: number;
  failedCount: number;
  createdAt: string;
}

interface AudiencePreviewResponse {
  success: boolean;
  audience: string;
  counts: Record<string, number>;
  totalInAudience?: number;
  alreadySentCount?: number;
  unsentCount?: number;
  segmentStats?: Record<string, { lastCampaignTitle: string; lastSentAt: string; sentCount: number }>;
  groups?: CustomerGroupItem[];
  whatsappConnected: boolean;
  whatsappReason?: string | null;
  approvedTemplates: Array<{ id: string; name: string; bodyText?: string | null }>;
  recipients: AudienceRecipient[];
  sentCampaigns?: SentCampaignSummary[];
  sentMessages?: SentMessageLogItem[];
}

function formatRelativeSentTime(iso?: string | null): string {
  if (!iso) return '';
  const diffMs = Date.now() - new Date(iso).getTime();
  if (!Number.isFinite(diffMs) || diffMs < 0) return 'Just now';
  const mins = Math.floor(diffMs / 60000);
  if (mins < 60) return `${Math.max(1, mins)}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  return `${days}d ago`;
}

const AUDIENCE_LABELS: Array<{
  key: 'inactive_60_days' | 'past_customers' | 'all_leads';
  label: string;
  subtitle: string;
}> = [
  {
    key: 'inactive_60_days',
    label: 'Inactive 60d+',
    subtitle: 'Previous customers to win back',
  },
  {
    key: 'past_customers',
    label: 'Past Customers',
    subtitle: 'All repeat clients',
  },
  {
    key: 'all_leads',
    label: 'New Leads',
    subtitle: 'Open enquiries',
  },
];

function WhatsAppCampaignsScreen() {
  const router = useRouter();
  const workspaceRes = useResource<BgosWorkspace>('/api/bgos/workspace');
  const canUseRepeatCampaigns = Boolean(workspaceRes.data?.features?.whatsappRepeatCampaigns);
  const occasionsRes = useResource<{ occasions: MarketingOccasionItem[] }>(
    '/api/marketing/occasions',
    0,
    canUseRepeatCampaigns,
  );

  const [selectedOccasionId, setSelectedOccasionId] = useState<string>('we-miss-you-re-engagement');
  const [tone, setTone] = useState<'english' | 'hinglish'>('hinglish');
  const [customOffer, setCustomOffer] = useState('');
  const [brochureUrl, setBrochureUrl] = useState('');
  const [hasInitializedBrochure, setHasInitializedBrochure] = useState(false);
  const [audience, setAudience] = useState<string>('inactive_60_days');
  const [activeTab, setActiveTab] = useState<'campaign' | 'groups' | 'sent'>('campaign');
  const [skipAlreadySent, setSkipAlreadySent] = useState(true);
  const [sentGroupFilter, setSentGroupFilter] = useState<string>('all');
  const [sentStatusFilter, setSentStatusFilter] = useState<'all' | 'sent' | 'failed'>('all');
  const [sentSearch, setSentSearch] = useState('');
  const [createGroupModalOpen, setCreateGroupModalOpen] = useState(false);
  const [newGroupName, setNewGroupName] = useState('');
  const [creatingGroup, setCreatingGroup] = useState(false);
  const [manageGroupTarget, setManageGroupTarget] = useState<CustomerGroupItem | null>(null);
  const [manageCandidates, setManageCandidates] = useState<Array<{ key: string; name: string; phone: string; email?: string | null; source: 'lead' | 'customer' }>>([]);
  const [selectedMemberKeys, setSelectedMemberKeys] = useState<string[]>([]);
  const [loadingCandidates, setLoadingCandidates] = useState(false);
  const [addingMembers, setAddingMembers] = useState(false);
  const [candidateSearch, setCandidateSearch] = useState('');

  useEffect(() => {
    const savedBrochure = workspaceRes.data?.links?.brochure;
    if (!hasInitializedBrochure && savedBrochure) {
      setBrochureUrl(savedBrochure);
      setHasInitializedBrochure(true);
    }
  }, [workspaceRes.data?.links?.brochure, hasInitializedBrochure]);

  const [campaignTitle, setCampaignTitle] = useState('Customer Comeback & Seasonal Offer');
  const [whatsappMessage, setWhatsappMessage] = useState(
    'Hi {FirstName}! 👋 Long weekend aa raha hai — aapke liye special priority slot aur return offer ready hai. Reply karein to book instantly!',
  );
  const [posterUrl, setPosterUrl] = useState<string | null>(null);
  const [savedCampaignId, setSavedCampaignId] = useState<string | null>(null);

  const [generating, setGenerating] = useState(false);
  const [sending, setSending] = useState(false);
  const [uploadingPdf, setUploadingPdf] = useState(false);
  const [uploadedPdfName, setUploadedPdfName] = useState<string | null>(null);
  const [savingAutoWelcome, setSavingAutoWelcome] = useState(false);
  const [loadingAudience, setLoadingAudience] = useState(false);
  const [audienceData, setAudienceData] = useState<AudiencePreviewResponse | null>(null);
  const [selectedTemplateName, setSelectedTemplateName] = useState<string>('');
  const [preparedRecipients, setPreparedRecipients] = useState<AudienceRecipient[]>([]);
  const [error, setError] = useState<string | null>(null);

  const loadAudience = useCallback(async (seg: string) => {
    setLoadingAudience(true);
    try {
      const res = await apiRequest<AudiencePreviewResponse>(
        `/api/marketing/occasions/send?audience=${encodeURIComponent(seg)}`,
      );
      setAudienceData(res);
      if (res.approvedTemplates?.length && !selectedTemplateName) {
        setSelectedTemplateName(res.approvedTemplates[0].name);
      }
    } catch (e) {
      setError((e as Error).message || 'Could not load audience groups');
    } finally {
      setLoadingAudience(false);
    }
  }, [selectedTemplateName]);

  const handleCreateGroup = async () => {
    const trimmed = newGroupName.trim();
    if (!trimmed) {
      Alert.alert('Group Name Required', 'Please enter a name for the new customer group.');
      return;
    }
    setCreatingGroup(true);
    try {
      const res = await apiRequest<{ data?: { id: string; name: string } }>('/api/groups', {
        method: 'POST',
        body: { name: trimmed, type: 'manual' },
      });
      const newId = res?.data?.id;
      setNewGroupName('');
      setCreateGroupModalOpen(false);
      if (newId) {
        setAudience(`group:${newId}`);
        setPreparedRecipients([]);
        await loadAudience(`group:${newId}`);
        Alert.alert('Group Created', `Customer Group "${trimmed}" created! You can now send campaigns to this group.`);
      } else {
        await loadAudience(audience);
      }
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Failed to create group');
    } finally {
      setCreatingGroup(false);
    }
  };

  const openManageGroupMembers = async (grp: CustomerGroupItem) => {
    setManageGroupTarget(grp);
    setSelectedMemberKeys([]);
    setCandidateSearch('');
    setLoadingCandidates(true);
    try {
      const [leadsRes, custsRes] = await Promise.all([
        apiRequest<{ leads?: Array<{ id: string; name?: string; phone?: string; email?: string | null }> }>('/api/leads?limit=80').catch(() => ({ leads: [] })),
        apiRequest<{ customers?: Array<{ id: string; name?: string; phone?: string; email?: string | null }> }>('/api/customers?limit=80').catch(() => ({ customers: [] })),
      ]);
      const seenPhones = new Set<string>();
      const list: Array<{ key: string; name: string; phone: string; email?: string | null; source: 'lead' | 'customer' }> = [];
      for (const c of custsRes?.customers || []) {
        const digits = (c.phone || '').replace(/\D/g, '').slice(-10);
        if (!c.phone || digits.length < 7 || seenPhones.has(digits)) continue;
        seenPhones.add(digits);
        list.push({ key: `c:${c.id}`, name: c.name || c.phone, phone: c.phone, email: c.email, source: 'customer' });
      }
      for (const l of leadsRes?.leads || []) {
        const digits = (l.phone || '').replace(/\D/g, '').slice(-10);
        if (!l.phone || digits.length < 7 || seenPhones.has(digits)) continue;
        seenPhones.add(digits);
        list.push({ key: `l:${l.id}`, name: l.name || l.phone, phone: l.phone, email: l.email, source: 'lead' });
      }
      setManageCandidates(list);
    } finally {
      setLoadingCandidates(false);
    }
  };

  const handleAddMembersToGroup = async () => {
    if (!manageGroupTarget || selectedMemberKeys.length === 0) return;
    setAddingMembers(true);
    try {
      const members = manageCandidates
        .filter((c) => selectedMemberKeys.includes(c.key))
        .map((c) => ({ name: c.name, phone: c.phone, email: c.email || null, source: c.source }));
      await apiRequest(`/api/groups/${manageGroupTarget.id}/contacts`, {
        method: 'POST',
        body: { members },
      });
      setManageGroupTarget(null);
      setSelectedMemberKeys([]);
      await loadAudience(`group:${manageGroupTarget.id}`);
      Alert.alert('Members Added', `Added ${members.length} contacts to "${manageGroupTarget.name}".`);
    } catch (err: unknown) {
      Alert.alert('Failed', err instanceof Error ? err.message : 'Could not add members to group.');
    } finally {
      setAddingMembers(false);
    }
  };

  useEffect(() => {
    if (!canUseRepeatCampaigns) return;
    void loadAudience(audience);
  }, [audience, canUseRepeatCampaigns, loadAudience]);

  useEffect(() => {
    const list = occasionsRes.data?.occasions || [];
    if (list.length > 0 && !list.some((o) => o.id === selectedOccasionId)) {
      setSelectedOccasionId(list[0].id);
    }
  }, [occasionsRes.data, selectedOccasionId]);

  const activeOccasion = (occasionsRes.data?.occasions || []).find((o) => o.id === selectedOccasionId);

  async function handleGenerateDraft(withImage: boolean) {
    setGenerating(true);
    setError(null);
    setPreparedRecipients([]);
    try {
      const res = await apiRequest<{
        draft: {
          campaignTitle: string;
          whatsappMessage: string;
          posterUrl?: string | null;
          targetAudience?: 'all_leads' | 'past_customers' | 'inactive_60_days';
        };
        savedCampaignId?: string | null;
      }>('/api/marketing/occasions', {
        method: 'POST',
        body: {
          occasionId: selectedOccasionId,
          tone,
          customOffer: customOffer.trim() || undefined,
          generateImage: withImage,
          saveCampaign: true,
        },
      });
      if (res?.draft) {
        setCampaignTitle(res.draft.campaignTitle || campaignTitle);
        setWhatsappMessage(res.draft.whatsappMessage || whatsappMessage);
        if (res.draft.posterUrl) setPosterUrl(res.draft.posterUrl);
        if (res.draft.targetAudience) setAudience(res.draft.targetAudience);
      }
      if (res?.savedCampaignId) {
        setSavedCampaignId(res.savedCampaignId);
      }
    } catch (e) {
      setError((e as Error).message || 'Failed to generate campaign draft');
    } finally {
      setGenerating(false);
    }
  }

  async function handlePickBrochurePdf() {
    try {
      setUploadingPdf(true);
      const res = await DocumentPicker.getDocumentAsync({
        type: ['application/pdf'],
        copyToCacheDirectory: true,
      });
      if (res.canceled || !res.assets || res.assets.length === 0) return;
      const file = res.assets[0];
      const uploadedUrl = await uploadFileToStorage(
        {
          uri: file.uri,
          name: file.name || 'brochure.pdf',
          mimeType: file.mimeType || 'application/pdf',
          fileSize: typeof file.size === 'number' ? file.size : undefined,
          file: (file as any).file,
        },
        { folder: 'brochures', visibility: 'public' },
      );
      setBrochureUrl(uploadedUrl);
      setUploadedPdfName(file.name || 'brochure.pdf');
      await apiRequest('/api/bgos/workspace', {
        method: 'PATCH',
        body: { brochureUrl: uploadedUrl },
      });
      void workspaceRes.refresh();
      Alert.alert('Brochure Saved', `"${file.name || 'Brochure.pdf'}" is ready to attach in WhatsApp campaigns.`);
    } catch (err: any) {
      Alert.alert('Upload Failed', err?.message || 'Could not upload PDF brochure. Please try again.');
    } finally {
      setUploadingPdf(false);
    }
  }

  async function toggleLeadAutoWelcome(enabled: boolean) {
    setSavingAutoWelcome(true);
    try {
      await apiRequest('/api/bgos/workspace', {
        method: 'PATCH',
        body: { leadAutoWelcome: { enabled } },
      });
      await workspaceRes.refresh();
    } catch (e: any) {
      Alert.alert('Save Failed', e?.message || 'Could not update new-lead auto welcome.');
    } finally {
      setSavingAutoWelcome(false);
    }
  }

  async function handleDispatch(mode: 'whatsapp_api' | 'prepare_share') {
    if (!whatsappMessage.trim()) {
      Alert.alert('Message required', 'Enter a WhatsApp message before sending.');
      return;
    }
    setSending(true);
    setError(null);
    try {
      const res = await apiRequest<{
        mode: 'whatsapp_api' | 'prepare_share';
        campaignId?: string | null;
        totalRecipients: number;
        skippedAlreadySent?: number;
        sentCount?: number;
        failedCount?: number;
        errors?: string[];
        recipients?: AudienceRecipient[];
      }>('/api/marketing/occasions/send', {
        method: 'POST',
        body: {
          audience,
          message: whatsappMessage.trim(),
          title: campaignTitle.trim() || 'WhatsApp Repeat Campaign',
          posterUrl,
          brochureUrl: brochureUrl.trim() || null,
          templateName: mode === 'whatsapp_api' && selectedTemplateName ? selectedTemplateName : undefined,
          sendVia: mode,
          campaignId: savedCampaignId,
          skipAlreadySent,
        },
      });

      if (res.campaignId) {
        setSavedCampaignId(res.campaignId);
      }

      if (mode === 'whatsapp_api') {
        const errHint = res.errors?.length ? `\n\nSample issue: ${res.errors[0]}` : '';
        const skippedHint = res.skippedAlreadySent ? `\nAlready sent (filtered): ${res.skippedAlreadySent}` : '';
        Alert.alert(
          'WhatsApp Dispatch Complete',
          `Sent: ${res.sentCount ?? 0} of ${res.totalRecipients}${res.failedCount ? `\nFailed: ${res.failedCount}` : ''}${skippedHint}${errHint}`,
        );
        await loadAudience(audience);
      } else {
        setPreparedRecipients(res.recipients || []);
        if ((res.recipients || []).length === 0) {
          Alert.alert(
            res.skippedAlreadySent ? 'All Numbers Already Sent' : 'No Contacts Found',
            res.skippedAlreadySent
              ? `All ${res.skippedAlreadySent} numbers in this group are already in your Sent log. Toggle off "Filter already-sent numbers" if you want to resend.`
              : 'No contacts with phone numbers matched this customer group yet. Add leads or customers with WhatsApp numbers first.',
          );
        }
      }
    } catch (e) {
      Alert.alert('Campaign Error', (e as Error).message || 'Could not prepare or send campaign');
    } finally {
      setSending(false);
    }
  }

  async function markManualShareSent(r: AudienceRecipient) {
    if (r.waUrl) {
      await Linking.openURL(r.waUrl).catch(() => {});
    }
    try {
      await apiRequest('/api/marketing/occasions/send', {
        method: 'PATCH',
        body: {
          campaignId: savedCampaignId,
          recipientPhone: r.phone,
          recipientName: r.name,
          audience,
          title: campaignTitle.trim() || 'WhatsApp 1-Tap Broadcast',
          status: 'sent',
        },
      });
      setPreparedRecipients((prev) => prev.filter((item) => item.id !== r.id));
      await loadAudience(audience);
    } catch {
      // Non-fatal
    }
  }

  const occasions = occasionsRes.data?.occasions || [];
  const counts = audienceData?.counts || { all_leads: 0, past_customers: 0, inactive_60_days: 0 };
  const totalInAudience = audienceData?.totalInAudience ?? (counts[audience] ?? 0);
  const alreadySentCount = audienceData?.alreadySentCount ?? 0;
  const unsentCount = audienceData?.unsentCount ?? Math.max(0, totalInAudience - alreadySentCount);
  const targetableCount = skipAlreadySent ? unsentCount : totalInAudience;
  const allSentMessages = audienceData?.sentMessages || [];
  const totalSentLoggedCount = allSentMessages.filter((m) => m.status === 'sent' || m.status === 'delivered' || m.status === 'read').length;
  const filteredSentMessages = allSentMessages.filter((m) => {
    if (sentGroupFilter !== 'all' && m.audienceKey !== sentGroupFilter) return false;
    if (sentStatusFilter === 'sent' && !['sent', 'delivered', 'read'].includes(m.status)) return false;
    if (sentStatusFilter === 'failed' && m.status !== 'failed') return false;
    if (sentSearch.trim()) {
      const q = sentSearch.trim().toLowerCase();
      return (
        m.recipientName.toLowerCase().includes(q) ||
        m.recipientPhone.toLowerCase().includes(q) ||
        m.audienceLabel.toLowerCase().includes(q) ||
        m.campaignName.toLowerCase().includes(q)
      );
    }
    return true;
  });

  if (workspaceRes.loading && !workspaceRes.data) {
    return (
      <Screen title="WhatsApp Repeat Campaigns" subtitle="Business Plan Exclusive" showBack>
        <Loading />
      </Screen>
    );
  }

  if (!canUseRepeatCampaigns) {
    return (
      <Screen
        title="WhatsApp Repeat Campaigns"
        subtitle="Available exclusively on the Business plan."
        showBack
        onRefresh={() => void workspaceRes.refresh()}
      >
        <Card style={{ gap: 12, padding: 18 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <View
              style={{
                width: 40,
                height: 40,
                borderRadius: 12,
                backgroundColor: '#FEF3C7',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <MaterialIcons name="lock" size={20} color="#B45309" />
            </View>
            <View style={{ flex: 1 }}>
              <Badge accent label="Business Plan Feature" />
              <Text style={[ui.heading, { marginTop: 4 }]}>Upgrade to Unlock Repeat Campaigns</Text>
            </View>
          </View>
          <Text style={[ui.caption, { lineHeight: 19 }]}>
            WhatsApp Repeat Campaigns, Hinglish festival offers, and 60-day customer comeback blasts are included exclusively on the Business plan (not included on Trial, Starter, or Growth).
          </Text>
          <Action
            label="View Business Plan"
            icon="workspace-premium"
            onPress={() => router.push('/my-plan')}
          />
        </Card>
      </Screen>
    );
  }

  return (
    <Screen
      title="WhatsApp Repeat Campaigns"
      subtitle="Occasion offers, Hinglish drafts & customer comeback blasts."
      showBack
      onRefresh={() => {
        void occasionsRes.refresh();
        void loadAudience(audience);
      }}
    >
      <ErrorNotice message={error || occasionsRes.error} retry={() => void occasionsRes.refresh()} />

      {/* Enterprise 3-Tab Workspace: Campaign | Groups | Sent */}
      <View
        style={{
          flexDirection: 'row',
          gap: 6,
          backgroundColor: '#F1F5F9',
          padding: 4,
          borderRadius: 12,
        }}
      >
        {(
          [
            { key: 'campaign', label: 'Campaign', icon: 'campaign' as const },
            {
              key: 'groups',
              label: `Groups (${audienceData?.groups?.length ?? 0})`,
              icon: 'folder' as const,
            },
            {
              key: 'sent',
              label: `Sent (${totalSentLoggedCount})`,
              icon: 'mark-chat-read' as const,
            },
          ] as const
        ).map((tab) => {
          const active = activeTab === tab.key;
          return (
            <Pressable
              key={tab.key}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
              onPress={() => setActiveTab(tab.key)}
              style={{
                flex: 1,
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 5,
                paddingVertical: 8,
                paddingHorizontal: 6,
                borderRadius: 9,
                backgroundColor: active ? '#FFFFFF' : 'transparent',
                shadowColor: active ? '#0F172A' : 'transparent',
                shadowOffset: { width: 0, height: 1 },
                shadowOpacity: active ? 0.06 : 0,
                shadowRadius: 2,
                elevation: active ? 1 : 0,
              }}
            >
              <MaterialIcons
                name={tab.icon}
                size={15}
                color={active ? colors.brandDark : colors.muted}
              />
              <Text
                numberOfLines={1}
                style={{
                  fontSize: 12,
                  fontWeight: active ? '800' : '700',
                  color: active ? colors.ink : colors.muted,
                }}
              >
                {tab.label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {activeTab === 'campaign' ? (
        <>
          {occasionsRes.loading ? <Loading /> : null}

          {/* 1. Occasion & Comeback Cards */}
      <Card style={{ gap: 10 }}>
        <View style={[ui.row, { justifyContent: 'space-between' }]}>
          <Text style={ui.heading}>1. Pick an Occasion or Comeback</Text>
          <Badge accent label={`${occasions.length} Ideas`} />
        </View>
        <Text style={ui.caption}>
          Re-engage past customers around upcoming festivals, weekends, or 60-day inactivity windows.
        </Text>

        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingVertical: 2 }}>
          {occasions.map((occ) => {
            const active = occ.id === selectedOccasionId;
            return (
              <Pressable
                key={occ.id}
                onPress={() => {
                  setSelectedOccasionId(occ.id);
                  setAudience(occ.targetAudience);
                  setPreparedRecipients([]);
                }}
                style={{
                  width: 205,
                  borderRadius: 12,
                  padding: 11,
                  borderWidth: 1.5,
                  borderColor: active ? colors.brand : colors.line,
                  backgroundColor: active ? colors.brandSoft : '#FFFFFF',
                  gap: 4,
                }}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 4 }}>
                  <Text style={{ fontSize: 10, fontWeight: '800', color: active ? colors.brandDark : colors.muted }}>
                    {occ.seasonOrDate}
                  </Text>
                  <Text
                    style={{
                      fontSize: 9.5,
                      fontWeight: '800',
                      color: occ.category === 'recurring' ? '#B45309' : '#0284C7',
                      textTransform: 'uppercase',
                    }}
                  >
                    {occ.category}
                  </Text>
                </View>
                <Text numberOfLines={2} style={{ fontSize: 13, fontWeight: '800', color: colors.ink }}>
                  {occ.title}
                </Text>
                <Text numberOfLines={2} style={{ fontSize: 11, color: colors.muted, lineHeight: 15 }}>
                  {occ.suggestedDiscount}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
      </Card>

      {/* 2. Hinglish / English AI Copy & Poster Builder */}
      <Card style={{ gap: 10 }}>
        <View style={[ui.row, { justifyContent: 'space-between' }]}>
          <Text style={ui.heading}>2. Customize Offer &amp; Language</Text>
          <View style={{ flexDirection: 'row', gap: 6 }}>
            {(['hinglish', 'english'] as const).map((t) => {
              const active = tone === t;
              return (
                <Pressable
                  key={t}
                  onPress={() => setTone(t)}
                  style={{
                    paddingHorizontal: 10,
                    paddingVertical: 5,
                    borderRadius: 12,
                    borderWidth: 1,
                    borderColor: active ? colors.brand : colors.line,
                    backgroundColor: active ? colors.brandSoft : '#FFFFFF',
                  }}
                >
                  <Text style={{ fontSize: 11, fontWeight: '800', color: active ? colors.brandDark : colors.muted }}>
                    {t === 'hinglish' ? 'Hinglish' : 'English'}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>

        <TextInput
          value={customOffer}
          onChangeText={setCustomOffer}
          placeholder={`Offer / discount (default: ${activeOccasion?.suggestedDiscount || '20% OFF'})`}
          placeholderTextColor={colors.muted}
          style={ui.input}
        />

        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Pressable
            disabled={generating}
            onPress={() => void handleGenerateDraft(false)}
            style={{
              flex: 1,
              backgroundColor: '#F0FDF4',
              borderWidth: 1,
              borderColor: '#BBF7D0',
              borderRadius: 10,
              paddingVertical: 10,
              alignItems: 'center',
              justifyContent: 'center',
              flexDirection: 'row',
              gap: 6,
              opacity: generating ? 0.6 : 1,
            }}
          >
            {generating ? (
              <ActivityIndicator size="small" color={colors.brand} />
            ) : (
              <MaterialIcons name="auto-awesome" size={16} color={colors.brand} />
            )}
            <Text style={{ fontSize: 12, fontWeight: '800', color: colors.brandDark }}>
              {generating ? 'Drafting…' : 'AI Draft Copy'}
            </Text>
          </Pressable>

          <Pressable
            disabled={generating}
            onPress={() => void handleGenerateDraft(true)}
            style={{
              flex: 1,
              backgroundColor: colors.brand,
              borderRadius: 10,
              paddingVertical: 10,
              alignItems: 'center',
              justifyContent: 'center',
              flexDirection: 'row',
              gap: 6,
              opacity: generating ? 0.6 : 1,
            }}
          >
            <MaterialIcons name="image" size={16} color="#FFFFFF" />
            <Text style={{ fontSize: 12, fontWeight: '800', color: '#FFFFFF' }}>
              Copy + AI Poster
            </Text>
          </Pressable>
        </View>

        {posterUrl ? (
          <Image
            source={{ uri: posterUrl }}
            style={{ width: '100%', height: 180, borderRadius: 12, backgroundColor: '#F1F5F9' }}
            resizeMode="cover"
          />
        ) : null}

        <Text style={{ fontSize: 11, fontWeight: '700', color: colors.muted }}>
          WhatsApp Message (`{'{FirstName}'}` auto-fills each customer’s name):
        </Text>
        <TextInput
          multiline
          numberOfLines={4}
          value={whatsappMessage}
          onChangeText={setWhatsappMessage}
          placeholder="Write or edit your WhatsApp comeback message..."
          placeholderTextColor={colors.muted}
          style={[ui.input, { minHeight: 95, textAlignVertical: 'top', paddingTop: 10 }]}
        />

        <View style={{ gap: 6 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <Text style={{ fontSize: 11, fontWeight: '700', color: colors.muted }}>
              Brochure PDF or Booking Link Attachment
            </Text>
            <Pressable
              disabled={uploadingPdf}
              onPress={() => void handlePickBrochurePdf()}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 4,
                paddingHorizontal: 10,
                paddingVertical: 5,
                borderRadius: 999,
                backgroundColor: colors.brandSoft,
                borderWidth: 1,
                borderColor: colors.brand,
              }}
            >
              {uploadingPdf ? (
                <ActivityIndicator size="small" color={colors.brandDark} />
              ) : (
                <MaterialIcons name="upload-file" size={14} color={colors.brandDark} />
              )}
              <Text style={{ fontSize: 11, fontWeight: '800', color: colors.brandDark }}>
                {brochureUrl ? 'Replace PDF' : 'Upload PDF'}
              </Text>
            </Pressable>
          </View>
          {uploadedPdfName || brochureUrl.toLowerCase().endsWith('.pdf') ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: '#F0FDF4', paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8, borderWidth: 1, borderColor: '#BBF7D0' }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1 }}>
                <MaterialIcons name="picture-as-pdf" size={15} color="#15803D" />
                <Text numberOfLines={1} style={{ fontSize: 11, fontWeight: '700', color: '#15803D', flex: 1 }}>
                  {uploadedPdfName || 'Brochure PDF ready for WhatsApp attachment'}
                </Text>
              </View>
              <Pressable onPress={() => { setBrochureUrl(''); setUploadedPdfName(null); }}>
                <Text style={{ fontSize: 11, fontWeight: '800', color: '#B91C1C' }}>Clear</Text>
              </Pressable>
            </View>
          ) : null}
          <TextInput
            value={brochureUrl}
            onChangeText={setBrochureUrl}
            placeholder="Optional Brochure PDF / Booking Page URL to attach"
            placeholderTextColor={colors.muted}
            autoCapitalize="none"
            style={ui.input}
          />
        </View>
      </Card>

      {/* Auto-Welcome Trigger for Newly Added Leads */}
      <Card style={{ gap: 8 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 13.5, fontWeight: '800', color: colors.ink }}>
              Auto-Welcome New Leads on WhatsApp
            </Text>
            <Text style={{ fontSize: 11.5, color: colors.muted, lineHeight: 16 }}>
              Instantly greets new leads with Brochure &amp; Book buttons — AI Chat Agent handles replies automatically.
            </Text>
          </View>
          <Switch
            value={Boolean(workspaceRes.data?.automations?.leadAutoWelcome?.enabled)}
            disabled={savingAutoWelcome}
            onValueChange={(val) => void toggleLeadAutoWelcome(val)}
          />
        </View>
      </Card>

      {/* 3. Customer Group & Send */}
      <Card style={{ gap: 10 }}>
        <View style={[ui.row, { justifyContent: 'space-between', alignItems: 'center' }]}>
          <Text style={ui.heading}>3. Target Audience / Customer Group</Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            {loadingAudience ? <ActivityIndicator size="small" color={colors.brand} /> : null}
            <Pressable
              accessibilityRole="button"
              onPress={() => setCreateGroupModalOpen(true)}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 4,
                paddingHorizontal: 8,
                paddingVertical: 4,
                borderRadius: 8,
                backgroundColor: '#ECFDF5',
                borderWidth: 1,
                borderColor: '#A7F3D0',
              }}
            >
              <MaterialIcons name="add" size={14} color="#059669" />
              <Text style={{ fontSize: 11, fontWeight: '800', color: '#059669' }}>+ New Group</Text>
            </Pressable>
          </View>
        </View>

        <View style={{ flexDirection: 'row', gap: 6 }}>
          {AUDIENCE_LABELS.map((seg) => {
            const active = audience === seg.key;
            const count = counts[seg.key] ?? 0;
            const segStat = audienceData?.segmentStats?.[seg.key];
            return (
              <Pressable
                key={seg.key}
                onPress={() => {
                  setAudience(seg.key);
                  setPreparedRecipients([]);
                }}
                style={{
                  flex: 1,
                  padding: 9,
                  borderRadius: 10,
                  borderWidth: 1.5,
                  borderColor: active ? colors.brand : colors.line,
                  backgroundColor: active ? colors.brandSoft : '#FFFFFF',
                  gap: 2,
                }}
              >
                <Text numberOfLines={1} style={{ fontSize: 11.5, fontWeight: '800', color: active ? colors.brandDark : colors.ink }}>
                  {seg.label} ({count})
                </Text>
                <Text numberOfLines={2} style={{ fontSize: 9.5, color: colors.muted }}>
                  {segStat ? `✓ Sent ${formatRelativeSentTime(segStat.lastSentAt)}` : seg.subtitle}
                </Text>
              </Pressable>
            );
          })}
        </View>

        {audienceData?.groups && audienceData.groups.length > 0 ? (
          <View style={{ gap: 6, marginTop: 4 }}>
            <Text style={{ fontSize: 11, fontWeight: '700', color: colors.muted }}>
              Custom Customer Groups:
            </Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
              {audienceData.groups.map((grp) => {
                const active = audience === grp.key;
                const grpCount = counts[grp.key] ?? grp.count ?? 0;
                const hasSent = Boolean(grp.lastSentAt && (grp.sentCount ?? 0) > 0);
                return (
                  <Pressable
                    key={grp.key}
                    onPress={() => {
                      setAudience(grp.key);
                      setPreparedRecipients([]);
                    }}
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 6,
                      paddingHorizontal: 10,
                      paddingVertical: 7,
                      borderRadius: 12,
                      borderWidth: 1.5,
                      borderColor: active ? colors.brand : colors.line,
                      backgroundColor: active ? colors.brandSoft : '#FFFFFF',
                    }}
                  >
                    <MaterialIcons name="folder" size={14} color={active ? colors.brandDark : colors.muted} />
                    <View>
                      <Text style={{ fontSize: 11.5, fontWeight: '800', color: active ? colors.brandDark : colors.ink }}>
                        {grp.name} ({grpCount})
                      </Text>
                      {hasSent ? (
                        <Text style={{ fontSize: 9.5, fontWeight: '700', color: '#059669' }}>
                          ✓ Sent {formatRelativeSentTime(grp.lastSentAt)} ({grp.sentCount})
                        </Text>
                      ) : null}
                    </View>
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>
        ) : null}

        {/* Smart Sent-Number Deduplication Summary & Filter */}
        <View
          style={{
            backgroundColor: '#F8FAFC',
            borderRadius: 10,
            borderWidth: 1,
            borderColor: '#E2E8F0',
            padding: 10,
            gap: 8,
          }}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <View style={{ flex: 1 }}>
              <Text style={{ fontSize: 12, fontWeight: '800', color: colors.ink }}>
                Filter already-sent numbers
              </Text>
              <Text style={{ fontSize: 10.5, color: colors.muted }}>
                Skip contacts already sent in the Sent section so customers aren&apos;t messaged twice.
              </Text>
            </View>
            <Switch
              value={skipAlreadySent}
              onValueChange={setSkipAlreadySent}
              trackColor={{ false: '#CBD5E1', true: '#A7F3D0' }}
              thumbColor={skipAlreadySent ? '#059669' : '#FFFFFF'}
            />
          </View>

          <View style={{ flexDirection: 'row', gap: 6 }}>
            <View style={{ flex: 1, backgroundColor: '#FFFFFF', borderRadius: 8, padding: 7, borderWidth: 1, borderColor: '#E2E8F0' }}>
              <Text style={{ fontSize: 9.5, color: colors.muted, fontWeight: '700' }}>TOTAL IN GROUP</Text>
              <Text style={{ fontSize: 14, fontWeight: '800', color: colors.ink }}>{totalInAudience}</Text>
            </View>
            <Pressable
              onPress={() => {
                setSentGroupFilter(audience);
                setActiveTab('sent');
              }}
              style={{ flex: 1, backgroundColor: '#ECFDF5', borderRadius: 8, padding: 7, borderWidth: 1, borderColor: '#A7F3D0' }}
            >
              <Text style={{ fontSize: 9.5, color: '#047857', fontWeight: '700' }}>ALREADY SENT ↗</Text>
              <Text style={{ fontSize: 14, fontWeight: '800', color: '#059669' }}>{alreadySentCount}</Text>
            </Pressable>
            <View style={{ flex: 1, backgroundColor: '#EFF6FF', borderRadius: 8, padding: 7, borderWidth: 1, borderColor: '#BFDBFE' }}>
              <Text style={{ fontSize: 9.5, color: '#1D4ED8', fontWeight: '700' }}>READY TO SEND</Text>
              <Text style={{ fontSize: 14, fontWeight: '800', color: '#1E40AF' }}>{targetableCount}</Text>
            </View>
          </View>

          {audience.startsWith('group:') && totalInAudience === 0 ? (
            <Pressable
              onPress={() => {
                const grp = audienceData?.groups?.find((g) => g.key === audience);
                if (grp) {
                  void openManageGroupMembers(grp);
                } else {
                  setActiveTab('groups');
                }
              }}
            >
              <Text style={{ fontSize: 11.5, fontWeight: '800', color: '#059669' }}>
                + Add Leads &amp; Customers to this group →
              </Text>
            </Pressable>
          ) : null}
        </View>

        {audienceData?.whatsappConnected ? (
          <View style={{ gap: 8 }}>
            <Badge success label="Meta WhatsApp Business API Connected" />
            {audienceData.approvedTemplates?.length ? (
              <View style={{ gap: 4 }}>
                <Text style={{ fontSize: 11, fontWeight: '700', color: colors.muted }}>
                  Approved Meta Template (for cold 24h+ outreach):
                </Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
                  {audienceData.approvedTemplates.map((tpl) => {
                    const sel = selectedTemplateName === tpl.name;
                    return (
                      <Pressable
                        key={tpl.id}
                        onPress={() => setSelectedTemplateName(sel ? '' : tpl.name)}
                        style={{
                          paddingHorizontal: 10,
                          paddingVertical: 5,
                          borderRadius: 12,
                          borderWidth: 1,
                          borderColor: sel ? colors.brand : colors.line,
                          backgroundColor: sel ? colors.brandSoft : '#FFFFFF',
                        }}
                      >
                        <Text style={{ fontSize: 11, fontWeight: '700', color: sel ? colors.brandDark : colors.ink }}>
                          {tpl.name}
                        </Text>
                      </Pressable>
                    );
                  })}
                </ScrollView>
              </View>
            ) : null}
            <Action
              label={sending ? 'Sending Campaign…' : `Send via WhatsApp API (${targetableCount})`}
              disabled={sending}
              onPress={() => void handleDispatch('whatsapp_api')}
            />
          </View>
        ) : (
          <View style={{ backgroundColor: '#F8FAFC', borderRadius: 10, padding: 10, borderWidth: 1, borderColor: colors.line, gap: 6 }}>
            <Text style={{ fontSize: 11.5, fontWeight: '700', color: colors.ink }}>
              No Meta Cloud API required for 1-Tap Send
            </Text>
            <Text style={{ fontSize: 11, color: colors.muted, lineHeight: 16 }}>
              Prepare your personalized list below to send in 1 tap from your phone’s WhatsApp — or connect Meta Business API anytime in Integrations.
            </Text>
            <Pressable onPress={() => router.push('/integrations')}>
              <Text style={{ fontSize: 11.5, fontWeight: '800', color: colors.brand }}>Open WhatsApp Integrations →</Text>
            </Pressable>
          </View>
        )}

        <Action
          secondary={Boolean(audienceData?.whatsappConnected)}
          label={sending ? 'Preparing Queue…' : `Prepare 1-Tap WhatsApp Queue (${targetableCount})`}
          disabled={sending}
          onPress={() => void handleDispatch('prepare_share')}
        />

        {preparedRecipients.length > 0 ? (
          <View style={{ gap: 8, marginTop: 4 }}>
            <Text style={{ fontSize: 12, fontWeight: '800', color: colors.ink }}>
              Ready to Send ({preparedRecipients.length} Contacts):
            </Text>
            {preparedRecipients.map((r) => (
              <View
                key={r.id}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: 10,
                  borderRadius: 10,
                  borderWidth: 1,
                  borderColor: colors.line,
                  backgroundColor: '#FFFFFF',
                  gap: 8,
                }}
              >
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text numberOfLines={1} style={{ fontSize: 13, fontWeight: '700', color: colors.ink }}>
                    {r.name}
                  </Text>
                  <Text numberOfLines={1} style={{ fontSize: 11, color: colors.muted }}>
                    {r.phone} · {r.source === 'customer' ? 'Customer' : 'Lead'}
                  </Text>
                </View>
                <Pressable
                  onPress={() => void markManualShareSent(r)}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 4,
                    backgroundColor: '#16A34A',
                    paddingHorizontal: 10,
                    paddingVertical: 7,
                    borderRadius: 8,
                  }}
                >
                  <MaterialIcons name="chat" size={14} color="#FFFFFF" />
                  <Text style={{ fontSize: 11.5, fontWeight: '800', color: '#FFFFFF' }}>Send</Text>
                </Pressable>
              </View>
            ))}
          </View>
        ) : null}
      </Card>
        </>
      ) : null}

      {/* ═══════════════ TAB 2: GROUPS MANAGER ═══════════════ */}
      {activeTab === 'groups' ? (
        <View style={{ gap: 12 }}>
          <Card style={{ gap: 10 }}>
            <View style={[ui.row, { justifyContent: 'space-between', alignItems: 'center' }]}>
              <View style={{ flex: 1 }}>
                <Text style={ui.heading}>Customer &amp; Lead Groups</Text>
                <Text style={ui.caption}>
                  Organize customers &amp; leads into groups, add existing contacts, and track which groups already received campaigns.
                </Text>
              </View>
              <Pressable
                onPress={() => setCreateGroupModalOpen(true)}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 4,
                  paddingHorizontal: 10,
                  paddingVertical: 7,
                  borderRadius: 10,
                  backgroundColor: colors.brand,
                }}
              >
                <MaterialIcons name="add" size={16} color="#FFFFFF" />
                <Text style={{ fontSize: 11.5, fontWeight: '800', color: '#FFFFFF' }}>New Group</Text>
              </Pressable>
            </View>
          </Card>

          {!audienceData?.groups?.length ? (
            <Card style={{ gap: 10, alignItems: 'center', paddingVertical: 24 }}>
              <MaterialIcons name="folder-open" size={34} color="#94A3B8" />
              <Text style={{ fontSize: 14, fontWeight: '800', color: colors.ink }}>No Custom Groups Yet</Text>
              <Text style={{ fontSize: 12, color: colors.muted, textAlign: 'center', lineHeight: 17 }}>
                Create groups like &quot;VIP Club&quot;, &quot;Festival Inquiries&quot;, or &quot;Repeat Buyers&quot; here or right when adding a Lead or Customer.
              </Text>
              <Action label="Create First Group" icon="create-new-folder" onPress={() => setCreateGroupModalOpen(true)} />
            </Card>
          ) : (
            audienceData.groups.map((grp) => {
              const hasSent = Boolean(grp.lastSentAt && (grp.sentCount ?? 0) > 0);
              return (
                <Card key={grp.id} style={{ gap: 10 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 }}>
                      <View style={{ width: 38, height: 38, borderRadius: 10, backgroundColor: '#ECFDF5', alignItems: 'center', justifyContent: 'center' }}>
                        <MaterialIcons name="folder" size={20} color="#059669" />
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={{ fontSize: 14.5, fontWeight: '800', color: colors.ink }}>{grp.name}</Text>
                        <Text style={{ fontSize: 11.5, color: colors.muted }}>
                          {grp.count} members · {hasSent ? `Last sent ${formatRelativeSentTime(grp.lastSentAt)} (${grp.sentCount})` : 'Not sent yet'}
                        </Text>
                      </View>
                    </View>
                    {hasSent ? <Badge success label="Sent" /> : <Badge label="New" />}
                  </View>

                  {grp.lastCampaignTitle ? (
                    <View style={{ backgroundColor: '#F8FAFC', borderRadius: 8, paddingHorizontal: 10, paddingVertical: 6, borderWidth: 1, borderColor: '#E2E8F0' }}>
                      <Text style={{ fontSize: 11, color: colors.muted }}>
                        Last campaign: <Text style={{ fontWeight: '700', color: colors.ink }}>{grp.lastCampaignTitle}</Text>
                      </Text>
                    </View>
                  ) : null}

                  <View style={{ flexDirection: 'row', gap: 8 }}>
                    <Pressable
                      onPress={() => void openManageGroupMembers(grp)}
                      style={{
                        flex: 1,
                        flexDirection: 'row',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: 5,
                        paddingVertical: 9,
                        borderRadius: 9,
                        borderWidth: 1,
                        borderColor: '#CBD5E1',
                        backgroundColor: '#FFFFFF',
                      }}
                    >
                      <MaterialIcons name="person-add" size={15} color={colors.ink} />
                      <Text style={{ fontSize: 11.5, fontWeight: '800', color: colors.ink }}>Add Leads/Cust</Text>
                    </Pressable>
                    <Pressable
                      onPress={() => {
                        setAudience(grp.key);
                        setPreparedRecipients([]);
                        setActiveTab('campaign');
                      }}
                      style={{
                        flex: 1,
                        flexDirection: 'row',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: 5,
                        paddingVertical: 9,
                        borderRadius: 9,
                        backgroundColor: colors.brand,
                      }}
                    >
                      <MaterialIcons name="send" size={14} color="#FFFFFF" />
                      <Text style={{ fontSize: 11.5, fontWeight: '800', color: '#FFFFFF' }}>Send Campaign</Text>
                    </Pressable>
                  </View>
                </Card>
              );
            })
          )}
        </View>
      ) : null}

      {/* ═══════════════ TAB 3: SENT HISTORY & FILTERED NUMBERS ═══════════════ */}
      {activeTab === 'sent' ? (
        <View style={{ gap: 12 }}>
          <Card style={{ gap: 10 }}>
            <Text style={ui.heading}>Sent Messages &amp; Filtered Numbers</Text>
            <Text style={ui.caption}>
              Every number that already received a campaign is tracked here and automatically filtered from duplicate sends.
            </Text>

            <TextInput
              value={sentSearch}
              onChangeText={setSentSearch}
              placeholder="Search phone number, customer name, or campaign..."
              placeholderTextColor="#94A3B8"
              style={{
                borderWidth: 1,
                borderColor: colors.line,
                borderRadius: 10,
                paddingHorizontal: 12,
                paddingVertical: 9,
                fontSize: 12.5,
                color: colors.ink,
                backgroundColor: '#F8FAFC',
              }}
            />

            {/* Group Filter Chips */}
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
              <Pressable
                onPress={() => setSentGroupFilter('all')}
                style={{
                  paddingHorizontal: 10,
                  paddingVertical: 5,
                  borderRadius: 12,
                  borderWidth: 1,
                  borderColor: sentGroupFilter === 'all' ? colors.brand : colors.line,
                  backgroundColor: sentGroupFilter === 'all' ? colors.brandSoft : '#FFFFFF',
                }}
              >
                <Text style={{ fontSize: 11, fontWeight: '800', color: sentGroupFilter === 'all' ? colors.brandDark : colors.ink }}>
                  All Groups ({allSentMessages.length})
                </Text>
              </Pressable>
              {(audienceData?.groups || []).map((grp) => {
                const active = sentGroupFilter === grp.key;
                return (
                  <Pressable
                    key={grp.key}
                    onPress={() => setSentGroupFilter(grp.key)}
                    style={{
                      paddingHorizontal: 10,
                      paddingVertical: 5,
                      borderRadius: 12,
                      borderWidth: 1,
                      borderColor: active ? colors.brand : colors.line,
                      backgroundColor: active ? colors.brandSoft : '#FFFFFF',
                    }}
                  >
                    <Text style={{ fontSize: 11, fontWeight: '800', color: active ? colors.brandDark : colors.ink }}>
                      {grp.name}
                    </Text>
                  </Pressable>
                );
              })}
              {AUDIENCE_LABELS.map((seg) => {
                const active = sentGroupFilter === seg.key;
                return (
                  <Pressable
                    key={seg.key}
                    onPress={() => setSentGroupFilter(seg.key)}
                    style={{
                      paddingHorizontal: 10,
                      paddingVertical: 5,
                      borderRadius: 12,
                      borderWidth: 1,
                      borderColor: active ? colors.brand : colors.line,
                      backgroundColor: active ? colors.brandSoft : '#FFFFFF',
                    }}
                  >
                    <Text style={{ fontSize: 11, fontWeight: '800', color: active ? colors.brandDark : colors.ink }}>
                      {seg.label}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>

            {/* Status Filter Chips */}
            <View style={{ flexDirection: 'row', gap: 6 }}>
              {(
                [
                  { key: 'all', label: 'All' },
                  { key: 'sent', label: 'Sent ✓' },
                  { key: 'failed', label: 'Failed' },
                ] as const
              ).map((st) => {
                const active = sentStatusFilter === st.key;
                return (
                  <Pressable
                    key={st.key}
                    onPress={() => setSentStatusFilter(st.key)}
                    style={{
                      paddingHorizontal: 10,
                      paddingVertical: 5,
                      borderRadius: 8,
                      backgroundColor: active ? '#0F172A' : '#F1F5F9',
                    }}
                  >
                    <Text style={{ fontSize: 11, fontWeight: '800', color: active ? '#FFFFFF' : colors.muted }}>
                      {st.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </Card>

          {filteredSentMessages.length === 0 ? (
            <Card style={{ gap: 8, alignItems: 'center', paddingVertical: 22 }}>
              <MaterialIcons name="mark-chat-read" size={32} color="#94A3B8" />
              <Text style={{ fontSize: 13.5, fontWeight: '800', color: colors.ink }}>No Sent Messages Found</Text>
              <Text style={{ fontSize: 11.5, color: colors.muted, textAlign: 'center' }}>
                Dispatched WhatsApp campaign messages and numbers appear here automatically.
              </Text>
            </Card>
          ) : (
            <Card style={{ gap: 8 }}>
              {filteredSentMessages.map((msg) => (
                <View
                  key={msg.id}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    paddingVertical: 8,
                    borderBottomWidth: 1,
                    borderBottomColor: '#F1F5F9',
                    gap: 8,
                  }}
                >
                  <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                    <Text numberOfLines={1} style={{ fontSize: 13, fontWeight: '800', color: colors.ink }}>
                      {msg.recipientName}
                    </Text>
                    <Text numberOfLines={1} style={{ fontSize: 11.5, color: colors.muted }}>
                      {msg.recipientPhone} · {msg.audienceLabel}
                    </Text>
                    <Text numberOfLines={1} style={{ fontSize: 10.5, color: '#64748B' }}>
                      {msg.campaignName} · {formatRelativeSentTime(msg.sentAt || msg.createdAt)}
                    </Text>
                    {msg.error ? (
                      <Text numberOfLines={1} style={{ fontSize: 10.5, color: '#DC2626' }}>
                        {msg.error}
                      </Text>
                    ) : null}
                  </View>
                  <View
                    style={{
                      paddingHorizontal: 8,
                      paddingVertical: 4,
                      borderRadius: 8,
                      backgroundColor: msg.status === 'failed' ? '#FEE2E2' : '#DCFCE7',
                    }}
                  >
                    <Text
                      style={{
                        fontSize: 10.5,
                        fontWeight: '800',
                        color: msg.status === 'failed' ? '#B91C1C' : '#15803D',
                        textTransform: 'uppercase',
                      }}
                    >
                      {msg.status === 'failed' ? 'Failed' : 'Sent ✓'}
                    </Text>
                  </View>
                </View>
              ))}
            </Card>
          )}
        </View>
      ) : null}

      {/* Add Leads & Customers to Group Modal */}
      <Modal
        visible={Boolean(manageGroupTarget)}
        transparent
        animationType="slide"
        onRequestClose={() => setManageGroupTarget(null)}
      >
        <View style={{ flex: 1, backgroundColor: 'rgba(15, 23, 42, 0.65)', justifyContent: 'center', padding: 16 }}>
          <View style={{ backgroundColor: '#FFFFFF', borderRadius: 16, padding: 18, gap: 12, maxHeight: '85%', maxWidth: 440, width: '100%', alignSelf: 'center' }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 15.5, fontWeight: '800', color: colors.ink }}>
                  Add to {manageGroupTarget?.name}
                </Text>
                <Text style={{ fontSize: 11.5, color: colors.muted }}>
                  Select existing Leads &amp; Customers with phone numbers
                </Text>
              </View>
              <Pressable onPress={() => setManageGroupTarget(null)} hitSlop={8}>
                <MaterialIcons name="close" size={20} color="#64748B" />
              </Pressable>
            </View>

            <TextInput
              value={candidateSearch}
              onChangeText={setCandidateSearch}
              placeholder="Filter by name or phone..."
              placeholderTextColor="#94A3B8"
              style={{
                borderWidth: 1,
                borderColor: colors.line,
                borderRadius: 10,
                paddingHorizontal: 10,
                paddingVertical: 8,
                fontSize: 12.5,
                color: colors.ink,
                backgroundColor: '#F8FAFC',
              }}
            />

            {loadingCandidates ? (
              <Loading />
            ) : (
              <ScrollView style={{ maxHeight: 320 }} contentContainerStyle={{ gap: 6 }}>
                {manageCandidates
                  .filter((c) => {
                    if (!candidateSearch.trim()) return true;
                    const q = candidateSearch.trim().toLowerCase();
                    return c.name.toLowerCase().includes(q) || c.phone.toLowerCase().includes(q);
                  })
                  .map((c) => {
                    const checked = selectedMemberKeys.includes(c.key);
                    return (
                      <Pressable
                        key={c.key}
                        onPress={() =>
                          setSelectedMemberKeys((prev) =>
                            prev.includes(c.key) ? prev.filter((k) => k !== c.key) : [...prev, c.key],
                          )
                        }
                        style={{
                          flexDirection: 'row',
                          alignItems: 'center',
                          gap: 10,
                          padding: 10,
                          borderRadius: 10,
                          borderWidth: 1,
                          borderColor: checked ? colors.brand : colors.line,
                          backgroundColor: checked ? colors.brandSoft : '#FFFFFF',
                        }}
                      >
                        <MaterialIcons
                          name={checked ? 'check-box' : 'check-box-outline-blank'}
                          size={20}
                          color={checked ? colors.brandDark : '#94A3B8'}
                        />
                        <View style={{ flex: 1 }}>
                          <Text numberOfLines={1} style={{ fontSize: 13, fontWeight: '700', color: colors.ink }}>
                            {c.name}
                          </Text>
                          <Text numberOfLines={1} style={{ fontSize: 11, color: colors.muted }}>
                            {c.phone} · {c.source === 'customer' ? 'Customer' : 'Lead'}
                          </Text>
                        </View>
                      </Pressable>
                    );
                  })}
                {manageCandidates.length === 0 ? (
                  <Text style={{ fontSize: 12, color: colors.muted, textAlign: 'center', paddingVertical: 16 }}>
                    No leads or customers with phone numbers found yet.
                  </Text>
                ) : null}
              </ScrollView>
            )}

            <View style={{ flexDirection: 'row', gap: 10 }}>
              <Pressable
                onPress={() => setManageGroupTarget(null)}
                style={{ flex: 1, paddingVertical: 11, borderRadius: 10, borderWidth: 1, borderColor: colors.line, alignItems: 'center' }}
              >
                <Text style={{ fontSize: 13, fontWeight: '700', color: colors.muted }}>Cancel</Text>
              </Pressable>
              <Pressable
                disabled={addingMembers || selectedMemberKeys.length === 0}
                onPress={() => void handleAddMembersToGroup()}
                style={{
                  flex: 1,
                  paddingVertical: 11,
                  borderRadius: 10,
                  backgroundColor: colors.brand,
                  alignItems: 'center',
                  opacity: addingMembers || selectedMemberKeys.length === 0 ? 0.55 : 1,
                }}
              >
                {addingMembers ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Text style={{ fontSize: 13, fontWeight: '800', color: '#FFFFFF' }}>
                    Add ({selectedMemberKeys.length})
                  </Text>
                )}
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>

      {/* Create Customer Group Modal */}
      <Modal
        visible={createGroupModalOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setCreateGroupModalOpen(false)}
      >
        <View style={{ flex: 1, backgroundColor: 'rgba(15, 23, 42, 0.65)', justifyContent: 'center', padding: 20 }}>
          <View style={{ backgroundColor: '#FFFFFF', borderRadius: 16, padding: 20, gap: 14, maxWidth: 420, width: '100%', alignSelf: 'center' }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
              <Text style={{ fontSize: 16, fontWeight: '800', color: colors.ink }}>
                Create Customer Group
              </Text>
              <Pressable onPress={() => setCreateGroupModalOpen(false)} hitSlop={8}>
                <MaterialIcons name="close" size={20} color="#64748B" />
              </Pressable>
            </View>

            <Text style={{ fontSize: 12, color: colors.muted, lineHeight: 17 }}>
              Target specific groups of clients (e.g. VIP Repeat Buyers, Festival Inquiries, B2B Clients) with dedicated WhatsApp campaigns.
            </Text>

            <View style={{ gap: 6 }}>
              <Text style={{ fontSize: 11.5, fontWeight: '700', color: colors.ink }}>Group Name</Text>
              <TextInput
                value={newGroupName}
                onChangeText={setNewGroupName}
                placeholder="e.g. VIP Club, Festival Clients, B2B Accounts"
                placeholderTextColor="#94A3B8"
                style={{
                  borderWidth: 1,
                  borderColor: colors.line,
                  borderRadius: 10,
                  paddingHorizontal: 12,
                  paddingVertical: 10,
                  fontSize: 13,
                  color: colors.ink,
                  backgroundColor: '#F8FAFC',
                }}
              />
            </View>

            <View style={{ flexDirection: 'row', gap: 10, marginTop: 6 }}>
              <Pressable
                onPress={() => setCreateGroupModalOpen(false)}
                style={{
                  flex: 1,
                  paddingVertical: 11,
                  borderRadius: 10,
                  borderWidth: 1,
                  borderColor: colors.line,
                  alignItems: 'center',
                }}
              >
                <Text style={{ fontSize: 13, fontWeight: '700', color: colors.muted }}>Cancel</Text>
              </Pressable>
              <Pressable
                disabled={creatingGroup}
                onPress={() => void handleCreateGroup()}
                style={{
                  flex: 1,
                  paddingVertical: 11,
                  borderRadius: 10,
                  backgroundColor: colors.brand,
                  alignItems: 'center',
                  opacity: creatingGroup ? 0.6 : 1,
                }}
              >
                {creatingGroup ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Text style={{ fontSize: 13, fontWeight: '800', color: '#FFFFFF' }}>Create Group</Text>
                )}
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </Screen>
  );
}

export default withProtectedRoute(WhatsAppCampaignsScreen);
