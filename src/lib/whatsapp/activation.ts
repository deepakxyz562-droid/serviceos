const DEFAULT_GRAPH_API = 'https://graph.facebook.com/v22.0';
const META_FETCH_TIMEOUT_MS = 6000;

function timeoutSignal(ms = META_FETCH_TIMEOUT_MS): AbortSignal | undefined {
  return typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
    ? AbortSignal.timeout(ms)
    : undefined;
}

const ALLOWED_REDIRECT_HOSTS = new Set([
  'bgos.site',
  'www.bgos.site',
  'fieseros.com',
  'www.fieseros.com',
  'bgos.fieseros.com',
]);

const WWW_CANONICAL_HOST_ALIASES: Record<string, string> = {
  'www.bgos.site': 'bgos.site',
  'www.fieseros.com': 'fieseros.com',
};

const WHATSAPP_OAUTH_CALLBACK_PATH = '/api/oauth/facebook/callback';
const VALID_WHATSAPP_REDIRECT_PATHS = new Set([
  '/whatsapp-connect',
  '/api/oauth/facebook/callback',
  '/api/oauth/whatsapp/callback',
]);

/**
 * Resolve whether an origin belongs to a trusted first-party BGOS host or localhost.
 */
export function isAllowedWhatsappOrigin(origin?: string | null): boolean {
  if (!origin || typeof origin !== 'string') return false;
  try {
    const parsed = new URL(origin.trim());
    const host = parsed.hostname.toLowerCase();
    const isLocalHost = host === 'localhost' || host === '127.0.0.1';
    if (parsed.protocol === 'https:' && ALLOWED_REDIRECT_HOSTS.has(host)) {
      return true;
    }
    return isLocalHost && (parsed.protocol === 'http:' || parsed.protocol === 'https:');
  } catch {
    return false;
  }
}

/**
 * Resolve the canonical `/api/oauth/facebook/callback` URI matching Meta Valid OAuth Redirect URIs.
 */
export function resolveWhatsappRedirectUri(origin?: string | null): string {
  if (origin) {
    try {
      const parsed = new URL(origin.trim());
      const host = parsed.hostname.toLowerCase();
      if (host === 'localhost' || host === '127.0.0.1') {
        return `${parsed.origin}${WHATSAPP_OAUTH_CALLBACK_PATH}`;
      }
      const canonicalHost =
        WWW_CANONICAL_HOST_ALIASES[host] ||
        (ALLOWED_REDIRECT_HOSTS.has(host) ? host : 'bgos.site');
      return `https://${canonicalHost}${WHATSAPP_OAUTH_CALLBACK_PATH}`;
    } catch {
      // Fall back to primary BGOS domain
    }
  }
  return `https://bgos.site${WHATSAPP_OAUTH_CALLBACK_PATH}`;
}

export interface WhatsappOAuthStateMeta {
  nonce: string;
  mobile?: boolean;
  mode?: 'coexistence' | 'cloud_api';
  flow?: 'oauth' | 'embedded';
  returnUrl?: string;
  returnOrigin?: string;
  nextPath?: string;
  handoffTicket?: string;
}

const OAUTH_STATE_PREFIX = 'bgos1.';

