'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowLeft,
  Bot,
  Check,
  ChevronRight,
  Code2,
  Copy,
  ExternalLink,
  Info,
  Link2,
  Loader2,
  MessageCircle,
  MessageSquare,
  MoreVertical,
  Pause,
  Phone,
  Play,
  QrCode,
  RefreshCw,
  Search,
  Settings,
  ShieldCheck,
  Trash2,
  Unlink,
  UserCircle2,
  UserCog,
} from 'lucide-react';
import { toast } from 'sonner';
import { authFetch } from '@/lib/client-auth';
import { Switch } from '@/components/ui/switch';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { WhatsAppEmbeddedSignupButton } from './whatsapp-embedded-signup-button';
import { WhatsAppHeroBanner } from './whatsapp-hero-banner';
import { WhatsAppPlaybookTrainer } from './whatsapp-playbook-trainer';

interface OwnedPhoneNumberItem {
  id: string;
  number: string;
  displayName?: string | null;
  countryCode?: string | null;
  monthlyCost?: number;
  costCurrency?: string;
  status: string;
  latestOtp?: {
    code: string;
    formattedCode: string;
    body: string;
    from: string;
    receivedAt: string;
  } | null;
}

interface SearchNumberResult {
  phoneNumber: string;
  friendlyName: string;
  locality: string | null;
  region: string | null;
  isoCountry: string;
  monthlyCostUsd: number;
}

export interface WhatsAppMetaHealthPayload {
  canSendMessage: 'AVAILABLE' | 'LIMITED' | 'BLOCKED' | 'UNKNOWN';
  wabaBlocked: boolean;
  billingErrorCode: number | null;
  billingErrorMessage: string | null;
  businessVerificationRequired: boolean;
  webhookConfigured: boolean;
  wabaSubscribed?: boolean;
  phoneStatus?: string | null;
  codeVerificationStatus?: string | null;
  otpVerified?: boolean;
}

export interface WhatsAppAgentSummaryPayload {
  connected: boolean;
  pendingActivation: boolean;
  paused: boolean;
  displayPhoneNumber: string | null;
  verifiedName: string | null;
  coexistenceMode: boolean;
  messagingLimitTier: string | null;
  phoneStatus?: string | null;
  codeVerificationStatus?: string | null;
  needsOtpVerification?: boolean;
  metaHealth?: WhatsAppMetaHealthPayload | null;
  waMeUrl: string | null;
  qrCodeDataUrl: string | null;
  abilities: {
    automatedMessageEnabled: boolean;
    mode: 'ai' | 'scripted';
    scriptedMessage: string;
    respectBusinessHours: boolean;
  };
  agent: {
    id: string | null;
    slug: string;
    name: string;
    embedScript: string;
    embedIframe: string;
    hostedChatUrl: string;
  };
  summary: {
    contactsEngaged: number;
    messagesSent: number;
    messagesDelivered: number;
    messagesRead: number;
    messageReadRate: number;
  };
}

interface WhatsAppAgentPanelProps {
  onOpenConversations?: () => void;
  onOpenKnowledgeBase?: () => void;
  onOpenPersona?: () => void;
  onConnectionChange?: (connected: boolean) => void;
  compact?: boolean;
}

