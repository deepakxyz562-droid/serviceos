'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import {
  AlertTriangle,
  CheckCircle2,
  Copy,
  Database,
  Globe,
  Loader2,
  Mail,
  Pause,
  Play,
  RefreshCw,
  Search,
  Send,
  ShieldCheck,
  Sparkles,
  Upload,
  Users,
} from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Textarea } from '@/components/ui/textarea';
import { Switch } from '@/components/ui/switch';
import { authFetch } from '@/lib/api';
import {
  BGOS_GROWTH_SEQUENCE_STEPS,
  BGOS_SEGMENT_DEFINITIONS,
  type BgosBusinessSegment,
  renderBgosGrowthSequenceEmail,
} from '@/lib/emails/bgos/growth-sequence';

interface SesDnsRecord {
  purpose: string;
  type: 'CNAME' | 'MX' | 'TXT';
  name: string;
  value: string;
  priority?: number;
}

interface SesDomainStatus {
  domain: string;
  region: string;
  verifiedForSending: boolean;
  verificationStatus: string;
  dkimStatus: string;
  dkimTokens: string[];
  mailFromDomain: string | null;
  mailFromStatus: string;
  productionAccess: boolean;
  max24HourSend: number;
  maxSendRate: number;
  sentLast24Hours: number;
  dnsRecords: SesDnsRecord[];
  error?: string;
}

interface GrowthConfig {
  pilotLimit: number;
  dailyLimit: number;
  batchSize: number;
  stepDelaysDays: number[];
  fromEmail: string;
  fromName: string;
  replyTo: string;
  providerId: string | null;
  configurationSet: string | null;
  permissionConfirmed: boolean;
  permissionNote: string;
  promoBannerImageUrl: string;
  trackingBaseUrl: string;
  auditUrl: string;
  signupUrl: string;
  demoUrl: string;
  regularPriceUsd: number;
  launchPriceUsd: number;
  trialDays: number;
  subjectOverrides: Record<string, string>;
  customIntroOverrides: Record<string, string>;
  autoPausedReason?: string | null;
  lastRunAt?: string | null;
  lastImportAt?: string | null;
}

interface DashboardResponse {
  campaign: {
    id: string;
    name: string;
    status: string;
    type: string;
  };
  config: GrowthConfig;
  stats: {
    totalRecipients: number;
    pendingCount: number;
    sentCount: number;
    deliveredCount: number;
    clickedCount: number;
    bouncedCount: number;
    complainedCount: number;
    unsubscribedCount: number;
    failedCount: number;
    sentLast24h: number;
    pilotRemaining: number;
    dailyRemaining: number;
  };
  queueHealth?: {
    dueNowCount: number;
    waitingScheduleCount: number;
    earliestNextSendAt: string | null;
    completedCount: number;
  };
  segmentCounts: Record<string, number>;
  stepCounts: Record<number, number>;
  activeProviders: Array<{
    id: string;
    name: string;
    providerType: string;
    fromEmail: string;
    fromName: string;
    isDefaultTransactional: boolean;
    isDefaultMarketing: boolean;
  }>;
  recentRecipients: Array<{
    id: string;
    businessName: string;
    email: string;
    status: string;
    sentAt: string | null;
    clickedAt: string | null;
    error: string | null;
    metadata: {
      segmentKey: BgosBusinessSegment;
      segmentLabel: string;
      city: string;
      currentStep: number;
      priority: number;
    };
  }>;
  sesDomain?: SesDomainStatus;
}

interface FieserosAudienceRecord {
  email: string;
  tenantId: string | null;
  userId: string | null;
  businessName: string;
  category: string;
  segmentKey: BgosBusinessSegment;
  segmentLabel: string;
  priority: number;
  city: string;
  state: string;
  country: string;
  phone: string;
  website: string;
  gbpUrl: string;
  claimed: boolean;
  listingTier: string;
  sourceType: 'claimed_owner' | 'unclaimed_listing' | 'registered_user' | 'customer_user';
  alreadyUsesBgos: boolean;
  isSuppressed: boolean;
  alreadyInCampaign: boolean;
  campaignMessageStatus: string | null;
  campaignCurrentStep: number;
}

