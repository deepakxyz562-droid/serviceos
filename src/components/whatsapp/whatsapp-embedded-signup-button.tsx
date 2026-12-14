'use client';

import { useState, useCallback, useRef, useEffect } from 'react';
import { Button } from '@/components/ui/button';
import { Loader2, MessageCircle } from 'lucide-react';
import { toast } from 'sonner';
import { authHeaders } from '@/lib/client-auth';
import {
  buildWhatsappDialogOAuthUrl,
  encodeWhatsappOAuthState,
  resolveWhatsappRedirectUri,
} from '@/lib/whatsapp/activation';
import {
  getLoadedFbSdk,
  invokeFbLogin,
  loadFBSDK,
  type FbLoginResponse,
} from '@/lib/meta/fb-sdk';

export interface WhatsAppSignupSuccessMeta {
  displayPhoneNumber?: string;
  verifiedName?: string | null;
  coexistenceMode?: boolean;
  pendingActivation?: boolean;
  activationStatus?: 'active' | 'pending' | 'none';
}

interface WhatsAppEmbeddedSignupButtonProps {
  /** Called after successful Embedded Signup + backend registration */
  onSuccess?: (phoneNumberId: string, wabaId: string, meta?: WhatsAppSignupSuccessMeta) => void;
  onError?: (message: string) => void;
  /** CSS class override */
  className?: string;
  /** Button label */
  label?: string;
  /** Optional runtime overrides (useful when NEXT_PUBLIC_* isn't baked at build time) */
  configId?: string;
  metaAppId?: string;
  /** Mobile handoff ticket when launched from bgosmobile WebBrowser */
  handoffTicket?: string;
  /** Optional in-memory bearer token from mobile handoff exchange when cookies are restricted */
  authToken?: string;
  /** Prefer full-tab Meta dialog/oauth redirect instead of JS popup (recommended on mobile WebViews) */
  preferRedirectFlow?: boolean;
  /** 'oauth' uses standard WhatsApp permissions without Embedded Signup UI (avoids business.facebook.com redirect); 'embedded' uses config_id */
  redirectFlowVariant?: 'oauth' | 'embedded';
  /** Automatically launch dialog/oauth redirect once Meta config is ready (used by mobile in-app auth sheet) */
  autoStartRedirect?: boolean;
  /** Explicit redirect_uri for dialog/oauth redirect mode */
  redirectUri?: string;
  /** Mobile return metadata encoded into OAuth state for redirect survival */
  isMobileClient?: boolean;
  oauthReturnUrl?: string;
  oauthNextPath?: string;
  /** Notifies parent while signup submission/navigation is in progress so external controls can disable */
  onSubmittingChange?: (submitting: boolean) => void;
  /** Disable triggering signup externally (e.g. while waiting for activation) */
  disabled?: boolean;
  /** 'coexistence' links existing WA Business app without losing chats; 'cloud_api' creates/binds API number */
  mode?: 'coexistence' | 'cloud_api';
}

const DEFAULT_TECH_PROVIDER_CONFIG_ID = '1726144922272991';
export const WA_OAUTH_PENDING_STORAGE_KEY = 'bgos_wa_oauth_pending';
export const WA_HANDOFF_TOKEN_STORAGE_KEY = 'bgos_wa_handoff_token';

/**
 * WhatsApp Embedded Signup Button (Supports Cloud API & WA Business App Coexistence)
 */
