'use client';

import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  ExternalLink,
  Loader2,
  Lock,
  MessageCircle,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Unlink,
  ArrowLeft,
} from 'lucide-react';
import {
  WA_HANDOFF_TOKEN_STORAGE_KEY,
  WA_OAUTH_PENDING_STORAGE_KEY,
  WhatsAppEmbeddedSignupButton,
  type WhatsAppSignupSuccessMeta,
} from '@/components/whatsapp/whatsapp-embedded-signup-button';
import { authHeaders } from '@/lib/client-auth';
import {
  decodeWhatsappOAuthState,
  resolveWhatsappRedirectUri,
} from '@/lib/whatsapp/activation';
import { loadFBSDK } from '@/lib/meta/fb-sdk';

const WA_FLOW_CONTEXT_STORAGE_KEY = 'bgos_wa_flow_ctx';

type HandoffExchangeResult = {
  ok: boolean;
  status?: number;
  token?: string | null;
  user?: {
    id?: string;
    tenantId?: string;
    role?: string;
  } | null;
};

type StoredFlowContext = {
  isMobileClient?: boolean;
  returnUrl?: string;
  nextPath?: string;
};

// Deduplicate ticket-to-session exchange & redirect OAuth code submission across React StrictMode remounts
const handoffExchangePromises = new Map<string, Promise<HandoffExchangeResult>>();
const processedRedirectCodes = new Map<string, Promise<void>>();

function readStoredJson<T>(key: string): T | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = sessionStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function writeStoredJson(key: string, value: unknown): void {
  if (typeof window === 'undefined') return;
  try {
    sessionStorage.setItem(key, JSON.stringify(value));
  } catch {}
}

function readStoredString(key: string): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return sessionStorage.getItem(key);
  } catch {
    return null;
  }
}

function removeStoredKey(key: string): void {
  if (typeof window === 'undefined') return;
  try {
    sessionStorage.removeItem(key);
  } catch {}
}

function exchangeMobileHandoffTicket(ticket: string): Promise<HandoffExchangeResult> {
  const existing = handoffExchangePromises.get(ticket);
  if (existing) return existing;

  const promise = fetch('/api/bgos/mobile-auth/handoff', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    body: JSON.stringify({ ticket }),
  })
    .then(async (res) => {
      const data = await res.json().catch(() => null);
      return {
        ok: res.ok,
        status: res.status,
        token: typeof data?.token === 'string' && data.token ? data.token : null,
        user: data?.user && typeof data.user === 'object' ? data.user : null,
      };
    })
    .catch(() => ({ ok: false }));

  handoffExchangePromises.set(ticket, promise);
  return promise;
}

type AuthGateState = 'checking' | 'authenticated' | 'unauthenticated' | 'customer_forbidden';