interface FieserosAudienceResponse {
  items: FieserosAudienceRecord[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  summary: {
    totalDiscoverable: number;
    claimedOwners: number;
    unclaimedListings: number;
    registeredUsers: number;
    customerUsers: number;
    internationalCount: number;
    indiaCount: number;
    alreadyBgosCount: number;
    alreadyInCampaignCount: number;
    suppressedCount: number;
    readyEligibleCount: number;
  };
}

/** Splits CSV text into logical row strings while respecting quoted newlines. */
function splitCsvLogicalLines(csvText: string): string[] {
  const cleaned = csvText.replace(/^\uFEFF/, '');
  const lines: string[] = [];
  let start = 0;
  let inQuotes = false;

  for (let i = 0; i < cleaned.length; i++) {
    const ch = cleaned[i];
    if (ch === '"') {
      if (inQuotes && cleaned[i + 1] === '"') {
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (!inQuotes && (ch === '\n' || ch === '\r')) {
      if (ch === '\r' && cleaned[i + 1] === '\n') {
        const line = cleaned.slice(start, i);
        if (line.trim()) lines.push(line);
        i++;
        start = i + 1;
      } else {
        const line = cleaned.slice(start, i);
        if (line.trim()) lines.push(line);
        start = i + 1;
      }
    }
  }
  const tail = cleaned.slice(start);
  if (tail.trim()) lines.push(tail);
  return lines;
}

export function BgosGrowthMailerSection() {
  const [data, setData] = useState<DashboardResponse | null>(null);
  const [configDraft, setConfigDraft] = useState<GrowthConfig | null>(null);
  const [sesStatus, setSesStatus] = useState<SesDomainStatus | null>(null);
  const [sesDomainInput, setSesDomainInput] = useState('tryfieseros.io');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [refreshingSes, setRefreshingSes] = useState(false);
  const [savingProvider, setSavingProvider] = useState(false);
  const [showDnsSetup, setShowDnsSetup] = useState(false);
  const [uploadingCsv, setUploadingCsv] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<{
    done: number;
    total: number;
    accepted: number;
    skipped: number;
  } | null>(null);

  const [activeStep, setActiveStep] = useState<1 | 2 | 3 | 4 | 5>(1);
  const [previewSegment, setPreviewSegment] = useState<BgosBusinessSegment>('restaurants');
  const [previewBusiness, setPreviewBusiness] = useState('Sunrise Bistro');
  const [previewCity, setPreviewCity] = useState('Austin');
  const [testEmail, setTestEmail] = useState('');
  const [sendingTest, setSendingTest] = useState(false);
  const [runningTick, setRunningTick] = useState(false);

  const [audienceTab, setAudienceTab] = useState<'fieseros' | 'csv'>('fieseros');
  const [fieserosData, setFieserosData] = useState<FieserosAudienceResponse | null>(null);
  const [fieserosLoading, setFieserosLoading] = useState(false);
  const [fieserosError, setFieserosError] = useState<string | null>(null);
  const [fieserosActionBusy, setFieserosActionBusy] = useState(false);
  const [fieserosSearch, setFieserosSearch] = useState('');
  const [fieserosRegion, setFieserosRegion] = useState<'all' | 'international' | 'india'>('all');
  const [fieserosSource, setFieserosSource] = useState<string>('all');
  const [fieserosHideBgos, setFieserosHideBgos] = useState(true);
  const [fieserosHideImported, setFieserosHideImported] = useState(false);
  const [fieserosIncludeCustomers, setFieserosIncludeCustomers] = useState(false);
  const [fieserosPage, setFieserosPage] = useState(1);
  const [selectedFieserosEmails, setSelectedFieserosEmails] = useState<string[]>([]);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const loadFieserosUsers = useCallback(
    async (opts?: { page?: number }) => {
      setFieserosLoading(true);
      setFieserosError(null);
      try {
        const targetPage = opts?.page ?? fieserosPage;
        const params = new URLSearchParams({
          search: fieserosSearch,
          region: fieserosRegion,
          source: fieserosSource,
          hideBgos: fieserosHideBgos ? '1' : '0',
          hideImported: fieserosHideImported ? '1' : '0',
          includeCustomers: fieserosIncludeCustomers ? '1' : '0',
          page: String(targetPage),
          limit: '50',
        });
        const res = await authFetch(
          `/api/superadmin/bgos-growth-campaign/fieseros-users?${params.toString()}`,
        );
        const json = await res.json();
        if (!res.ok) throw new Error(json?.error || 'Failed to load Fieseros users');
        setFieserosData(json);
      } catch (err: any) {
        const msg = err?.message || 'Could not load Fieseros Marketplace emails';
        setFieserosError(msg);
        toast.error(msg);
      } finally {
        setFieserosLoading(false);
      }
    },
    [
      fieserosPage,
      fieserosSearch,
      fieserosRegion,
      fieserosSource,
      fieserosHideBgos,
      fieserosHideImported,
      fieserosIncludeCustomers,
    ],
  );

  const loadDashboard = useCallback(async (domain = 'tryfieseros.io') => {
    setLoading(true);
    try {
      const res = await authFetch(
        `/api/superadmin/bgos-growth-campaign?domain=${encodeURIComponent(domain)}`,
      );
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || 'Failed to load BGOS growth mailer');
      setData(json);
      setConfigDraft(json.config);
      if (json.sesDomain && !json.sesDomain.error) {
        setSesStatus(json.sesDomain);
      }
    } catch (err: any) {
      toast.error(err?.message || 'Could not load BGOS Growth Mailer');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  useEffect(() => {
    void loadFieserosUsers();
  }, [loadFieserosUsers]);

  const toggleFieserosEmail = (email: string) => {
    setSelectedFieserosEmails((prev) =>
      prev.includes(email) ? prev.filter((e) => e !== email) : [...prev, email],
    );
  };

  const toggleSelectAllFieserosPage = () => {
    const pageSelectable = (fieserosData?.items || [])
      .filter((r) => !r.isSuppressed)
      .map((r) => r.email);
    if (pageSelectable.length === 0) return;
    const allSelected = pageSelectable.every((em) => selectedFieserosEmails.includes(em));
    if (allSelected) {
      setSelectedFieserosEmails((prev) => prev.filter((em) => !pageSelectable.includes(em)));
    } else {
      setSelectedFieserosEmails((prev) => Array.from(new Set([...prev, ...pageSelectable])));
    }
  };

  const handleFieserosAction = async (
    action: 'import_selected' | 'import_filtered' | 'send_selected_now',
  ) => {
    if (action !== 'import_filtered' && selectedFieserosEmails.length === 0) {
      toast.error('Select at least one Fieseros Marketplace email first.');
      return;
    }
    if (action === 'send_selected_now' && !configDraft?.permissionConfirmed) {
      toast.error('Enable Consent & Bulk-Sender Permission Confirmation below before sending.');
      return;
    }

    setFieserosActionBusy(true);
    try {
      const payload =
        action === 'import_filtered'
          ? {
              action,
              filters: {
                search: fieserosSearch,
                region: fieserosRegion,
                source: fieserosSource,
                hideBgosUsers: fieserosHideBgos,
                hideAlreadyImported: true,
                includeCustomerUsers: fieserosIncludeCustomers,
                hideSuppressed: true,
              },
            }
          : action === 'send_selected_now'
            ? {
                action,
                emails: selectedFieserosEmails,
                step: activeStep,
              }
            : {
                action,
                emails: selectedFieserosEmails,
              };

      const res = await authFetch('/api/superadmin/bgos-growth-campaign/fieseros-users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || 'Action failed');

      if (json.dashboard) {
        setData((prev) => (prev ? { ...prev, ...json.dashboard } : json.dashboard));
      }

      if (action === 'send_selected_now') {
        toast.success(
          `Step ${activeStep} sent to ${json.sent || 0} Fieseros recipient(s)` +
            (json.skippedSuppressed ? ` · ${json.skippedSuppressed} suppressed skipped` : '') +
            (json.failed ? ` · ${json.failed} failed` : ''),
        );
      } else {
        const s = json.summary || {};
        toast.success(
          `Queued ${(s.accepted || 0).toLocaleString()} Fieseros email(s) into campaign` +
            (s.duplicates ? ` (${s.duplicates} already queued)` : ''),
        );
      }

      if (action !== 'import_filtered') {
        setSelectedFieserosEmails([]);
      }
      await loadFieserosUsers();
    } catch (err: any) {
      toast.error(err?.message || 'Could not process Fieseros recipients');
    } finally {
      setFieserosActionBusy(false);
    }
  };

  const handleRefreshSes = async () => {
    setRefreshingSes(true);
    try {
      const res = await authFetch(
        `/api/superadmin/outreach/ses-domain?domain=${encodeURIComponent(sesDomainInput)}`,
      );
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || 'SES lookup failed');
      setSesStatus(json.status);
      toast.success(
        json.status?.verifiedForSending
          ? `${sesDomainInput} is verified for SES sending`
          : `Refreshed ${sesDomainInput} SES status (${json.status?.dkimStatus || 'PENDING'})`,
      );
    } catch (err: any) {
      toast.error(err?.message || 'Failed to inspect AWS SES domain');
    } finally {
      setRefreshingSes(false);
    }
  };

  const handleCreateSesProvider = async () => {
    if (!configDraft) return;
    setSavingProvider(true);
    try {
      const res = await authFetch('/api/superadmin/outreach/ses-domain', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          domain: sesDomainInput,
          fromEmail: configDraft.fromEmail || `hello@${sesDomainInput}`,
          fromName: configDraft.fromName || 'BGOS Growth Team',
          replyTo: configDraft.replyTo || configDraft.fromEmail || `hello@${sesDomainInput}`,
          createProvider: true,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || 'Could not save AWS SES provider');
      if (json.status) setSesStatus(json.status);
      if (json.provider?.id) {
        await authFetch('/api/superadmin/bgos-growth-campaign', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ providerId: json.provider.id }),
        });
      }
      toast.success(`Saved AWS SES provider (${json.provider?.fromEmail || sesDomainInput})`);
      await loadDashboard(sesDomainInput);
    } catch (err: any) {
      toast.error(err?.message || 'Failed to create SES provider');
    } finally {
      setSavingProvider(false);
    }
  };

  const handleSaveConfig = async (
    nextStatus?: string,
    overrideConfig?: Partial<GrowthConfig>,
  ) => {
    if (!configDraft) return;
    const mergedDraft = overrideConfig ? { ...configDraft, ...overrideConfig } : configDraft;
    if (overrideConfig) setConfigDraft(mergedDraft);
    setSaving(true);
    try {
      const res = await authFetch('/api/superadmin/bgos-growth-campaign', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...mergedDraft,
          ...(nextStatus ? { status: nextStatus } : {}),
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || 'Failed to save settings');
      setData((prev) => (prev ? { ...prev, ...json } : json));
      setConfigDraft(json.config);
      toast.success(
        nextStatus === 'running'
          ? 'BGOS Growth Campaign activated (RUNNING)'
          : nextStatus === 'paused'
            ? 'BGOS Growth Campaign paused'
            : overrideConfig && 'permissionConfirmed' in overrideConfig
              ? overrideConfig.permissionConfirmed
                ? 'Permission consent confirmed'
                : 'Permission consent disabled'
              : 'Campaign settings saved',
      );
    } catch (err: any) {
      toast.error(err?.message || 'Failed to save campaign settings');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleConsent = (checked: boolean) => {
    void handleSaveConfig(undefined, { permissionConfirmed: checked });
  };

  const handleCsvFileSelected = async (file: File | null) => {
    if (!file) return;
    setUploadingCsv(true);
    setUploadProgress(null);
    try {
      const text = await file.text();
      const lines = splitCsvLogicalLines(text);
      if (lines.length < 2) {
        throw new Error('CSV must include a header row and at least one business contact row.');
      }

      const headerLine = lines[0];
      const dataLines = lines.slice(1);
      const chunkSize = 2000;
      const totalChunks = Math.ceil(dataLines.length / chunkSize);

      let totalAccepted = 0;
      let totalSkipped = 0;

      for (let idx = 0; idx < totalChunks; idx++) {
        const chunk = dataLines.slice(idx * chunkSize, (idx + 1) * chunkSize);
        const chunkCsv = `${headerLine}\n${chunk.join('\n')}`;
        const isFinal = idx === totalChunks - 1;
        const res = await authFetch(
          `/api/superadmin/bgos-growth-campaign/import${isFinal ? '' : '?summaryOnly=1'}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ csvText: chunkCsv }),
          },
        );
        const json = await res.json();
        if (!res.ok) throw new Error(json?.error || `CSV chunk ${idx + 1} failed`);

        const s = json.summary || {};
        totalAccepted += Number(s.accepted || 0);
        totalSkipped +=
          Number(s.duplicates || 0) +
          Number(s.invalid || 0) +
          Number(s.suppressed || 0) +
          Number(s.roleSkipped || 0);

        setUploadProgress({
          done: Math.min(dataLines.length, (idx + 1) * chunkSize),
          total: dataLines.length,
          accepted: totalAccepted,
          skipped: totalSkipped,
        });

        if (isFinal && json.campaign) {
          setData((prev) => (prev ? { ...prev, ...json } : json));
        }
      }

      toast.success(
        `Imported ${totalAccepted.toLocaleString()} clean contacts (${totalSkipped.toLocaleString()} duplicates/invalid/suppressed skipped)`,
      );
      await loadDashboard(sesDomainInput);
    } catch (err: any) {
      toast.error(err?.message || 'CSV upload failed');
    } finally {
      setUploadingCsv(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleSendTest = async () => {
    if (!testEmail.trim()) {
      toast.error('Enter an email address to send a test preview.');
      return;
    }
    setSendingTest(true);
    try {
      const segLabel = BGOS_SEGMENT_DEFINITIONS[previewSegment]?.label || previewSegment;
      const res = await authFetch('/api/superadmin/bgos-growth-campaign', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'send_test',
          toEmail: testEmail.trim(),
          step: activeStep,
          businessName: previewBusiness,
          city: previewCity,
          category: segLabel,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || 'Test email failed');
      toast.success(`Test Step ${activeStep} sent (${json.messageId})`);
    } catch (err: any) {
      toast.error(err?.message || 'Failed to send test email');
    } finally {
      setSendingTest(false);
    }
  };

  const handleRunTickNow = async (opts?: { retryFailed?: boolean; advanceScheduledNow?: boolean }) => {
    setRunningTick(true);
    try {
      const res = await authFetch('/api/superadmin/bgos-growth-campaign', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'run_tick',
          forceRun: true,
          retryFailed: Boolean(opts?.retryFailed),
          advanceScheduledNow: Boolean(opts?.advanceScheduledNow),
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || 'Batch run failed');
      setData((prev) => (prev ? { ...prev, ...json } : json));
      const tick = json.tick || {};
      if (tick.stoppedReason && tick.sent === 0) {
        toast.info(tick.stoppedReason);
      } else {
        toast.success(
          `Batch complete: ${tick.sent || 0} sent, ${tick.skippedSuppressed || 0} suppressed, ${tick.failed || 0} failed`,
        );
      }
    } catch (err: any) {
      toast.error(err?.message || 'Failed to run batch');
    } finally {
      setRunningTick(false);
    }
  };

  const copyText = async (value: string, label: string) => {
    try {
      await navigator.clipboard.writeText(value);
      toast.success(`Copied ${label}`);
    } catch {
      toast.error('Clipboard copy unavailable');
    }
  };

  const livePreview = useMemo(() => {
    const cfg = configDraft;
    const segLabel = BGOS_SEGMENT_DEFINITIONS[previewSegment]?.label || 'Restaurant';
    return renderBgosGrowthSequenceEmail({
      step: activeStep,
      businessName: previewBusiness || 'Sunrise Bistro',
      city: previewCity || 'Austin',
      category: segLabel,
      unsubscribeUrl: 'https://bgos.site/api/public/unsubscribe?t=preview',
      auditUrl: cfg?.auditUrl,
      signupUrl: cfg?.signupUrl,
      demoUrl: cfg?.demoUrl,
      promoBannerImageUrl: cfg?.promoBannerImageUrl || undefined,
      regularPriceUsd: cfg?.regularPriceUsd ?? 19,
      launchPriceUsd: cfg?.launchPriceUsd ?? 16,
      trialDays: cfg?.trialDays ?? 7,
      subjectOverride: cfg?.subjectOverrides?.[String(activeStep)],
      customIntroOverride: cfg?.customIntroOverrides?.[String(activeStep)],
    });
  }, [activeStep, configDraft, previewBusiness, previewCity, previewSegment]);

  if (loading && !data) {
    return (
      <div className="flex items-center justify-center py-16 text-muted-foreground gap-2">
        <Loader2 className="h-5 w-5 animate-spin" />
        <span>Loading BGOS International Growth Mailer...</span>
      </div>
    );
  }

  const stats = data?.stats;
  const campaignStatus = data?.campaign?.status || 'draft';
  const connectedSesProvider = (data?.activeProviders || []).find(
    (p) =>
      p.providerType === 'ses' &&
      (!sesDomainInput || p.fromEmail.toLowerCase().includes(sesDomainInput.toLowerCase())),
  );
  const sesDomainReady = Boolean(sesStatus?.verifiedForSending && connectedSesProvider);
  const consentReady = Boolean(configDraft?.permissionConfirmed);

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
        <div>
          <h2 className="text-2xl font-bold tracking-tight flex items-center gap-2">
            <Sparkles className="h-6 w-6 text-emerald-600" />
            BGOS International Growth Emailer
          </h2>
          <p className="text-sm text-muted-foreground">
            10-segment 5-email acquisition engine via AWS SES ({sesDomainInput}) with $16/mo (Reg. $19/mo) USD pricing and built-in pilot & bounce guardrails.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge
            variant={campaignStatus === 'running' ? 'default' : 'secondary'}
            className={
              campaignStatus === 'running'
                ? 'bg-emerald-600 text-white'
                : campaignStatus === 'draft'
                  ? 'bg-amber-100 text-amber-900 border-amber-300'
                  : ''
            }
          >
            {campaignStatus === 'running'
              ? 'ACTIVE · RUNNING'
              : campaignStatus === 'draft'
                ? 'DRAFT · NOT ACTIVATED'
                : `STATUS: ${campaignStatus.toUpperCase()}`}
          </Badge>
          {campaignStatus === 'running' ? (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => handleSaveConfig('paused')}
              disabled={saving}
            >
              <Pause className="h-4 w-4 mr-1.5" />
              Pause
            </Button>
          ) : (
            <Button
              size="sm"
              className="bg-emerald-600 hover:bg-emerald-700"
              onClick={() => handleSaveConfig('running')}
              disabled={saving || !consentReady || !sesDomainReady}
              title={
                !sesDomainReady
                  ? 'Verify SES domain and save SES provider first'
                  : !consentReady
                    ? 'Confirm permission consent first'
                    : 'Activate automated pilot campaign'
              }
            >
              <Play className="h-4 w-4 mr-1.5" />
              Activate Campaign
            </Button>
          )}
          <Button variant="outline" size="sm" onClick={() => loadDashboard(sesDomainInput)}>
            <RefreshCw className="h-4 w-4 mr-1.5" />
            Refresh
          </Button>
        </div>
      </div>

      {/* Activation Status & Readiness Bar */}
      <div className="rounded-lg border bg-muted/20 p-3 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="outline" className={sesStatus?.verifiedForSending ? 'border-emerald-400 text-emerald-700' : 'border-amber-400 text-amber-800'}>
            1. SES Domain ({sesDomainInput}): {sesStatus?.verifiedForSending ? 'Verified' : 'Pending'}
          </Badge>
          <Badge variant="outline" className={connectedSesProvider ? 'border-emerald-400 text-emerald-700' : 'border-amber-400 text-amber-800'}>
            2. SES Provider: {connectedSesProvider ? `Connected (${connectedSesProvider.fromEmail})` : 'Not Saved'}
          </Badge>
          <Badge variant="outline" className={consentReady ? 'border-emerald-400 text-emerald-700' : 'border-amber-400 text-amber-800'}>
            3. Consent Confirmation: {consentReady ? 'Confirmed' : 'Required Before Sending'}
          </Badge>
          <Badge variant="outline" className={campaignStatus === 'running' ? 'border-emerald-400 text-emerald-700' : 'border-slate-300 text-slate-700'}>
            4. Scheduler: {campaignStatus === 'running' ? 'Active (Running)' : 'Draft (Manual / Single Sends Only)'}
          </Badge>
        </div>
        {configDraft && (
          <div className="flex items-center gap-2 shrink-0">
            <span className="text-muted-foreground font-medium">Permission Confirmed:</span>
            <Switch
              checked={consentReady}
              onCheckedChange={handleToggleConsent}
              disabled={saving}
            />
          </div>
        )}
      </div>

      {/* Top Metrics */}
      <div className="grid grid-cols-2 md:grid-cols-6 gap-3">
        <Card>
          <CardContent className="pt-4">
            <p className="text-xs text-muted-foreground">Imported Contacts</p>
            <p className="text-2xl font-bold">{(stats?.totalRecipients || 0).toLocaleString()}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-4">
            <p className="text-xs text-muted-foreground">Pilot Remaining</p>
            <p className="text-2xl font-bold text-emerald-600">
              {(stats?.pilotRemaining || 0).toLocaleString()}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-4">
            <p className="text-xs text-muted-foreground">Contacted / Sent</p>
            <p className="text-2xl font-bold">{(stats?.sentCount || 0).toLocaleString()}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-4">
            <p className="text-xs text-muted-foreground">Clicks</p>
            <p className="text-2xl font-bold">{(stats?.clickedCount || 0).toLocaleString()}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-4">
            <p className="text-xs text-muted-foreground">Bounces / Spam</p>
            <p className="text-2xl font-bold text-amber-600">
              {stats?.bouncedCount || 0} / {stats?.complainedCount || 0}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-4">
            <p className="text-xs text-muted-foreground">Unsubscribed</p>
            <p className="text-2xl font-bold">{(stats?.unsubscribedCount || 0).toLocaleString()}</p>
          </CardContent>
        </Card>
      </div>

      {configDraft?.autoPausedReason && (
        <div className="rounded-lg border border-amber-300 bg-amber-50 p-4 flex items-start gap-3 text-amber-900">
          <AlertTriangle className="h-5 w-5 shrink-0 mt-0.5 text-amber-600" />
          <div className="text-sm">
            <p className="font-semibold">Auto-Paused for Deliverability Protection</p>
            <p>{configDraft.autoPausedReason}</p>
          </div>
        </div>
      )}

      {/* 1. AWS SES Domain Setup Card (auto-collapses once verified & saved) */}
      {sesDomainReady && !showDnsSetup ? (
        <Card className="border-emerald-200 bg-emerald-50/40">
          <CardContent className="py-3.5 px-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-2 text-emerald-950">
              <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
              <span className="font-semibold">
                AWS SES Sending Ready: {sesStatus?.domain}
              </span>
              <span className="text-emerald-800">
                · Provider: {connectedSesProvider?.fromEmail} · DKIM: {sesStatus?.dkimStatus} · MAIL FROM:{' '}
                {sesStatus?.mailFromStatus} · Quota: {(sesStatus?.max24HourSend || 0).toLocaleString()}/24h
              </span>
            </div>
            <div className="flex items-center gap-2">
              <Button variant="outline" size="sm" className="h-7 text-xs" onClick={handleRefreshSes} disabled={refreshingSes}>
                {refreshingSes ? <Loader2 className="h-3 w-3 animate-spin mr-1" /> : <RefreshCw className="h-3 w-3 mr-1" />}
                Re-check DNS
              </Button>
              <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={() => setShowDnsSetup(true)}>
                Show DNS Records
              </Button>
            </div>
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardHeader>
            <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
              <div>
                <CardTitle className="flex items-center gap-2 text-lg">
                  <Globe className="h-5 w-5 text-emerald-600" />
                  AWS SES Sending Domain Setup ({sesDomainInput})
                </CardTitle>
                <CardDescription>
                  Keep promotional outreach isolated from your primary app domain. Add these DNS records in your registrar to activate DKIM, SPF, and DMARC.
                </CardDescription>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Input
                  value={sesDomainInput}
                  onChange={(e) => setSesDomainInput(e.target.value)}
                  className="w-44 h-9"
                  placeholder="tryfieseros.io"
                />
                <Button variant="outline" size="sm" onClick={handleRefreshSes} disabled={refreshingSes}>
                  {refreshingSes ? <Loader2 className="h-4 w-4 animate-spin mr-1" /> : <RefreshCw className="h-4 w-4 mr-1" />}
                  Verify DNS Status
                </Button>
                <Button size="sm" onClick={handleCreateSesProvider} disabled={savingProvider}>
                  {savingProvider ? <Loader2 className="h-4 w-4 animate-spin mr-1" /> : <ShieldCheck className="h-4 w-4 mr-1" />}
                  Save as SES Provider
                </Button>
                {sesDomainReady && (
                  <Button variant="ghost" size="sm" onClick={() => setShowDnsSetup(false)}>
                    Hide DNS
                  </Button>
                )}
              </div>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            {sesStatus && (
              <>
                <div className="flex flex-wrap gap-2 text-xs">
                  <Badge variant={sesStatus.verifiedForSending ? 'default' : 'secondary'}>
                    {sesStatus.verifiedForSending ? 'Verified For Sending' : `Verification: ${sesStatus.verificationStatus}`}
                  </Badge>
                  <Badge variant={sesStatus.dkimStatus === 'SUCCESS' ? 'default' : 'outline'}>
                    DKIM: {sesStatus.dkimStatus}
                  </Badge>
                  <Badge variant={sesStatus.mailFromStatus === 'SUCCESS' ? 'default' : 'outline'}>
                    MAIL FROM ({sesStatus.mailFromDomain}): {sesStatus.mailFromStatus}
                  </Badge>
                  <Badge variant="outline">
                    Region: {sesStatus.region} · Quota: {sesStatus.max24HourSend.toLocaleString()}/24h ({sesStatus.maxSendRate}/sec)
                  </Badge>
                  {sesStatus.productionAccess && (
                    <Badge className="bg-emerald-600">SES Production Access Enabled</Badge>
                  )}
                </div>

                <div className="overflow-x-auto rounded-lg border">
                  <table className="w-full text-xs">
                    <thead className="bg-muted/60 text-left">
                      <tr>
                        <th className="p-2.5 font-semibold">Purpose</th>
                        <th className="p-2.5 font-semibold">Type</th>
                        <th className="p-2.5 font-semibold">Host / Name</th>
                        <th className="p-2.5 font-semibold">Value / Target</th>
                        <th className="p-2.5 font-semibold text-right">Copy</th>
                      </tr>
                    </thead>
                    <tbody>
                      {sesStatus.dnsRecords.map((rec, i) => (
                        <tr key={`${rec.name}-${i}`} className="border-t">
                          <td className="p-2.5 font-medium whitespace-nowrap">{rec.purpose}</td>
                          <td className="p-2.5 font-mono">{rec.type}</td>
                          <td className="p-2.5 font-mono break-all">{rec.name}</td>
                          <td className="p-2.5 font-mono break-all">
                            {rec.priority ? `${rec.priority} ` : ''}
                            {rec.value}
                          </td>
                          <td className="p-2.5 text-right whitespace-nowrap space-x-1">
                            <Button
                              variant="ghost"
                              size="sm"
                              className="h-7 px-2"
                              onClick={() => copyText(rec.name, 'host')}
                            >
                              <Copy className="h-3 w-3 mr-1" />
                              Name
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              className="h-7 px-2"
                              onClick={() => copyText(rec.value, 'value')}
                            >
                              <Copy className="h-3 w-3 mr-1" />
                              Value
                            </Button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </CardContent>
        </Card>
      )}

      {/* 2. Audience Builder: Existing Fieseros Marketplace Users + CSV Upload */}
      <Card>
        <CardHeader>
          <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
            <div>
              <CardTitle className="flex items-center gap-2 text-lg">
                <Users className="h-5 w-5 text-emerald-600" />
                Audience: Fieseros Marketplace Emails & CSV Upload
              </CardTitle>
              <CardDescription>
                Pick existing Fieseros Marketplace business/user email IDs to queue or email directly, or upload an external CSV (up to 1 lakh+ rows).
              </CardDescription>
            </div>
            <div className="flex items-center gap-1.5 rounded-lg border p-1 bg-muted/40">
              <Button
                type="button"
                size="sm"
                variant={audienceTab === 'fieseros' ? 'default' : 'ghost'}
                className={audienceTab === 'fieseros' ? 'bg-emerald-600 hover:bg-emerald-700' : ''}
                onClick={() => setAudienceTab('fieseros')}
              >
                <Database className="h-4 w-4 mr-1.5" />
                Fieseros Marketplace Emails ({(fieserosData?.summary?.totalDiscoverable || 0).toLocaleString()})
              </Button>
              <Button
                type="button"
                size="sm"
                variant={audienceTab === 'csv' ? 'default' : 'ghost'}
                className={audienceTab === 'csv' ? 'bg-emerald-600 hover:bg-emerald-700' : ''}
                onClick={() => setAudienceTab('csv')}
              >
                <Upload className="h-4 w-4 mr-1.5" />
                Upload CSV
              </Button>
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-5">
          {audienceTab === 'fieseros' ? (
            <div className="space-y-4">
              {fieserosError && (
                <div className="rounded-lg border border-red-300 bg-red-50 p-3 flex items-center justify-between gap-3 text-xs text-red-900">
                  <div className="flex items-center gap-2">
                    <AlertTriangle className="h-4 w-4 text-red-600 shrink-0" />
                    <span>{fieserosError}</span>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => void loadFieserosUsers()}
                  >
                    Retry
                  </Button>
                </div>
              )}

              {fieserosData?.summary && (
                <div className="flex flex-wrap gap-2 text-xs">
                  <Badge variant="outline">
                    Total Deliverable: {fieserosData.summary.totalDiscoverable.toLocaleString()}
                  </Badge>
                  <Badge variant="outline" className="border-emerald-300 text-emerald-700">
                    Ready (Non-BGOS & Not Queued): {fieserosData.summary.readyEligibleCount.toLocaleString()}
                  </Badge>
                  <Badge variant="outline">
                    International: {fieserosData.summary.internationalCount.toLocaleString()} · India:{' '}
                    {fieserosData.summary.indiaCount.toLocaleString()}
                  </Badge>
                  <Badge variant="outline">
                    Claimed Owners: {fieserosData.summary.claimedOwners.toLocaleString()} · Unclaimed Listings:{' '}
                    {fieserosData.summary.unclaimedListings.toLocaleString()}
                  </Badge>
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5 items-end">
                <div className="md:col-span-4">
                  <Label className="text-xs">Search Email, Business, or City</Label>
                  <div className="relative">
                    <Search className="h-4 w-4 text-muted-foreground absolute left-2.5 top-2.5" />
                    <Input
                      className="pl-8 h-9"
                      placeholder="e.g. gmail.com, austin, salon..."
                      value={fieserosSearch}
                      onChange={(e) => {
                        setFieserosSearch(e.target.value);
                        setFieserosPage(1);
                      }}
                    />
                  </div>
                </div>
                <div className="md:col-span-2">
                  <Label className="text-xs">Region</Label>
                  <select
                    className="flex h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm"
                    value={fieserosRegion}
                    onChange={(e) => {
                      setFieserosRegion(e.target.value as 'all' | 'international' | 'india');
                      setFieserosPage(1);
                    }}
                  >
                    <option value="all">All Regions</option>
                    <option value="international">International Only</option>
                    <option value="india">India Only</option>
                  </select>
                </div>
                <div className="md:col-span-3">
                  <Label className="text-xs">Account Type</Label>
                  <select
                    className="flex h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm"
                    value={fieserosSource}
                    onChange={(e) => {
                      setFieserosSource(e.target.value);
                      setFieserosPage(1);
                    }}
                  >
                    <option value="all">All Businesses & Users</option>
                    <option value="claimed_owner">Claimed Marketplace Owners</option>
                    <option value="unclaimed_listing">Unclaimed Listings</option>
                    <option value="registered_user">Registered Account Users</option>
                    {fieserosIncludeCustomers && (
                      <option value="customer_user">Customer Users</option>
                    )}
                  </select>
                </div>
                <div className="md:col-span-3 flex flex-wrap items-center gap-3 text-xs pt-1">
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={fieserosHideBgos}
                      onChange={(e) => {
                        setFieserosHideBgos(e.target.checked);
                        setFieserosPage(1);
                      }}
                    />
                    Hide BGOS users
                  </label>
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={fieserosHideImported}
                      onChange={(e) => {
                        setFieserosHideImported(e.target.checked);
                        setFieserosPage(1);
                      }}
                    />
                    Hide queued
                  </label>
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={fieserosIncludeCustomers}
                      onChange={(e) => {
                        setFieserosIncludeCustomers(e.target.checked);
                        setFieserosPage(1);
                      }}
                    />
                    Include customers
                  </label>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-muted/20 p-2.5">
                <div className="text-xs text-muted-foreground">
                  Selected: <strong>{selectedFieserosEmails.length}</strong> email(s) · Showing{' '}
                  <strong>{fieserosData?.items.length || 0}</strong> of{' '}
                  <strong>{(fieserosData?.total || 0).toLocaleString()}</strong> matching
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => void loadFieserosUsers()}
                    disabled={fieserosLoading}
                  >
                    {fieserosLoading ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin mr-1" />
                    ) : (
                      <RefreshCw className="h-3.5 w-3.5 mr-1" />
                    )}
                    Reload
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={fieserosActionBusy || selectedFieserosEmails.length === 0}
                    onClick={() => void handleFieserosAction('import_selected')}
                  >
                    Queue Selected ({selectedFieserosEmails.length})
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    className="bg-emerald-600 hover:bg-emerald-700"
                    disabled={fieserosActionBusy || selectedFieserosEmails.length === 0}
                    onClick={() => void handleFieserosAction('send_selected_now')}
                  >
                    {fieserosActionBusy ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" />
                    ) : (
                      <Send className="h-3.5 w-3.5 mr-1.5" />
                    )}
                    Send Step {activeStep} Now ({selectedFieserosEmails.length})
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    disabled={fieserosActionBusy || (fieserosData?.total || 0) === 0}
                    onClick={() => void handleFieserosAction('import_filtered')}
                  >
                    Queue All Filtered ({(fieserosData?.total || 0).toLocaleString()})
                  </Button>
                </div>
              </div>

              <div className="overflow-x-auto rounded-lg border">
                <table className="w-full text-xs">
                  <thead className="bg-muted/60 text-left">
                    <tr>
                      <th className="p-2.5 w-8">
                        <input
                          type="checkbox"
                          checked={
                            Boolean(fieserosData?.items.length) &&
                            fieserosData!.items
                              .filter((r) => !r.isSuppressed)
                              .every((r) => selectedFieserosEmails.includes(r.email))
                          }
                          onChange={toggleSelectAllFieserosPage}
                        />
                      </th>
                      <th className="p-2.5 font-semibold">Email ID</th>
                      <th className="p-2.5 font-semibold">Business / User Name</th>
                      <th className="p-2.5 font-semibold">Segment</th>
                      <th className="p-2.5 font-semibold">Location</th>
                      <th className="p-2.5 font-semibold">Source</th>
                      <th className="p-2.5 font-semibold">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {fieserosLoading && !fieserosData ? (
                      <tr>
                        <td colSpan={7} className="p-6 text-center text-muted-foreground">
                          <Loader2 className="h-4 w-4 animate-spin inline mr-2" />
                          Loading Fieseros Marketplace email IDs...
                        </td>
                      </tr>
                    ) : !fieserosData || fieserosData.items.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="p-6 text-center text-muted-foreground">
                          No Fieseros Marketplace emails match the current filters.
                        </td>
                      </tr>
                    ) : (
                      fieserosData.items.map((item) => {
                        const checked = selectedFieserosEmails.includes(item.email);
                        return (
                          <tr
                            key={item.email}
                            className={`border-t hover:bg-muted/30 ${
                              checked ? 'bg-emerald-50/50' : ''
                            }`}
                          >
                            <td className="p-2.5">
                              <input
                                type="checkbox"
                                disabled={item.isSuppressed}
                                checked={checked}
                                onChange={() => toggleFieserosEmail(item.email)}
                              />
                            </td>
                            <td className="p-2.5 font-mono font-medium">{item.email}</td>
                            <td className="p-2.5">{item.businessName}</td>
                            <td className="p-2.5">
                              <span className="text-muted-foreground">{item.segmentLabel}</span>
                            </td>
                            <td className="p-2.5">
                              {[item.city, item.country].filter(Boolean).join(', ') || '—'}
                            </td>
                            <td className="p-2.5">
                              <Badge variant="outline" className="text-[10px]">
                                {item.sourceType === 'claimed_owner'
                                  ? 'Claimed Owner'
                                  : item.sourceType === 'unclaimed_listing'
                                    ? 'Marketplace Listing'
                                    : item.sourceType === 'customer_user'
                                      ? 'Customer User'
                                      : 'Registered User'}
                              </Badge>
                            </td>
                            <td className="p-2.5">
                              {item.isSuppressed ? (
                                <Badge variant="destructive" className="text-[10px]">
                                  Suppressed
                                </Badge>
                              ) : item.alreadyUsesBgos ? (
                                <Badge variant="secondary" className="text-[10px]">
                                  Already on BGOS
                                </Badge>
                              ) : item.alreadyInCampaign ? (
                                <Badge variant="outline" className="text-[10px] border-blue-400 text-blue-700">
                                  Queued (Step {item.campaignCurrentStep}/5 · {item.campaignMessageStatus})
                                </Badge>
                              ) : (
                                <Badge variant="outline" className="text-[10px] border-emerald-400 text-emerald-700">
                                  Ready
                                </Badge>
                              )}
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>

              {fieserosData && fieserosData.totalPages > 1 && (
                <div className="flex items-center justify-between text-xs pt-1">
                  <span className="text-muted-foreground">
                    Page {fieserosData.page} of {fieserosData.totalPages}
                  </span>
                  <div className="flex gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={fieserosPage <= 1 || fieserosLoading}
                      onClick={() => setFieserosPage((p) => Math.max(1, p - 1))}
                    >
                      Previous
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={fieserosPage >= fieserosData.totalPages || fieserosLoading}
                      onClick={() =>
                        setFieserosPage((p) => Math.min(fieserosData.totalPages, p + 1))
                      }
                    >
                      Next
                    </Button>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 rounded-lg border border-dashed p-4 bg-muted/20">
                <div className="space-y-1">
                  <p className="text-sm font-medium">Upload Business Contact CSV (up to 1 lakh+ rows)</p>
                  <p className="text-xs text-muted-foreground">
                    Recognizes columns: email, business_name, category, city, state, country, phone, website, gbp_url. Processed in 2,000-row chunks.
                  </p>
                </div>
                <div>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".csv,text/csv"
                    className="hidden"
                    onChange={(e) => handleCsvFileSelected(e.target.files?.[0] || null)}
                  />
                  <Button
                    onClick={() => fileInputRef.current?.click()}
                    disabled={uploadingCsv}
                  >
                    {uploadingCsv ? (
                      <Loader2 className="h-4 w-4 animate-spin mr-1.5" />
                    ) : (
                      <Upload className="h-4 w-4 mr-1.5" />
                    )}
                    {uploadingCsv ? 'Importing CSV...' : 'Upload Business CSV'}
                  </Button>
                </div>
              </div>

              {uploadProgress && (
                <div className="rounded-lg bg-emerald-50 border border-emerald-200 p-3 text-sm text-emerald-900">
                  Processed <strong>{uploadProgress.done.toLocaleString()}</strong> /{' '}
                  <strong>{uploadProgress.total.toLocaleString()}</strong> rows — Accepted:{' '}
                  <strong>{uploadProgress.accepted.toLocaleString()}</strong> · Skipped:{' '}
                  <strong>{uploadProgress.skipped.toLocaleString()}</strong>
                </div>
              )}
            </div>
          )}

          {/* 10-Segment Breakdown (combined from Fieseros DB + CSV imports) */}
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-2.5 pt-2 border-t">
            {(Object.keys(BGOS_SEGMENT_DEFINITIONS) as BgosBusinessSegment[]).map((key) => {
              const def = BGOS_SEGMENT_DEFINITIONS[key];
              const count = data?.segmentCounts?.[key] || 0;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => setPreviewSegment(key)}
                  className={`text-left rounded-lg border p-3 transition ${
                    previewSegment === key
                      ? 'border-emerald-600 bg-emerald-50/60'
                      : 'hover:border-muted-foreground/40'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-xs font-semibold truncate">{def.label}</span>
                    {def.priority === 1 && (
                      <Badge variant="outline" className="text-[10px] px-1.5 py-0 border-emerald-400 text-emerald-700">
                        P1
                      </Badge>
                    )}
                  </div>
                  <p className="text-lg font-bold mt-1">{count.toLocaleString()}</p>
                </button>
              );
            })}
          </div>
        </CardContent>
      </Card>

      {/* 3. Pilot Guardrails & Paced Sender Controls */}
      {configDraft && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-lg">
              <ShieldCheck className="h-5 w-5 text-emerald-600" />
              Pilot Cap, International Pricing & Paced Sender
            </CardTitle>
            <CardDescription>
              Start with a 500–1,000 permissioned pilot, inspect deliverability, then increase limits gradually. International emails highlight $16/mo (Reg. $19/mo) with a 7-day free trial and no intro offer.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-5">
            <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
              <div>
                <Label>Max Unique Contacts Cap (Total)</Label>
                <Input
                  type="number"
                  min={1}
                  max={100000}
                  value={configDraft.pilotLimit}
                  onChange={(e) =>
                    setConfigDraft({ ...configDraft, pilotLimit: Number(e.target.value) || 100000 })
                  }
                />
              </div>
              <div>
                <Label>Daily Send Cap (24h)</Label>
                <Input
                  type="number"
                  min={1}
                  max={50000}
                  value={configDraft.dailyLimit}
                  onChange={(e) =>
                    setConfigDraft({ ...configDraft, dailyLimit: Number(e.target.value) || 500 })
                  }
                />
              </div>
              <div>
                <Label>Batch Size per Cron Run</Label>
                <Input
                  type="number"
                  min={1}
                  max={200}
                  value={configDraft.batchSize}
                  onChange={(e) =>
                    setConfigDraft({ ...configDraft, batchSize: Number(e.target.value) || 25 })
                  }
                />
              </div>
              <div>
                <Label>SES / Email Provider</Label>
                <select
                  className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                  value={configDraft.providerId || ''}
                  onChange={(e) =>
                    setConfigDraft({ ...configDraft, providerId: e.target.value || null })
                  }
                >
                  <option value="">Auto-select active tryfieseros.io SES</option>
                  {(data?.activeProviders || []).map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.providerType} · {p.fromEmail})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <Label>From Name</Label>
                <Input
                  value={configDraft.fromName}
                  onChange={(e) => setConfigDraft({ ...configDraft, fromName: e.target.value })}
                />
              </div>
              <div>
                <Label>From Email</Label>
                <Input
                  value={configDraft.fromEmail}
                  onChange={(e) => setConfigDraft({ ...configDraft, fromEmail: e.target.value })}
                />
              </div>
              <div>
                <Label>Reply-To Email</Label>
                <Input
                  value={configDraft.replyTo}
                  onChange={(e) => setConfigDraft({ ...configDraft, replyTo: e.target.value })}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <Label>Intl Regular Price (Strikethrough USD/mo)</Label>
                <Input
                  type="number"
                  value={configDraft.regularPriceUsd}
                  onChange={(e) =>
                    setConfigDraft({ ...configDraft, regularPriceUsd: Number(e.target.value) || 19 })
                  }
                />
              </div>
              <div>
                <Label>Intl Price (USD/mo)</Label>
                <Input
                  type="number"
                  value={configDraft.launchPriceUsd}
                  onChange={(e) =>
                    setConfigDraft({ ...configDraft, launchPriceUsd: Number(e.target.value) || 16 })
                  }
                />
              </div>
              <div>
                <Label>Promo Hero Image URL (Optional)</Label>
                <Input
                  placeholder="https://..."
                  value={configDraft.promoBannerImageUrl}
                  onChange={(e) =>
                    setConfigDraft({ ...configDraft, promoBannerImageUrl: e.target.value })
                  }
                />
              </div>
            </div>

            <div className="rounded-lg border p-4 bg-muted/30 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div className="space-y-1">
                <div className="flex items-center gap-2 font-medium text-sm">
                  <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                  Consent & Bulk-Sender Permission Confirmation (Required)
                </div>
                <p className="text-xs text-muted-foreground">
                  Confirm these contacts have valid marketing permission/legitimate outreach basis and that one-click unsubscribe headers remain enabled.
                </p>
              </div>
              <Switch
                checked={configDraft.permissionConfirmed}
                onCheckedChange={handleToggleConsent}
                disabled={saving}
              />
            </div>

            <div className="rounded-lg border p-3 bg-muted/20 text-xs flex flex-col gap-1.5">
              <div className="flex flex-wrap items-center gap-3">
                <span className="font-semibold text-foreground">
                  Queue Status:
                </span>
                <span className="text-emerald-700 font-semibold">
                  Due Now: {(data?.queueHealth?.dueNowCount ?? 0).toLocaleString()}
                </span>
                <span className="text-amber-700 font-semibold">
                  Waiting Schedule: {(data?.queueHealth?.waitingScheduleCount ?? 0).toLocaleString()}
                </span>
                <span className="text-rose-700 font-semibold">
                  Failed: {(stats?.failedCount ?? 0).toLocaleString()}
                </span>
                <span className="text-muted-foreground">
                  Completed (5/5): {(data?.queueHealth?.completedCount ?? 0).toLocaleString()}
                </span>
              </div>
              {data?.queueHealth?.earliestNextSendAt && (
                <p className="text-muted-foreground">
                  Next scheduled follow-up due:{' '}
                  <strong>{new Date(data.queueHealth.earliestNextSendAt).toLocaleString()}</strong>
                </p>
              )}
              <p className="text-muted-foreground">
                Automatic dispatch runs every 15 minutes via{' '}
                <code className="bg-muted px-1 py-0.5 rounded">/api/cron/campaigns</code> and{' '}
                <code className="bg-muted px-1 py-0.5 rounded">/api/cron/bgos-growth-campaign</code> (up to your Daily Send Cap of{' '}
                <strong>{configDraft.dailyLimit}</strong>/24h when Campaign is Running &amp; Consent is enabled).
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <Button variant="outline" onClick={() => handleSaveConfig()} disabled={saving}>
                {saving && <Loader2 className="h-4 w-4 animate-spin mr-1.5" />}
                Save Settings
              </Button>
              {campaignStatus === 'running' ? (
                <Button variant="secondary" onClick={() => handleSaveConfig('paused')} disabled={saving}>
                  <Pause className="h-4 w-4 mr-1.5" />
                  Pause Campaign
                </Button>
              ) : (
                <Button
                  className="bg-emerald-600 hover:bg-emerald-700"
                  onClick={() => handleSaveConfig('running')}
                  disabled={saving || !configDraft.permissionConfirmed}
                >
                  <Play className="h-4 w-4 mr-1.5" />
                  Start Pilot Campaign
                </Button>
              )}
              <Button
                variant="outline"
                onClick={() => void handleRunTickNow()}
                disabled={runningTick || !configDraft.permissionConfirmed}
              >
                {runningTick ? (
                  <Loader2 className="h-4 w-4 animate-spin mr-1.5" />
                ) : (
                  <Send className="h-4 w-4 mr-1.5" />
                )}
                Send One Batch Now
              </Button>
              {(stats?.failedCount || 0) > 0 && (
                <Button
                  variant="outline"
                  onClick={() => void handleRunTickNow({ retryFailed: true })}
                  disabled={runningTick || !configDraft.permissionConfirmed}
                  className="border-rose-300 text-rose-700 hover:bg-rose-50"
                >
                  <RefreshCw className="h-4 w-4 mr-1.5" />
                  Retry Failed ({stats?.failedCount})
                </Button>
              )}
              {(data?.queueHealth?.waitingScheduleCount || 0) > 0 && (data?.queueHealth?.dueNowCount || 0) === 0 && (
                <Button
                  variant="outline"
                  onClick={() => void handleRunTickNow({ advanceScheduledNow: true })}
                  disabled={runningTick || !configDraft.permissionConfirmed}
                  className="border-amber-300 text-amber-800 hover:bg-amber-50"
                >
                  <Send className="h-4 w-4 mr-1.5" />
                  Advance Scheduled Step Now
                </Button>
              )}
            </div>
          </CardContent>
        </Card>
      )}

      {/* 4. 5-Email Sequence Studio & Live Preview */}
      {configDraft && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-lg">
              <Mail className="h-5 w-5 text-emerald-600" />
              5-Email Acquisition Sequence & Live Preview
            </CardTitle>
            <CardDescription>
              Customize subject lines or opening paragraphs per step and send a test email to yourself before launching.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-5 space-y-4">
              <div className="flex flex-wrap gap-1.5">
                {BGOS_GROWTH_SEQUENCE_STEPS.map((s) => (
                  <Button
                    key={s.step}
                    type="button"
                    size="sm"
                    variant={activeStep === s.step ? 'default' : 'outline'}
                    onClick={() => setActiveStep(s.step)}
                  >
                    Step {s.step} (D+{s.dayOffset})
                  </Button>
                ))}
              </div>

              <div className="rounded-lg border p-3 bg-muted/20 text-xs space-y-1">
                <p className="font-semibold">
                  {BGOS_GROWTH_SEQUENCE_STEPS.find((s) => s.step === activeStep)?.name}
                </p>
                <p className="text-muted-foreground">
                  {BGOS_GROWTH_SEQUENCE_STEPS.find((s) => s.step === activeStep)?.goal}
                </p>
                <p className="text-muted-foreground">
                  Recipients at Step {activeStep}:{' '}
                  <strong>{(data?.stepCounts?.[activeStep] || 0).toLocaleString()}</strong>
                </p>
              </div>

              <div className="space-y-2">
                <Label>Subject Override (supports {'{{businessName}}'}, {'{{city}}'})</Label>
                <Input
                  placeholder={
                    BGOS_GROWTH_SEQUENCE_STEPS.find((s) => s.step === activeStep)?.defaultSubject
                  }
                  value={configDraft.subjectOverrides[String(activeStep)] || ''}
                  onChange={(e) =>
                    setConfigDraft({
                      ...configDraft,
                      subjectOverrides: {
                        ...configDraft.subjectOverrides,
                        [String(activeStep)]: e.target.value,
                      },
                    })
                  }
                />
              </div>

              <div className="space-y-2">
                <Label>Opening Paragraph Override (Optional)</Label>
                <Textarea
                  rows={3}
                  placeholder="Leave blank to use segment-tailored intro..."
                  value={configDraft.customIntroOverrides[String(activeStep)] || ''}
                  onChange={(e) =>
                    setConfigDraft({
                      ...configDraft,
                      customIntroOverrides: {
                        ...configDraft.customIntroOverrides,
                        [String(activeStep)]: e.target.value,
                      },
                    })
                  }
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <Label>Preview Business Name</Label>
                  <Input
                    value={previewBusiness}
                    onChange={(e) => setPreviewBusiness(e.target.value)}
                  />
                </div>
                <div>
                  <Label>Preview City</Label>
                  <Input value={previewCity} onChange={(e) => setPreviewCity(e.target.value)} />
                </div>
              </div>

              <div className="border-t pt-3 space-y-2">
                <Label>Send Test Email (Step {activeStep})</Label>
                <div className="flex gap-2">
                  <Input
                    type="email"
                    placeholder="you@domain.com"
                    value={testEmail}
                    onChange={(e) => setTestEmail(e.target.value)}
                  />
                  <Button onClick={handleSendTest} disabled={sendingTest}>
                    {sendingTest ? (
                      <Loader2 className="h-4 w-4 animate-spin mr-1.5" />
                    ) : (
                      <Send className="h-4 w-4 mr-1.5" />
                    )}
                    Send Test
                  </Button>
                </div>
              </div>
            </div>

            <div className="lg:col-span-7 space-y-2">
              <div className="rounded-lg border px-3 py-2 bg-muted/40 text-xs flex items-center justify-between">
                <span>
                  <strong>Subject:</strong> {livePreview.subject}
                </span>
                <Badge variant="outline">{livePreview.segment.label}</Badge>
              </div>
              <iframe
                title="BGOS Email Preview"
                sandbox="allow-same-origin"
                className="w-full h-[540px] rounded-xl border bg-slate-100"
                srcDoc={livePreview.html}
              />
            </div>
          </CardContent>
        </Card>
      )}

      {/* 5. Recent Recipients Log */}
      {data && data.recentRecipients.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-lg">Recent Imported / Contacted Businesses</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="overflow-x-auto rounded-lg border">
              <table className="w-full text-xs">
                <thead className="bg-muted/50 text-left">
                  <tr>
                    <th className="p-2.5">Business</th>
                    <th className="p-2.5">Email</th>
                    <th className="p-2.5">Segment</th>
                    <th className="p-2.5">City</th>
                    <th className="p-2.5">Step</th>
                    <th className="p-2.5">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {data.recentRecipients.map((r) => (
                    <tr key={r.id} className="border-t">
                      <td className="p-2.5 font-medium">{r.businessName}</td>
                      <td className="p-2.5 font-mono">{r.email}</td>
                      <td className="p-2.5">{r.metadata.segmentLabel}</td>
                      <td className="p-2.5">{r.metadata.city || '—'}</td>
                      <td className="p-2.5">Step {r.metadata.currentStep}/5</td>
                      <td className="p-2.5">
                        <Badge variant="outline">{r.status}</Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