function toBase64Url(input: string): string {
  const bytes = new TextEncoder().encode(input);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(encoded: string): string {
  const padded = encoded.replace(/-/g, '+').replace(/_/g, '/') +
    '='.repeat((4 - (encoded.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

/**
 * Encode CSRF nonce and mobile handoff metadata inside OAuth `state` so
 * `ASWebAuthenticationSession` full-page redirects retain return deep-link info
 * even if `sessionStorage` is cleared across `facebook.com`.
 */
export function encodeWhatsappOAuthState(meta: WhatsappOAuthStateMeta): string {
  const compact: Record<string, unknown> = { n: meta.nonce };
  if (meta.mobile) compact.m = 1;
  if (meta.mode) compact.md = meta.mode;
  if (meta.flow) compact.fl = meta.flow;
  if (meta.returnUrl) compact.r = meta.returnUrl;
  if (meta.returnOrigin) compact.ro = meta.returnOrigin;
  if (meta.nextPath) compact.nx = meta.nextPath;
  if (meta.handoffTicket) compact.ht = meta.handoffTicket;
  return `${OAUTH_STATE_PREFIX}${toBase64Url(JSON.stringify(compact))}`;
}

export const DEFAULT_WHATSAPP_TECH_PROVIDER_CONFIG_ID = '1726144922272991';

/**
 * Shared Meta Graph v22.0 OAuth / Embedded Signup URL builder for both
 * Web redirect flow and Mobile direct-launch flow.
 */
export function buildWhatsappDialogOAuthUrl(params: {
  appId: string;
  configId?: string | null;
  redirectUri: string;
  state: string;
  mode?: 'coexistence' | 'cloud_api';
  flow?: 'oauth' | 'embedded';
}): string {
  const flow = params.flow === 'oauth' ? 'oauth' : 'embedded';
  const mode = params.mode === 'coexistence' ? 'coexistence' : 'cloud_api';
  const oauthUrl = new URL('https://www.facebook.com/v22.0/dialog/oauth');
  oauthUrl.searchParams.set('client_id', params.appId);
  oauthUrl.searchParams.set('redirect_uri', params.redirectUri);
  oauthUrl.searchParams.set('response_type', 'code');
  oauthUrl.searchParams.set('state', params.state);

  if (flow === 'oauth') {
    oauthUrl.searchParams.set(
      'scope',
      'whatsapp_business_messaging,whatsapp_business_management',
    );
    oauthUrl.searchParams.set('auth_type', 'rerequest');
  } else {
    const resolvedConfig = (params.configId || DEFAULT_WHATSAPP_TECH_PROVIDER_CONFIG_ID).trim();
    const extras: Record<string, unknown> = {
      setup: {},
      version: 'v4',
      sessionInfoVersion: '3',
    };
    if (mode === 'coexistence') {
      extras.featureType = 'whatsapp_business_app_onboarding';
    }
    oauthUrl.searchParams.set('config_id', resolvedConfig);
    oauthUrl.searchParams.set('override_default_response_type', 'true');
    oauthUrl.searchParams.set('extras', JSON.stringify(extras));
  }

  return oauthUrl.toString();
}

/**
 * Decode structured OAuth `state` payloads back into trusted return metadata.
 */
export function decodeWhatsappOAuthState(rawState?: string | null): WhatsappOAuthStateMeta | null {
  if (!rawState || typeof rawState !== 'string' || !rawState.startsWith(OAUTH_STATE_PREFIX)) {
    return null;
  }
  try {
    const parsed = JSON.parse(fromBase64Url(rawState.slice(OAUTH_STATE_PREFIX.length))) as Record<string, unknown>;
    if (typeof parsed.n !== 'string' || !parsed.n) return null;
    const rawRet = typeof parsed.r === 'string' ? parsed.r : undefined;
    const safeRet =
      rawRet && (rawRet.startsWith('bgos://') || rawRet.startsWith('/')) ? rawRet : undefined;
    const rawReturnOrigin = typeof parsed.ro === 'string' ? parsed.ro : undefined;
    const safeReturnOrigin = isAllowedWhatsappOrigin(rawReturnOrigin) ? rawReturnOrigin : undefined;
    const rawNext = typeof parsed.nx === 'string' ? parsed.nx : undefined;
    const safeNext = rawNext && rawNext.startsWith('/') ? rawNext : undefined;
    const rawHandoff = typeof parsed.ht === 'string' && parsed.ht.length <= 4096 ? parsed.ht : undefined;
    return {
      nonce: parsed.n,
      mobile: Boolean(parsed.m),
      mode: parsed.md === 'cloud_api' ? 'cloud_api' : parsed.md === 'coexistence' ? 'coexistence' : undefined,
      flow: parsed.fl === 'oauth' ? 'oauth' : parsed.fl === 'embedded' ? 'embedded' : undefined,
      returnUrl: safeRet,
      returnOrigin: safeReturnOrigin,
      nextPath: safeNext,
      handoffTicket: rawHandoff,
    };
  } catch {
    return null;
  }
}

export type WhatsAppActivationState = 'active' | 'pending';

export interface MetaActivationSnapshot {
  activationStatus: WhatsAppActivationState;
  wabaId: string | null;
  phoneNumberId: string | null;
  displayPhoneNumber: string | null;
  verifiedName: string | null;
  nameStatus: string | null;
  messagingLimitTier: string | null;
  qualityRating: string | null;
  phoneStatus: string | null;
  codeVerificationStatus: string | null;
  accountReviewStatus: string | null;
}

/**
 * Allow only trusted first-party Meta callback URLs for Meta `dialog/oauth` token exchange.
 */
export function validateWhatsappRedirectUri(rawUri?: string | null): string | null {
  if (!rawUri || typeof rawUri !== 'string') return null;
  try {
    const parsed = new URL(rawUri.trim());
    if (!VALID_WHATSAPP_REDIRECT_PATHS.has(parsed.pathname)) return null;
    const host = parsed.hostname.toLowerCase();
    const isLocalHost = host === 'localhost' || host === '127.0.0.1';
    if (parsed.protocol === 'https:' && ALLOWED_REDIRECT_HOSTS.has(host)) {
      return `${parsed.origin}${parsed.pathname}`;
    }
    if (isLocalHost && (parsed.protocol === 'http:' || parsed.protocol === 'https:')) {
      return `${parsed.origin}${parsed.pathname}`;
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Determine whether an onboarded WhatsApp Business number is ready to send (`active`)
 * or still waiting for Meta provisioning / OTP / review (`pending`).
 */
export function determineWhatsAppActivation(params: {
  phoneNumberId?: string | null;
  phoneStatus?: string | null;
  codeVerificationStatus?: string | null;
  accountReviewStatus?: string | null;
  mode?: 'cloud_api' | 'coexistence';
  registrationSucceeded?: boolean;
}): WhatsAppActivationState {
  if (!params.phoneNumberId?.trim()) return 'pending';

  const pStatus = (params.phoneStatus || '').trim().toUpperCase();
  const cvStatus = (params.codeVerificationStatus || '').trim().toUpperCase();
  const reviewStatus = (params.accountReviewStatus || '').trim().toUpperCase();

  if (['DISCONNECTED', 'DELETED', 'MIGRATED'].includes(pStatus)) {
    return 'pending';
  }

  // Cloud API numbers are active only when Meta confirms CONNECTED or OTP is verified
  // alongside successful /register. Numbers in PENDING / NOT_VERIFIED stay pending
  // so BGOS never shows a false "Connected" state before OTP verification.
  // Note: Meta sets codeVerificationStatus="EXPIRED" on already-CONNECTED numbers after
  // the OTP window passes, so EXPIRED only blocks activation when status !== "CONNECTED".
  if (params.mode === 'cloud_api') {
    if (pStatus === 'UNVERIFIED') return 'pending';
    if (cvStatus === 'NOT_VERIFIED' || cvStatus === 'UNVERIFIED') return 'pending';
    if (pStatus !== 'CONNECTED' && cvStatus === 'EXPIRED') return 'pending';
    if (pStatus === 'CONNECTED') return 'active';
    if (params.registrationSucceeded && cvStatus === 'VERIFIED') return 'active';
    return 'pending';
  }

  if (['PENDING', 'UNVERIFIED'].includes(pStatus)) {
    return 'pending';
  }
  if (pStatus !== 'CONNECTED' && ['NOT_VERIFIED', 'UNVERIFIED', 'EXPIRED'].includes(cvStatus)) {
    return 'pending';
  }
  if (reviewStatus === 'PENDING' && pStatus !== 'CONNECTED' && cvStatus !== 'VERIFIED') {
    return 'pending';
  }

  return 'active';
}

/**
 * Query Meta Graph API for live WABA review status and phone number activation status.
 */
export async function fetchMetaAccountActivationSnapshot(params: {
  wabaId?: string | null;
  phoneNumberId?: string | null;
  accessToken: string;
  apiBase?: string;
  mode?: 'cloud_api' | 'coexistence';
  registrationSucceeded?: boolean;
}): Promise<MetaActivationSnapshot> {
  const apiBase = params.apiBase || DEFAULT_GRAPH_API;
  let wabaId = params.wabaId?.trim() || null;
  let phoneNumberId = params.phoneNumberId?.trim() || null;
  let displayPhoneNumber: string | null = null;
  let verifiedName: string | null = null;
  let nameStatus: string | null = null;
  let messagingLimitTier: string | null = null;
  let qualityRating: string | null = null;
  let phoneStatus: string | null = null;
  let codeVerificationStatus: string | null = null;
  let accountReviewStatus: string | null = null;

  if (wabaId) {
    try {
      const [wabaRes, phoneRes] = await Promise.all([
        fetch(
          `${apiBase}/${wabaId}?fields=id,account_review_status&access_token=${encodeURIComponent(params.accessToken)}`,
          { signal: timeoutSignal() },
        ).catch(() => null),
        fetch(
          `${apiBase}/${wabaId}/phone_numbers?fields=id,display_phone_number,verified_name,name_status,code_verification_status,quality_rating,messaging_limit_tier,status&access_token=${encodeURIComponent(params.accessToken)}`,
          { signal: timeoutSignal() },
        ).catch(() => null),
      ]);

      if (wabaRes?.ok) {
        const wabaData = await wabaRes.json().catch(() => ({}));
        accountReviewStatus = wabaData.account_review_status || null;
      }

      if (phoneRes?.ok) {
        const phoneData = await phoneRes.json().catch(() => ({}));
        const numbers: any[] = Array.isArray(phoneData.data) ? phoneData.data : [];
        const matched =
          (phoneNumberId && numbers.find((n) => n.id === phoneNumberId)) || numbers[0];
        if (matched) {
          phoneNumberId = matched.id || phoneNumberId;
          displayPhoneNumber = matched.display_phone_number || null;
          verifiedName = matched.verified_name || null;
          nameStatus = matched.name_status || null;
          messagingLimitTier = matched.messaging_limit_tier || null;
          qualityRating = matched.quality_rating || null;
          phoneStatus = matched.status || null;
          codeVerificationStatus = matched.code_verification_status || null;
        }
      }
    } catch {
      // Best-effort metadata query
    }
  } else if (phoneNumberId) {
    try {
      const singleRes = await fetch(
        `${apiBase}/${phoneNumberId}?fields=id,display_phone_number,verified_name,name_status,code_verification_status,quality_rating,messaging_limit_tier,status&access_token=${encodeURIComponent(params.accessToken)}`,
        { signal: timeoutSignal() },
      ).catch(() => null);
      if (singleRes?.ok) {
        const matched = await singleRes.json().catch(() => ({}));
        displayPhoneNumber = matched.display_phone_number || null;
        verifiedName = matched.verified_name || null;
        nameStatus = matched.name_status || null;
        messagingLimitTier = matched.messaging_limit_tier || null;
        qualityRating = matched.quality_rating || null;
        phoneStatus = matched.status || null;
        codeVerificationStatus = matched.code_verification_status || null;
      }
    } catch {
      // Best-effort metadata query
    }
  }

  const activationStatus = determineWhatsAppActivation({
    phoneNumberId,
    phoneStatus,
    codeVerificationStatus,
    accountReviewStatus,
    mode: params.mode,
    registrationSucceeded: params.registrationSucceeded,
  });

  return {
    activationStatus,
    wabaId,
    phoneNumberId,
    displayPhoneNumber,
    verifiedName,
    nameStatus,
    messagingLimitTier,
    qualityRating,
    phoneStatus,
    codeVerificationStatus,
    accountReviewStatus,
  };
}

export interface MetaWabaPhoneCandidate {
  wabaId: string;
  wabaName: string | null;
  phoneNumberId: string;
  displayPhoneNumber: string;
  verifiedName: string | null;
  nameStatus: string | null;
  messagingLimitTier: string | null;
  qualityRating: string | null;
  phoneStatus: string | null;
  codeVerificationStatus: string | null;
  accountReviewStatus: string | null;
  isTestNumber: boolean;
  activationStatus: WhatsAppActivationState;
}

export function isMetaSandboxTestPhone(displayPhoneNumber?: string | null): boolean {
  const digits = (displayPhoneNumber || '').replace(/\D/g, '');
  return digits.startsWith('1555') && digits.length >= 10 && digits.length <= 12;
}

/**
 * Inspect all authorized WABAs in parallel so standard OAuth flows can detect or present
 * every WhatsApp Business number connected on the user's Meta portfolio.
 */
export async function fetchMetaWabaPhoneCandidates(params: {
  wabaIds: string[];
  accessToken: string;
  apiBase?: string;
  mode?: 'cloud_api' | 'coexistence';
}): Promise<MetaWabaPhoneCandidate[]> {
  const apiBase = params.apiBase || DEFAULT_GRAPH_API;
  const uniqueWabaIds = Array.from(
    new Set(params.wabaIds.map((id) => String(id || '').trim()).filter(Boolean)),
  ).slice(0, 8);

  if (!uniqueWabaIds.length || !params.accessToken) {
    return [];
  }

  const perWaba = await Promise.all(
    uniqueWabaIds.map(async (wabaId): Promise<MetaWabaPhoneCandidate[]> => {
      try {
        const [wabaRes, phoneRes] = await Promise.all([
          fetch(
            `${apiBase}/${wabaId}?fields=id,name,account_review_status&access_token=${encodeURIComponent(params.accessToken)}`,
            { signal: timeoutSignal() },
          ).catch(() => null),
          fetch(
            `${apiBase}/${wabaId}/phone_numbers?fields=id,display_phone_number,verified_name,name_status,code_verification_status,quality_rating,messaging_limit_tier,status&access_token=${encodeURIComponent(params.accessToken)}`,
            { signal: timeoutSignal() },
          ).catch(() => null),
        ]);

        let wabaName: string | null = null;
        let accountReviewStatus: string | null = null;
        if (wabaRes?.ok) {
          const wabaData = await wabaRes.json().catch(() => ({}));
          wabaName = typeof wabaData.name === 'string' ? wabaData.name : null;
          accountReviewStatus = wabaData.account_review_status || null;
        }

        if (!phoneRes?.ok) return [];
        const phoneData = await phoneRes.json().catch(() => ({}));
        const numbers: any[] = Array.isArray(phoneData.data) ? phoneData.data : [];

        return numbers
          .filter((n) => typeof n?.id === 'string' && n.id.trim())
          .map((n) => {
            const phoneNumberId = String(n.id).trim();
            const displayPhoneNumber = String(n.display_phone_number || '').trim();
            const phoneStatus = n.status || null;
            const codeVerificationStatus = n.code_verification_status || null;
            return {
              wabaId,
              wabaName,
              phoneNumberId,
              displayPhoneNumber,
              verifiedName: n.verified_name || null,
              nameStatus: n.name_status || null,
              messagingLimitTier: n.messaging_limit_tier || null,
              qualityRating: n.quality_rating || null,
              phoneStatus,
              codeVerificationStatus,
              accountReviewStatus,
              isTestNumber: isMetaSandboxTestPhone(displayPhoneNumber),
              activationStatus: determineWhatsAppActivation({
                phoneNumberId,
                phoneStatus,
                codeVerificationStatus,
                accountReviewStatus,
                mode: params.mode,
              }),
            };
          });
      } catch {
        return [];
      }
    }),
  );

  return perWaba.flat();
}
