'use client';
import type { ViewType } from '@/types/workflow';
import { resolveRequestedView, shouldAutoOpenAuthForDeepLink } from '@/lib/view-deep-link';
import { isGptFormWorkspace, isChatbotlyWorkspace, isBosWorkspace, getAppProduct, productForHostname } from '../../../shared/product-context';

import { useEffect, useState, useCallback, useRef } from 'react';
import dynamic from 'next/dynamic';
import { Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { useQueryClient } from '@tanstack/react-query';

// LandingPage is rendered with SSR enabled so crawlers and visitors receive
// the full landing page in the initial HTML payload (eliminating splash-screen LCP penalty).
const LandingPage = dynamic(
  () => import('@/components/landing/dual-audience-landing').then(m => ({ default: m.DualAudienceLanding })),
  { ssr: true }
);
const NativeAgentChatEmbed = dynamic(
  () => import('@/components/public/native-agent-chat-embed').then(m => ({ default: m.NativeAgentChatEmbed })),
  { ssr: false }
);
const AuthPage = dynamic(
  () => import('@/components/auth/auth-page').then(m => ({ default: m.AuthPage })),
  { ssr: false, loading: () => <ViewLoader /> }
);
const SaaSOnboarding = dynamic(
  () => import('@/components/onboarding/saas-onboarding').then(m => ({ default: m.SaaSOnboarding })),
  { ssr: false, loading: () => <ViewLoader /> }
);
const SignupModeSelector = dynamic(
  () => import('@/components/onboarding/signup-mode-selector').then(m => ({ default: m.SignupModeSelector })),
  { ssr: false, loading: () => <ViewLoader /> }
);
const ListingOnboarding = dynamic(
  () => import('@/components/onboarding/listing-onboarding').then(m => ({ default: m.ListingOnboarding })),
  { ssr: false, loading: () => <ViewLoader /> }
);
const StandaloneOnboarding = dynamic(
  () => import('@/components/onboarding/standalone-onboarding').then(m => ({ default: m.StandaloneOnboarding })),
  { ssr: false, loading: () => <ViewLoader /> }
);
const BusinessBlueprintWizard = dynamic(
  () => import('@/components/onboarding/business-blueprint-wizard').then(m => ({ default: m.BusinessBlueprintWizard })),
  { ssr: false, loading: () => <ViewLoader /> }
);
const BgosGbpOnboardingWizard = dynamic(
  () => import('@/components/bgos/onboarding/bgos-gbp-onboarding-wizard').then(m => ({ default: m.BgosGbpOnboardingWizard })),
  { ssr: false, loading: () => <ViewLoader /> }
);
const AppLayout = dynamic(
  () => import('@/components/layout/app-layout').then(m => ({ default: m.AppLayout })),
  { ssr: false, loading: () => <ViewLoader /> }
);
const EmployeePortalLayout = dynamic(
  () => import('@/components/portals/employee-portal-layout').then(m => ({ default: m.EmployeePortalLayout })),
  { ssr: false, loading: () => <ViewLoader /> }
);
const CustomerPortalLayout = dynamic(
  () => import('@/components/portals/customer-portal-layout').then(m => ({ default: m.CustomerPortalLayout })),
  { ssr: false, loading: () => <ViewLoader /> }
);
const PWAInstallBanner = dynamic(
  () => import('@/components/pwa/pwa-install-banner').then(m => ({ default: m.PWAInstallBanner })),
  { ssr: false, loading: () => null }
);
const IOSInstallBanner = dynamic(
  () => import('@/components/pwa/pwa-install-banner').then(m => ({ default: m.IOSInstallBanner })),
  { ssr: false, loading: () => null }
);
const ClaimCompletion = dynamic(
  () => import('@/components/marketplace/claim-completion').then(m => ({ default: m.ClaimCompletion })),
  { ssr: false, loading: () => <ViewLoader /> }
);
const CustomerWebApp = dynamic(
  () => import('@/components/customer-app/customer-web-app').then(m => ({ default: m.CustomerWebApp })),
  { ssr: false, loading: () => <ViewLoader /> }
);
const ProWebApp = dynamic(
  () => import('@/components/pro-app/pro-web-app').then(m => ({ default: m.ProWebApp })),
  { ssr: false, loading: () => <ViewLoader /> }
);
const AdminWebApp = dynamic(
  () => import('@/components/admin-app/admin-web-app').then(m => ({ default: m.AdminWebApp })),
  { ssr: false, loading: () => <ViewLoader /> }
);
const BosWebApp = dynamic(
  () => import('@/components/bos/bos-web-app').then(m => ({ default: m.BosWebApp })),
  { ssr: false, loading: () => <ViewLoader /> }
);

import { useAppStore } from '@/store/app-store';
import { authFetch, removeToken, refreshSession } from '@/lib/client-auth';

type UnauthView = 'landing' | 'auth';

/**
 * Quick client-side JWT expiry check (does NOT verify signature — that's the
 * server's job). Decodes the `exp` claim and returns true if it's in the past
 * or within a 30s safety margin. Used by `checkSession` to refuse trusting a
 * stale `isAuthenticated:true` from localStorage when the token itself is
 * expired. Returns false for malformed tokens (let the server reject them).
 */
function isTokenLikelyExpired(token: string): boolean {
  if (!token || typeof token !== 'string') return true;
  const parts = token.split('.');
  if (parts.length !== 3) return true;
  try {
    // JWT payload is base64url — convert to base64, pad, then decode.
    let payloadB64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    while (payloadB64.length % 4) payloadB64 += '=';
    const payloadJson = atob(payloadB64);
    const payload = JSON.parse(payloadJson) as { exp?: number };
    if (typeof payload.exp !== 'number') return false; // no exp claim — trust server
    // 30s clock-skew safety margin.
    const nowSec = Math.floor(Date.now() / 1000);
    return payload.exp < nowSec + 30;
  } catch {
    return false; // malformed — let the API call decide
  }
}

/**
 * Detect a platform-level admin (SuperAdmin) — a user who manages the
 * PLATFORM itself, not a single tenant. Such users must NEVER see the
 * tenant onboarding wizard.
 *
 * IMPORTANT: This mirrors the CANONICAL superadmin check in
 * `src/lib/admin-auth.ts` (`isSuperAdminUser`). The backend uses that
 * function across ~15 API routes (support tickets, announcements, etc.),
 * so the frontend MUST agree on who a superadmin is — otherwise a user
 * recognized as superadmin by the backend could still see tenant-only
 * UI like the onboarding wizard.
 *
 * A user is a platform admin when ANY of these is true:
 *  - `isSuperAdmin` flag is explicitly true, OR
 *  - `role` is 'superadmin' or 'super_admin' (role ALONE is enough —
 *    the `isSuperAdmin` boolean flag may not be set for legacy users,
 *    and `tenantId` may be non-null for some superadmin records), OR
 *  - `role` is 'admin' AND `tenantId` is null/empty (legacy fallback
 *    for tenant-less admins created before the 'superadmin' role existed).
 *
 * Customers and employees live in separate tables and are never platform
 * admins, so they are excluded up-front by the caller.
 */
function isPlatformAdmin(user: any): boolean {
  if (!user) return false;
  if (user.isSuperAdmin === true) return true;
  const role = user.role;
  if (role === 'superadmin' || role === 'super_admin') return true;
  if (role === 'admin' && !user.tenantId) return true;
  return false;
}

function isProductOnboardingCompleted(data: any, product: string): boolean {
  if (!data?.tenant) return false;
  const t = data.tenant;
  const w = data.workspace;
  let settings: any = {};
  try {
    settings = typeof t.settingsJson === 'string' ? JSON.parse(t.settingsJson || '{}') : (t.settingsJson || {});
  } catch {
    settings = {};
  }

  if (product === 'chatbotly') {
    if (settings?.productOnboarding?.chatbotly === true) return true;
    if (w?.productType === 'chatbotly' && t.onboardingCompleted) return true;
    if (t.signupMode === 'forms_standalone' && t.onboardingCompleted && w?.productType !== 'bos') return true;
    return false;
  }

  if (product === 'bos') {
    if (Boolean(settings?.blueprint)) return true;
    if (settings?.productOnboarding?.bos === true) return true;
    if (w?.productType === 'bos' && t.onboardingCompleted) return true;
    if (t.signupMode === 'standalone' && t.onboardingCompleted) return true;
    if (Boolean(t.onboardingCompleted)) return true;
    return false;
  }

  if (product === 'crm') {
    if (settings?.productOnboarding?.crm === true) return true;
    if (w?.productType === 'crm' && t.onboardingCompleted) return true;
    if (t.signupMode === 'crm_trial' && t.onboardingCompleted && w?.productType !== 'bos' && w?.productType !== 'chatbotly') return true;
    return false;
  }

  if (product === 'bgos') {
    if (settings?.productOnboarding?.bgos === true) return true;
    if (w?.productType === 'bgos' && t.onboardingCompleted) return true;
    return Boolean(t.onboardingCompleted);
  }

  if (product === 'marketplace') {
    return t.signupMode === 'listing_only' && Boolean(t.onboardingCompleted);
  }

  return Boolean(t.onboardingCompleted);
}

function ViewLoader({ isBgos }: { isBgos?: boolean } = {}) {
  const isBgosHost =
    isBgos ??
    (typeof window !== 'undefined' &&
      (productForHostname(window.location.hostname) === 'bgos' ||
        new URLSearchParams(window.location.search).get('product') === 'bgos'));

  return (
    <div className="flex min-h-[100dvh] flex-col items-center justify-center gap-4 bg-background">
      <div className="flex items-center gap-3">
        <Loader2 className="h-8 w-8 animate-spin text-emerald-500" />
        <span className="text-xl font-semibold text-foreground">
          {isBgosHost ? 'Loading BGOS...' : typeof window === 'undefined' ? 'Loading workspace...' : 'Loading Fieseros...'}
        </span>
      </div>
    </div>
  );
}

export interface HomePageClientProps {
  initialIsBgos?: boolean;
  initialAuthMode?: 'login' | 'register';
  initialPlan?: string;
}

export default function HomePageClient({
  initialIsBgos = false,
  initialAuthMode,
  initialPlan,
}: HomePageClientProps = {}) {
  const {
    auth,
    setAuth,
    clearAuth,
    showOnboarding,
    setShowOnboarding,
  } = useAppStore();

  const queryClient = useQueryClient();

  // ─── Cache-aware auth clearing ──────────────────────────────────────────────
  // Every path that clears auth state MUST also clear the React Query cache.
  // Without this, the cache retains the previous user's CRM data and the next
  // user (after login) could see stale data from a different tenant/session.
  //
  // Ordering: clearAuth() first (resets Zustand auth state), then
  // queryClient.clear() (drops all cached query/mutation data). This matches
  // the user's specified ordering: logout → clear auth → clear cache → redirect.
  const clearAuthAndCache = useCallback(() => {
    clearAuth();
    queryClient.clear();
  }, [clearAuth, queryClient]);

  // Only show the blocking view loader if the visitor has a saved session in localStorage
  // that is actively being verified. Unauthenticated visitors & crawlers immediately render
  // the full LandingPage with complete SSR (eliminating the blank loading splash screen).
  const [isVerifyingSession, setIsVerifyingSession] = useState(false);
  const [unauthView, setUnauthView] = useState<UnauthView>(() => {
    if (initialAuthMode || initialIsBgos) return 'auth';
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      const authParam = params.get('auth');
      if (
        authParam === 'register' ||
        authParam === 'signup' ||
        authParam === 'login' ||
        authParam === 'signin' ||
        shouldAutoOpenAuthForDeepLink(
          window.location.search,
          window.location.hostname,
          window.location.pathname,
        )
      ) {
        return 'auth';
      }
    }
    return 'landing';
  });
  const [initialAuthTab, setInitialAuthTab] = useState<'login' | 'register'>(() => {
    if (initialAuthMode) return initialAuthMode;
    if (typeof window !== 'undefined') {
      const a = new URLSearchParams(window.location.search).get('auth');
      if (a === 'register' || a === 'signup') return 'register';
    }
    return 'login';
  });
  const [selectedPlan, setSelectedPlan] = useState<string | null>(initialPlan || null);
  const [error, setError] = useState<string | null>(null);
  const [claimToken, setClaimToken] = useState<string | null>(null);

  // Capture the `returnUrl` query param (set by the marketplace claim-this-
  // business sign-in gate) so we can redirect back to the provider detail
  // page after the visitor registers / logs in. Stored in a ref because it
  // must survive the URL-stripping replaceState below and be read once in
  // onAuthSuccess — it is NOT reactive state.
  const returnUrlRef = useRef<string | null>(null);
  const pendingViewRef = useRef<ViewType | null>(null);
  // Ref to the latest handleLogout callback, so the ?logout=1 effect (which
  // runs on mount, before handleLogout is defined) can call it without a
  // stale closure. Updated on every render via the effect below.
  const handleLogoutRef = useRef<(() => void) | null>(null);

  // Which onboarding screen to show for a tenant whose onboarding isn't
  // complete yet:
  //   null             → not showing any onboarding screen
  //   'mode_selector'  → Step 0 decision screen (signupMode is null)
  //   'saas'           → full 4-step SaaSOnboarding wizard (signupMode='crm_trial')
  //   'listing'        → mini 1-step ListingOnboarding wizard (signupMode='listing_only')
  const [onboardingView, setOnboardingView] = useState<
    null | 'mode_selector' | 'saas' | 'listing' | 'standalone' | 'bos' | 'bgos'
  >(null);

  // Handle Google OAuth callback URL parameters.
  // NOTE: The old `?google_onboarding=true` param is no longer used — Google
  // users now create their tenant in the OAuth callback route and go straight
  // into the standard SaaS onboarding wizard (same as email/password signups).
  const handleOAuthCallback = useCallback(() => {
    if (typeof window === 'undefined') return;

    try {
      const params = new URLSearchParams(window.location.search);
      const googleLogin = params.get('google_login');
      const authError = params.get('auth_error');
      const viewParam = params.get('view') || params.get('tab');

      if (authError) {
        toast.error('Authentication failed', {
          description: decodeURIComponent(authError),
        });
        params.delete('auth_error');
        const nextUrl = params.toString()
          ? `${window.location.pathname}?${params.toString()}`
          : window.location.pathname;
        window.history.replaceState({}, '', nextUrl);
        return;
      }

      if (googleLogin === 'success') {
        const requested = resolveRequestedView(viewParam);
        if (requested && requested !== 'superadmin') {
          pendingViewRef.current = requested;
          useAppStore.getState().setCurrentView(requested);
        }
        toast.success('Successfully signed in with Google!');
        params.delete('google_login');
        params.delete('auth_error');
        const nextUrl = params.toString()
          ? `${window.location.pathname}?${params.toString()}`
          : window.location.pathname;
        window.history.replaceState({}, '', nextUrl);
      }
    } catch (err) {
      console.error('OAuth callback error:', err);
    }
  }, []);

  // Check for existing session on mount
  const checkSession = useCallback(async () => {
    // ── Customer magic-link auto-login ────────────────────────────────────
    // Detect ?mgl=TOKEN in the URL on page load, exchange it for a session,
    // auto-authenticate the customer, and stash the redirect target for the
    // customer portal to consume on mount.
    if (typeof window !== 'undefined') {
      try {
        const mglParams = new URLSearchParams(window.location.search);
        const mgl = mglParams.get('mgl');
        const mglRedirect = mglParams.get('redirect') || '/';
        if (mgl) {
          try {
            const exchangeRes = await fetch(
              '/api/auth/customer/exchange-magic-link?XTransformPort=3000',
              {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                credentials: 'include',
                body: JSON.stringify({ token: mgl }),
              }
            );
            if (exchangeRes.ok) {
              const data = await exchangeRes.json();
              if (data.user) {
                setAuth({
                  isAuthenticated: true,
                  user: data.user,
                  tenant: data.tenant || null,
                  workspace: data.workspace || null,
                });
                // Save the redirect target for the portal to consume after mount
                try {
                  sessionStorage.setItem('mgl_redirect', mglRedirect);
                } catch {
                  // sessionStorage unavailable — portal will default to dashboard
                }
                // Strip the mgl + redirect params from the URL
                window.history.replaceState({}, '', window.location.pathname);
                // Persist auth to localStorage (mirror the existing shape)
                localStorage.setItem(
                  'fieseros_auth',
                  JSON.stringify({
                    isAuthenticated: true,
                    user: data.user,
                    tenant: data.tenant || null,
                    workspace: data.workspace || null,
                    token: data.token,
                    isCustomer: true,
                  })
                );
                // Session is set — skip the normal /api/auth/me flow
                return;
              }
            } else {
              // 404 = token not found, 410 = expired, etc. — surface the
              // failure to the user, strip the bad params, and fall through
              // to the normal /api/auth/me flow so they see the landing page.
              const errBody = await exchangeRes.json().catch(() => ({}));
              console.error(
                '[magic-link] exchange failed:',
                exchangeRes.status,
                errBody?.error
              );
              toast.error('Magic link invalid or expired', {
                description: 'Please sign in normally to continue.',
              });
              window.history.replaceState({}, '', window.location.pathname);
            }
          } catch (mglErr) {
            console.error('[magic-link] detection error:', mglErr);
            // Fall through to the normal /api/auth/me flow
          }
        }
      } catch {
        // URL parsing failed — fall through to the normal flow
      }
    }

    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 8000);
      // Use authFetch so the Bearer token is sent alongside the cookie.
      // Plain fetch() only sent the cookie — when the cookie expired but the
      // user still had a (also expired) JWT in localStorage, /api/auth/me
      // returned 200 with {user:null}, and the old code then fell through to
      // localStorage and trusted `isAuthenticated:true`, leaving the user in
      // a zombie-auth state where every subsequent API call 401'd. This is the
      // root cause of "Failed to load team timesheet" + plan-features blanks.
      const response = await authFetch('/api/auth/me?XTransformPort=3000', {
        signal: controller.signal,
      });
      clearTimeout(timeoutId);
      if (response.ok) {
        const data = await response.json();
        if (data.user) {
          setAuth({
            isAuthenticated: true,
            user: data.user,
            tenant: data.tenant || null,
            workspace: data.workspace || null,
          });
          // Auto-redirect based on role (for admin/superadmin in AppLayout)
          const params = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
          const urlView = params?.get('view') || params?.get('tab');
          const resolvedInitialView =
            resolveRequestedView(urlView, { isPlatformAdmin: isPlatformAdmin(data.user) }) ||
            pendingViewRef.current;
          if (data.user.role === 'customer') {
            // Customer portal layout handled by page.tsx based on role
          } else if (resolvedInitialView === 'superadmin' || (!resolvedInitialView && isPlatformAdmin(data.user))) {
            useAppStore.getState().setCurrentView('superadmin');
          }

          const hostProduct = typeof window !== 'undefined' ? productForHostname(window.location.hostname) : 'crm';
          const tenantPlan = (data.tenant as any)?.plan as string | null | undefined;
          const sm = (data.tenant as any)?.signupMode as string | null | undefined;
          const isStandalone = !isPlatformAdmin(data.user) && urlView !== 'superadmin' && isGptFormWorkspace(data);

          const queryProduct = params?.get('product');
          const isBgos = queryProduct === 'bgos' || hostProduct === 'bgos' || getAppProduct(data) === 'bgos' || (data.workspace as any)?.productType === 'bgos' || (data.tenant as any)?.productType === 'bgos' || (typeof tenantPlan === 'string' && tenantPlan.startsWith('bgos'));

          const isCompleted = isProductOnboardingCompleted(data, isBgos ? 'bgos' : hostProduct);
          const needsOnboarding =
            data.tenant &&
            !isCompleted &&
            !isPlatformAdmin(data.user) &&
            data.user.role !== 'customer' &&
            data.user.role !== 'employee';

          if (needsOnboarding) {
            if (resolvedInitialView && resolvedInitialView !== 'superadmin') {
              pendingViewRef.current = resolvedInitialView;
            }
            if (isBgos) {
              setOnboardingView('bgos');
            } else if (hostProduct === 'chatbotly') {
              setOnboardingView('standalone');
            } else if (hostProduct === 'bos') {
              setOnboardingView('bos');
            } else if (sm === 'listing_only' || hostProduct === 'marketplace') {
              setOnboardingView('listing');
            } else if (sm === 'crm_trial' || hostProduct === 'crm') {
              setOnboardingView('saas');
            } else {
              // Unified 1-step onboarding (skips confusing 3-way CRM/Listing/GPTForm fork)
              setOnboardingView('listing');
            }
            setShowOnboarding(false);
          } else {
            setShowOnboarding(false);
            setOnboardingView(null);

            if (typeof window !== 'undefined') {
              const params = new URLSearchParams(window.location.search);
              const ru = params.get('returnUrl');
              if (ru && ru.startsWith('/') && !ru.startsWith('//') && ru !== '/') {
                window.location.replace(ru);
                return;
              }
              const viewParam = params.get('view') || params.get('tab');
              const requestedView =
                resolveRequestedView(viewParam, { isPlatformAdmin: isPlatformAdmin(data.user) }) ||
                pendingViewRef.current;
              if (requestedView) {
                pendingViewRef.current = requestedView;
                useAppStore.getState().setCurrentView(requestedView);
              } else if (isPlatformAdmin(data.user)) {
                useAppStore.getState().setCurrentView('superadmin');
              } else if (hostProduct === 'chatbotly') {
                useAppStore.getState().setCurrentView('formBuilder');
              } else if (hostProduct === 'bos') {
                useAppStore.getState().setCurrentView('commerce');
              } else if (hostProduct === 'crm') {
                useAppStore.getState().setCurrentView('dashboard');
              } else if (isStandalone) {
                useAppStore.getState().setCurrentView('formsDashboard');
              }
            }
          }
          if (typeof window !== 'undefined') {
            // Preserve existing token if available, or update with new one
            const existingAuth = localStorage.getItem('fieseros_auth');
            const existingData = existingAuth ? JSON.parse(existingAuth) : {};
            localStorage.setItem(
              'fieseros_auth',
              JSON.stringify({
                isAuthenticated: true,
                user: data.user,
                tenant: data.tenant || null,
                workspace: data.workspace || null,
                token: existingData.token,
                portalToken: existingData.portalToken,
                isCustomer: existingData.isCustomer || data.user.role === 'customer',
              })
            );
          }
          return;
        }
        // /api/auth/me returned 200 with {user: null} — check if we can refresh session first
        const hasSavedAuth = typeof window !== 'undefined' && Boolean(localStorage.getItem('fieseros_auth') || localStorage.getItem('fieseros_token'));
        if (hasSavedAuth) {
          const refreshed = await refreshSession();
          if (refreshed) {
            const retryRes = await authFetch('/api/auth/me?XTransformPort=3000');
            if (retryRes.ok) {
              const retryData = await retryRes.json();
              if (retryData.user) {
                setAuth({
                  isAuthenticated: true,
                  user: retryData.user,
                  tenant: retryData.tenant || null,
                });
                return;
              }
            }
          }
        }

        // Only clear stale auth + token if refresh failed or no saved credentials existed
        if (typeof window !== 'undefined') {
          try {
            localStorage.removeItem('fieseros_auth');
            localStorage.removeItem('fieseros_token');
          } catch {
            // localStorage unavailable — nothing to clear
          }
        }
        clearAuthAndCache();
        return;
      }
      // Non-200 (e.g. 401) — try silent refresh first before clearing auth
      const refreshed = await refreshSession();
      if (refreshed) {
        const retryRes = await authFetch('/api/auth/me?XTransformPort=3000');
        if (retryRes.ok) {
          const retryData = await retryRes.json();
          if (retryData.user) {
            setAuth({
              isAuthenticated: true,
              user: retryData.user,
              tenant: retryData.tenant || null,
            });
            return;
          }
        }
      }

      // If refresh failed, only clear if we are genuinely unauthorized
      if (typeof window !== 'undefined') {
        try {
          localStorage.removeItem('fieseros_auth');
          localStorage.removeItem('fieseros_token');
        } catch {
          // ignore
        }
      }
      clearAuthAndCache();
      return;
    } catch {
      // API failed or timed out (network error / abort). In this case ONLY,
      // it's reasonable to fall back to localStorage so an offline-first PWA
      // still works. But we must verify the stored token isn't obviously
      // expired before trusting it.
    }

    // Network-failure fallback ONLY (not the "server said no" path).
    try {
      if (typeof window !== 'undefined') {
        const stored = localStorage.getItem('fieseros_auth');
        if (stored) {
          const parsed = JSON.parse(stored);
          // Defensive: verify the JWT is not expired before trusting it.
          // A stale `isAuthenticated:true` with an expired token is the
          // exact bug that caused the timesheet + plan-features failures.
          if (parsed.isAuthenticated && parsed.user && parsed.token) {
            if (!isTokenLikelyExpired(parsed.token)) {
              setAuth({
                isAuthenticated: true,
                user: parsed.user,
                tenant: parsed.tenant || null,
              });
              if (parsed.user.role === 'customer' || parsed.isCustomer) {
                // Customer portal layout handled by page.tsx based on role
              } else if (isPlatformAdmin(parsed.user)) {
                useAppStore.getState().setCurrentView('superadmin');
              }
              const tenantPlan = (parsed.tenant as any)?.plan as string | null | undefined;
              const sm = (parsed.tenant as any)?.signupMode as string | null | undefined;
              const isStandalone = !isPlatformAdmin(parsed.user) && isGptFormWorkspace(parsed);

              const needsOnboarding =
                parsed.tenant &&
                !parsed.tenant.onboardingCompleted &&
                !isPlatformAdmin(parsed.user) &&
                parsed.user.role !== 'customer' &&
                parsed.user.role !== 'employee';

              const isBgos = getAppProduct(parsed) === 'bgos' || parsed.workspace?.productType === 'bgos' || (parsed.tenant as any)?.productType === 'bgos' || (typeof tenantPlan === 'string' && tenantPlan.startsWith('bgos'));

              if (needsOnboarding) {
                if (isBgos) {
                  setOnboardingView('bgos');
                } else if (isStandalone) {
                  setOnboardingView('standalone');
                } else if (sm === 'listing_only') {
                  setOnboardingView('listing');
                } else if (sm === 'crm_trial') {
                  setOnboardingView('saas');
                } else {
                  // Unified 1-step onboarding (skips confusing 3-way CRM/Listing/GPTForm fork)
                  setOnboardingView('listing');
                }
                setShowOnboarding(false);
              } else {
                setShowOnboarding(false);
                setOnboardingView(null);

                if (typeof window !== 'undefined') {
                  const params = new URLSearchParams(window.location.search);
                  const viewParam = params.get('view') || params.get('tab');
                  const requestedView =
                    resolveRequestedView(viewParam, { isPlatformAdmin: isPlatformAdmin(parsed.user) }) ||
                    pendingViewRef.current;
                  if (requestedView) {
                    pendingViewRef.current = requestedView;
                    useAppStore.getState().setCurrentView(requestedView);
                  } else if (isStandalone) {
                    useAppStore.getState().setCurrentView('formsDashboard');
                  }
                } else if (isStandalone) {
                  useAppStore.getState().setCurrentView('formsDashboard');
                }
              }
              return;
            }
            // Token is expired — clear the stale auth so the user sees login.
            try {
              localStorage.removeItem('fieseros_auth');
              localStorage.removeItem('fieseros_token');
            } catch {
              // ignore
            }
            clearAuthAndCache();
          }
        }
      }
    } catch {
      // localStorage read failed
    }
  }, [setAuth, setShowOnboarding, clearAuthAndCache]);

  useEffect(() => {
    const init = async () => {
      try {
        if (typeof window !== 'undefined') {
          const hasSavedAuth = Boolean(
            localStorage.getItem('fieseros_auth') || localStorage.getItem('fieseros_token')
          );
          if (hasSavedAuth) {
            setIsVerifyingSession(true);
          }
        }

        handleOAuthCallback();

        if (typeof window !== 'undefined') {
          const params = new URLSearchParams(window.location.search);

          // ── Claim completion deep-link ──────────────────────────────────
          // `/?claim=complete&token=xxx` — from the approval email. We set
          // the token into state and short-circuit: the ClaimCompletion
          // component renders its own full-screen UI (registration form or
          // confirm button), independent of auth state. The token is left
          // in the URL so a refresh re-validates it (the backend is idempotent
          // — once completed, it returns an error which the component shows).
          if (params.get('claim') === 'complete') {
            const tk = params.get('token');
            if (tk) {
              setClaimToken(tk);
              setIsLoading(false);
              return; // Don't proceed to normal auth/layout rendering
            }
          }

          // ── Email verification deep-link ───────────────────────────────
          // `/?verify=email&token=xxx` — from the verification email. Call
          // the verify-email API which marks the user as verified AND
          // auto-logs them in (returns a JWT + sets a cookie). On success,
          // store the auth + redirect to the dashboard. On failure, show
          // an error toast.
          if (params.get('verify') === 'email') {
            const verifyToken = params.get('token');
            if (verifyToken) {
              try {
                const res = await fetch(`/api/auth/verify-email?token=${encodeURIComponent(verifyToken)}`);
                // Handle non-JSON responses (e.g. 500 with empty body)
                let data: any;
                try {
                  data = await res.json();
                } catch (jsonErr) {
                  console.error('[verify-email] Response is not valid JSON:', jsonErr);
                  data = { ok: false, error: 'Server returned an invalid response. Please try again.' };
                }
                if (res.ok && data.ok) {
                  // Auto-login: store the JWT + user/tenant in localStorage
                  if (data.token && data.user) {
                    localStorage.setItem('fieseros_auth', JSON.stringify({
                      isAuthenticated: true,
                      user: data.user,
                      tenant: data.tenant || null,
                      workspace: data.workspace || null,
                      token: data.token,
                    }));
                    // Strip the verify params so a refresh doesn't re-trigger
                    params.delete('verify');
                    params.delete('token');
                    const cleanUrl = params.toString()
                      ? `${window.location.pathname}?${params.toString()}`
                      : window.location.pathname;
                    window.history.replaceState({}, '', cleanUrl);
                    // Show success toast before reload
                    toast.success('Email verified successfully!', {
                      description: 'Welcome to Fieseros. Let\'s set up your account.',
                    });
                    // Reload to pick up the new auth state — the checkSession
                    // function will detect onboardingCompleted=false and show
                    // the onboarding wizard automatically.
                    window.location.reload();
                    return;
                  }
                } else {
                  // Verification failed — show VISIBLE error to the user
                  toast.error('Email verification failed', {
                    description: data.error || 'Please try again or contact support.',
                  });
                  console.error('[verify-email] Verification failed:', data.error);
                }
              } catch (verifyErr) {
                toast.error('Email verification failed', {
                  description: 'Network error. Please check your connection and try again.',
                });
                console.error('[verify-email] Network error:', verifyErr);
              }
              // Strip the verify params even on failure (don't loop)
              params.delete('verify');
              params.delete('token');
              const cleanUrl = params.toString()
                ? `${window.location.pathname}?${params.toString()}`
                : window.location.pathname;
              window.history.replaceState({}, '', cleanUrl);
            }
          }

          // Deep-link from marketplace "List your business" CTA, pricing cards,
          // or from the AI Employee / AI Forms landing pages → auto-open auth.
          // Supports ?auth=signup, ?auth=register, ?auth=login, ?auth=signin
          // and optional ?plan=standalone_starter, ?plan=standalone_business, etc.
          const authParam = params.get('auth');
          const planParam = params.get('plan');
          if (planParam) {
            setSelectedPlan(planParam);
            try {
              sessionStorage.setItem('selected_plan', planParam);
            } catch {}
          }
          if (authParam === 'register' || authParam === 'signup' || authParam === 'login' || authParam === 'signin') {
            const ru = params.get('returnUrl');
            if (ru) returnUrlRef.current = ru;
            if (authParam === 'register' || authParam === 'signup') {
              setInitialAuthTab('register');
            } else {
              setInitialAuthTab('login');
            }
            setUnauthView('auth');
            // Strip the auth + returnUrl + plan params so URL is clean
            params.delete('auth');
            params.delete('returnUrl');
            params.delete('plan');
            const cleanUrl = params.toString()
              ? `${window.location.pathname}?${params.toString()}`
              : window.location.pathname;
            window.history.replaceState({}, '', cleanUrl);
          } else if (
            shouldAutoOpenAuthForDeepLink(
              window.location.search,
              window.location.hostname,
              window.location.pathname,
            )
          ) {
            // Unauthenticated BGOS deep-link (e.g. /app?product=bgos&view=reviews):
            // show BGOS Login directly instead of Fieseros CRM landing page while
            // preserving ?view= and ?product= in the URL for post-login routing.
            setInitialAuthTab('login');
            setUnauthView('auth');
          }
        }

        await checkSession();
      } catch (err) {
        console.error('Init error:', err);
      } finally {
        setIsVerifyingSession(false);
      }
    };
    init();
  }, [handleOAuthCallback, checkSession]);

  // ── Deep-link view switching (?view=...) ─────────────────────────────────
  // Notification actionUrls look like "/?view=liveChat" or "/?view=jobs".
  // When an authenticated admin/owner clicks one, we switch to that view
  // and strip the param so a refresh doesn't re-trigger it.
  //
  // ─── Handle ?logout=1 deep link (from marketplace header dropdown) ────────
  // When a logged-in user clicks "Sign Out" from the marketplace header
  // dropdown, the link goes to /?logout=1. This effect detects that param
  // and triggers the logout flow. Runs even if auth is already false (so a
  // stale logout link still clears localStorage and lands on the marketplace).
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    if (params.get('logout') !== '1') return;

    // Strip the param so it doesn't re-trigger on refresh
    params.delete('logout');
    const remaining = params.toString();
    const newUrl = remaining
      ? `${window.location.pathname}?${remaining}`
      : window.location.pathname;
    window.history.replaceState({}, '', newUrl);

    // Trigger the actual logout
    handleLogoutRef.current?.();
  }, []);

  // This runs AFTER auth is confirmed (auth.isAuthenticated is true) so the
  // AppLayout is mounted and ready to receive setCurrentView. We deliberately
  // skip this for customer / employee / superadmin roles — their layouts
  // either ignore setCurrentView or use a different navigation model, and
  // applying a tenant view to them would be a no-op at best.
  useEffect(() => {
    if (!auth.isAuthenticated || showOnboarding || onboardingView || typeof window === 'undefined') return;
    const userRole = auth.user?.role;
    const isPortalUser =
      userRole === 'customer' ||
      (auth.user as any)?.isCustomer ||
      userRole === 'employee';
    const isSuperAdmin =
      (auth.user as any)?.isSuperAdmin ||
      (userRole === 'admin' && !auth.user?.tenantId);
    if (isPortalUser || isSuperAdmin) return;

    const params = new URLSearchParams(window.location.search);
    const viewParam = params.get('view') || params.get('tab');
    const resolvedView =
      resolveRequestedView(viewParam, { isPlatformAdmin: isPlatformAdmin(auth.user) }) ||
      pendingViewRef.current;
    const templateId = params.get('templateId') || params.get('template');

    if (templateId) {
      try {
        sessionStorage.setItem('pendingTemplateId', templateId);
      } catch {}
      useAppStore.getState().setCurrentView('formBuilder');
    } else if (resolvedView) {
      useAppStore.getState().setCurrentView(resolvedView);
    } else {
      // Check if a template was picked prior to login/redirect
      try {
        const storedPending = sessionStorage.getItem('pendingTemplateId');
        if (storedPending) {
          useAppStore.getState().setCurrentView('formBuilder');
        }
      } catch {}
    }

    pendingViewRef.current = null;

    // Keep `?view=` intact on /app so sections remain deep-linkable and refresh-safe;
    // strip only one-time template handoff parameters.
    if (params.has('templateId') || params.has('template') || (params.has('view') && window.location.pathname === '/')) {
      const paramsCopy = new URLSearchParams(params);
      if (window.location.pathname === '/') paramsCopy.delete('view');
      paramsCopy.delete('templateId');
      paramsCopy.delete('template');
      const remaining = paramsCopy.toString();
      const newUrl = remaining
        ? `${window.location.pathname}?${remaining}`
        : window.location.pathname;
      window.history.replaceState({}, '', newUrl);
    }
  }, [auth.isAuthenticated, auth.user, showOnboarding, onboardingView]);

  // Global error handler
  useEffect(() => {
    let chunkRetryCount = 0;
    const MAX_CHUNK_RETRIES = 2;

    const handleError = (event: ErrorEvent) => {
      console.error('Client-side error:', event.error);
      const msg = event.error?.message || '';
      if ((msg.includes('Failed to load chunk') || msg.includes('ChunkLoadError')) && chunkRetryCount < MAX_CHUNK_RETRIES) {
        chunkRetryCount++;
        setTimeout(() => window.location.reload(), 2000);
        return;
      }
      if (!msg.includes('Failed to load chunk') && !msg.includes('ChunkLoadError')) {
        setError(msg || 'An unexpected error occurred');
      }
    };
    const handleUnhandledRejection = (event: PromiseRejectionEvent) => {
      console.error('Unhandled rejection:', event.reason);
      const msg = event.reason?.message || '';
      if ((msg.includes('Failed to load chunk') || msg.includes('ChunkLoadError')) && chunkRetryCount < MAX_CHUNK_RETRIES) {
        chunkRetryCount++;
        setTimeout(() => window.location.reload(), 2000);
        return;
      }
    };
    window.addEventListener('error', handleError);
    window.addEventListener('unhandledrejection', handleUnhandledRejection);
    return () => {
      window.removeEventListener('error', handleError);
      window.removeEventListener('unhandledrejection', handleUnhandledRejection);
    };
  }, []);

  const handleLogout = useCallback(async () => {
    try {
      await authFetch('/api/auth/logout?XTransformPort=3000', { method: 'POST' });
    } catch {
      // API logout failed
    }

    if (typeof window !== 'undefined') {
      localStorage.removeItem('fieseros_auth');
      removeToken();
    }

    clearAuthAndCache();
    useAppStore.getState().setCurrentView('dashboard'); // Reset view
    const openAuth =
      typeof window !== 'undefined' &&
      shouldAutoOpenAuthForDeepLink(window.location.search, window.location.hostname, window.location.pathname);
    setUnauthView(openAuth ? 'auth' : 'landing');
    toast.success('You have been signed out');
  }, [clearAuthAndCache]);

  // Keep the handleLogoutRef in sync so the ?logout=1 deep-link effect can
  // call the latest handleLogout without a stale closure.
  useEffect(() => {
    handleLogoutRef.current = handleLogout;
  }, [handleLogout]);

  const handleShowAuth = useCallback((tab: 'login' | 'register' = 'login') => {
    setInitialAuthTab(tab);
    setUnauthView('auth');
  }, []);

  const handleShowLanding = useCallback(() => {
    setUnauthView('landing');
  }, []);

  const handleTryDemo = useCallback(async () => {
    try {
      toast.loading('Setting up your live demo...', { id: 'demo-login' });
      const response = await fetch('/api/demo-login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
      });

      if (!response.ok) {
        const err = await response.json().catch(() => ({}));
        toast.dismiss('demo-login');
        toast.error(err.error || 'Failed to start demo. Please try again.');
        return;
      }

      const data = await response.json();

      // Set auth state
      const authData = {
        isAuthenticated: true,
        user: data.user,
        tenant: data.tenant || null,
        workspace: data.workspace || null,
      };
      setAuth(authData);

      // Store in localStorage
      if (typeof window !== 'undefined') {
        localStorage.setItem('fieseros_auth', JSON.stringify({
          ...authData,
          token: data.token,
          isDemo: true,
        }));
      }

      toast.dismiss('demo-login');
      toast.success('Welcome to the ABC Plumbing demo! Explore everything freely.', {
        duration: 5000,
      });
    } catch (err) {
      toast.dismiss('demo-login');
      toast.error('Something went wrong. Please try again.');
      console.error('Demo login error:', err);
    }
  }, [setAuth]);

  const handleAuthSuccess = useCallback(
    (user: any, tenant?: any, workspace?: any) => {
      const authData = {
        isAuthenticated: true,
        user,
        tenant: tenant || null,
        workspace: workspace || null,
      };
      setAuth(authData);

      if (typeof window !== 'undefined') {
        // Preserve the token that was already stored by the login/register handler
        const existingAuth = localStorage.getItem('fieseros_auth');
        const existingData = existingAuth ? JSON.parse(existingAuth) : {};
        localStorage.setItem('fieseros_auth', JSON.stringify({
          ...authData,
          token: existingData.token,
          portalToken: existingData.portalToken,
          isCustomer: existingData.isCustomer || user?.role === 'customer',
        }));
      }

      if (user?.role === 'customer') {
        // Customer logged in via WhatsApp OTP — layout is handled by page.tsx
        setShowOnboarding(false);
        setOnboardingView(null);
        toast.success('Welcome to your customer portal!');
      } else if (user?.role === 'employee') {
        // Employee logged in — layout is handled by page.tsx
        setShowOnboarding(false);
        setOnboardingView(null);
        toast.success('Welcome to your portal!');
      } else if (isPlatformAdmin(user)) {
        // SuperAdmin / platform admin — redirect to superadmin dashboard.
        // Explicitly clear any stale onboarding flag so the wizard can never
        // appear for a platform admin (it is a tenant-only flow).
        setShowOnboarding(false);
        setOnboardingView(null);
        useAppStore.getState().setCurrentView('superadmin');
        toast.success('Welcome, Super Admin!');
      } else {
        const hostProduct = typeof window !== 'undefined' ? productForHostname(window.location.hostname) : 'crm';
        const tenantPlan = (tenant as any)?.plan as string | null | undefined;
        const sm = (tenant as any)?.signupMode as string | null | undefined;
        const isStandalone = isGptFormWorkspace(authData);
        const queryProduct =
          typeof window !== 'undefined'
            ? new URLSearchParams(window.location.search).get('product')
            : null;
        const isBgos =
          queryProduct === 'bgos' ||
          hostProduct === 'bgos' ||
          getAppProduct(authData) === 'bgos' ||
          (workspace as any)?.productType === 'bgos' ||
          (tenant as any)?.productType === 'bgos' ||
          (typeof tenantPlan === 'string' && tenantPlan.startsWith('bgos'));

        const isCompleted = isProductOnboardingCompleted(authData, isBgos ? 'bgos' : hostProduct);
        if (!tenant || !isCompleted) {
          if (typeof window !== 'undefined') {
            const params = new URLSearchParams(window.location.search);
            const requested = resolveRequestedView(params.get('view') || params.get('tab'), {
              isPlatformAdmin: isPlatformAdmin(user),
            });
            if (requested && requested !== 'superadmin') {
              pendingViewRef.current = requested;
            }
          }
          if (isBgos) {
            setOnboardingView('bgos');
          } else if (hostProduct === 'chatbotly') {
            setOnboardingView('standalone');
          } else if (hostProduct === 'bos') {
            setOnboardingView('bos');
          } else if (sm === 'listing_only' || hostProduct === 'marketplace') {
            setOnboardingView('listing');
          } else if (sm === 'crm_trial' || hostProduct === 'crm') {
            setOnboardingView('saas');
          } else {
            setOnboardingView('mode_selector');
          }
          setShowOnboarding(false);
          toast.success('Welcome to Fieseros! Let\'s set up your workspace.');
        } else {
          setShowOnboarding(false);
          setOnboardingView(null);
          toast.success('Welcome to Fieseros!');
          if (typeof window !== 'undefined') {
            const params = new URLSearchParams(window.location.search);
            const viewParam = params.get('view') || params.get('tab');
            const requestedView =
              resolveRequestedView(viewParam, { isPlatformAdmin: isPlatformAdmin(user) }) ||
              pendingViewRef.current;
            if (requestedView) {
              pendingViewRef.current = requestedView;
              useAppStore.getState().setCurrentView(requestedView);
            } else if (hostProduct === 'chatbotly') {
              useAppStore.getState().setCurrentView('formBuilder');
            } else if (hostProduct === 'bos') {
              useAppStore.getState().setCurrentView('commerce');
            } else if (hostProduct === 'crm') {
              useAppStore.getState().setCurrentView('dashboard');
            } else if (isStandalone) {
              useAppStore.getState().setCurrentView('formsDashboard');
            }
          }
        }
      }

      // If the user arrived via the claim-this-business sign-in gate, they
      // have a returnUrl pointing back to the provider detail page. Redirect
      // them there now (after auth, before the app layout renders) so they
      // can complete the claim. This runs for authenticated non-customer /
      // non-employee / non-superadmin users whose onboarding is already
      // complete — for those still needing onboarding, the returnUrl is
      // preserved in the ref and consumed after onboarding finishes.
      const ru = returnUrlRef.current;
      if (ru && typeof window !== 'undefined') {
        returnUrlRef.current = null;
        const cleanRu = ru.split('?')[0];
        if (tenant?.onboardingCompleted && cleanRu !== '/gptform' && cleanRu !== '/login' && cleanRu !== '/register' && cleanRu !== '/') {
          setTimeout(() => {
            window.location.href = ru;
          }, 600);
        }
      }
    },
    [setAuth, setShowOnboarding]
  );

  // Only show the blocking view loader if actively verifying an existing stored session
  // for a returning authenticated user. Unauthenticated visitors & crawlers immediately render
  // the full LandingPage with complete SSR (eliminating the blank loading splash screen).
  if (isVerifyingSession && !auth.isAuthenticated) {
    const isBgosRuntime =
      initialIsBgos ||
      (typeof window !== 'undefined' &&
        (productForHostname(window.location.hostname) === 'bgos' ||
          new URLSearchParams(window.location.search).get('product') === 'bgos'));
    return <ViewLoader isBgos={isBgosRuntime} />;
  }

  // Show error state
  if (error) {
    return (
      <div className="flex min-h-[100dvh] flex-col items-center justify-center gap-4 bg-background p-8">
        <div className="max-w-md text-center space-y-4">
          <div className="text-4xl">⚠️</div>
          <h2 className="text-xl font-semibold text-foreground">Something went wrong</h2>
          <p className="text-muted-foreground text-sm">{error}</p>
          <button
            onClick={() => {
              setError(null);
              window.location.reload();
            }}
            className="px-4 py-2 bg-emerald-500 text-white rounded-lg hover:bg-emerald-600 transition-colors"
          >
            Reload Page
          </button>
        </div>
      </div>
    );
  }

  // ── Claim completion screen ───────────────────────────────────────────────
  // Rendered when the user arrives via `/?claim=complete&token=xxx` from the
  // approval email. Shows a full-screen registration/confirm UI. This takes
  // priority over everything else (landing, auth, app layout) because the
  // user clicked a magic link in their email — they should never see the
  // normal landing page in this state.
  if (claimToken) {
    return <ClaimCompletion token={claimToken} />;
  }

  // Dedicated subdomain routing for app.fieseros.com (Customer), pro.fieseros.com (Provider),
  // and admin.fieseros.com (Superadmin). Must run before legacy CRM onboarding/AppLayout checks
  // so authenticated users remain on their dedicated Fieseros web application.
  if (typeof window !== 'undefined') {
    const hostProduct = productForHostname(window.location.hostname);
    if (hostProduct === 'customer') {
      return (
        <>
          <CustomerWebApp />
          <PWAInstallBanner />
          <IOSInstallBanner />
        </>
      );
    }
    if (hostProduct === 'pro') {
      return (
        <>
          <ProWebApp />
          <PWAInstallBanner />
          <IOSInstallBanner />
        </>
      );
    }
    if (hostProduct === 'admin') {
      return (
        <>
          <AdminWebApp />
          <PWAInstallBanner />
          <IOSInstallBanner />
        </>
      );
    }
  }

  // Onboarding screens (Step 0 mode selector / SaaS wizard / listing mini
  // wizard) are TENANT-only flows. Platform admins, customers, and employees
  // must never see them. This role check is the final safety net on top of
  // the explicit setOnboardingView(null) calls elsewhere.
  const isPlatformAdminUser = isPlatformAdmin(auth.user);
  const isPortalRoleUser =
    auth.user?.role === 'customer' ||
    (auth.user as any)?.isCustomer ||
    auth.user?.role === 'employee';
  if (
    onboardingView &&
    auth.isAuthenticated &&
    !isPlatformAdminUser &&
    !isPortalRoleUser
  ) {
    // Step 0: signup mode decision screen
    if (onboardingView === 'mode_selector') {
      return (
        <>
          <SignupModeSelector
            tenant={auth.tenant as any}
            user={auth.user as any}
            onChooseCrm={() => setOnboardingView('saas')}
            onChooseListing={() => setOnboardingView('listing')}
            onChooseStandalone={() => setOnboardingView('standalone')}
          />
          <PWAInstallBanner />
          <IOSInstallBanner />
        </>
      );
    }
    // Full 4-step SaaS onboarding wizard (CRM trial path)
    if (onboardingView === 'saas') {
      return (
        <>
          <SaaSOnboarding
            tenant={auth.tenant}
            user={auth.user}
            onComplete={() => {
              setShowOnboarding(false);
              setOnboardingView(null);
            }}
          />
          <PWAInstallBanner />
          <IOSInstallBanner />
        </>
      );
    }
    // Mini 1-step listing onboarding wizard (listing-only path)
    if (onboardingView === 'listing') {
      return (
        <>
          <ListingOnboarding
            tenant={auth.tenant as any}
            user={auth.user as any}
            onComplete={() => {
              setOnboardingView(null);
              // Land the listing-only provider on their marketplace dashboard
              useAppStore.getState().setCurrentView('marketplaceDashboard');
            }}
          />
          <PWAInstallBanner />
          <IOSInstallBanner />
        </>
      );
    }
    // 2-step standalone AI Forms & Chatbot onboarding wizard
    if (onboardingView === 'standalone') {
      return (
        <>
          <StandaloneOnboarding
            tenant={auth.tenant as any}
            user={auth.user as any}
            onComplete={() => {
              setOnboardingView(null);
              // Land the standalone user directly in the Form Builder
              useAppStore.getState().setCurrentView('formBuilder');
            }}
          />
          <PWAInstallBanner />
          <IOSInstallBanner />
        </>
      );
    }
    // BOS business blueprint wizard
    if (onboardingView === 'bos') {
      return (
        <>
          <BusinessBlueprintWizard
            open={true}
            onOpenChange={(open) => {
              if (!open) {
                setOnboardingView(null);
                useAppStore.getState().setCurrentView('commerce');
              }
            }}
            onComplete={() => {
              setOnboardingView(null);
              useAppStore.getState().setCurrentView('commerce');
            }}
          />
          <PWAInstallBanner />
          <IOSInstallBanner />
        </>
      );
    }
    // BGOS Google Business Profile 5-step onboarding wizard
    if (onboardingView === 'bgos') {
      return (
        <>
          <BgosGbpOnboardingWizard
            tenant={auth.tenant as any}
            user={auth.user as any}
            onComplete={() => {
              setOnboardingView(null);
              setShowOnboarding(false);
              if (!pendingViewRef.current) {
                useAppStore.getState().setCurrentView('dashboard');
              }
            }}
          />
          <PWAInstallBanner />
          <IOSInstallBanner />
        </>
      );
    }
  }
  // Legacy safety net: if showOnboarding is somehow still true (stale state
  // from before the onboardingView refactor), fall back to the SaaS wizard.
  if (
    showOnboarding &&
    auth.isAuthenticated &&
    !isPlatformAdminUser &&
    !isPortalRoleUser
  ) {
    return (
      <>
        <SaaSOnboarding
          tenant={auth.tenant}
          user={auth.user}
          onComplete={() => {
            setShowOnboarding(false);
          }}
        />
        <PWAInstallBanner />
        <IOSInstallBanner />
      </>
    );
  }

  if (auth.isAuthenticated) {
    // Role-based layout rendering
    const userRole = auth.user?.role;
    const isCustomer = userRole === 'customer' || (auth.user as any)?.isCustomer;

    if (isCustomer) {
      return (
        <>
          <CustomerPortalLayout onLogout={handleLogout} />
          <PWAInstallBanner />
          <IOSInstallBanner />
        </>
      );
    }

    if (userRole === 'employee') {
      return (
        <>
          <EmployeePortalLayout onLogout={handleLogout} />
          <PWAInstallBanner />
          <IOSInstallBanner />
        </>
      );
    }

    const isBosHostOrQuery =
      typeof window !== 'undefined' &&
      (productForHostname(window.location.hostname) === 'bos' ||
        new URLSearchParams(window.location.search).get('product') === 'bos');

    if (isBosWorkspace(auth as any) || isBosHostOrQuery) {
      return (
        <>
          <BosWebApp />
          <PWAInstallBanner />
          <IOSInstallBanner />
        </>
      );
    }

    // Default: Admin/Owner/SuperAdmin — use main AppLayout
    return (
      <>
        <AppLayout onLogout={handleLogout} />
        <PWAInstallBanner />
        <IOSInstallBanner />
      </>
    );
  }

  if (unauthView === 'auth') {
    return (
      <>
        <AuthPage
          onAuthSuccess={handleAuthSuccess}
          onBackToLanding={handleShowLanding}
          initialTab={initialAuthTab}
          selectedPlan={selectedPlan}
        />
        <PWAInstallBanner />
        <IOSInstallBanner />
      </>
    );
  }

  return (
    <>
      <LandingPage
        onGetStarted={() => handleShowAuth('register')}
        onSignIn={() => handleShowAuth('login')}
        onTryDemo={handleTryDemo}
      />
      <PWAInstallBanner />
      <IOSInstallBanner />
      <NativeAgentChatEmbed agentSlug="fieseros-ai" />
    </>
  );
}
