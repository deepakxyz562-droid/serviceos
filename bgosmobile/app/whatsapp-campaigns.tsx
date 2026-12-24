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
import {
  Screen,
  Card,
  Action,
  Badge,
  ErrorNotice,
  Loading,
  SegmentedBar,
  SearchPill,
  CleanListGroup,
  ui,
  colors,
} from '../src/components/ui';
import { apiRequest } from '../src/lib/api';
import { uploadFileToStorage } from '../src/lib/upload';
import { useResource } from '../src/hooks/use-resource';
import { withProtectedRoute } from '../src/components/navigation/protected-route';
import type { BgosWorkspace } from '../src/types/bgos-contracts';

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
  approvedTemplates: Array<{
    id: string;
    name: string;
    bodyText?: string | null;
    language?: string;
    templateType?: string;
    status?: string;
  }>;
  pendingTemplates?: Array<{
    id: string;
    name: string;
    bodyText?: string | null;
    language?: string;
    status?: string;
  }>;
  templateSyncNotice?: string | null;
  templateSyncSummary?: {
    ok: boolean;
    total: number;
    synced: number;
    created: number;
    approvedCount: number;
    pendingCount: number;
  } | null;
  publicSiteUrl?: string;
  starterBlueprints?: Array<{
    key: string;
    name: string;
    label: string;
    category: 'MARKETING' | 'UTILITY';
    language: 'en_US' | 'hi';
    bodyText: string;
    ctaLabel?: string;
    ctaUrl?: string;
    description?: string;
  }>;
  recipients: AudienceRecipient[];
  sentCampaigns?: SentCampaignSummary[];
  sentMessages?: SentMessageLogItem[];
}

