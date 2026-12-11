import { NextRequest, NextResponse } from 'next/server';
import { authLimiter, applyRateLimit, rateLimitResponse } from '@/lib/rate-limit';
import { getAppUrl, getPublicOrigin, isInternalBindHost } from '@/lib/auth';

/**
 * Compute the canonical OAuth redirect URI.
 *
 * SECURITY: Always derives from `NEXT_PUBLIC_APP_URL` (falling back to
 * `https://fieseros.com` via `getAppUrl()`). NEVER trusts the client-supplied
 * `origin` query param, the `Referer` header, or the `Host` header — those
 * were the previous behavior and caused the
 * `https://serviceos.cc/?google_login=success` bug: when a user landed on
 * a stale/parked alias domain (e.g. serviceos.cc), the OAuth round-trip
 * used that alias as the redirect target, and the session cookie got bound
 * to the wrong host.
 *
 * Pinning the redirect URI to a single canonical value also means Google
 * Cloud Console only needs ONE authorized redirect URI per environment
 * (`https://fieseros.com/api/auth/google/callback` for prod,
 *  `http://localhost:3000/api/auth/google/callback` for dev).
 */
function getRedirectUri(): string {
  const callbackPath = '/api/auth/google/callback';
  const appUrl = getAppUrl(); // returns NEXT_PUBLIC_APP_URL or 'https://fieseros.com'
  return `${appUrl.replace(/\/+$/, '')}${callbackPath}`;
}

export async function GET(request: NextRequest) {
  const GOOGLE_CLIENT_ID = process.env.GOOGLE_CLIENT_ID;
  const rateLimited = applyRateLimit(authLimiter, request);
  if (rateLimited) return rateLimitResponse(rateLimited.resetAtMs);

  const { searchParams } = new URL(request.url);
  const mode = searchParams.get('mode') || 'login'; // login, register, or mobile
  const redirectTo = searchParams.get('redirect') || '';
  const plan = searchParams.get('plan') || '';
  const signupMode = searchParams.get('signupMode') || '';
  const rawApp = searchParams.get('app') || '';
  const rawProduct = searchParams.get('product') || '';

  const rawHost = request.headers.get('x-forwarded-host')?.split(',')[0]?.trim() || request.headers.get('host')?.split(',')[0]?.trim() || '';
  const host = (!isInternalBindHost(rawHost) ? rawHost : '').toLowerCase().split(':')[0];
  const originHost = getPublicOrigin(
    request,
    rawApp === 'bgos' || rawProduct === 'bgos' ? (process.env.BGOS_PUBLIC_URL || 'https://bgos.site') : undefined,
  );

  // Infer target Fieseros app surface (customer | pro | admin | bgos | bos | business)
  const inferredApp =
    rawApp ||
    (redirectTo.startsWith('/app') || redirectTo.startsWith('fieseros://') || host.startsWith('app.')
      ? 'customer'
      : redirectTo.startsWith('/pro') || redirectTo.startsWith('fieserospro://') || host.startsWith('pro.')
        ? 'pro'
        : redirectTo.startsWith('/admin') || host.startsWith('admin.')
          ? 'admin'
          : rawProduct === 'bgos' || host.startsWith('bgos.') || host.includes('bgos.')
            ? 'bgos'
            : redirectTo.includes('app=true') || redirectTo.startsWith('/bos') || host.startsWith('bos.')
              ? 'bos'
              : 'business');

  if (!GOOGLE_CLIENT_ID) {
    console.error('Google OAuth: GOOGLE_CLIENT_ID is not configured');
    if (
      mode === 'mobile' ||
      redirectTo.startsWith('fieseros://') ||
      redirectTo.startsWith('fieserospro://') ||
      redirectTo.startsWith('quoteflow://') ||
      redirectTo.startsWith('exp://')
    ) {
      const sep = redirectTo.includes('?') ? '&' : '?';
      return NextResponse.redirect(`${redirectTo}${sep}error=google_not_configured`);
    }
    const baseUrl = getAppUrl();
    const fallbackPath =
      inferredApp === 'customer'
        ? '/app'
        : inferredApp === 'pro'
          ? '/pro'
          : inferredApp === 'admin'
            ? '/admin'
            : inferredApp === 'bos'
              ? '/bos-login'
              : '/';
    return NextResponse.redirect(
      new URL(`${fallbackPath}?auth_error=google_not_configured`, baseUrl)
    );
  }

  // Derive the canonical redirect URI from NEXT_PUBLIC_APP_URL.
  const redirectUri = getRedirectUri();
  console.log('[Google OAuth] Using canonical redirect URI:', redirectUri, {
    'NEXT_PUBLIC_APP_URL': process.env.NEXT_PUBLIC_APP_URL || '(not set)',
    host: request.headers.get('host'),
    'x-forwarded-host': request.headers.get('x-forwarded-host'),
    originHost,
    app: inferredApp,
  });

  // Build state parameter to pass mode, redirect info, plan, signupMode, app, originHost, AND the redirect URI
  // used so the callback can verify it matches and return the user to the initiating domain.
  const state = Buffer.from(
    JSON.stringify({
      mode,
      redirect: redirectTo,
      plan,
      signupMode,
      app: inferredApp,
      redirectUri,
      originHost,
    })
  ).toString('base64');

  // Google OAuth 2.0 authorization URL
  const googleAuthUrl = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  googleAuthUrl.searchParams.set('client_id', GOOGLE_CLIENT_ID);
  googleAuthUrl.searchParams.set('redirect_uri', redirectUri);
  googleAuthUrl.searchParams.set('response_type', 'code');
  googleAuthUrl.searchParams.set('scope', 'openid email profile');
  googleAuthUrl.searchParams.set('access_type', 'offline');
  googleAuthUrl.searchParams.set('prompt', 'select_account');
  googleAuthUrl.searchParams.set('state', state);

  return NextResponse.redirect(googleAuthUrl.toString());
}
