import { createHmac, timingSafeEqual } from 'crypto';

/**
 * Resolves the Meta OAuth `redirect_uri` for Facebook Pages and Instagram Business
 * publishing flows.
 *
 * Because Facebook and Instagram share a single Meta App `IntegrationCredential`
 * row (often stored under `provider = 'facebook'`), blindly returning `cred.redirectUri`
 * can send `/api/oauth/instagram` traffic to `/api/oauth/facebook/callback` or send a
 * legacy domain (`fieseros.com` / `localhost`) when the request explicitly originated
 * from `bgos.site`. This helper prevents cross-provider path and host mismatches.
 */
export function resolveMetaPublishingCallbackUrl(params: {
  expectedCallbackPath: '/api/oauth/facebook/callback' | '/api/oauth/instagram/callback';
  credRedirectUri?: string | null;
  explicitOriginHost?: string | null;
  fallbackAppUrl: string;
}): string {
  const normalizedFallback = params.fallbackAppUrl.trim().replace(/\/+$/, '');
  const cleanExplicitOrigin = normalizeHttpOrigin(params.explicitOriginHost);
  const targetOrigin = cleanExplicitOrigin || normalizedFallback;

  const canonicalEnvOrigin = normalizeHttpOrigin(process.env.META_OAUTH_CALLBACK_ORIGIN);

  const rawCredUri = params.credRedirectUri?.trim();
  if (rawCredUri) {
    try {
      const parsed = new URL(rawCredUri);
      const isHttp = parsed.protocol === 'https:' || (parsed.protocol === 'http:' && parsed.hostname === 'localhost');
      const pathMatches = parsed.pathname.replace(/\/+$/, '') === params.expectedCallbackPath;

      if (isHttp && pathMatches) {
        return `${parsed.origin}${params.expectedCallbackPath}`;
      }
    } catch {
      // Ignore malformed stored redirectUri and fall back to derived URL.
    }
  }

  if (canonicalEnvOrigin) {
    return `${canonicalEnvOrigin}${params.expectedCallbackPath}`;
  }

  return `${targetOrigin}${params.expectedCallbackPath}`;
}

export function normalizeHttpOrigin(raw?: string | null): string | null {
  if (!raw || !raw.trim()) return null;
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol === 'https:' || (parsed.protocol === 'http:' && parsed.hostname === 'localhost')) {
      return parsed.origin;
    }
  } catch {
    // Ignore non-URL inputs such as custom app schemes (bgos://)
  }
  return null;
}

function getOAuthStateSigningSecret(): string {
  return (
    process.env.NEXTAUTH_SECRET ||
    process.env.JWT_SECRET ||
    process.env.META_APP_SECRET ||
    process.env.FACEBOOK_APP_SECRET ||
    'bgos-meta-oauth-state-fallback'
  ).trim();
}

export function signMetaOAuthState(payload: {
  tenantId: string;
  userId: string;
  csrf: string;
  expires: number;
  platform: string;
}): string {
  const canonical = `${payload.tenantId}:${payload.userId}:${payload.csrf}:${payload.expires}:${payload.platform}`;
  return createHmac('sha256', getOAuthStateSigningSecret()).update(canonical).digest('hex');
}

export function verifyMetaOAuthStateSig(
  payload: {
    tenantId?: string;
    userId?: string;
    csrf?: string;
    expires?: number;
    platform?: string;
  },
  sig?: string | null,
): boolean {
  if (!sig || !payload.tenantId || !payload.userId || !payload.csrf || !payload.expires || !payload.platform) {
    return false;
  }
  const expected = signMetaOAuthState({
    tenantId: payload.tenantId,
    userId: payload.userId,
    csrf: payload.csrf,
    expires: payload.expires,
    platform: payload.platform,
  });
  try {
    const a = Buffer.from(expected, 'hex');
    const b = Buffer.from(sig, 'hex');
    return a.length === b.length && timingSafeEqual(a, b);
  } catch {
    return false;
  }
}