const TEMPLATE_STARTER_PRESETS = [
  {
    key: 'promo_offer',
    label: 'Promo Offer',
    name: 'promo_special_offer',
    category: 'MARKETING' as const,
    body: 'Hi {{1}}, {{2}} has a special update for you: {{3}}. Reply anytime to book or ask questions!',
  },
  {
    key: 'comeback',
    label: 'Comeback',
    name: 'customer_comeback_offer',
    category: 'MARKETING' as const,
    body: 'Hi {{1}}, we noticed it has been a while since your last visit with {{2}}. {{3}} Reply YES to book your priority slot.',
  },
  {
    key: 'service_update',
    label: 'Service Update',
    name: 'service_booking_update',
    category: 'UTILITY' as const,
    body: 'Hello {{1}}, this is an update from {{2}}: {{3}}. Please reply here if you need any assistance.',
  },
] as const;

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
  key: 'inactive_60_days' | 'past_customers' | 'all_leads' | 'qr_checkin' | 'qr_regulars' | 'qr_lapsed_14d';
  label: string;
  subtitle: string;
}> = [
  {
    key: 'qr_lapsed_14d',
    label: 'Not Returned 14d+',
    subtitle: 'QR guests for slow-weekday offers',
  },
  {
    key: 'qr_regulars',
    label: 'Regulars (3+ Visits)',
    subtitle: 'Loyal repeat QR guests',
  },
  {
    key: 'qr_checkin',
    label: 'QR Check-Ins',
    subtitle: 'All counter QR & stamp visitors',
  },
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

  const [tone, setTone] = useState<'english' | 'hinglish'>('hinglish');
  const [customOffer, setCustomOffer] = useState('');
  const [templateVarValues, setTemplateVarValues] = useState<string[]>([]);
  const [brochureUrl, setBrochureUrl] = useState('');
  const [hasInitializedBrochure, setHasInitializedBrochure] = useState(false);
  const [audience, setAudience] = useState<string>('inactive_60_days');
  const [activeTab, setActiveTab] = useState<'campaign' | 'groups' | 'sent'>('campaign');
  const [broadcastStep, setBroadcastStep] = useState<1 | 2 | 3>(1);
  const [unlockedStep, setUnlockedStep] = useState<1 | 2 | 3>(1);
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
  const [aiGoalPrompt, setAiGoalPrompt] = useState('');
  const [aiCouponCode, setAiCouponCode] = useState('');
  const [generatingAiCampaign, setGeneratingAiCampaign] = useState(false);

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
  const [composeMode, setComposeMode] = useState<'template' | 'freeform'>('template');
  const [showAllTemplateVars, setShowAllTemplateVars] = useState(false);
  const [showAttachmentEditor, setShowAttachmentEditor] = useState(false);
  const [syncStatusBanner, setSyncStatusBanner] = useState<string | null>(null);
  const [syncingTemplates, setSyncingTemplates] = useState(false);
  const [installingStarters, setInstallingStarters] = useState(false);
  const [templateModalOpen, setTemplateModalOpen] = useState(false);
  const [templateModalTab, setTemplateModalTab] = useState<'library' | 'custom'>('library');
  const [customTplName, setCustomTplName] = useState('');
  const [customTplCategory, setCustomTplCategory] = useState<'MARKETING' | 'UTILITY'>('MARKETING');
  const [customTplLanguage, setCustomTplLanguage] = useState<'en_US' | 'hi'>('en_US');
  const [customTplBody, setCustomTplBody] = useState('');
  const [customTplCtaLabel, setCustomTplCtaLabel] = useState('');
  const [customTplCtaUrl, setCustomTplCtaUrl] = useState('');
  const [submittingTemplate, setSubmittingTemplate] = useState(false);
  const [preparedRecipients, setPreparedRecipients] = useState<AudienceRecipient[]>([]);
  const [error, setError] = useState<string | null>(null);

  const loadAudience = useCallback(async (seg: string, syncTemplates = false) => {
    if (syncTemplates) {
      setSyncingTemplates(true);
      setSyncStatusBanner(null);
    } else {
      setLoadingAudience(true);
    }
    try {
      const syncParam = syncTemplates ? '&syncTemplates=1' : '';
      const res = await apiRequest<AudiencePreviewResponse>(
        `/api/marketing/occasions/send?audience=${encodeURIComponent(seg)}${syncParam}`,
      );
      setAudienceData(res);
      setSelectedTemplateName((prev) => {
        if (prev && res.approvedTemplates?.some((t) => t.name === prev)) return prev;
        return res.approvedTemplates?.[0]?.name || '';
      });
      if (!res.whatsappConnected) {
        setComposeMode('freeform');
      }
      if (syncTemplates) {
        if (res.templateSyncNotice) {
          setSyncStatusBanner(res.templateSyncNotice);
          Alert.alert('Meta Sync Notice', res.templateSyncNotice);
        } else if (res.templateSyncSummary) {
          const s = res.templateSyncSummary;
          setSyncStatusBanner(
            `Synced from Meta: ${s.approvedCount} approved${s.pendingCount ? `, ${s.pendingCount} pending` : ''} (${s.total} total)`,
          );
        }
      }
    } catch (e) {
      setError((e as Error).message || 'Could not load audience groups');
    } finally {
      setLoadingAudience(false);
      setSyncingTemplates(false);
    }
  }, []);

  const starterLibraryList =
    audienceData?.starterBlueprints && audienceData.starterBlueprints.length > 0
      ? audienceData.starterBlueprints
      : TEMPLATE_STARTER_PRESETS.map((p) => ({
          key: p.key,
          name: p.name,
          label: p.label,
          category: p.category,
          language: 'en_US' as const,
          bodyText: p.body,
          ctaLabel: 'Visit Website',
          ctaUrl: audienceData?.publicSiteUrl || 'https://bgos.site',
          description: 'Generic starter template — customize copy and link before submitting.',
        }));

  const openCreateTemplateModal = () => {
    const cleanTitle = (campaignTitle || 'promo_special_offer')
      .toLowerCase()
      .replace(/[^a-z0-9_]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 48);
    const composed = whatsappMessage.trim().replace(/\{FirstName\}/gi, '{{1}}');
    const suggestedBody = composed
      ? /^\{\{\d+\}\}/.test(composed)
        ? `Hi ${composed}`
        : composed.includes('{{1}}')
          ? composed
          : `Hi {{1}}, ${composed}`
      : starterLibraryList[0]?.bodyText || TEMPLATE_STARTER_PRESETS[0].body;
    setTemplateModalTab('library');
    setCustomTplName(cleanTitle || TEMPLATE_STARTER_PRESETS[0].name);
    setCustomTplCategory('MARKETING');
    setCustomTplLanguage('en_US');
    setCustomTplBody(suggestedBody);
    setCustomTplCtaLabel('Learn More');
    setCustomTplCtaUrl(audienceData?.publicSiteUrl || 'https://bgos.site');
    setTemplateModalOpen(true);
  };

  const handleProvisionStarters = async () => {
    if (installingStarters) return;
    setInstallingStarters(true);
    try {
      const res = await apiRequest<{
        success?: boolean;
        message?: string;
        provisionedLibrary?: string[];
        provisionedMarketing?: string[];
        errors?: string[];
      }>('/api/whatsapp/templates', {
        method: 'POST',
        body: { action: 'provision_starters' },
      });
      await loadAudience(audience, true);
      const summaryMsg =
        res?.message ||
        `Installed ${(res?.provisionedLibrary?.length || 0) + (res?.provisionedMarketing?.length || 0)} starter template(s) into your Meta WABA.`;
      setSyncStatusBanner(summaryMsg);
      Alert.alert('Starter Templates Installed', summaryMsg);
    } catch (e: any) {
      Alert.alert(
        'Could Not Install Starters',
        e?.message || 'Failed to provision starter templates on Meta WABA.',
      );
    } finally {
      setInstallingStarters(false);
    }
  };

  const handleSubmitCustomTemplate = async () => {
    const cleanName = customTplName
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_]+/g, '_')
      .replace(/^_+|_+$/g, '');
    const cleanBody = customTplBody.trim();
    const cleanCtaLabel = customTplCtaLabel.trim();
    const cleanCtaUrl = customTplCtaUrl.trim();
    if (!cleanName || !cleanBody) {
      Alert.alert('Template Details Required', 'Enter both a template name and message body before submitting to Meta.');
      return;
    }
    if (cleanCtaUrl && !/^https?:\/\//i.test(cleanCtaUrl)) {
      Alert.alert('Invalid Website / App URL', 'CTA link must start with https:// or http:// (or leave URL blank).');
      return;
    }
    setSubmittingTemplate(true);
    try {
      const res = await apiRequest<{
        success?: boolean;
        status?: string;
        message?: string;
        template?: { name: string };
      }>('/api/whatsapp/templates', {
        method: 'POST',
        body: {
          action: 'create',
          name: cleanName,
          metaCategory: customTplCategory,
          language: customTplLanguage,
          bodyText: cleanBody,
          ...(cleanCtaUrl
            ? {
                ctaLabel: cleanCtaLabel || 'Visit Website',
                ctaUrl: cleanCtaUrl,
              }
            : {}),
          submitToMeta: true,
        },
      });
      setTemplateModalOpen(false);
      await loadAudience(audience, true);
      if (String(res?.status || '').toUpperCase() === 'APPROVED') {
        setSelectedTemplateName(res?.template?.name || cleanName);
      }
      Alert.alert(
        String(res?.status || '').toUpperCase() === 'APPROVED'
          ? 'Template Approved'
          : 'Submitted to Meta',
        res?.message ||
          'Template submitted to Meta for approval (usually 1–15 minutes). Tap "Sync Meta" to refresh its status.',
      );
    } catch (e: any) {
      Alert.alert('Meta Submission Failed', e?.message || 'Could not submit template to Meta.');
    } finally {
      setSubmittingTemplate(false);
    }
  };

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

  const approvedTemplatesList = audienceData?.approvedTemplates || [];
  const selectedApprovedTemplate =
    approvedTemplatesList.find((t) => t.name === selectedTemplateName) || null;
  const businessDisplayName =
    workspaceRes.data?.bookingPageConfig?.businessName?.trim() || 'Our Business';

  const selectedTemplateVarIndices = React.useMemo(() => {
    const body = selectedApprovedTemplate?.bodyText || '';
    const matches = body.match(/\{\{(\d+)\}\}/g) || [];
    const maxVar = matches.reduce((max, tok) => {
      const n = Number.parseInt(tok.replace(/[{}]/g, ''), 10);
      return Number.isFinite(n) && n > max ? n : max;
    }, 0);
    return Array.from({ length: maxVar }, (_, i) => i + 1);
  }, [selectedApprovedTemplate?.bodyText]);

  useEffect(() => {
    if (!selectedApprovedTemplate) {
      setTemplateVarValues([]);
      return;
    }
    const maxVar = selectedTemplateVarIndices.length;
    setTemplateVarValues((prev) =>
      Array.from({ length: maxVar }, (_, idx) => {
        if (typeof prev[idx] === 'string' && prev[idx].trim()) return prev[idx];
        if (idx === 0) return '{FirstName}';
        if (idx === 1) return businessDisplayName;
        if (idx === 2) return customOffer.trim() || 'Special priority offer is live this week';
        return '';
      }),
    );
  }, [selectedApprovedTemplate?.name, selectedTemplateVarIndices.length, businessDisplayName]);

  const renderedTemplatePreview = React.useMemo(() => {
    if (!selectedApprovedTemplate) return '';
    let text =
      selectedApprovedTemplate.bodyText?.trim() ||
      `Approved Meta template: ${selectedApprovedTemplate.name}`;
    selectedTemplateVarIndices.forEach((varNum, idx) => {
      const val = (templateVarValues[idx] || '').trim();
      const previewVal = (val || (varNum === 1 ? 'Priya' : varNum === 2 ? businessDisplayName : '...'))
        .replace(/\{FirstName\}/gi, 'Priya')
        .replace(/\{FullName\}/gi, 'Priya Sharma')
        .replace(/\{BusinessName\}/gi, businessDisplayName);
      text = text.replace(new RegExp(`\\{\\{${varNum}\\}\\}`, 'g'), previewVal);
    });
    return text;
  }, [selectedApprovedTemplate, selectedTemplateVarIndices, templateVarValues, businessDisplayName]);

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
          occasionId: 'we-miss-you-re-engagement',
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
        if (selectedTemplateVarIndices.length >= 3 && res.draft.whatsappMessage) {
          setTemplateVarValues((prev) => {
            const next = [...prev];
            next[2] = res.draft.whatsappMessage.slice(0, 260);
            return next;
          });
        }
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

  async function executeDispatch(mode: 'whatsapp_api' | 'prepare_share') {
    const effectiveMessage =
      mode === 'whatsapp_api'
        ? renderedTemplatePreview.trim() || whatsappMessage.trim()
        : whatsappMessage.trim();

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
          message: effectiveMessage,
          title: campaignTitle.trim() || selectedApprovedTemplate?.name || 'WhatsApp Broadcast',
          posterUrl,
          brochureUrl: brochureUrl.trim() || null,
          templateName: mode === 'whatsapp_api' && selectedTemplateName ? selectedTemplateName : undefined,
          templateParams:
            mode === 'whatsapp_api' && selectedTemplateVarIndices.length > 0
              ? templateVarValues
              : undefined,
          sendVia: mode,
          campaignId: savedCampaignId,
          skipAlreadySent,
        },
      });

      if (res.campaignId) {
        setSavedCampaignId(res.campaignId);
      }

      if (mode === 'whatsapp_api') {
        const firstErr = res.errors?.[0] || '';
        const isPaymentErr = /payment|eligibility|131042/i.test(firstErr);
        const errHint = firstErr
          ? isPaymentErr
            ? '\n\n⚠️ Meta Billing Required: Add a valid card/UPI in Meta Business Manager → Billing & Payments for your WhatsApp Business Account.'
            : `\n\nSample issue: ${firstErr}`
          : '';
        const skippedHint = res.skippedAlreadySent ? `\nAlready sent (filtered): ${res.skippedAlreadySent}` : '';
        Alert.alert(
          'WhatsApp Dispatch Complete',
          `Sent: ${res.sentCount ?? 0} of ${res.totalRecipients}${res.failedCount ? `\nFailed: ${res.failedCount}` : ''}${skippedHint}${errHint}`,
          isPaymentErr
            ? [
                { text: 'OK', style: 'cancel' },
                {
                  text: 'Open Meta Billing',
                  onPress: () => void Linking.openURL('https://business.facebook.com/billing_hub/accounts').catch(() => {}),
                },
              ]
            : undefined,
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

  async function handleDispatch(mode: 'whatsapp_api' | 'prepare_share') {
    if (mode === 'whatsapp_api') {
      const approvedMatch = audienceData?.approvedTemplates?.find(
        (t) => t.name === selectedTemplateName,
      );
      if (!selectedTemplateName || !approvedMatch) {
        Alert.alert(
          'Approved Meta Template Required',
          'Meta strictly blocks WhatsApp Cloud API broadcasts without an approved template. Select or create & submit a Meta template, or use "Prepare 1-Tap Queue" below to send right away from your WhatsApp app.',
          [
            { text: 'OK', style: 'cancel' },
            { text: 'Create Template', onPress: openCreateTemplateModal },
          ],
        );
        return;
      }
      const missingIdx = selectedTemplateVarIndices.findIndex(
        (_, i) => !(templateVarValues[i] || '').trim(),
      );
      if (missingIdx >= 0) {
        Alert.alert(
          `Fill Variable {{${missingIdx + 1}}}`,
          `Please enter a value or placeholder for Variable {{${missingIdx + 1}}} in Compose before sending.`,
        );
        return;
      }
    } else if (!whatsappMessage.trim()) {
      Alert.alert('Message required', 'Enter a WhatsApp message for 1-Tap Queue before preparing.');
      return;
    }
    await executeDispatch(mode);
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

  const counts = audienceData?.counts || {
    all_leads: 0,
    past_customers: 0,
    inactive_60_days: 0,
    qr_checkin: 0,
    qr_regulars: 0,
    qr_lapsed_14d: 0,
  };
  const totalInAudience = audienceData?.totalInAudience ?? (counts[audience] ?? 0);
  const alreadySentCount = audienceData?.alreadySentCount ?? 0;
  const unsentCount = audienceData?.unsentCount ?? Math.max(0, totalInAudience - alreadySentCount);
  const targetableCount = skipAlreadySent ? unsentCount : totalInAudience;
  const selectedAudienceLabel =
    AUDIENCE_LABELS.find((s) => s.key === audience)?.label ||
    audienceData?.groups?.find((g) => g.key === audience)?.name ||
    'Selected Audience';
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
      <Screen title="WhatsApp Broadcasts" subtitle="Business Plan Exclusive" showBack>
        <Loading />
      </Screen>
    );
  }

  if (!canUseRepeatCampaigns) {
    return (
      <Screen
        title="WhatsApp Broadcasts"
        subtitle="Available on the Business plan."
        showBack
        onRefresh={() => void workspaceRes.refresh()}
      >
        <Card style={{ gap: 14, padding: 18 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <View
              style={{
                width: 42,
                height: 42,
                borderRadius: 12,
                backgroundColor: '#ECFDF5',
                borderWidth: 1,
                borderColor: '#BBF7D0',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <MaterialIcons name="lock-outline" size={20} color="#009F50" />
            </View>
            <View style={{ flex: 1 }}>
              <Badge accent label="Business Plan Feature" />
              <Text style={[ui.heading, { marginTop: 4 }]}>Upgrade to Unlock WhatsApp Broadcasts</Text>
            </View>
          </View>
          <Text style={[ui.caption, { lineHeight: 19 }]}>
            WhatsApp Broadcasts, Hinglish festival offers, and 60-day customer comeback blasts are included on the Business plan.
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
      title="WhatsApp Broadcasts"
      subtitle="Select template, map variables & broadcast on WhatsApp."
      showBack
      onRefresh={() => {
        void loadAudience(audience, true);
      }}
    >
      <ErrorNotice message={error} retry={() => void loadAudience(audience, true)} />

      {/* Jotform Segmented Workspace Tabs */}
      <SegmentedBar
        items={[
          { key: 'campaign' as const, label: 'Broadcast', icon: 'campaign' as const },
          {
            key: 'groups' as const,
            label: `Groups (${audienceData?.groups?.length ?? 0})`,
            icon: 'folder' as const,
          },
          {
            key: 'sent' as const,
            label: `Sent (${totalSentLoggedCount})`,
            icon: 'mark-chat-read' as const,
          },
        ]}
        value={activeTab}
        onChange={setActiveTab}
      />

      {activeTab === 'campaign' ? (
        <>

          {/* Progressive 3-Step Indicator Bar */}
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              backgroundColor: '#FFFFFF',
              borderRadius: 14,
              borderWidth: 1,
              borderColor: '#E2E8F0',
              paddingHorizontal: 12,
              paddingVertical: 10,
              gap: 6,
            }}
          >
            {(
              [
                { step: 1 as const, label: 'Audience' },
                { step: 2 as const, label: 'Compose' },
                { step: 3 as const, label: 'Send' },
              ] as const
            ).map((item, idx) => {
              const isCompleted = unlockedStep > item.step && broadcastStep !== item.step;
              const isCurrent = broadcastStep === item.step;
              const isLocked = unlockedStep < item.step;
              return (
                <React.Fragment key={item.step}>
                  <Pressable
                    disabled={isLocked}
                    onPress={() => {
                      if (!isLocked) setBroadcastStep(item.step);
                    }}
                    style={{
                      flex: 1,
                      flexDirection: 'row',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: 5,
                      paddingVertical: 5,
                      paddingHorizontal: 4,
                      borderRadius: 8,
                      backgroundColor: isCurrent ? '#ECFDF5' : 'transparent',
                      opacity: isLocked ? 0.55 : 1,
                    }}
                  >
                    <View
                      style={{
                        width: 20,
                        height: 20,
                        borderRadius: 10,
                        alignItems: 'center',
                        justifyContent: 'center',
                        backgroundColor: isCompleted || isCurrent ? '#009F50' : '#E2E8F0',
                      }}
                    >
                      {isCompleted ? (
                        <MaterialIcons name="check" size={13} color="#FFFFFF" />
                      ) : (
                        <Text
                          style={{
                            fontSize: 11,
                            fontWeight: '800',
                            color: isCurrent ? '#FFFFFF' : '#64748B',
                          }}
                        >
                          {item.step}
                        </Text>
                      )}
                    </View>
                    <Text
                      numberOfLines={1}
                      style={{
                        fontSize: 12,
                        fontWeight: isCurrent || isCompleted ? '800' : '600',
                        color: isCurrent ? '#009F50' : isCompleted ? '#0F172A' : '#64748B',
                      }}
                    >
                      {item.label}
                    </Text>
                  </Pressable>
                  {idx < 2 ? (
                    <MaterialIcons name="chevron-right" size={16} color="#CBD5E1" />
                  ) : null}
                </React.Fragment>
              );
            })}
          </View>

          {/* STEP 1: Target Audience & Deduplication */}
          {broadcastStep === 1 ? (
            <Card style={{ gap: 12 }}>
              <View style={[ui.row, { justifyContent: 'space-between', alignItems: 'center' }]}>
                <Text style={ui.heading}>1. Select Audience</Text>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  {loadingAudience ? <ActivityIndicator size="small" color="#009F50" /> : null}
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => setCreateGroupModalOpen(true)}
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 4,
                      paddingHorizontal: 10,
                      paddingVertical: 5,
                      borderRadius: 999,
                      backgroundColor: '#ECFDF5',
                      borderWidth: 1,
                      borderColor: '#BBF7D0',
                    }}
                  >
                    <MaterialIcons name="add" size={14} color="#009F50" />
                    <Text style={{ fontSize: 11.5, fontWeight: '700', color: '#009F50' }}>New Group</Text>
                  </Pressable>
                </View>
              </View>

              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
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
                        paddingHorizontal: 13,
                        paddingVertical: 9,
                        borderRadius: 12,
                        borderWidth: 1,
                        borderColor: active ? '#009F50' : '#E2E8F0',
                        backgroundColor: active ? '#ECFDF5' : '#FFFFFF',
                        gap: 2,
                        minWidth: 128,
                      }}
                    >
                      <Text numberOfLines={1} style={{ fontSize: 12.5, fontWeight: '700', color: active ? '#009F50' : '#0F172A' }}>
                        {seg.label} ({count})
                      </Text>
                      <Text numberOfLines={1} style={{ fontSize: 10.5, color: '#64748B' }}>
                        {segStat ? `Sent ${formatRelativeSentTime(segStat.lastSentAt)}` : seg.subtitle}
                      </Text>
                    </Pressable>
                  );
                })}

                {(audienceData?.groups || []).map((grp) => {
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
                        paddingHorizontal: 13,
                        paddingVertical: 9,
                        borderRadius: 12,
                        borderWidth: 1,
                        borderColor: active ? '#009F50' : '#E2E8F0',
                        backgroundColor: active ? '#ECFDF5' : '#FFFFFF',
                        gap: 2,
                        minWidth: 128,
                      }}
                    >
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                        <MaterialIcons name="folder" size={14} color={active ? '#009F50' : '#64748B'} />
                        <Text numberOfLines={1} style={{ fontSize: 12.5, fontWeight: '700', color: active ? '#009F50' : '#0F172A' }}>
                          {grp.name} ({grpCount})
                        </Text>
                      </View>
                      <Text numberOfLines={1} style={{ fontSize: 10.5, color: '#64748B' }}>
                        {hasSent ? `Sent ${formatRelativeSentTime(grp.lastSentAt)}` : 'Custom Group'}
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>

              {/* Clean single-line Deduplication & Ready Counter Strip */}
              <View
                style={{
                  backgroundColor: '#F8FAFC',
                  borderRadius: 12,
                  borderWidth: 1,
                  borderColor: '#E2E8F0',
                  paddingHorizontal: 12,
                  paddingVertical: 10,
                  gap: 8,
                }}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: 12.5, fontWeight: '700', color: '#0F172A' }}>
                      Skip already-sent contacts
                    </Text>
                    <Text style={{ fontSize: 11, color: '#64748B', marginTop: 1 }}>
                      {targetableCount} ready · {alreadySentCount} sent · {totalInAudience} total in group
                    </Text>
                  </View>
                  <Switch
                    value={skipAlreadySent}
                    onValueChange={setSkipAlreadySent}
                    trackColor={{ false: '#CBD5E1', true: '#BBF7D0' }}
                    thumbColor={skipAlreadySent ? '#009F50' : '#FFFFFF'}
                  />
                </View>

                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingTop: 4, borderTopWidth: 1, borderTopColor: '#E2E8F0' }}>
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
                      <Text style={{ fontSize: 11.5, fontWeight: '700', color: '#009F50' }}>
                        + Add contacts to this group →
                      </Text>
                    </Pressable>
                  ) : (
                    <View />
                  )}
                  {alreadySentCount > 0 ? (
                    <Pressable
                      onPress={() => {
                        setSentGroupFilter(audience);
                        setActiveTab('sent');
                      }}
                    >
                      <Text style={{ fontSize: 11.5, fontWeight: '700', color: '#009F50' }}>
                        View Sent Log ({alreadySentCount}) →
                      </Text>
                    </Pressable>
                  ) : null}
                </View>
              </View>

              <Pressable
                accessibilityRole="button"
                disabled={loadingAudience || targetableCount === 0}
                onPress={() => {
                  setUnlockedStep((prev) => (prev < 2 ? 2 : prev));
                  setBroadcastStep(2);
                }}
                style={({ pressed }) => ({
                  backgroundColor: '#009F50',
                  borderRadius: 12,
                  paddingVertical: 12,
                  paddingHorizontal: 16,
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 6,
                  opacity: loadingAudience || targetableCount === 0 ? 0.5 : pressed ? 0.88 : 1,
                })}
              >
                <Text style={{ fontSize: 13.5, fontWeight: '800', color: '#FFFFFF' }}>
                  {loadingAudience
                    ? 'Checking Contacts…'
                    : targetableCount === 0
                      ? '0 Ready Contacts — Add Contacts or Include Sent'
                      : `Continue to Compose (${targetableCount} ready)`}
                </Text>
                {targetableCount > 0 && !loadingAudience ? (
                  <MaterialIcons name="arrow-forward" size={16} color="#FFFFFF" />
                ) : null}
              </Pressable>
            </Card>
          ) : (
            <Pressable
              onPress={() => setBroadcastStep(1)}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                backgroundColor: '#FFFFFF',
                borderRadius: 14,
                borderWidth: 1,
                borderColor: '#E2E8F0',
                paddingHorizontal: 14,
                paddingVertical: 12,
                gap: 10,
              }}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 }}>
                <View style={{ width: 28, height: 28, borderRadius: 14, backgroundColor: '#ECFDF5', alignItems: 'center', justifyContent: 'center' }}>
                  <MaterialIcons name="check" size={16} color="#009F50" />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 11, fontWeight: '700', color: '#64748B' }}>
                    1. Audience Selected
                  </Text>
                  <Text numberOfLines={1} style={{ fontSize: 13.5, fontWeight: '800', color: '#0F172A' }}>
                    {selectedAudienceLabel} ({targetableCount} ready)
                  </Text>
                </View>
              </View>
              <Text style={{ fontSize: 12, fontWeight: '700', color: '#009F50' }}>Edit</Text>
            </Pressable>
          )}

          {/* STEP 2: Clean Jotform / WATI Style Template Picker & Message Composer */}
          {broadcastStep === 2 ? (
            <Card style={{ gap: 14 }}>
              <View style={[ui.row, { justifyContent: 'space-between', alignItems: 'center' }]}>
                <Text style={ui.heading}>2. Select Template &amp; Compose</Text>
                {composeMode === 'template' && selectedApprovedTemplate ? (
                  <Badge success label="Approved Ready" />
                ) : (
                  <Badge label={composeMode === 'template' ? 'Pick Template' : '1-Tap Freeform'} />
                )}
              </View>

              {/* Clean 2-Mode Segmented Switcher */}
              <View style={{ backgroundColor: '#F0FDF4', borderRadius: 12, padding: 10, borderWidth: 1, borderColor: '#BBF7D0', gap: 8 }}>
                <View style={[ui.row, { alignItems: 'center', gap: 6 }]}>
                  <MaterialIcons name="auto-awesome" size={16} color="#15803D" />
                  <Text style={{ fontSize: 12.5, fontWeight: '800', color: '#15803D' }}>
                    AI Campaign &amp; Coupon Generator
                  </Text>
                </View>
                <TextInput
                  value={aiGoalPrompt}
                  onChangeText={setAiGoalPrompt}
                  placeholder="Describe your goal (e.g. Weekend 20% off facials)"
                  placeholderTextColor="#64748B"
                  style={{ backgroundColor: '#FFFFFF', borderRadius: 9, borderWidth: 1, borderColor: '#CBD5E1', paddingHorizontal: 10, paddingVertical: 8, fontSize: 12.5, color: '#0F172A' }}
                />
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <TextInput
                    value={aiCouponCode}
                    onChangeText={setAiCouponCode}
                    placeholder="Coupon (e.g. SAVE20)"
                    autoCapitalize="characters"
                    placeholderTextColor="#64748B"
                    style={{ flex: 1, backgroundColor: '#FFFFFF', borderRadius: 9, borderWidth: 1, borderColor: '#CBD5E1', paddingHorizontal: 10, paddingVertical: 8, fontSize: 12.5, color: '#0F172A' }}
                  />
                  <Pressable
                    disabled={generatingAiCampaign || !aiGoalPrompt.trim()}
                    onPress={async () => {
                      setGeneratingAiCampaign(true);
                      try {
                        const res = await apiRequest<{ title?: string; message?: string }>(
                          '/api/whatsapp/ai-campaign',
                          {
                            method: 'POST',
                            body: {
                              goal: aiGoalPrompt.trim(),
                              couponCode: aiCouponCode.trim() || undefined,
                            },
                          },
                        );
                        if (res.title) setCampaignTitle(res.title);
                        if (res.message) setWhatsappMessage(res.message.replace(/\{\{name\}\}/gi, '{FirstName}'));
                        Alert.alert('Generated', 'AI campaign copy & coupon added below.');
                      } catch (err) {
                        Alert.alert('Error', err instanceof Error ? err.message : 'Could not generate campaign.');
                      } finally {
                        setGeneratingAiCampaign(false);
                      }
                    }}
                    style={{
                      paddingHorizontal: 14,
                      borderRadius: 9,
                      backgroundColor: aiGoalPrompt.trim() ? '#16A34A' : '#94A3B8',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <Text style={{ color: '#FFFFFF', fontSize: 12, fontWeight: '700' }}>
                      {generatingAiCampaign ? '…' : 'Generate'}
                    </Text>
                  </Pressable>
                </View>
              </View>

              {audienceData?.whatsappConnected ? (
                <View
                  style={{
                    flexDirection: 'row',
                    backgroundColor: '#F1F5F9',
                    borderRadius: 11,
                    padding: 3,
                    gap: 4,
                  }}
                >
                  {(
                    [
                      { key: 'template' as const, label: 'Meta API Template' },
                      { key: 'freeform' as const, label: '1-Tap Personal Message' },
                    ] as const
                  ).map((modeItem) => {
                    const active = composeMode === modeItem.key;
                    return (
                      <Pressable
                        key={modeItem.key}
                        onPress={() => setComposeMode(modeItem.key)}
                        style={{
                          flex: 1,
                          paddingVertical: 8,
                          borderRadius: 9,
                          alignItems: 'center',
                          backgroundColor: active ? '#FFFFFF' : 'transparent',
                          shadowColor: active ? '#0F172A' : undefined,
                          shadowOpacity: active ? 0.06 : 0,
                          shadowRadius: active ? 3 : 0,
                        }}
                      >
                        <Text
                          style={{
                            fontSize: 12,
                            fontWeight: '700',
                            color: active ? '#009F50' : '#64748B',
                          }}
                        >
                          {modeItem.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              ) : null}

              {composeMode === 'template' && audienceData?.whatsappConnected ? (
                <View style={{ gap: 12 }}>
                  {/* Header + Sync Meta + New Template */}
                  <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                    <Text style={{ fontSize: 12.5, fontWeight: '800', color: '#0F172A', flex: 1 }}>
                      Approved Templates ({approvedTemplatesList.length})
                    </Text>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                      <Pressable
                        disabled={syncingTemplates}
                        onPress={() => void loadAudience(audience, true)}
                        style={{
                          flexDirection: 'row',
                          alignItems: 'center',
                          gap: 4,
                          paddingHorizontal: 10,
                          paddingVertical: 6,
                          borderRadius: 999,
                          borderWidth: 1,
                          borderColor: '#E2E8F0',
                          backgroundColor: '#FFFFFF',
                          opacity: syncingTemplates ? 0.6 : 1,
                        }}
                      >
                        {syncingTemplates ? (
                          <ActivityIndicator size="small" color="#475569" />
                        ) : (
                          <MaterialIcons name="sync" size={14} color="#475569" />
                        )}
                        <Text style={{ fontSize: 11.5, fontWeight: '700', color: '#475569' }}>
                          Sync Meta
                        </Text>
                      </Pressable>
                      <Pressable
                        onPress={openCreateTemplateModal}
                        style={{
                          flexDirection: 'row',
                          alignItems: 'center',
                          gap: 3,
                          paddingHorizontal: 10,
                          paddingVertical: 6,
                          borderRadius: 999,
                          borderWidth: 1,
                          borderColor: '#009F50',
                          backgroundColor: '#ECFDF5',
                        }}
                      >
                        <MaterialIcons name="add" size={14} color="#009F50" />
                        <Text style={{ fontSize: 11.5, fontWeight: '700', color: '#009F50' }}>
                          New
                        </Text>
                      </Pressable>
                    </View>
                  </View>

                  {syncStatusBanner ? (
                    <View
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: 6,
                        backgroundColor: '#F8FAFC',
                        borderRadius: 10,
                        borderWidth: 1,
                        borderColor: '#E2E8F0',
                        paddingHorizontal: 10,
                        paddingVertical: 7,
                      }}
                    >
                      <MaterialIcons name="info-outline" size={14} color="#475569" />
                      <Text style={{ fontSize: 11.5, color: '#475569', flex: 1 }}>{syncStatusBanner}</Text>
                    </View>
                  ) : null}

                  {/* Selectable Clean List of Approved Templates */}
                  {approvedTemplatesList.length > 0 ? (
                    <CleanListGroup>
                      {approvedTemplatesList.map((tpl, idx) => {
                        const sel = selectedTemplateName === tpl.name;
                        return (
                          <Pressable
                            key={tpl.id}
                            onPress={() => setSelectedTemplateName(tpl.name)}
                            style={{
                              flexDirection: 'row',
                              alignItems: 'center',
                              gap: 10,
                              paddingHorizontal: 13,
                              paddingVertical: 11,
                              backgroundColor: sel ? '#F0FDF4' : '#FFFFFF',
                              borderBottomWidth: idx < approvedTemplatesList.length - 1 ? 1 : 0,
                              borderBottomColor: '#F1F5F9',
                            }}
                          >
                            <MaterialIcons
                              name={sel ? 'radio-button-checked' : 'radio-button-unchecked'}
                              size={19}
                              color={sel ? '#009F50' : '#94A3B8'}
                            />
                            <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                                <Text
                                  numberOfLines={1}
                                  style={{
                                    fontSize: 13,
                                    fontWeight: '700',
                                    color: sel ? '#065F46' : '#0F172A',
                                    flexShrink: 1,
                                  }}
                                >
                                  {tpl.name}
                                </Text>
                                <View
                                  style={{
                                    paddingHorizontal: 6,
                                    paddingVertical: 1.5,
                                    borderRadius: 6,
                                    backgroundColor: '#ECFDF5',
                                  }}
                                >
                                  <Text style={{ fontSize: 10, fontWeight: '700', color: '#009F50' }}>
                                    {tpl.language || 'en_US'}
                                  </Text>
                                </View>
                              </View>
                              <Text numberOfLines={1} style={{ fontSize: 11.5, color: '#64748B' }}>
                                {tpl.bodyText?.trim() || 'Ready for WhatsApp Cloud API dispatch'}
                              </Text>
                            </View>
                          </Pressable>
                        );
                      })}
                    </CleanListGroup>
                  ) : (
                    <View
                      style={{
                        backgroundColor: '#FFFBEB',
                        borderRadius: 12,
                        padding: 12,
                        borderWidth: 1,
                        borderColor: '#FDE68A',
                        gap: 8,
                      }}
                    >
                      <Text style={{ fontSize: 12.5, fontWeight: '800', color: '#92400E' }}>
                        No Approved Meta Templates Found
                      </Text>
                      <Text style={{ fontSize: 11.5, color: '#78350F', lineHeight: 16 }}>
                        Install our pre-built BGOS starter pack in 1 tap, tap Sync Meta above if you already have templates, or customize one from the Starter Library.
                      </Text>
                      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                        <Pressable
                          disabled={installingStarters}
                          onPress={() => void handleProvisionStarters()}
                          style={{
                            paddingHorizontal: 12,
                            paddingVertical: 7,
                            borderRadius: 8,
                            backgroundColor: '#009F50',
                            opacity: installingStarters ? 0.65 : 1,
                            flexDirection: 'row',
                            alignItems: 'center',
                            gap: 5,
                          }}
                        >
                          {installingStarters ? (
                            <ActivityIndicator size="small" color="#FFFFFF" />
                          ) : (
                            <MaterialIcons name="auto-awesome" size={13} color="#FFFFFF" />
                          )}
                          <Text style={{ fontSize: 11.5, fontWeight: '700', color: '#FFFFFF' }}>
                            {installingStarters ? 'Installing...' : 'Install Starter Templates'}
                          </Text>
                        </Pressable>
                        <Pressable
                          onPress={openCreateTemplateModal}
                          style={{
                            paddingHorizontal: 12,
                            paddingVertical: 7,
                            borderRadius: 8,
                            borderWidth: 1,
                            borderColor: '#009F50',
                            backgroundColor: '#FFFFFF',
                          }}
                        >
                          <Text style={{ fontSize: 11.5, fontWeight: '700', color: '#009F50' }}>
                            Starter Library / Custom
                          </Text>
                        </Pressable>
                        <Pressable
                          onPress={() => setComposeMode('freeform')}
                          style={{
                            paddingHorizontal: 12,
                            paddingVertical: 7,
                            borderRadius: 8,
                            borderWidth: 1,
                            borderColor: '#D97706',
                            backgroundColor: '#FFFFFF',
                          }}
                        >
                          <Text style={{ fontSize: 11.5, fontWeight: '700', color: '#92400E' }}>
                            Use 1-Tap Message
                          </Text>
                        </Pressable>
                      </View>
                    </View>
                  )}

                  {audienceData.pendingTemplates?.length ? (
                    <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
                      <Text style={{ fontSize: 11, fontWeight: '700', color: '#64748B' }}>
                        Pending Meta review:
                      </Text>
                      {audienceData.pendingTemplates.slice(0, 4).map((pt) => (
                        <View
                          key={pt.id}
                          style={{
                            paddingHorizontal: 8,
                            paddingVertical: 3,
                            borderRadius: 999,
                            backgroundColor: '#FEF3C7',
                            borderWidth: 1,
                            borderColor: '#FDE68A',
                          }}
                        >
                          <Text style={{ fontSize: 10.5, fontWeight: '700', color: '#92400E' }}>
                            {pt.name}
                          </Text>
                        </View>
                      ))}
                    </View>
                  ) : null}

                  {/* Clean WhatsApp Message Preview & Smart Variables */}
                  {selectedApprovedTemplate ? (
                    <View style={{ gap: 10 }}>
                      <View
                        style={{
                          backgroundColor: '#F0FDF4',
                          borderRadius: 12,
                          padding: 12,
                          borderWidth: 1,
                          borderColor: '#BBF7D0',
                          gap: 4,
                        }}
                      >
                        <Text style={{ fontSize: 10.5, fontWeight: '800', color: '#065F46' }}>
                          WhatsApp Message Preview
                        </Text>
                        <Text style={{ fontSize: 12.5, color: '#0F172A', lineHeight: 18 }}>
                          {renderedTemplatePreview}
                        </Text>
                      </View>

                      {selectedTemplateVarIndices.length > 0 ? (
                        <View style={{ gap: 8 }}>
                          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                            <Text style={{ fontSize: 11.5, fontWeight: '700', color: '#64748B' }}>
                              Message Details
                            </Text>
                            {selectedTemplateVarIndices.length > 0 && selectedTemplateVarIndices.some((n) => n <= 2) ? (
                              <Pressable onPress={() => setShowAllTemplateVars((v) => !v)}>
                                <Text style={{ fontSize: 11, fontWeight: '700', color: '#009F50' }}>
                                  {showAllTemplateVars ? 'Hide auto fields' : 'Edit name / business slots'}
                                </Text>
                              </Pressable>
                            ) : null}
                          </View>

                          {selectedTemplateVarIndices.map((varNum, idx) => {
                            if (!showAllTemplateVars && varNum <= 2 && selectedTemplateVarIndices.length > 2) {
                              return null;
                            }
                            return (
                              <View key={varNum} style={{ gap: 4 }}>
                                <Text style={{ fontSize: 11, fontWeight: '700', color: '#64748B' }}>
                                  {varNum === 1
                                    ? 'Customer Name ({{1}})'
                                    : varNum === 2
                                      ? 'Business Name ({{2}})'
                                      : varNum === 3
                                        ? 'Offer / Update Note ({{3}})'
                                        : `Variable {{${varNum}}}`}
                                </Text>
                                <TextInput
                                  value={templateVarValues[idx] || ''}
                                  onChangeText={(txt) => {
                                    setTemplateVarValues((prev) => {
                                      const next = [...prev];
                                      next[idx] = txt;
                                      return next;
                                    });
                                  }}
                                  placeholder={
                                    varNum === 3
                                      ? 'e.g. 20% OFF this weekend! Reply to book.'
                                      : `Enter value for {{${varNum}}}`
                                  }
                                  placeholderTextColor="#94A3B8"
                                  style={ui.input}
                                />
                              </View>
                            );
                          })}
                        </View>
                      ) : null}
                    </View>
                  ) : null}
                </View>
              ) : (
                /* 1-Tap Personal WhatsApp Composer */
                <View style={{ gap: 10 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                    <Text style={{ fontSize: 12, fontWeight: '700', color: '#0F172A' }}>
                      Personal WhatsApp Message
                    </Text>
                    <View style={{ flexDirection: 'row', backgroundColor: '#F8FAFC', borderRadius: 10, borderWidth: 1, borderColor: '#E2E8F0', padding: 2, gap: 2 }}>
                      {(['english', 'hinglish'] as const).map((t) => {
                        const active = tone === t;
                        return (
                          <Pressable
                            key={t}
                            onPress={() => setTone(t)}
                            style={{
                              paddingHorizontal: 9,
                              paddingVertical: 3,
                              borderRadius: 8,
                              backgroundColor: active ? '#ECFDF5' : 'transparent',
                            }}
                          >
                            <Text style={{ fontSize: 10.5, fontWeight: '700', color: active ? '#009F50' : '#64748B' }}>
                              {t === 'hinglish' ? 'Hinglish' : 'English'}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </View>
                  </View>

                  <TextInput
                    value={campaignTitle}
                    onChangeText={setCampaignTitle}
                    placeholder="Campaign name (e.g. Weekend Offer)"
                    placeholderTextColor="#94A3B8"
                    style={ui.input}
                  />

                  <View style={{ flexDirection: 'row', gap: 8 }}>
                    <TextInput
                      value={customOffer}
                      onChangeText={setCustomOffer}
                      placeholder="Offer topic for AI (e.g. 20% OFF)"
                      placeholderTextColor="#94A3B8"
                      style={[ui.input, { flex: 1 }]}
                    />
                    <Pressable
                      disabled={generating}
                      onPress={() => void handleGenerateDraft(false)}
                      style={{
                        backgroundColor: '#FFFFFF',
                        borderWidth: 1,
                        borderColor: '#009F50',
                        borderRadius: 10,
                        paddingHorizontal: 12,
                        alignItems: 'center',
                        justifyContent: 'center',
                        flexDirection: 'row',
                        gap: 4,
                        opacity: generating ? 0.6 : 1,
                      }}
                    >
                      {generating ? (
                        <ActivityIndicator size="small" color="#009F50" />
                      ) : (
                        <MaterialIcons name="auto-awesome" size={15} color="#009F50" />
                      )}
                      <Text style={{ fontSize: 11.5, fontWeight: '700', color: '#009F50' }}>
                        AI Draft
                      </Text>
                    </Pressable>
                  </View>

                  <TextInput
                    multiline
                    numberOfLines={4}
                    value={whatsappMessage}
                    onChangeText={setWhatsappMessage}
                    placeholder="Write your broadcast message ({FirstName} personalizes automatically)..."
                    placeholderTextColor="#94A3B8"
                    style={[ui.input, { minHeight: 88, textAlignVertical: 'top', paddingTop: 10 }]}
                  />
                </View>
              )}

              {/* Compact Optional Attachment Section */}
              {showAttachmentEditor || Boolean(posterUrl) || Boolean(brochureUrl.trim()) ? (
                <View style={{ gap: 8, paddingTop: 8, borderTopWidth: 1, borderTopColor: '#F1F5F9' }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                    <Text style={{ fontSize: 11.5, fontWeight: '700', color: '#64748B' }}>
                      Optional Attachment (PDF / Link)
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
                        backgroundColor: '#ECFDF5',
                        borderWidth: 1,
                        borderColor: '#BBF7D0',
                      }}
                    >
                      {uploadingPdf ? (
                        <ActivityIndicator size="small" color="#009F50" />
                      ) : (
                        <MaterialIcons name="upload-file" size={14} color="#009F50" />
                      )}
                      <Text style={{ fontSize: 11, fontWeight: '700', color: '#009F50' }}>
                        {brochureUrl ? 'Replace PDF' : 'Upload PDF'}
                      </Text>
                    </Pressable>
                  </View>
                  {posterUrl ? (
                    <Image
                      source={{ uri: posterUrl }}
                      style={{ width: '100%', height: 160, borderRadius: 12, backgroundColor: '#F1F5F9' }}
                      resizeMode="cover"
                    />
                  ) : null}
                  {uploadedPdfName || brochureUrl.toLowerCase().endsWith('.pdf') ? (
                    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: '#ECFDF5', paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8, borderWidth: 1, borderColor: '#BBF7D0' }}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1 }}>
                        <MaterialIcons name="picture-as-pdf" size={15} color="#009F50" />
                        <Text numberOfLines={1} style={{ fontSize: 11, fontWeight: '700', color: '#009F50', flex: 1 }}>
                          {uploadedPdfName || 'Brochure PDF attached'}
                        </Text>
                      </View>
                      <Pressable onPress={() => { setBrochureUrl(''); setUploadedPdfName(null); }}>
                        <Text style={{ fontSize: 11, fontWeight: '700', color: '#DC2626' }}>Remove</Text>
                      </Pressable>
                    </View>
                  ) : null}
                  <TextInput
                    value={brochureUrl}
                    onChangeText={setBrochureUrl}
                    placeholder="Optional brochure or booking URL"
                    placeholderTextColor="#94A3B8"
                    autoCapitalize="none"
                    style={ui.input}
                  />
                </View>
              ) : (
                <Pressable
                  onPress={() => setShowAttachmentEditor(true)}
                  style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingTop: 4 }}
                >
                  <MaterialIcons name="attach-file" size={15} color="#64748B" />
                  <Text style={{ fontSize: 11.5, fontWeight: '700', color: '#64748B' }}>
                    Add optional PDF brochure or link
                  </Text>
                </Pressable>
              )}

              <Pressable
                accessibilityRole="button"
                disabled={
                  composeMode === 'template'
                    ? !selectedApprovedTemplate
                    : !whatsappMessage.trim()
                }
                onPress={() => {
                  setUnlockedStep(3);
                  setBroadcastStep(3);
                }}
                style={({ pressed }) => ({
                  backgroundColor: '#009F50',
                  borderRadius: 12,
                  paddingVertical: 12,
                  paddingHorizontal: 16,
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 6,
                  opacity:
                    (composeMode === 'template' ? !selectedApprovedTemplate : !whatsappMessage.trim())
                      ? 0.5
                      : pressed
                        ? 0.88
                        : 1,
                })}
              >
                <Text style={{ fontSize: 13.5, fontWeight: '800', color: '#FFFFFF' }}>
                  Continue to Send
                </Text>
                <MaterialIcons name="arrow-forward" size={16} color="#FFFFFF" />
              </Pressable>
            </Card>
          ) : (
            <Pressable
              disabled={unlockedStep < 2}
              onPress={() => {
                if (unlockedStep >= 2) setBroadcastStep(2);
              }}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                backgroundColor: '#FFFFFF',
                borderRadius: 14,
                borderWidth: 1,
                borderColor: '#E2E8F0',
                paddingHorizontal: 14,
                paddingVertical: 12,
                gap: 10,
                opacity: unlockedStep < 2 ? 0.65 : 1,
              }}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 }}>
                {unlockedStep >= 3 ? (
                  <View style={{ width: 28, height: 28, borderRadius: 14, backgroundColor: '#ECFDF5', alignItems: 'center', justifyContent: 'center' }}>
                    <MaterialIcons name="check" size={16} color="#009F50" />
                  </View>
                ) : (
                  <View style={{ width: 28, height: 28, borderRadius: 14, backgroundColor: '#F1F5F9', alignItems: 'center', justifyContent: 'center' }}>
                    <MaterialIcons name={unlockedStep < 2 ? 'lock-outline' : 'edit'} size={15} color="#64748B" />
                  </View>
                )}
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 12.5, fontWeight: '700', color: '#0F172A' }}>
                    2. Compose Broadcast
                  </Text>
                  <Text numberOfLines={1} style={{ fontSize: 11.5, color: '#64748B', marginTop: 1 }}>
                    {unlockedStep < 2
                      ? 'Complete Step 1 to select template & variables'
                      : selectedApprovedTemplate
                        ? `Template: ${selectedApprovedTemplate.name}`
                        : whatsappMessage.trim() || 'Ready to customize message'}
                  </Text>
                </View>
              </View>
              {unlockedStep >= 2 ? (
                <Text style={{ fontSize: 12, fontWeight: '700', color: '#009F50' }}>
                  {unlockedStep >= 3 ? 'Edit' : 'Open'}
                </Text>
              ) : null}
            </Pressable>
          )}

          {/* STEP 3: Final Review & Dispatch Broadcast */}
          {broadcastStep === 3 ? (
            <Card style={{ gap: 12 }}>
              <View style={[ui.row, { justifyContent: 'space-between', alignItems: 'center' }]}>
                <Text style={ui.heading}>3. Send Broadcast</Text>
                {audienceData?.whatsappConnected ? (
                  <Badge success label="Meta API Ready" />
                ) : (
                  <Badge label="1-Tap Mode" />
                )}
              </View>

              <View style={{ backgroundColor: '#F8FAFC', borderRadius: 12, borderWidth: 1, borderColor: '#E2E8F0', padding: 12, gap: 6 }}>
                <Text style={{ fontSize: 12, fontWeight: '700', color: '#0F172A' }}>
                  To: {selectedAudienceLabel} · {targetableCount} contact{targetableCount === 1 ? '' : 's'}
                </Text>
                {selectedApprovedTemplate ? (
                  <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                    <Text style={{ fontSize: 11.5, fontWeight: '700', color: '#009F50' }}>
                      Meta Template: {selectedApprovedTemplate.name} ({selectedApprovedTemplate.language || 'en_US'})
                    </Text>
                    <Pressable onPress={() => setBroadcastStep(2)}>
                      <Text style={{ fontSize: 11, fontWeight: '700', color: '#009F50' }}>Change</Text>
                    </Pressable>
                  </View>
                ) : (
                  <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                    <Text style={{ fontSize: 11.5, fontWeight: '700', color: '#B45309' }}>
                      No Approved Meta Template Selected
                    </Text>
                    <Pressable onPress={() => setBroadcastStep(2)}>
                      <Text style={{ fontSize: 11, fontWeight: '700', color: '#009F50' }}>Select in Step 2</Text>
                    </Pressable>
                  </View>
                )}
                <Text numberOfLines={3} style={{ fontSize: 11.5, color: '#475569', lineHeight: 16 }}>
                  {selectedApprovedTemplate ? renderedTemplatePreview : whatsappMessage.trim()}
                </Text>
                {posterUrl || brochureUrl.trim() ? (
                  <Text style={{ fontSize: 11, fontWeight: '700', color: '#009F50', marginTop: 2 }}>
                    Includes {[posterUrl ? 'AI Poster' : null, brochureUrl.trim() ? 'Attachment' : null].filter(Boolean).join(' + ')}
                  </Text>
                ) : null}
              </View>

              {audienceData?.whatsappConnected ? (
                <View style={{ gap: 10 }}>
                  <Action
                    label={
                      sending
                        ? 'Sending Broadcast…'
                        : !selectedApprovedTemplate
                          ? 'Select Approved Template in Step 2'
                          : `Send via WhatsApp API (${targetableCount})`
                    }
                    disabled={sending || !selectedApprovedTemplate}
                    onPress={() => void handleDispatch('whatsapp_api')}
                  />
                </View>
              ) : (
                <View style={{ backgroundColor: '#F8FAFC', borderRadius: 12, padding: 12, borderWidth: 1, borderColor: '#E2E8F0', gap: 6 }}>
                  <Text style={{ fontSize: 12, fontWeight: '700', color: '#0F172A' }}>
                    Send directly from your WhatsApp or connect Meta API
                  </Text>
                  <Text style={{ fontSize: 11.5, color: '#64748B', lineHeight: 16 }}>
                    Prepare a 1-tap personalized queue for your phone, or link your Business number for automated API delivery.
                  </Text>
                  <Pressable onPress={() => router.push('/whatsapp-agent')}>
                    <Text style={{ fontSize: 12, fontWeight: '700', color: '#009F50' }}>
                      Connect WhatsApp Agent →
                    </Text>
                  </Pressable>
                </View>
              )}

              <Action
                secondary={Boolean(audienceData?.whatsappConnected)}
                label={sending ? 'Preparing Queue…' : `Prepare 1-Tap Queue (${targetableCount})`}
                disabled={sending}
                onPress={() => void handleDispatch('prepare_share')}
              />

              {preparedRecipients.length > 0 ? (
                <View style={{ gap: 8, marginTop: 2 }}>
                  <Text style={{ fontSize: 12, fontWeight: '700', color: '#0F172A' }}>
                    Ready to Send ({preparedRecipients.length} Contacts)
                  </Text>
                  <CleanListGroup>
                    {preparedRecipients.map((r, idx) => (
                      <View
                        key={r.id}
                        style={{
                          flexDirection: 'row',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          paddingHorizontal: 12,
                          paddingVertical: 11,
                          borderBottomWidth: idx < preparedRecipients.length - 1 ? 1 : 0,
                          borderBottomColor: '#F1F5F9',
                          gap: 8,
                        }}
                      >
                        <View style={{ flex: 1, minWidth: 0 }}>
                          <Text numberOfLines={1} style={{ fontSize: 13.5, fontWeight: '700', color: '#0F172A' }}>
                            {r.name}
                          </Text>
                          <Text numberOfLines={1} style={{ fontSize: 11.5, color: '#64748B' }}>
                            {r.phone} · {r.source === 'customer' ? 'Customer' : 'Lead'}
                          </Text>
                        </View>
                        <Pressable
                          onPress={() => void markManualShareSent(r)}
                          style={{
                            flexDirection: 'row',
                            alignItems: 'center',
                            gap: 4,
                            backgroundColor: '#009F50',
                            paddingHorizontal: 11,
                            paddingVertical: 7,
                            borderRadius: 8,
                          }}
                        >
                          <MaterialIcons name="chat" size={14} color="#FFFFFF" />
                          <Text style={{ fontSize: 11.5, fontWeight: '700', color: '#FFFFFF' }}>Send</Text>
                        </Pressable>
                      </View>
                    ))}
                  </CleanListGroup>
                </View>
              ) : null}
            </Card>
          ) : (
            <Pressable
              disabled={unlockedStep < 3}
              onPress={() => {
                if (unlockedStep >= 3) setBroadcastStep(3);
              }}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                backgroundColor: '#FFFFFF',
                borderRadius: 14,
                borderWidth: 1,
                borderColor: '#E2E8F0',
                paddingHorizontal: 14,
                paddingVertical: 12,
                gap: 10,
                opacity: unlockedStep < 3 ? 0.65 : 1,
              }}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 }}>
                <View style={{ width: 28, height: 28, borderRadius: 14, backgroundColor: '#F1F5F9', alignItems: 'center', justifyContent: 'center' }}>
                  <MaterialIcons name={unlockedStep < 3 ? 'lock-outline' : 'send'} size={15} color="#64748B" />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 12.5, fontWeight: '700', color: '#0F172A' }}>
                    3. Send Broadcast
                  </Text>
                  <Text numberOfLines={1} style={{ fontSize: 11.5, color: '#64748B', marginTop: 1 }}>
                    {unlockedStep < 3 ? 'Complete Step 2 to unlock sending' : 'Ready to dispatch'}
                  </Text>
                </View>
              </View>
              {unlockedStep >= 3 ? (
                <Text style={{ fontSize: 12, fontWeight: '700', color: '#009F50' }}>Open</Text>
              ) : null}
            </Pressable>
          )}

          {/* Quiet Automation Rule Footer */}
          <Card style={{ gap: 6 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 13, fontWeight: '700', color: '#0F172A' }}>
                  Auto-Welcome New Leads on WhatsApp
                </Text>
                <Text style={{ fontSize: 11.5, color: '#64748B', lineHeight: 16, marginTop: 2 }}>
                  Automatically greet newly captured leads with your brochure &amp; booking link.
                </Text>
              </View>
              <Switch
                value={Boolean(workspaceRes.data?.automations?.leadAutoWelcome?.enabled)}
                disabled={savingAutoWelcome}
                trackColor={{ false: '#CBD5E1', true: '#BBF7D0' }}
                thumbColor={workspaceRes.data?.automations?.leadAutoWelcome?.enabled ? '#009F50' : '#FFFFFF'}
                onValueChange={(val) => void toggleLeadAutoWelcome(val)}
              />
            </View>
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
                      <View style={{ width: 38, height: 38, borderRadius: 10, backgroundColor: '#ECFDF5', borderWidth: 1, borderColor: '#BBF7D0', alignItems: 'center', justifyContent: 'center' }}>
                        <MaterialIcons name="folder" size={19} color="#009F50" />
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={{ fontSize: 14.5, fontWeight: '800', color: '#0F172A' }}>{grp.name}</Text>
                        <Text style={{ fontSize: 11.5, color: '#64748B' }}>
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
                        setUnlockedStep((prev) => (prev < 2 ? 2 : prev));
                        setBroadcastStep(2);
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
            <Text style={ui.heading}>Sent Log &amp; Deduplication</Text>
            <Text style={ui.caption}>
              Delivered numbers are logged here and automatically skipped on future broadcasts.
            </Text>

            <SearchPill
              value={sentSearch}
              onChangeText={setSentSearch}
              placeholder="Search phone number, name, or broadcast..."
            />

            {/* Group Filter Chips */}
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
              <Pressable
                onPress={() => setSentGroupFilter('all')}
                style={{
                  paddingHorizontal: 11,
                  paddingVertical: 5.5,
                  borderRadius: 999,
                  borderWidth: 1,
                  borderColor: sentGroupFilter === 'all' ? '#009F50' : '#E2E8F0',
                  backgroundColor: sentGroupFilter === 'all' ? '#ECFDF5' : '#FFFFFF',
                }}
              >
                <Text style={{ fontSize: 11.5, fontWeight: '700', color: sentGroupFilter === 'all' ? '#009F50' : '#475569' }}>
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
                      paddingHorizontal: 11,
                      paddingVertical: 5.5,
                      borderRadius: 999,
                      borderWidth: 1,
                      borderColor: active ? '#009F50' : '#E2E8F0',
                      backgroundColor: active ? '#ECFDF5' : '#FFFFFF',
                    }}
                  >
                    <Text style={{ fontSize: 11.5, fontWeight: '700', color: active ? '#009F50' : '#475569' }}>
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
                      paddingHorizontal: 11,
                      paddingVertical: 5.5,
                      borderRadius: 999,
                      borderWidth: 1,
                      borderColor: active ? '#009F50' : '#E2E8F0',
                      backgroundColor: active ? '#ECFDF5' : '#FFFFFF',
                    }}
                  >
                    <Text style={{ fontSize: 11.5, fontWeight: '700', color: active ? '#009F50' : '#475569' }}>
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
                  { key: 'sent', label: 'Sent' },
                  { key: 'failed', label: 'Failed' },
                ] as const
              ).map((st) => {
                const active = sentStatusFilter === st.key;
                return (
                  <Pressable
                    key={st.key}
                    onPress={() => setSentStatusFilter(st.key)}
                    style={{
                      paddingHorizontal: 12,
                      paddingVertical: 5.5,
                      borderRadius: 999,
                      borderWidth: 1,
                      borderColor: active ? '#009F50' : '#E2E8F0',
                      backgroundColor: active ? '#ECFDF5' : '#FFFFFF',
                    }}
                  >
                    <Text style={{ fontSize: 11.5, fontWeight: '700', color: active ? '#009F50' : '#475569' }}>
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
              <Text style={{ fontSize: 13.5, fontWeight: '800', color: '#0F172A' }}>No Sent Messages Found</Text>
              <Text style={{ fontSize: 11.5, color: '#64748B', textAlign: 'center' }}>
                Dispatched WhatsApp broadcast messages and numbers appear here automatically.
              </Text>
            </Card>
          ) : (
            <CleanListGroup>
              {filteredSentMessages.map((msg, idx) => (
                <View
                  key={msg.id}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    paddingHorizontal: 14,
                    paddingVertical: 11,
                    borderBottomWidth: idx < filteredSentMessages.length - 1 ? 1 : 0,
                    borderBottomColor: '#F1F5F9',
                    gap: 8,
                  }}
                >
                  <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                    <Text numberOfLines={1} style={{ fontSize: 13.5, fontWeight: '700', color: '#0F172A' }}>
                      {msg.recipientName}
                    </Text>
                    <Text numberOfLines={1} style={{ fontSize: 11.5, color: '#64748B' }}>
                      {msg.recipientPhone} · {msg.audienceLabel}
                    </Text>
                    <Text numberOfLines={1} style={{ fontSize: 10.5, color: '#94A3B8' }}>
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
                      paddingHorizontal: 9,
                      paddingVertical: 4,
                      borderRadius: 999,
                      borderWidth: 1,
                      borderColor: msg.status === 'failed' ? '#FECACA' : '#BBF7D0',
                      backgroundColor: msg.status === 'failed' ? '#FEF2F2' : '#ECFDF5',
                    }}
                  >
                    <Text
                      style={{
                        fontSize: 10.5,
                        fontWeight: '700',
                        color: msg.status === 'failed' ? '#DC2626' : '#009F50',
                      }}
                    >
                      {msg.status === 'failed' ? 'Failed' : 'Sent'}
                    </Text>
                  </View>
                </View>
              ))}
            </CleanListGroup>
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
        <View style={{ flex: 1, backgroundColor: 'rgba(15, 23, 42, 0.4)', justifyContent: 'center', padding: 16 }}>
          <View style={{ backgroundColor: '#FFFFFF', borderRadius: 16, padding: 18, gap: 12, maxHeight: '85%', maxWidth: 440, width: '100%', alignSelf: 'center' }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 15.5, fontWeight: '800', color: '#0F172A' }}>
                  Add to {manageGroupTarget?.name}
                </Text>
                <Text style={{ fontSize: 11.5, color: '#64748B' }}>
                  Select existing Leads &amp; Customers with phone numbers
                </Text>
              </View>
              <Pressable onPress={() => setManageGroupTarget(null)} hitSlop={8}>
                <MaterialIcons name="close" size={20} color="#64748B" />
              </Pressable>
            </View>

            <SearchPill
              value={candidateSearch}
              onChangeText={setCandidateSearch}
              placeholder="Filter by name or phone..."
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
        <View style={{ flex: 1, backgroundColor: 'rgba(15, 23, 42, 0.4)', justifyContent: 'center', padding: 20 }}>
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

      {/* Create & Submit Custom Meta Template Modal */}
      <Modal
        visible={templateModalOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setTemplateModalOpen(false)}
      >
        <View style={{ flex: 1, backgroundColor: 'rgba(15, 23, 42, 0.4)', justifyContent: 'center', padding: 16 }}>
          <View style={{ backgroundColor: '#FFFFFF', borderRadius: 18, padding: 18, gap: 12, maxHeight: '88%', maxWidth: 460, width: '100%', alignSelf: 'center' }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 16, fontWeight: '800', color: '#0F172A' }}>
                  WhatsApp Template Studio
                </Text>
                <Text style={{ fontSize: 11.5, color: '#64748B', marginTop: 2 }}>
                  Pick a BGOS starter pack blueprint or write a custom template for Meta review.
                </Text>
              </View>
              <Pressable onPress={() => setTemplateModalOpen(false)} hitSlop={8}>
                <MaterialIcons name="close" size={20} color="#64748B" />
              </Pressable>
            </View>

            <View
              style={{
                flexDirection: 'row',
                backgroundColor: '#F1F5F9',
                borderRadius: 10,
                padding: 3,
                gap: 4,
              }}
            >
              {(
                [
                  { id: 'library' as const, label: 'Starter Library' },
                  { id: 'custom' as const, label: 'Custom Template' },
                ] as const
              ).map((tab) => {
                const active = templateModalTab === tab.id;
                return (
                  <Pressable
                    key={tab.id}
                    onPress={() => setTemplateModalTab(tab.id)}
                    style={{
                      flex: 1,
                      paddingVertical: 7,
                      borderRadius: 8,
                      alignItems: 'center',
                      backgroundColor: active ? '#FFFFFF' : 'transparent',
                    }}
                  >
                    <Text
                      style={{
                        fontSize: 12,
                        fontWeight: '700',
                        color: active ? '#0F172A' : '#64748B',
                      }}
                    >
                      {tab.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            {templateModalTab === 'library' ? (
              <>
                <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ gap: 10 }}>
                  {starterLibraryList.map((bp) => (
                    <View
                      key={bp.key}
                      style={{
                        borderWidth: 1,
                        borderColor: '#E2E8F0',
                        borderRadius: 12,
                        padding: 12,
                        backgroundColor: '#F8FAFC',
                        gap: 8,
                      }}
                    >
                      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                        <Text style={{ fontSize: 13, fontWeight: '800', color: '#0F172A', flex: 1 }}>
                          {bp.label}
                        </Text>
                        <View
                          style={{
                            paddingHorizontal: 8,
                            paddingVertical: 3,
                            borderRadius: 999,
                            backgroundColor: bp.category === 'UTILITY' ? '#EFF6FF' : '#ECFDF5',
                          }}
                        >
                          <Text
                            style={{
                              fontSize: 10,
                              fontWeight: '800',
                              color: bp.category === 'UTILITY' ? '#1D4ED8' : '#009F50',
                            }}
                          >
                            {bp.category}
                          </Text>
                        </View>
                      </View>
                      {bp.description ? (
                        <Text style={{ fontSize: 11, color: '#64748B', lineHeight: 15 }}>
                          {bp.description}
                        </Text>
                      ) : null}
                      <Text style={{ fontSize: 12, color: '#334155', lineHeight: 17 }}>
                        {bp.bodyText}
                      </Text>
                      {bp.ctaUrl ? (
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                          <MaterialIcons name="open-in-new" size={12} color="#009F50" />
                          <Text style={{ fontSize: 11, fontWeight: '700', color: '#009F50', flex: 1 }} numberOfLines={1}>
                            {bp.ctaLabel || 'Visit Website'} · {bp.ctaUrl}
                          </Text>
                        </View>
                      ) : null}
                      <Pressable
                        onPress={() => {
                          setCustomTplName(bp.name);
                          setCustomTplCategory(bp.category);
                          setCustomTplLanguage(bp.language || 'en_US');
                          setCustomTplBody(bp.bodyText);
                          setCustomTplCtaLabel(bp.ctaLabel || '');
                          setCustomTplCtaUrl(bp.ctaUrl || '');
                          setTemplateModalTab('custom');
                        }}
                        style={{
                          paddingVertical: 8,
                          borderRadius: 9,
                          backgroundColor: '#FFFFFF',
                          borderWidth: 1,
                          borderColor: '#009F50',
                          alignItems: 'center',
                        }}
                      >
                        <Text style={{ fontSize: 12, fontWeight: '800', color: '#009F50' }}>
                          Customize &amp; Use
                        </Text>
                      </Pressable>
                    </View>
                  ))}
                </ScrollView>

                <View style={{ flexDirection: 'row', gap: 10, paddingTop: 4 }}>
                  <Pressable
                    onPress={() => setTemplateModalOpen(false)}
                    style={{
                      flex: 1,
                      paddingVertical: 11,
                      borderRadius: 10,
                      borderWidth: 1,
                      borderColor: '#E2E8F0',
                      alignItems: 'center',
                    }}
                  >
                    <Text style={{ fontSize: 13, fontWeight: '700', color: '#64748B' }}>Close</Text>
                  </Pressable>
                  <Pressable
                    disabled={installingStarters}
                    onPress={() => {
                      setTemplateModalOpen(false);
                      void handleProvisionStarters();
                    }}
                    style={{
                      flex: 2,
                      paddingVertical: 11,
                      borderRadius: 10,
                      backgroundColor: '#009F50',
                      alignItems: 'center',
                      opacity: installingStarters ? 0.6 : 1,
                    }}
                  >
                    {installingStarters ? (
                      <ActivityIndicator size="small" color="#FFFFFF" />
                    ) : (
                      <Text style={{ fontSize: 13, fontWeight: '800', color: '#FFFFFF' }}>
                        Install All Starters
                      </Text>
                    )}
                  </Pressable>
                </View>
              </>
            ) : (
              <>
                <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ gap: 12 }}>
                  <View style={{ gap: 5 }}>
                    <Text style={{ fontSize: 11.5, fontWeight: '700', color: '#0F172A' }}>Template Name</Text>
                    <TextInput
                      value={customTplName}
                      onChangeText={setCustomTplName}
                      autoCapitalize="none"
                      placeholder="e.g. business_special_offer"
                      placeholderTextColor="#94A3B8"
                      style={{
                        borderWidth: 1,
                        borderColor: '#E2E8F0',
                        borderRadius: 10,
                        paddingHorizontal: 12,
                        paddingVertical: 9,
                        fontSize: 12.5,
                        color: '#0F172A',
                        backgroundColor: '#F8FAFC',
                      }}
                    />
                  </View>

                  <View style={{ flexDirection: 'row', gap: 10 }}>
                    <View style={{ flex: 1, gap: 5 }}>
                      <Text style={{ fontSize: 11.5, fontWeight: '700', color: '#0F172A' }}>Category</Text>
                      <View style={{ flexDirection: 'row', gap: 6 }}>
                        {(['MARKETING', 'UTILITY'] as const).map((cat) => {
                          const active = customTplCategory === cat;
                          return (
                            <Pressable
                              key={cat}
                              onPress={() => setCustomTplCategory(cat)}
                              style={{
                                flex: 1,
                                paddingVertical: 7,
                                borderRadius: 9,
                                alignItems: 'center',
                                borderWidth: 1,
                                borderColor: active ? '#009F50' : '#E2E8F0',
                                backgroundColor: active ? '#ECFDF5' : '#FFFFFF',
                              }}
                            >
                              <Text style={{ fontSize: 11, fontWeight: '700', color: active ? '#009F50' : '#475569' }}>
                                {cat === 'MARKETING' ? 'Marketing' : 'Utility'}
                              </Text>
                            </Pressable>
                          );
                        })}
                      </View>
                    </View>

                    <View style={{ flex: 1, gap: 5 }}>
                      <Text style={{ fontSize: 11.5, fontWeight: '700', color: '#0F172A' }}>Language</Text>
                      <View style={{ flexDirection: 'row', gap: 6 }}>
                        {[
                          { code: 'en_US' as const, label: 'English' },
                          { code: 'hi' as const, label: 'Hindi' },
                        ].map((lang) => {
                          const active = customTplLanguage === lang.code;
                          return (
                            <Pressable
                              key={lang.code}
                              onPress={() => setCustomTplLanguage(lang.code)}
                              style={{
                                flex: 1,
                                paddingVertical: 7,
                                borderRadius: 9,
                                alignItems: 'center',
                                borderWidth: 1,
                                borderColor: active ? '#009F50' : '#E2E8F0',
                                backgroundColor: active ? '#ECFDF5' : '#FFFFFF',
                              }}
                            >
                              <Text style={{ fontSize: 11, fontWeight: '700', color: active ? '#009F50' : '#475569' }}>
                                {lang.label}
                              </Text>
                            </Pressable>
                          );
                        })}
                      </View>
                    </View>
                  </View>

                  <View style={{ gap: 5 }}>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                      <Text style={{ fontSize: 11.5, fontWeight: '700', color: '#0F172A' }}>Message Body</Text>
                      <Text style={{ fontSize: 10.5, color: '#64748B' }}>{'{{1}} Name · {{2}} Business'}</Text>
                    </View>
                    <TextInput
                      multiline
                      numberOfLines={4}
                      value={customTplBody}
                      onChangeText={setCustomTplBody}
                      placeholder="Hi {{1}}, {{2}} has a special offer for you: {{3}}."
                      placeholderTextColor="#94A3B8"
                      style={{
                        borderWidth: 1,
                        borderColor: '#E2E8F0',
                        borderRadius: 10,
                        paddingHorizontal: 12,
                        paddingVertical: 10,
                        minHeight: 92,
                        textAlignVertical: 'top',
                        fontSize: 12.5,
                        color: '#0F172A',
                        backgroundColor: '#F8FAFC',
                      }}
                    />
                  </View>

                  <View style={{ gap: 6 }}>
                    <Text style={{ fontSize: 11.5, fontWeight: '700', color: '#0F172A' }}>
                      Website / App CTA Link (Optional)
                    </Text>
                    <View style={{ flexDirection: 'row', gap: 8 }}>
                      <TextInput
                        value={customTplCtaLabel}
                        onChangeText={setCustomTplCtaLabel}
                        placeholder="Button Label"
                        placeholderTextColor="#94A3B8"
                        style={{
                          flex: 1,
                          borderWidth: 1,
                          borderColor: '#E2E8F0',
                          borderRadius: 10,
                          paddingHorizontal: 10,
                          paddingVertical: 8,
                          fontSize: 12,
                          color: '#0F172A',
                          backgroundColor: '#F8FAFC',
                        }}
                      />
                      <TextInput
                        value={customTplCtaUrl}
                        onChangeText={setCustomTplCtaUrl}
                        autoCapitalize="none"
                        keyboardType="url"
                        placeholder="https://bgos.site"
                        placeholderTextColor="#94A3B8"
                        style={{
                          flex: 1.5,
                          borderWidth: 1,
                          borderColor: '#E2E8F0',
                          borderRadius: 10,
                          paddingHorizontal: 10,
                          paddingVertical: 8,
                          fontSize: 12,
                          color: '#0F172A',
                          backgroundColor: '#F8FAFC',
                        }}
                      />
                    </View>
                  </View>

                  {customTplBody.trim() ? (
                    <View style={{ backgroundColor: '#ECFDF5', borderRadius: 12, padding: 10, borderWidth: 1, borderColor: '#BBF7D0', gap: 6 }}>
                      <Text style={{ fontSize: 10.5, fontWeight: '800', color: '#065F46' }}>WhatsApp Preview</Text>
                      <Text style={{ fontSize: 12, color: '#0F172A', lineHeight: 17 }}>
                        {customTplBody
                          .replace(/\{\{1\}\}/g, 'Priya')
                          .replace(/\{\{2\}\}/g, workspaceRes.data?.bookingPageConfig?.businessName || 'Our Business')
                          .replace(/\{\{3\}\}/g, 'Weekend priority offer is live now')}
                      </Text>
                      {customTplCtaUrl.trim() ? (
                        <View
                          style={{
                            borderTopWidth: 1,
                            borderTopColor: '#BBF7D0',
                            paddingTop: 6,
                            flexDirection: 'row',
                            alignItems: 'center',
                            justifyContent: 'center',
                            gap: 5,
                          }}
                        >
                          <MaterialIcons name="open-in-new" size={13} color="#009F50" />
                          <Text style={{ fontSize: 12, fontWeight: '800', color: '#009F50' }}>
                            {customTplCtaLabel.trim() || 'Visit Website'}
                          </Text>
                        </View>
                      ) : null}
                    </View>
                  ) : null}
                </ScrollView>

                <View style={{ flexDirection: 'row', gap: 10, paddingTop: 4 }}>
                  <Pressable
                    onPress={() => setTemplateModalOpen(false)}
                    style={{
                      flex: 1,
                      paddingVertical: 11,
                      borderRadius: 10,
                      borderWidth: 1,
                      borderColor: '#E2E8F0',
                      alignItems: 'center',
                    }}
                  >
                    <Text style={{ fontSize: 13, fontWeight: '700', color: '#64748B' }}>Cancel</Text>
                  </Pressable>
                  <Pressable
                    disabled={submittingTemplate}
                    onPress={() => void handleSubmitCustomTemplate()}
                    style={{
                      flex: 2,
                      paddingVertical: 11,
                      borderRadius: 10,
                      backgroundColor: '#009F50',
                      alignItems: 'center',
                      opacity: submittingTemplate ? 0.6 : 1,
                    }}
                  >
                    {submittingTemplate ? (
                      <ActivityIndicator size="small" color="#FFFFFF" />
                    ) : (
                      <Text style={{ fontSize: 13, fontWeight: '800', color: '#FFFFFF' }}>Submit to Meta</Text>
                    )}
                  </Pressable>
                </View>
              </>
            )}
          </View>
        </View>
      </Modal>
    </Screen>
  );
}

export default withProtectedRoute(WhatsAppCampaignsScreen);