function WhatsAppConnectContent() {
  const searchParams = useSearchParams();
  const ticket = searchParams.get('ticket') || '';
  const oauthCode = searchParams.get('code') || '';
  const oauthState = searchParams.get('state') || '';
  const oauthError = searchParams.get('error') || '';
  const oauthErrorDesc = searchParams.get('error_description') || '';
  const oauthRedirectUriParam = searchParams.get('redirectUri') || '';

  const storedFlowCtx = useMemo(() => readStoredJson<StoredFlowContext>(WA_FLOW_CONTEXT_STORAGE_KEY), []);
  const decodedOAuthState = useMemo(
    () => (oauthState ? decodeWhatsappOAuthState(oauthState) : null),
    [oauthState],
  );
  const effectiveTicket = ticket || decodedOAuthState?.handoffTicket || '';
  const clientParam = searchParams.get('client') || '';
  const rawReturnUrl = searchParams.get('returnUrl') || '';
  const isMobileClient = Boolean(
    clientParam === 'mobile' ||
      rawReturnUrl.startsWith('bgos://') ||
      ((oauthCode || oauthError) &&
        (storedFlowCtx?.isMobileClient || decodedOAuthState?.mobile)),
  );
  const returnUrl =
    rawReturnUrl ||
    ((oauthCode || oauthError)
      ? storedFlowCtx?.returnUrl || decodedOAuthState?.returnUrl
      : '') ||
    (isMobileClient ? 'bgos://gbp-callback' : '');
  const nextPath =
    searchParams.get('next') ||
    ((oauthCode || oauthError)
      ? storedFlowCtx?.nextPath || decodedOAuthState?.nextPath
      : '') ||
    '/integrations';
  const preferRedirectFlow =
    searchParams.get('sdk') !== '1' &&
    (searchParams.get('redirect') === '1' || isMobileClient);
  const preferredPhone = searchParams.get('phone') || '';
  const redirectFlowVariant: 'oauth' | 'embedded' =
    searchParams.get('flow') === 'oauth' ? 'oauth' : 'embedded';

  const handoffTokenRef = useRef<string | null>(null);
  const authenticatedRef = useRef<boolean>(false);
  const [handoffToken, setHandoffToken] = useState<string | null>(null);
  const [authState, setAuthState] = useState<AuthGateState>('checking');
  const [ticketExpired, setTicketExpired] = useState(false);
  const [mode, setMode] = useState<'coexistence' | 'cloud_api'>('cloud_api');
  const [showPersonalGuide, setShowPersonalGuide] = useState(false);
  const [submittingCode, setSubmittingCode] = useState(false);
  const [connectingInProgress, setConnectingInProgress] = useState(false);
  const [checkingActivation, setCheckingActivation] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);
  const [slowSubmitNotice, setSlowSubmitNotice] = useState(false);
  const [allowReconnectOverride, setAllowReconnectOverride] = useState(false);
  const [useOAuthExistingFlow, setUseOAuthExistingFlow] = useState(false);
  const [useSdkFallback, setUseSdkFallback] = useState(searchParams.get('sdk') === '1');
  const [selectingPhoneId, setSelectingPhoneId] = useState<string | null>(null);
  const [selectionState, setSelectionState] = useState<{
    selectionToken: string;
    mode: 'coexistence' | 'cloud_api';
    availableNumbers: Array<{
      wabaId: string;
      wabaName?: string | null;
      phoneNumberId: string;
      displayPhoneNumber: string;
      verifiedName?: string | null;
      phoneStatus?: string | null;
      activationStatus?: 'active' | 'pending';
    }>;
  } | null>(null);
  const [configMeta, setConfigMeta] = useState<{
    metaAppId?: string | null;
    embeddedConfigId?: string | null;
    isConfigured?: boolean;
    mode?: string;
    activationStatus?: 'active' | 'pending' | 'none';
    displayPhoneNumber?: string | null;
    verifiedName?: string | null;
    coexistenceMode?: boolean;
    needsTokenFinalization?: boolean;
    oauthRedirectUri?: string | null;
    source?: string;
  }>({});
  const [connectedResult, setConnectedResult] = useState<{
    phoneNumberId: string;
    wabaId: string;
    displayPhoneNumber?: string;
    coexistenceMode?: boolean;
  } | null>(null);
  const [pendingResult, setPendingResult] = useState<{
    phoneNumberId?: string;
    wabaId?: string;
    displayPhoneNumber?: string | null;
    verifiedName?: string | null;
    coexistenceMode?: boolean;
  } | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const buildRequestHeaders = useCallback((extra?: Record<string, string>) => {
    const activeToken = handoffTokenRef.current || readStoredString(WA_HANDOFF_TOKEN_STORAGE_KEY);
    return authHeaders({
      ...(activeToken ? { Authorization: `Bearer ${activeToken}` } : {}),
      ...extra,
    });
  }, []);

  const buildDeepLink = useCallback(
    (statusParam: string) => {
      const target = returnUrl || 'bgos://gbp-callback';
      const sep = target.includes('?') ? '&' : '?';
      return `${target}${sep}${statusParam}&next=${encodeURIComponent(nextPath)}`;
    },
    [nextPath, returnUrl],
  );

  // Persist mobile flow context across full-page redirects to facebook.com/dialog/oauth
  useEffect(() => {
    if (isMobileClient || rawReturnUrl || searchParams.get('next')) {
      writeStoredJson(WA_FLOW_CONTEXT_STORAGE_KEY, {
        isMobileClient,
        returnUrl,
        nextPath,
      });
    }
  }, [isMobileClient, nextPath, rawReturnUrl, returnUrl, searchParams]);

  const loginHref = useMemo(() => {
    const cleanParams = new URLSearchParams(searchParams.toString());
    cleanParams.delete('ticket');
    cleanParams.delete('code');
    cleanParams.delete('state');
    cleanParams.delete('error');
    cleanParams.delete('error_description');
    const query = cleanParams.toString();
    const target = query ? `/whatsapp-connect?${query}` : '/whatsapp-connect';
    return `/?auth=login&returnUrl=${encodeURIComponent(target)}`;
  }, [searchParams]);

  const applyConfigPayload = useCallback((json: any) => {
    if (!json) return;
    setConfigMeta(json);
    if (json.mode === 'pending_activation' || json.activationStatus === 'pending') {
      setPendingResult({
        phoneNumberId: json.phoneNumberId || undefined,
        displayPhoneNumber: json.displayPhoneNumber || null,
        verifiedName: json.verifiedName || null,
        coexistenceMode: Boolean(json.coexistenceMode),
      });
    } else if (json.isConfigured && json.source === 'tenant-own') {
      setPendingResult(null);
      setConnectedResult((prev) =>
        prev || {
          phoneNumberId: json.phoneNumberId || '',
          wabaId: '',
          displayPhoneNumber: json.displayPhoneNumber || undefined,
          coexistenceMode: Boolean(json.coexistenceMode),
        },
      );
    }
  }, []);

  const handleDisconnectNumber = useCallback(async () => {
    setDisconnecting(true);
    setErrorMsg(null);
    try {
      await fetch('/api/whatsapp/config?scope=all', {
        method: 'DELETE',
        headers: buildRequestHeaders(),
        credentials: 'include',
      });
      setConnectedResult(null);
      setPendingResult(null);
      setAllowReconnectOverride(true);
    } catch {
      setErrorMsg('Could not disconnect number. Please try again.');
    } finally {
      setDisconnecting(false);
    }
  }, [buildRequestHeaders]);

  const handleResetPending = useCallback(async () => {
    setCheckingActivation(true);
    try {
      await fetch('/api/whatsapp/config?scope=pending', {
        method: 'DELETE',
        headers: buildRequestHeaders(),
        credentials: 'include',
      });
      setPendingResult(null);
      setAllowReconnectOverride(true);
    } finally {
      setCheckingActivation(false);
    }
  }, [buildRequestHeaders]);

  const checkActivationStatus = useCallback(
    async (redirectWhenActivated = false) => {
      setCheckingActivation(true);
      try {
        const res = await fetch('/api/whatsapp/config?refresh=1', {
          headers: buildRequestHeaders(),
          credentials: 'include',
          cache: 'no-store',
        });
        if (!res.ok) return;
        const json = await res.json().catch(() => null);
        applyConfigPayload(json);
        if (
          redirectWhenActivated &&
          json?.isConfigured &&
          json?.source === 'tenant-own' &&
          returnUrl.startsWith('bgos://')
        ) {
          setTimeout(() => {
            window.location.href = buildDeepLink('whatsapp=connected');
          }, 700);
        }
      } finally {
        setCheckingActivation(false);
      }
    },
    [applyConfigPayload, buildDeepLink, buildRequestHeaders, returnUrl],
  );

  const applySubmissionOutcome = useCallback(
    (
      phoneNumberId: string,
      wabaId: string,
      meta?: WhatsAppSignupSuccessMeta,
    ) => {
      setErrorMsg(null);
      removeStoredKey(WA_OAUTH_PENDING_STORAGE_KEY);
      removeStoredKey(WA_HANDOFF_TOKEN_STORAGE_KEY);

      if (meta?.pendingActivation || meta?.activationStatus === 'pending') {
        setPendingResult({
          phoneNumberId: phoneNumberId || undefined,
          wabaId: wabaId || undefined,
          displayPhoneNumber: meta.displayPhoneNumber || null,
          verifiedName: meta.verifiedName ?? null,
          coexistenceMode: Boolean(meta.coexistenceMode),
        });
        if (returnUrl.startsWith('bgos://')) {
          setTimeout(() => {
            window.location.href = buildDeepLink('whatsapp=pending');
          }, 1100);
        }
        return;
      }

      setConnectedResult({
        phoneNumberId,
        wabaId,
        displayPhoneNumber: meta?.displayPhoneNumber,
        coexistenceMode: meta?.coexistenceMode,
      });
      if (returnUrl.startsWith('bgos://')) {
        setTimeout(() => {
          window.location.href = buildDeepLink('whatsapp=connected');
        }, 700);
      }
    },
    [buildDeepLink, returnUrl],
  );

  useEffect(() => {
    let cancelled = false;

    async function verifySessionAndLoadConfig() {
      // Prevent URL ticket cleanup (`replaceState`) from re-running auth or flashing Sign In Required
      // once the mobile handoff session is already authenticated.
      if (authenticatedRef.current && !oauthCode && !oauthError) {
        return;
      }
      setAuthState((prev) => (prev === 'authenticated' || authenticatedRef.current ? 'authenticated' : 'checking'));
      setTicketExpired(false);

      if (!preferRedirectFlow && typeof window !== 'undefined') {
        void loadFBSDK().catch(() => {});
      }

      const storedHandoff = readStoredString(WA_HANDOFF_TOKEN_STORAGE_KEY);
      if (storedHandoff && !handoffTokenRef.current) {
        handoffTokenRef.current = storedHandoff;
        setHandoffToken(storedHandoff);
      }

      const prefetchedCfgPromise =
        !oauthCode && !oauthError
          ? fetch(
              `/api/whatsapp/config?lite=1${effectiveTicket ? `&ticket=${encodeURIComponent(effectiveTicket)}` : ''}`,
              {
                headers: buildRequestHeaders(),
                credentials: 'include',
                cache: 'no-store',
              },
            ).catch(() => null)
          : null;

      let authenticatedUser: { id?: string; tenantId?: string; role?: string } | null = null;

      if (effectiveTicket) {
        const exchange = await exchangeMobileHandoffTicket(effectiveTicket);
        if (cancelled) return;
        if (exchange.status === 403) {
          setAuthState('customer_forbidden');
          return;
        }
        if (!exchange.ok) {
          if (!oauthCode) {
            setTicketExpired(true);
          }
        } else {
          if (exchange.user?.id && exchange.user?.tenantId) {
            authenticatedUser = exchange.user;
          }
          if (exchange.token) {
            handoffTokenRef.current = exchange.token;
            setHandoffToken(exchange.token);
            try {
              sessionStorage.setItem(WA_HANDOFF_TOKEN_STORAGE_KEY, exchange.token);
            } catch {}
          }
        }
      }

      const reqHeaders = buildRequestHeaders();

      try {
        if (!authenticatedUser) {
          const meRes = await fetch('/api/auth/me', {
            headers: reqHeaders,
            credentials: 'include',
            cache: 'no-store',
          });
          const meJson = meRes.ok ? await meRes.json().catch(() => null) : null;
          if (cancelled) return;
          authenticatedUser = meJson?.user || null;
        }

        if (!authenticatedUser?.id || !authenticatedUser?.tenantId) {
          if (!authenticatedRef.current && !handoffTokenRef.current) {
            setAuthState('unauthenticated');
          }
          return;
        }
        if (authenticatedUser.role === 'customer') {
          setAuthState('customer_forbidden');
          return;
        }

        authenticatedRef.current = true;
        setAuthState('authenticated');

        if (ticket && typeof window !== 'undefined') {
          const cleanUrl = new URL(window.location.href);
          if (cleanUrl.searchParams.has('ticket')) {
            cleanUrl.searchParams.delete('ticket');
            window.history.replaceState(null, '', cleanUrl.pathname + cleanUrl.search);
          }
        }

        if (oauthError) {
          setErrorMsg(oauthErrorDesc || 'WhatsApp authorization was cancelled or declined in Meta.');
          removeStoredKey(WA_OAUTH_PENDING_STORAGE_KEY);
          if (typeof window !== 'undefined') {
            const cleanUrl = new URL(window.location.href);
            cleanUrl.searchParams.delete('error');
            cleanUrl.searchParams.delete('error_description');
            window.history.replaceState(null, '', cleanUrl.pathname + cleanUrl.search);
          }
        }

        if (oauthCode && !oauthError) {
          setSubmittingCode(true);
          let codeJob = processedRedirectCodes.get(oauthCode);
          if (!codeJob) {
            codeJob = (async () => {
              const pendingMeta = readStoredJson<{
                state?: string;
                mode?: 'coexistence' | 'cloud_api';
                redirectUri?: string;
              }>(WA_OAUTH_PENDING_STORAGE_KEY);

              if (typeof window !== 'undefined') {
                const cleanUrl = new URL(window.location.href);
                cleanUrl.searchParams.delete('code');
                cleanUrl.searchParams.delete('state');
                cleanUrl.searchParams.delete('redirectUri');
                window.history.replaceState(null, '', cleanUrl.pathname + cleanUrl.search);
              }

              if (pendingMeta?.state && oauthState && pendingMeta.state !== oauthState) {
                throw new Error('Security check failed while returning from Meta. Please tap Connect again.');
              }

              const chosenMode =
                pendingMeta?.mode || decodedOAuthState?.mode || 'cloud_api';
              const fallbackRedirectUri = resolveWhatsappRedirectUri(
                typeof window !== 'undefined' ? window.location.origin : null,
              );

              const signupRes = await fetch('/api/whatsapp/embedded-signup', {
                method: 'POST',
                headers: buildRequestHeaders({ 'Content-Type': 'application/json' }),
                credentials: 'include',
                body: JSON.stringify({
                  code: oauthCode,
                  state: oauthState || undefined,
                  redirectUri: oauthRedirectUriParam || pendingMeta?.redirectUri || fallbackRedirectUri,
                  preferredPhone: preferredPhone || undefined,
                  isCoexistence: chosenMode === 'coexistence',
                  featureType:
                    chosenMode === 'coexistence'
                      ? 'whatsapp_business_app_onboarding'
                      : undefined,
                  ticket: effectiveTicket || undefined,
                }),
              });
              const data = await signupRes.json().catch(() => ({}));
              if (!signupRes.ok || !data?.success) {
                throw new Error(data?.error || 'Failed to finalize WhatsApp connection.');
              }

              if (
                data.requiresSelection &&
                data.selectionToken &&
                Array.isArray(data.availableNumbers)
              ) {
                removeStoredKey(WA_OAUTH_PENDING_STORAGE_KEY);
                setSelectionState({
                  selectionToken: data.selectionToken,
                  mode: chosenMode,
                  availableNumbers: data.availableNumbers,
                });
                return;
              }

              applySubmissionOutcome(data.phoneNumberId || '', data.wabaId || '', {
                displayPhoneNumber: data.displayPhoneNumber,
                verifiedName: data.verifiedName,
                coexistenceMode: Boolean(data.coexistenceMode),
                pendingActivation: Boolean(data.pendingActivation),
                activationStatus: data.activationStatus,
              });
            })();
            processedRedirectCodes.set(oauthCode, codeJob);
          }

          try {
            await codeJob;
          } catch (err) {
            if (!cancelled) {
              setErrorMsg(err instanceof Error ? err.message : 'Failed to connect WhatsApp.');
            }
          } finally {
            if (!cancelled) setSubmittingCode(false);
          }
          return;
        }

        const cfgRes = prefetchedCfgPromise
          ? await prefetchedCfgPromise
          : await fetch('/api/whatsapp/config?lite=1', {
              headers: reqHeaders,
              credentials: 'include',
              cache: 'no-store',
            }).catch(() => null);
        if (!cancelled && cfgRes?.ok) {
          const json = await cfgRes.json().catch(() => null);
          applyConfigPayload(json);
        } else if (!cancelled && prefetchedCfgPromise && (!cfgRes || !cfgRes.ok)) {
          const retryCfgRes = await fetch('/api/whatsapp/config?lite=1', {
            headers: reqHeaders,
            credentials: 'include',
            cache: 'no-store',
          }).catch(() => null);
          if (!cancelled && retryCfgRes?.ok) {
            const json = await retryCfgRes.json().catch(() => null);
            applyConfigPayload(json);
          }
        }
      } catch {
        if (!cancelled && !authenticatedRef.current && !handoffTokenRef.current) {
          setAuthState('unauthenticated');
        }
      }
    }

    void verifySessionAndLoadConfig();
    return () => {
      cancelled = true;
    };
  }, [
    applyConfigPayload,
    applySubmissionOutcome,
    buildRequestHeaders,
    decodedOAuthState?.mode,
    effectiveTicket,
    oauthCode,
    oauthError,
    oauthErrorDesc,
    oauthRedirectUriParam,
    oauthState,
    preferRedirectFlow,
    preferredPhone,
    ticket,
  ]);

  useEffect(() => {
    if (!submittingCode && !connectingInProgress) {
      setSlowSubmitNotice(false);
      return;
    }
    const timer = setTimeout(() => setSlowSubmitNotice(true), 8000);
    return () => clearTimeout(timer);
  }, [connectingInProgress, submittingCode]);

  // Auto-poll Meta activation while waiting screen is open (only when Meta credentials/IDs exist)
  useEffect(() => {
    if (
      authState !== 'authenticated' ||
      !pendingResult ||
      connectedResult ||
      allowReconnectOverride ||
      configMeta?.needsTokenFinalization
    ) {
      return;
    }
    const timer = setInterval(() => {
      void checkActivationStatus(true);
    }, 6000);
    return () => clearInterval(timer);
  }, [
    allowReconnectOverride,
    authState,
    checkActivationStatus,
    configMeta?.needsTokenFinalization,
    connectedResult,
    pendingResult,
  ]);

  const safeWebNextPath = nextPath.startsWith('/') ? nextPath : '/integrations';

  const handleSelectAuthorizedNumber = useCallback(
    async (candidate: { wabaId: string; phoneNumberId: string }) => {
      if (!selectionState) return;
      setSelectingPhoneId(candidate.phoneNumberId);
      setErrorMsg(null);
      try {
        const res = await fetch('/api/whatsapp/embedded-signup', {
          method: 'POST',
          headers: buildRequestHeaders({ 'Content-Type': 'application/json' }),
          credentials: 'include',
          body: JSON.stringify({
            phase: 'select_number',
            selectionToken: selectionState.selectionToken,
            wabaId: candidate.wabaId,
            phoneNumberId: candidate.phoneNumberId,
            isCoexistence: selectionState.mode === 'coexistence',
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data?.success) {
          throw new Error(data?.error || 'Could not activate selected WhatsApp number.');
        }
        setSelectionState(null);
        applySubmissionOutcome(data.phoneNumberId || '', data.wabaId || '', {
          displayPhoneNumber: data.displayPhoneNumber,
          verifiedName: data.verifiedName,
          coexistenceMode: Boolean(data.coexistenceMode),
          pendingActivation: Boolean(data.pendingActivation),
          activationStatus: data.activationStatus,
        });
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Failed to activate selected number.');
      } finally {
        setSelectingPhoneId(null);
      }
    },
    [applySubmissionOutcome, buildRequestHeaders, selectionState],
  );

  const handleSuccess = useCallback(
    (
      phoneNumberId: string,
      wabaId: string,
      meta?: WhatsAppSignupSuccessMeta,
    ) => {
      applySubmissionOutcome(phoneNumberId, wabaId, meta);
    },
    [applySubmissionOutcome],
  );

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-white rounded-2xl shadow-lg border border-slate-200 p-6 space-y-5">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center">
            <MessageCircle className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-lg font-bold text-slate-900">Connect WhatsApp Business</h1>
            <p className="text-xs text-slate-500">
              Link your WhatsApp Business number with BGOS
            </p>
          </div>
        </div>

        {authState === 'checking' || submittingCode || (preferRedirectFlow && connectingInProgress) ? (
          <div className="py-10 flex flex-col items-center justify-center gap-3 text-center">
            <Loader2 className="w-6 h-6 animate-spin text-emerald-600" />
            <p className="text-sm font-semibold text-slate-800">
              {submittingCode
                ? 'Connecting WhatsApp…'
                : connectingInProgress
                  ? 'Opening Meta Authorization…'
                  : 'Verifying your session…'}
            </p>
            {slowSubmitNotice ? (
              <div className="pt-2 flex flex-col items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setSubmittingCode(false);
                    setConnectingInProgress(false);
                    setAllowReconnectOverride(true);
                  }}
                  className="text-xs font-semibold text-slate-600 underline hover:text-slate-900"
                >
                  Cancel &amp; Retry
                </button>
                <button
                  type="button"
                  onClick={() => void handleDisconnectNumber()}
                  className="text-xs font-semibold text-rose-600 underline hover:text-rose-700"
                >
                  Disconnect Saved Number
                </button>
              </div>
            ) : null}
          </div>
        ) : authState !== 'authenticated' ? (
          <div className="rounded-xl bg-amber-50 border border-amber-200 p-4 space-y-3">
            <div className="flex items-center gap-2 text-amber-900 font-semibold text-sm">
              <Lock className="w-4 h-4 shrink-0" />
              {authState === 'customer_forbidden'
                ? 'Business Account Required'
                : 'Sign In Required to Connect WhatsApp'}
            </div>
            <p className="text-xs text-amber-800 leading-relaxed">
              {authState === 'customer_forbidden'
                ? 'You are currently signed in to a customer portal session. Please sign in with your BGOS business owner or admin account to connect WhatsApp.'
                : ticketExpired
                  ? 'Your mobile connection link expired (valid for 60 seconds). Sign in below or return to the BGOS app and tap Connect WhatsApp again.'
                  : 'Please sign in to your BGOS / FieserOS business account before linking your WhatsApp number with Meta.'}
            </p>
            <div className="space-y-2 pt-1">
              <a
                href={loginHref}
                className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-sm py-2.5 px-4 transition"
              >
                Sign In to BGOS &amp; Continue
              </a>
              {isMobileClient ? (
                <a
                  href={buildDeepLink('whatsapp=auth_required')}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-white border border-slate-200 text-slate-700 font-semibold text-sm py-2 px-4 hover:bg-slate-50 transition"
                >
                  <ArrowLeft className="w-4 h-4" />
                  Return to BGOS App
                </a>
              ) : null}
            </div>
          </div>
        ) : selectionState ? (
          <div className="space-y-4">
            <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-4 space-y-2">
              <div className="flex items-center gap-2 text-emerald-900 font-semibold text-sm">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                Select Your WhatsApp Business Number
              </div>
              <p className="text-xs text-emerald-800 leading-relaxed">
                Meta authorized multiple WhatsApp numbers. Tap the number you want BGOS to activate for 24/7 AI replies and reminders:
              </p>
            </div>

            {errorMsg ? (
              <div className="rounded-lg bg-red-50 border border-red-200 p-3 text-xs text-red-700">
                {errorMsg}
              </div>
            ) : null}

            <div className="space-y-2.5">
              {selectionState.availableNumbers.map((item) => {
                const isBusy = selectingPhoneId === item.phoneNumberId;
                return (
                  <button
                    key={item.phoneNumberId}
                    type="button"
                    disabled={Boolean(selectingPhoneId)}
                    onClick={() => void handleSelectAuthorizedNumber(item)}
                    className="w-full text-left rounded-xl border border-slate-200 hover:border-emerald-500 hover:bg-emerald-50/40 p-3.5 transition flex items-center justify-between gap-3 disabled:opacity-60"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-slate-900 truncate">
                        {item.displayPhoneNumber || item.phoneNumberId}
                      </p>
                      <p className="text-xs text-slate-600 truncate">
                        {[item.verifiedName, item.wabaName].filter(Boolean).join(' · ') || 'WhatsApp Business Account'}
                      </p>
                    </div>
                    <span className="shrink-0 inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 text-white text-xs font-semibold px-3 py-1.5">
                      {isBusy ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin" /> Connecting…
                        </>
                      ) : (
                        'Connect'
                      )}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        ) : pendingResult && !connectedResult && !allowReconnectOverride ? (
          <div className="space-y-3">
            <div className="rounded-xl bg-amber-50 border border-amber-200 p-4 space-y-3">
              <div className="flex items-center gap-2 text-amber-900 font-semibold text-sm">
                <Clock className="w-5 h-5 shrink-0" />
                {configMeta?.needsTokenFinalization
                  ? 'Finish WhatsApp Connection'
                  : 'WhatsApp Number Pending in Meta'}
              </div>
              <p className="text-xs text-amber-800 leading-relaxed">
                {configMeta?.needsTokenFinalization ? (
                  'Meta setup closed before finishing verification. Tap Finish Meta Connection below, use Meta’s free Virtual Number, or disconnect to pick another number.'
                ) : (
                  <>
                    {pendingResult.displayPhoneNumber
                      ? `Number ${pendingResult.displayPhoneNumber} is awaiting Meta webhook verification. `
                      : 'Your WhatsApp Business number is awaiting Meta verification. '}
                    Tap <strong>Sync Status</strong> below or disconnect to switch numbers.
                  </>
                )}
              </p>
              {configMeta?.needsTokenFinalization ? (
                <button
                  type="button"
                  onClick={() => setAllowReconnectOverride(true)}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-sm py-2.5 px-4 transition"
                >
                  Finish Meta Connection
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void checkActivationStatus(true)}
                  disabled={checkingActivation}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white font-semibold text-sm py-2.5 px-4 transition"
                >
                  {checkingActivation ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" /> Checking Status…
                    </>
                  ) : (
                    <>
                      <RefreshCw className="w-4 h-4" /> Sync Status Now
                    </>
                  )}
                </button>
              )}
              <button
                type="button"
                disabled={disconnecting || checkingActivation}
                onClick={() => void handleDisconnectNumber()}
                className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-white border border-rose-200 text-rose-600 font-semibold text-sm py-2 px-4 hover:bg-rose-50 transition disabled:opacity-50"
              >
                <Unlink className="w-4 h-4" />
                {disconnecting ? 'Disconnecting…' : 'Disconnect & Connect Different Number'}
              </button>
              <a
                href={isMobileClient ? buildDeepLink('whatsapp=pending') : safeWebNextPath}
                className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-white border border-slate-200 text-slate-700 font-semibold text-sm py-2 px-4 hover:bg-slate-50 transition"
              >
                <ArrowLeft className="w-4 h-4" />
                {isMobileClient ? 'Return to BGOS App' : 'Back to BGOS Dashboard'}
              </a>
            </div>
          </div>
        ) : connectedResult ? (
          <div className="space-y-3">
            <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-emerald-800 font-semibold text-sm">
                  <CheckCircle2 className="w-5 h-5" />
                  Connected Business Number
                </div>
                <span className="inline-flex items-center rounded-full bg-emerald-600 px-2.5 py-0.5 text-[10px] font-bold text-white uppercase">
                  Live
                </span>
              </div>
              <div className="rounded-lg bg-white border border-emerald-200/80 px-3.5 py-2.5">
                <p className="text-sm font-bold text-slate-900">
                  {connectedResult.displayPhoneNumber || configMeta.displayPhoneNumber || 'Connected WhatsApp Number'}
                </p>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  {connectedResult.coexistenceMode
                    ? 'App Coexistence · Mobile WhatsApp & BGOS AI both active'
                    : 'Cloud API · 24/7 AI Replies, Share Link & Embed ready'}
                </p>
              </div>
              <a
                href={isMobileClient ? buildDeepLink('whatsapp=connected') : safeWebNextPath}
                className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-sm py-2.5 px-4 transition"
              >
                <ArrowLeft className="w-4 h-4" />
                {isMobileClient ? 'Open WhatsApp Agent' : 'Continue to BGOS'}
              </a>
              <button
                type="button"
                disabled={disconnecting}
                onClick={() => void handleDisconnectNumber()}
                className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-white border border-rose-200 text-rose-600 hover:bg-rose-50 font-semibold text-sm py-2 px-4 transition disabled:opacity-50"
              >
                <Unlink className="w-4 h-4" />
                {disconnecting ? 'Disconnecting…' : 'Disconnect Business Number'}
              </button>
            </div>
          </div>
        ) : (
          <>
            <div className="space-y-2">
              <p className="text-xs font-semibold text-slate-700 uppercase tracking-wide">
                Choose Setup Mode
              </p>

              <button
                type="button"
                onClick={() => setMode('cloud_api')}
                className={`w-full text-left rounded-xl border p-3.5 transition ${
                  mode === 'cloud_api'
                    ? 'border-emerald-600 bg-emerald-50/70'
                    : 'border-slate-200 bg-white'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-sm font-bold text-slate-900 flex items-center gap-2">
                    <ShieldCheck className="w-4 h-4 text-emerald-700" />
                    Quick Connect (Cloud API · Recommended)
                  </span>
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800">
                    Instant AI Agent
                  </span>
                </div>
                <p className="text-xs text-slate-600 mt-1">
                  Create or link a WhatsApp Business Account in 60 seconds and activate your AI Chatbot immediately (250–1,000 free monthly chats without waiting).
                </p>
              </button>

              <div
                className={`w-full text-left rounded-xl border p-3.5 transition ${
                  mode === 'coexistence'
                    ? 'border-emerald-600 bg-emerald-50/70'
                    : 'border-slate-200 bg-white'
                }`}
              >
                <button
                  type="button"
                  onClick={() => setMode('coexistence')}
                  className="w-full text-left"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-bold text-slate-900 flex items-center gap-2">
                      <Smartphone className="w-4 h-4 text-slate-700" />
                      Keep My WhatsApp Business App
                    </span>
                    <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-slate-100 text-slate-700">
                      QR Coexistence
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 mt-1">
                    Link an existing number running on the mobile <strong>WhatsApp Business</strong> app via QR / OTP so phone chats and BGOS AI run together.
                  </p>
                </button>

                <div className="mt-2.5 pt-2 border-t border-emerald-200/70">
                  <button
                    type="button"
                    onClick={() => setShowPersonalGuide((v) => !v)}
                    className="w-full flex items-center justify-between text-[11.5px] font-semibold text-emerald-800 hover:text-emerald-900"
                  >
                    <span>Using Personal WhatsApp? Keep your same number (no new SIM)</span>
                    {showPersonalGuide ? (
                      <ChevronUp className="w-4 h-4 shrink-0" />
                    ) : (
                      <ChevronDown className="w-4 h-4 shrink-0" />
                    )}
                  </button>

                  {showPersonalGuide ? (
                    <div className="mt-2 rounded-lg bg-white border border-emerald-200/80 p-2.5 text-[11.5px] text-slate-700 space-y-1.5">
                      <p className="text-slate-600">
                        Meta only supports linking the free <strong>WhatsApp Business app</strong> (not regular Personal WhatsApp Messenger). Switch your existing number cleanly in 2 minutes without losing chats:
                      </p>
                      <p>
                        <strong>1. Back up chats:</strong> Open Personal WhatsApp → <em>Settings → Chats → Chat backup</em>.
                      </p>
                      <p>
                        <strong>2. Install free WhatsApp Business app:</strong> Verify your <strong>same mobile number</strong> &amp; tap Restore when prompted.
                      </p>
                      <p>
                        <strong>3. Link below:</strong> Tap <em>Continue with Facebook &amp; WhatsApp</em> and scan the QR / enter OTP.
                      </p>
                      <div className="flex flex-wrap gap-2 pt-1">
                        <a
                          href="https://apps.apple.com/app/whatsapp-business/id1386412985"
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700 underline"
                        >
                          iPhone App Store <ExternalLink className="w-3 h-3" />
                        </a>
                        <a
                          href="https://play.google.com/store/apps/details?id=com.whatsapp.w4b"
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700 underline"
                        >
                          Android Play Store <ExternalLink className="w-3 h-3" />
                        </a>
                      </div>
                    </div>
                  ) : null}
                </div>
              </div>
            </div>

            {errorMsg ? (
              <div className="rounded-lg bg-red-50 border border-red-200 p-3 text-xs text-red-700 space-y-1.5">
                <p>{errorMsg}</p>
                {/(3441067|3441072|3441107|portfolio|business app)/i.test(errorMsg) ? (
                  <p className="text-[11px] text-red-800">
                    That number is already linked elsewhere — disconnect it there first, pick Meta&apos;s free Virtual Number, or click Link Existing Meta WABA below.
                  </p>
                ) : null}
              </div>
            ) : null}

            <div className="rounded-xl bg-slate-50 border border-slate-200 px-3.5 py-2.5 text-[11.5px] text-slate-600 leading-relaxed">
              {useOAuthExistingFlow || (preferRedirectFlow && !useSdkFallback && redirectFlowVariant === 'oauth') ? (
                <>
                  <strong className="text-slate-800">Link Existing Meta WABA:</strong> Select your approved WhatsApp Business account in Meta to connect right away.
                </>
              ) : (
                <>
                  <strong className="text-slate-800">Quick Setup:</strong> Choose a free Meta Virtual Number or any unlinked Business number inside Meta.
                </>
              )}
            </div>

            <WhatsAppEmbeddedSignupButton
              label={
                connectingInProgress
                  ? 'Waiting for Meta Confirmation…'
                  : useOAuthExistingFlow
                    ? 'Link Existing Meta WABA Number'
                    : 'Continue with Facebook & WhatsApp'
              }
              mode={mode}
              handoffTicket={effectiveTicket}
              authToken={handoffToken || undefined}
              preferRedirectFlow={preferRedirectFlow && !useSdkFallback}
              redirectFlowVariant={useOAuthExistingFlow ? 'oauth' : redirectFlowVariant}
              redirectUri={configMeta.oauthRedirectUri || undefined}
              autoStartRedirect={
                searchParams.get('autoLaunch') === '1' &&
                !searchParams.get('code') &&
                !searchParams.get('error') &&
                !errorMsg &&
                !submittingCode &&
                !connectingInProgress &&
                !allowReconnectOverride &&
                !connectedResult &&
                !pendingResult &&
                !useSdkFallback &&
                Boolean(configMeta.metaAppId)
              }
              isMobileClient={isMobileClient}
              oauthReturnUrl={returnUrl || undefined}
              oauthNextPath={nextPath || undefined}
              onSubmittingChange={setConnectingInProgress}
              disabled={connectingInProgress || submittingCode}
              configId={configMeta.embeddedConfigId || undefined}
              metaAppId={configMeta.metaAppId || undefined}
              onSuccess={handleSuccess}
              onError={(msg) => setErrorMsg(msg)}
              className="w-full bg-emerald-600 hover:bg-emerald-700 text-white font-semibold rounded-xl"
            />

            <div className="flex flex-col items-center gap-1.5 text-center">
              <button
                type="button"
                onClick={() => setUseOAuthExistingFlow((v) => !v)}
                className="text-[11.5px] font-semibold text-emerald-700 underline hover:text-emerald-800"
              >
                {useOAuthExistingFlow
                  ? 'Switch to New / Virtual Number Onboarding'
                  : 'Number already connected in Meta Business Suite? Link Existing WABA'}
              </button>
              {preferRedirectFlow && !useOAuthExistingFlow ? (
                <button
                  type="button"
                  onClick={() => setUseSdkFallback((v) => !v)}
                  className="text-[11px] font-medium text-slate-500 underline hover:text-slate-700"
                >
                  {useSdkFallback
                    ? 'Switch back to direct Meta approval flow'
                    : 'Switch to Meta popup mode'}
                </button>
              ) : null}
            </div>

            <p className="text-[11px] text-slate-500 text-center leading-relaxed">
              No Developer tokens required. Start immediately with unlimited inbound AI chat replies &amp; 250 free-tier conversations; business verification in Meta is only needed later for 1,000+ daily broadcasts.
            </p>
          </>
        )}
      </div>
    </div>
  );
}

export default function WhatsAppConnectPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center bg-slate-50 text-sm text-slate-500">
          Loading WhatsApp Setup…
        </div>
      }
    >
      <WhatsAppConnectContent />
    </Suspense>
  );
}