export function WhatsAppAgentPanel({
  onOpenConversations,
  onOpenKnowledgeBase,
  onOpenPersona,
  onConnectionChange,
  compact = false,
}: WhatsAppAgentPanelProps) {
  const [data, setData] = useState<WhatsAppAgentSummaryPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [verifyingMeta, setVerifyingMeta] = useState(false);
  const [savingToggle, setSavingToggle] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);
  const [setupMode, setSetupMode] = useState<'cloud_api' | 'coexistence'>('cloud_api');
  const [onboardingChoice, setOnboardingChoice] = useState<'buy_number' | 'existing_account'>('buy_number');
  const [onboardingStep, setOnboardingStep] = useState<'choose' | 'buy_number' | 'connect_existing'>('choose');
  const [connectError, setConnectError] = useState<string | null>(null);

  const [ownedNumber, setOwnedNumber] = useState<OwnedPhoneNumberItem | null>(null);
  const [loadingOwnedNumber, setLoadingOwnedNumber] = useState(false);
  const [buyCountry, setBuyCountry] = useState('US');
  const [buyAreaCode, setBuyAreaCode] = useState('');
  const [searchingNumbers, setSearchingNumbers] = useState(false);
  const [availableNumbers, setAvailableNumbers] = useState<SearchNumberResult[]>([]);
  const [selectedBuyNumber, setSelectedBuyNumber] = useState<string | null>(null);
  const [buyingNumber, setBuyingNumber] = useState(false);
  const [releasingNumber, setReleasingNumber] = useState(false);
  const [buyError, setBuyError] = useState<string | null>(null);

  const [abilitiesModalOpen, setAbilitiesModalOpen] = useState(false);
  const [playbookModalOpen, setPlaybookModalOpen] = useState(false);
  const [embedModalOpen, setEmbedModalOpen] = useState(false);
  const [qrModalOpen, setQrModalOpen] = useState(false);
  const [disconnectConfirmOpen, setDisconnectConfirmOpen] = useState(false);
  const [manualModalOpen, setManualModalOpen] = useState(false);

  const [draftMode, setDraftMode] = useState<'ai' | 'scripted'>('ai');
  const [draftScriptedMsg, setDraftScriptedMsg] = useState('');
  const [draftRespectHours, setDraftRespectHours] = useState(false);

  const [manualPhone, setManualPhone] = useState('');
  const [manualPhoneId, setManualPhoneId] = useState('');
  const [manualWabaId, setManualWabaId] = useState('');
  const [manualToken, setManualToken] = useState('');
  const [savingManual, setSavingManual] = useState(false);

  const [otpMethod, setOtpMethod] = useState<'SMS' | 'VOICE'>('SMS');
  const [otpCode, setOtpCode] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [requestingOtp, setRequestingOtp] = useState(false);
  const [billingUsage, setBillingUsage] = useState<{
    billingMode: 'customer_direct' | 'bgos_managed' | 'provider_managed';
    metaBillingUrl: string;
    bgosMetaChargesCollected: number;
    totalDelivered: number;
    breakdown: { marketing: number; utility: number; authentication: number; service: number };
  } | null>(null);
  const [verifyingOtp, setVerifyingOtp] = useState(false);

  const loadSummary = useCallback(async (silent = false, notifyParent = false) => {
    if (!silent) setLoading(true);
    try {
      const res = await authFetch('/api/whatsapp/agent-summary', { cache: 'no-store' });
      if (res.ok) {
        const json = (await res.json()) as WhatsAppAgentSummaryPayload;
        setData(json);
        setDraftMode(json.abilities.mode);
        setDraftScriptedMsg(json.abilities.scriptedMessage);
        setDraftRespectHours(json.abilities.respectBusinessHours);
        if (notifyParent) {
          onConnectionChange?.(Boolean(json.connected));
        }
      }
    } catch {
      if (!silent) toast.error('Could not load WhatsApp Agent status.');
    } finally {
      if (!silent) setLoading(false);
    }
  }, [onConnectionChange]);

  const loadOwnedNumbers = useCallback(async () => {
    setLoadingOwnedNumber(true);
    try {
      const res = await authFetch('/api/whatsapp/numbers', { cache: 'no-store' });
      if (res.ok) {
        const json = (await res.json()) as { primaryNumber?: OwnedPhoneNumberItem | null };
        setOwnedNumber(json.primaryNumber || null);
      }
    } catch {
      // Ignore silent background poll failures
    } finally {
      setLoadingOwnedNumber(false);
    }
  }, []);

  useEffect(() => {
    void loadSummary();
    void loadOwnedNumbers();
    authFetch('/api/whatsapp/billing-usage')
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        if (json?.breakdown) setBillingUsage(json);
      })
      .catch(() => {});
  }, [loadSummary, loadOwnedNumbers]);

  // Poll incoming SMS OTP live while the user is linking a newly purchased number on Meta
  useEffect(() => {
    if (!ownedNumber || data?.connected || onboardingStep !== 'buy_number') return;
    const timer = setInterval(() => {
      void loadOwnedNumbers();
    }, 3500);
    return () => clearInterval(timer);
  }, [ownedNumber, data?.connected, onboardingStep, loadOwnedNumbers]);

  const handleSearchAvailableNumbers = async (overrideCountry?: string, overrideAreaCode?: string) => {
    setSearchingNumbers(true);
    setBuyError(null);
    const country = overrideCountry ?? buyCountry;
    const area = (overrideAreaCode ?? buyAreaCode).replace(/\D/g, '');
    try {
      const params = new URLSearchParams({ countryCode: country, limit: '10' });
      if (area) params.set('areaCode', area);
      const res = await authFetch(`/api/whatsapp/numbers/search?${params.toString()}`, {
        cache: 'no-store',
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(json?.error || 'Could not search available phone numbers.');
      }
      const list = Array.isArray(json.numbers) ? (json.numbers as SearchNumberResult[]) : [];
      setAvailableNumbers(list);
      setSelectedBuyNumber(list[0]?.phoneNumber || null);
      if (list.length === 0) {
        setBuyError(`No available numbers found${area ? ` for area code ${area}` : ''}. Try another area code.`);
      }
    } catch (err) {
      setAvailableNumbers([]);
      setSelectedBuyNumber(null);
      setBuyError(err instanceof Error ? err.message : 'Number search failed.');
    } finally {
      setSearchingNumbers(false);
    }
  };

  const handleBuySelectedNumber = async () => {
    if (!selectedBuyNumber) {
      toast.error('Select a phone number first.');
      return;
    }
    setBuyingNumber(true);
    setBuyError(null);
    try {
      const res = await authFetch('/api/whatsapp/numbers/buy', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          phoneNumber: selectedBuyNumber,
          countryCode: buyCountry,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(json?.error || 'Could not purchase phone number.');
      }
      toast.success(`Phone number ${selectedBuyNumber} is now yours! Link it on Meta to go live.`);
      setAvailableNumbers([]);
      setSelectedBuyNumber(null);
      await loadOwnedNumbers();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to buy phone number.';
      setBuyError(msg);
      toast.error(msg);
    } finally {
      setBuyingNumber(false);
    }
  };

  const handleReleaseOwnedNumber = async () => {
    if (!ownedNumber) return;
    setReleasingNumber(true);
    try {
      const res = await authFetch(`/api/whatsapp/numbers?id=${encodeURIComponent(ownedNumber.id)}`, {
        method: 'DELETE',
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json?.error || 'Could not release number.');
      setOwnedNumber(null);
      toast.success('Phone number released.');
      void handleSearchAvailableNumbers(buyCountry, buyAreaCode);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to release number.');
    } finally {
      setReleasingNumber(false);
    }
  };

  const handleToggleAutomatedMessage = async (nextEnabled: boolean) => {
    setSavingToggle(true);
    try {
      const res = await authFetch('/api/whatsapp/agent-summary', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ automatedMessageEnabled: nextEnabled }),
      });
      if (!res.ok) throw new Error('Failed to update');
      setData((prev) =>
        prev
          ? {
              ...prev,
              paused: !nextEnabled,
              abilities: { ...prev.abilities, automatedMessageEnabled: nextEnabled },
            }
          : prev,
      );
      toast.success(nextEnabled ? 'WhatsApp AI Agent resumed.' : 'WhatsApp AI Agent paused.');
    } catch {
      toast.error('Failed to update WhatsApp Agent state.');
    } finally {
      setSavingToggle(false);
    }
  };

  const handleSaveAbilities = async () => {
    setSavingToggle(true);
    try {
      const res = await authFetch('/api/whatsapp/agent-summary', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: draftMode,
          scriptedMessage: draftScriptedMsg,
          respectBusinessHours: draftRespectHours,
        }),
      });
      if (!res.ok) throw new Error('Save failed');
      await loadSummary(true);
      setAbilitiesModalOpen(false);
      toast.success('Automated message settings saved.');
    } catch {
      toast.error('Could not save automated message settings.');
    } finally {
      setSavingToggle(false);
    }
  };

  const handleDisconnect = async () => {
    setDisconnecting(true);
    try {
      const res = await authFetch('/api/whatsapp/config?scope=all', { method: 'DELETE' });
      if (!res.ok) throw new Error('Disconnect failed');
      setDisconnectConfirmOpen(false);
      toast.success('WhatsApp Business number disconnected.');
      await loadSummary(true, true);
    } catch {
      toast.error('Could not disconnect WhatsApp number.');
    } finally {
      setDisconnecting(false);
    }
  };

  const handleVerifyMetaConnection = async () => {
    setVerifyingMeta(true);
    try {
      const res = await authFetch('/api/whatsapp/agent-summary', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'verify_register' }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.success) {
        throw new Error(json?.error || 'Could not re-verify WhatsApp number');
      }
      if (json.routingBlocked131070) {
        toast.warning(
          'Meta Conversation Routing (#131070): another app holds Primary Receiver for this number. Set FieserOS as Primary Receiver in Meta Business Suite.',
        );
      } else {
        toast.success('WhatsApp registration & webhooks verified with Meta!');
      }
      await loadSummary(true);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Meta verification failed.');
    } finally {
      setVerifyingMeta(false);
    }
  };

  const handleRequestOtp = async (method: 'SMS' | 'VOICE') => {
    setRequestingOtp(true);
    setOtpMethod(method);
    try {
      const res = await authFetch('/api/whatsapp/verify-phone', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'request_code', method }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.success) {
        throw new Error(json?.error || 'Could not send OTP code');
      }
      setOtpSent(true);
      toast.success(`Verification OTP requested via ${method}. Check your phone.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'OTP request failed.');
    } finally {
      setRequestingOtp(false);
    }
  };

  const handleVerifyOtp = async () => {
    const clean = otpCode.replace(/\D/g, '').trim();
    if (clean.length < 4) {
      toast.error('Enter the 6-digit verification code from WhatsApp / SMS.');
      return;
    }
    setVerifyingOtp(true);
    try {
      const res = await authFetch('/api/whatsapp/verify-phone', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'verify_code', code: clean }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.success) {
        throw new Error(json?.error || 'OTP verification failed');
      }
      setOtpCode('');
      setOtpSent(false);
      toast.success('WhatsApp number verified and activated!');
      await loadSummary(true, true);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not verify OTP code.');
    } finally {
      setVerifyingOtp(false);
    }
  };

  const handleSaveManual = async () => {
    if (!manualPhoneId.trim() || !manualToken.trim()) {
      toast.error('Phone Number ID and Meta Access Token are required.');
      return;
    }
    setSavingManual(true);
    try {
      const res = await authFetch('/api/whatsapp/manual-config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          phoneNumber: manualPhone.trim(),
          phoneNumberId: manualPhoneId.trim(),
          wabaId: manualWabaId.trim(),
          accessToken: manualToken.trim(),
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.success) {
        throw new Error(json?.error || 'Could not save WhatsApp credentials');
      }
      setManualModalOpen(false);
      toast.success('WhatsApp Cloud API connected!');
      await loadSummary(true, true);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Manual setup failed.');
    } finally {
      setSavingManual(false);
    }
  };

  const copyText = async (value: string, label: string) => {
    try {
      await navigator.clipboard.writeText(value);
      toast.success(`${label} copied.`);
    } catch {
      toast.error('Copy failed.');
    }
  };

  const isActive = Boolean(data?.connected && !data?.paused);

  const renderOtpVerificationBox = (promptText?: string) => (
    <div className="rounded-lg border border-amber-200 bg-white dark:bg-slate-900 p-3 space-y-2.5 text-[11px]">
      {promptText ? <p className="font-semibold text-amber-900 dark:text-amber-200">{promptText}</p> : null}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={requestingOtp || verifyingOtp}
          onClick={() => void handleRequestOtp('SMS')}
          className="inline-flex items-center gap-1 rounded-lg bg-[#009F50] hover:bg-[#008A45] px-3 py-1.5 text-[11px] font-bold text-white transition disabled:opacity-60"
        >
          {requestingOtp && otpMethod === 'SMS'
            ? 'Sending SMS…'
            : otpSent && otpMethod === 'SMS'
              ? 'Resend SMS OTP'
              : 'Send SMS OTP'}
        </button>
        <button
          type="button"
          disabled={requestingOtp || verifyingOtp}
          onClick={() => void handleRequestOtp('VOICE')}
          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 px-3 py-1.5 text-[11px] font-semibold text-slate-700 transition disabled:opacity-60"
        >
          {requestingOtp && otpMethod === 'VOICE' ? 'Calling…' : 'Voice Call OTP'}
        </button>
      </div>
      <div className="flex items-center gap-2">
        <input
          type="text"
          inputMode="numeric"
          maxLength={8}
          placeholder="Enter 6-digit OTP"
          value={otpCode}
          onChange={(e) => setOtpCode(e.target.value)}
          className="flex-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-1.5 text-xs font-mono"
        />
        <button
          type="button"
          disabled={verifyingOtp || otpCode.replace(/\D/g, '').length < 4}
          onClick={() => void handleVerifyOtp()}
          className="inline-flex items-center rounded-lg bg-[#1D2452] hover:bg-[#13193d] px-3.5 py-1.5 text-xs font-bold text-white disabled:opacity-50"
        >
          {verifyingOtp ? 'Verifying…' : 'Verify & Activate'}
        </button>
      </div>
    </div>
  );

  return (
    <div className={compact ? 'space-y-3' : 'space-y-3.5'}>
      {/* Header matching Jotform WhatsApp Agent layout */}
      <div className="flex items-start justify-between gap-2.5">
        <div className="flex items-center gap-3 min-w-0">
          <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-[#25D366] text-white shadow-xs">
            <MessageCircle className="size-5 fill-current" />
          </div>
          <div className="min-w-0">
            <h3 className="text-sm font-extrabold tracking-wide text-[#1D2452] dark:text-slate-100 uppercase">
              WHATSAPP AGENT
            </h3>
            <p className="text-xs text-[#646D8A] dark:text-slate-400 leading-snug">
              Enable your AI Agent to respond to messages sent to your WhatsApp account
            </p>
          </div>
        </div>
        {!compact ? (
          <button
            type="button"
            onClick={() => void loadSummary()}
            disabled={loading}
            aria-label="Refresh WhatsApp Agent"
            className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-50 transition"
          >
            <RefreshCw className={`size-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        ) : null}
      </div>

      {loading && !data ? (
        <div className="rounded-xl border border-[#E3E7F7] dark:border-slate-800 bg-white dark:bg-slate-900 p-8 flex items-center justify-center gap-2 text-xs text-slate-500">
          <Loader2 className="size-4 animate-spin text-emerald-600" />
          Loading WhatsApp Agent…
        </div>
      ) : !data?.connected && data?.pendingActivation ? (
        /* Pending Setup State with direct In-App OTP Verification, Re-link & Disconnect */
        <div className="rounded-xl border border-amber-200 dark:border-amber-900/50 bg-amber-50/70 dark:bg-amber-950/20 p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h4 className="text-xs font-bold text-[#1D2452] dark:text-slate-100">
                  {data.needsOtpVerification ? 'OTP Verification Required' : 'WhatsApp Setup Pending'}
                </h4>
                <span className="rounded-full bg-amber-100 text-amber-800 px-2 py-0.5 text-[10px] font-bold">
                  {data.needsOtpVerification ? 'Verify OTP' : 'Setup Needed'}
                </span>
              </div>
              <p className="text-[11px] text-slate-600 dark:text-slate-300 mt-1 leading-relaxed">
                {data.needsOtpVerification
                  ? `Verify ${data.displayPhoneNumber || 'your WhatsApp number'} with a 6-digit Meta OTP before AI chat replies activate.`
                  : data.displayPhoneNumber
                    ? `Number ${data.displayPhoneNumber} is awaiting Meta completion. Finish linking in Meta or disconnect to switch numbers.`
                    : 'Previous Meta connection did not finish. Finish linking or disconnect to connect a new number.'}
              </p>
            </div>
          </div>

          {data.needsOtpVerification ? renderOtpVerificationBox() : null}

          <div className="flex flex-wrap items-center gap-2">
            <WhatsAppEmbeddedSignupButton
              label={data.needsOtpVerification ? 'Re-open Meta Setup' : 'Finish Connection'}
              mode={setupMode}
              onSuccess={() => {
                void loadSummary(true, true);
              }}
              className="bg-[#009F50] hover:bg-[#008A45] text-white text-xs font-semibold rounded-lg"
            />
            <button
              type="button"
              disabled={disconnecting}
              onClick={() => setDisconnectConfirmOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-white hover:bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-600 transition"
            >
              <Unlink className="size-3.5" />
              Disconnect
            </button>
          </div>
        </div>
      ) : !data?.connected ? (
        /* Before Connection: Matches Jotform Screenshot (Hero Banner + Radio Choices + Blue Continue CTA) */
        <div className="rounded-xl border border-[#DCE1F4] dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3 shadow-2xs">
          <WhatsAppHeroBanner compact={compact} />

          {onboardingStep === 'choose' ? (
            <div className="space-y-2.5 pt-0.5">
              {(
                [
                  {
                    id: 'buy_number' as const,
                    label: 'Buy a Phone Number',
                    hint: ownedNumber ? `Owned: ${ownedNumber.number}` : null,
                  },
                  {
                    id: 'existing_account' as const,
                    label: 'Connect Your Existing WhatsApp Account',
                    hint: null,
                  },
                ] as const
              ).map((option) => {
                const selected = onboardingChoice === option.id;
                return (
                  <button
                    key={option.id}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    onClick={() => setOnboardingChoice(option.id)}
                    className={`w-full flex items-center justify-between gap-3 rounded-lg border px-4 py-3.5 text-left transition ${
                      selected
                        ? 'border-[#2465D8] bg-[#F8FAFF] dark:bg-slate-800/70'
                        : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800/40'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span
                        className={`flex size-4 shrink-0 items-center justify-center rounded-full border-2 ${
                          selected ? 'border-[#2465D8]' : 'border-slate-300 dark:border-slate-600'
                        }`}
                      >
                        {selected ? <span className="size-2 rounded-full bg-[#2465D8]" /> : null}
                      </span>
                      <span className="text-[13px] font-medium text-[#1D2452] dark:text-slate-100 truncate">
                        {option.label}
                      </span>
                    </div>
                    {option.hint ? (
                      <span className="shrink-0 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700">
                        {option.hint}
                      </span>
                    ) : null}
                  </button>
                );
              })}

              <button
                type="button"
                onClick={() => {
                  if (onboardingChoice === 'buy_number') {
                    setOnboardingStep('buy_number');
                    if (!ownedNumber && availableNumbers.length === 0) {
                      void handleSearchAvailableNumbers('US', '');
                    }
                  } else {
                    setOnboardingStep('connect_existing');
                  }
                }}
                className="mt-1 w-full h-11 rounded-lg bg-[#2465D8] hover:bg-[#1E56BC] text-white text-[13.5px] font-semibold transition shadow-2xs"
              >
                Continue
              </button>
            </div>
          ) : onboardingStep === 'buy_number' ? (
            <div className="space-y-3 pt-0.5">
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => setOnboardingStep('choose')}
                  className="inline-flex items-center gap-1 text-[11.5px] font-semibold text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
                >
                  <ArrowLeft className="size-3.5" />
                  Back
                </button>
                <span className="text-[11.5px] font-bold text-[#1D2452] dark:text-slate-200">
                  Buy a Phone Number
                </span>
              </div>

              {loadingOwnedNumber && !ownedNumber ? (
                <div className="flex items-center justify-center gap-2 py-6 text-xs text-slate-500">
                  <Loader2 className="size-4 animate-spin text-[#2465D8]" />
                  Checking workspace numbers…
                </div>
              ) : ownedNumber ? (
                /* Step 2: Link purchased Twilio number on Meta + Live SMS OTP Inbox */
                <div className="space-y-3">
                  <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 dark:bg-emerald-950/20 dark:border-emerald-900 p-3 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <Phone className="size-4 text-[#009F50] shrink-0" />
                        <span className="text-xs font-bold text-[#1D2452] dark:text-slate-100 truncate">
                          {ownedNumber.number}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => void copyText(ownedNumber.number, 'Phone number')}
                          className="inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-2 py-1 text-[10.5px] font-semibold text-slate-700 hover:bg-slate-50"
                        >
                          <Copy className="size-3" />
                          Copy
                        </button>
                        <button
                          type="button"
                          disabled={releasingNumber}
                          onClick={() => void handleReleaseOwnedNumber()}
                          title="Release number"
                          className="inline-flex items-center justify-center rounded border border-rose-200 bg-white p-1 text-rose-600 hover:bg-rose-50 disabled:opacity-50"
                        >
                          {releasingNumber ? <Loader2 className="size-3 animate-spin" /> : <Trash2 className="size-3" />}
                        </button>
                      </div>
                    </div>
                    <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
                      Click <strong>Link on WhatsApp</strong> below, select <strong>Add a new phone number</strong>, paste <strong>{ownedNumber.number}</strong>, and choose <strong>Text message</strong>.
                    </p>
                  </div>

                  {/* Live SMS OTP Code Receiver */}
                  <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/80 dark:bg-slate-800/50 p-3 space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-bold text-[#1D2452] dark:text-slate-200">
                        Incoming Meta SMS Verification Code
                      </span>
                      <button
                        type="button"
                        onClick={() => void loadOwnedNumbers()}
                        className="text-[10.5px] font-semibold text-[#2465D8] hover:underline"
                      >
                        Refresh SMS
                      </button>
                    </div>
                    {ownedNumber.latestOtp ? (
                      <div className="flex items-center justify-between gap-2 rounded-md border border-emerald-200 bg-white dark:bg-slate-900 px-3 py-2">
                        <div>
                          <div className="font-mono text-base font-extrabold tracking-widest text-[#009F50]">
                            {ownedNumber.latestOtp.formattedCode}
                          </div>
                          <div className="text-[10px] text-slate-500">
                            From {ownedNumber.latestOtp.from}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => void copyText(ownedNumber.latestOtp!.code, 'Verification code')}
                          className="inline-flex items-center gap-1 rounded-md bg-[#009F50] px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-[#008A45]"
                        >
                          <Copy className="size-3" />
                          Copy Code
                        </button>
                      </div>
                    ) : (
                      <p className="text-[11px] text-slate-500">
                        Listening for incoming SMS on {ownedNumber.number}. Your 6-digit Meta code will appear here automatically.
                      </p>
                    )}
                  </div>

                  {connectError && !/^WhatsApp connection cancelled\.?$/i.test(connectError) ? (
                    <div className="rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-[11px] text-amber-900">
                      {connectError}
                    </div>
                  ) : null}

                  <WhatsAppEmbeddedSignupButton
                    label="Link on WhatsApp"
                    mode="cloud_api"
                    onSuccess={() => {
                      setConnectError(null);
                      void loadSummary(true, true);
                    }}
                    onError={(msg) => setConnectError(msg)}
                    className="w-full h-11 bg-[#2465D8] hover:bg-[#1E56BC] text-white text-xs font-bold rounded-lg"
                  />
                </div>
              ) : (
                /* Step 1: Search & Buy available number */
                <div className="space-y-2.5">
                  <div className="grid grid-cols-12 gap-2">
                    <select
                      aria-label="Country"
                      value={buyCountry}
                      onChange={(e) => {
                        const next = e.target.value;
                        setBuyCountry(next);
                        setBuyAreaCode('');
                        void handleSearchAvailableNumbers(next, '');
                      }}
                      className="col-span-5 h-9 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 text-xs font-medium text-[#1D2452] dark:text-slate-100"
                    >
                      <option value="US">United States (+1)</option>
                      <option value="CA">Canada (+1)</option>
                      <option value="GB">United Kingdom (+44)</option>
                      <option value="AU">Australia (+61)</option>
                    </select>
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={5}
                      value={buyAreaCode}
                      onChange={(e) => setBuyAreaCode(e.target.value.replace(/\D/g, ''))}
                      placeholder="Area code (e.g. 312)"
                      className="col-span-5 h-9 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 text-xs"
                    />
                    <button
                      type="button"
                      disabled={searchingNumbers}
                      onClick={() => void handleSearchAvailableNumbers()}
                      className="col-span-2 h-9 inline-flex items-center justify-center rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 disabled:opacity-50"
                      aria-label="Search numbers"
                    >
                      {searchingNumbers ? <Loader2 className="size-3.5 animate-spin" /> : <Search className="size-3.5" />}
                    </button>
                  </div>

                  {buyCountry === 'US' ? (
                    <div className="flex flex-wrap gap-1">
                      {[
                        { code: '212', label: 'NYC 212' },
                        { code: '312', label: 'Chicago 312' },
                        { code: '415', label: 'SF 415' },
                        { code: '305', label: 'Miami 305' },
                      ].map((preset) => (
                        <button
                          key={preset.code}
                          type="button"
                          onClick={() => {
                            setBuyAreaCode(preset.code);
                            void handleSearchAvailableNumbers('US', preset.code);
                          }}
                          className="rounded-md border border-slate-200 bg-slate-50 hover:bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-600"
                        >
                          {preset.label}
                        </button>
                      ))}
                    </div>
                  ) : null}

                  {buyError ? (
                    <div className="rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-[11px] text-amber-900">
                      {buyError}
                    </div>
                  ) : null}

                  {searchingNumbers ? (
                    <div className="flex items-center justify-center gap-2 py-6 text-xs text-slate-500">
                      <Loader2 className="size-4 animate-spin text-[#2465D8]" />
                      Searching available numbers…
                    </div>
                  ) : availableNumbers.length > 0 ? (
                    <div className="max-h-48 overflow-y-auto space-y-1.5 pr-0.5">
                      {availableNumbers.map((item) => {
                        const isChosen = selectedBuyNumber === item.phoneNumber;
                        const loc = [item.locality, item.region].filter(Boolean).join(', ') || item.isoCountry;
                        return (
                          <button
                            key={item.phoneNumber}
                            type="button"
                            onClick={() => setSelectedBuyNumber(item.phoneNumber)}
                            className={`w-full flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-left transition ${
                              isChosen
                                ? 'border-[#2465D8] bg-[#F8FAFF]'
                                : 'border-slate-200 bg-white hover:bg-slate-50'
                            }`}
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <span
                                className={`flex size-4 shrink-0 items-center justify-center rounded-full border-2 ${
                                  isChosen ? 'border-[#2465D8]' : 'border-slate-300'
                                }`}
                              >
                                {isChosen ? <span className="size-2 rounded-full bg-[#2465D8]" /> : null}
                              </span>
                              <div className="min-w-0">
                                <div className="text-xs font-bold text-[#1D2452] truncate">
                                  {item.phoneNumber}
                                </div>
                                <div className="text-[10px] text-slate-500 truncate">
                                  {loc} · SMS &amp; Voice
                                </div>
                              </div>
                            </div>
                            <span className="shrink-0 text-[11px] font-bold text-slate-600">
                              ${item.monthlyCostUsd}/mo
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  ) : null}

                  <button
                    type="button"
                    disabled={buyingNumber || !selectedBuyNumber}
                    onClick={() => void handleBuySelectedNumber()}
                    className="w-full h-11 rounded-lg bg-[#2465D8] hover:bg-[#1E56BC] text-white text-[13px] font-semibold transition disabled:opacity-50 inline-flex items-center justify-center gap-2"
                  >
                    {buyingNumber ? (
                      <>
                        <Loader2 className="size-4 animate-spin" />
                        Activating Number…
                      </>
                    ) : selectedBuyNumber ? (
                      `Buy ${selectedBuyNumber}`
                    ) : (
                      'Select a Number to Buy'
                    )}
                  </button>
                </div>
              )}
            </div>
          ) : (
            /* Step B2: Connect Existing WhatsApp Account (Virtual / WA Business App / Manual Cloud API) */
            <div className="space-y-3 pt-0.5">
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => setOnboardingStep('choose')}
                  className="inline-flex items-center gap-1 text-[11.5px] font-semibold text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
                >
                  <ArrowLeft className="size-3.5" />
                  Back
                </button>
                <span className="text-[11.5px] font-bold text-[#1D2452] dark:text-slate-200">
                  Connect Existing WhatsApp Account
                </span>
              </div>

              <div className="flex items-center gap-1.5 rounded-lg bg-[#F4F6FD] dark:bg-slate-800 p-1 text-[11px] font-semibold">
                <button
                  type="button"
                  onClick={() => setSetupMode('cloud_api')}
                  className={`flex-1 rounded-md py-1.5 px-2 transition text-center ${
                    setupMode === 'cloud_api'
                      ? 'bg-white dark:bg-slate-900 text-[#1D2452] dark:text-white shadow-2xs'
                      : 'text-slate-500 hover:text-slate-700 dark:text-slate-400'
                  }`}
                >
                  Virtual / New Number
                </button>
                <button
                  type="button"
                  onClick={() => setSetupMode('coexistence')}
                  className={`flex-1 rounded-md py-1.5 px-2 transition text-center ${
                    setupMode === 'coexistence'
                      ? 'bg-white dark:bg-slate-900 text-[#1D2452] dark:text-white shadow-2xs'
                      : 'text-slate-500 hover:text-slate-700 dark:text-slate-400'
                  }`}
                >
                  WA Business App
                </button>
              </div>

              {connectError && !/^WhatsApp connection cancelled\.?$/i.test(connectError) ? (
                <div className="rounded-lg border border-amber-200 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/30 p-2.5 text-[11px] text-amber-900 dark:text-amber-200 space-y-1">
                  <p className="font-semibold">{connectError}</p>
                  {/(3441067|3441072|portfolio|business app)/i.test(connectError) ? (
                    <p className="text-[10px] text-amber-800 dark:text-amber-300 leading-relaxed">
                      That number is already linked to another Meta portfolio — remove it there first, pick <strong>Buy a Phone Number</strong>, or use Manual Cloud API below.
                    </p>
                  ) : null}
                </div>
              ) : null}

              <WhatsAppEmbeddedSignupButton
                label="Continue"
                mode={setupMode}
                onSuccess={() => {
                  setConnectError(null);
                  void loadSummary(true, true);
                }}
                onError={(msg) => setConnectError(msg)}
                className="w-full h-11 bg-[#2465D8] hover:bg-[#1E56BC] text-white text-[13.5px] font-semibold rounded-lg shadow-2xs"
              />

              <div className="flex items-center justify-end pt-1 border-t border-slate-100 dark:border-slate-800 text-[11px]">
                <button
                  type="button"
                  onClick={() => setManualModalOpen(true)}
                  className="font-semibold text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 underline"
                >
                  Manual Cloud API
                </button>
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className={compact ? 'space-y-3' : 'space-y-3.5'}>
          {/* Card 1: Connected Business Number + Overflow Menu (Jotform layout) */}
          <div className="rounded-xl border border-[#E3E7F7] dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5 space-y-2.5 shadow-2xs">
            <div className="flex items-center justify-between gap-2">
              <h4 className="text-xs font-bold text-[#1D2452] dark:text-slate-200">
                Connected Business Number
              </h4>

              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    aria-label="WhatsApp agent options"
                    className="inline-flex size-7 items-center justify-center rounded-md border border-[#DCE1F4] dark:border-slate-700 text-[#1D2452] dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
                  >
                    <MoreVertical className="size-3.5" />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-56">
                  <DropdownMenuItem
                    disabled={savingToggle}
                    onClick={() => void handleToggleAutomatedMessage(Boolean(data.paused))}
                  >
                    {data.paused ? <Play className="size-4 mr-2" /> : <Pause className="size-4 mr-2" />}
                    {data.paused ? 'Resume Agent' : 'Pause'}
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    onClick={() => setPlaybookModalOpen(true)}
                  >
                    <Bot className="size-4 mr-2" />
                    Sales Menu, Rate Card &amp; Flow Trainer
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    onClick={() => {
                      if (onOpenKnowledgeBase) onOpenKnowledgeBase();
                      else toast.info('Open AI Assistant → Knowledge Base to train answers.');
                    }}
                  >
                    <MessageSquare className="size-4 mr-2" />
                    Knowledge Base
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    onClick={() => {
                      if (onOpenPersona) onOpenPersona();
                      else toast.info('Open AI Assistant → Persona to customize tone & greeting.');
                    }}
                  >
                    <UserCog className="size-4 mr-2" />
                    Agent Persona
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    disabled={verifyingMeta}
                    onClick={() => void handleVerifyMetaConnection()}
                  >
                    <ShieldCheck className="size-4 mr-2" />
                    {verifyingMeta ? 'Verifying with Meta…' : 'Verify & Register Number'}
                  </DropdownMenuItem>
                  {data.qrCodeDataUrl ? (
                    <DropdownMenuItem onClick={() => setQrModalOpen(true)}>
                      <QrCode className="size-4 mr-2" />
                      View WhatsApp QR Code
                    </DropdownMenuItem>
                  ) : null}
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    className="text-rose-600 focus:text-rose-600"
                    onClick={() => setDisconnectConfirmOpen(true)}
                  >
                    <Unlink className="size-4 mr-2" />
                    Disconnect Business Number
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>

            <div className="flex items-center justify-between gap-2.5 rounded-lg bg-[#F5F6FC] dark:bg-slate-800/60 px-3 py-2.5">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="flex size-7 shrink-0 items-center justify-center rounded-full bg-[#DCE1F4] dark:bg-slate-700 text-[#606B93] dark:text-slate-300">
                  <UserCircle2 className="size-4" />
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-bold text-[#1D2452] dark:text-slate-100 truncate">
                    {data.displayPhoneNumber || 'Connected WhatsApp Number'}
                  </p>
                </div>
              </div>
              {data.needsOtpVerification ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-[10px] font-bold text-amber-900 shrink-0">
                  OTP Required
                </span>
              ) : isActive ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-[#D9F99D] px-2.5 py-0.5 text-[10px] font-bold text-[#365314] shrink-0">
                  <Check className="size-3 stroke-[2.5]" />
                  Successfully Connected
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-[10px] font-bold text-amber-800 shrink-0">
                  Paused
                </span>
              )}
            </div>

            {data.needsOtpVerification
              ? renderOtpVerificationBox('Complete 6-digit OTP verification in Meta to receive & send WhatsApp chats:')
              : null}
          </div>

          {/* Card 2: Agent Abilities */}
          <div className="rounded-xl border border-[#E3E7F7] dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5 shadow-2xs space-y-2.5">
            <h4 className="text-xs font-bold text-[#1D2452] dark:text-slate-200">
              Agent Abilities
            </h4>
            <div className="flex items-center justify-between gap-2.5">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-[#E9ECF8] dark:bg-slate-800 text-[#2E386A] dark:text-slate-300">
                  <Bot className="size-4" />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="text-xs font-bold text-[#1D2452] dark:text-slate-100 truncate">
                      Automated Message
                    </span>
                    <span
                      className={`rounded-md px-1.5 py-0.5 text-[10px] font-bold ${
                        data.abilities.automatedMessageEnabled
                          ? 'bg-[#6CC24A] text-white'
                          : 'bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-200'
                      }`}
                    >
                      {data.abilities.automatedMessageEnabled ? 'Active' : 'Paused'}
                    </span>
                  </div>
                  <p className="text-[11px] text-[#646D8A] dark:text-slate-400 mt-0.5 leading-snug">
                    Send automated messages when you receive a message
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  aria-label="Configure automated message"
                  onClick={() => setAbilitiesModalOpen(true)}
                  className="inline-flex size-7 items-center justify-center rounded-md border border-[#DCE1F4] dark:border-slate-700 text-[#1D2452] dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  <Settings className="size-3.5" />
                </button>
                <Switch
                  checked={data.abilities.automatedMessageEnabled}
                  disabled={savingToggle}
                  onCheckedChange={(checked) => void handleToggleAutomatedMessage(checked)}
                  className="data-[state=checked]:bg-[#2D7FF9]"
                />
              </div>
            </div>
          </div>

          {/* Card 3: Share Agent + Embed Agent */}
          <div className="rounded-xl border border-[#E3E7F7] dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5 shadow-2xs space-y-3">
            <div className="space-y-2">
              <div>
                <h4 className="text-xs font-bold text-[#1D2452] dark:text-slate-200">
                  Share Agent
                </h4>
                <p className="text-[11px] text-[#646D8A] dark:text-slate-400">
                  Share your agent via WhatsApp link
                </p>
              </div>
              {data.waMeUrl ? (
                <div className="space-y-2">
                  <div className="flex items-center gap-2 rounded-lg bg-[#F3F4FA] dark:bg-slate-800/60 px-3 py-2 min-w-0">
                    <Link2 className="size-3.5 shrink-0 text-slate-500" />
                    <span className="text-xs font-medium text-[#475175] dark:text-slate-200 truncate">
                      {data.waMeUrl}
                    </span>
                  </div>
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={() => void copyText(data.waMeUrl!, 'WhatsApp link')}
                      className="inline-flex items-center justify-center rounded-md bg-[#6CC24A] hover:bg-[#5eb03e] px-3.5 py-1.5 text-[11px] font-extrabold tracking-wide text-white uppercase shrink-0 shadow-2xs transition"
                    >
                      COPY LINK
                    </button>
                  </div>
                </div>
              ) : (
                <p className="text-xs text-slate-500">WhatsApp link will appear once your number is synced.</p>
              )}
            </div>

            <div className="border-t border-[#ECEDF7] dark:border-slate-800 pt-2.5 flex items-center justify-between gap-2.5">
              <div>
                <h4 className="text-xs font-bold text-[#1D2452] dark:text-slate-200">
                  Embed Agent
                </h4>
                <p className="text-[11px] text-[#646D8A] dark:text-slate-400">
                  Embed WhatsApp Agent in your website
                </p>
              </div>
              <button
                type="button"
                aria-label="Open embed agent snippet"
                onClick={() => setEmbedModalOpen(true)}
                className="inline-flex size-7 items-center justify-center rounded-md bg-[#E9ECF8] dark:bg-slate-800 text-[#2E386A] dark:text-slate-200 hover:bg-[#DCE1F4] transition shrink-0"
              >
                <ChevronRight className="size-4" />
              </button>
            </div>

            <div className="border-t border-[#ECEDF7] dark:border-slate-800 pt-2.5 flex items-center justify-between gap-2.5">
              <div>
                <h4 className="text-xs font-bold text-[#1D2452] dark:text-slate-200">
                  Sales Menu, Rate Card &amp; Flows
                </h4>
                <p className="text-[11px] text-[#646D8A] dark:text-slate-400">
                  Train Today&apos;s Menu, Salon Services, or Shopify Catalog on WhatsApp
                </p>
              </div>
              <button
                type="button"
                aria-label="Open Sales Menu & Flow Trainer"
                onClick={() => setPlaybookModalOpen(true)}
                className="inline-flex size-7 items-center justify-center rounded-md bg-emerald-50 text-emerald-700 hover:bg-emerald-100 transition shrink-0"
              >
                <ChevronRight className="size-4" />
              </button>
            </div>
          </div>

          {/* Card 4: Agent Summary + View Conversations */}
          <div className="rounded-xl border border-[#E3E7F7] dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5 shadow-2xs space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <h4 className="text-xs font-bold text-[#1D2452] dark:text-slate-200">
                Agent Summary
              </h4>
              <button
                type="button"
                onClick={() => {
                  if (onOpenConversations) onOpenConversations();
                  else toast.info('Open Inbox to view live WhatsApp conversations.');
                }}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#1B73E8] hover:underline"
              >
                View Conversations
                <ExternalLink className="size-3" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div className="flex items-center gap-2 rounded-lg bg-[#F5F6FC] dark:bg-slate-800/50 p-2">
                <div className="flex size-8 shrink-0 items-center justify-center rounded-md bg-white dark:bg-slate-900 text-xs font-extrabold text-[#1D2452] dark:text-slate-100 shadow-2xs">
                  {data.summary.contactsEngaged}
                </div>
                <span className="text-[11px] font-medium text-[#2E386A] dark:text-slate-300 leading-tight flex items-center gap-1 min-w-0">
                  <span className="truncate">Contacts Engaged</span>
                  <span title="Unique WhatsApp contacts that have started a conversation with your agent.">
                    <Info className="size-3 text-[#2D7FF9] shrink-0" />
                  </span>
                </span>
              </div>

              <div className="flex items-center gap-2 rounded-lg bg-[#F5F6FC] dark:bg-slate-800/50 p-2">
                <div className="flex size-8 shrink-0 items-center justify-center rounded-md bg-white dark:bg-slate-900 text-xs font-extrabold text-[#1D2452] dark:text-slate-100 shadow-2xs">
                  {data.summary.messagesSent}
                </div>
                <span className="text-[11px] font-medium text-[#2E386A] dark:text-slate-300 leading-tight">
                  Messages Sent
                </span>
              </div>

              <div className="flex items-center gap-2 rounded-lg bg-[#F5F6FC] dark:bg-slate-800/50 p-2">
                <div className="flex size-8 shrink-0 items-center justify-center rounded-md bg-white dark:bg-slate-900 text-xs font-extrabold text-[#1D2452] dark:text-slate-100 shadow-2xs">
                  {data.summary.messagesDelivered}
                </div>
                <span className="text-[11px] font-medium text-[#2E386A] dark:text-slate-300 leading-tight">
                  Messages Delivered
                </span>
              </div>

              <div className="flex items-center gap-2 rounded-lg bg-[#F5F6FC] dark:bg-slate-800/50 p-2">
                <div className="flex size-8 shrink-0 items-center justify-center rounded-md bg-white dark:bg-slate-900 text-xs font-extrabold text-[#1D2452] dark:text-slate-100 shadow-2xs">
                  {data.summary.messageReadRate}%
                </div>
                <span className="text-[11px] font-medium text-[#2E386A] dark:text-slate-300 leading-tight">
                  Message Read Rate
                </span>
              </div>
            </div>
          </div>

          {/* Card 5: WhatsApp Billing & Usage */}
          <div className="rounded-xl border border-[#E3E7F7] dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5 shadow-2xs space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h4 className="text-xs font-bold text-[#1D2452] dark:text-slate-200">
                  WhatsApp Billing &amp; Usage
                </h4>
                <p className="text-[11px] text-[#646D8A] dark:text-slate-400 mt-0.5">
                  {billingUsage?.billingMode === 'bgos_managed'
                    ? 'BGOS Managed Credits'
                    : 'Customer-Owned WABA (Meta bills your card directly)'}
                </p>
              </div>
              <span className="rounded-full bg-[#DCFCE7] px-2 py-0.5 text-[10px] font-bold text-[#15803D]">
                ₹{billingUsage?.bgosMetaChargesCollected ?? 0} BGOS Fee
              </span>
            </div>

            <div className="grid grid-cols-4 gap-2 text-center">
              {[
                { label: 'Delivered', val: billingUsage?.totalDelivered ?? 0 },
                { label: 'Marketing', val: billingUsage?.breakdown.marketing ?? 0 },
                { label: 'Utility', val: billingUsage?.breakdown.utility ?? 0 },
                { label: 'Service', val: billingUsage?.breakdown.service ?? 0 },
              ].map((stat) => (
                <div key={stat.label} className="rounded-lg bg-[#F5F6FC] dark:bg-slate-800/50 p-2">
                  <div className="text-xs font-extrabold text-[#1D2452] dark:text-slate-100">{stat.val}</div>
                  <div className="text-[10px] text-[#646D8A] dark:text-slate-400">{stat.label}</div>
                </div>
              ))}
            </div>

            <a
              href={billingUsage?.metaBillingUrl || 'https://business.facebook.com/billing_hub/payment_settings'}
              target="_blank"
              rel="noreferrer"
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50/80 px-3 py-1.5 text-[11px] font-bold text-blue-700 hover:bg-blue-100"
            >
              Add Payment Method in Meta Billing
              <ExternalLink className="size-3" />
            </a>
          </div>
        </div>
      )}

      {/* Sales Menu, Rate Card & Flow Trainer Dialog */}
      <Dialog open={playbookModalOpen} onOpenChange={setPlaybookModalOpen}>
        <DialogContent className="max-h-[90vh] max-w-5xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Train Your WhatsApp Sales &amp; Booking Flow</DialogTitle>
            <DialogDescription>
              Configure Restaurant Today&apos;s Menu, Salon Service Prices, or Shopify Catalog and test it in the live WhatsApp simulator.
            </DialogDescription>
          </DialogHeader>
          <WhatsAppPlaybookTrainer />
        </DialogContent>
      </Dialog>

      {/* Automated Message Settings Modal */}
      <Dialog open={abilitiesModalOpen} onOpenChange={setAbilitiesModalOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Automated Message Settings</DialogTitle>
            <DialogDescription>
              Choose how your WhatsApp Agent responds to incoming customer messages.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-2">
              <label className="text-xs font-semibold text-slate-700 dark:text-slate-200 block">
                Reply Mode
              </label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setDraftMode('ai')}
                  className={`rounded-xl border px-3 py-2 text-xs font-semibold ${
                    draftMode === 'ai'
                      ? 'border-emerald-600 bg-emerald-50 text-emerald-800'
                      : 'border-slate-200 text-slate-600'
                  }`}
                >
                  AI Knowledge Replies
                </button>
                <button
                  type="button"
                  onClick={() => setDraftMode('scripted')}
                  className={`rounded-xl border px-3 py-2 text-xs font-semibold ${
                    draftMode === 'scripted'
                      ? 'border-emerald-600 bg-emerald-50 text-emerald-800'
                      : 'border-slate-200 text-slate-600'
                  }`}
                >
                  Fixed Welcome Message
                </button>
              </div>
            </div>

            {draftMode === 'scripted' ? (
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-200 block">
                  Automated Reply Message
                </label>
                <textarea
                  rows={3}
                  value={draftScriptedMsg}
                  onChange={(e) => setDraftScriptedMsg(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-2.5 text-xs"
                />
              </div>
            ) : null}

            <label className="flex items-center justify-between rounded-xl border border-slate-200 dark:border-slate-700 p-3">
              <span className="text-xs font-medium text-slate-700 dark:text-slate-200">
                Respect Business Hours
              </span>
              <Switch checked={draftRespectHours} onCheckedChange={setDraftRespectHours} />
            </label>
          </div>
          <DialogFooter>
            <button
              type="button"
              onClick={() => setAbilitiesModalOpen(false)}
              className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={savingToggle}
              onClick={() => void handleSaveAbilities()}
              className="rounded-xl bg-[#009F50] px-4 py-2 text-xs font-semibold text-white hover:bg-[#008A45]"
            >
              Save Changes
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Embed Agent Modal */}
      <Dialog open={embedModalOpen} onOpenChange={setEmbedModalOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Code2 className="size-4 text-emerald-600" />
              Embed WhatsApp Agent in Website
            </DialogTitle>
            <DialogDescription>
              Paste this script before &lt;/body&gt; on your website to launch your AI chat &amp; WhatsApp widget.
            </DialogDescription>
          </DialogHeader>
          {data?.agent ? (
            <div className="space-y-3 py-1">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-700">Script Tag (Recommended)</span>
                  <button
                    type="button"
                    onClick={() => void copyText(data.agent.embedScript, 'Embed script')}
                    className="inline-flex items-center gap-1 text-xs font-bold text-emerald-700 hover:underline"
                  >
                    <Copy className="size-3.5" /> Copy
                  </button>
                </div>
                <pre className="rounded-xl bg-slate-900 text-slate-100 p-3 text-[11px] overflow-x-auto">
                  {data.agent.embedScript}
                </pre>
              </div>
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-700">Direct Chat URL</span>
                  <button
                    type="button"
                    onClick={() => void copyText(data.agent.hostedChatUrl, 'Chat URL')}
                    className="inline-flex items-center gap-1 text-xs font-bold text-emerald-700 hover:underline"
                  >
                    <Copy className="size-3.5" /> Copy
                  </button>
                </div>
                <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700 truncate">
                  {data.agent.hostedChatUrl}
                </div>
              </div>
            </div>
          ) : null}
        </DialogContent>
      </Dialog>

      {/* QR Standee Modal */}
      <Dialog open={qrModalOpen} onOpenChange={setQrModalOpen}>
        <DialogContent className="sm:max-w-xs text-center">
          <DialogHeader>
            <DialogTitle>WhatsApp Agent QR</DialogTitle>
            <DialogDescription>
              Customers scan this to chat directly with your WhatsApp AI Agent.
            </DialogDescription>
          </DialogHeader>
          {data?.qrCodeDataUrl ? (
            <div className="flex flex-col items-center gap-3 py-2">
              <img
                src={data.qrCodeDataUrl}
                alt="WhatsApp Agent QR Code"
                className="size-52 rounded-xl border border-slate-200 p-2 bg-white"
              />
              {data.waMeUrl ? (
                <button
                  type="button"
                  onClick={() => void copyText(data.waMeUrl!, 'WhatsApp link')}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#009F50] px-4 py-2 text-xs font-bold text-white"
                >
                  <Copy className="size-3.5" /> Copy WhatsApp Link
                </button>
              ) : null}
            </div>
          ) : null}
        </DialogContent>
      </Dialog>

      {/* Disconnect Confirmation */}
      <Dialog open={disconnectConfirmOpen} onOpenChange={setDisconnectConfirmOpen}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Disconnect Business Number?</DialogTitle>
            <DialogDescription>
              Your AI Agent will stop responding on {data?.displayPhoneNumber || 'this number'} until you reconnect a WhatsApp Business number.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <button
              type="button"
              onClick={() => setDisconnectConfirmOpen(false)}
              className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={disconnecting}
              onClick={() => void handleDisconnect()}
              className="rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-700"
            >
              {disconnecting ? 'Disconnecting…' : 'Disconnect'}
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Manual Cloud API Tokens Modal */}
      <Dialog open={manualModalOpen} onOpenChange={setManualModalOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Manual WhatsApp Cloud API Setup</DialogTitle>
            <DialogDescription>
              Paste your Meta Phone Number ID and Permanent System User Access Token.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <input
              placeholder="Display Phone Number (e.g. +91 82108 83772)"
              value={manualPhone}
              onChange={(e) => setManualPhone(e.target.value)}
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs"
            />
            <input
              placeholder="Phone Number ID"
              value={manualPhoneId}
              onChange={(e) => setManualPhoneId(e.target.value)}
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs"
            />
            <input
              placeholder="WABA ID (optional)"
              value={manualWabaId}
              onChange={(e) => setManualWabaId(e.target.value)}
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs"
            />
            <input
              placeholder="Permanent Meta Access Token"
              type="password"
              value={manualToken}
              onChange={(e) => setManualToken(e.target.value)}
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs"
            />
          </div>
          <DialogFooter>
            <button
              type="button"
              onClick={() => setManualModalOpen(false)}
              className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={savingManual}
              onClick={() => void handleSaveManual()}
              className="rounded-xl bg-[#009F50] px-4 py-2 text-xs font-semibold text-white hover:bg-[#008A45]"
            >
              {savingManual ? 'Connecting…' : 'Connect'}
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
