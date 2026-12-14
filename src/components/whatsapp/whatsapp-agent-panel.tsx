'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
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
  Play,
  QrCode,
  RefreshCw,
  Settings,
  ShieldAlert,
  ShieldCheck,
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
  const [connectError, setConnectError] = useState<string | null>(null);

  const [abilitiesModalOpen, setAbilitiesModalOpen] = useState(false);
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
  const [verifyingOtp, setVerifyingOtp] = useState(false);
  const [showDiagnostics, setShowDiagnostics] = useState(false);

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

  useEffect(() => {
    void loadSummary();
  }, [loadSummary]);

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
      setShowDiagnostics(true);
      if (json.metaHealth?.wabaBlocked) {
        toast.warning(
          `Registered number with Meta, but Meta WABA still reports billing/verification block (#${json.metaHealth.billingErrorCode || 141006}).`,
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
  const hasMetaBillingBlock = Boolean(
    data?.connected &&
      data?.metaHealth &&
      (data.metaHealth.wabaBlocked || data.metaHealth.canSendMessage === 'BLOCKED'),
  );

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
        /* Before Connection: Single-focus Jotform Onboarding Card */
        <div className="rounded-xl border border-[#E3E7F7] dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3.5 shadow-2xs">
          <div className="space-y-1">
            <h4 className="text-xs font-bold text-[#1D2452] dark:text-slate-100">
              Connect Business Number
            </h4>
            <p className="text-[11px] text-[#646D8A] dark:text-slate-400 leading-relaxed">
              Connect a free Meta Virtual Number or your WhatsApp Business number in ~60 seconds to answer every customer automatically.
            </p>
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
                  That number is still linked in another portfolio — disconnect it there first, pick Meta&apos;s free Virtual Number, or Link Existing WABA below.
                </p>
              ) : null}
            </div>
          ) : null}

          <WhatsAppEmbeddedSignupButton
            label="Connect WhatsApp"
            mode={setupMode}
            onSuccess={() => {
              setConnectError(null);
              void loadSummary(true, true);
            }}
            onError={(msg) => setConnectError(msg)}
            className="w-full h-10 bg-[#009F50] hover:bg-[#008A45] text-white text-xs font-bold rounded-lg shadow-xs"
          />

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-100 dark:border-slate-800 text-[11px]">
            <WhatsAppEmbeddedSignupButton
              label="Link Existing Meta WABA"
              mode="cloud_api"
              preferRedirectFlow={true}
              redirectFlowVariant="oauth"
              oauthNextPath="/app?product=bgos&view=settings&tab=integrations"
              onSuccess={() => {
                setConnectError(null);
                void loadSummary(true, true);
              }}
              onError={(msg) => setConnectError(msg)}
              className="h-auto p-0 bg-transparent hover:bg-transparent text-slate-600 dark:text-slate-300 hover:text-[#1D2452] font-semibold underline shadow-none"
            />
            <button
              type="button"
              onClick={() => setManualModalOpen(true)}
              className="font-semibold text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 underline"
            >
              Manual Cloud API
            </button>
          </div>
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
              ) : hasMetaBillingBlock ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-[10px] font-bold text-amber-900 shrink-0">
                  Meta Action Needed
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

            {(hasMetaBillingBlock || showDiagnostics) && data.metaHealth ? (
              <div className="rounded-lg border border-amber-200 dark:border-amber-900/60 bg-amber-50/90 dark:bg-amber-950/30 p-2.5 text-[11px] text-amber-900 dark:text-amber-200 space-y-2">
                {hasMetaBillingBlock ? (
                  <div className="flex items-start gap-1.5">
                    <ShieldAlert className="size-3.5 text-amber-600 shrink-0 mt-0.5" />
                    <p className="leading-snug">
                      <span className="font-bold">
                        Meta WABA Block{data.metaHealth.billingErrorCode ? ` (#${data.metaHealth.billingErrorCode})` : ''}:
                      </span>{' '}
                      {data.metaHealth.billingErrorMessage ||
                        'Meta reports a payment method or verification restriction on this WABA.'}
                    </p>
                  </div>
                ) : null}
                <div className="grid grid-cols-2 gap-1 text-[10px] pl-1 text-slate-700 dark:text-slate-300">
                  <span>{data.metaHealth.otpVerified ? '✓ OTP Verified' : '✗ OTP Pending'}</span>
                  <span>{data.metaHealth.phoneStatus === 'CONNECTED' ? '✓ Number Connected' : '✗ Number Pending'}</span>
                  <span>{data.metaHealth.wabaSubscribed !== false && data.metaHealth.webhookConfigured ? '✓ Webhook Active' : '✗ Webhook Inactive'}</span>
                  <span>{data.metaHealth.wabaBlocked ? '✗ Billing Blocked' : '✓ Meta Healthy'}</span>
                </div>
                <div className="flex flex-wrap items-center gap-3 pl-1">
                  <button
                    type="button"
                    disabled={verifyingMeta}
                    onClick={() => void handleVerifyMetaConnection()}
                    className="font-bold text-amber-800 dark:text-amber-200 underline hover:no-underline"
                  >
                    {verifyingMeta ? 'Verifying…' : 'Re-verify Registration'}
                  </button>
                  <a
                    href="https://business.facebook.com/billing_hub/accounts"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 font-bold text-blue-700 dark:text-blue-300 underline hover:no-underline"
                  >
                    Meta Billing Settings <ExternalLink className="size-3" />
                  </a>
                </div>
              </div>
            ) : null}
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
        </div>
      )}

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