export function WhatsAppEmbeddedSignupButton({
  onSuccess,
  onError,
  className,
  label = 'Connect WhatsApp',
  configId: configIdProp,
  metaAppId: metaAppIdProp,
  handoffTicket,
  authToken,
  preferRedirectFlow = false,
  redirectFlowVariant = 'embedded',
  autoStartRedirect = false,
  redirectUri: redirectUriProp,
  isMobileClient = false,
  oauthReturnUrl,
  oauthNextPath,
  onSubmittingChange,
  disabled: disabledProp = false,
  mode = 'cloud_api',
}: WhatsAppEmbeddedSignupButtonProps) {
  const [loading, setLoading] = useState(false);
  const resolvedIdsRef = useRef<{ appId: string; configId: string }>({
    appId:
      metaAppIdProp ||
      process.env.NEXT_PUBLIC_META_APP_ID ||
      process.env.NEXT_PUBLIC_FACEBOOK_APP_ID ||
      '',
    configId:
      configIdProp ||
      process.env.NEXT_PUBLIC_WHATSAPP_EMBEDDED_CONFIG_ID ||
      DEFAULT_TECH_PROVIDER_CONFIG_ID,
  });
  const sessionInfoRef = useRef<{
    wabaId?: string;
    phoneNumberId?: string;
    isCoexistence?: boolean;
  }>({});
  const signupErrorRef = useRef<{
    event?: string;
    message?: string;
    errorId?: string;
    currentStep?: string;
  } | null>(null);
  const checkpointPromiseRef = useRef<Promise<boolean> | null>(null);
  const checkpointSavedRef = useRef<boolean>(false);
  const autoStartedRef = useRef<boolean>(false);

  const buildRequestHeaders = useCallback(
    (extra?: Record<string, string>) =>
      authHeaders({
        ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
        ...extra,
      }),
    [authToken],
  );

  // Preload & initialize Facebook JS SDK on mount so FB.login runs synchronously inside
  // the user's tap gesture (prevents popup blockers in iOS Safari / ASWebAuthenticationSession).
  useEffect(() => {
    async function warmSdk() {
      let appId =
        metaAppIdProp ||
        process.env.NEXT_PUBLIC_META_APP_ID ||
        process.env.NEXT_PUBLIC_FACEBOOK_APP_ID ||
        resolvedIdsRef.current.appId;
      let cfgId =
        configIdProp ||
        process.env.NEXT_PUBLIC_WHATSAPP_EMBEDDED_CONFIG_ID ||
        resolvedIdsRef.current.configId;

      if (!appId || !cfgId) {
        const cfgRes = await fetch('/api/whatsapp/config?lite=1', {
          headers: buildRequestHeaders(),
          credentials: 'include',
        }).catch(() => null);
        if (cfgRes?.ok) {
          const cfgJson = await cfgRes.json().catch(() => ({}));
          if (!appId && cfgJson.metaAppId) appId = cfgJson.metaAppId;
          if (!cfgId && cfgJson.embeddedConfigId) cfgId = cfgJson.embeddedConfigId;
        }
      }
      resolvedIdsRef.current = { appId, configId: cfgId };
      if (appId && typeof window !== 'undefined' && !preferRedirectFlow) {
        await loadFBSDK(appId).catch(() => {});
      }
    }
    void warmSdk();
  }, [metaAppIdProp, configIdProp, buildRequestHeaders, preferRedirectFlow]);

  useEffect(() => {
    const onWindowMessage = (event: MessageEvent) => {
      try {
        const originHost = new URL(event.origin).hostname.toLowerCase();
        if (originHost !== 'facebook.com' && !originHost.endsWith('.facebook.com')) return;
      } catch {
        return;
      }
      try {
        const parsed =
          typeof event.data === 'string' ? JSON.parse(event.data) : event.data;
        if (parsed?.type !== 'WA_EMBEDDED_SIGNUP') return;

        if (
          parsed.event === 'FINISH' ||
          parsed.event === 'FINISH_ONLY_WABA' ||
          parsed.event === 'FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING'
        ) {
          const wabaId = parsed.data?.waba_id;
          const phoneNumberId = parsed.data?.phone_number_id;
          const isCoexistence =
            parsed.event === 'FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING' ||
            mode === 'coexistence';

          sessionInfoRef.current = {
            wabaId,
            phoneNumberId,
            isCoexistence,
          };
          signupErrorRef.current = null;
          // Do not prematurely persist a tokenless pending row while FB.login
          // is still returning its auth code; otherwise cancelled/redirecting
          // popups can trap the tenant in a pending finalization state.
        } else if (parsed.event === 'ERROR' || parsed.event === 'CANCEL') {
          const errMsg =
            typeof parsed.data?.error_message === 'string' ? parsed.data.error_message : undefined;
          const errId =
            typeof parsed.data?.error_id === 'string' || typeof parsed.data?.error_id === 'number'
              ? String(parsed.data.error_id)
              : undefined;
          const step =
            typeof parsed.data?.current_step === 'string' ? parsed.data.current_step : undefined;
          if (errMsg || errId || step) {
            signupErrorRef.current = {
              event: parsed.event,
              message: errMsg,
              errorId: errId,
              currentStep: step,
            };
          }
        }
      } catch {
        // Ignore unrelated postMessage frames
      }
    };

    window.addEventListener('message', onWindowMessage);
    return () => window.removeEventListener('message', onWindowMessage);
  }, [buildRequestHeaders, handoffTicket, mode]);

  const processSignupResponse = useCallback(
    async (response: FbLoginResponse) => {
      try {
        if (checkpointPromiseRef.current) {
          await checkpointPromiseRef.current.catch(() => false);
        }

        if (response.authResponse?.code) {
          const res = await fetch('/api/whatsapp/embedded-signup', {
            method: 'POST',
            headers: buildRequestHeaders({ 'Content-Type': 'application/json' }),
            credentials: 'include',
            body: JSON.stringify({
              code: response.authResponse.code,
              state: response.authResponse.state,
              wabaId: sessionInfoRef.current.wabaId,
              phoneNumberId: sessionInfoRef.current.phoneNumberId,
              isCoexistence:
                sessionInfoRef.current.isCoexistence ?? mode === 'coexistence',
              featureType:
                mode === 'coexistence' ? 'whatsapp_business_app_onboarding' : undefined,
              ticket: handoffTicket || undefined,
            }),
          });
          const data = await res.json();

          if (data.success) {
            const isPending = Boolean(data.pendingActivation || data.activationStatus === 'pending');
            toast.success(
              isPending
                ? 'Submitted to Meta — waiting for WhatsApp activation.'
                : 'WhatsApp connected successfully!',
            );
            const meta: WhatsAppSignupSuccessMeta = {
              displayPhoneNumber: data.displayPhoneNumber,
              coexistenceMode: Boolean(data.coexistenceMode),
            };
            if (isPending) {
              meta.pendingActivation = true;
              meta.activationStatus = 'pending';
              if (data.verifiedName !== undefined) {
                meta.verifiedName = data.verifiedName;
              }
            }
            onSuccess?.(data.phoneNumberId, data.wabaId, meta);
          } else {
            const msg = data.error || 'Failed to connect WhatsApp';
            toast.error(msg);
            onError?.(msg);
          }
        } else if (
          checkpointSavedRef.current ||
          sessionInfoRef.current.wabaId ||
          sessionInfoRef.current.phoneNumberId
        ) {
          // Meta fired WA_EMBEDDED_SIGNUP FINISH before the user closed the final screen early
          const finWabaId = sessionInfoRef.current.wabaId || '';
          const finPhoneId = sessionInfoRef.current.phoneNumberId || '';
          const finCoex = sessionInfoRef.current.isCoexistence ?? mode === 'coexistence';
          if (!checkpointSavedRef.current) {
            try {
              const chkRes = await fetch('/api/whatsapp/embedded-signup', {
                method: 'POST',
                headers: buildRequestHeaders({ 'Content-Type': 'application/json' }),
                credentials: 'include',
                body: JSON.stringify({
                  phase: 'finish_event',
                  wabaId: finWabaId || undefined,
                  phoneNumberId: finPhoneId || undefined,
                  isCoexistence: finCoex,
                  featureType: finCoex ? 'whatsapp_business_app_onboarding' : undefined,
                  ticket: handoffTicket || undefined,
                }),
              });
              const chkJson = await chkRes.json().catch(() => ({}));
              if (chkRes.ok && chkJson?.success && !chkJson.pendingActivation && chkJson.activationStatus === 'active') {
                toast.success('WhatsApp connected successfully!');
                onSuccess?.(chkJson.phoneNumberId || finPhoneId, chkJson.wabaId || finWabaId, {
                  displayPhoneNumber: chkJson.displayPhoneNumber,
                  coexistenceMode: Boolean(chkJson.coexistenceMode),
                  pendingActivation: false,
                  activationStatus: 'active',
                });
                return;
              }
            } catch {
              // Fall through to pending notification
            }
          }
          toast.success('Submitted to Meta — waiting for WhatsApp activation.');
          onSuccess?.(finPhoneId, finWabaId, {
            coexistenceMode: finCoex,
            pendingActivation: true,
            activationStatus: 'pending',
          });
        } else if (response.status === 'cancelled' || !response.authResponse?.code) {
          const reported = signupErrorRef.current;
          if (reported?.message || reported?.errorId) {
            const msg = [
              reported.message || 'Meta WhatsApp onboarding could not complete that phone number.',
              reported.errorId ? `(#${reported.errorId})` : '',
            ]
              .filter(Boolean)
              .join(' ');
            toast.error(msg);
            onError?.(msg);
          } else if (reported?.currentStep) {
            const msg = `Meta setup closed at step "${reported.currentStep}". If Meta rejected your existing number (#3441067 / #3441072), pick "Use a virtual number" inside Meta or disconnect it from any other provider first.`;
            toast.info(msg);
            onError?.(msg);
          } else {
            const msg =
              'WhatsApp setup did not finish in Meta. If Meta showed a number restriction (#3441067 / #3441072), try Meta’s free Virtual Number or Link Existing WABA.';
            toast.info(msg);
            onError?.(msg);
          }
        } else {
          const msg = 'Failed to connect WhatsApp. Please try again.';
          toast.error(msg);
          onError?.(msg);
        }
      } catch (err) {
        const msg = 'Failed to complete WhatsApp connection';
        toast.error(msg);
        onError?.(msg);
        console.error('[whatsapp-embedded-signup] Backend error:', err);
      } finally {
        setLoading(false);
        onSubmittingChange?.(false);
      }
    },
    [buildRequestHeaders, handoffTicket, mode, onError, onSubmittingChange, onSuccess],
  );

  const buildSignupExtras = useCallback(() => {
    const extras: Record<string, unknown> = {
      setup: {},
      version: 'v4',
      sessionInfoVersion: '3',
    };
    if (mode === 'coexistence') {
      extras.featureType = 'whatsapp_business_app_onboarding';
    }
    return extras;
  }, [mode]);

  const launchSignupWithLoadedSdk = useCallback(
    (resolvedConfigId: string) => {
      invokeFbLogin(
        {
          config_id: resolvedConfigId,
          response_type: 'code',
          override_default_response_type: true,
          extras: buildSignupExtras(),
        },
        function onMetaSignupResponse(res) {
          void processSignupResponse(res);
        },
      );
    },
    [buildSignupExtras, processSignupResponse],
  );

  const launchRedirectOAuthFlow = useCallback(
    (resolvedAppId: string, resolvedConfigId: string) => {
      if (typeof window === 'undefined') return;
      const targetRedirectUri =
        redirectUriProp || resolveWhatsappRedirectUri(window.location.origin);
      const nonce =
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : `${Date.now().toString(36)}_${Math.random().toString(36).slice(2)}`;
      const oauthState = encodeWhatsappOAuthState({
        nonce,
        mobile: isMobileClient,
        mode,
        flow: redirectFlowVariant,
        returnUrl: oauthReturnUrl || undefined,
        returnOrigin: window.location.origin,
        nextPath: oauthNextPath || undefined,
      });

      try {
        sessionStorage.setItem(
          WA_OAUTH_PENDING_STORAGE_KEY,
          JSON.stringify({
            state: oauthState,
            mode,
            flow: redirectFlowVariant,
            redirectUri: targetRedirectUri,
            ts: Date.now(),
          }),
        );
        if (authToken) {
          sessionStorage.setItem(WA_HANDOFF_TOKEN_STORAGE_KEY, authToken);
        }
      } catch {
        // Ignore storage errors; host-only session cookies still persist across redirect
      }

      const oauthUrl = buildWhatsappDialogOAuthUrl({
        appId: resolvedAppId,
        configId: resolvedConfigId,
        redirectUri: targetRedirectUri,
        state: oauthState,
        mode,
        flow: redirectFlowVariant,
      });

      window.location.assign(oauthUrl);
    },
    [
      authToken,
      buildSignupExtras,
      isMobileClient,
      mode,
      oauthNextPath,
      oauthReturnUrl,
      redirectFlowVariant,
      redirectUriProp,
    ],
  );

  useEffect(() => {
    if (!autoStartRedirect || !preferRedirectFlow || autoStartedRef.current || loading || disabledProp) {
      return;
    }
    const currentAppId =
      metaAppIdProp ||
      resolvedIdsRef.current.appId ||
      process.env.NEXT_PUBLIC_META_APP_ID ||
      process.env.NEXT_PUBLIC_FACEBOOK_APP_ID ||
      '';
    const currentConfigId =
      configIdProp ||
      resolvedIdsRef.current.configId ||
      process.env.NEXT_PUBLIC_WHATSAPP_EMBEDDED_CONFIG_ID ||
      DEFAULT_TECH_PROVIDER_CONFIG_ID;
    if (!currentAppId) {
      return;
    }
    autoStartedRef.current = true;
    setLoading(true);
    onSubmittingChange?.(true);
    launchRedirectOAuthFlow(currentAppId, currentConfigId);
  }, [
    autoStartRedirect,
    configIdProp,
    disabledProp,
    launchRedirectOAuthFlow,
    loading,
    metaAppIdProp,
    onSubmittingChange,
    preferRedirectFlow,
  ]);

  // Keep click handler synchronous when FB SDK is already loaded so iOS Safari / ASWebAuthenticationSession
  // allows the Meta popup directly inside the tap gesture.
  const handleSignup = useCallback(() => {
    setLoading(true);
    onSubmittingChange?.(true);
    sessionInfoRef.current = {};
    signupErrorRef.current = null;
    checkpointPromiseRef.current = null;
    checkpointSavedRef.current = false;

    const currentAppId =
      metaAppIdProp ||
      resolvedIdsRef.current.appId ||
      process.env.NEXT_PUBLIC_META_APP_ID ||
      process.env.NEXT_PUBLIC_FACEBOOK_APP_ID ||
      '';
    const currentConfigId =
      configIdProp ||
      resolvedIdsRef.current.configId ||
      process.env.NEXT_PUBLIC_WHATSAPP_EMBEDDED_CONFIG_ID ||
      DEFAULT_TECH_PROVIDER_CONFIG_ID;

    if (preferRedirectFlow && currentAppId && (redirectFlowVariant === 'oauth' || currentConfigId)) {
      launchRedirectOAuthFlow(currentAppId, currentConfigId);
      return;
    }

    if (!preferRedirectFlow && getLoadedFbSdk()) {
      try {
        launchSignupWithLoadedSdk(currentConfigId);
        return;
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Failed to start WhatsApp signup';
        toast.error(msg);
        onError?.(msg);
        setLoading(false);
        onSubmittingChange?.(false);
        return;
      }
    }

    void (async () => {
      try {
        let resolvedAppId = currentAppId;
        let resolvedConfigId = currentConfigId;

        if (!resolvedAppId || !resolvedConfigId) {
          const cfgRes = await fetch('/api/whatsapp/config', {
            headers: buildRequestHeaders(),
            credentials: 'include',
          }).catch(() => null);
          if (cfgRes?.ok) {
            const cfgJson = await cfgRes.json().catch(() => ({}));
            if (!resolvedAppId && cfgJson.metaAppId) resolvedAppId = cfgJson.metaAppId;
            if (!resolvedConfigId && cfgJson.embeddedConfigId) resolvedConfigId = cfgJson.embeddedConfigId;
          }
        }

        if (preferRedirectFlow) {
          if (!resolvedAppId) {
            const msg = 'Meta App ID is not configured yet. Please retry shortly.';
            toast.error(msg);
            onError?.(msg);
            setLoading(false);
            onSubmittingChange?.(false);
            return;
          }
          launchRedirectOAuthFlow(resolvedAppId, resolvedConfigId);
          return;
        }

        await loadFBSDK(resolvedAppId);
        if (!getLoadedFbSdk()) {
          const msg = 'Failed to load Facebook SDK. Please refresh and try again.';
          toast.error(msg);
          onError?.(msg);
          setLoading(false);
          onSubmittingChange?.(false);
          return;
        }
        launchSignupWithLoadedSdk(resolvedConfigId);
      } catch (err) {
        console.error('[whatsapp-embedded-signup] Error:', err);
        const msg = err instanceof Error ? err.message : 'Failed to start WhatsApp signup';
        toast.error(msg);
        onError?.(msg);
        setLoading(false);
        onSubmittingChange?.(false);
      }
    })();
  }, [
    buildRequestHeaders,
    configIdProp,
    launchRedirectOAuthFlow,
    launchSignupWithLoadedSdk,
    metaAppIdProp,
    onError,
    onSubmittingChange,
    preferRedirectFlow,
    redirectFlowVariant,
  ]);

  return (
    <Button
      onClick={handleSignup}
      disabled={loading || disabledProp}
      className={className}
      size="lg"
    >
      {loading ? (
        <><Loader2 className="size-4 mr-2 animate-spin" /> Connecting...</>
      ) : (
        <><MessageCircle className="size-4 mr-2 text-emerald-400" /> {label}</>
      )}
    </Button>
  );
}
