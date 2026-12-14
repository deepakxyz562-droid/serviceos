'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import {
  Instagram,
  MessageCircle,
  Presentation,
  Upload,
  Sparkles,
  Link as LinkIcon,
  ChevronRight,
  CheckCircle2,
  Lock,
  ArrowRight,
  ExternalLink,
  Loader2,
  FileText,
  Copy,
  Unlink,
} from 'lucide-react';
import { FormAgentData } from '@/features/forms/types/agent-types';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import { WhatsAppEmbeddedSignupButton } from '@/components/whatsapp/whatsapp-embedded-signup-button';
import { MetaOAuthButton } from '@/components/meta/meta-oauth-button';

// ══════════════════════════════════════════════════════════════════════════
// 1. INSTAGRAM 3-STEP SETUP MODAL (Screenshot 3)
// ══════════════════════════════════════════════════════════════════════════
interface InstagramConnectModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  agent: FormAgentData;
  onSuccess?: () => void;
}

export function InstagramConnectModal({
  open,
  onOpenChange,
  agent,
  onSuccess,
}: InstagramConnectModalProps) {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [handle, setHandle] = useState(agent.channels?.instagram?.accountHandle || '');
  const [connecting, setConnecting] = useState(false);

  // The real Meta OAuth flow is handled by <MetaOAuthButton> which loads
  // the FB SDK, launches the OAuth popup, and POSTs the code to
  // /api/meta/oauth/exchange. No fake setTimeout stub.
  const handleInstagramConnected = () => {
    setConnecting(false);
    setStep(2);
    toast.success('Instagram Account Authenticated!');
    onSuccess?.();
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl p-0 overflow-hidden bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
        {/* Header */}
        <div className="px-6 pt-5 pb-3 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="size-8 rounded-lg bg-gradient-to-tr from-amber-500 via-pink-500 to-purple-600 flex items-center justify-center text-white shadow-xs">
              <Instagram className="size-5" />
            </div>
            <div>
              <DialogTitle className="text-sm font-bold text-slate-900 dark:text-white">
                Instagram Agent
              </DialogTitle>
              <DialogDescription className="text-xs text-slate-500 dark:text-slate-400">
                Enable your AI Agent to respond to messages sent to your Instagram account
              </DialogDescription>
            </div>
          </div>
        </div>

        {/* Stepper (Screenshot 3: Authenticate -> Train -> Complete) */}
        <div className="px-6 py-3 bg-slate-50 dark:bg-slate-950/60 border-b border-slate-100 dark:border-slate-800 flex items-center justify-center gap-6 text-xs">
          <div className="flex items-center gap-2">
            <span
              className={cn(
                'size-5 rounded-full flex items-center justify-center text-[10px] font-bold',
                step >= 1 ? 'bg-purple-600 text-white' : 'bg-slate-200 text-slate-600'
              )}
            >
              1
            </span>
            <span className={cn('font-semibold', step === 1 ? 'text-purple-600' : 'text-slate-500')}>
              Authenticate
            </span>
          </div>
          <div className="w-8 h-px bg-slate-200 dark:bg-slate-800" />
          <div className="flex items-center gap-2">
            <span
              className={cn(
                'size-5 rounded-full flex items-center justify-center text-[10px] font-bold',
                step >= 2 ? 'bg-purple-600 text-white' : 'bg-slate-200 text-slate-600'
              )}
            >
              2
            </span>
            <span className={cn('font-semibold', step === 2 ? 'text-purple-600' : 'text-slate-500')}>
              Train
            </span>
          </div>
          <div className="w-8 h-px bg-slate-200 dark:bg-slate-800" />
          <div className="flex items-center gap-2">
            <span
              className={cn(
                'size-5 rounded-full flex items-center justify-center text-[10px] font-bold',
                step >= 3 ? 'bg-purple-600 text-white' : 'bg-slate-200 text-slate-600'
              )}
            >
              3
            </span>
            <span className={cn('font-semibold', step === 3 ? 'text-purple-600' : 'text-slate-500')}>
              Complete
            </span>
          </div>
        </div>

        {/* Step 1: Authenticate */}
        {step === 1 && (
          <div className="p-6 space-y-6">
            {/* Hero Card Graphic matching Screenshot 3 */}
            <div className="p-6 rounded-2xl bg-gradient-to-r from-pink-500/10 via-purple-500/10 to-blue-500/10 border border-purple-200/60 dark:border-purple-900/40 relative overflow-hidden">
              <div className="flex flex-col items-center text-center space-y-3">
                <div className="flex items-center gap-2">
                  <div className="size-9 rounded-xl bg-gradient-to-tr from-amber-500 via-pink-500 to-purple-600 flex items-center justify-center text-white">
                    <Instagram className="size-5" />
                  </div>
                  <h3 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white">
                    Instagram
                  </h3>
                </div>

                <p className="text-xs text-slate-600 dark:text-slate-300 max-w-sm">
                  Let your Instagram Agent respond to DMs to engage with your followers 24/7.
                </p>

                {/* Floating Feature Badges */}
                <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
                  <Badge variant="secondary" className="text-[11px] bg-white/80 dark:bg-slate-800 text-slate-700 dark:text-slate-300 shadow-2xs gap-1">
                    @ Mentions
                  </Badge>
                  <Badge variant="secondary" className="text-[11px] bg-white/80 dark:bg-slate-800 text-slate-700 dark:text-slate-300 shadow-2xs gap-1">
                    Story replies
                  </Badge>
                  <Badge variant="secondary" className="text-[11px] bg-white/80 dark:bg-slate-800 text-slate-700 dark:text-slate-300 shadow-2xs gap-1">
                    💬 DMs
                  </Badge>
                  <Badge variant="secondary" className="text-[11px] bg-white/80 dark:bg-slate-800 text-slate-700 dark:text-slate-300 shadow-2xs gap-1">
                    Comments
                  </Badge>
                </div>
              </div>
            </div>

            <div className="space-y-2">
              <Label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                Instagram Professional Handle
              </Label>
              <Input
                placeholder="@yourbrand"
                value={handle}
                onChange={(e) => setHandle(e.target.value)}
                className="text-xs h-9 bg-slate-50 dark:bg-slate-950 font-mono"
              />
            </div>

            <MetaOAuthButton
              provider="instagram"
              label="Connect your Instagram"
              className="w-full h-10 text-xs font-bold text-white bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-500 hover:to-indigo-500 shadow-md gap-2"
              onSuccess={handleInstagramConnected}
            />
          </div>
        )}

        {/* Step 2: Train */}
        {step === 2 && (
          <div className="p-6 space-y-4">
            <h4 className="text-sm font-bold text-slate-900 dark:text-white">
              Verify Knowledge Sources
            </h4>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Your Instagram Agent will use {agent.name}&apos;s verified knowledge base and services to answer customer questions in DMs.
            </p>

            <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 space-y-2 text-xs">
              <div className="flex items-center justify-between font-semibold text-slate-800 dark:text-slate-200">
                <span>Agent Personality</span>
                <span className="capitalize text-purple-600">{agent.voiceTone}</span>
              </div>
              <div className="flex items-center justify-between font-semibold text-slate-800 dark:text-slate-200">
                <span>Connected Forms</span>
                <span>{agent.connectedForms?.length || 1} Form</span>
              </div>
              <div className="flex items-center justify-between font-semibold text-slate-800 dark:text-slate-200">
                <span>Auto-Reply to DMs</span>
                <span className="text-emerald-500 font-bold">Enabled</span>
              </div>
            </div>

            <Button
              type="button"
              onClick={() => setStep(3)}
              className="w-full h-10 text-xs font-bold bg-purple-600 hover:bg-purple-500 text-white"
            >
              Continue to Activation &rarr;
            </Button>
          </div>
        )}

        {/* Step 3: Complete */}
        {step === 3 && (
          <div className="p-6 space-y-4 text-center">
            <div className="size-12 rounded-full bg-emerald-100 dark:bg-emerald-950/60 text-emerald-600 flex items-center justify-center mx-auto">
              <CheckCircle2 className="size-7" />
            </div>
            <h4 className="text-base font-bold text-slate-900 dark:text-white">
              Instagram Agent Ready!
            </h4>
            <p className="text-xs text-slate-500 dark:text-slate-400 max-w-sm mx-auto">
              Inbound customer DMs sent to your Instagram account will now be received and answered by {agent.name}.
            </p>
            <Button
              type="button"
              onClick={() => {
                onOpenChange(false);
                onSuccess?.();
                toast.success('Instagram Agent successfully connected!');
              }}
              className="w-full h-10 text-xs font-bold bg-emerald-600 hover:bg-emerald-500 text-white"
            >
              Done
            </Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

// ══════════════════════════════════════════════════════════════════════════
// 2. PRESENTATION "ADD PRESENTATION" MODAL (Screenshot 7)
// ══════════════════════════════════════════════════════════════════════════
interface PresentationAddModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSelectOption: (option: 'upload' | 'generate' | 'url') => void;
}

export function PresentationAddModal({
  open,
  onOpenChange,
  onSelectOption,
}: PresentationAddModalProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md p-6 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
        <DialogHeader className="pb-3 border-b border-slate-100 dark:border-slate-800">
          <DialogTitle className="text-base font-bold text-slate-900 dark:text-white">
            Add Presentation
          </DialogTitle>
          <DialogDescription className="text-xs text-slate-500 dark:text-slate-400">
            Choose how you would like to connect slides for AI voice narration
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3 pt-3">
          {/* Option 1: Upload Presentation (Blue) */}
          <button
            type="button"
            onClick={() => {
              onSelectOption('upload');
              onOpenChange(false);
            }}
            className="w-full flex items-center justify-between p-3.5 rounded-xl border-2 border-blue-500/20 hover:border-blue-500 bg-blue-50/40 dark:bg-blue-950/20 transition-all text-left group"
          >
            <div className="flex items-center gap-3">
              <div className="size-10 rounded-xl bg-blue-600 text-white flex items-center justify-center shrink-0 shadow-xs">
                <Upload className="size-5" />
              </div>
              <div>
                <h4 className="text-xs font-bold text-slate-900 dark:text-white">
                  Upload Presentation
                </h4>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Upload a PDF or PPTX file
                </p>
              </div>
            </div>
            <div className="size-6 rounded-full bg-blue-100 dark:bg-blue-900/60 text-blue-600 dark:text-blue-300 flex items-center justify-center group-hover:translate-x-0.5 transition-transform">
              <ChevronRight className="size-4" />
            </div>
          </button>

          {/* Option 2: Generate Presentation with AI (Purple) */}
          <button
            type="button"
            onClick={() => {
              onSelectOption('generate');
              onOpenChange(false);
            }}
            className="w-full flex items-center justify-between p-3.5 rounded-xl border-2 border-purple-500/20 hover:border-purple-500 bg-purple-50/40 dark:bg-purple-950/20 transition-all text-left group"
          >
            <div className="flex items-center gap-3">
              <div className="size-10 rounded-xl bg-purple-600 text-white flex items-center justify-center shrink-0 shadow-xs">
                <Sparkles className="size-5" />
              </div>
              <div>
                <h4 className="text-xs font-bold text-slate-900 dark:text-white">
                  Generate Presentation with AI
                </h4>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Enter a prompt to generate a presentation
                </p>
              </div>
            </div>
            <div className="size-6 rounded-full bg-purple-100 dark:bg-purple-900/60 text-purple-600 dark:text-purple-300 flex items-center justify-center group-hover:translate-x-0.5 transition-transform">
              <ChevronRight className="size-4" />
            </div>
          </button>

          {/* Option 3: Import from URL (Orange) */}
          <button
            type="button"
            onClick={() => {
              onSelectOption('url');
              onOpenChange(false);
            }}
            className="w-full flex items-center justify-between p-3.5 rounded-xl border-2 border-amber-500/20 hover:border-amber-500 bg-amber-50/40 dark:bg-amber-950/20 transition-all text-left group"
          >
            <div className="flex items-center gap-3">
              <div className="size-10 rounded-xl bg-amber-500 text-white flex items-center justify-center shrink-0 shadow-xs">
                <LinkIcon className="size-5" />
              </div>
              <div>
                <h4 className="text-xs font-bold text-slate-900 dark:text-white">
                  Import from URL
                </h4>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Import a presentation from Google Slides
                </p>
              </div>
            </div>
            <div className="size-6 rounded-full bg-amber-100 dark:bg-amber-900/60 text-amber-600 dark:text-amber-300 flex items-center justify-center group-hover:translate-x-0.5 transition-transform">
              <ChevronRight className="size-4" />
            </div>
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

// ══════════════════════════════════════════════════════════════════════════
// 3. WHATSAPP CONNECT MODAL (Screenshot 2 + Text.com Pattern)
// ══════════════════════════════════════════════════════════════════════════
interface WhatsAppConnectModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  agent: FormAgentData;
  /**
   * Called after a successful Embedded Signup (real Meta popup) OR manual
   * token save. The caller should use this to refresh the channel status
   * (re-fetch /api/forms/agents/[id]/channel-status) so the Publish card
   * reads the real DB state instead of the free-text agent.channels JSON.
   *
   * NOTE: this no longer receives a `phone` string — the real phone number
   * comes from the CommunicationProvider row via the channel-status endpoint.
   * The old `(phone) => void` signature was a fake stub.
   */
  onConnected?: () => void;
}

export function WhatsAppConnectModal({
  open,
  onOpenChange,
  agent,
  onConnected,
}: WhatsAppConnectModalProps) {
  const [mode, setMode] = useState<'embedded' | 'manual'>('embedded');
  const [phoneNumber, setPhoneNumber] = useState(agent.channels?.whatsapp?.phoneNumber || '');
  const [phoneNumberId, setPhoneNumberId] = useState('');
  const [accessToken, setAccessToken] = useState('');
  const [wabaId, setWabaId] = useState('');
  const [connecting, setConnecting] = useState(false);
  const [connectError, setConnectError] = useState<string | null>(null);
  const [statusLoading, setStatusLoading] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);
  const [waState, setWaState] = useState<{
    connected: boolean;
    pending: boolean;
    displayPhoneNumber: string | null;
    verifiedName: string | null;
  }>({ connected: false, pending: false, displayPhoneNumber: null, verifiedName: null });

  const loadWaStatus = useCallback(async () => {
    setStatusLoading(true);
    try {
      const res = await fetch('/api/whatsapp/config?lite=1', {
        credentials: 'include',
        cache: 'no-store',
      });
      if (!res.ok) return;
      const json = await res.json().catch(() => null);
      if (!json) return;
      const isLive = Boolean(json.isConfigured && json.source === 'tenant-own');
      const isPending = Boolean(!isLive && (json.pendingActivation || json.mode === 'pending_activation'));
      setWaState({
        connected: isLive,
        pending: isPending,
        displayPhoneNumber: json.displayPhoneNumber || null,
        verifiedName: json.verifiedName || null,
      });
    } catch {
      // non-fatal
    } finally {
      setStatusLoading(false);
    }
  }, []);

  useEffect(() => {
    if (open) {
      setConnectError(null);
      void loadWaStatus();
    }
  }, [open, loadWaStatus]);

  const handleDisconnect = async () => {
    setDisconnecting(true);
    try {
      const res = await fetch('/api/whatsapp/config?scope=all', {
        method: 'DELETE',
        credentials: 'include',
      });
      if (!res.ok) throw new Error('Disconnect failed');
      toast.success('Business number disconnected.');
      setWaState({ connected: false, pending: false, displayPhoneNumber: null, verifiedName: null });
      onConnected?.();
    } catch {
      toast.error('Could not disconnect number. Please try again.');
    } finally {
      setDisconnecting(false);
    }
  };

  // Manual mode: POST the collected tokens to the backend which creates a
  // tenant-owned CommunicationProvider row (isPlatform: false). This is the
  // fallback path for users who can't use the Embedded Signup popup.
  const handleManualSave = async () => {
    if (!phoneNumber.trim() || !phoneNumberId.trim() || !accessToken.trim() || !wabaId.trim()) {
      toast.error('Please fill in all four fields (phone, phone number ID, WABA ID, access token).');
      return;
    }
    setConnecting(true);
    try {
      const res = await fetch('/api/whatsapp/manual-config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          phoneNumber: phoneNumber.trim(),
          phoneNumberId: phoneNumberId.trim(),
          wabaId: wabaId.trim(),
          accessToken: accessToken.trim(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        toast.error(data.error || `Failed to save WhatsApp config (${res.status})`);
        return;
      }
      toast.success('WhatsApp connected successfully!');
      onConnected?.();
      onOpenChange(false);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed to connect WhatsApp');
    } finally {
      setConnecting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg p-6 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
        <DialogHeader className="pb-3 border-b border-slate-100 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <div className="size-8 rounded-lg bg-emerald-600 text-white flex items-center justify-center">
              <MessageCircle className="size-5" />
            </div>
            <div>
              <DialogTitle className="text-base font-bold text-slate-900 dark:text-white">
                Connect WhatsApp Business
              </DialogTitle>
              <DialogDescription className="text-xs text-slate-500 dark:text-slate-400">
                Turn WhatsApp messages into conversations handled 24/7 by your AI Agent
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <div className="space-y-4 pt-3">
          {statusLoading ? (
            <div className="flex items-center justify-center gap-2 py-6 text-xs text-slate-500">
              <Loader2 className="size-4 animate-spin text-emerald-600" />
              Checking WhatsApp status…
            </div>
          ) : waState.connected || waState.pending ? (
            <div className="space-y-3">
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-slate-700 dark:text-slate-200">
                    {waState.connected ? 'Connected Business Number' : 'Pending Business Number'}
                  </span>
                  <Badge
                    className={
                      waState.connected
                        ? 'bg-emerald-100 text-emerald-700 border-emerald-200 text-[10px]'
                        : 'bg-amber-100 text-amber-800 border-amber-200 text-[10px]'
                    }
                  >
                    {waState.connected ? 'Live' : 'Pending'}
                  </Badge>
                </div>
                <div className="rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 px-3 py-2.5">
                  <p className="text-sm font-bold text-slate-900 dark:text-white">
                    {waState.displayPhoneNumber || 'Connected WhatsApp Number'}
                  </p>
                  {waState.verifiedName ? (
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">{waState.verifiedName}</p>
                  ) : null}
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {waState.connected
                    ? `${agent.name} replies automatically on this number.`
                    : 'This setup is incomplete. Disconnect to connect a different number.'}
                </p>
              </div>
              <Button
                type="button"
                variant="outline"
                disabled={disconnecting}
                onClick={handleDisconnect}
                className="w-full h-9 text-xs font-semibold border-rose-200 text-rose-600 hover:bg-rose-50 hover:text-rose-700 gap-1.5"
              >
                {disconnecting ? <Loader2 className="size-3.5 animate-spin" /> : <Unlink className="size-3.5" />}
                {disconnecting ? 'Disconnecting…' : 'Disconnect Business Number'}
              </Button>
            </div>
          ) : (
            <>
              <div className="flex items-center gap-2 bg-slate-100 dark:bg-slate-800 p-1 rounded-lg text-xs font-semibold">
                <button
                  type="button"
                  onClick={() => setMode('embedded')}
                  className={cn(
                    'flex-1 py-1 rounded-md transition-all text-center',
                    mode === 'embedded' ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-2xs' : 'text-slate-500'
                  )}
                >
                  1-Click Meta Login
                </button>
                <button
                  type="button"
                  onClick={() => setMode('manual')}
                  className={cn(
                    'flex-1 py-1 rounded-md transition-all text-center',
                    mode === 'manual' ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-2xs' : 'text-slate-500'
                  )}
                >
                  Manual API Tokens
                </button>
              </div>

              {mode === 'embedded' ? (
                <div className="space-y-3 pt-1">
                  <p className="text-xs text-slate-600 dark:text-slate-300">
                    Connect your WhatsApp Business number via Meta so {agent.name} can reply automatically 24/7.
                  </p>
                  {connectError ? (
                    <div className="rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-[11px] text-amber-900 space-y-1">
                      <p className="font-semibold">{connectError}</p>
                      {/(3441067|3441072|portfolio|business app)/i.test(connectError) ? (
                        <p className="text-amber-800">
                          Disconnect the number from any previous provider first, pick Meta&apos;s free Virtual Number, or click Link Existing Meta WABA below.
                        </p>
                      ) : null}
                    </div>
                  ) : null}
                  <div className="space-y-2">
                    <WhatsAppEmbeddedSignupButton
                      label="Connect with Meta"
                      mode="cloud_api"
                      className="w-full h-10 text-xs font-bold bg-emerald-600 hover:bg-emerald-500 text-white shadow-md gap-2"
                      onSuccess={() => {
                        setConnectError(null);
                        void loadWaStatus();
                        onConnected?.();
                        onOpenChange(false);
                      }}
                      onError={(msg) => setConnectError(msg)}
                    />
                    <WhatsAppEmbeddedSignupButton
                      label="Link Existing Meta WABA (1-Tap)"
                      mode="cloud_api"
                      preferRedirectFlow={true}
                      redirectFlowVariant="oauth"
                      oauthNextPath="/app?product=bgos&view=settings&tab=integrations"
                      className="w-full h-9 text-xs font-semibold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 hover:bg-slate-50"
                      onSuccess={() => {
                        setConnectError(null);
                        void loadWaStatus();
                        onConnected?.();
                        onOpenChange(false);
                      }}
                      onError={(msg) => setConnectError(msg)}
                    />
                  </div>
                </div>
          ) : (
            <div className="space-y-3 pt-1">
              <div className="space-y-1">
                <Label className="text-xs text-slate-700 dark:text-slate-300">
                  WhatsApp Business Phone Number (E.164)
                </Label>
                <Input
                  placeholder="+14155551234"
                  value={phoneNumber}
                  onChange={(e) => setPhoneNumber(e.target.value)}
                  className="text-xs h-8 bg-slate-50 dark:bg-slate-950 font-mono"
                />
              </div>

              <div className="space-y-1">
                <Label className="text-xs text-slate-700 dark:text-slate-300">
                  Phone Number ID (From Meta Developer Dashboard)
                </Label>
                <Input
                  placeholder="1092837465"
                  value={phoneNumberId}
                  onChange={(e) => setPhoneNumberId(e.target.value)}
                  className="text-xs h-8 bg-slate-50 dark:bg-slate-950 font-mono"
                />
              </div>

              <div className="space-y-1">
                <Label className="text-xs text-slate-700 dark:text-slate-300">
                  System User Access Token
                </Label>
                <Input
                  type="password"
                  placeholder="EAAG..."
                  value={accessToken}
                  onChange={(e) => setAccessToken(e.target.value)}
                  className="text-xs h-8 bg-slate-50 dark:bg-slate-950 font-mono"
                />
                <p className="text-[10px] text-slate-400">
                  Generate this in Meta Business Manager → System Users →
                  Create Token (scope: whatsapp_business_messaging).
                </p>
              </div>

              <div className="space-y-1">
                <Label className="text-xs font-slate-700 dark:text-slate-300">
                  WhatsApp Business Account ID (WABA ID)
                </Label>
                <Input
                  placeholder="123456789012345"
                  value={wabaId}
                  onChange={(e) => setWabaId(e.target.value)}
                  className="text-xs h-8 bg-slate-50 dark:bg-slate-950 font-mono"
                />
              </div>

              <Button
                type="button"
                disabled={connecting}
                onClick={handleManualSave}
                className="w-full h-9 text-xs font-bold bg-emerald-600 hover:bg-emerald-500 text-white mt-2"
              >
                {connecting ? <><Loader2 className="size-3.5 mr-1 animate-spin" /> Saving…</> : 'Save & Connect WhatsApp'}
              </Button>
            </div>
              )}
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
